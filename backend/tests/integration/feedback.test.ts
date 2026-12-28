import { TestDevice, describeDb, prisma, resetData } from '../helpers/db';

describeDb('feedback', () => {
  beforeEach(async () => {
    await resetData();
  });

  const account = async (email: string, isAdmin = false) => {
    const device = new TestDevice(`${email} laptop`);
    expect((await device.register(email)).status).toBe(201);
    if (isAdmin) await prisma.user.update({ where: { email }, data: { isAdmin: true } });
    return device;
  };

  it('delivers a user message to the administrator, who can resolve it', async () => {
    const student = await account('student@test.local');
    const admin = await account('admin@test.local', true);

    const sent = await student.post('/api/feedback', { kind: 'Problem', rating: 4, message: '  The timer is wrong.  ' });
    expect(sent.status).toBe(201);

    const inbox = await admin.get('/api/admin/feedback?status=new');
    expect(inbox.status).toBe(200);
    expect(inbox.body.unresolved).toBe(1);
    expect(inbox.body.feedback[0]).toMatchObject({ kind: 'Problem', rating: 4, message: 'The timer is wrong.', accountEmail: 'student@test.local' });

    expect((await admin.patch(`/api/admin/feedback/${sent.body.id}`, { resolved: true })).status).toBe(200);
    expect((await admin.get('/api/admin/feedback?status=new')).body.total).toBe(0);
    expect((await admin.get('/api/admin/feedback?status=resolved')).body.total).toBe(1);
  });

  it('keeps the inbox from ordinary users and rejects bad input', async () => {
    const student = await account('student@test.local');
    expect((await student.get('/api/admin/feedback')).status).toBe(403);
    expect((await student.patch('/api/admin/feedback/x', { resolved: true })).status).toBe(403);

    for (const bad of [{ kind: 'Spam', message: 'hi' }, { kind: 'Idea', message: '   ' }, { kind: 'Idea', message: 'x'.repeat(1501) }, { kind: 'Idea', message: 'hi', rating: 9 }]) {
      expect((await student.post('/api/feedback', bad)).status).toBe(400);
    }
    expect(await prisma.feedback.count()).toBe(0);
  });
});
