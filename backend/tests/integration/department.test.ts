import { TestDevice, app, describeDb, prisma, request, resetData, seedQuestion } from '../helpers/db';

/** An ECE paper in the SAME year as the seeded CS one, sharing a subject row with it. */
async function seedEceQuestion(subjectId: string) {
  const exam = await prisma.exam.create({ data: { year: 2024, departmentCode: 'EC', departmentName: 'Electronics and Communication' } });
  const paper = await prisma.paper.create({ data: { examId: exam.id, paperCode: 'EC', paperName: 'Electronics and Communication', totalMarks: 100, durationMinutes: 180 } });
  const session = await prisma.session.create({ data: { paperId: paper.id, sessionNumber: 7 } });
  const topic = await prisma.topic.create({ data: { subjectId, topicCode: 'MOSFET', topicName: 'MOSFET' } });
  const question = await prisma.question.create({
    data: {
      sessionId: session.id, subjectId, topicId: topic.id, questionNumber: 1, section: 'EC', type: 'MCQ', marks: 1,
      questionText: 'Which MOSFET region gives a constant drain current?', difficulty: 'Easy', schemaVersion: '1', originalJsonHash: 'h2',
      options: { create: [{ optionLabel: 'A', optionText: 'Saturation' }, { optionLabel: 'B', optionText: 'Triode' }] },
      answerKeys: { create: [{ answer: 'A', verificationStatus: 'verified' }] },
      explanation: { create: { explanationText: 'In saturation the channel is pinched off.' } }
    }
  });
  return { question, session, topic };
}

describeDb('department separation (CS / ECE)', () => {
  let cs: { id: string; sessionId: string };
  let ec: { id: string; sessionId: string };

  let admin: TestDevice | null = null;

  beforeEach(async () => {
    admin = null;
    await resetData();
    const seeded = await seedQuestion();
    const other = await seedEceQuestion(seeded.question.subjectId);
    cs = { id: seeded.question.id, sessionId: seeded.session.id };
    ec = { id: other.question.id, sessionId: other.session.id };
  });

  const student = async (department: string) => {
    const device = new TestDevice(`${department} laptop`);
    const res = await device.register(`${department.toLowerCase()}@test.local`, 'Password123!', { targetDepartment: department });
    expect(res.status).toBe(201);
    expect(res.body.user.targetDepartment).toBe(department);
    return device;
  };

  /** The student asks in the profile; an administrator approves. */
  const approveMove = async (device: TestDevice, to: string) => {
    const asked = await device.put('/api/auth/profile', { targetDepartment: to });
    expect(asked.body.departmentRequest).toMatchObject({ status: 'PENDING', toDepartment: to });
    const reviewer = await adminDevice();
    expect((await reviewer.post(`/api/admin/department-requests/${asked.body.departmentRequest.id}/approve`)).status).toBe(200);
  };

  const adminDevice = async () => {
    if (admin) return admin;
    const device = new TestDevice('Admin laptop');
    expect((await device.register('admin@test.local')).status).toBe(201);
    await prisma.user.update({ where: { email: 'admin@test.local' }, data: { isAdmin: true } });
    admin = device;
    return device;
  };

  it('keeps the registered department until an administrator approves the change', async () => {
    const device = await student('CS');
    const first = await device.put('/api/auth/profile', { targetDepartment: 'EC', displayName: 'Still CS' });
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ targetDepartment: 'CS', displayName: 'Still CS' });
    expect(first.body.departmentRequest).toMatchObject({ status: 'PENDING', fromDepartment: 'CS', toDepartment: 'EC' });
    // saving again does not pile up requests, and ECE stays closed
    await device.put('/api/auth/profile', { targetDepartment: 'EC' });
    expect(await prisma.departmentChangeRequest.count()).toBe(1);
    expect((await device.get(`/api/questions/${ec.id}`)).status).toBe(404);
    expect((await device.get('/api/auth/me')).body.targetDepartment).toBe('CS');

    const id = first.body.departmentRequest.id;
    expect((await device.get('/api/admin/department-requests')).status).toBe(403);
    expect((await device.post(`/api/admin/department-requests/${id}/approve`)).status).toBe(403);

    const reviewer = await adminDevice();
    const list = (await reviewer.get('/api/admin/department-requests?status=PENDING')).body;
    expect(list.total).toBe(1);
    expect(list.requests[0]).toMatchObject({ accountEmail: 'cs@test.local', toDepartment: 'EC' });

    expect((await reviewer.post(`/api/admin/department-requests/${id}/reject`, { note: 'Ask again with your hall ticket' })).status).toBe(200);
    expect((await reviewer.post(`/api/admin/department-requests/${id}/approve`)).status).toBe(409);
    const me = (await device.get('/api/auth/me')).body;
    expect(me.targetDepartment).toBe('CS');
    expect(me.departmentRequest).toMatchObject({ status: 'REJECTED', decisionNote: 'Ask again with your hall ticket' });

    await approveMove(device, 'EC');
    expect((await device.get('/api/auth/me')).body.targetDepartment).toBe('EC');
    expect((await device.get(`/api/questions/${ec.id}`)).status).toBe(200);
    expect((await device.get(`/api/questions/${cs.id}`)).status).toBe(404);
  });

  it('requires a known department at registration', async () => {
    const device = new TestDevice();
    expect((await device.register('a@test.local', 'Password123!', { targetDepartment: '' })).body.code).toBe('DEPARTMENT_REQUIRED');
    expect((await device.register('a@test.local', 'Password123!', { targetDepartment: 'ME' })).status).toBe(400);
  });

  it.each([['CS'], ['EC']])('%s students only ever receive their own department', async department => {
    const device = await student(department);
    const own = department === 'CS' ? cs : ec;
    const foreign = department === 'CS' ? ec : cs;
    const onlyOwn = (ids: string[]) => expect(ids).toEqual([own.id]);

    onlyOwn((await device.get('/api/questions')).body.questions.map((q: any) => q.id));
    // a query parameter cannot widen the scope
    expect((await device.get(`/api/questions?department=${department === 'CS' ? 'EC' : 'CS'}`)).body.total).toBe(0);
    expect((await device.get('/api/questions/random')).body.id).toBe(own.id);
    onlyOwn((await device.post('/api/practice/start', { mode: 'custom', filters: {} })).body.questions.map((q: any) => q.id));

    const catalog = (await device.get('/api/catalog')).body;
    expect(catalog.exams.map((e: any) => e.departmentCode)).toEqual([department]);
    expect(catalog.subjects).toHaveLength(1);
    expect(catalog.subjects[0].questionCount).toBe(1);
    expect(catalog.topics).toHaveLength(1);
    const filters = (await device.get('/api/questions/filters')).body;
    expect(filters.totalQuestions).toBe(1);
    expect(filters.papers.map((p: any) => p.departmentCode)).toEqual([department]);
    expect((await device.get('/api/home')).body.stats.totalQuestions).toBe(1);

    expect((await device.get(`/api/questions/${own.id}`)).status).toBe(200);
    expect((await device.get(`/api/questions/${foreign.id}`)).status).toBe(404);
    expect((await device.post(`/api/questions/${foreign.id}/answer`, { answer: 'A' })).status).toBe(404);
    expect((await device.post('/api/practice/answer', { questionId: foreign.id, answer: 'A' })).status).toBe(404);
    expect((await device.post('/api/bookmarks', { questionId: foreign.id })).status).toBe(404);
    expect((await device.post('/api/mistakes', { questionId: foreign.id })).status).toBe(404);
    expect((await device.post('/api/mock-tests', { sessionId: foreign.sessionId })).status).toBe(404);
    const tutor = await device.post('/api/ai-tutor/ask', { question: 'MOSFET sorting drain algorithm', questionId: foreign.id });
    expect(tutor.status).toBe(200);
    expect(tutor.body.sources.map((s: any) => s.questionId ?? s.id)).not.toContain(foreign.id);
  });

  it('keeps activity of each department apart when a student switches in the profile', async () => {
    const device = await student('CS');
    expect((await device.post('/api/practice/answer', { questionId: cs.id, answer: 'B' })).status).toBe(200);
    expect((await device.post('/api/bookmarks', { questionId: cs.id })).status).toBe(201);
    expect((await device.post('/api/notes', { title: 'n', content: 'c', questionId: cs.id })).status).toBe(201);
    const mock = await device.post('/api/mock-tests', { sessionId: cs.sessionId });
    expect(mock.status).toBe(201);

    expect((await device.put('/api/auth/profile', { targetDepartment: 'XX' })).status).toBe(400);
    await approveMove(device, 'EC');

    expect((await device.get('/api/bookmarks')).body.total).toBe(0);
    expect((await device.get('/api/mistakes')).body.counts.total).toBe(0);
    expect((await device.get('/api/notes')).body.total).toBe(0);
    expect((await device.get('/api/mock-tests')).body.mockTests).toEqual([]);
    expect((await device.get(`/api/mock-tests/${mock.body.id}`)).status).toBe(404);
    const home = (await device.get('/api/home')).body;
    expect(home.stats).toMatchObject({ totalAttempts: 0, uniqueAttempted: 0, bookmarkedCount: 0, mistakesTotal: 0 });
    const analytics = (await device.get('/api/analytics/me')).body;
    expect(analytics.totals).toMatchObject({ totalAttempts: 0, availableQuestions: 1 });
    expect((await device.get('/api/questions/paper-progress')).body.years).toEqual({});

    await approveMove(device, 'CS');
    expect((await device.get('/api/bookmarks')).body.total).toBe(1);
    expect((await device.get('/api/mistakes')).body.counts.total).toBe(1);
    expect((await device.get('/api/mock-tests')).body.mockTests).toHaveLength(1);
  });

  it('shows Computer Science to anonymous visitors', async () => {
    const catalog = (await request(app).get('/api/catalog')).body;
    expect(catalog.exams.map((e: any) => e.departmentCode)).toEqual(['CS']);
  });
});
