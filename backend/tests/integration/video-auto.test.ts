import { describeDb, newStudent, prisma, resetData, seedQuestion } from '../helpers/db';
import { resetAutoForTests, runAutoStep } from '../../src/services/videos/auto';
import { setGeminiTransportForTests } from '../../src/services/videos/gemini';
import { invalidateRecommendations } from '../../src/services/videos/recommend';
import { setYouTubeTransportForTests } from '../../src/services/videos/youtube';

const GOOD = 'good0000001';
const WRONG = 'wrong000001';
const reply = (body: unknown, status = 200) => ({ ok: status < 300, status, json: async () => body });
const answer = (value: unknown) => reply({ candidates: [{ content: { parts: [{ text: JSON.stringify(value) }] } }] });
let geminiStatus = 200;
const watched: string[] = [];

describeDb('automatic video lessons', () => {
  beforeEach(async () => {
    await resetData();
    invalidateRecommendations();
    resetAutoForTests();
    geminiStatus = 200;
    watched.length = 0;
    process.env.YOUTUBE_API_KEY = 'y';
    process.env.GEMINI_API_KEY = 'g';
    setYouTubeTransportForTests(async url => {
      const u = new URL(url);
      if (u.pathname.endsWith('/search')) return reply({ items: [GOOD, WRONG].map(videoId => ({ id: { videoId } })) });
      return reply({
        items: u.searchParams.get('id')!.split(',').map(id => ({
          id,
          snippet: { title: `Merge Sort ${id}`, description: '', channelId: 'c', channelTitle: 'C', categoryId: '27', publishedAt: '2024-01-01T00:00:00Z' },
          contentDetails: { duration: id === GOOD ? 'PT20M' : 'PT25M' },
          status: { privacyStatus: 'public', embeddable: true }
        }))
      });
    });
    setGeminiTransportForTests(async (_url, init) => {
      if (geminiStatus !== 200) return reply({ error: { message: 'limit' } }, geminiStatus);
      const video = JSON.parse(init.body).contents[0].parts[0].file_data?.file_uri as string | undefined;
      if (!video) return answer({ concepts: [{ name: 'Merge Sort', otherNames: [], notToBeConfusedWith: ['Quick Sort'], questions: [1, 99] }] });
      watched.push(video.split('=')[1]);
      const bad = video.endsWith(WRONG);
      return answer({
        teachesConcept: true, technicallyCorrect: !bad, misleadingOrPromotional: false, errors: bad ? ['Says merge sort is O(n^2)'] : [],
        scores: { concept: 30, content: 23, syllabus: 14, teaching: 13, channel: 8 }, category: 'CONCEPT_EXPLANATION', summary: 'Good'
      });
    }, async () => {});
  });
  afterAll(() => {
    process.env.YOUTUBE_API_KEY = '';
    process.env.GEMINI_API_KEY = '';
    setYouTubeTransportForTests(null);
    setGeminiTransportForTests(null);
  });

  it('tags, searches, watches and publishes only the correct video, labelled AI', async () => {
    const { question } = await seedQuestion();
    const steps = [];
    for (let i = 0; i < 6; i++) steps.push((await runAutoStep()).did);
    expect(steps).toEqual(['tagged', 'searched', 'judged', 'judged', 'idle', 'idle']);
    expect(watched.sort()).toEqual([GOOD, WRONG]);

    const student = (await newStudent('s@test.local')).device;
    const shown = async () => (await student.get(`/api/questions/${question.id}/videos`)).body.videos;
    const list = await shown();
    expect(list.map((v: any) => [v.youtubeVideoId, v.checkedBy])).toEqual([[GOOD, 'AI']]);

    // two different students reporting an AI-checked video takes it down
    const report = (who: typeof student) => who.post(`/api/videos/${list[0].id}/feedback`, { questionId: question.id, kind: 'INCORRECT' });
    expect((await report(student)).status).toBe(201);
    expect(await shown()).toHaveLength(1);
    await report((await newStudent('t@test.local')).device);
    expect(await shown()).toEqual([]);
  });

  it('says why Gemini failed, keeps the video and tries another first', async () => {
    await seedQuestion();
    await runAutoStep();
    await runAutoStep();
    geminiStatus = 503;
    const first = await runAutoStep();
    expect(first).toMatchObject({ did: 'paused', detail: expect.stringContaining('HTTP 503 from gemini-3.8-flash: limit') });
    geminiStatus = 200;
    resetAutoForTests();
    expect((await runAutoStep()).did).toBe('judged');
    expect(await prisma.videoMapping.count({ where: { status: 'AUTO_EVALUATED' } })).toBe(1);
    const stuck = await prisma.systemSetting.findFirstOrThrow({ where: { key: { startsWith: 'video.auto.failed.' } } });
    const waiting = await prisma.videoMapping.findFirstOrThrow({ where: { status: 'AUTO_EVALUATED' } });
    expect(stuck.key).toBe(`video.auto.failed.${waiting.id}`);
  });

  it('pauses on a used-up limit or bad key without rejecting any video', async () => {
    await seedQuestion();
    await runAutoStep();
    await runAutoStep();
    for (const status of [429, 403]) {
      resetAutoForTests();
      geminiStatus = status;
      // the waiting videos cannot be checked; searching is done; nothing else is left to do
      expect((await runAutoStep()).did).toBe('paused');
    }
    expect(await prisma.videoMapping.count({ where: { status: 'AUTO_EVALUATED' } })).toBe(2);
  });
});
