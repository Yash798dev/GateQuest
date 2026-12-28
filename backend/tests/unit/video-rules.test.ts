import { arrange, Candidate, judge, mentions, parseScores, screen, sameLecture } from '../../src/services/videos/rules';
import { fetchVideos, parseDuration, parseVideoId, searchVideoIds, setYouTubeTransportForTests } from '../../src/services/videos/youtube';

const binarySearch = { name: 'Binary Search', terms: ['binary searching'], excludeTerms: ['linear search', 'binary search tree'] };
const video = {
  title: 'Binary Search explained', description: 'Time complexity of binary search', durationSeconds: 900,
  embeddable: true, unplayableReason: null, isLive: false, categoryId: '27', hasCaptions: true
};
const full = { concept: 30, content: 25, syllabus: 15, teaching: 15, channel: 10 };
const passed = { watched: true, teachesConcept: true, correct: true, honest: true };

describe('screening', () => {
  it('matches whole phrases only', () => {
    expect(mentions('Paging in OS', 'paging')).toBe(true);
    expect(mentions('Homepaging tricks', 'paging')).toBe(false);
  });

  it('warns about a neighbouring concept and never claims a transcript', () => {
    const result = screen({ ...video, title: 'Linear Search', description: '' }, binarySearch);
    expect(result.confusedWith).toEqual(['linear search']);
    expect(result.warnings.join()).toContain('Neither title nor description');
    expect(result.transcriptExamined).toBe(false);
    expect(screen({ ...video, title: 'Binary Search Tree insertion' }, binarySearch).confusedWith).toEqual(['binary search tree']);
  });

  it('blocks videos that cannot be played or are shorts', () => {
    expect(screen({ ...video, embeddable: false }, binarySearch).blockers).toContain('Cannot be embedded');
    expect(screen({ ...video, durationSeconds: 50 }, binarySearch).blockers).toHaveLength(1);
    expect(screen({ ...video, unplayableReason: 'Blocked in India' }, binarySearch).blockers).toContain('Blocked in India');
  });
});

describe('approval', () => {
  const screening = screen(video, binarySearch);

  it('publishes at 90, holds 80-89 for a second look, rejects below', () => {
    expect(judge(full, passed, screening, 900)).toEqual({ status: 'VERIFIED', total: 100 });
    expect(judge({ ...full, content: 15, teaching: 12 }, passed, screening, 900).status).toBe('HUMAN_REVIEWED');
    expect(judge({ ...full, content: 0 }, passed, screening, 900).status).toBe('REJECTED');
  });

  it('never lets a perfect score override a failed check or blocker', () => {
    for (const key of Object.keys(passed)) {
      expect(judge(full, { ...passed, [key]: false }, screening, 900).status).toBe('REJECTED');
    }
    const blocked = screen({ ...video, embeddable: false }, binarySearch);
    expect(judge(full, passed, blocked, 900).status).toBe('REJECTED');
  });

  it('refuses missing or out-of-range scores', () => {
    expect(parseScores(full)).toEqual(full);
    expect(parseScores({ ...full, concept: 31 })).toBeNull();
    expect(parseScores({ concept: 30 })).toBeNull();
  });
});

describe('what a student sees', () => {
  const c = (videoId: string, category: Candidate['category'], totalScore: number, covers = ['k1'], extra: Partial<Candidate> = {}): Candidate =>
    ({ videoId, title: `Lecture ${videoId}`, durationSeconds: 600, category, priority: 0, totalScore, covers, ...extra });
  const ids = (list: Candidate[]) => list.map(x => x.videoId);

  it('prefers a spread of categories over three of a kind', () => {
    const { top, more } = arrange([
      c('a', 'CONCEPT_EXPLANATION', 99), c('b', 'CONCEPT_EXPLANATION', 98), c('d', 'PROBLEM_SOLVING', 91), c('e', 'ADVANCED_PRACTICE', 90)
    ]);
    expect(ids(top)).toEqual(['a', 'd', 'e']);
    expect(ids(more)).toEqual(['b']);
  });

  it('covers every concept of a multi-concept question first', () => {
    const { top } = arrange([
      c('a', 'CONCEPT_EXPLANATION', 99), c('b', 'CONCEPT_EXPLANATION', 98), c('d', 'PROBLEM_SOLVING', 97), c('z', 'CONCEPT_EXPLANATION', 90, ['k2'])
    ]);
    expect(ids(top)).toContain('z');
  });

  it('drops the same video twice and the same lecture re-uploaded, and never pads', () => {
    const { top, more } = arrange([
      c('a', 'CONCEPT_EXPLANATION', 99), c('a', 'CONCEPT_EXPLANATION', 99, ['k2']),
      c('copy', 'CONCEPT_EXPLANATION', 95, ['k1'], { title: 'LECTURE a!', durationSeconds: 603 })
    ]);
    expect(ids(top)).toEqual(['a']);
    expect(more).toEqual([]);
    expect(sameLecture({ title: 'Paging', durationSeconds: 100 }, { title: 'Paging', durationSeconds: 300 })).toBe(false);
  });
});

describe('YouTube client', () => {
  const reply = (status: number, body: unknown) => ({ ok: status < 300, status, json: async () => body });
  beforeEach(() => { process.env.YOUTUBE_API_KEY = 'secret-key'; });
  afterAll(() => { process.env.YOUTUBE_API_KEY = ''; setYouTubeTransportForTests(null); });

  it('reads links and durations', () => {
    for (const link of ['dQw4w9WgXcQ', 'https://youtu.be/dQw4w9WgXcQ?t=3', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://m.youtube.com/shorts/dQw4w9WgXcQ']) {
      expect(parseVideoId(link)).toBe('dQw4w9WgXcQ');
    }
    expect(parseVideoId('https://evil.example/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(parseDuration('PT1H2M3S')).toBe(3723);
    expect(parseDuration('P0D')).toBe(0);
  });

  it('retries temporary failures with backoff', async () => {
    const waits: number[] = [];
    let n = 0;
    setYouTubeTransportForTests(async () => (++n < 3 ? reply(500, {}) : reply(200, { items: [{ id: { videoId: 'abc' } }] })), async ms => { waits.push(ms); });
    expect(await searchVideoIds('paging')).toEqual(['abc']);
    expect(waits).toEqual([500, 1000]);
  });

  it('does not retry a spent quota and never leaks the key', async () => {
    let n = 0;
    setYouTubeTransportForTests(async () => { n++; return reply(403, { error: { errors: [{ reason: 'quotaExceeded' }] } }); }, async () => {});
    await expect(searchVideoIds('paging')).rejects.toMatchObject({ kind: 'QUOTA' });
    expect(n).toBe(1);
    setYouTubeTransportForTests(async url => { throw new Error('failed ' + url); }, async () => {});
    await expect(fetchVideos(['a'])).rejects.toMatchObject({ kind: 'UNREACHABLE', message: expect.not.stringContaining('secret-key') });
  });

  it('says so when no key is configured', async () => {
    process.env.YOUTUBE_API_KEY = '';
    await expect(searchVideoIds('x')).rejects.toMatchObject({ kind: 'NOT_CONFIGURED' });
  });
});
