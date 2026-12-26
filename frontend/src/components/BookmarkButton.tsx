import { useEffect, useState } from 'react';
import { Bookmark, Check } from 'lucide-react';
import { api, getErrorMessage } from '../lib/api';
import { toast } from '../store/toastStore';
import { cn } from '../utils/cn';
import type { QuestionUserState } from '../lib/types';

export function BookmarkButton({
  questionId,
  initialState,
  className,
  size = 'md',
  onChanged
}: {
  questionId: string;
  initialState?: QuestionUserState | null;
  className?: string;
  size?: 'sm' | 'md';
  onChanged?: (bookmarked: boolean) => void;
}) {
  const [bookmarked, setBookmarked] = useState(Boolean(initialState?.bookmarked));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setBookmarked(Boolean(initialState?.bookmarked));
  }, [initialState?.bookmarked, questionId]);

  const toggle = async () => {
    if (busy) return;
    setBusy(true);
    const next = !bookmarked;
    setBookmarked(next);
    try {
      if (next) {
        await api.post('/bookmarks', { questionId, collection: 'Saved' });
      } else {
        await api.del(`/bookmarks/${questionId}`);
      }
      toast.success(next ? 'Bookmarked' : 'Bookmark removed', next ? 'Find it under Notes & Bookmarks.' : undefined);
      onChanged?.(next);
    } catch (error) {
      setBookmarked(!next);
      toast.error('Could not update bookmark', getErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      onClick={toggle}
      disabled={busy}
      aria-pressed={bookmarked}
      aria-label={bookmarked ? 'Remove bookmark' : 'Bookmark question'}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-60',
        bookmarked
          ? 'border-primary/40 bg-primary/12 text-brand dark:text-primary'
          : 'border-border bg-surface/60 text-muted-foreground hover:border-primary/40 hover:text-foreground',
        className
      )}
    >
      {bookmarked ? <Check className="h-3.5 w-3.5" /> : <Bookmark className="h-3.5 w-3.5" />}
      {size === 'md' ? (bookmarked ? 'Saved' : 'Save') : null}
    </button>
  );
}
