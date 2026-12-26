import { evaluateAnswer, isEmptyAnswer, acceptedAnswerList } from '../evaluation';

describe('Evaluation engine', () => {
  describe('MCQ', () => {
    it('awards full marks for the correct single option', () => {
      const r = evaluateAnswer({ type: 'MCQ', marks: 1, answer: 'C', correctAnswers: ['C'] });
      expect(r.isCorrect).toBe(true);
      expect(r.marksObtained).toBe(1);
      expect(r.status).toBe('correct');
    });

    it('applies -1/3 for a wrong 1-mark MCQ', () => {
      const r = evaluateAnswer({ type: 'MCQ', marks: 1, answer: 'A', correctAnswers: ['C'] });
      expect(r.isCorrect).toBe(false);
      expect(r.marksObtained).toBeCloseTo(-0.333, 3);
    });

    it('applies -2/3 for a wrong 2-mark MCQ', () => {
      const r = evaluateAnswer({ type: 'MCQ', marks: 2, answer: 'B', correctAnswers: ['A'] });
      expect(r.marksObtained).toBeCloseTo(-0.667, 3);
    });

    it('rejects multiple selections for MCQ', () => {
      const r = evaluateAnswer({ type: 'MCQ', marks: 2, answer: ['C', 'D'], correctAnswers: ['C'] });
      expect(r.isCorrect).toBe(false);
      expect(r.marksObtained).toBeCloseTo(-0.667, 3);
    });

    it('is case-insensitive and trims whitespace', () => {
      const r = evaluateAnswer({ type: 'MCQ', marks: 1, answer: ' c ', correctAnswers: ['C'] });
      expect(r.isCorrect).toBe(true);
    });

    it('accepts an alternate official key (2021 Q9 C/D case)', () => {
      const r = evaluateAnswer({
        type: 'MCQ',
        marks: 2,
        answer: 'D',
        correctAnswers: ['C'],
        alternateAnswers: ['D'],
        verificationStatus: 'official_key_matched_with_alternate'
      });
      expect(r.isCorrect).toBe(true);
      expect(r.marksObtained).toBe(2);
    });
  });

  describe('MSQ', () => {
    it('awards full marks only for the exact set', () => {
      const full = evaluateAnswer({ type: 'MSQ', marks: 2, answer: ['C', 'D'], correctAnswers: ['C', 'D'] });
      expect(full.isCorrect).toBe(true);
      expect(full.marksObtained).toBe(2);
    });

    it('scores a subset as incorrect with zero negative marking', () => {
      const r = evaluateAnswer({ type: 'MSQ', marks: 2, answer: ['C'], correctAnswers: ['C', 'D'] });
      expect(r.isCorrect).toBe(false);
      expect(r.marksObtained).toBe(0);
      expect(r.status).toBe('incorrect');
    });

    it('scores a superset as incorrect with zero negative marking', () => {
      const r = evaluateAnswer({ type: 'MSQ', marks: 2, answer: ['A', 'C', 'D'], correctAnswers: ['C', 'D'] });
      expect(r.isCorrect).toBe(false);
      expect(r.marksObtained).toBe(0);
    });

    it('ignores selection order and normalizes case', () => {
      const r = evaluateAnswer({ type: 'MSQ', marks: 1, answer: ['d', 'c'], correctAnswers: ['C', 'D'] });
      expect(r.isCorrect).toBe(true);
      expect(r.marksObtained).toBe(1);
    });

    it('accepts an alternate answer set (2023 Q27 case)', () => {
      const r = evaluateAnswer({
        type: 'MSQ',
        marks: 2,
        answer: ['A', 'C', 'D'],
        correctAnswers: ['C', 'D'],
        alternateAnswers: ['A', 'C', 'D'],
        verificationStatus: 'official_key_matched_with_alternate'
      });
      expect(r.isCorrect).toBe(true);
      expect(r.marksObtained).toBe(2);
    });
  });

  describe('NAT', () => {
    it('accepts exact numeric answers, including decimal forms', () => {
      expect(evaluateAnswer({ type: 'NAT', marks: 1, answer: '50', correctAnswers: ['50'] }).isCorrect).toBe(true);
      expect(evaluateAnswer({ type: 'NAT', marks: 1, answer: '50.0', correctAnswers: ['50'] }).isCorrect).toBe(true);
      expect(evaluateAnswer({ type: 'NAT', marks: 1, answer: '.5', correctAnswers: ['0.5'] }).isCorrect).toBe(true);
      expect(evaluateAnswer({ type: 'NAT', marks: 1, answer: '1e2', correctAnswers: ['100'] }).isCorrect).toBe(true);
    });

    it('accepts values inside an inclusive official range', () => {
      expect(evaluateAnswer({ type: 'NAT', marks: 1, answer: '0.36', correctAnswers: ['0.35-0.39'] }).isCorrect).toBe(true);
      expect(evaluateAnswer({ type: 'NAT', marks: 1, answer: '0.35', correctAnswers: ['0.35-0.39'] }).isCorrect).toBe(true);
      expect(evaluateAnswer({ type: 'NAT', marks: 1, answer: '0.39', correctAnswers: ['0.35-0.39'] }).isCorrect).toBe(true);
    });

    it('rejects values outside the official range with no negative marking', () => {
      const r = evaluateAnswer({ type: 'NAT', marks: 2, answer: '0.40', correctAnswers: ['0.35-0.39'] });
      expect(r.isCorrect).toBe(false);
      expect(r.marksObtained).toBe(0);
    });

    it('handles negative values and negative ranges', () => {
      expect(evaluateAnswer({ type: 'NAT', marks: 1, answer: '-7.75', correctAnswers: ['-7.75--7.75'] }).isCorrect).toBe(true);
      expect(evaluateAnswer({ type: 'NAT', marks: 1, answer: '-7.5', correctAnswers: ['-7.75--7.75'] }).isCorrect).toBe(false);
      expect(evaluateAnswer({ type: 'NAT', marks: 1, answer: '-3', correctAnswers: ['-5--1'] }).isCorrect).toBe(true);
      expect(evaluateAnswer({ type: 'NAT', marks: 1, answer: '0', correctAnswers: ['-5--1'] }).isCorrect).toBe(false);
    });

    it('compares decimals without floating point rounding errors', () => {
      expect(evaluateAnswer({ type: 'NAT', marks: 1, answer: '0.1', correctAnswers: ['0.10'] }).isCorrect).toBe(true);
      expect(evaluateAnswer({ type: 'NAT', marks: 1, answer: '0.30000000000000004', correctAnswers: ['0.3'] }).isCorrect).toBe(false);
      expect(evaluateAnswer({ type: 'NAT', marks: 2, answer: '12345678901234567890', correctAnswers: ['12345678901234567891'] }).isCorrect).toBe(false);
      expect(evaluateAnswer({ type: 'NAT', marks: 2, answer: '12345678901234567890', correctAnswers: ['12345678901234567890'] }).isCorrect).toBe(true);
    });

    it('rejects non-numeric NAT input with no negative marking', () => {
      const r = evaluateAnswer({ type: 'NAT', marks: 1, answer: 'abc', correctAnswers: ['5'] });
      expect(r.isCorrect).toBe(false);
      expect(r.marksObtained).toBe(0);
    });

    it('supports multiple accepted values or ranges', () => {
      expect(evaluateAnswer({ type: 'NAT', marks: 1, answer: '12', correctAnswers: ['10-11', '12-13'] }).isCorrect).toBe(true);
    });
  });

  describe('special keys and verification', () => {
    it('awards full marks for MTA questions regardless of selection', () => {
      const r = evaluateAnswer({
        type: 'MCQ',
        marks: 1,
        answer: 'B',
        correctAnswers: ['MTA'],
        verificationStatus: 'official_key_mta'
      });
      expect(r.isCorrect).toBe(true);
      expect(r.mta).toBe(true);
      expect(r.marksObtained).toBe(1);
      expect(r.verificationNote).toMatch(/MTA/);
    });

    it('does not silently resolve a conflict-flagged key', () => {
      const r = evaluateAnswer({
        type: 'MSQ',
        marks: 2,
        answer: ['C', 'D'],
        correctAnswers: ['A', 'B', 'D'],
        verificationStatus: 'official_key_conflict_independent_calculation'
      });
      expect(r.isCorrect).toBe(false);
      expect(r.verificationNote).toMatch(/conflict/i);
    });

    it('flags explanations requiring specialist review', () => {
      const r = evaluateAnswer({
        type: 'MCQ',
        marks: 1,
        answer: 'A',
        correctAnswers: ['A'],
        verificationStatus: 'official_key_matched_explanation_requires_visual_or_specialist_review'
      });
      expect(r.isCorrect).toBe(true);
      expect(r.verificationNote).toMatch(/visual or specialist review/i);
    });
  });

  describe('unattempted and helpers', () => {
    it('scores unattempted answers as 0', () => {
      for (const answer of [null, undefined, '', [], ['', null]]) {
        const r = evaluateAnswer({ type: 'MCQ', marks: 2, answer, correctAnswers: ['A'] });
        expect(r.status).toBe('unattempted');
        expect(r.marksObtained).toBe(0);
      }
    });

    it('detects empty answers', () => {
      expect(isEmptyAnswer('   ')).toBe(true);
      expect(isEmptyAnswer([])).toBe(true);
      expect(isEmptyAnswer('0')).toBe(false);
      expect(isEmptyAnswer(0)).toBe(false);
    });

    it('merges primary and alternate answers without duplicates', () => {
      expect(acceptedAnswerList(['C', 'D'], ['C', 'A'])).toEqual(['C', 'D', 'A']);
    });
  });
});
