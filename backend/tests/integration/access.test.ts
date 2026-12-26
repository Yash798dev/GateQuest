import { describeDb, prisma, request, app, resetData, newStudent, makeAdmin, TestDevice, DAY, seedQuestion } from '../helpers/db';
import { __testClock } from '../../src/services/clock';

const EMAIL = 'learner@example.com';

describeDb('feature access (free vs premium)', () => {
  let q: Awaited<ReturnType<typeof seedQuestion>>;
  beforeEach(async () => {
    await resetData();
    q = await seedQuestion();
  });

  const expire = async (device: TestDevice) => {
    __testClock.advance(8 * DAY);
    expect((await device.login(EMAIL)).status).toBe(200);
  };
  const answer = (d: TestDevice) => d.post('/api/practice/answer', { questionId: q.question.id, answer: 'B', practiceMode: 'custom' });

  it('during the trial every premium feature works', async () => {
    const { device } = await newStudent(EMAIL);
    const practice = await answer(device);
    expect(practice.status).toBe(200);
    expect(practice.body.explanation).toBe('Merge sort always divides in half.');
    expect(practice.body.whyOthersAreWrong).toEqual({ B: 'Bubble sort is O(n^2).' });
    expect(practice.body.locked).toEqual({ explanation: false, incorrectOptions: false });
    expect((await device.post('/api/mock-tests', { sessionId: q.session.id })).status).toBe(201);
    expect((await device.post('/api/ai-tutor/ask', { question: 'merge sort' })).status).toBe(200);
    expect((await device.get('/api/analytics/me')).status).toBe(200);
  });

  it('Journey 2: after expiry free features stay open and premium ones are locked on the server', async () => {
    const { device } = await newStudent(EMAIL);
    await expire(device);

    // ----- still free -----
    const browse = await device.get('/api/questions');
    expect(browse.status).toBe(200);
    expect(browse.body.total).toBe(1);
    expect((await device.get(`/api/questions/${q.question.id}`)).status).toBe(200);
    expect((await device.get('/api/catalog')).status).toBe(200);
    expect((await device.get('/api/home')).status).toBe(200);

    const practice = await answer(device);
    expect(practice.status).toBe(200); // basic practice + saved attempt
    expect(practice.body.saved).toBe(true);
    expect(practice.body.isCorrect).toBe(false);
    expect(practice.body.correctAnswers).toEqual(['A']); // basic answer key stays free
    // ----- premium content withheld -----
    expect(practice.body.explanation).toBeNull();
    expect(practice.body.whyOthersAreWrong).toEqual({});
    expect(practice.body.optionExplanations).toEqual([]);
    expect(practice.body.locked).toEqual({ explanation: true, incorrectOptions: true });
    expect(JSON.stringify(practice.body)).not.toContain('Merge sort always');
    expect(JSON.stringify(practice.body)).not.toContain('Bubble sort is');

    const stateless = await device.post(`/api/questions/${q.question.id}/answer`, { answer: 'A' });
    expect(stateless.status).toBe(200);
    expect(stateless.body.explanation).toBeNull();
    expect(stateless.body.locked.explanation).toBe(true);

    // ----- hard locks -----
    const mock = await device.post('/api/mock-tests', { sessionId: q.session.id });
    expect(mock.status).toBe(403);
    expect(mock.body).toMatchObject({ code: 'PREMIUM_REQUIRED', trialEnded: true });
    expect(mock.body.upsell).toMatchObject({ pricePaise: 19900, currency: 'INR', durationDays: 30 });
    expect(mock.body.feature.key).toBe('mock_test.start');
    expect(await prisma.mockTest.count()).toBe(0);

    const ai = await device.post('/api/ai-tutor/ask', { question: 'merge sort' });
    expect(ai.status).toBe(403);
    expect(ai.body.code).toBe('PREMIUM_REQUIRED');
    expect((await device.get('/api/analytics/me')).status).toBe(403);
  });

  it('AI authorization happens BEFORE any retrieval or external call', async () => {
    const { device } = await newStudent(EMAIL);
    await expire(device);
    const findMany = jest.spyOn(prisma.question, 'findMany');
    const fetchSpy = jest.spyOn(global, 'fetch');
    findMany.mockClear();
    const res = await device.post('/api/ai-tutor/ask', { question: 'merge sort' });
    expect(res.status).toBe(403);
    expect(findMany).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    findMany.mockRestore();
    fetchSpy.mockRestore();
  });

  it('anonymous callers cannot reach the AI tutor', async () => {
    const res = await request(app).post('/api/ai-tutor/ask').send({ question: 'merge sort' });
    expect(res.status).toBe(401);
  });

  it('anonymous grading never returns explanations', async () => {
    const res = await request(app).post(`/api/questions/${q.question.id}/answer`).send({ answer: 'A' });
    expect(res.status).toBe(200);
    expect(res.body.explanation).toBeNull();
    expect(res.body.whyOthersAreWrong).toEqual({});
  });

  it('an already-started mock test can still be saved, submitted and reviewed after expiry (explanations locked)', async () => {
    const { device } = await newStudent(EMAIL);
    const started = await device.post('/api/mock-tests', { sessionId: q.session.id });
    expect(started.status).toBe(201);
    const id = started.body.id;
    await expire(device);

    expect((await device.put(`/api/mock-tests/${id}/answer`, { questionId: q.question.id, answer: 'A' })).status).toBe(200);
    expect((await device.post(`/api/mock-tests/${id}/submit`)).status).toBe(200);
    expect((await device.get('/api/mock-tests')).status).toBe(200);
    const result = await device.get(`/api/mock-tests/${id}/result`);
    expect(result.status).toBe(200);
    expect(result.body.marksObtained).toBe(1);
    expect(result.body.questions[0].solution.correctAnswers).toEqual(['A']); // basic key visible
    expect(result.body.questions[0].solution.explanation).toBeNull();
    expect(result.body.questions[0].solution.locked.explanation).toBe(true);
  });

  it('paid premium unlocks everything again', async () => {
    const { device, userId } = await newStudent(EMAIL);
    await expire(device);
    await prisma.userSubscription.update({ where: { userId }, data: { premiumStartedAt: new Date(), premiumExpiresAt: new Date(Date.now() + 30 * DAY) } });
    __testClock.reset();
    __testClock.advance(8 * DAY);
    expect((await device.post('/api/mock-tests', { sessionId: q.session.id })).status).toBe(201);
    expect((await answer(device)).body.explanation).toBe('Merge sort always divides in half.');
    expect((await device.post('/api/ai-tutor/ask', { question: 'merge sort' })).status).toBe(200);
  });

  it('Journey 2 locked experience carries what the UI needs', async () => {
    const { device } = await newStudent(EMAIL);
    await expire(device);
    const s = await device.get('/api/billing/status');
    expect(s.body.entitlement).toMatchObject({ tier: 'FREE', trial: { status: 'EXPIRED' } });
    const locked = s.body.features.filter((f: any) => f.accessType === 'PREMIUM' && !f.allowed && f.enabled).map((f: any) => f.key);
    expect(locked).toEqual(expect.arrayContaining(['mock_test.start', 'explanation.view', 'incorrect_options.view', 'ai_tutor.use', 'advanced_analytics.view']));
    const free = s.body.features.filter((f: any) => f.accessType === 'FREE');
    expect(free.every((f: any) => f.allowed)).toBe(true);
    expect(s.body.plan).toMatchObject({ pricePaise: 19900, durationDays: 30, currency: 'INR' });
  });

  it('features that are not built yet (AI answer writing / evaluation) are registered, premium and disabled', async () => {
    const { device } = await newStudent(EMAIL);
    const s = await device.get('/api/billing/status');
    for (const key of ['ai_answer_writing.use', 'ai_answer_evaluation.use']) {
      const f = s.body.features.find((x: any) => x.key === key);
      expect(f).toMatchObject({ accessType: 'PREMIUM', enabled: false, allowed: false });
    }
  });

  it('cannot read another user\'s subscription: the endpoint only ever reports the caller', async () => {
    const a = await newStudent('a@example.com');
    const b = await newStudent('b@example.com', 'Phone');
    await prisma.userSubscription.update({ where: { userId: a.userId }, data: { premiumExpiresAt: new Date(Date.now() + 10 * DAY) } });
    const res = await b.device.get(`/api/billing/status?userId=${a.userId}`);
    expect(res.body.entitlement.premium.active).toBe(false);
    expect((await b.device.get(`/api/progress/${a.userId}`)).status).not.toBe(200);
  });

  it('revoked device cannot reach premium APIs', async () => {
    const { device, userId } = await newStudent(EMAIL);
    await prisma.deviceRegistration.updateMany({ where: { userId }, data: { status: 'REVOKED' } });
    const res = await device.post('/api/ai-tutor/ask', { question: 'merge sort' });
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('DEVICE_REVOKED');
  });

  it('deactivated accounts lose access immediately', async () => {
    const { device, userId } = await newStudent(EMAIL);
    await prisma.user.update({ where: { id: userId }, data: { isActive: false } });
    expect((await device.get('/api/auth/me')).status).toBe(401);
  });

  it('admins configure features server-side: disable AI, or make explanations free', async () => {
    const student = await newStudent(EMAIL);
    const admin = await makeAdmin();
    await expire(student.device);
    expect((await admin.device.login('admin@test.local')).status).toBe(200); // admin's idle session lapsed with the clock jump

    const noConfirm = await admin.device.put('/api/admin/billing/features/explanation.view', { accessType: 'FREE' });
    expect(noConfirm.status).toBe(400);

    expect((await admin.device.put('/api/admin/billing/features/explanation.view', { accessType: 'FREE', confirm: true })).status).toBe(200);
    expect((await answer(student.device)).body.explanation).toBe('Merge sort always divides in half.');

    expect((await admin.device.put('/api/admin/billing/features/mock_test.start', { isEnabled: false, confirm: true })).status).toBe(200);
    const mock = await admin.device.post('/api/mock-tests', { sessionId: q.session.id });
    expect(mock.status).toBe(403);
    expect(mock.body.code).toBe('FEATURE_DISABLED'); // even admins are blocked by the master switch
    expect(await prisma.auditLog.count({ where: { action: 'FEATURE_CONFIG_UPDATED' } })).toBe(2);
  });

  it('admins keep full access without paying', async () => {
    const admin = await makeAdmin();
    __testClock.advance(40 * DAY);
    expect((await admin.device.login('admin@test.local')).status).toBe(200);
    expect((await admin.device.post('/api/mock-tests', { sessionId: q.session.id })).status).toBe(201);
  });
});
