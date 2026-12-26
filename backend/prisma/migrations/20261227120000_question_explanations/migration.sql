-- CreateEnum
CREATE TYPE "ExplanationStatus" AS ENUM ('PENDING', 'IN_PROGRESS', 'PREPARED', 'VERIFIED', 'NEEDS_REVIEW', 'FAILED');

-- CreateTable
CREATE TABLE "question_explanations" (
    "id" TEXT NOT NULL,
    "question_id" TEXT NOT NULL,
    "status" "ExplanationStatus" NOT NULL DEFAULT 'PREPARED',
    "content" JSONB NOT NULL,
    "derived_answer" TEXT,
    "key_matches" BOOLEAN,
    "review_note" TEXT,
    "content_version" INTEGER NOT NULL DEFAULT 1,
    "source_batch" TEXT,
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "question_explanations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "question_explanations_question_id_key" ON "question_explanations"("question_id");

-- CreateIndex
CREATE INDEX "question_explanations_status_idx" ON "question_explanations"("status");

-- AddForeignKey
ALTER TABLE "question_explanations" ADD CONSTRAINT "question_explanations_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "questions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

