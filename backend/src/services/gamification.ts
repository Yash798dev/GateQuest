// Gamification Service - XP, Levels, Streaks, Achievements, Daily Quests

export interface XPConfig {
  baseXP: number;
  difficultyBonus: {
    Easy: number;
    Medium: number;
    Hard: number;
  };
  speedBonusThreshold: number; // seconds
  speedBonusXP: number;
  streakMultiplier: number;
}

const XP_CONFIG: XPConfig = {
  baseXP: 10,
  difficultyBonus: {
    Easy: 0,
    Medium: 5,
    Hard: 10
  },
  speedBonusThreshold: 30,
  speedBonusXP: 5,
  streakMultiplier: 1.5
};

export interface LevelConfig {
  level: number;
  requiredXP: number;
  rewards: string[];
}

export const LEVEL_NAMES: Record<number, string> = {
  1: 'Beginner',
  2: 'Explorer',
  3: 'Problem Solver',
  4: 'Strategist',
  5: 'Expert',
  6: 'Master',
  7: 'Grandmaster',
  8: 'Elite',
  9: 'Champion',
  10: 'GATE Champion'
};

export const LEVELS: LevelConfig[] = [
  { level: 1, requiredXP: 0, rewards: [] },
  { level: 2, requiredXP: 100, rewards: ['custom_avatar'] },
  { level: 3, requiredXP: 300, rewards: ['premium_themes'] },
  { level: 4, requiredXP: 600, rewards: ['advanced_analytics'] },
  { level: 5, requiredXP: 1000, rewards: ['mentor_access'] },
  { level: 6, requiredXP: 1500, rewards: ['badge_creator'] },
  { level: 7, requiredXP: 2500, rewards: ['leaderboard_highlight'] },
  { level: 8, requiredXP: 4000, rewards: ['exclusive_content'] },
  { level: 9, requiredXP: 6000, rewards: ['ai_tutor_priority'] },
  { level: 10, requiredXP: 10000, rewards: ['champion_badge'] }
];

export function calculateXP(params: {
  isCorrect: boolean;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  marks: number;
  timeTaken?: number;
  streak?: number;
}): number {
  if (!params.isCorrect) return 0;

  let xp = params.marks * XP_CONFIG.baseXP;
  xp += XP_CONFIG.difficultyBonus[params.difficulty] ?? 0;

  // Speed bonus
  if (params.timeTaken && params.timeTaken < XP_CONFIG.speedBonusThreshold) {
    xp += XP_CONFIG.speedBonusXP;
  }

  // Streak bonus
  if (params.streak && params.streak > 0) {
    xp = Math.floor(xp * (1 + (params.streak * 0.1)));
  }

  return xp;
}

export function getLevelForXP(totalXP: number): LevelConfig {
  for (let i = LEVELS.length - 1; i >= 0; i--) {
    if (totalXP >= LEVELS[i].requiredXP) {
      return LEVELS[i];
    }
  }
  return LEVELS[0];
}

export function getXPToNextLevel(currentXP: number): number {
  const currentLevel = getLevelForXP(currentXP);
  const nextLevel = LEVELS.find(l => l.level === currentLevel.level + 1);
  return nextLevel ? nextLevel.requiredXP - currentXP : 0;
}

export function getLevelProgress(totalXP: number) {
  const current = getLevelForXP(totalXP);
  const next = LEVELS.find(l => l.level === current.level + 1) ?? null;
  const xpIntoLevel = totalXP - current.requiredXP;
  const xpForLevel = next ? next.requiredXP - current.requiredXP : 0;
  return {
    level: current.level,
    name: LEVEL_NAMES[current.level] ?? `Level ${current.level}`,
    currentXP: totalXP,
    levelStartXP: current.requiredXP,
    nextLevelXP: next ? next.requiredXP : null,
    nextLevelName: next ? LEVEL_NAMES[next.level] : null,
    xpIntoLevel,
    xpForLevel,
    xpToNextLevel: next ? next.requiredXP - totalXP : 0,
    progressPercent: next ? Math.min(100, Math.round((xpIntoLevel / xpForLevel) * 100)) : 100,
    isMaxLevel: !next,
    rewards: current.rewards
  };
}

export interface Achievement {
  code: string;
  name: string;
  description: string;
  icon: string;
  category: string;
  xp: number;
  condition: (stats: any) => boolean;
  progress?: (stats: any) => { current: number; target: number };
}

const num = (value: any) => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

export const ACHIEVEMENTS: Achievement[] = [
  {
    code: 'first_correct',
    name: 'First Steps',
    description: 'Answer your first question correctly',
    icon: 'footprints',
    category: 'Progress',
    xp: 0,
    condition: stats => num(stats.questionsCorrect) >= 1,
    progress: stats => ({ current: Math.min(1, num(stats.questionsCorrect)), target: 1 })
  },
  {
    code: 'streak_5',
    name: 'On Fire',
    description: 'Achieve a 5-day streak',
    icon: 'flame',
    category: 'Consistency',
    xp: 0,
    condition: stats => num(stats.currentStreak) >= 5,
    progress: stats => ({ current: Math.min(5, num(stats.currentStreak)), target: 5 })
  },
  {
    code: 'streak_30',
    name: 'Unstoppable',
    description: 'Achieve a 30-day streak',
    icon: 'flame',
    category: 'Consistency',
    xp: 0,
    condition: stats => num(stats.currentStreak) >= 30,
    progress: stats => ({ current: Math.min(30, Math.max(num(stats.currentStreak), num(stats.longestStreak))), target: 30 })
  },
  {
    code: 'perfect_10',
    name: 'Perfectionist',
    description: 'Get 10 correct answers in a row',
    icon: 'target',
    category: 'Accuracy',
    xp: 0,
    condition: stats => num(stats.consecutiveCorrect) >= 10,
    progress: stats => ({ current: Math.min(10, num(stats.bestConsecutiveCorrect)), target: 10 })
  },
  {
    code: 'xp_1000',
    name: 'Rising Star',
    description: 'Earn 1000 total XP',
    icon: 'sparkles',
    category: 'Progress',
    xp: 0,
    condition: stats => num(stats.totalXP) >= 1000,
    progress: stats => ({ current: Math.min(1000, num(stats.totalXP)), target: 1000 })
  },
  {
    code: 'level_5',
    name: 'Scholar',
    description: 'Reach level 5',
    icon: 'graduation-cap',
    category: 'Progress',
    xp: 0,
    condition: stats => num(stats.currentLevel) >= 5,
    progress: stats => ({ current: Math.min(5, num(stats.currentLevel)), target: 5 })
  },
  {
    code: 'questions_10',
    name: 'Warming Up',
    description: 'Answer 10 questions',
    icon: 'check-circle',
    category: 'Volume',
    xp: 0,
    condition: stats => num(stats.questionsAnswered) >= 10,
    progress: stats => ({ current: Math.min(10, num(stats.questionsAnswered)), target: 10 })
  },
  {
    code: 'questions_100',
    name: 'Dedicated',
    description: 'Answer 100 questions',
    icon: 'layers',
    category: 'Volume',
    xp: 0,
    condition: stats => num(stats.questionsAnswered) >= 100,
    progress: stats => ({ current: Math.min(100, num(stats.questionsAnswered)), target: 100 })
  },
  {
    code: 'accuracy_80',
    name: 'Sharpshooter',
    description: 'Achieve 80% accuracy (min 50 questions)',
    icon: 'crosshair',
    category: 'Accuracy',
    xp: 0,
    condition: stats =>
      num(stats.questionsAnswered) >= 50 && num(stats.questionsCorrect) / Math.max(1, num(stats.questionsAnswered)) >= 0.8,
    progress: stats => {
      const answered = num(stats.questionsAnswered);
      const accuracy = answered > 0 ? Math.round((num(stats.questionsCorrect) / answered) * 100) : 0;
      return { current: Math.min(80, answered >= 50 ? accuracy : Math.min(accuracy, 79)), target: 80 };
    }
  },
  {
    code: 'revision_5',
    name: 'Revision Champion',
    description: 'Revise 5 previously incorrect questions',
    icon: 'rotate-ccw',
    category: 'Revision',
    xp: 0,
    condition: stats => num(stats.revisedQuestions) >= 5,
    progress: stats => ({ current: Math.min(5, num(stats.revisedQuestions)), target: 5 })
  },
  {
    code: 'mock_1',
    name: 'Exam Ready',
    description: 'Complete your first mock test',
    icon: 'clipboard-check',
    category: 'Mocks',
    xp: 0,
    condition: stats => num(stats.mockTestsTaken) >= 1,
    progress: stats => ({ current: Math.min(1, num(stats.mockTestsTaken)), target: 1 })
  },
  {
    code: 'pyq_warrior',
    name: 'PYQ Warrior',
    description: 'Attempt every question in a previous-year paper session',
    icon: 'swords',
    category: 'PYQ',
    xp: 0,
    condition: stats => num(stats.completedPaperSessions) >= 1,
    progress: stats => ({ current: Math.min(1, num(stats.completedPaperSessions)), target: 1 })
  }
];

export function checkAchievements(stats: any): Achievement[] {
  return ACHIEVEMENTS.filter(achievement => achievement.condition(stats));
}

export interface DailyQuestDefinition {
  code: string;
  title: string;
  description: string;
  target: number;
  unit: string;
  xp: number;
  metric: 'attempts' | 'sets' | 'revision' | 'accuracy' | 'studyMinutes';
  icon: string;
}

export const DAILY_QUESTS: DailyQuestDefinition[] = [
  { code: 'solve_10', title: 'Daily Warm-up', description: 'Solve 10 questions today', target: 10, unit: 'questions', xp: 40, metric: 'attempts', icon: 'zap' },
  { code: 'practice_2_sets', title: 'Double Session', description: 'Practice across 2 different sets today', target: 2, unit: 'sets', xp: 25, metric: 'sets', icon: 'layers' },
  { code: 'revise_3', title: 'Sharpen the Saw', description: 'Revise 3 incorrect questions today', target: 3, unit: 'revisions', xp: 30, metric: 'revision', icon: 'rotate-ccw' },
  { code: 'accuracy_80', title: 'Hot Hand', description: 'Reach 80% accuracy today (min 5 answers)', target: 80, unit: '%', xp: 35, metric: 'accuracy', icon: 'target' },
  { code: 'study_20_min', title: 'Deep Focus', description: 'Spend 20 minutes solving today', target: 20, unit: 'minutes', xp: 30, metric: 'studyMinutes', icon: 'timer' }
];

export function evaluateDailyQuests(stats: {
  attempts: number;
  distinctSessions: number;
  revisionAttempts: number;
  accuracy: number;
  studySeconds: number;
}) {
  const metrics: Record<string, number> = {
    attempts: stats.attempts,
    sets: stats.distinctSessions,
    revision: stats.revisionAttempts,
    accuracy: stats.attempts >= 5 ? Math.round(stats.accuracy) : 0,
    studyMinutes: Math.floor(stats.studySeconds / 60)
  };
  return DAILY_QUESTS.map(quest => {
    const current = Math.min(quest.target, Math.max(0, metrics[quest.metric] ?? 0));
    const eligible = quest.metric !== 'accuracy' || stats.attempts >= 5;
    return {
      ...quest,
      current,
      completed: eligible && current >= quest.target,
      progressPercent: Math.min(100, Math.round((current / quest.target) * 100))
    };
  });
}

export function updateStreak(lastActiveDate: Date | null, currentStreak: number): {
  newStreak: number;
  isStreakBroken: boolean;
} {
  if (!lastActiveDate) {
    return { newStreak: 1, isStreakBroken: false };
  }

  const now = new Date();
  const lastActive = new Date(lastActiveDate);
  // Compare calendar days in UTC so results do not depend on server timezone.
  const startOfDay = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const daysDiff = Math.round((startOfDay(now) - startOfDay(lastActive)) / (1000 * 60 * 60 * 24));

  if (daysDiff <= 0) {
    // Same day (or clock skew) - no change
    return { newStreak: Math.max(1, currentStreak), isStreakBroken: false };
  } else if (daysDiff === 1) {
    // Consecutive day
    return { newStreak: currentStreak + 1, isStreakBroken: false };
  } else {
    // Streak broken
    return { newStreak: 1, isStreakBroken: true };
  }
}
