import { DAY, describeDb, makeAdmin, newStudent, prisma, request, app, resetData, seedQuestion } from '../helpers/db';
import { __testClock } from '../../src/services/clock';
import { invalidateRecommendations } from '../../src/services/videos/recommend';
import { setYouTubeTransportForTests } from '../../src/services/videos/youtube';

/** An in-memory YouTube: change `library` to delete, retitle or block videos. */
const library = new Map<string, any>();
const calls = { search: 0, videos: 0 };
let outage = false;
const item = (id: string, title: string, extra: Record<string, any> = {}) => ({
  id,
  snippet: { title, description: `${title} for GATE`, channelId: 'c1', channelTitle: 'Test Channel', categoryId: '27', publishedAt: '2024-01-01T00:00:00Z', thumbnails: { high: { url: `https://i.ytimg.com/vi/${id}/hq.jpg` } } },
  contentDetails: { duration: 'PT20M', caption: 'false', ...extra.contentDetails },
  status: { privacyStatus: 'public', uploadStatus: 'processed', embeddable: true, ...extra.status }
});
const put = (id: string, title: string, extra = {}) => library.set(id, item(id, title, extra));

const ID = { good: 'good0000001', other: 'linear00001', hidden: 'noembed0001', copy: 'copy0000001' };
const full = { concept: 30, content: 25, syllabus: 15, teaching: 15, channel: 10 };
const passed = { watched: true, teachesConcept: true, correct: true, honest: true };

describeDb('video lessons', () => {
  beforeEach(async () => {
    await resetData();
    invalidateRecommendations();
    library.clear();
    calls.search = 0;
    calls.videos = 0;
    outage = false;
    process.env.YOUTUBE_API_KEY = 'test-key';
    process.env.YOUTUBE_SEARCH_DAILY_LIMIT = '4';
    setYouTubeTransportForTests(async url => {
      if (outage) return { ok: false, status: 503, json: async () => ({}) };
      const u = new URL(url);
      if (u.pathname.endsWith('/search')) {
        calls.search++;
        return { ok: true, status: 200, json: async () => ({ items: [...library.keys()].map(videoId => ({ id: { videoId } })) }) };
      }
      calls.videos++;
      const ids = u.searchParams.get('id')!.split(',');
      return { ok: true, status: 200, json: async () => ({ items: ids.map(id => library.get(id)).filter(Boolean) }) };
    }, async () => {});
  });
  afterAll(() => {
    process.env.YOUTUBE_API_KEY = '';
    delete process.env.YOUTUBE_SEARCH_DAILY_LIMIT;
    setYouTubeTransportForTests(null);
    __testClock.reset();
  });

  async function setup() {
    const { question } = await seedQuestion();
    const admin = await makeAdmin();
    await prisma.user.update({ where: { id: admin.userId }, data: { isAdmin: true } });
    const student = await newStudent('s@test.local');
    const concept = await admin.device.post('/api/admin/videos/concepts', {
      departmentCode: 'CS', topicId: question.topicId, name: 'Merge Sort', excludeTerms: ['Linear Search']
    });
    expect(concept.status).toBe(201);
    const tagged = await admin.device.put(`/api/admin/videos/concepts/${concept.body.id}/questions`, { questionIds: [question.id] });
    expect(tagged.body).toEqual({ tagged: 1 });
    return { question, admin: admin.device, student: student.device, conceptId: concept.body.id as string };
  }

  const shown = async (student: any, questionId: string) => {
    const res = await student.get(`/api/questions/${questionId}/videos`);
    expect(res.status).toBe(200);
    return [...res.body.videos, ...res.body.more];
  };

  async function publish(admin: any, conceptId: string, id = ID.good) {
    const added = await admin.post('/api/admin/videos/add', { url: id, conceptId, category: 'CONCEPT_EXPLANATION' });
    expect(added.status).toBe(201);
    const reviewed = await admin.post(`/api/admin/videos/mappings/${added.body.id}/review`, { decision: 'approve', scores: full, checks: passed });
    expect(reviewed.body.status).toBe('VERIFIED');
    return added.body.id as string;
  }

  it('discovers within quota, screens, and publishes nothing until a person approves', async () => {
    const { question, admin, student, conceptId } = await setup();
    put(ID.good, 'Merge Sort full lecture');
    put(ID.other, 'Linear Search basics');
    put(ID.hidden, 'Merge Sort no embed', { status: { embeddable: false } });

    const found = await admin.post('/api/admin/videos/discover', { conceptId });
    expect(found.body).toEqual({ found: 3, queued: 1, skipped: 2 });
    expect(await shown(student, question.id)).toEqual([]);

    const queue = await admin.get('/api/admin/videos/queue');
    expect(queue.body.mappings).toHaveLength(1);
    expect(queue.body.mappings[0]).toMatchObject({ status: 'AUTO_EVALUATED', totalScore: null, screening: { transcriptExamined: false } });

    const id = queue.body.mappings[0].id;
    await admin.post(`/api/admin/videos/mappings/${id}/review`, { decision: 'approve', scores: full, checks: passed });
    const list = await shown(student, question.id);
    expect(list.map(v => v.youtubeVideoId)).toEqual([ID.good]);
    expect(Object.keys(list[0])).not.toContain('totalScore');

    // Two searches per discovery, four allowed: the third run is refused before calling YouTube.
    expect((await admin.post('/api/admin/videos/discover', { conceptId })).body.queued).toBe(0);
    const spent = await admin.post('/api/admin/videos/discover', { conceptId });
    expect(spent.status).toBe(429);
    expect(calls.search).toBe(4);
  });

  it('keeps students and anonymous visitors out of the admin API', async () => {
    const { question, student } = await setup();
    for (const path of ['summary', 'queue', 'concepts']) expect((await student.get(`/api/admin/videos/${path}`)).status).toBe(403);
    expect((await student.post('/api/admin/videos/add', {})).status).toBe(403);
    expect((await request(app).get(`/api/questions/${question.id}/videos`)).status).toBe(401);
  });

  it('rejects a failed correctness check despite full marks, and holds middling scores', async () => {
    const { question, admin, student, conceptId } = await setup();
    put(ID.good, 'Merge Sort lecture');
    const added = await admin.post('/api/admin/videos/add', { url: ID.good, conceptId, category: 'CONCEPT_EXPLANATION' });
    const review = `/api/admin/videos/mappings/${added.body.id}/review`;

    const wrong = await admin.post(review, { decision: 'approve', scores: full, checks: { ...passed, correct: false } });
    expect(wrong.body.status).toBe('REJECTED');
    expect(await shown(student, question.id)).toEqual([]);

    const held = await admin.post(review, { decision: 'approve', scores: { ...full, content: 14 }, checks: passed });
    expect(held.body.status).toBe('HUMAN_REVIEWED');
    expect(await shown(student, question.id)).toEqual([]);

    const confirm = `/api/admin/videos/mappings/${added.body.id}/confirm`;
    expect((await admin.post(confirm, {})).status).toBe(400);
    process.env.VIDEO_SECOND_REVIEWER = 'true';
    expect((await admin.post(confirm, { note: 'fine' })).status).toBe(409);
    delete process.env.VIDEO_SECOND_REVIEWER;
    expect((await admin.post(confirm, { note: 'Short but accurate' })).status).toBe(200);
    expect(await shown(student, question.id)).toHaveLength(1);

    const detail = await admin.get(`/api/admin/videos/mappings/${added.body.id}`);
    expect(detail.body.history.map((h: any) => h.action).sort()).toEqual(['ADDED', 'CONFIRMED', 'REVIEWED', 'REVIEWED']);
    expect(detail.body.history.every((h: any) => h.actor === 'admin@test.local')).toBe(true);
  });

  it('refuses a re-upload of an already published lecture', async () => {
    const { admin, conceptId } = await setup();
    put(ID.good, 'Merge Sort lecture');
    put(ID.copy, 'MERGE SORT lecture!');
    await publish(admin, conceptId);
    const added = await admin.post('/api/admin/videos/add', { url: ID.copy, conceptId, category: 'CONCEPT_EXPLANATION' });
    const res = await admin.post(`/api/admin/videos/mappings/${added.body.id}/review`, { decision: 'approve', scores: full, checks: passed });
    expect(res.status).toBe(409);
  });

  it('collects one opinion per student and removes only when an admin says so', async () => {
    const { question, admin, student, conceptId } = await setup();
    put(ID.good, 'Merge Sort lecture');
    await publish(admin, conceptId);
    const [video] = await shown(student, question.id);
    const url = `/api/videos/${video.id}/feedback`;

    expect((await student.post(url, { questionId: question.id, kind: 'HELPFUL' })).status).toBe(201);
    expect((await student.post(url, { questionId: question.id, kind: 'INCORRECT', note: 'wrong bound' })).status).toBe(201);
    expect((await student.post(url, { questionId: question.id, kind: 'SPAM' })).status).toBe(400);
    expect((await student.post('/api/videos/nope/feedback', { questionId: question.id, kind: 'HELPFUL' })).status).toBe(404);
    expect(await prisma.videoFeedback.count()).toBe(1);
    expect(await shown(student, question.id)).toHaveLength(1);
    expect((await admin.get('/api/admin/videos/queue?status=reported')).body.total).toBe(1);

    expect((await admin.post(`/api/admin/videos/videos/${video.id}/block`, {})).status).toBe(400);
    await admin.post(`/api/admin/videos/videos/${video.id}/block`, { note: 'Incorrect bound' });
    expect(await shown(student, question.id)).toEqual([]);
    expect((await admin.post(`/api/admin/videos/videos/${video.id}/feedback/resolve`, {})).body.resolved).toBe(1);
  });

  it('hides deleted videos, withdraws retitled ones, and ignores outages', async () => {
    const { question, admin, student, conceptId } = await setup();
    put(ID.good, 'Merge Sort lecture');
    put(ID.other, 'Merge Sort problems solved');
    await publish(admin, conceptId, ID.good);
    await publish(admin, conceptId, ID.other);
    expect(await shown(student, question.id)).toHaveLength(2);

    __testClock.advance(8 * DAY);
    // sessions idle out after a day, so sign in again after moving the clock
    await admin.login('admin@test.local');
    await student.login('s@test.local');

    outage = true;
    expect((await admin.post('/api/admin/videos/maintenance')).status).toBe(502);
    expect(await prisma.video.count({ where: { availability: 'UNAVAILABLE' } })).toBe(0);

    outage = false;
    library.delete(ID.good);
    put(ID.other, 'Buy my course now');
    const swept = await admin.post('/api/admin/videos/maintenance');
    expect(swept.body).toMatchObject({ checked: 2, unavailable: 1, changed: 1 });
    expect(await shown(student, question.id)).toEqual([]);
    expect(await prisma.videoMapping.count()).toBe(2);
    expect(await prisma.notification.count({ where: { type: 'VIDEO_CHECK' } })).toBe(1);
  });

  it('hides metadata that has not been re-checked for 30 days', async () => {
    const { question, admin, student, conceptId } = await setup();
    put(ID.good, 'Merge Sort lecture');
    await publish(admin, conceptId);
    await prisma.video.updateMany({ data: { lastCheckedAt: new Date(Date.now() - 31 * DAY) } });
    invalidateRecommendations();
    expect(await shown(student, question.id)).toEqual([]);
  });

  it('serves recommendations with no YouTube call, and never across departments', async () => {
    const { question, admin, student, conceptId } = await setup();
    put(ID.good, 'Merge Sort lecture');
    await publish(admin, conceptId);
    calls.videos = 0;
    outage = true;
    const results = await Promise.all(Array.from({ length: 25 }, () => shown(student, question.id)));
    expect(results.every(r => r.length === 1)).toBe(true);
    expect(calls.videos + calls.search).toBe(0);

    await prisma.user.update({ where: { email: 's@test.local' }, data: { targetDepartment: 'EC' } });
    expect((await student.get(`/api/questions/${question.id}/videos`)).status).toBe(404);
  });
});
