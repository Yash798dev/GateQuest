# GATE QUEST - Data Dictionary

## Overview

This document defines the normalized database schema for the GATE QUEST platform. The schema is designed to store GATE question data in a normalized, immutable format while supporting the platform's features including gamification, analytics, and AI tutoring.

## Entity Relationship Diagram

```
┌─────────────┐       ┌─────────────┐       ┌─────────────┐
│    Exam     │───────│   Paper     │───────│   Session   │
└─────────────┘       └─────────────┘       └─────────────┘
                            │
                            │
                            ▼
┌─────────────┐       ┌─────────────┐       ┌─────────────┐
│  Question   │───────│   Option    │       │ AnswerKey   │
└─────────────┘       └─────────────┘       └─────────────┘
       │
       ├─────────────┬─────────────┬─────────────┐
       ▼             ▼             ▼             ▼
┌─────────────┐ ┌─────────────┐ ┌─────────────┐ ┌─────────────┐
│ Explanation │ │   Diagram   │ │   Topic     │ │ Verification│
└─────────────┘ └─────────────┘ └─────────────┘ └─────────────┘
                                          │
                                          ▼
                                   ┌─────────────┐
                                   │   Subject   │
                                   └─────────────┘
```

## Core Tables

### 1. exams

Stores exam year and department information.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | UUID | PK, NOT NULL | Unique identifier |
| year | INTEGER | NOT NULL, UNIQUE | GATE exam year (e.g., 2021) |
| department_code | VARCHAR(10) | NOT NULL | Department code (e.g., "CS") |
| department_name | VARCHAR(100) | NOT NULL | Full department name |
| created_at | TIMESTAMP | NOT NULL, DEFAULT NOW() | Record creation timestamp |
| updated_at | TIMESTAMP | NOT NULL, DEFAULT NOW() | Record update timestamp |

**Indexes:**
- `idx_exams_year` (year)
- `idx_exams_department` (department_code)

**Unique Constraint:**
- `uc_exams_year_department` (year, department_code)

---

### 2. papers

Stores paper information for each exam.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | UUID | PK, NOT NULL | Unique identifier |
| exam_id | UUID | FK, NOT NULL | Reference to exams.id |
| paper_code | VARCHAR(20) | NOT NULL | Paper code (e.g., "CS-1", "CS-2") |
| paper_name | VARCHAR(100) | NOT NULL | Paper name |
| total_marks | INTEGER | NOT NULL | Total marks for the paper |
| duration_minutes | INTEGER | NOT NULL | Exam duration in minutes |
| created_at | TIMESTAMP | NOT NULL, DEFAULT NOW() | Record creation timestamp |
| updated_at | TIMESTAMP | NOT NULL, DEFAULT NOW() | Record update timestamp |

**Indexes:**
- `idx_papers_exam` (exam_id)
- `idx_papers_code` (paper_code)

**Foreign Keys:**
- `fk_papers_exam` (exam_id) → exams(id)

---

### 3. sessions

Stores session information for each paper.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | UUID | PK, NOT NULL | Unique identifier |
| paper_id | UUID | FK, NOT NULL | Reference to papers.id |
| session_number | INTEGER | NOT NULL | Session number (e.g., 1, 2, 5, 6) |
| session_date | DATE | Date of the session | |
| created_at | TIMESTAMP | NOT NULL, DEFAULT NOW() | Record creation timestamp |
| updated_at | TIMESTAMP | NOT NULL, DEFAULT NOW() | Record update timestamp |

**Indexes:**
- `idx_sessions_paper` (paper_id)
- `idx_sessions_number` (session_number)

**Foreign Keys:**
- `fk_sessions_paper` (paper_id) → papers(id)

**Unique Constraint:**
- `uc_sessions_paper_number` (paper_id, session_number)

---

### 4. subjects

Stores subject taxonomy.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | UUID | PK, NOT NULL | Unique identifier |
| subject_code | VARCHAR(20) | NOT NULL, UNIQUE | Subject code (e.g., "GA", "CS") |
| subject_name | VARCHAR(100) | NOT NULL | Full subject name |
| description | TEXT | Subject description | |
| parent_subject_id | UUID | FK | Parent subject for hierarchy |
| created_at | TIMESTAMP | NOT NULL, DEFAULT NOW() | Record creation timestamp |
| updated_at | TIMESTAMP | NOT NULL, DEFAULT NOW() | Record update timestamp |

**Indexes:**
- `idx_subjects_code` (subject_code)
- `idx_subjects_parent` (parent_subject_id)

**Foreign Keys:**
- `fk_subjects_parent` (parent_subject_id) → subjects(id)

---

### 5. topics

Stores topic taxonomy within subjects.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | UUID | PK, NOT NULL | Unique identifier |
| subject_id | UUID | FK, NOT NULL | Reference to subjects.id |
| topic_code | VARCHAR(50) | NOT NULL | Topic code |
| topic_name | VARCHAR(200) | NOT NULL | Topic name |
| description | TEXT | Topic description | |
| parent_topic_id | UUID | FK | Parent topic for hierarchy |
| created_at | TIMESTAMP | NOT NULL, DEFAULT NOW() | Record creation timestamp |
| updated_at | TIMESTAMP | NOT NULL, DEFAULT NOW() | Record update timestamp |

**Indexes:**
- `idx_topics_subject` (subject_id)
- `idx_topics_code` (topic_code)
- `idx_topics_parent` (parent_topic_id)

**Foreign Keys:**
- `fk_topics_subject` (subject_id) → subjects(id)
- `fk_topics_parent` (parent_topic_id) → topics(id)

**Unique Constraint:**
- `uc_topics_subject_code` (subject_id, topic_code)

---

### 6. questions

The core table storing immutable question data.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | UUID | PK, NOT NULL | Unique identifier |
| session_id | UUID | FK, NOT NULL | Reference to sessions.id |
| subject_id | UUID | FK, NOT NULL | Reference to subjects.id |
| topic_id | UUID | FK, NOT NULL | Reference to topics.id |
| question_number | INTEGER | NOT NULL | Question number in paper |
| section | VARCHAR(10) | NOT NULL | Section (e.g., "GA", "CS") |
| type | VARCHAR(10) | NOT NULL | Question type: "MCQ", "MSQ", "NAT" |
| marks | INTEGER | NOT NULL | Marks for the question (1 or 2) |
| question_text | TEXT | NOT NULL | Original question text (immutable) |
| difficulty | VARCHAR(10) | NOT NULL | Difficulty: "Easy", "Medium", "Hard" |
| source_page | INTEGER | Page number in original PDF | |
| schema_version | VARCHAR(20) | NOT NULL | Dataset schema version |
| original_json_hash | VARCHAR(64) | NOT NULL | Hash of original JSON for integrity |
| created_at | TIMESTAMP | NOT NULL, DEFAULT NOW() | Record creation timestamp |
| updated_at | TIMESTAMP | NOT NULL, DEFAULT NOW() | Record update timestamp |

**Indexes:**
- `idx_questions_session` (session_id)
- `idx_questions_subject` (subject_id)
- `idx_questions_topic` (topic_id)
- `idx_questions_type` (type)
- `idx_questions_difficulty` (difficulty)
- `idx_questions_section` (section)
- `idx_questions_number` (question_number)
- `idx_questions_schema_version` (schema_version)

**Foreign Keys:**
- `fk_questions_session` (session_id) → sessions(id)
- `fk_questions_subject` (subject_id) → subjects(id)
- `fk_questions_topic` (topic_id) → topics(id)

**Unique Constraint:**
- `uc_questions_session_number` (session_id, question_number)

**Constraints:**
- `chk_questions_type` (type IN ('MCQ', 'MSQ', 'NAT'))
- `chk_questions_marks` (marks IN (1, 2))
- `chk_questions_difficulty` (difficulty IN ('Easy', 'Medium', 'Hard'))

---

### 7. options

Stores question options for MCQ and MSQ questions.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | UUID | PK, NOT NULL | Unique identifier |
| question_id | UUID | FK, NOT NULL | Reference to questions.id |
| option_label | VARCHAR(5) | NOT NULL | Option label: "A", "B", "C", "D" |
| option_text | TEXT | NOT NULL | Original option text (immutable) |
| created_at | TIMESTAMP | NOT NULL, DEFAULT NOW() | Record creation timestamp |
| updated_at | TIMESTAMP | NOT NULL, DEFAULT NOW() | Record update timestamp |

**Indexes:**
- `idx_options_question` (question_id)
- `idx_options_label` (option_label)

**Foreign Keys:**
- `fk_options_question` (question_id) → questions(id)

**Unique Constraint:**
- `uc_options_question_label` (question_id, option_label)

**Constraints:**
- `chk_options_label` (option_label IN ('A', 'B', 'C', 'D'))

---

### 8. answer_keys

Stores official answer keys with verification status.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | UUID | PK, NOT NULL | Unique identifier |
| question_id | UUID | FK, NOT NULL | Reference to questions.id |
| answer | TEXT | NOT NULL | Correct answer (option label or numeric value) |
| is_alternate | BOOLEAN | NOT NULL, DEFAULT FALSE | Whether this is an alternate correct answer |
| verification_status | VARCHAR(50) | NOT NULL | Verification status |
| verification_notes | TEXT | Additional verification notes | |
| created_at | TIMESTAMP | NOT NULL, DEFAULT NOW() | Record creation timestamp |
| updated_at | TIMESTAMP | NOT NULL, DEFAULT NOW() | Record update timestamp |

**Indexes:**
- `idx_answer_keys_question` (question_id)
- `idx_answer_keys_verification` (verification_status)

**Foreign Keys:**
- `fk_answer_keys_question` (question_id) → questions(id)

**Verification Status Values:**
- "official_key_matched"
- "official_key_matched_independently_calculated"
- "official_key_matched_independently_explained"
- "official_key_mta"
- "disputed"
- "pending_review"

---

### 9. explanations

Stores detailed explanations for questions.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | UUID | PK, NOT NULL | Unique identifier |
| question_id | UUID | FK, NOT NULL, UNIQUE | Reference to questions.id |
| explanation_text | TEXT | NOT NULL | Detailed explanation |
| created_at | TIMESTAMP | NOT NULL, DEFAULT NOW() | Record creation timestamp |
| updated_at | TIMESTAMP | NOT NULL, DEFAULT NOW() | Record update timestamp |

**Indexes:**
- `idx_explanations_question` (question_id)

**Foreign Keys:**
- `fk_explanations_question` (question_id) → questions(id)

---

### 10. option_explanations

Stores explanations for why incorrect options are wrong.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | UUID | PK, NOT NULL | Unique identifier |
| question_id | UUID | FK, NOT NULL | Reference to questions.id |
| option_label | VARCHAR(5) | NOT NULL | Option label being explained |
| explanation_text | TEXT | NOT NULL | Why this option is wrong |
| created_at | TIMESTAMP | NOT NULL, DEFAULT NOW() | Record creation timestamp |
| updated_at | TIMESTAMP | NOT NULL, DEFAULT NOW() | Record update timestamp |

**Indexes:**
- `idx_option_explanations_question` (question_id)
- `idx_option_explanations_label` (option_label)

**Foreign Keys:**
- `fk_option_explanations_question` (question_id) → questions(id)

**Unique Constraint:**
- `uc_option_explanations_question_label` (question_id, option_label)

---

### 11. diagrams

Stores diagram metadata and references.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | UUID | PK, NOT NULL | Unique identifier |
| question_id | UUID | FK, NOT NULL, UNIQUE | Reference to questions.id |
| description | TEXT | Diagram description | |
| source_page | INTEGER | Page number in original PDF | |
| file_path | VARCHAR(500) | Path to diagram image file | |
| file_type | VARCHAR(20) | File type (e.g., "png", "jpg") | |
| created_at | TIMESTAMP | NOT NULL, DEFAULT NOW() | Record creation timestamp |
| updated_at | TIMESTAMP | NOT NULL, DEFAULT NOW() | Record update timestamp |

**Indexes:**
- `idx_diagrams_question` (question_id)

**Foreign Keys:**
- `fk_diagrams_question` (question_id) → questions(id)

---

### 12. source_documents

Stores references to original PDF documents.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | UUID | PK, NOT NULL | Unique identifier |
| exam_id | UUID | FK, NOT NULL | Reference to exams.id |
| document_name | VARCHAR(200) | NOT NULL | Document name |
| file_path | VARCHAR(500) | NOT NULL | Path to PDF file |
| file_hash | VARCHAR(64) | File hash for integrity | |
| uploaded_at | TIMESTAMP | NOT NULL, DEFAULT NOW() | Upload timestamp |
| created_at | TIMESTAMP | NOT NULL, DEFAULT NOW() | Record creation timestamp |
| updated_at | TIMESTAMP | NOT NULL, DEFAULT NOW() | Record update timestamp |

**Indexes:**
- `idx_source_documents_exam` (exam_id)

**Foreign Keys:**
- `fk_source_documents_exam` (exam_id) → exams(id)

---

### 13. verification_history

Stores audit trail for data verification.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | UUID | PK, NOT NULL | Unique identifier |
| question_id | UUID | FK, NOT NULL | Reference to questions.id |
| verified_by | VARCHAR(100) | NOT NULL | Who verified the data |
| verification_date | TIMESTAMP | NOT NULL, DEFAULT NOW() | Verification timestamp |
| verification_status | VARCHAR(50) | NOT NULL | Status of verification |
| notes | TEXT | Verification notes | |
| created_at | TIMESTAMP | NOT NULL, DEFAULT NOW() | Record creation timestamp |

**Indexes:**
- `idx_verification_history_question` (question_id)
- `idx_verification_history_date` (verification_date)

**Foreign Keys:**
- `fk_verification_history_question` (question_id) → questions(id)

---

## User Tables

### 14. users

Stores user account information.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | UUID | PK, NOT NULL | Unique identifier |
| email | VARCHAR(255) | NOT NULL, UNIQUE | User email |
| password_hash | VARCHAR(255) | NOT NULL | Bcrypt hashed password |
| full_name | VARCHAR(200) | NOT NULL | User's full name |
| display_name | VARCHAR(100) | Display name (public) |
| avatar_url | VARCHAR(500) | Profile avatar URL |
| date_of_birth | DATE | Date of birth | |
| target_exam_year | INTEGER | Target GATE exam year | |
| target_department | VARCHAR(10) | Target department | |
| is_verified | BOOLEAN | NOT NULL, DEFAULT FALSE | Email verification status |
| is_active | BOOLEAN | NOT NULL, DEFAULT TRUE | Account status |
| created_at | TIMESTAMP | NOT NULL, DEFAULT NOW() | Account creation timestamp |
| updated_at | TIMESTAMP | NOT NULL, DEFAULT NOW() | Account update timestamp |
| last_login_at | TIMESTAMP | Last login timestamp | |

**Indexes:**
- `idx_users_email` (email)
- `idx_users_display_name` (display_name)

---

### 15. user_progress

Stores user progress and gamification data.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | UUID | PK, NOT NULL | Unique identifier |
| user_id | UUID | FK, NOT NULL, UNIQUE | Reference to users.id |
| total_xp | INTEGER | NOT NULL, DEFAULT 0 | Total XP earned |
| current_level | INTEGER | NOT NULL, DEFAULT 1 | Current level |
| current_streak | INTEGER | NOT NULL, DEFAULT 0 | Current daily streak |
| longest_streak | INTEGER | NOT NULL, DEFAULT 0 | Longest streak achieved |
| questions_answered | INTEGER | NOT NULL, DEFAULT 0 | Total questions answered |
| questions_correct | INTEGER | NOT NULL, DEFAULT 0 | Total correct answers |
| mock_tests_taken | INTEGER | NOT NULL, DEFAULT 0 | Total mock tests taken |
| created_at | TIMESTAMP | NOT NULL, DEFAULT NOW() | Record creation timestamp |
| updated_at | TIMESTAMP | NOT NULL, DEFAULT NOW() | Record update timestamp |

**Indexes:**
- `idx_user_progress_user` (user_id)
- `idx_user_progress_level` (current_level)
- `idx_user_progress_xp` (total_xp)

**Foreign Keys:**
- `fk_user_progress_user` (user_id) → users(id)

---

### 16. user_question_attempts

Stores individual question attempts by users.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | UUID | PK, NOT NULL | Unique identifier |
| user_id | UUID | FK, NOT NULL | Reference to users.id |
| question_id | UUID | FK, NOT NULL | Reference to questions.id |
| user_answer | TEXT | User's answer | |
| is_correct | BOOLEAN | NOT NULL | Whether answer was correct |
| time_taken_seconds | INTEGER | Time taken to answer | |
| xp_earned | INTEGER | NOT NULL, DEFAULT 0 | XP earned for this attempt |
| attempted_at | TIMESTAMP | NOT NULL, DEFAULT NOW() | Attempt timestamp |
| practice_mode | VARCHAR(50) | Practice mode used | |
| created_at | TIMESTAMP | NOT NULL, DEFAULT NOW() | Record creation timestamp |

**Indexes:**
- `idx_user_question_attempts_user` (user_id)
- `idx_user_question_attempts_question` (question_id)
- `idx_user_question_attempts_date` (attempted_at)

**Foreign Keys:**
- `fk_user_question_attempts_user` (user_id) → users(id)
- `fk_user_question_attempts_question` (question_id) → questions(id)

---

### 17. user_achievements

Stores user achievements and badges.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | UUID | PK, NOT NULL | Unique identifier |
| user_id | UUID | FK, NOT NULL | Reference to users.id |
| achievement_code | VARCHAR(50) | NOT NULL | Achievement code |
| achievement_name | VARCHAR(100) | NOT NULL | Achievement name |
| achievement_description | TEXT | Achievement description | |
| earned_at | TIMESTAMP | NOT NULL, DEFAULT NOW() | Achievement earned timestamp |
| created_at | TIMESTAMP | NOT NULL, DEFAULT NOW() | Record creation timestamp |

**Indexes:**
- `idx_user_achievements_user` (user_id)
- `idx_user_achievements_code` (achievement_code)

**Foreign Keys:**
- `fk_user_achievements_user` (user_id) → users(id)

**Unique Constraint:**
- `uc_user_achievements_user_code` (user_id, achievement_code)

---

### 18. user_bookmarks

Stores questions bookmarked by users.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | UUID | PK, NOT NULL | Unique identifier |
| user_id | UUID | FK, NOT NULL | Reference to users.id |
| question_id | UUID | FK, NOT NULL | Reference to questions.id |
| notes | TEXT | User's notes on the question | |
| bookmarked_at | TIMESTAMP | NOT NULL, DEFAULT NOW() | Bookmark timestamp |
| created_at | TIMESTAMP | NOT NULL, DEFAULT NOW() | Record creation timestamp |

**Indexes:**
- `idx_user_bookmarks_user` (user_id)
- `idx_user_bookmarks_question` (question_id)

**Foreign Keys:**
- `fk_user_bookmarks_user` (user_id) → users(id)
- `fk_user_bookmarks_question` (question_id) → questions(id)

**Unique Constraint:**
- `uc_user_bookmarks_user_question` (user_id, question_id)

---

## Mock Test Tables

### 19. mock_tests

Stores mock test sessions.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | UUID | PK, NOT NULL | Unique identifier |
| user_id | UUID | FK, NOT NULL | Reference to users.id |
| test_name | VARCHAR(200) | NOT NULL | Test name/description |
| session_id | UUID | FK | Reference to sessions.id (if full paper) | |
| total_questions | INTEGER | NOT NULL | Total questions in test |
| total_marks | INTEGER | NOT NULL | Total marks for test |
| duration_minutes | INTEGER | NOT NULL | Test duration |
| marks_obtained | INTEGER | Marks obtained | |
| percentile | DECIMAL(5,2) | Percentile score | |
| status | VARCHAR(20) | NOT NULL | Test status |
| started_at | TIMESTAMP | NOT NULL | Test start timestamp |
| submitted_at | TIMESTAMP | Test submission timestamp | |
| created_at | TIMESTAMP | NOT NULL, DEFAULT NOW() | Record creation timestamp |
| updated_at | TIMESTAMP | NOT NULL, DEFAULT NOW() | Record update timestamp |

**Indexes:**
- `idx_mock_tests_user` (user_id)
- `idx_mock_tests_session` (session_id)
- `idx_mock_tests_status` (status)
- `idx_mock_tests_date` (started_at)

**Foreign Keys:**
- `fk_mock_tests_user` (user_id) → users(id)
- `fk_mock_tests_session` (session_id) → sessions(id)

**Status Values:**
- "in_progress"
- "submitted"
- "abandoned"

---

### 20. mock_test_answers

Stores user answers for mock tests.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | UUID | PK, NOT NULL | Unique identifier |
| mock_test_id | UUID | FK, NOT NULL | Reference to mock_tests.id |
| question_id | UUID | FK, NOT NULL | Reference to questions.id |
| user_answer | TEXT | User's answer | |
| is_correct | BOOLEAN | Whether answer was correct | |
| marks_obtained | INTEGER | Marks obtained for this question | |
| time_taken_seconds | INTEGER | Time taken | |
| is_marked_for_review | BOOLEAN | NOT NULL, DEFAULT FALSE | Marked for review flag |
| answered_at | TIMESTAMP | Answer timestamp | |
| created_at | TIMESTAMP | NOT NULL, DEFAULT NOW() | Record creation timestamp |

**Indexes:**
- `idx_mock_test_answers_test` (mock_test_id)
- `idx_mock_test_answers_question` (question_id)

**Foreign Keys:**
- `fk_mock_test_answers_test` (mock_test_id) → mock_tests(id)
- `fk_mock_test_answers_question` (question_id) → questions(id)

**Unique Constraint:**
- `uc_mock_test_answers_test_question` (mock_test_id, question_id)

---

## Data Integrity Rules

### Immutability Constraints

**CRITICAL:** The following fields must never be modified after insertion:

1. **questions.question_text** - Original question wording
2. **options.option_text** - Original option text
3. **answer_keys.answer** - Official answer
4. **questions.marks** - Original marks
5. **questions.question_number** - Original question number
6. **questions.type** - Original question type

### Validation Rules

1. **Question Type Validation:**
   - MCQ: Must have exactly 4 options (A, B, C, D)
   - MSQ: Must have exactly 4 options (A, B, C, D), multiple correct
   - NAT: May have null options, answer is numeric

2. **Answer Key Validation:**
   - MCQ: Exactly one correct answer
   - MSQ: One or more correct answers
   - NAT: Numeric answer with optional tolerance range

3. **Marking Scheme:**
   - 1-mark questions: +1 for correct, -0.33 for wrong
   - 2-mark questions: +2 for correct, -0.67 for wrong
   - NAT: No negative marking

4. **MTA Handling:**
   - If verification_status is "official_key_mta", all students get full marks
   - This must be reflected in scoring logic

### Cascade Rules

- Deleting a question should cascade to: options, answer_keys, explanations, option_explanations, diagrams, verification_history
- Deleting a user should cascade to: user_progress, user_question_attempts, user_achievements, user_bookmarks, mock_tests
- Deleting a mock_test should cascade to: mock_test_answers

## Indexing Strategy

### Read-Heavy Indexes
- All foreign keys
- Frequently queried fields: type, difficulty, subject, topic
- Date fields for analytics: attempted_at, started_at, earned_at

### Write-Heavy Considerations
- Limit indexes on tables with high write frequency (user_question_attempts)
- Use partial indexes where appropriate
- Consider index-only scans for common queries

## pgvector Integration

For AI Tutor RAG functionality:

### 21. question_embeddings

Stores vector embeddings for questions.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | UUID | PK, NOT NULL | Unique identifier |
| question_id | UUID | FK, NOT NULL, UNIQUE | Reference to questions.id |
| embedding | vector(1536) | NOT NULL | Vector embedding |
| model_version | VARCHAR(50) | NOT NULL | Embedding model version |
| created_at | TIMESTAMP | NOT NULL, DEFAULT NOW() | Creation timestamp |

**Indexes:**
- `idx_question_embeddings_vector` (embedding vector_cosine_ops)

**Foreign Keys:**
- `fk_question_embeddings_question` (question_id) → questions(id)

### 22. explanation_embeddings

Stores vector embeddings for explanations.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | UUID | PK, NOT NULL | Unique identifier |
| explanation_id | UUID | FK, NOT NULL, UNIQUE | Reference to explanations.id |
| embedding | vector(1536) | NOT NULL | Vector embedding |
| model_version | VARCHAR(50) | NOT NULL | Embedding model version |
| created_at | TIMESTAMP | NOT NULL, DEFAULT NOW() | Creation timestamp |

**Indexes:**
- `idx_explanation_embeddings_vector` (embedding vector_cosine_ops)

**Foreign Keys:**
- `fk_explanation_embeddings_explanation` (explanation_id) → explanations(id)

## Migration Strategy

1. **Phase 1:** Create core tables (exams, papers, sessions, subjects, topics, questions)
2. **Phase 2:** Create question-related tables (options, answer_keys, explanations, diagrams)
3. **Phase 3:** Create user tables (users, user_progress, user_question_attempts)
4. **Phase 4:** Create gamification tables (user_achievements, user_bookmarks)
5. **Phase 5:** Create mock test tables (mock_tests, mock_test_answers)
6. **Phase 6:** Create pgvector tables (question_embeddings, explanation_embeddings)

## Data Types Summary

- **UUID:** All primary keys and foreign keys
- **INTEGER:** Counts, marks, durations, page numbers
- **VARCHAR:** Codes, names, short strings
- **TEXT:** Long content (questions, explanations)
- **BOOLEAN:** Flags and status
- **TIMESTAMP:** Dates and times
- **DATE:** Dates without time
- **DECIMAL:** Percentages and precise numbers
- **vector(1536):** OpenAI embeddings (pgvector)

## Notes

- All tables include `created_at` and `updated_at` timestamps
- All immutable fields should have triggers preventing updates
- Use database constraints for data validation
- Implement soft deletes for user data (is_active flag)
- Archive old user_question_attempts to maintain performance
