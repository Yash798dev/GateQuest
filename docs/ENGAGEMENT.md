# Engagement system: setup and admin guide

Push notifications, email reminders, the notification bell, the Daily Brain Challenge and the admin
Engagement Center. Every channel is optional: with its variables missing it is skipped and the rest works.

**Nothing is sent on a schedule.** A campaign goes out only when an administrator presses **Send now**.

## 1. Deploy

Pushing to the deployed branch is enough for the code: the start command already runs
`prisma migrate deploy`, and the migration `20261231000000_engagement` only adds tables, columns and
indexes. Take a database backup first.

`render.yaml` lists the new variables. Render asks for `sync: false` values only when a Blueprint is
first created, so **on an existing service add them yourself** in the backend's Environment page.

| Variable | Secret | Value |
|---|---|---|
| `FRONTEND_URL` | no | Site address, e.g. the static site URL. Used in all links |
| `PUBLIC_API_URL` | no | Backend address without `/api`. Used for one-click unsubscribe |
| `CRON_SECRET` | yes | Optional. Only for calling the jobs endpoint; 16 or more random characters |
| `FIREBASE_API_KEY` | no | Firebase web app config |
| `FIREBASE_PROJECT_ID` | no | Firebase web app config |
| `FIREBASE_MESSAGING_SENDER_ID` | no | Firebase web app config |
| `FIREBASE_APP_ID` | no | Firebase web app config |
| `FIREBASE_VAPID_KEY` | no | Web Push certificate, public key |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | **yes** | Service account key file (JSON, or base64 of it) |
| `EMAIL_PROVIDER` | no | `brevo`, `resend` or `sendgrid` |
| `EMAIL_API_KEY` | **yes** | Provider API key, sending permission only |
| `EMAIL_FROM` | no | `GateQuest <updates@your-domain>` on a verified domain |
| `EMAIL_REPLY_TO` | no | Optional |
| `EMAIL_WEBHOOK_SECRET` | **yes** | See section 3 |
| `ENGAGEMENT_SCHEDULER` | no | Optional. `false` stops the retry and cleanup timer |

The frontend needs no new variables; it reads the public Firebase values from the API.

## 2. Firebase (browser push)

1. In the Firebase console, create a project.
2. Project settings > General > add a **Web app**. Copy `apiKey`, `projectId`, `messagingSenderId`, `appId`.
3. Project settings > Cloud Messaging: check that the Firebase Cloud Messaging API (V1) is enabled, then
   under Web Push certificates generate a key pair and copy the public key (`FIREBASE_VAPID_KEY`).
4. Project settings > Service accounts > Generate new private key. Put the file's content in
   `FIREBASE_SERVICE_ACCOUNT_JSON`, then delete the downloaded file. Never commit it.

All five web values **and** the service account are needed. The site must be served over HTTPS
(localhost also works), with `/firebase-messaging-sw.js` at the root of the site.

## 3. Email

### Brevo

1. Create an account and verify a sender under Senders, domains & dedicated IPs. Authenticate a domain you
   own for reliable delivery; a free-mail sender such as Gmail may be rewritten or filtered.
2. Create an **API key** (not an SMTP key) under SMTP & API. Set `EMAIL_PROVIDER=brevo`, `EMAIL_API_KEY`
   and `EMAIL_FROM` (the verified sender).
3. Under Security > Authorized IPs, turn off blocking of unknown IP addresses for API keys, or the server
   can be refused.
4. Set `EMAIL_WEBHOOK_SECRET` to 16 or more random characters, and add a transactional webhook to
   `<PUBLIC_API_URL>/api/webhooks/email?secret=<EMAIL_WEBHOOK_SECRET>` for delivered, hard bounce, invalid,
   blocked, error, spam, opened, click and unsubscribed. Brevo does not sign webhooks; the secret protects it.

The free plan allows 300 emails a day.

### Resend or SendGrid

1. Create a Resend or SendGrid account and **verify a domain you own**.
2. Add the DNS records the provider shows (SPF and DKIM), and a DMARC record, for example
   `_dmarc` TXT `v=DMARC1; p=none; rua=mailto:you@your-domain`.
3. Set the four `EMAIL_*` variables.
4. Add a webhook to `<PUBLIC_API_URL>/api/webhooks/email`:
   - **Resend:** events delivered, bounced, complained, opened, clicked, failed. Copy the `whsec_...`
     signing secret into `EMAIL_WEBHOOK_SECRET`.
   - **SendGrid:** enable the *signed* event webhook (delivered, bounce, dropped, spam report, open,
     click) and copy the verification key into `EMAIL_WEBHOOK_SECRET`.

A bounce or spam report switches that user's email off. "Total emails per day" (default 90) protects
your provider quota; set it to what your plan allows.

## 4. Sending

In Admin > Engagement > Campaigns, every campaign has **Send now**. It lists who will receive it and why
others will not, then asks for confirmation.

- Ready-made campaigns go to the learners who match right now (for example, the daily challenge skips
  anyone who has answered). Campaigns you write go to the audience you chose.
- Unsubscribes, each learner's notification settings and the total daily email limit still apply.
- One learner gets a campaign at most once a day. A failed message can be sent again.
- Sending continues in the background after the first batch.

While the server is awake it also retries temporary failures, prepares the daily challenge and removes
stale push tokens. `POST /api/jobs/tick` (header `x-cron-secret`) does the same on demand. No scheduler is
required.

## 5. Before the first send

1. Settings & system: the badges for the channels you use say "set".
2. Campaigns: **Preview** and send yourself a test.
3. Check **Recipients**. Existing users count as subscribed to email until they unsubscribe.

## 6. Admin guide (Admin > Engagement)

| Tab | What you control |
|---|---|
| Overview | Active, inactive, challenge, push, email and activation figures for a date range |
| Users & segments | Filter, search, sort, open a user's history, select users, export CSV |
| Campaigns | Edit, preview, test and send the ready-made campaigns; create and send your own |
| Daily challenge | Preview, pick, schedule, change or disable a day's question; participants and accuracy |
| Analytics | Sent, delivered, bounced, clicked, returns, first-question conversion, funnel, D1/D7/D30 |
| Settings & system | Switches for every feature, limits, popup and dashboard wording, job status |

## 7. Limits of this version

- Amazon SES is not supported (Brevo, Resend and SendGrid only).
- One challenge per department per day, the same for everyone in it.
- The challenge explanation is free by default; turn it off in Settings if it should follow Premium rules.
- "Returned" and "attempted" are what happened within 48 hours of a send, not proof the message caused it.
- There is no scheduled or automatic sending.
