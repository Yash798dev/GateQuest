/**
 * The publishing rules, free of database and network so they can be tested on their own.
 *
 * Screening (automatic) only reads the title and description, so it can raise doubts but can never approve.
 * Approval needs a person who watched the video, every correctness check, and a high enough score.
 */
import type { YouTubeVideo } from './youtube';

export const SCORE_MAX = { concept: 30, content: 25, syllabus: 15, teaching: 15, channel: 10 } as const;
export const TECHNICAL_MAX = 5;
export type ReviewerScores = Record<keyof typeof SCORE_MAX, number>;

export const CHECKS = {
  watched: 'I watched the video',
  teachesConcept: 'It actually teaches this concept, not just mentions it',
  correct: 'Definitions, formulas and working are correct',
  honest: 'Title and GATE claims are not misleading, and it is not mainly promotion'
} as const;
export type ReviewerChecks = Record<keyof typeof CHECKS, boolean>;

export type Category = 'CONCEPT_EXPLANATION' | 'PROBLEM_SOLVING' | 'ADVANCED_PRACTICE';
export const CATEGORIES: Category[] = ['CONCEPT_EXPLANATION', 'PROBLEM_SOLVING', 'ADVANCED_PRACTICE'];

export const thresholds = () => ({
  publish: Number(process.env.VIDEO_PUBLISH_SCORE) || 90,
  review: Number(process.env.VIDEO_REVIEW_SCORE) || 80,
  secondReviewer: process.env.VIDEO_SECOND_REVIEWER === 'true'
});

/** YouTube metadata older than this is not shown to students until it has been re-checked. */
export const MAX_METADATA_AGE_MS = 30 * 24 * 60 * 60 * 1000;
/** A human review is queued for another look after this long. */
export const REVIEW_VALID_MS = 180 * 24 * 60 * 60 * 1000;

const MIN_SECONDS = 180;
const MAX_SECONDS = 3 * 60 * 60;

export const normalizeText = (text: string) =>
  text.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Whole-word phrase match: "paging" is not found inside "homepaging". */
export const mentions = (haystack: string, phrase: string) => {
  const needle = normalizeText(phrase);
  return Boolean(needle) && ` ${normalizeText(haystack)} `.includes(` ${needle} `);
};

export interface Screening {
  transcriptExamined: false;
  titleMatches: string[];
  descriptionMatches: string[];
  confusedWith: string[];
  warnings: string[];
  blockers: string[];
}

export function screen(
  video: Pick<YouTubeVideo, 'title' | 'description' | 'durationSeconds' | 'embeddable' | 'unplayableReason' | 'isLive' | 'categoryId' | 'hasCaptions'>,
  concept: { name: string; terms: string[]; excludeTerms: string[] } | null
): Screening {
  const terms = concept ? [concept.name, ...concept.terms] : [];
  const titleMatches = terms.filter(t => mentions(video.title, t));
  const descriptionMatches = terms.filter(t => mentions(video.description, t));
  const confusedWith = concept ? concept.excludeTerms.filter(t => mentions(video.title, t)) : [];
  const warnings: string[] = [];
  const blockers: string[] = [];

  if (!video.embeddable) blockers.push('Cannot be embedded');
  if (video.unplayableReason) blockers.push(video.unplayableReason);
  if (video.isLive) blockers.push('Live or upcoming stream');
  if (video.durationSeconds < MIN_SECONDS) blockers.push('Shorter than 3 minutes');
  if (video.durationSeconds > MAX_SECONDS) warnings.push('Longer than 3 hours: probably a whole course, not one concept');
  if (concept && !titleMatches.length && !descriptionMatches.length) warnings.push('Neither title nor description names the concept');
  if (concept && !titleMatches.length && descriptionMatches.length) warnings.push('Named only in the description');
  if (confusedWith.length) warnings.push(`Title is about a neighbouring concept: ${confusedWith.join(', ')}`);
  if (video.categoryId && video.categoryId !== '27' && video.categoryId !== '28') warnings.push('Not filed under Education or Science & Technology');
  if (!video.hasCaptions) warnings.push('No uploaded captions');

  return { transcriptExamined: false, titleMatches, descriptionMatches, confusedWith, warnings, blockers };
}

export const technicalScore = (screening: Screening, durationSeconds: number) =>
  screening.blockers.length ? 0 : durationSeconds > MAX_SECONDS ? 3 : TECHNICAL_MAX;

export function parseScores(input: unknown): ReviewerScores | null {
  if (!input || typeof input !== 'object') return null;
  const out = {} as ReviewerScores;
  for (const [key, max] of Object.entries(SCORE_MAX)) {
    const value = (input as Record<string, unknown>)[key];
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > max) return null;
    out[key as keyof ReviewerScores] = value;
  }
  return out;
}

export type Verdict =
  | { status: 'VERIFIED' | 'HUMAN_REVIEWED'; total: number }
  | { status: 'REJECTED'; total: number; reason: string };

/** What a completed review leads to. A failed check or blocker rejects whatever the score says. */
export function judge(scores: ReviewerScores, checks: Partial<ReviewerChecks>, screening: Screening, durationSeconds: number): Verdict {
  const total = Object.values(scores).reduce((a, b) => a + b, 0) + technicalScore(screening, durationSeconds);
  const failed = (Object.keys(CHECKS) as (keyof ReviewerChecks)[]).filter(k => checks[k] !== true);
  if (failed.length) return { status: 'REJECTED', total, reason: `Check not passed: ${failed.map(k => CHECKS[k]).join('; ')}` };
  if (screening.blockers.length) return { status: 'REJECTED', total, reason: screening.blockers.join('; ') };
  const t = thresholds();
  if (total < t.review) return { status: 'REJECTED', total, reason: `Score ${total} is below ${t.review}` };
  return { status: total >= t.publish ? 'VERIFIED' : 'HUMAN_REVIEWED', total };
}

/** The same lecture re-uploaded: same words in the title and the same length. */
export const sameLecture = (a: { title: string; durationSeconds: number }, b: { title: string; durationSeconds: number }) =>
  normalizeText(a.title) === normalizeText(b.title) && Math.abs(a.durationSeconds - b.durationSeconds) <= 5;

export interface Candidate {
  videoId: string;
  title: string;
  durationSeconds: number;
  category: Category;
  priority: number;
  totalScore: number;
  /** Concepts of this question the video is approved for; 'question' for a direct assignment. */
  covers: string[];
}

export const INITIAL_SHOWN = 3;

/**
 * Orders approved videos for one question. The first three cover as many of the question's concepts and
 * as many categories as possible; duplicates are dropped; nothing is added to fill a gap.
 */
export function arrange<T extends Candidate>(candidates: T[]): { top: T[]; more: T[] } {
  const rank = (a: T, b: T) =>
    Number(b.covers.includes('question')) - Number(a.covers.includes('question')) ||
    b.priority - a.priority || b.totalScore - a.totalScore || a.videoId.localeCompare(b.videoId);

  const merged = new Map<string, T>();
  for (const c of [...candidates].sort(rank)) {
    const seen = merged.get(c.videoId);
    if (seen) seen.covers = [...new Set([...seen.covers, ...c.covers])];
    else merged.set(c.videoId, { ...c, covers: [...c.covers] });
  }
  const pool: T[] = [];
  for (const c of merged.values()) if (!pool.some(p => sameLecture(p, c))) pool.push(c);

  const top: T[] = [];
  const covered = new Set<string>();
  const categories = new Set<Category>();
  while (top.length < INITIAL_SHOWN && pool.length) {
    const gain = (c: T) => (c.covers.some(x => !covered.has(x)) ? 2 : 0) + (categories.has(c.category) ? 0 : 1);
    let best = 0;
    for (let i = 1; i < pool.length; i++) if (gain(pool[i]) > gain(pool[best])) best = i;
    const [picked] = pool.splice(best, 1);
    top.push(picked);
    picked.covers.forEach(x => covered.add(x));
    categories.add(picked.category);
  }
  top.sort((a, b) => CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category));
  return { top, more: pool };
}
