// Shared API response types for the GATE QUEST backend.

export type Theme = 'dark' | 'light';
export type QuestionType = 'MCQ' | 'MSQ' | 'NAT';
export type Difficulty = 'Easy' | 'Medium' | 'Hard';

export interface LevelInfo {
  level: number;
  name: string;
  currentXP: number;
  levelStartXP: number;
  nextLevelXP: number | null;
  nextLevelName: string | null;
  xpIntoLevel: number;
  xpForLevel: number;
  xpToNextLevel: number;
  progressPercent: number;
  isMaxLevel: boolean;
  rewards: string[];
}

export interface LevelDef {
  level: number;
  requiredXP: number;
  rewards: string[];
  name: string;
}

export interface ProgressSummary {
  totalXP: number;
  currentLevel: number;
  levelName: string;
  currentStreak: number;
  longestStreak: number;
  questionsAnswered: number;
  questionsCorrect: number;
  accuracy: number;
  mockTestsTaken: number;
  level: LevelInfo;
}

export interface DepartmentRequest {
  id: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
  fromDepartment: string;
  toDepartment: string;
  requestedAt: string;
  reviewedAt: string | null;
  decisionNote: string | null;
}

export interface User {
  id: string;
  email: string;
  fullName: string;
  displayName: string;
  avatarUrl: string | null;
  targetExamYear: number | null;
  targetDepartment: string | null;
  departmentRequest?: DepartmentRequest | null;
  isVerified: boolean;
  isAdmin: boolean;
  createdAt: string;
  counts?: { bookmarks: number; notes: number; mistakesToRevise: number };
  progress: ProgressSummary | null;
}

export interface AuthResponse {
  token: string;
  user: User;
  entitlement?: Entitlement;
  device?: { id: string; isNew: boolean; slotsUsed: number; slotLimit: number };
  trialOutcome?: 'GRANTED' | 'EXISTING' | 'DENIED' | 'DISABLED';
}

// ---------------- Catalog ----------------

export interface CatalogSession {
  id: string;
  sessionNumber: number;
  questionCount: number;
}

export interface CatalogPaper {
  id: string;
  paperCode: string;
  paperName: string;
  totalMarks: number;
  durationMinutes: number;
  sessions: CatalogSession[];
}

export interface CatalogExam {
  year: number;
  departmentCode: string;
  departmentName: string;
  papers: CatalogPaper[];
}

export interface CatalogSubject {
  subjectCode: string;
  subjectName: string;
  questionCount: number;
}

export interface CatalogTopic {
  topicCode: string;
  topicName: string;
  subjectCode: string | null;
  subjectName: string | null;
  questionCount: number;
}

export interface Catalog {
  departmentTotals: Array<{ departmentCode: string; questionCount: number }>;
  exams: CatalogExam[];
  subjects: CatalogSubject[];
  topics: CatalogTopic[];
}

export interface QuestionOption {
  id?: string;
  optionLabel: string;
  optionText: string;
}

export interface DiagramInfo {
  description: string | null;
  sourcePage?: number | null;
  filePath?: string | null;
  fileType?: string | null;
}

export interface QuestionUserState {
  attempted: boolean;
  attempts: number;
  correctAttempts: number;
  lastIsCorrect: boolean | null;
  lastAttemptAt: string | null;
  bookmarked: boolean;
  bookmarkCollection: string | null;
  bookmarkedAt: string | null;
  bookmarkNote: string | null;
  inMistakeBook: boolean;
  mistakeWrongCount: number | null;
  mistakeRevisedAt: string | null;
  lastSkipped: boolean;
}

export interface Question {
  id: string;
  sessionId: string;
  subjectId: string;
  topicId: string;
  questionNumber: number;
  section: string;
  type: QuestionType;
  marks: number;
  questionText: string;
  difficulty: Difficulty;
  sourcePage?: number | null;
  options?: QuestionOption[];
  diagram?: DiagramInfo | null;
  subject?: { id?: string; subjectCode: string; subjectName: string } | null;
  topic?: { id?: string; topicCode: string; topicName: string } | null;
  session?: {
    id?: string;
    sessionNumber: number;
    paper?: {
      id?: string;
      paperCode: string;
      paperName?: string;
      totalMarks?: number;
      durationMinutes?: number;
      exam?: { year: number; departmentCode?: string; departmentName?: string };
    };
  } | null;
  userState?: QuestionUserState | null;
  createdAt?: string;
}

export interface UnlockedAchievement {
  code: string;
  name: string;
  description: string;
  icon: string;
  category: string;
}

// ---------------- Filters & Questions ----------------

export interface FilterPaper {
  year: number;
  departmentCode: string;
  paperCode: string;
  paperName: string;
  sessions: Array<{ sessionNumber: number; questionCount: number }>;
}

export interface FiltersResponse {
  years: number[];
  subjects: Array<{ subjectCode: string; subjectName: string }>;
  topics: Array<{ topicCode: string; topicName: string; subject: { subjectCode: string; subjectName: string } }>;
  types: Array<{ value: string; count: number }>;
  difficulties: Array<{ value: string; count: number }>;
  marks: Array<{ value: number; count: number }>;
  sections: Array<{ value: string; count: number }>;
  papers: FilterPaper[];
  totalQuestions: number;
}

export interface QuestionListResponse {
  questions: Question[];
  total: number;
  limit: number;
  offset: number;
}

export interface QuestionDetailResponse extends Question {
  userState: QuestionUserState | null;
  related: Question[];
}

export interface StatelessAnswerResponse {
  isCorrect: boolean;
  status: 'correct' | 'incorrect' | 'unattempted';
  marksObtained: number;
  mta: boolean;
  correctAnswers: string[];
  acceptedAnswers: string[];
  verificationStatus: string[];
  verificationNote: string | null;
  saved: false;
  explanation: string | null;
  whyOthersAreWrong: Record<string, string>;
  locked?: { explanation: boolean; incorrectOptions: boolean };
}

// ---------------- Practice ----------------

export interface PracticeStartResponse {
  sessionId: string;
  mode: string;
  filters: Record<string, unknown>;
  questions: Question[];
  total: number;
  reason: string | null;
}

export interface DailyQuest {
  code: string;
  title: string;
  description: string;
  target: number;
  unit: string;
  xp: number;
  metric: string;
  icon: string;
  current: number;
  completed: boolean;
  progressPercent: number;
  claimed: boolean;
  xpAwarded: number;
}

export interface QuestsResponse {
  day: string;
  attemptsToday: number;
  correctToday: number;
  studyMinutesToday: number;
  quests: DailyQuest[];
  completedCount: number;
  level?: LevelInfo;
}

export interface PracticeAnswerResponse {
  questionId?: string;
  skipped?: boolean;
  saved: boolean;
  isCorrect?: boolean;
  status?: 'correct' | 'incorrect' | 'unattempted';
  marksObtained?: number;
  xpEarned?: number;
  firstSolve?: boolean;
  totalXp?: number;
  level?: LevelInfo;
  levelUp?: { from: number; to: number; name: string } | null;
  streak?: number;
  correctAnswers?: string[];
  acceptedAnswers?: string[];
  mta?: boolean;
  verificationStatus?: string[];
  verificationNote?: string | null;
  explanation?: string | null;
  whyOthersAreWrong?: Record<string, string>;
  optionExplanations?: Array<{ optionLabel: string; explanationText: string }>;
  locked?: { explanation: boolean; incorrectOptions: boolean };
  mistakeRevised?: boolean;
  newlyUnlocked?: UnlockedAchievement[];
  dailyXpAwarded?: number;
  dailyQuests?: DailyQuest[];
}

// ---------------- Home ----------------

export interface SubjectOverview {
  subjectCode: string;
  subjectName: string;
  available: number;
  attempted: number;
  correct: number;
  accuracy: number;
  coverage: number;
}

export interface TopicBrief {
  topicCode: string;
  topicName: string;
  subjectCode: string;
  subjectName: string;
  attempted: number;
  correct: number;
  accuracy: number;
  needsRevision: number;
}

export interface HomeResponse {
  day: string;
  /** Last 14 days (IST), oldest first. Absent on an older API. */
  activity?: Array<{ date: string; attempts: number; correct: number }>;
  progress: ProgressSummary;
  level: LevelInfo;
  quests: QuestsResponse;
  stats: {
    totalAttempts: number;
    uniqueAttempted: number;
    uniqueCorrect: number;
    accuracy: number;
    coverage: number;
    totalQuestions: number;
    bookmarkedCount: number;
    notesCount: number;
    mistakesToRevise: number;
    mistakesTotal: number;
    distinctSessionsPracticed: number;
  };
  subjectOverview: SubjectOverview[];
  allSubjects: SubjectOverview[];
  weakTopics: TopicBrief[];
  strongTopics: TopicBrief[];
  recentAttempts: Array<{
    id: string;
    questionId: string;
    isCorrect: boolean;
    marksObtained: number;
    timeTakenSeconds: number | null;
    xpEarned: number;
    practiceMode: string | null;
    attemptedAt: string;
    question: {
      questionNumber: number;
      excerpt: string;
      subjectName: string;
      year: number;
      paperCode: string;
      sessionNumber: number;
      type: QuestionType;
    } | null;
  }>;
  mockSummary: {
    completed: number;
    inProgress: number;
    averageScorePercent: number;
    inProgressTests: Array<{ id: string; testName: string; totalQuestions: number; durationMinutes: number; startedAt: string }>;
    latest: { id: string; testName: string; marksObtained: number; totalMarks: number; totalQuestions: number; submittedAt: string | null } | null;
  };
  achievements: {
    earnedCount: number;
    recent: Array<{ code: string; name: string; description: string; earnedAt: string }>;
  };
}

// ---------------- Analytics ----------------

export interface DailyActivity {
  date: string;
  attempts: number;
  correct: number;
  accuracy: number;
  studySeconds: number;
  studyMinutes: number;
  xp: number;
  marks: number;
}

export interface SubjectStat {
  subjectCode: string;
  subjectName: string;
  totalAvailable: number;
  topicsCount: number;
  attempts: number;
  correct: number;
  accuracy: number;
  studySeconds: number;
  uniqueAttempted: number;
  uniqueCorrect: number;
  coverage: number;
  mastery: number;
  lastAttemptAt: string | null;
  needsRevision: number;
}

export interface TopicStat {
  topicCode: string;
  topicName: string;
  subjectCode: string;
  subjectName: string;
  totalAvailable: number;
  attempts: number;
  correct: number;
  accuracy: number;
  uniqueAttempted: number;
  uniqueCorrect: number;
  coverage: number;
  mastery: number;
  needsRevision: number;
  lastAttemptAt: string | null;
  status: 'strong' | 'steady' | 'weak';
}

export interface BreakdownStat {
  name: string;
  attempts: number;
  correct: number;
  accuracy: number;
  studySeconds: number;
  averageTimeSeconds: number;
}

export interface RecentAttempt {
  id: string;
  questionId: string;
  questionNumber: number | null;
  questionExcerpt: string;
  subjectName: string;
  topicName: string;
  year: number | null;
  paperCode: string | null;
  sessionNumber: number | null;
  type: string | null;
  difficulty: string | null;
  marks: number | null;
  isCorrect: boolean;
  marksObtained: number;
  xpEarned: number;
  timeTakenSeconds: number | null;
  practiceMode: string | null;
  attemptedAt: string;
}

export interface AnalyticsResponse {
  generatedAt: string;
  day: string;
  totals: {
    totalAttempts: number;
    uniqueQuestionsAttempted: number;
    uniqueQuestionsCorrect: number;
    correctAttempts: number;
    incorrectAttempts: number;
    accuracy: number;
    totalStudySeconds: number;
    totalStudyMinutes: number;
    averageTimeSeconds: number;
    totalNetMarks: number;
    totalXp: number;
    level: LevelInfo;
    currentStreak: number;
    longestStreak: number;
    mockTestsTaken: number;
    revisedQuestions: number;
    activeDays: number;
    currentActivityStreak: number;
    latestIncorrectQuestions: number;
    skippedCount: number;
    availableQuestions: number;
    coverage: number;
  };
  dailyActivity: DailyActivity[];
  subjectStats: SubjectStat[];
  topicStats: TopicStat[];
  untouchedTopics: Array<{ topicCode: string; topicName: string; subjectCode: string; subjectName: string; totalAvailable: number }>;
  difficultyStats: BreakdownStat[];
  typeStats: BreakdownStat[];
  recentAttempts: RecentAttempt[];
  recommendations: Array<{ type: string; title: string; detail: string }>;
}

// ---------------- Gamification ----------------

export interface Achievement {
  code: string;
  name: string;
  description: string;
  icon: string;
  category: string;
  unlocked: boolean;
  earnedAt: string | null;
  progress: { current: number; target: number };
}

export interface AchievementsResponse {
  achievements: Achievement[];
  earnedCount: number;
  totalCount: number;
  level: LevelInfo;
  levels: LevelDef[];
}

export interface XpTransaction {
  id: string;
  amount: number;
  reason: string;
  questionId: string | null;
  createdAt: string;
}

// ---------------- Leaderboard ----------------

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  targetDepartment: string | null;
  targetExamYear: number | null;
  periodXP: number;
  totalXP: number;
  level: number;
  levelName: string;
  currentLevel: number;
  currentStreak: number;
  questionsAnswered: number;
  questionsCorrect: number;
  accuracy: number;
  achievementsEarned: number;
}

export interface LeaderboardResponse {
  period: 'weekly' | 'monthly' | 'overall';
  periodLabel: string;
  since: string | null;
  totalRanked: number;
  leaderboard: LeaderboardEntry[];
  currentUser: {
    rank: number | null;
    periodXP: number;
    totalXP: number;
    inTop100: boolean;
    level?: number;
    levelName?: string;
  } | null;
}

// ---------------- Mock tests ----------------

export interface MockSummary {
  id: string;
  testName: string;
  status: 'in_progress' | 'submitted';
  totalQuestions: number;
  totalMarks: number;
  marksObtained: number | null;
  durationMinutes: number;
  startedAt: string;
  submittedAt: string | null;
  sessionId: string | null;
  session: { id: string; sessionNumber: number; paperCode: string; paperName: string; year: number; departmentCode: string } | null;
  isOfficial: boolean;
  answeredCount: number;
  correctCount: number;
  incorrectCount: number;
  unattemptedCount: number;
  accuracy: number;
  markedForReviewCount: number;
}

export interface MockQuestion extends Question {
  orderIndex: number;
  userAnswer?: string | null;
  isMarkedForReview?: boolean;
  timeTakenSeconds?: number | null;
  isCorrect?: boolean | null;
  marksObtained?: number | null;
}

export interface MockTestDetail {
  id: string;
  testName: string;
  status: 'in_progress' | 'submitted';
  totalQuestions: number;
  totalMarks: number;
  marksObtained: number | null;
  durationMinutes: number;
  startedAt: string;
  submittedAt: string | null;
  sessionId: string | null;
  session: { id: string; sessionNumber: number; paperCode: string; paperName: string; year: number; departmentCode: string } | null;
  isOfficial: boolean;
  endsAt: string;
  secondsRemaining: number;
  questions: MockQuestion[];
}

export interface MockSubmitResponse {
  id: string;
  status: 'submitted';
  testName: string;
  totalQuestions: number;
  totalMarks: number;
  marksObtained: number;
  correctCount: number;
  incorrectCount: number;
  unattemptedCount: number;
  attemptedCount: number;
  accuracy: number;
  xpEarned: number;
  questXpAwarded: number;
  totalXp: number;
  level: LevelInfo;
  levelUp: { from: number; to: number; name: string } | null;
  submittedAt: string;
  newlyUnlocked: UnlockedAchievement[];
  dailyQuests: DailyQuest[];
}

export interface MockResultQuestion {
  questionId: string;
  orderIndex: number;
  question: Question;
  userAnswer: string | string[] | null;
  status: 'correct' | 'incorrect' | 'unattempted';
  isCorrect: boolean | null;
  marksObtained: number;
  isMarkedForReview: boolean;
  timeTakenSeconds: number | null;
  solution: {
    correctAnswers: string[];
    acceptedAnswers: string[];
    mta: boolean;
    verificationStatus: string[];
    verificationNote: string | null;
    explanation: string | null;
    whyOthersAreWrong: Record<string, string>;
    optionExplanations: Array<{ optionLabel: string; explanationText: string }>;
    locked?: { explanation: boolean; incorrectOptions: boolean };
  };
}

export interface MockResultResponse {
  id: string;
  testName: string;
  status: string;
  totalQuestions: number;
  totalMarks: number;
  marksObtained: number;
  durationMinutes: number;
  startedAt: string;
  submittedAt: string | null;
  timeTakenSeconds: number;
  sessionId: string | null;
  session: { id: string; sessionNumber: number; paperCode: string; paperName: string; year: number; departmentCode: string } | null;
  isOfficial: boolean;
  correctCount: number;
  incorrectCount: number;
  unattemptedCount: number;
  attemptedCount: number;
  accuracy: number;
  scorePercent: number;
  subjectBreakdown: Array<{ subject: string; total: number; correct: number; incorrect: number; unattempted: number; marks: number }>;
  questions: MockResultQuestion[];
  history: Array<{ id: string; testName: string; marksObtained: number; totalMarks: number; submittedAt: string | null }>;
  note: string;
}

// ---------------- Bookmarks / Notes / Mistakes ----------------

export interface BookmarkItem {
  id: string;
  questionId: string;
  notes: string | null;
  collection: string;
  bookmarkedAt: string;
  question: Question;
}

export interface BookmarksResponse {
  bookmarks: BookmarkItem[];
  collections: string[];
  total: number;
}

export interface NoteItem {
  id: string;
  userId: string;
  questionId: string | null;
  subjectCode: string | null;
  title: string;
  content: string;
  createdAt: string;
  updatedAt: string;
  question?: Question | null;
}

export interface MistakeItem {
  questionId: string;
  wrongCount: number;
  lastWrongAt: string;
  revisedAt: string | null;
  needsRevision: boolean;
  question: Question;
}

export interface MistakesResponse {
  mistakes: MistakeItem[];
  counts: { total: number; needsRevision: number; revised: number };
}

// ---------------- Planner ----------------

export interface StudyPlanSettings {
  targetExamYear: number | null;
  dailyMinutes: number;
  weeklyHours: number;
  preferredSubjects: string[];
}

export interface StudyTask {
  id: string;
  userId: string;
  title: string;
  subjectName: string | null;
  taskType: string;
  scheduledDate: string;
  durationMinutes: number;
  completed: boolean;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PlannerResponse {
  plan: StudyPlanSettings;
  hasSavedPlan: boolean;
  tasks: StudyTask[];
}

export interface PlannerSuggestion {
  id: string;
  title: string;
  reason: string;
  subjectName: string | null;
  topicCode: string | null;
  taskType: string;
  durationMinutes: number;
  priority: number;
  actionMode: string;
}

// ---------------- AI Tutor ----------------

export interface TutorSource {
  questionId: string;
  questionNumber: number;
  year: number | null;
  paperCode: string | null;
  sessionNumber: number | null;
  type: QuestionType;
  marks: number;
  section: string;
  questionText: string;
  options: Array<{ label: string; text: string }>;
  subjectName: string | null;
  topicName: string | null;
  officialAnswers: string[];
  alternateAnswers: string[];
  acceptedAnswers: string[];
  verificationStatuses: string[];
  verificationFlagged: boolean;
  explanation: string | null;
  whyOthersAreWrong: Array<{ optionLabel: string; explanationText: string }>;
  diagramDescription: string | null;
  matchScore: number;
  provenance: string;
}

export interface TutorResponse {
  mode: 'llm' | 'retrieval';
  answer: string;
  answerSource: 'generated_ai' | 'verified_source';
  llmConfigured: boolean;
  llmFallback?: boolean;
  sources: TutorSource[];
  disclaimer: string;
}

// ---------------- Admin ----------------

export interface AdminUser {
  id: string;
  email: string;
  fullName: string;
  displayName: string;
  avatarUrl: string | null;
  targetExamYear: number | null;
  targetDepartment: string | null;
  isAdmin: boolean;
  isActive: boolean;
  isVerified: boolean;
  createdAt: string;
  lastLoginAt: string | null;
  progress: {
    totalXP: number;
    currentLevel: number;
    levelName: string;
    level: LevelInfo;
    currentStreak: number;
    longestStreak: number;
    questionsAnswered: number;
    questionsCorrect: number;
    mockTestsTaken: number;
  } | null;
  counts?: { attempts: number; bookmarks: number; notes: number; mockTests: number };
}

export interface AdminDashboardResponse {
  stats: {
    totalUsers: number;
    activeUsers7d: number;
    totalQuestions: number;
    totalAttempts: number;
    submittedMocks: number;
    totalBookmarks: number;
    totalNotes: number;
    totalXpAwarded: number;
  };
  contentQuality: {
    answerKeyRows: number;
    questionsWithKeys: number;
    questionsMissingKeys: number;
    conflictQuestions: number;
    mtaQuestions: number;
    alternateQuestions: number;
    requiresReviewQuestions: number;
    flaggedQuestions: number;
    verificationBreakdown: Array<{ status: string; keyRows: number; questionCount: number }>;
  };
  questionsByYear: Array<{ year: number; questions: number; sessions: number }>;
  questionsBySubject: Array<{ subjectCode: string; subjectName: string; questionCount: number }>;
  recentAttempts: Array<{
    id: string;
    isCorrect: boolean;
    marksObtained: number | null;
    practiceMode: string | null;
    attemptedAt: string;
    user: { id: string; displayName: string; email: string };
    question: { questionNumber: number; type: QuestionType; subject: { subjectName: string } | null };
  }>;
  recentUsers: Array<{ id: string; email: string; fullName: string; displayName: string; isAdmin: boolean; isActive: boolean; createdAt: string }>;
  recentMocks: Array<{
    id: string;
    testName: string;
    status: string;
    totalQuestions: number;
    totalMarks: number;
    marksObtained: number | null;
    startedAt: string;
    submittedAt: string | null;
    user: { id: string; displayName: string };
  }>;
}

export interface AdminImportStatus {
  totalQuestions: number;
  questionsByYear: Array<{ year: number; questions: number; sessions: number }>;
  byType: Array<{ value: string; count: number }>;
  byDifficulty: Array<{ value: string; count: number }>;
  byMarks: Array<{ value: number; count: number }>;
  answerKeys: {
    totalRows: number;
    questionsWithKeys: number;
    questionsMissingKeys: number;
    alternateKeyRows: number;
    conflictQuestions: number;
    mtaQuestions: number;
    alternateQuestions: number;
    requiresReviewQuestions: number;
    independentlyCheckedQuestions: number;
    verificationBreakdown: Array<{ status: string; keyRows: number; questionCount: number }>;
  };
  explanations: { total: number; missing: number; mcqMsqMissingOptionExplanations: number };
  diagrams: { total: number; withDescription: number; withoutDescription: number; withFile: number; note: string | null };
  sourceDocuments: number;
  datasetNote: string;
}

export interface AdminHealth {
  status: string;
  database: string;
  dbLatencyMs: number;
  counts: { questions: number; users: number; attempts: number; mockTests: number };
  runtime: { nodeVersion: string; environment: string; uptimeSeconds: number; memoryUsedMb: number; memoryTotalMb: number };
  services: { tutorLlmConfigured: boolean; tutorMode: string };
  timestamp: string;
}

export interface QualityQuestion {
  id: string;
  year: number;
  paperCode: string;
  sessionNumber: number;
  questionNumber: number;
  section: string;
  type: QuestionType;
  marks: number;
  difficulty: Difficulty;
  questionText: string;
  subjectName: string | null;
  topicName: string | null;
  answerKeys: Array<{ answer: string; isAlternate: boolean; verificationStatus: string }>;
  hasExplanation: boolean;
  optionExplanationCount: number;
  optionCount: number;
  explanationExcerpt: string | null;
  diagramDescription: string | null;
}

export interface DatasetValidationResult {
  valid: boolean;
  summary: {
    totalQuestions: number;
    byType: { MCQ: number; MSQ: number; NAT: number };
    totalMarks: number;
    uniqueQuestionIdentities: number;
    errorCount: number;
    warningCount: number;
    errorCountByField: Record<string, number>;
  };
  errors: Array<{ index: number; questionNumber: number | string | null; field: string; message: string; severity: string }>;
  warnings: Array<{ index: number; questionNumber: number | string | null; field: string; message: string; severity: string }>;
  truncated: boolean;
  note: string;
}

// ---------------- Subscription, devices, security ----------------

export type AccessTier = 'ADMIN' | 'PREMIUM' | 'TRIAL' | 'FREE';

export interface Entitlement {
  tier: AccessTier;
  trial: { status: 'NOT_STARTED' | 'ACTIVE' | 'EXPIRED'; startedAt: string | null; endsAt: string | null; secondsRemaining: number; deniedReason: string | null };
  premium: { active: boolean; startedAt: string | null; expiresAt: string | null; secondsRemaining: number };
}

export interface FeatureAccess {
  key: string;
  displayName: string;
  description: string;
  accessType: 'FREE' | 'PREMIUM';
  allowed: boolean;
  enabled: boolean;
}

export interface PlanInfo {
  code: string;
  name: string;
  pricePaise: number;
  currency: string;
  durationDays: number;
  isActive: boolean;
}

export interface PaymentRecord {
  id: string;
  orderId: string;
  paymentId: string | null;
  amountPaise: number;
  currency: string;
  durationDays: number;
  status: 'CREATED' | 'PENDING_VERIFICATION' | 'PAID' | 'FAILED' | 'EXPIRED' | 'REFUNDED';
  method: string | null;
  failureReason: string | null;
  createdAt: string;
  verifiedAt: string | null;
  premiumFrom: string | null;
  premiumUntil: string | null;
}

export interface BillingStatus {
  entitlement: Entitlement;
  features: FeatureAccess[];
  plan: PlanInfo;
  trialDays: number;
  paymentsEnabled: boolean;
  renewalWindowDays: number;
  devices: { used: number; limit: number };
  latestPayment: PaymentRecord | null;
  serverTime: string;
}

export interface DeviceInfo {
  id: string;
  name: string;
  type: string;
  platform: string;
  browser: string;
  identifier: string | null;
  registeredAt: string;
  lastSeenAt: string | null;
  hasActiveSession?: boolean;
  lastActivityAt?: string | null;
}

export interface MyDevicesResponse {
  limit: number;
  used: number;
  currentDeviceId: string;
  devices: DeviceInfo[];
  replacementRequests: Array<{ id: string; status: string; requestedAt: string; reviewedAt: string | null; newDeviceName: string; decisionNote: string | null }>;
}

export interface AppNotification {
  id: string;
  type: string;
  title: string;
  body: string;
  readAt: string | null;
  createdAt: string;
}

export interface SecurityEventRow {
  id: string;
  type: string;
  severity: string;
  userId: string | null;
  accountEmail: string | null;
  attemptedDevice: Record<string, string> | null;
  existingDevices: Array<Record<string, string>> | null;
  metadata: Record<string, unknown> | null;
  ipAddress: string | null;
  userAgent: string | null;
  occurrenceCount: number;
  reviewStatus: 'OPEN' | 'REVIEWED' | 'DISMISSED' | 'ACTIONED';
  reviewedAt: string | null;
  reviewNote: string | null;
  notificationStatus: string;
  createdAt: string;
  lastOccurredAt: string;
}

export interface ReplacementRequestRow {
  id: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
  userId: string;
  accountEmail: string;
  accountName: string;
  reason: string;
  contactNote: string | null;
  requestedAt: string;
  requestedIp: string | null;
  oldDevice: (DeviceInfo & { status: string }) | null;
  newDevice: { name: string; type: string; platform: string; browser: string };
  reviewedAt: string | null;
  verificationMethod: string | null;
  verificationNote: string | null;
  decisionNote: string | null;
}
