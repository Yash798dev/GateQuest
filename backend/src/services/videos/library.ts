/** Storing videos from YouTube, discovery within the daily quota, and keeping them fresh. */
import { Prisma, Video } from '@prisma/client';
import prisma from '../../config/database';
import { now } from '../clock';
import { invalidateRecommendations } from './recommend';
import { normalizeText, screen } from './rules';
import { fetchVideos, searchVideoIds, YouTubeError, youtubeKey, YouTubeVideo } from './youtube';

const DAY = 24 * 60 * 60 * 1000;
/** Re-check well inside the 30 days after which a video is hidden. */
const REFRESH_AFTER_MS = 7 * DAY;

export const searchLimit = () => Number(process.env.YOUTUBE_SEARCH_DAILY_LIMIT) || 90;
const quotaDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(now());

export const searchesUsed = async () => (await prisma.videoApiUsage.findUnique({ where: { day: quotaDay() } }))?.searchCalls ?? 0;

/** Counts the call before making it, atomically, so parallel requests cannot overshoot. */
export async function reserveSearch(): Promise<void> {
  const day = quotaDay();
  await prisma.videoApiUsage.createMany({ data: [{ day }], skipDuplicates: true });
  const { count } = await prisma.videoApiUsage.updateMany({
    where: { day, searchCalls: { lt: searchLimit() } },
    data: { searchCalls: { increment: 1 } }
  });
  if (!count) throw new YouTubeError(`The daily limit of ${searchLimit()} searches is used up.`, 'QUOTA');
}

const metadata = (v: YouTubeVideo) => ({
  title: v.title,
  description: v.description,
  channelId: v.channelId,
  channelName: v.channelName,
  thumbnailUrl: v.thumbnailUrl,
  durationSeconds: v.durationSeconds,
  publishedAt: v.publishedAt,
  categoryId: v.categoryId,
  hasCaptions: v.hasCaptions,
  embeddable: v.embeddable,
  availability: v.unplayableReason || !v.embeddable ? ('UNAVAILABLE' as const) : ('AVAILABLE' as const),
  unavailableReason: v.unplayableReason ?? (v.embeddable ? null : 'Embedding was turned off'),
  lastCheckedAt: now()
});

/** A retitled or re-cut video is not the one that was approved. */
async function withdrawIfChanged(old: Video, next: YouTubeVideo): Promise<boolean> {
  if (normalizeText(next.title) === normalizeText(old.title) && Math.abs(next.durationSeconds - old.durationSeconds) <= 5) return false;
  const { count } = await prisma.videoMapping.updateMany({
    where: { videoId: old.id, status: { in: ['VERIFIED', 'HUMAN_REVIEWED'] } },
    data: { status: 'NEEDS_REVERIFICATION' }
  });
  if (!count) return false;
  await prisma.videoReviewLog.create({
    data: { videoId: old.id, action: 'CHANGED_ON_YOUTUBE', status: 'NEEDS_REVERIFICATION', note: `Was "${old.title}" (${old.durationSeconds}s)` }
  });
  return true;
}

export async function saveVideo(v: YouTubeVideo, source: string): Promise<Video> {
  const old = await prisma.video.findUnique({ where: { youtubeVideoId: v.youtubeVideoId } });
  if (old && (await withdrawIfChanged(old, v))) invalidateRecommendations();
  return prisma.video.upsert({
    where: { youtubeVideoId: v.youtubeVideoId },
    update: metadata(v),
    create: { youtubeVideoId: v.youtubeVideoId, source, ...metadata(v) }
  });
}

let discovering = false;

/** Searches YouTube for one concept and queues what passes basic screening. Publishes nothing. */
export async function discover(conceptId: string, actorId: string) {
  const concept = await prisma.videoConcept.findUnique({ where: { id: conceptId }, include: { topic: { include: { subject: true } } } });
  if (!concept) return null;
  if (!youtubeKey()) throw new YouTubeError('YOUTUBE_API_KEY is not set on the server.', 'NOT_CONFIGURED');
  if (discovering) throw new YouTubeError('A discovery search is already running.', 'REJECTED');
  discovering = true;
  try {
    const subject = concept.topic?.subject.subjectName ?? '';
    const context = concept.topic?.topicName ?? subject;
    const queries = [`${concept.name} ${context} lecture`, `${concept.name} GATE ${subject} previous year question solution`];
    const ids = new Set<string>();
    for (const query of queries) {
      await reserveSearch();
      (await searchVideoIds(query)).forEach(id => ids.add(id));
    }

    const found = await fetchVideos([...ids]);
    let queued = 0;
    let skipped = 0;
    for (const item of found) {
      const screening = screen(item, concept);
      // Screened out: unplayable, or nothing in the title or description is about the concept.
      if (screening.blockers.length || (!screening.titleMatches.length && !screening.descriptionMatches.length)) {
        skipped++;
        continue;
      }
      const video = await saveVideo(item, 'search');
      const { count } = await prisma.videoMapping.createMany({
        data: [{
          videoId: video.id,
          conceptId,
          category: /solv|pyq|previous year|question/i.test(item.title) ? 'PROBLEM_SOLVING' : 'CONCEPT_EXPLANATION',
          status: 'AUTO_EVALUATED',
          screening: screening as unknown as Prisma.InputJsonValue
        }],
        skipDuplicates: true
      });
      if (!count) continue;
      queued++;
      await prisma.videoReviewLog.create({ data: { videoId: video.id, action: 'DISCOVERED', status: 'AUTO_EVALUATED', actorId } });
    }
    return { found: found.length, queued, skipped };
  } finally {
    discovering = false;
  }
}

let maintaining = false;

/**
 * Re-checks videos not confirmed for a week. Gone or unplayable videos are hidden; a materially changed
 * video loses its approval until someone looks again. Nothing is deleted.
 */
export async function runMaintenance(limit = 500) {
  if (maintaining || !youtubeKey()) return { checked: 0, unavailable: 0, changed: 0, skipped: true };
  maintaining = true;
  try {
    const due = await prisma.video.findMany({
      where: { lastCheckedAt: { lt: new Date(now().getTime() - REFRESH_AFTER_MS) } },
      orderBy: { lastCheckedAt: 'asc' },
      take: limit
    });
    let unavailable = 0;
    let changed = 0;
    let checked = 0;
    for (let i = 0; i < due.length; i += 50) {
      const batch = due.slice(i, i + 50);
      // A failed call throws before anything is marked: an outage must not hide good videos.
      const fresh = new Map((await fetchVideos(batch.map(v => v.youtubeVideoId))).map(v => [v.youtubeVideoId, v]));
      for (const old of batch) {
        checked++;
        const next = fresh.get(old.youtubeVideoId);
        const data = next ? metadata(next) : { availability: 'UNAVAILABLE' as const, unavailableReason: 'Deleted or private', lastCheckedAt: now() };
        await prisma.video.update({ where: { id: old.id }, data });
        if (data.availability === 'UNAVAILABLE') {
          if (old.availability === 'AVAILABLE') {
            unavailable++;
            await prisma.videoReviewLog.create({ data: { videoId: old.id, action: 'UNAVAILABLE', note: data.unavailableReason } });
          }
          continue;
        }
        if (next && (await withdrawIfChanged(old, next))) changed++;
      }
    }
    if (unavailable || changed) {
      await prisma.notification.create({
        data: {
          audience: 'ADMIN',
          type: 'VIDEO_CHECK',
          title: 'Video lessons need attention',
          body: `${unavailable} became unavailable and ${changed} changed on YouTube.`,
          data: { unavailable, changed }
        }
      });
    }
    if (checked) invalidateRecommendations();
    return { checked, unavailable, changed, skipped: false };
  } finally {
    maintaining = false;
  }
}
