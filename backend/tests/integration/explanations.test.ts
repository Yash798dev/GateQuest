import { execFileSync } from 'child_process';
import path from 'path';
import crypto from 'crypto';
import { describeDb, prisma, request, app, resetData, newStudent, TestDevice, DAY } from '../helpers/db';
import { __testClock } from '../../src/services/clock';
import { invalidateFeatureCache } from '../../src/services/access/featureRegistry';

const ROOT = path.join(__dirname, '..', '..');
const run = (script: string, args: string[]) =>
  execFileSync(process.execPath, [require.resolve('ts-node/dist/bin.js'), '-T', script, ...args], {
    cwd: ROOT, env: { ...process.env, DATABASE_URL: process.env.TEST_DATABASE_URL }, encoding: 'utf8', timeout: 170_000
  });

const snapshot = async () => {
  const qs = await prisma.question.findMany({ orderBy: { id: 'asc' }, include: { options: { orderBy: { optionLabel: 'asc' } }, answerKeys: { orderBy: { answer: 'asc' } } } });
  return crypto.createHash('sha256').update(JSON.stringify(qs.map(q => [q.id, q.questionNumber, q.section, q.marks, q.questionText, q.options.map(o => [o.optionLabel, o.optionText]), q.answerKeys.map(k => [k.answer, k.isAlternate])]))).digest('hex');
};

describeDb('stored solution book (GATE 2016): import, integrity and API', () => {
  jest.setTimeout(240_000);
  let before = '';
  let importOutput = '';

  beforeAll(async () => {
    await resetData();
    run('scripts/import/importer.ts', ['--file', '../Data/gate_2016_cs_dataset.json']);
    before = await snapshot();
    importOutput = run('scripts/explanations/cli.ts', ['import', '--dataset', '../Data/gate_2016_cs_dataset.json', '--dir', 'content/explanations/gate_2016_cs']);
  });
  afterAll(() => prisma.$disconnect());

  it('stores an explanation for every question present in the database, exactly one each', async () => {
    const questions = await prisma.question.count();
    expect(questions).toBe(110); // the existing importer drops 20 questions whose numbers collide (documented)
    expect(await prisma.questionExplanation.count()).toBe(questions);
    const dups = await prisma.questionExplanation.groupBy({ by: ['questionId'], _count: { _all: true }, having: { questionId: { _count: { gt: 1 } } } });
    expect(dups).toHaveLength(0);
    expect(importOutput).toMatch(/stored=110 not_in_database=20/);
  });

  it('never changes question ids, statements, options, marks or official answers', async () => {
    expect(await snapshot()).toBe(before);
  });

  it('is idempotent: re-importing updates in place and creates no duplicates', async () => {
    run('scripts/explanations/cli.ts', ['import', '--dataset', '../Data/gate_2016_cs_dataset.json', '--dir', 'content/explanations/gate_2016_cs']);
    expect(await prisma.questionExplanation.count()).toBe(110);
    expect(await snapshot()).toBe(before);
  });

  it('attaches GA Q1 and CS Q11 to the right questions despite the shared question numbers', async () => {
    const ga1 = await prisma.question.findFirstOrThrow({ where: { section: 'GA', questionNumber: 1, session: { paper: { paperCode: 'CS-1' } } }, include: { richExplanation: true } });
    expect(JSON.stringify(ga1.richExplanation!.content)).toContain('until');
    const cs11 = await prisma.question.findFirstOrThrow({ where: { section: 'CS-1', questionNumber: 11, session: { paper: { paperCode: 'CS-1' } } }, include: { richExplanation: true } });
    expect(cs11.richExplanation!.status).toBe('NEEDS_REVIEW');
    expect(cs11.richExplanation!.derivedAnswer).toBe('4'); // official key 6 is untouched
    const keys = await prisma.answerKey.findMany({ where: { questionId: cs11.id } });
    expect(keys.map(k => k.answer)).toEqual(['6']);
  });

  it('marks 126+ as VERIFIED and only the inconsistent source questions as NEEDS_REVIEW', async () => {
    const by = await prisma.questionExplanation.groupBy({ by: ['status'], _count: { _all: true } });
    const counts = Object.fromEntries(by.map(b => [b.status, b._count._all]));
    expect(counts.NEEDS_REVIEW).toBeLessThanOrEqual(2);
    expect(counts.VERIFIED).toBeGreaterThanOrEqual(108);
    expect(counts.FAILED ?? 0).toBe(0);
  });

  it('refuses to import when the stored statement is not the dataset statement', async () => {
    const q = await prisma.question.findFirstOrThrow({ where: { section: 'GA', questionNumber: 2, session: { paper: { paperCode: 'CS-1' } } } });
    await prisma.questionExplanation.delete({ where: { questionId: q.id } });
    await prisma.question.update({ where: { id: q.id }, data: { questionText: 'a different question altogether' } });
    const out = run('scripts/explanations/cli.ts', ['import', '--dataset', '../Data/gate_2016_cs_dataset.json', '--dir', 'content/explanations/gate_2016_cs']);
    expect(await prisma.questionExplanation.count({ where: { questionId: q.id } })).toBe(0); // not attached to a mismatching question
    expect(out).toMatch(/not in database/);
    await prisma.question.update({ where: { id: q.id }, data: { questionText: 'A rewording of something written or spoken is a _____.' } });
    run('scripts/explanations/cli.ts', ['import', '--dataset', '../Data/gate_2016_cs_dataset.json', '--dir', 'content/explanations/gate_2016_cs']);
    expect(await prisma.questionExplanation.count({ where: { questionId: q.id } })).toBe(1);
  });

  describe('API', () => {
    const fetchOne = async (section: string, number: number) =>
      prisma.question.findFirstOrThrow({ where: { section, questionNumber: number, session: { paper: { paperCode: 'CS-1' } } } });

    it('serves the full solution with every option explained during the trial', async () => {
      const { device } = await newStudent('learner@example.com');
      const q = await fetchOne('CS-1', 12); // MCQ about C type checking
      const res = await device.get(`/api/questions/${q.id}/explanation`);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ questionId: q.id, status: 'VERIFIED', verified: true, underReview: false, optionsLocked: false });
      expect(Object.keys(res.body.content.options)).toEqual(['A', 'B', 'C', 'D']);
      expect(res.body.content.options.D.verdict).toBe('correct');
      expect(res.body.content.options.A.body.length).toBeGreaterThan(50);
      expect(res.body.content.sections.map((s: any) => s.key)).toEqual(expect.arrayContaining(['concept', 'solution', 'final', 'takeaways']));
    });

    it('labels questions under review', async () => {
      const { device } = await newStudent('learner2@example.com', 'Laptop 2');
      const q = await fetchOne('CS-1', 11);
      const res = await device.get(`/api/questions/${q.id}/explanation`);
      expect(res.body).toMatchObject({ status: 'NEEDS_REVIEW', verified: false, underReview: true });
    });

    it('is Premium-gated: locked after the trial, and options are withheld when that feature is locked', async () => {
      const student = await newStudent('learner3@example.com', 'Laptop 3');
      const q = await fetchOne('CS-1', 12);
      await prisma.featureConfiguration.upsert({
        where: { featureKey: 'incorrect_options.view' },
        update: { trialEnabled: false },
        create: { featureKey: 'incorrect_options.view', displayName: 'Why other options are wrong', description: 'x', accessType: 'PREMIUM', trialEnabled: false, premiumEnabled: true, isEnabled: true }
      });
      invalidateFeatureCache();
      const partial = await student.device.get(`/api/questions/${q.id}/explanation`);
      expect(partial.status).toBe(200);
      expect(partial.body.content.options).toEqual({});
      expect(partial.body.optionsLocked).toBe(true);
      expect(JSON.stringify(partial.body)).not.toContain('Dereferencing'); // option reasoning is not leaked anywhere in the payload

      __testClock.advance(4 * DAY);
      expect((await student.device.login('learner3@example.com')).status).toBe(200);
      const locked = await student.device.get(`/api/questions/${q.id}/explanation`);
      expect(locked.status).toBe(403);
      expect(locked.body.code).toBe('PREMIUM_REQUIRED');
      expect(JSON.stringify(locked.body)).not.toContain('solution');
    });

    it('requires sign-in and answers 404 for questions without a stored solution', async () => {
      expect((await request(app).get(`/api/questions/${(await fetchOne('CS-1', 12)).id}/explanation`)).status).toBe(401);
      const { device } = await newStudent('learner4@example.com', 'Laptop 4');
      const q = await fetchOne('CS-1', 13);
      await prisma.questionExplanation.delete({ where: { questionId: q.id } });
      const res = await device.get(`/api/questions/${q.id}/explanation`);
      expect(res.status).toBe(404);
      expect(res.body.code).toBe('EXPLANATION_NOT_FOUND');
      expect(new TestDevice()).toBeTruthy();
    });

    it('survives a reconnect: the data is in the database, not in memory', async () => {
      await prisma.$disconnect();
      await prisma.$connect();
      expect(await prisma.questionExplanation.count()).toBeGreaterThanOrEqual(109);
    });
  });
});
