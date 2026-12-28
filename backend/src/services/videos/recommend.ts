import prisma from '../../config/database';
import { now } from '../clock';
import { DepartmentCode, inDepartment } from '../department';
import { arrange, Candidate, MAX_METADATA_AGE_MS } from './rules';

export interface Recommendation extends Candidate {
  youtubeVideoId: string;
  channelName: string;
  thumbnailUrl: string;
  /** 'TEAM' when a person approved it, 'AI' when only the automatic check did. */
  checkedBy: 'AI' | 'TEAM';
}

const TTL_MS = 60_000;
const MAX_ENTRIES = 2000;
const cache = new Map<string, { at: number; value: { top: Recommendation[]; more: Recommendation[] } }>();

/** Called after every change that can alter what students see. */
export const invalidateRecommendations = () => cache.clear();

/** Only verified, available, unblocked videos with fresh metadata. Never calls YouTube. */
export async function recommendationsFor(questionId: string, department: DepartmentCode) {
  const key = `${department}:${questionId}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;

  const question = await prisma.question.findFirst({
    where: { id: questionId, ...inDepartment(department) },
    select: { id: true, videoConcepts: { select: { conceptId: true } } }
  });
  if (!question) return null;

  const rows = await prisma.videoMapping.findMany({
    where: {
      status: 'VERIFIED',
      OR: [{ questionId }, { conceptId: { in: question.videoConcepts.map(c => c.conceptId) } }],
      video: {
        availability: 'AVAILABLE',
        embeddable: true,
        blockedAt: null,
        lastCheckedAt: { gte: new Date(now().getTime() - MAX_METADATA_AGE_MS) }
      }
    },
    include: { video: true },
    take: 200
  });

  const value = arrange<Recommendation>(
    rows.map(row => ({
      videoId: row.videoId,
      youtubeVideoId: row.video.youtubeVideoId,
      title: row.video.title,
      channelName: row.video.channelName,
      thumbnailUrl: row.video.thumbnailUrl,
      durationSeconds: row.video.durationSeconds,
      category: row.category,
      priority: row.priority,
      totalScore: row.totalScore ?? 0,
      covers: [row.conceptId ?? 'question'],
      checkedBy: row.reviewedById ? ('TEAM' as const) : ('AI' as const)
    }))
  );
  if (cache.size >= MAX_ENTRIES) cache.clear();
  cache.set(key, { at: Date.now(), value });
  return value;
}
