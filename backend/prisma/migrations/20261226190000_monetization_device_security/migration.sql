-- CreateEnum
CREATE TYPE "TrialStatus" AS ENUM ('NOT_STARTED', 'ACTIVE', 'EXPIRED');

-- CreateEnum
CREATE TYPE "DeviceStatus" AS ENUM ('ACTIVE', 'REVOKED');

-- CreateEnum
CREATE TYPE "SessionStatus" AS ENUM ('ACTIVE', 'REVOKED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('CREATED', 'PENDING_VERIFICATION', 'PAID', 'FAILED', 'EXPIRED', 'REFUNDED');

-- CreateEnum
CREATE TYPE "WebhookProcessingStatus" AS ENUM ('RECEIVED', 'PROCESSED', 'IGNORED', 'FAILED');

-- CreateEnum
CREATE TYPE "ReplacementStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "FeatureAccessType" AS ENUM ('FREE', 'PREMIUM');

-- CreateEnum
CREATE TYPE "SecurityEventStatus" AS ENUM ('OPEN', 'REVIEWED', 'DISMISSED', 'ACTIONED');

-- CreateEnum
CREATE TYPE "NotificationAudience" AS ENUM ('ADMIN', 'USER');

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "canonical_email" TEXT;

-- CreateTable
CREATE TABLE "subscription_plans" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "price_paise" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "duration_days" INTEGER NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subscription_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_subscriptions" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "plan_id" TEXT,
    "trial_status" "TrialStatus" NOT NULL DEFAULT 'NOT_STARTED',
    "trial_granted_at" TIMESTAMP(3),
    "trial_started_at" TIMESTAMP(3),
    "trial_ends_at" TIMESTAMP(3),
    "trial_denied_reason" TEXT,
    "premium_started_at" TIMESTAMP(3),
    "premium_expires_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trial_grants" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "canonical_email_hash" TEXT NOT NULL,
    "device_key_hash" TEXT NOT NULL,
    "ip_hash" TEXT,
    "granted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "trial_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "subscription_id" TEXT,
    "plan_id" TEXT NOT NULL,
    "receipt" TEXT NOT NULL,
    "razorpay_order_id" TEXT NOT NULL,
    "razorpay_payment_id" TEXT,
    "amount_paise" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "duration_days" INTEGER NOT NULL,
    "status" "PaymentStatus" NOT NULL DEFAULT 'CREATED',
    "method" TEXT,
    "failure_reason" TEXT,
    "verified_at" TIMESTAMP(3),
    "activated_at" TIMESTAMP(3),
    "premium_from" TIMESTAMP(3),
    "premium_until" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhook_events" (
    "id" TEXT NOT NULL,
    "razorpay_event_id" TEXT NOT NULL,
    "event_type" TEXT NOT NULL,
    "processing_status" "WebhookProcessingStatus" NOT NULL DEFAULT 'RECEIVED',
    "error" TEXT,
    "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMP(3),

    CONSTRAINT "webhook_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device_registrations" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "device_identifier_hash" TEXT NOT NULL,
    "public_key_reference" JSONB NOT NULL,
    "device_name" TEXT NOT NULL,
    "device_type" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "browser" TEXT NOT NULL,
    "registration_status" "DeviceStatus" NOT NULL DEFAULT 'ACTIVE',
    "registered_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),
    "revoked_reason" TEXT,

    CONSTRAINT "device_registrations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_sessions" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "device_registration_id" TEXT NOT NULL,
    "session_token_hash" TEXT NOT NULL,
    "status" "SessionStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_activity_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),
    "revoked_reason" TEXT,

    CONSTRAINT "user_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "security_events" (
    "id" TEXT NOT NULL,
    "user_id" TEXT,
    "event_type" TEXT NOT NULL,
    "severity" TEXT NOT NULL DEFAULT 'medium',
    "account_email" TEXT,
    "attempted_device" JSONB,
    "existing_devices" JSONB,
    "event_metadata" JSONB,
    "ip_address" TEXT,
    "user_agent" TEXT,
    "dedupe_key" TEXT,
    "occurrence_count" INTEGER NOT NULL DEFAULT 1,
    "review_status" "SecurityEventStatus" NOT NULL DEFAULT 'OPEN',
    "reviewed_by_id" TEXT,
    "reviewed_at" TIMESTAMP(3),
    "review_note" TEXT,
    "notification_status" TEXT NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_occurred_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "security_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" TEXT NOT NULL,
    "audience" "NotificationAudience" NOT NULL,
    "user_id" TEXT,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "data" JSONB,
    "read_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feature_configurations" (
    "id" TEXT NOT NULL,
    "feature_key" TEXT NOT NULL,
    "display_name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "access_type" "FeatureAccessType" NOT NULL,
    "trial_enabled" BOOLEAN NOT NULL DEFAULT true,
    "premium_enabled" BOOLEAN NOT NULL DEFAULT true,
    "is_enabled" BOOLEAN NOT NULL DEFAULT true,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "feature_configurations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "system_settings" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updated_by_id" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "system_settings_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "actor_user_id" TEXT,
    "target_user_id" TEXT,
    "action" TEXT NOT NULL,
    "resource_type" TEXT NOT NULL,
    "resource_id" TEXT,
    "metadata" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device_replacement_requests" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "old_device_id" TEXT NOT NULL,
    "new_device_identifier_hash" TEXT NOT NULL,
    "new_public_key" JSONB NOT NULL,
    "new_device_name" TEXT NOT NULL,
    "new_device_type" TEXT NOT NULL,
    "new_platform" TEXT NOT NULL,
    "new_browser" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "contact_note" TEXT,
    "status" "ReplacementStatus" NOT NULL DEFAULT 'PENDING',
    "requested_ip" TEXT,
    "requested_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewed_by_id" TEXT,
    "reviewed_at" TIMESTAMP(3),
    "verification_method" TEXT,
    "verification_note" TEXT,
    "decision_note" TEXT,

    CONSTRAINT "device_replacement_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "subscription_plans_code_key" ON "subscription_plans"("code");

-- CreateIndex
CREATE UNIQUE INDEX "user_subscriptions_user_id_key" ON "user_subscriptions"("user_id");

-- CreateIndex
CREATE INDEX "user_subscriptions_premium_expires_at_idx" ON "user_subscriptions"("premium_expires_at");

-- CreateIndex
CREATE INDEX "user_subscriptions_trial_ends_at_idx" ON "user_subscriptions"("trial_ends_at");

-- CreateIndex
CREATE UNIQUE INDEX "trial_grants_user_id_key" ON "trial_grants"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "trial_grants_canonical_email_hash_key" ON "trial_grants"("canonical_email_hash");

-- CreateIndex
CREATE UNIQUE INDEX "trial_grants_device_key_hash_key" ON "trial_grants"("device_key_hash");

-- CreateIndex
CREATE INDEX "trial_grants_ip_hash_granted_at_idx" ON "trial_grants"("ip_hash", "granted_at");

-- CreateIndex
CREATE UNIQUE INDEX "payments_receipt_key" ON "payments"("receipt");

-- CreateIndex
CREATE UNIQUE INDEX "payments_razorpay_order_id_key" ON "payments"("razorpay_order_id");

-- CreateIndex
CREATE UNIQUE INDEX "payments_razorpay_payment_id_key" ON "payments"("razorpay_payment_id");

-- CreateIndex
CREATE INDEX "payments_user_id_created_at_idx" ON "payments"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "payments_status_created_at_idx" ON "payments"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "webhook_events_razorpay_event_id_key" ON "webhook_events"("razorpay_event_id");

-- CreateIndex
CREATE INDEX "webhook_events_event_type_idx" ON "webhook_events"("event_type");

-- CreateIndex
CREATE INDEX "device_registrations_device_identifier_hash_idx" ON "device_registrations"("device_identifier_hash");

-- CreateIndex
CREATE INDEX "device_registrations_user_id_registration_status_idx" ON "device_registrations"("user_id", "registration_status");

-- CreateIndex
CREATE UNIQUE INDEX "device_registrations_user_id_device_identifier_hash_key" ON "device_registrations"("user_id", "device_identifier_hash");

-- CreateIndex
CREATE INDEX "user_sessions_user_id_status_idx" ON "user_sessions"("user_id", "status");

-- CreateIndex
CREATE INDEX "user_sessions_device_registration_id_idx" ON "user_sessions"("device_registration_id");

-- CreateIndex
CREATE INDEX "security_events_event_type_created_at_idx" ON "security_events"("event_type", "created_at");

-- CreateIndex
CREATE INDEX "security_events_user_id_created_at_idx" ON "security_events"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "security_events_dedupe_key_last_occurred_at_idx" ON "security_events"("dedupe_key", "last_occurred_at");

-- CreateIndex
CREATE INDEX "security_events_review_status_idx" ON "security_events"("review_status");

-- CreateIndex
CREATE INDEX "notifications_audience_read_at_created_at_idx" ON "notifications"("audience", "read_at", "created_at");

-- CreateIndex
CREATE INDEX "notifications_user_id_read_at_idx" ON "notifications"("user_id", "read_at");

-- CreateIndex
CREATE UNIQUE INDEX "feature_configurations_feature_key_key" ON "feature_configurations"("feature_key");

-- CreateIndex
CREATE INDEX "audit_logs_created_at_idx" ON "audit_logs"("created_at");

-- CreateIndex
CREATE INDEX "audit_logs_target_user_id_created_at_idx" ON "audit_logs"("target_user_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_actor_user_id_created_at_idx" ON "audit_logs"("actor_user_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_action_idx" ON "audit_logs"("action");

-- CreateIndex
CREATE INDEX "device_replacement_requests_user_id_requested_at_idx" ON "device_replacement_requests"("user_id", "requested_at");

-- CreateIndex
CREATE INDEX "device_replacement_requests_status_requested_at_idx" ON "device_replacement_requests"("status", "requested_at");

-- CreateIndex
CREATE INDEX "users_canonical_email_idx" ON "users"("canonical_email");

-- AddForeignKey
ALTER TABLE "user_subscriptions" ADD CONSTRAINT "user_subscriptions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_subscriptions" ADD CONSTRAINT "user_subscriptions_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "subscription_plans"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trial_grants" ADD CONSTRAINT "trial_grants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "user_subscriptions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "subscription_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_registrations" ADD CONSTRAINT "device_registrations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_device_registration_id_fkey" FOREIGN KEY ("device_registration_id") REFERENCES "device_registrations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_replacement_requests" ADD CONSTRAINT "device_replacement_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ============================================================================
-- Hand-written invariants (Prisma cannot express partial indexes or triggers).
-- ============================================================================

-- Backfill canonical e-mail (Gmail ignores dots and "+tag"; googlemail.com == gmail.com).
UPDATE "users" SET "canonical_email" =
  CASE
    WHEN split_part(lower("email"), '@', 2) IN ('gmail.com', 'googlemail.com')
      THEN replace(split_part(split_part(lower("email"), '@', 1), '+', 1), '.', '') || '@gmail.com'
    ELSE lower("email")
  END
WHERE "canonical_email" IS NULL;

-- INVARIANT: at most ONE active session per account (single active session policy).
CREATE UNIQUE INDEX "user_sessions_one_active_per_user"
  ON "user_sessions" ("user_id") WHERE "status" = 'ACTIVE';

-- INVARIANT: a device key can be ACTIVE for only one account at a time.
CREATE UNIQUE INDEX "device_registrations_one_active_owner"
  ON "device_registrations" ("device_identifier_hash") WHERE "registration_status" = 'ACTIVE';

-- INVARIANT: at most one open replacement request per account.
CREATE UNIQUE INDEX "device_replacement_one_pending_per_user"
  ON "device_replacement_requests" ("user_id") WHERE "status" = 'PENDING';

-- INVARIANT: never more than two ACTIVE devices per account (defence in depth; the
-- application also serialises registrations with a row lock on the user).
CREATE OR REPLACE FUNCTION enforce_device_limit() RETURNS trigger AS $$
DECLARE
  active_count integer;
BEGIN
  IF NEW."registration_status" = 'ACTIVE' THEN
    SELECT count(*) INTO active_count FROM "device_registrations"
      WHERE "user_id" = NEW."user_id" AND "registration_status" = 'ACTIVE' AND "id" <> NEW."id";
    IF active_count >= 2 THEN
      RAISE EXCEPTION 'DEVICE_LIMIT_EXCEEDED' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "device_registrations_limit"
  BEFORE INSERT OR UPDATE OF "registration_status" ON "device_registrations"
  FOR EACH ROW EXECUTE FUNCTION enforce_device_limit();

-- Sanity checks on money and time columns.
ALTER TABLE "subscription_plans" ADD CONSTRAINT "subscription_plans_price_positive" CHECK ("price_paise" > 0 AND "duration_days" > 0);
ALTER TABLE "payments" ADD CONSTRAINT "payments_amount_positive" CHECK ("amount_paise" > 0);
ALTER TABLE "user_subscriptions" ADD CONSTRAINT "user_subscriptions_trial_window"
  CHECK ("trial_ends_at" IS NULL OR "trial_started_at" IS NULL OR "trial_ends_at" > "trial_started_at");
