import { Link } from 'react-router-dom';
import { BookOpen, FileText, Flame, RotateCcw, ShieldCheck, StickyNote, Target, Timer, Zap } from 'lucide-react';
import { Modal } from './ui/Modal';
import { Button } from './ui/Button';
import { useTourStore } from '../store/tourStore';

const STEPS = [
  {
    to: '/app/subjects',
    icon: BookOpen,
    title: '1 · Study a subject',
    body: 'Open Subjects, pick a topic and read the questions with full explanations. Great for learning a topic from scratch.'
  },
  {
    to: '/app/practice',
    icon: Target,
    title: '2 · Practice and get instant feedback',
    body: 'Choose Subject, Topic, Weak areas, Revision (mistakes) or Mixed. Every answer is graded on the server with the official key.'
  },
  {
    to: '/app/pyq',
    icon: FileText,
    title: '3 · Explore previous-year questions',
    body: 'Filter by year, paper, subject or difficulty. Open any question to attempt it yourself, then reveal the official answer and explanation.'
  },
  {
    to: '/app/mock-tests',
    icon: Timer,
    title: '4 · Take a proctored mock exam',
    body: 'Sit a full GATE paper or build a custom timed test. Read the instructions, enter full-screen, use the palette and built-in calculator, then submit for real marks.'
  }
];

const CONCEPTS = [
  {
    icon: Zap,
    title: 'XP & levels',
    body: 'Earn XP for first-time correct solves, daily quests and finishing mocks. XP moves you through levels on the sidebar.'
  },
  {
    icon: Flame,
    title: 'Daily streak',
    body: 'Attempt at least one question on a day (IST) to keep your streak alive. The top bar shows your current streak.'
  },
  {
    icon: RotateCcw,
    title: 'Mistakes & revision',
    body: 'Wrong answers land in your Mistake Book under Library. Re-attempt them in Revision practice and mark them as revised.'
  },
  {
    icon: StickyNote,
    title: 'Notes & bookmarks',
    body: 'Bookmark questions while practising and write your own notes per subject in Library. Search everything from one place.'
  }
];

export function HelpGuide({ open, onClose }: { open: boolean; onClose: () => void }) {
  const startTour = useTourStore((s) => s.start);
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title="How to use GATE QUEST"
      description="New here? Follow these four steps — each one takes a few minutes."
      footer={
        <div className="flex flex-col-reverse items-center gap-2 sm:flex-row sm:justify-between">
          <p className="text-2xs text-muted-foreground">
            Press <span className="kbd">Esc</span> or click outside to close this guide anytime.
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button
              variant="outline"
              onClick={() => {
                onClose();
                startTour();
              }}
              data-testid="start-tour"
            >
              Take the tour
            </Button>
            <Button onClick={onClose}>Got it — let&apos;s study</Button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {STEPS.map((step) => (
            <Link
              key={step.to}
              to={step.to}
              onClick={onClose}
              className="group flex items-start gap-3 rounded-xl border border-border bg-surface/40 p-3.5 transition-colors hover:border-primary/60 hover:bg-surface"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-brand dark:text-primary">
                <step.icon className="h-4 w-4" />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-foreground group-hover:text-brand dark:group-hover:text-primary">
                  {step.title}
                </span>
                <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">{step.body}</span>
              </span>
            </Link>
          ))}
        </div>

        <div>
          <p className="mb-2 text-2xs font-bold uppercase tracking-caps text-muted-foreground">How progress works</p>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {CONCEPTS.map((item) => (
              <div key={item.title} className="flex items-start gap-2.5 rounded-xl border border-border bg-card px-3.5 py-3">
                <item.icon className="mt-0.5 h-4 w-4 shrink-0 text-brand dark:text-primary" />
                <div>
                  <p className="text-xs font-semibold text-foreground">{item.title}</p>
                  <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{item.body}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="flex items-start gap-2.5 rounded-xl border border-primary/30 bg-primary/10 px-3.5 py-3">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-brand dark:text-primary" />
          <p className="text-xs leading-5 text-foreground">
            <span className="font-semibold">Honest by design:</span> all grading uses the official GATE answer keys on the
            server. Scores, accuracy, XP and streaks come only from your real attempts — we never invent ranks, percentiles or
            activity. Use the sun/moon button in the top bar to switch between dark and light themes.
          </p>
        </div>
      </div>
    </Modal>
  );
}
