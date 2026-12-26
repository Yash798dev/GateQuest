# GateQuest – Monetization, Device Security and Access Control

Everything described here is implemented in this repository (backend: `backend/`, frontend: `frontend/`).
Security-sensitive decisions are made **only on the backend**; the frontend merely reflects them.

---

## 1. Architecture overview

```
Browser (React)                         Express API (TypeScript)                       PostgreSQL
─────────────────                       ───────────────────────────────────            ─────────────
IndexedDB: non-extractable ECDSA key ─► middleware/auth.ts   resolveAuth()            users, user_sessions,
api.ts signs every request            │   JWT + session row + device row +            device_registrations,
accessStore (UI hints only)           │   per-request device signature                user_subscriptions, trial_grants,
Premium / Devices / Admin pages       ├─► middleware/access.ts requireFeature(key)    payments, webhook_events,
Razorpay Checkout (public key only)   │   └ services/access/entitlement.ts            security_events, notifications,
                                      │       checkFeatureAccess()  ← single authority audit_logs, feature_configurations,
                                      ├─► services/security/deviceAuth.ts             subscription_plans, system_settings,
                                      │       register device + 1 session + trial     device_replacement_requests
                                      ├─► services/billing/*  (Razorpay gateway, settle, webhook)
                                      └─► api/admin-security.ts, api/admin-billing.ts
```

Key files

| Concern | File |
|---|---|
| Feature registry (single source of feature keys) | `backend/src/services/access/featureRegistry.ts` |
| Entitlement + `checkFeatureAccess()` | `backend/src/services/access/entitlement.ts` |
| Route guard / field-level guard | `backend/src/middleware/access.ts` (`requireFeature`, `canUse`) |
| Session + device validation on every request | `backend/src/middleware/auth.ts` |
| Device registration, 2-device limit, 1 session, trial grant | `backend/src/services/security/deviceAuth.ts` |
| Device cryptography | `backend/src/services/security/deviceCrypto.ts`, `frontend/src/lib/deviceKey.ts` |
| Security events, notifications, audit | `backend/src/services/security/events.ts` |
| Device replacement (verified recovery) | `backend/src/services/security/replacement.ts` |
| Razorpay gateway / signatures / settlement / webhook | `backend/src/services/billing/*` |
| Schema + invariants | `backend/prisma/schema.prisma`, `backend/prisma/migrations/20261226190000_monetization_device_security/` |

---

## 2. Subscription model

| | Value (configurable) |
|---|---|
| Trial | 3 days, full access, once per person |
| Premium | ₹199 (`19900` paise), INR, 90 days, one-time payment, no auto-renewal |
| Gateway | Razorpay (Standard Checkout + server-side verification + webhooks) |

Price, duration, currency and availability live in `subscription_plans`; trial length lives in `system_settings`
(`trial_days`). Env vars (`PREMIUM_PRICE_PAISE`, `PREMIUM_DURATION_DAYS`, `FREE_TRIAL_DAYS`) are only the **defaults used to
create** those rows on first start. Afterwards administrators change them in *Admin → Subscriptions & payments → Plan & trial*
(confirmation required, audited). The frontend never contains a price constant: it renders what `/api/billing/status` returns.

Money is always **integer paise**. A change of price affects new orders only; an order keeps the price it was created with.

## 3. Trial lifecycle

States (computed, never trusted from a stored flag): `NOT_STARTED → ACTIVE → EXPIRED`.

* The trial starts on the **first successful authenticated login (or registration) after device checks pass**, inside the
  same database transaction that registers the device and creates the session. A refused login starts nothing.
* `trial_started_at` / `trial_ends_at` are server timestamps (UTC); `trial_ends_at = start + trial_days × 24h` exactly.
  The client can send nothing that influences them (tested).
* Enforcement never depends on a scheduled job: every premium request recomputes `tier` from `trial_ends_at` vs. the server clock.
* A **permanent ledger** `trial_grants` has `UNIQUE(user_id)`, `UNIQUE(canonical_email_hash)`, `UNIQUE(device_key_hash)`.
  The grant is a single `INSERT … ON CONFLICT DO NOTHING`, so repeated logins, parallel logins, a re-registered Gmail alias
  (`a.b+x@gmail.com` ≡ `ab@gmail.com`) or a second account on the same device cannot create a second trial.
* Logging in/out, device replacement and payment never touch `trial_*` columns.
* Existing users (created before this release) receive their trial at their **first login after deployment**.
  Two legacy accounts that are the same Gmail mailbox share one trial.

## 4. Premium entitlement lifecycle

`PENDING` order → payment captured at Razorpay → **server verifies with Razorpay** → one transaction activates:
`premium_expires_at = max(now, current_expiry) + duration`. Renewals (allowed in the last `RENEWAL_WINDOW_DAYS`, default 7)
extend the existing expiry; early renewals are refused (`ALREADY_PREMIUM`). A refund webhook withdraws the days that payment bought.
Premium and trial are independent columns; premium never rewrites trial history.

## 5. Feature access rules

All features are declared once in `featureRegistry.ts` and stored in `feature_configurations` (editable in the admin console).

| Feature key | Type | Enforced at |
|---|---|---|
| `pyq.browse`, `question.practice`, `answer_key.basic`, `subject.browse`, `progress.basic` | FREE | – |
| `mock_test.start` | PREMIUM | `POST /api/mock-tests` (route guard) |
| `mock_test_series.start` | PREMIUM | registered; no series content exists yet |
| `explanation.view` | PREMIUM | field-level: `practice/answer`, `questions/:id/answer`, `mock-tests/:id/result` |
| `incorrect_options.view` | PREMIUM | same three endpoints |
| `ai_tutor.use` | PREMIUM | `POST /api/ai-tutor/ask` (guard **before** retrieval/LLM) |
| `advanced_analytics.view` | PREMIUM | `GET /api/analytics/me` |
| `ai_answer_writing.use`, `ai_answer_evaluation.use` | PREMIUM, **disabled** | these AI features do not exist in the codebase; registered so they are gated from day one |

Authorization order inside `checkFeatureAccess(principal, featureKey)` (fail closed): authentication → session → registered
device → account status → feature known/enabled → trial/premium/admin tier → allow/deny.
`FEATURE_DISABLED` blocks everyone (including admins). Admins otherwise have full access without paying.

Already-started mock tests can always be answered, submitted and reviewed; only *starting* new ones is premium.
Explanation fields are removed server-side after expiry; the correct answer key stays free.

---

## 6. Database schema

New tables (all additive – no existing table is altered except `users.canonical_email`):

| Table | Purpose / key constraints |
|---|---|
| `subscription_plans` | `code` unique; CHECK price>0, duration>0 |
| `user_subscriptions` | 1 row per user (`user_id` unique): trial_* and premium_* timestamps; CHECK trial_ends_at > trial_started_at |
| `trial_grants` | permanent ledger, 3 UNIQUE keys (user / canonical email hash / device key hash) |
| `payments` | `razorpay_order_id` unique, `razorpay_payment_id` unique, `receipt` unique; CHECK amount>0 |
| `webhook_events` | `razorpay_event_id` unique (idempotency) |
| `device_registrations` | UNIQUE(user, device hash); partial UNIQUE(device hash) WHERE ACTIVE; trigger caps ACTIVE devices per user at 2 |
| `user_sessions` | partial UNIQUE(user) WHERE status='ACTIVE' (single active session); token stored as SHA-256 |
| `security_events` | event log with de-dup counter, masked IP/identifiers, review status, notification status |
| `notifications` | in-app notifications for admins (audience ADMIN) and users |
| `feature_configurations`, `system_settings` | admin-editable access rules / trial length |
| `device_replacement_requests` | partial UNIQUE(user) WHERE PENDING |
| `audit_logs` | actor, target, action, resource, metadata |

Database-enforced invariants (not just application checks): **max 2 active devices per account** (trigger), **max 1 active
session per account** (partial unique index), **one active owner per device key** (partial unique index), **one Razorpay
payment id / order id / event id** (unique), **one trial per user / mailbox / device** (unique), **one pending replacement per user**.
The application additionally serialises each account's login/registration with `SELECT … FOR UPDATE` on the user row and each
account's order creation with `pg_advisory_xact_lock`.

Migration: `20261226190000_monetization_device_security` (purely additive; verified against a database that already contained
users – row counts unchanged, `canonical_email` back-filled).

---

## 7. API endpoints

`Auth` = `Authorization: Bearer <jwt>` **and** `X-Device-Proof: <ts>.<signature>` (added automatically by the web client).

| Method & path | Auth | Purpose |
|---|---|---|
| `GET /api/auth/device/challenge` | – | one-time 2-minute challenge to sign |
| `POST /api/auth/register` | – + device proof | create account **and** register device, open session, start trial |
| `POST /api/auth/login` | – + device proof | password check, then device/session/trial pipeline |
| `POST /api/auth/logout` | token | revoke session (device slot is kept) |
| `POST /api/auth/device-replacement/devices` | password | list replaceable devices |
| `POST /api/auth/device-replacement` | password + proof | file a replacement request (admin must approve) |
| `GET /api/billing/status` | Auth | tier, trial/premium timestamps, per-feature access, plan, devices |
| `POST /api/billing/orders` | Auth | create/reuse a Razorpay order (body ignored) |
| `POST /api/billing/verify` | Auth | browser callback: verify signature, then verify with Razorpay |
| `POST /api/billing/orders/:orderId/reconcile` | Auth | ask Razorpay what happened (closed-browser recovery) |
| `GET /api/billing/payments` | Auth | own payment history |
| `POST /api/billing/webhook/razorpay` | HMAC | webhook (raw body) |
| `GET /api/devices` | Auth | own devices + 2-slot summary |
| `POST /api/session/heartbeat` | Auth | keep-alive |
| `GET/POST /api/notifications[/read]` | Auth | own notifications |
| `GET /api/admin/security/summary|events|events/:id` · `PATCH …/events/:id` | Admin | alerts console |
| `GET/POST /api/admin/replacements[/:id/approve|reject]` | Admin | replacement review |
| `GET /api/admin/billing/overview|subscriptions|payments` · `POST …/payments/:id/reconcile` · `POST …/reconcile` | Admin | subscriptions, trials, payments |
| `GET/PUT /api/admin/billing/plan|settings|features[/:key]` | Admin | plan, trial length, feature access (`confirm:true` required) |
| `GET /api/admin/audit`, `GET /api/admin/notifications`, `POST …/notifications/read`, `GET /api/admin/users/:id/devices` | Admin | audit + notifications |

### Error codes the client reacts to

`AUTH_REQUIRED`, `SESSION_UPGRADE_REQUIRED`, `SESSION_INVALID`, `SESSION_REVOKED`, `SESSION_EXPIRED`, `DEVICE_REVOKED`,
`DEVICE_PROOF_INVALID`, `ACCOUNT_INACTIVE`, `ANOTHER_DEVICE_ACTIVE` (409), `DEVICE_LIMIT_EXCEEDED` (403),
`DEVICE_BOUND_TO_OTHER_ACCOUNT` (403), `INVALID_DEVICE_PROOF` (400), `PREMIUM_REQUIRED` (403), `FEATURE_DISABLED`,
`ALREADY_PREMIUM`, `PAYMENT_PENDING`, `PAYMENTS_NOT_CONFIGURED` (503), `INVALID_SIGNATURE`, `RATE_LIMITED` (429).

### Example – login

```http
GET /api/auth/device/challenge
→ 200 { "challenge": "eyJuIjoi…​.Qm9…", "expiresInSeconds": 120 }

POST /api/auth/login
{ "email": "student@example.com", "password": "…",
  "device": { "publicKey": {"kty":"EC","crv":"P-256","x":"…","y":"…"},
              "challenge": "eyJuIjoi…​.Qm9…",
              "signature": "<base64url ECDSA over 'gq-device-v1|<challenge>|login|student@example.com'>",
              "name": "Chrome on Windows", "type": "laptop", "platform": "Windows", "browser": "Chrome" } }
→ 200 { "token": "<jwt>", "user": {…},
        "entitlement": { "tier": "TRIAL", "trial": { "status": "ACTIVE", "endsAt": "2026-01-04T10:00:00.000Z", "secondsRemaining": 259199, … }, "premium": { "active": false, … } },
        "device": { "id": "…", "isNew": true, "slotsUsed": 1, "slotLimit": 2 }, "trialOutcome": "GRANTED" }
```

Refusals:

```json
409 { "error": "Another device is currently using your GateQuest account. Please log out from that device before continuing.",
      "code": "ANOTHER_DEVICE_ACTIVE", "activeDevice": { "name": "Chrome on Windows", "type": "laptop", "platform": "Windows" } }
403 { "error": "Device limit reached. Your GateQuest account is already registered on two devices. Please use one of your registered devices or contact GateQuest support to request a device replacement.",
      "code": "DEVICE_LIMIT_EXCEEDED" }
```

### Example – premium refusal

```json
403 { "error": "Your free trial has ended. Upgrade to GateQuest Premium to continue using this feature.",
      "code": "PREMIUM_REQUIRED", "trialEnded": true,
      "feature": { "key": "mock_test.start", "displayName": "Full-length mock tests", "description": "…" },
      "upsell": { "planName": "GateQuest Premium", "pricePaise": 19900, "currency": "INR", "durationDays": 90 } }
```

### Example – payment

```http
POST /api/billing/orders            (body ignored; amount/currency/duration/user come from the server)
→ 201 { "orderId": "order_Nx…", "amountPaise": 19900, "currency": "INR", "durationDays": 90,
        "keyId": "rzp_live_…", "name": "GateQuest", "description": "GateQuest Premium · 90 days",
        "prefill": { "name": "…", "email": "…" }, "reused": false }

POST /api/billing/verify
{ "razorpay_order_id": "order_Nx…", "razorpay_payment_id": "pay_Ab…", "razorpay_signature": "<hex hmac>" }
→ 200 { "status": "PAID", "alreadyProcessed": false, "payment": {…}, "entitlement": { "tier": "PREMIUM", "premium": { "expiresAt": "…" } } }
   other statuses: "PENDING" | "FAILED" | "MISMATCH" | "CREATED"
→ 400 { "code": "INVALID_SIGNATURE" }   → 404 { "code": "ORDER_NOT_FOUND" } (also for someone else's order)
```

### Example – admin approval of a device replacement

```http
POST /api/admin/replacements/<id>/approve
{ "confirm": true, "verificationMethod": "REGISTERED_PHONE_CALL", "verificationNote": "Called the registered number; student confirmed phone was stolen." }
→ 200 { "success": true, "userId": "…", "newDeviceId": "…", "revokedDeviceId": "…" }
```

---

## 8. Razorpay integration

1. **Order** – `POST /api/billing/orders`: authenticated user, active plan from the DB, premium-already-active check, per-user advisory lock
   (duplicate clicks reuse the open order; a payment still being confirmed returns `PAYMENT_PENDING`), then `orders.create` through the official `razorpay` SDK,
   then a `payments` row (`CREATED`).
2. **Checkout** – the web app loads `https://checkout.razorpay.com/v1/checkout.js`, opens it with the **public** key id and the server's order id.
   `handler`, `modal.ondismiss` and `payment.failed` are handled; success is only a *claim*.
3. **Verification** (`paymentService.ts`) – ownership check (cross-account → 404 + security event) → HMAC-SHA256 of `order_id|payment_id` with the key secret, compared with
   `crypto.timingSafeEqual` → **fetch the payment from Razorpay** and require `order_id` match, `status=captured` (authorized payments are captured server-side),
   `amount`/`currency` equal to what *we stored* when the order was created → one transaction (row lock on the payment and the user) activates premium.
   `PAID` is terminal: duplicate callbacks, concurrent callback+webhook, out-of-order `payment.failed` cannot double-activate or downgrade.
4. **Webhook** – `POST /api/billing/webhook/razorpay`, mounted before the JSON parser so the HMAC is computed over the raw bytes with `RAZORPAY_WEBHOOK_SECRET`;
   invalid signature → 400 + security event (admin alert); `webhook_events.razorpay_event_id` unique ⇒ duplicate delivery returns `duplicate`;
   the payload is **never trusted** – the order is re-settled from Razorpay's API; transient gateway errors return 500 so Razorpay retries (a failed event can be retaken).
5. **Reconciliation** – user endpoint, admin button, and a 10-minute server sweep for orders that are open for 2 min – 48 h (`EXPIRED` after 24 h, but a late captured payment still activates).
6. **Refunds** – `refund.processed`/`payment.refunded` withdraw the purchased days.
7. **Key hygiene** – the backend refuses to boot with `rzp_test_` keys when `NODE_ENV=production` (unless `RAZORPAY_ALLOW_TEST_MODE_IN_PRODUCTION=true` for staging),
   with a malformed key id, or without `RAZORPAY_WEBHOOK_SECRET` in production. Without any keys the app runs and checkout shows "payments unavailable".

## 9. Webhook configuration (manual, in the Razorpay dashboard)

*Settings → Webhooks → Add*: URL `https://<your-api-host>/api/billing/webhook/razorpay`, a strong secret (= `RAZORPAY_WEBHOOK_SECRET`),
events: `payment.authorized`, `payment.captured`, `payment.failed`, `order.paid`, `refund.processed`. Keep **auto-capture** enabled (Settings → Payment capture).

---

## 10. Device registration (what it is and what it is not)

* The browser generates an **ECDSA P-256 key pair once**, with a **non-extractable** private key stored in IndexedDB. The server stores the public key and its SHA-256 (`device_identifier_hash`).
* **Login/register/replacement** require the browser to sign a fresh server challenge (bound to purpose + email).
* **Every API request** carries `X-Device-Proof` = signature over `session id | server-clock timestamp | method`. A bearer token copied to another computer or shared with a friend
  is useless because the key cannot be copied. (Timestamps use the server clock, exposed via `X-Server-Time`, so a wrong device date cannot lock a user out.)
* Not relied on: localStorage as identity, IP address, User-Agent, canvas fingerprinting, random UUIDs. UA/platform strings are stored for display only; IPs are stored masked
  (`a.b.c.0`) and an HMAC'd IP is used only as a soft "many trials from one network" alert signal.
* Interoperability of the real browser WebCrypto output with the server verifier is covered by `tests/unit/webcrypto-interop.test.ts`.

## 11. Two-device policy
Max two **active registrations** per account (any device types). Logging out does **not** free a slot. The cap is enforced by row lock + DB trigger. A third device is rejected before
anything is created. A device key can be active for only one account (account-switching is blocked and logged).

## 12. Single-session enforcement
One active session per account (partial unique index). A second device is declined with `ANOTHER_DEVICE_ACTIVE` and the first session is **not** touched.
Same-device re-login replaces its own session. A session idle for `SESSION_IDLE_TIMEOUT_MINUTES` (default 30) stops blocking, so closing a laptop lid does not lock the student out for days.
The web app sends a heartbeat every 4 minutes while visible (also on the 3-hour mock exam page). Revoked/expired sessions fail on the very next request (`SESSION_REVOKED`/`SESSION_EXPIRED`).

## 13. Third-device alerts
A third-device attempt (after a correct password) creates **no** device row, session, trial or revocation; persists a `DEVICE_LIMIT_EXCEEDED` security event first (type, user, email, attempted device
type/name/OS/browser, masked device id, the two registered devices, UA, masked IP, timestamp, status), then tries to notify. Repeated attempts within 60 min increment one event's counter;
admin notifications are capped at 30/hour. **Notification failure never unblocks the login** (tested).
Admin UI: *Admin → Security alerts* with counters, filters, event detail (registered devices) and review decisions (all audited). Optional `ADMIN_ALERT_WEBHOOK_URL` posts a one-line alert (e.g. Slack).

## 14. Device replacement (lost phone / new laptop)
1. Student opens `/device-replacement` on the **new** device, proves the password, picks the device to replace, gives a reason; the new device proves its key. A `PENDING` request is created (rate-limited: 10/h per IP+email, 3/day per account, one open request).
2. Nothing changes yet. Admins are alerted (`DEVICE_REPLACEMENT_REQUESTED`).
3. An administrator verifies identity **outside the app** (receipt, call to the registered number, ID…) and approves in the console with a mandatory verification method + note and an explicit confirmation.
   Admins cannot approve their own request.
4. One transaction: old device `REVOKED`, its sessions revoked, new device registered, request `APPROVED`, audit row, owner notified.
5. Trial dates, premium dates and the trial ledger are untouched; the revoked key can never be used again.

---

## 15. Admin dashboard
*Admin → Security alerts* (alerts + device replacement requests) and *Admin → Subscriptions & payments* (subscriptions & trials with filters/search, payments with reconcile,
plan & trial configuration, feature access, audit history). Every admin endpoint is behind `authenticate + requireAdmin` (admin flag re-read from the DB), never a client flag;
destructive/config changes need `confirm: true`; the secret keys are never returned.

## 16. Environment variables

See `backend/.env.example`. Core: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `PREMIUM_PRICE_PAISE=19900`, `PREMIUM_DURATION_DAYS=90`,
`FREE_TRIAL_DAYS=3`, `DEVICE_LIMIT=2` (1–2; the DB trigger hard-caps at 2), `SESSION_IDLE_TIMEOUT_MINUTES=30`, `REQUIRE_REQUEST_PROOF=true`, `RENEWAL_WINDOW_DAYS=7`,
`DEVICE_REPLACEMENT_MAX_PER_DAY=3`, `TRIAL_IP_ALERT_THRESHOLD=5`, `ADMIN_ALERT_WEBHOOK_URL`, `AI_TUTOR_MAX_PER_HOUR=40`, `AI_TUTOR_MAX_CONCURRENT=2`.
`MAX_ACTIVE_SESSIONS` is fixed at 1 by a database index (not configurable). No secret is ever sent to the frontend; the frontend only receives the public key id inside the order response.

## 17. Local development
```bash
cd backend && cp .env.example .env     # set DATABASE_URL, JWT_SECRET
npx prisma migrate dev                 # applies the new migration
npm run dev                            # API on :3001
cd ../frontend && npm run dev          # web on :5173 (proxies /api)
```
Use `https://` or `localhost` – WebCrypto/IndexedDB device keys require a secure context. Use **one normal browser profile per simulated device**; a private window is a different device.

## 18. Test mode
Put Razorpay **test** keys in `.env` (`rzp_test_…`), run the app, and pay with Razorpay's test cards/UPI. Expose the API to Razorpay with a tunnel (e.g. ngrok) to receive webhooks, or use *Reconcile* /
the 10-minute sweep, which work without webhooks. Automated tests never call Razorpay: they use an in-memory gateway and real HMAC signatures.

## 19. Production deployment
1. Create the Razorpay account, finish KYC/activation, generate **live** keys (manual – cannot be done in code).
2. Set env vars (Render: `render.yaml` lists them with `sync:false`). Keep `NODE_ENV=production`, set `CORS_ORIGIN` to the web origin, keep HTTPS.
3. Deploy; `npx prisma migrate deploy` runs on start (additive migration). Existing users must sign in again once (old tokens return `SESSION_UPGRADE_REQUIRED`).
4. Add the webhook (section 9); do one live ₹ test payment; confirm *Admin → Payments* shows `paid`.
5. Backups: enable the database provider's automated backups/PITR; monitor `/health`, 5xx rate, `webhook_events.processing_status='FAILED'`, `security_events`, payments stuck in `PENDING_VERIFICATION`.
6. The API uses in-memory rate limiters – with more than one API instance, put a shared store (Redis) behind `express-rate-limit`.

---

## 20. Security limitations (read this)

* **No browser can read a hardware ID.** Device identity = a key stored in that browser profile. Clearing site data, a new profile, private browsing, another browser or an OS reinstall creates a *new* key, which the server treats as a new device. Consequences:
  * a student with free slots can register a second *browser* on the same computer as their second device;
  * a student who **clears site data** on a registered device and signs in with a **new Gmail** can obtain a new account/trial. Mitigations in place: Gmail alias canonicalisation, one trial per mailbox/device key, per-IP registration limits, a "many trials from one network" alert, account-switching detection while the key exists. Residual risk is accepted and documented; stronger controls need a native app with platform attestation or phone-number/payment-verified sign-up.
  * clearing storage on a registered device makes it a third device and needs the replacement flow.
* Per-request proofs can be replayed for the same HTTP method within ±5 minutes only if TLS is broken; proof does not bind the URL (proxies may rewrite paths).
* An XSS bug can still *use* the key while the page is open (it cannot export it). Keep the CSP/dependencies tight.
* Sharing account + password + a registered **device** (e.g. handing over the laptop) is not preventable by software.
* The password-reset flow has no e-mail provider (pre-existing): in production a forgotten password needs support intervention; the dev reset token is returned only when `NODE_ENV≠production`.
* "Identity verification" for replacement is an administrator's manual step recorded in the audit log; there is no automated KYC.
* No claim of 100 % security is made.

## 21. Troubleshooting

| Symptom | Cause / fix |
|---|---|
| Everyone gets `SESSION_UPGRADE_REQUIRED` after deploy | expected once: old tokens have no server session; users sign in again |
| `DEVICE_PROOF_INVALID` on every request | IndexedDB cleared / different browser profile / non-HTTPS origin. Sign in again (counts as a new device). Never set `REQUIRE_REQUEST_PROOF=false` in production |
| Login says another device is active | log out there, or wait `SESSION_IDLE_TIMEOUT_MINUTES` |
| Third-device message after "just clearing cookies" | clearing site data deletes the device key; use the replacement flow |
| Checkout says payments unavailable | `RAZORPAY_*` not set (check *Admin → Subscriptions → Razorpay status*) |
| Paid but still Free | use *Check status* on the Premium page, or Admin → Payments → Reconcile; confirm webhook URL/secret |
| Backend won't boot: "Razorpay TEST keys … production" | use live keys, or set `RAZORPAY_ALLOW_TEST_MODE_IN_PRODUCTION=true` on staging |
| Webhook returns 400 | secret mismatch, or a proxy altered the body (HMAC is over raw bytes) |
| Webhook returns 503 | `RAZORPAY_WEBHOOK_SECRET` missing |

## 22. Tests

`cd backend && npm test` runs unit tests; the database-backed suites run when `TEST_DATABASE_URL` points at a **local test database**
(`node scripts/test-db.mjs start` creates an isolated throwaway PostgreSQL cluster on port 54329 using the installed PostgreSQL binaries; the jest global setup refuses any non-local/non-"test" URL and never touches `DATABASE_URL`).
Without `TEST_DATABASE_URL` those suites are reported as *skipped*, not passed.

* `tests/unit/core.test.ts`, `tests/unit/webcrypto-interop.test.ts` – cryptography, signatures, entitlement maths
* `tests/integration/devices-trial.test.ts` – trial, 2 devices, single session, third device, races, DB constraints
* `tests/integration/payments.test.ts` – order, signature, amount/currency/order/account mismatch, duplicates, concurrency, webhooks, reconciliation, renewal, expiry, refund
* `tests/integration/access.test.ts` – free vs premium per endpoint, AI authorized-before-call, expired-trial journey
* `tests/integration/replacement-admin.test.ts` – replacement journey, abuse controls, admin consoles, admin authorization
* `tests/integration/security.test.ts` – forged tokens, mass assignment, injection input, rate limits, reset revokes sessions

`backend/scripts/smoke.mjs` (live-server smoke test against a fully imported dataset) was updated to sign in with device proofs; it needs the seeded 510-question database and was **not** run in this environment.
