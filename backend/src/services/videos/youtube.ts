/**
 * The only code that talks to YouTube, and only through the official Data API v3 with a server-side key.
 * There is no transcript call on purpose: captions.download works only for videos you can edit.
 */
const API = 'https://www.googleapis.com/youtube/v3';
const RETRIES = 3;
const TIMEOUT_MS = 10_000;

export class YouTubeError extends Error {
  constructor(message: string, public kind: 'NOT_CONFIGURED' | 'QUOTA' | 'UNREACHABLE' | 'REJECTED') {
    super(message);
  }
}

export interface YouTubeVideo {
  youtubeVideoId: string;
  title: string;
  description: string;
  channelId: string;
  channelName: string;
  thumbnailUrl: string;
  durationSeconds: number;
  publishedAt: Date;
  categoryId: string | null;
  hasCaptions: boolean;
  embeddable: boolean;
  /** null when students in India can play it; otherwise why not. */
  unplayableReason: string | null;
  isLive: boolean;
}

type FetchLike = (url: string, init?: { signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<any> }>;

let fetcher: FetchLike = (url, init) => fetch(url, init);
let sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
export function setYouTubeTransportForTests(next: FetchLike | null, nextSleep?: (ms: number) => Promise<void>) {
  fetcher = next ?? ((url, init) => fetch(url, init));
  sleep = nextSleep ?? (ms => new Promise<void>(resolve => setTimeout(resolve, ms)));
}

export const youtubeKey = () => process.env.YOUTUBE_API_KEY?.trim() || '';

async function call(path: string, params: Record<string, string>): Promise<any> {
  const key = youtubeKey();
  if (!key) throw new YouTubeError('YOUTUBE_API_KEY is not set on the server.', 'NOT_CONFIGURED');
  const url = `${API}/${path}?${new URLSearchParams({ ...params, key })}`;

  // Temporary failures (network, 5xx, burst limits) back off 0.5 s then 1 s. A spent quota is never retried.
  for (let attempt = 1; ; attempt++) {
    let status = 0;
    let reason = '';
    try {
      const response = await fetcher(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (response.ok) return await response.json();
      status = response.status;
      const body = await response.json().catch(() => null);
      reason = String(body?.error?.errors?.[0]?.reason ?? '');
    } catch {
      status = 0;
    }
    if (reason === 'quotaExceeded' || reason === 'dailyLimitExceeded') {
      throw new YouTubeError("Today's YouTube quota is used up. It resets at midnight Pacific time.", 'QUOTA');
    }
    const temporary = status === 0 || status >= 500 || status === 429 || reason === 'rateLimitExceeded';
    // The URL carries the key, so it never goes into an error message or a log.
    if (!temporary) throw new YouTubeError(`YouTube refused the request (${status}${reason ? `, ${reason}` : ''}).`, 'REJECTED');
    if (attempt >= RETRIES) throw new YouTubeError('YouTube could not be reached. Try again later.', 'UNREACHABLE');
    await sleep(500 * 2 ** (attempt - 1));
  }
}

export function parseDuration(iso: string): number {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso ?? '');
  if (!m) return 0;
  const [d, h, min, s] = m.slice(1).map(v => Number(v ?? 0));
  return d * 86400 + h * 3600 + min * 60 + s;
}

/** Accepts a watch, share, shorts or embed link, or a bare 11-character id. */
export function parseVideoId(input: string): string | null {
  const text = input.trim();
  if (/^[\w-]{11}$/.test(text)) return text;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www|m)\./, '');
  let id: string | null = null;
  if (host === 'youtu.be') id = url.pathname.split('/')[1] ?? null;
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    id = url.pathname === '/watch' ? url.searchParams.get('v') : (/^\/(?:embed|shorts|live)\/([^/]+)/.exec(url.pathname)?.[1] ?? null);
  }
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}

function toVideo(item: any): YouTubeVideo {
  const snippet = item.snippet ?? {};
  const details = item.contentDetails ?? {};
  const status = item.status ?? {};
  const region = details.regionRestriction ?? {};
  const blockedInIndia = region.blocked?.includes('IN') || (region.allowed && !region.allowed.includes('IN'));
  const unplayable =
    status.privacyStatus !== 'public' ? 'Not public'
    : status.uploadStatus && status.uploadStatus !== 'processed' ? 'Upload is not available'
    : blockedInIndia ? 'Blocked in India'
    : details.contentRating?.ytRating === 'ytAgeRestricted' ? 'Age restricted'
    : null;
  const thumbs = snippet.thumbnails ?? {};
  return {
    youtubeVideoId: item.id,
    title: String(snippet.title ?? ''),
    description: String(snippet.description ?? '').slice(0, 5000),
    channelId: String(snippet.channelId ?? ''),
    channelName: String(snippet.channelTitle ?? ''),
    thumbnailUrl: (thumbs.high ?? thumbs.medium ?? thumbs.default)?.url ?? '',
    durationSeconds: parseDuration(details.duration),
    publishedAt: new Date(snippet.publishedAt ?? 0),
    categoryId: snippet.categoryId ?? null,
    hasCaptions: details.caption === 'true',
    embeddable: status.embeddable === true,
    unplayableReason: unplayable,
    isLive: Boolean(snippet.liveBroadcastContent && snippet.liveBroadcastContent !== 'none')
  };
}

/** Up to 50 ids per unit of quota. Ids YouTube no longer returns are deleted or private. */
export async function fetchVideos(ids: string[]): Promise<YouTubeVideo[]> {
  const out: YouTubeVideo[] = [];
  for (let i = 0; i < ids.length; i += 50) {
    const data = await call('videos', { part: 'snippet,contentDetails,status', id: ids.slice(i, i + 50).join(','), maxResults: '50' });
    out.push(...(data.items ?? []).map(toVideo));
  }
  return out;
}

export async function searchVideoIds(query: string): Promise<string[]> {
  const data = await call('search', {
    part: 'snippet', type: 'video', q: query, maxResults: '25', videoEmbeddable: 'true',
    safeSearch: 'strict', regionCode: 'IN', relevanceLanguage: 'en'
  });
  return (data.items ?? []).map((i: any) => i?.id?.videoId).filter((id: unknown): id is string => typeof id === 'string');
}
