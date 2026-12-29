# Engagement system: setup and admin guide

Push notifications, email reminders, the notification bell, the Daily Brain Challenge and the admin
Engagement Center. Every channel is optional: with its variables missing it is skipped and the rest works.

**Automated sending is off after deployment.** Nothing is sent on a schedule until an administrator
switches it on (Admin > Engagement > Settings & system).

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
| `CRON_SECRET` | yes | 16 or more random characters that you generate |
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
| `ENGAGEMENT_SCHEDULER` | no | Optional. `false` stops the in-process timer |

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

## 4. Scheduled jobs

The server runs the jobs every 10 minutes **while it is awake**. A free Render web service sleeps, so an
outside caller is needed. All jobs are safe to run repeatedly.

**GitHub Actions (included):** `.github/workflows/engagement-tick.yml` runs about every 15 minutes. Add the
repository secrets `ENGAGEMENT_API_URL` and `CRON_SECRET`. Schedules only run from the default branch,
can start late, and GitHub disables them in public repositories after 60 days without activity.

**Alternative:** a Render Cron Job (paid) or any scheduler running
`curl -X POST "$API/api/jobs/tick" -H "x-cron-secret: $CRON_SECRET"`.

Keeping a free service awake this way uses more of the monthly free instance hours.

Jobs: challenge selection (today and tomorrow), due campaigns, automated reminders, send queue (3 tries),
cleanup of stale tokens and interrupted sends. Results and failures appear under Settings & system.

## 5. Before switching automation on

Existing users count as subscribed to email until they unsubscribe, and they did not see the notice now
shown at registration. Switching automation on can write to long-inactive accounts. Check this is
acceptable under the privacy terms you gave them.

1. Settings & system: every badge says "set".
2. Campaigns: **Preview** each sequence and send yourself a test.
3. Allow notifications on your own device and confirm a test push arrives.
4. Pause any sequence you do not want, then switch on **Automated sending**.

## 6. Admin guide (Admin > Engagement)

| Tab | What you control |
|---|---|
| Overview | Active, inactive, challenge, push, email and activation figures for a date range |
| Users & segments | Filter, search, sort, open a user's history, select users, export CSV |
| Campaigns | Edit, preview, test, pause or resume the automated sequences; create, schedule and send your own |
| Daily challenge | Preview, pick, schedule, change or disable a day's question; participants and accuracy |
| Analytics | Sent, delivered, bounced, clicked, returns, first-question conversion, funnel, D1/D7/D30 |
| Settings & system | Switches for every feature, quiet hours, limits, popup and dashboard wording, job status |

## 7. Limits of this version

- Amazon SES is not supported (Brevo, Resend and SendGrid only).
- One challenge per department per day, the same for everyone in it.
- The challenge explanation is free by default; turn it off in Settings if it should follow Premium rules.
- "Returned" and "attempted" are what happened within 48 hours of a send, not proof the message caused it.
- A campaign sends the first 100 at once; the rest go out on later job runs.
