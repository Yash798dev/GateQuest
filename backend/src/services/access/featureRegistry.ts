import prisma from '../../config/database';

export type FeatureAccessType = 'FREE' | 'PREMIUM';

export interface FeatureDefinition {
  key: string;
  displayName: string;
  description: string;
  accessType: FeatureAccessType;
  /** Premium features only: usable during the free trial. */
  trialEnabled: boolean;
  /** Premium features only: usable with a paid subscription. */
  premiumEnabled: boolean;
  /** Master switch. Disabled features are unavailable to everyone (including admins). */
  isEnabled: boolean;
}

/**
 * Canonical feature list and the defaults seeded into `feature_configurations`.
 * Backend code refers to features ONLY through these keys.
 */
export const FEATURE_KEYS = {
  PYQ_BROWSE: 'pyq.browse',
  QUESTION_PRACTICE: 'question.practice',
  ANSWER_KEY_BASIC: 'answer_key.basic',
  SUBJECT_BROWSE: 'subject.browse',
  PROGRESS_BASIC: 'progress.basic',
  MOCK_TEST_START: 'mock_test.start',
  MOCK_SERIES_START: 'mock_test_series.start',
  EXPLANATION_VIEW: 'explanation.view',
  INCORRECT_OPTIONS_VIEW: 'incorrect_options.view',
  AI_TUTOR_USE: 'ai_tutor.use',
  AI_ANSWER_WRITING_USE: 'ai_answer_writing.use',
  AI_ANSWER_EVALUATION_USE: 'ai_answer_evaluation.use',
  ADVANCED_ANALYTICS_VIEW: 'advanced_analytics.view'
} as const;

export const DEFAULT_FEATURES: FeatureDefinition[] = [
  { key: FEATURE_KEYS.PYQ_BROWSE, displayName: 'Browse previous-year questions', description: 'Browse every GATE PYQ by year, paper, subject and topic.', accessType: 'FREE', trialEnabled: true, premiumEnabled: true, isEnabled: true },
  { key: FEATURE_KEYS.QUESTION_PRACTICE, displayName: 'Question practice', description: 'Attempt questions and get instant right/wrong feedback.', accessType: 'FREE', trialEnabled: true, premiumEnabled: true, isEnabled: true },
  { key: FEATURE_KEYS.ANSWER_KEY_BASIC, displayName: 'Basic answer keys', description: 'See the official answer key after attempting a question.', accessType: 'FREE', trialEnabled: true, premiumEnabled: true, isEnabled: true },
  { key: FEATURE_KEYS.SUBJECT_BROWSE, displayName: 'Subject and topic browsing', description: 'Learn by subject and topic.', accessType: 'FREE', trialEnabled: true, premiumEnabled: true, isEnabled: true },
  { key: FEATURE_KEYS.PROGRESS_BASIC, displayName: 'Basic learning progress', description: 'XP, streaks, bookmarks, mistakes and planner.', accessType: 'FREE', trialEnabled: true, premiumEnabled: true, isEnabled: true },
  { key: FEATURE_KEYS.MOCK_TEST_START, displayName: 'Full-length mock tests', description: 'Start timed, GATE-style mock exams and full-paper simulations.', accessType: 'PREMIUM', trialEnabled: true, premiumEnabled: true, isEnabled: true },
  { key: FEATURE_KEYS.MOCK_SERIES_START, displayName: 'Premium mock test series', description: 'Curated premium mock test series.', accessType: 'PREMIUM', trialEnabled: true, premiumEnabled: true, isEnabled: true },
  { key: FEATURE_KEYS.EXPLANATION_VIEW, displayName: 'Detailed explanations', description: 'Step-by-step explanation for every question.', accessType: 'PREMIUM', trialEnabled: true, premiumEnabled: true, isEnabled: true },
  { key: FEATURE_KEYS.INCORRECT_OPTIONS_VIEW, displayName: 'Why other options are wrong', description: 'Option-by-option reasoning for incorrect choices.', accessType: 'PREMIUM', trialEnabled: true, premiumEnabled: true, isEnabled: true },
  { key: FEATURE_KEYS.AI_TUTOR_USE, displayName: 'AI Tutor', description: 'Ask the AI Tutor about any concept or question.', accessType: 'PREMIUM', trialEnabled: true, premiumEnabled: true, isEnabled: true },
  // No implementation exists yet; registered so the feature is premium-gated from day one.
  { key: FEATURE_KEYS.AI_ANSWER_WRITING_USE, displayName: 'AI answer writing', description: 'AI-generated model answers.', accessType: 'PREMIUM', trialEnabled: true, premiumEnabled: true, isEnabled: false },
  { key: FEATURE_KEYS.AI_ANSWER_EVALUATION_USE, displayName: 'AI answer evaluation', description: 'AI evaluation of your written answers.', accessType: 'PREMIUM', trialEnabled: true, premiumEnabled: true, isEnabled: false },
  { key: FEATURE_KEYS.ADVANCED_ANALYTICS_VIEW, displayName: 'Advanced performance analytics', description: 'Topic-level accuracy, time analysis, heatmaps and trends.', accessType: 'PREMIUM', trialEnabled: true, premiumEnabled: true, isEnabled: true }
];

const CACHE_TTL_MS = 30_000;
let cache: { at: number; features: Map<string, FeatureDefinition> } | null = null;

export function invalidateFeatureCache(): void {
  cache = null;
}

/** Idempotently inserts any registry feature missing from the database. Never overwrites admin edits. */
export async function ensureFeatureDefaults(): Promise<void> {
  await prisma.featureConfiguration.createMany({
    data: DEFAULT_FEATURES.map(f => ({
      featureKey: f.key,
      displayName: f.displayName,
      description: f.description,
      accessType: f.accessType,
      trialEnabled: f.trialEnabled,
      premiumEnabled: f.premiumEnabled,
      isEnabled: f.isEnabled
    })),
    skipDuplicates: true
  });
  invalidateFeatureCache();
}

export async function getFeatures(): Promise<Map<string, FeatureDefinition>> {
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.features;
  const map = new Map<string, FeatureDefinition>();
  for (const f of DEFAULT_FEATURES) map.set(f.key, { ...f });
  try {
    const rows = await prisma.featureConfiguration.findMany();
    for (const r of rows) {
      map.set(r.featureKey, {
        key: r.featureKey,
        displayName: r.displayName,
        description: r.description,
        accessType: r.accessType,
        trialEnabled: r.trialEnabled,
        premiumEnabled: r.premiumEnabled,
        isEnabled: r.isEnabled
      });
    }
  } catch (error) {
    // If the table is unreachable the code defaults above stay in force (fail closed for premium).
    console.error('Feature configuration lookup failed; using built-in defaults:', (error as Error).message);
  }
  cache = { at: Date.now(), features: map };
  return map;
}

export async function getFeature(key: string): Promise<FeatureDefinition | null> {
  return (await getFeatures()).get(key) ?? null;
}
