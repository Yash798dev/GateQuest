import { useCallback, useState } from 'react';
import type { Question, QuestionUserState } from '../../lib/types';

/**
 * The list a single-question page steps through when it was opened from somewhere other than a year paper
 * (a subject topic, the mistake book, bookmarks).
 */
export interface QuestionSet {
  /** Palette heading, e.g. the topic name. */
  title: string;
  crumbs: Array<{ label: string; to: string }>;
  backHref: string;
  /** In display order. `null` while loading. */
  items: Question[] | null;
  hrefFor: (questionId: string) => string;
  onPatch: (questionId: string, patch: Partial<QuestionUserState>) => void;
}

export const EMPTY_STATE: QuestionUserState = {
  attempted: false, attempts: 0, correctAttempts: 0, lastIsCorrect: null, lastAttemptAt: null,
  bookmarked: false, bookmarkCollection: null, bookmarkedAt: null, bookmarkNote: null,
  inMistakeBook: false, mistakeWrongCount: null, mistakeRevisedAt: null, lastSkipped: false
};

/** Remembers what changed while answering, so tiles stay coloured after moving between questions. */
export function useQuestionPatches() {
  const [patches, setPatches] = useState<Record<string, Partial<QuestionUserState>>>({});
  const onPatch = useCallback((id: string, patch: Partial<QuestionUserState>) => {
    setPatches((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }));
  }, []);
  const apply = useCallback(
    (items: Question[]): Question[] =>
      items.map((q) => (patches[q.id] ? { ...q, userState: { ...EMPTY_STATE, ...q.userState, ...patches[q.id] } } : q)),
    [patches]
  );
  return { apply, onPatch };
}
