import { parseBrevoWebhook, sendEmail } from '../../src/services/engagement/email';

const NAMES = ['EMAIL_PROVIDER', 'EMAIL_API_KEY', 'EMAIL_FROM', 'EMAIL_REPLY_TO'];
const secret = 'a-long-enough-webhook-secret';

describe('Brevo email provider', () => {
  const before = NAMES.map(name => [name, process.env[name]] as const);
  afterEach(() => jest.restoreAllMocks());
  afterAll(() => before.forEach(([name, value]) => (value === undefined ? delete process.env[name] : (process.env[name] = value))));

  it('sends through the HTTPS API and keeps the message id', async () => {
    Object.assign(process.env, { EMAIL_PROVIDER: 'brevo', EMAIL_API_KEY: 'key', EMAIL_FROM: 'GateQuest <hi@example.com>', EMAIL_REPLY_TO: '' });
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue(new Response('{"messageId":"<1@relay>"}', { status: 201 }));
    const result = await sendEmail({ to: 'a@example.com', subject: 'S', html: '<p>h</p>', text: 't', idempotencyKey: 'k' });
    expect(result).toEqual({ ok: true, id: '<1@relay>' });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(init.headers).toMatchObject({ 'api-key': 'key' });
    expect(JSON.parse(init.body as string)).toMatchObject({ sender: { name: 'GateQuest', email: 'hi@example.com' }, to: [{ email: 'a@example.com' }], htmlContent: '<p>h</p>' });
  });

  it('accepts webhook events only with the secret', () => {
    const raw = Buffer.from(JSON.stringify({ event: 'hard_bounce', 'message-id': '<1@relay>' }));
    expect(parseBrevoWebhook(raw, 'wrong', secret)).toBeNull();
    expect(parseBrevoWebhook(raw, '', '')).toBeNull();
    expect(parseBrevoWebhook(raw, secret, secret)).toEqual([{ type: 'bounced', messageId: '<1@relay>' }]);
  });
});
