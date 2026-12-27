-- A department is fixed at registration; moving to another needs an administrator's approval.
CREATE TABLE "department_change_requests" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "from_department" TEXT NOT NULL,
    "to_department" TEXT NOT NULL,
    "status" "ReplacementStatus" NOT NULL DEFAULT 'PENDING',
    "requested_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewed_by_id" TEXT,
    "reviewed_at" TIMESTAMP(3),
    "decision_note" TEXT,

    CONSTRAINT "department_change_requests_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "department_change_requests_user_id_requested_at_idx" ON "department_change_requests"("user_id", "requested_at");
CREATE INDEX "department_change_requests_status_requested_at_idx" ON "department_change_requests"("status", "requested_at");
-- One open request per account.
CREATE UNIQUE INDEX "department_change_requests_one_pending_per_user"
  ON "department_change_requests" ("user_id") WHERE "status" = 'PENDING';

ALTER TABLE "department_change_requests" ADD CONSTRAINT "department_change_requests_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
