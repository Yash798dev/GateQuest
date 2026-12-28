-- CreateEnum
CREATE TYPE "VideoAvailability" AS ENUM ('AVAILABLE', 'UNAVAILABLE');

-- CreateEnum
CREATE TYPE "VideoMappingStatus" AS ENUM ('PENDING', 'AUTO_EVALUATED', 'HUMAN_REVIEWED', 'VERIFIED', 'REJECTED', 'NEEDS_REVERIFICATION');

-- CreateEnum
CREATE TYPE "VideoCategory" AS ENUM ('CONCEPT_EXPLANATION', 'PROBLEM_SOLVING', 'ADVANCED_PRACTICE');

-- CreateEnum
CREATE TYPE "VideoFeedbackKind" AS ENUM ('HELPFUL', 'NOT_RELEVANT', 'INCORRECT', 'UNAVAILABLE');

-- CreateTable
CREATE TABLE "video_concepts" (
    "id" TEXT NOT NULL,
    "department_code" TEXT NOT NULL,
    "topic_id" TEXT,
    "name" TEXT NOT NULL,
    "terms" TEXT[],
    "exclude_terms" TEXT[],
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "video_concepts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "question_video_concepts" (
    "question_id" TEXT NOT NULL,
    "concept_id" TEXT NOT NULL,

    CONSTRAINT "question_video_concepts_pkey" PRIMARY KEY ("question_id","concept_id")
);

-- CreateTable
CREATE TABLE "videos" (
    "id" TEXT NOT NULL,
    "youtube_video_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "channel_id" TEXT NOT NULL,
    "channel_name" TEXT NOT NULL,
    "thumbnail_url" TEXT NOT NULL,
    "duration_seconds" INTEGER NOT NULL,
    "published_at" TIMESTAMP(3) NOT NULL,
    "category_id" TEXT,
    "has_captions" BOOLEAN NOT NULL DEFAULT false,
    "embeddable" BOOLEAN NOT NULL,
    "availability" "VideoAvailability" NOT NULL DEFAULT 'AVAILABLE',
    "unavailable_reason" TEXT,
    "blocked_at" TIMESTAMP(3),
    "block_reason" TEXT,
    "source" TEXT NOT NULL,
    "last_checked_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "videos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "video_mappings" (
    "id" TEXT NOT NULL,
    "video_id" TEXT NOT NULL,
    "concept_id" TEXT,
    "question_id" TEXT,
    "category" "VideoCategory" NOT NULL,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "status" "VideoMappingStatus" NOT NULL DEFAULT 'PENDING',
    "screening" JSONB,
    "scores" JSONB,
    "total_score" INTEGER,
    "review_note" TEXT,
    "reviewed_by" TEXT,
    "reviewed_at" TIMESTAMP(3),
    "review_due_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "video_mappings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "video_review_logs" (
    "id" TEXT NOT NULL,
    "video_id" TEXT NOT NULL,
    "mapping_id" TEXT,
    "action" TEXT NOT NULL,
    "status" "VideoMappingStatus",
    "evidence" JSONB,
    "note" TEXT,
    "actor_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "video_review_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "video_feedback" (
    "id" TEXT NOT NULL,
    "video_id" TEXT NOT NULL,
    "question_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "kind" "VideoFeedbackKind" NOT NULL,
    "note" TEXT,
    "resolved_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "video_feedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "video_api_usage" (
    "day" TEXT NOT NULL,
    "search_calls" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "video_api_usage_pkey" PRIMARY KEY ("day")
);

-- CreateIndex
CREATE INDEX "video_concepts_topic_id_idx" ON "video_concepts"("topic_id");

-- CreateIndex
CREATE UNIQUE INDEX "video_concepts_department_code_name_key" ON "video_concepts"("department_code", "name");

-- CreateIndex
CREATE INDEX "question_video_concepts_concept_id_idx" ON "question_video_concepts"("concept_id");

-- CreateIndex
CREATE UNIQUE INDEX "videos_youtube_video_id_key" ON "videos"("youtube_video_id");

-- CreateIndex
CREATE INDEX "videos_last_checked_at_idx" ON "videos"("last_checked_at");

-- CreateIndex
CREATE INDEX "videos_channel_id_idx" ON "videos"("channel_id");

-- CreateIndex
CREATE INDEX "video_mappings_concept_id_status_idx" ON "video_mappings"("concept_id", "status");

-- CreateIndex
CREATE INDEX "video_mappings_question_id_status_idx" ON "video_mappings"("question_id", "status");

-- CreateIndex
CREATE INDEX "video_mappings_status_updated_at_idx" ON "video_mappings"("status", "updated_at");

-- CreateIndex
CREATE UNIQUE INDEX "video_mappings_video_id_concept_id_key" ON "video_mappings"("video_id", "concept_id");

-- CreateIndex
CREATE UNIQUE INDEX "video_mappings_video_id_question_id_key" ON "video_mappings"("video_id", "question_id");

-- CreateIndex
CREATE INDEX "video_review_logs_video_id_created_at_idx" ON "video_review_logs"("video_id", "created_at");

-- CreateIndex
CREATE INDEX "video_review_logs_mapping_id_idx" ON "video_review_logs"("mapping_id");

-- CreateIndex
CREATE INDEX "video_feedback_video_id_resolved_at_idx" ON "video_feedback"("video_id", "resolved_at");

-- CreateIndex
CREATE UNIQUE INDEX "video_feedback_video_id_question_id_user_id_key" ON "video_feedback"("video_id", "question_id", "user_id");

-- AddForeignKey
ALTER TABLE "video_concepts" ADD CONSTRAINT "video_concepts_topic_id_fkey" FOREIGN KEY ("topic_id") REFERENCES "topics"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "question_video_concepts" ADD CONSTRAINT "question_video_concepts_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "questions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "question_video_concepts" ADD CONSTRAINT "question_video_concepts_concept_id_fkey" FOREIGN KEY ("concept_id") REFERENCES "video_concepts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "video_mappings" ADD CONSTRAINT "video_mappings_video_id_fkey" FOREIGN KEY ("video_id") REFERENCES "videos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "video_mappings" ADD CONSTRAINT "video_mappings_concept_id_fkey" FOREIGN KEY ("concept_id") REFERENCES "video_concepts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "video_mappings" ADD CONSTRAINT "video_mappings_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "questions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "video_review_logs" ADD CONSTRAINT "video_review_logs_video_id_fkey" FOREIGN KEY ("video_id") REFERENCES "videos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "video_feedback" ADD CONSTRAINT "video_feedback_video_id_fkey" FOREIGN KEY ("video_id") REFERENCES "videos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "video_feedback" ADD CONSTRAINT "video_feedback_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "questions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "video_feedback" ADD CONSTRAINT "video_feedback_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- A mapping targets one concept or one question, never both or neither.
ALTER TABLE "video_mappings" ADD CONSTRAINT "video_mappings_one_target_check"
  CHECK (("concept_id" IS NULL) <> ("question_id" IS NULL));
