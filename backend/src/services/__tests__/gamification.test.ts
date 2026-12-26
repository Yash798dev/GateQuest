import {
  calculateXP,
  getLevelForXP,
  getXPToNextLevel,
  checkAchievements,
  updateStreak
} from '../gamification';

describe('Gamification Service', () => {
  describe('calculateXP', () => {
    it('should return 0 for incorrect answers', () => {
      const xp = calculateXP({
        isCorrect: false,
        difficulty: 'Easy',
        marks: 1
      });
      expect(xp).toBe(0);
    });

    it('should calculate base XP for correct answers', () => {
      const xp = calculateXP({
        isCorrect: true,
        difficulty: 'Easy',
        marks: 1
      });
      expect(xp).toBe(10);
    });

    it('should add difficulty bonus for Medium questions', () => {
      const xp = calculateXP({
        isCorrect: true,
        difficulty: 'Medium',
        marks: 1
      });
      expect(xp).toBe(15);
    });

    it('should add difficulty bonus for Hard questions', () => {
      const xp = calculateXP({
        isCorrect: true,
        difficulty: 'Hard',
        marks: 1
      });
      expect(xp).toBe(20);
    });

    it('should add speed bonus for fast answers', () => {
      const xp = calculateXP({
        isCorrect: true,
        difficulty: 'Easy',
        marks: 1,
        timeTaken: 20
      });
      expect(xp).toBe(15); // 10 base + 5 speed bonus
    });

    it('should multiply XP for streaks', () => {
      const xp = calculateXP({
        isCorrect: true,
        difficulty: 'Easy',
        marks: 1,
        streak: 5
      });
      expect(xp).toBe(15); // 10 base * (1 + 0.5) = 15
    });
  });

  describe('getLevelForXP', () => {
    it('should return level 1 for 0 XP', () => {
      const level = getLevelForXP(0);
      expect(level.level).toBe(1);
    });

    it('should return level 2 for 100 XP', () => {
      const level = getLevelForXP(100);
      expect(level.level).toBe(2);
    });

    it('should return level 5 for 1000 XP', () => {
      const level = getLevelForXP(1000);
      expect(level.level).toBe(5);
    });
  });

  describe('getXPToNextLevel', () => {
    it('should return XP needed for next level', () => {
      const xpNeeded = getXPToNextLevel(50);
      expect(xpNeeded).toBe(50); // Level 2 needs 100, currently at 50
    });
  });

  describe('updateStreak', () => {
    it('should start new streak for first activity', () => {
      const result = updateStreak(null, 0);
      expect(result.newStreak).toBe(1);
      expect(result.isStreakBroken).toBe(false);
    });

    it('should increment streak for consecutive days', () => {
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      
      const result = updateStreak(yesterday, 5);
      expect(result.newStreak).toBe(6);
      expect(result.isStreakBroken).toBe(false);
    });

    it('should not change streak for same day', () => {
      const today = new Date();
      
      const result = updateStreak(today, 5);
      expect(result.newStreak).toBe(5);
      expect(result.isStreakBroken).toBe(false);
    });

    it('should reset streak for missed days', () => {
      const twoDaysAgo = new Date();
      twoDaysAgo.setDate(twoDaysAgo.getDate() - 2);
      
      const result = updateStreak(twoDaysAgo, 5);
      expect(result.newStreak).toBe(1);
      expect(result.isStreakBroken).toBe(true);
    });
  });

  describe('checkAchievements', () => {
    it('should return first correct achievement', () => {
      const stats = { questionsCorrect: 1, questionsAnswered: 1 };
      const achievements = checkAchievements(stats);
      expect(achievements.some(a => a.code === 'first_correct')).toBe(true);
    });

    it('should return streak achievement', () => {
      const stats = { currentStreak: 5 };
      const achievements = checkAchievements(stats);
      expect(achievements.some(a => a.code === 'streak_5')).toBe(true);
    });

    it('should return XP achievement', () => {
      const stats = { totalXP: 1000 };
      const achievements = checkAchievements(stats);
      expect(achievements.some(a => a.code === 'xp_1000')).toBe(true);
    });
  });
});
