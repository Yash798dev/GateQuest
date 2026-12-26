import type { Question } from '../../lib/types';

export type QStatus = 'right' | 'wrong' | 'skipped' | 'new';

export function questionStatus(q: Question): QStatus {
  const s = q.userState;
  if (!s) return 'new';
  if (s.attempted) return s.lastIsCorrect ? 'right' : 'wrong';
  if (s.lastSkipped) return 'skipped';
  return 'new';
}

export const STATUS_STYLE: Record<QStatus, string> = {
  right: 'border-success/60 bg-success/15 text-success',
  wrong: 'border-destructive/60 bg-destructive/15 text-destructive',
  skipped: 'border-warning/50 bg-warning/15 text-warning',
  new: 'border-border bg-secondary/60 text-muted-foreground hover:border-primary/50 hover:text-foreground'
};

export function mmss(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** GATE negative marking label for display chips. */
export function negativeLabel(q: Pick<Question, 'type' | 'marks'>): string {
  if (q.type !== 'MCQ') return 'No negative marking';
  return q.marks >= 2 ? '−⅔ if wrong' : '−⅓ if wrong';
}

export function aimSeconds(marks: number): number {
  return marks >= 2 ? 180 : 90;
}

export function sortQuestions(list: Question[]): Question[] {
  return [...list].sort(
    (a, b) =>
      (a.session?.paper?.paperCode ?? '').localeCompare(b.session?.paper?.paperCode ?? '') ||
      (a.session?.sessionNumber ?? 0) - (b.session?.sessionNumber ?? 0) ||
      a.questionNumber - b.questionNumber
  );
}

export function countStatuses(list: Question[]) {
  const c = { right: 0, wrong: 0, skipped: 0, new: 0 };
  list.forEach((q) => {
    c[questionStatus(q)] += 1;
  });
  return c;
}
