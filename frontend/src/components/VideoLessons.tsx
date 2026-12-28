import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUp, BadgeCheck, ExternalLink, PlayCircle, Video as VideoIcon } from 'lucide-react';
import { api, getErrorMessage } from '../lib/api';
import { formatClock } from '../lib/format';
import { toast } from '../store/toastStore';
import { Badge } from './ui/Badge';
import { Button } from './ui/Button';
import { ErrorState, Skeleton } from './ui/Feedback';

interface Lesson {
  id: string;
  youtubeVideoId: string;
  title: string;
  channelName: string;
  thumbnailUrl: string;
  durationSeconds: number;
  category: 'CONCEPT_EXPLANATION' | 'PROBLEM_SOLVING' | 'ADVANCED_PRACTICE';
}

export const VIDEO_CATEGORY_LABELS: Record<Lesson['category'], string> = {
  CONCEPT_EXPLANATION: 'Concept explanation',
  PROBLEM_SOLVING: 'GATE problem solving',
  ADVANCED_PRACTICE: 'Advanced practice'
};

const REPORTS = [
  { kind: 'HELPFUL', label: 'Helpful' },
  { kind: 'NOT_RELEVANT', label: 'Not relevant' },
  { kind: 'INCORRECT', label: 'Incorrect explanation' },
  { kind: 'UNAVAILABLE', label: 'Not playing' }
] as const;

/**
 * Approved lectures for one question, shown under its explanation. A failure here never affects the
 * question itself, and nothing is loaded from YouTube until the student chooses a video.
 * Give it `key={questionId}` so moving to another question starts fresh.
 */
export function VideoLessons({ questionId }: { questionId: string }) {
  const [data, setData] = useState<{ videos: Lesson[]; more: Lesson[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showMore, setShowMore] = useState(false);
  const [playing, setPlaying] = useState<Lesson | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const section = useRef<HTMLElement>(null);
  const player = useRef<HTMLDivElement>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    setError(null);
    try {
      setData(await api.get<{ videos: Lesson[]; more: Lesson[] }>(`/questions/${questionId}/videos`, { signal }));
    } catch (err) {
      if ((err as Error).name !== 'AbortError') setError(getErrorMessage(err, 'Could not load the video lessons.'));
    }
  }, [questionId]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  useEffect(() => {
    setSent(null);
    if (playing) player.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [playing]);

  const backToQuestion = () => {
    setPlaying(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const report = async (kind: (typeof REPORTS)[number]['kind']) => {
    if (!playing) return;
    const note = kind === 'INCORRECT' ? window.prompt('What is wrong? (optional)') : '';
    if (note === null) return;
    try {
      await api.post(`/videos/${playing.id}/feedback`, { questionId, kind, note });
      setSent(kind);
      toast.success('Thank you', 'Our team reviews reported videos.');
    } catch (err) {
      toast.error('Could not send your feedback', getErrorMessage(err));
    }
  };

  const lessons = data ? [...data.videos, ...(showMore ? data.more : [])] : [];

  return (
    <section
      ref={section}
      className="rounded-2xl border border-border bg-card p-4 sm:p-5"
      data-testid="video-lessons"
      // keep Enter and the number keys from also acting on the question
      onKeyDown={(e) => e.stopPropagation()}
    >
      <h3 className="flex items-center gap-2 font-display text-card font-bold text-foreground">
        <VideoIcon className="h-4 w-4 text-brand dark:text-primary" /> Learn This Concept Through Video
      </h3>
      <p className="mt-0.5 text-sm text-muted-foreground">Carefully selected lectures to strengthen your understanding.</p>

      {error ? (
        <ErrorState className="py-6" message={error} onRetry={() => void load()} />
      ) : !data ? (
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-busy="true" aria-label="Loading video lessons">
          {[0, 1, 2].map((i) => <Skeleton key={i} className="aspect-video w-full rounded-xl" />)}
        </div>
      ) : !data.videos.length ? (
        <p className="mt-3 rounded-xl border border-dashed border-border px-4 py-5 text-center text-sm text-muted-foreground">
          No reviewed video for this concept yet. We only add lectures after checking them.
        </p>
      ) : (
        <>
          {playing ? (
            <div ref={player} className="mt-4" data-testid="video-player">
              <div className="aspect-video w-full overflow-hidden rounded-xl bg-black">
                <iframe
                  key={playing.youtubeVideoId}
                  className="h-full w-full"
                  src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(playing.youtubeVideoId)}?rel=0&playsinline=1`}
                  title={playing.title}
                  allow="encrypted-media; picture-in-picture; fullscreen"
                  allowFullScreen
                  referrerPolicy="strict-origin-when-cross-origin"
                />
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <Button variant="outline" size="sm" onClick={backToQuestion} leftIcon={<ArrowUp className="h-4 w-4" />}>
                  Back to question
                </Button>
                <a
                  href={`https://www.youtube.com/watch?v=${encodeURIComponent(playing.youtubeVideoId)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
                >
                  Open on YouTube <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-1.5" role="group" aria-label="Feedback on this video">
                {REPORTS.map((r) => (
                  <Button key={r.kind} variant={sent === r.kind ? 'outline' : 'ghost'} size="sm" aria-pressed={sent === r.kind} onClick={() => void report(r.kind)}>
                    {r.label}
                  </Button>
                ))}
              </div>
            </div>
          ) : null}

          <ul className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {lessons.map((lesson) => (
              <li key={lesson.id} className="flex flex-col overflow-hidden rounded-xl border border-border bg-surface/40 transition-colors hover:border-primary/50" data-testid="video-card">
                <button type="button" onClick={() => setPlaying(lesson)} className="group relative aspect-video w-full bg-secondary" aria-label={`Watch video: ${lesson.title}`}>
                  <img src={lesson.thumbnailUrl} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                  <span className="absolute inset-0 flex items-center justify-center bg-black/10 transition-colors group-hover:bg-black/35">
                    <PlayCircle className="h-11 w-11 text-white drop-shadow" />
                  </span>
                  <span className="absolute bottom-1.5 right-1.5 rounded bg-black/80 px-1.5 py-0.5 text-2xs font-semibold tabular-nums text-white">
                    {formatClock(lesson.durationSeconds)}
                  </span>
                </button>
                <div className="flex flex-1 flex-col gap-2 p-3">
                  <Badge tone="info" className="self-start">{VIDEO_CATEGORY_LABELS[lesson.category]}</Badge>
                  <p className="line-clamp-2 text-sm font-semibold text-foreground">{lesson.title}</p>
                  <p className="text-xs text-muted-foreground">{lesson.channelName} · YouTube</p>
                  <div className="mt-auto flex items-center justify-between gap-2 pt-1">
                    <span className="inline-flex items-center gap-1 text-2xs font-semibold text-success">
                      <BadgeCheck className="h-3.5 w-3.5" /> Reviewed by GateQuest
                    </span>
                    <Button variant="outline" size="sm" onClick={() => setPlaying(lesson)}>Watch Video</Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
          {data.more.length ? (
            <div className="mt-3 text-center">
              <Button variant="ghost" size="sm" onClick={() => setShowMore((v) => !v)} aria-expanded={showMore}>
                {showMore ? 'Show fewer' : `Explore More (${data.more.length})`}
              </Button>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
