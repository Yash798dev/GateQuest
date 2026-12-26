import { useEffect, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  Clock,
  FileText,
  Flag,
  Keyboard,
  ListChecks,
  Monitor,
  ShieldAlert
} from 'lucide-react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';

export interface ExamMeta {
  questions: number;
  durationMinutes: number;
  totalMarks?: number;
  sessionLabel?: string;
}

export const EXAM_MAX_VIOLATIONS = 3;

/** HH:MM:SS-style label for durations in minutes. */
export function formatDurationLabel(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  if (h <= 0) return `${m} minutes`;
  return m > 0 ? `${h} hour${h === 1 ? '' : 's'} ${m} minutes` : `${h} hour${h === 1 ? '' : 's'}`;
}

function SectionCard({
  icon,
  title,
  children
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-xl border border-border bg-surface/40 p-3.5">
      <h3 className="flex items-center gap-2 text-[13px] font-semibold text-foreground">
        <span className="flex h-6 w-6 items-center justify-center rounded-md bg-primary/15 text-brand dark:text-primary">{icon}</span>
        {title}
      </h3>
      <div className="mt-2 space-y-1.5 pl-8 text-[12.5px] leading-6 text-muted-foreground">{children}</div>
    </section>
  );
}

type PaletteTone = 'answered' | 'not_answered' | 'not_visited' | 'marked' | 'answered_marked';

function PaletteSwatch({ tone, shape }: { tone: PaletteTone; shape: 'rounded-sm' | 'rounded-full' }) {
  const styles: Record<PaletteTone, string> = {
    answered: 'border-primary bg-primary text-primary-foreground',
    not_answered: 'border-red-500 bg-red-600 text-white',
    not_visited: 'border-border bg-secondary text-muted-foreground',
    marked: 'border-white bg-white text-black',
    answered_marked: 'border-white bg-primary text-primary-foreground ring-2 ring-white/80'
  };
  return (
    <span className={`relative inline-flex h-4 w-4 shrink-0 items-center justify-center border ${shape} ${styles[tone]}`}>
      {(tone === 'marked' || tone === 'answered_marked') && (
        <span className="absolute -right-1 -top-1 h-1.5 w-1.5 rounded-full bg-foreground ring-1 ring-card" />
      )}
    </span>
  );
}

function MarkingTable() {
  const rows = [
    { type: 'MCQ · 1 mark', correct: '+1', wrong: '−0.33', skipped: '0' },
    { type: 'MCQ · 2 marks', correct: '+2', wrong: '−0.66', skipped: '0' },
    { type: 'MSQ', correct: '+ marks', wrong: '0', skipped: '0' },
    { type: 'NAT', correct: '+ marks', wrong: '0', skipped: '0' }
  ];
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full min-w-[300px] border-collapse text-left text-[12px]">
        <thead>
          <tr className="border-b border-border bg-card text-[10.5px] uppercase tracking-wider text-muted-foreground">
            <th className="px-2.5 py-1.5 font-semibold">Question type</th>
            <th className="px-2.5 py-1.5 font-semibold">Correct</th>
            <th className="px-2.5 py-1.5 font-semibold">Incorrect</th>
            <th className="px-2.5 py-1.5 font-semibold">Unattempted</th>
          </tr>
        </thead>
        <tbody className="text-foreground">
          {rows.map((row) => (
            <tr key={row.type} className="border-b border-border/70 last:border-b-0">
              <td className="px-2.5 py-1.5 font-medium">{row.type}</td>
              <td className="px-2.5 py-1.5 font-mono">{row.correct}</td>
              <td className="px-2.5 py-1.5 font-mono">{row.wrong}</td>
              <td className="px-2.5 py-1.5 font-mono">{row.skipped}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ExamInstructions({
  open,
  onClose,
  mode,
  testName,
  meta,
  candidateName,
  onConfirm,
  loading,
  confirmLabel
}: {
  open: boolean;
  onClose: () => void;
  mode: 'pre' | 'in-exam';
  testName: string;
  meta: ExamMeta;
  candidateName?: string;
  onConfirm?: () => void;
  loading?: boolean;
  confirmLabel?: string;
}) {
  const [agreed, setAgreed] = useState(false);

  useEffect(() => {
    if (open) setAgreed(false);
  }, [open]);

  const pre = mode === 'pre';

  const footer = pre ? (
    <div className="space-y-3">
      <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-border bg-card px-3 py-2.5 text-[12.5px] leading-5 text-foreground">
        <input
          type="checkbox"
          checked={agreed}
          onChange={(e) => setAgreed(e.target.checked)}
          className="mt-0.5 h-4 w-4 shrink-0 accent-[hsl(var(--primary))]"
        />
        <span>
          I have read and understood all the instructions. I declare that I will not use any unfair means, and I understand that
          switching tabs or leaving full-screen will be recorded as a proctoring violation.
        </span>
      </label>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="outline" onClick={onClose} disabled={loading}>
          Cancel
        </Button>
        <Button
          onClick={onConfirm}
          disabled={!agreed}
          loading={loading}
          leftIcon={<CheckCircle2 className="h-4 w-4" />}
          data-testid="start-exam-confirm"
        >
          {confirmLabel ?? 'Start exam in full screen'}
        </Button>
      </div>
    </div>
  ) : (
    <div className="flex items-center justify-between gap-3">
      <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <Clock className="h-3.5 w-3.5" /> The timer keeps running while these instructions are open.
      </p>
      <Button onClick={onClose} leftIcon={<CheckCircle2 className="h-4 w-4" />}>
        Back to exam
      </Button>
    </div>
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={pre ? 'General Instructions' : 'Exam Instructions'}
      description={
        pre
          ? `${testName || 'Mock Test'} — read carefully before you begin`
          : 'Read-only during the exam. Closing this window returns you to your question.'
      }
      footer={footer}
      hideClose={false}
    >
      <div className="space-y-3">
        {/* Summary strip */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[
            { label: 'Candidate', value: candidateName || 'Candidate' },
            { label: 'Duration', value: formatDurationLabel(meta.durationMinutes) },
            { label: 'Questions', value: String(meta.questions) },
            {
              label: meta.totalMarks ? 'Total marks' : 'Pattern',
              value: meta.totalMarks ? String(meta.totalMarks) : 'GATE CS'
            }
          ].map((item) => (
            <div key={item.label} className="rounded-lg border border-border bg-card px-3 py-2">
              <p className="text-[9.5px] font-semibold uppercase tracking-wider text-muted-foreground">{item.label}</p>
              <p className="mt-0.5 truncate text-[13px] font-bold text-foreground" title={item.value}>
                {item.value}
              </p>
            </div>
          ))}
        </div>

        <p className="rounded-lg border border-primary/30 bg-primary/10 px-3 py-2 text-[12.5px] leading-5 text-foreground">
          <span className="font-semibold">Exam mode.</span> This mock runs like the real GATE computer-based test: full-screen,
          server-timed, with an on-screen Casio-style scientific calculator and proctoring. {meta.sessionLabel ? `Paper: ${meta.sessionLabel}. ` : ''}
          Your answers are saved automatically as you go.
        </p>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <SectionCard icon={<Clock className="h-3.5 w-3.5" />} title="1. Timer and auto-submit">
            <p>
              Total duration is <strong className="text-foreground">{formatDurationLabel(meta.durationMinutes)}</strong>. The countdown
              is shown at the top-right of the exam window.
            </p>
            <p>The timer is enforced by the server and keeps running if you close the tab or lose connection. When it reaches 00:00:00, the paper is submitted automatically.</p>
          </SectionCard>

          <SectionCard icon={<Monitor className="h-3.5 w-3.5" />} title="2. Full-screen proctored exam">
            <p>The paper opens in full-screen. Do not switch tabs, open other windows, or exit full-screen until you submit.</p>
            <p>
              Leaving the tab or window, exiting full-screen, trying to copy/paste, right-clicking, or using blocked shortcuts
              records a violation. Each violation shows a warning; on the{' '}
              <strong className="text-foreground">{EXAM_MAX_VIOLATIONS}rd violation</strong> the exam is submitted immediately.
            </p>
            <p>Keep the exam window focused for the entire duration.</p>
          </SectionCard>

          <SectionCard icon={<ListChecks className="h-3.5 w-3.5" />} title="3. Question palette and navigation">
            <div className="space-y-1.5">
              {[
                { tone: 'answered' as const, label: 'Answered', note: 'You have saved an answer.' },
                { tone: 'not_answered' as const, label: 'Not Answered', note: 'Visited, but no answer selected.' },
                { tone: 'not_visited' as const, label: 'Not Visited', note: 'You have not opened this question yet.' },
                { tone: 'marked' as const, label: 'Marked for Review', note: 'Flagged to come back to. Counts as unattempted unless answered.' },
                { tone: 'answered_marked' as const, label: 'Answered & Marked for Review', note: 'Will be evaluated.' }
              ].map((item) => (
                <div key={item.label} className="flex items-start gap-2">
                  <span className="mt-1"><PaletteSwatch tone={item.tone} shape="rounded-sm" /></span>
                  <span>
                    <strong className="text-foreground">{item.label}:</strong> {item.note}
                  </span>
                </div>
              ))}
            </div>
            <p className="pt-1">
              <strong className="text-foreground">Save &amp; Next</strong> moves forward keeping your answer.{' '}
              <strong className="text-foreground">Mark for Review &amp; Next</strong> flags the question and moves forward.{' '}
              <strong className="text-foreground">Clear Response</strong> removes your selected answer.{' '}
              <strong className="text-foreground">Previous</strong> goes back one question.
            </p>
          </SectionCard>

          <SectionCard icon={<FileText className="h-3.5 w-3.5" />} title="4. Marking scheme">
            <MarkingTable />
            <p>
              <strong className="text-foreground">MCQ:</strong> choose exactly one option. Wrong answers carry negative marks as shown.
            </p>
            <p>
              <strong className="text-foreground">MSQ:</strong> choose one or more options. All correct options must be selected; there is no partial marking and no negative marking.
            </p>
            <p>
              <strong className="text-foreground">NAT:</strong> enter a number. Answers within the official range or accepted alternatives are marked correct; there is no negative marking.
            </p>
            <p>If the official key marks a question as MTA (Marks to All), full marks are awarded to every candidate and unattempted answers get 0.</p>
          </SectionCard>

          <SectionCard icon={<Calculator className="h-3.5 w-3.5" />} title="5. On-screen scientific calculator">
            <p>Click <strong className="text-foreground">Calculator</strong> in the top bar to open the built-in Casio-style calculator.</p>
            <p>It supports DEG/RAD modes, sin/cos/tan and inverses, log, ln, √, powers, reciprocal, factorial, percentages, π, e, brackets and memory (MC/MR/M+).</p>
            <p>It works like the calculator provided in the real GATE exam. No physical calculator, phone, or other software is allowed.</p>
          </SectionCard>

          <SectionCard icon={<ShieldAlert className="h-3.5 w-3.5" />} title="6. Prohibited actions">
            <ul className="space-y-1">
              <li className="flex gap-1.5"><AlertTriangle className="mt-1 h-3 w-3 shrink-0 text-warning" /> Switching tabs, windows or applications (Alt+Tab).</li>
              <li className="flex gap-1.5"><AlertTriangle className="mt-1 h-3 w-3 shrink-0 text-warning" /> Exiting full-screen (Esc) before submitting.</li>
              <li className="flex gap-1.5"><AlertTriangle className="mt-1 h-3 w-3 shrink-0 text-warning" /> Copying, cutting, pasting, right-click or drag actions.</li>
              <li className="flex gap-1.5"><AlertTriangle className="mt-1 h-3 w-3 shrink-0 text-warning" /> Developer tools and browser shortcuts (F12, Ctrl+Shift+I, Ctrl+U, Ctrl+S, Ctrl+P, PrintScreen).</li>
            </ul>
            <p>Copy/paste and right-click are disabled while the exam is active. Typing numerical answers with the keyboard is allowed.</p>
          </SectionCard>

          <SectionCard icon={<CheckCircle2 className="h-3.5 w-3.5" />} title="7. Answers, submission and results">
            <p>Every change is saved to the server automatically. A small status indicator in the top bar shows whether your last change was saved.</p>
            <p>
              Click <strong className="text-foreground">Submit Test</strong> to finish. A summary shows how many questions are answered,
              marked and left unattempted; confirm to submit. You cannot change answers after submitting.
            </p>
            <p>Results are computed on the server using the official GATE marking scheme. You get marks, accuracy and a subject breakdown — never a fabricated rank or percentile.</p>
          </SectionCard>

          <SectionCard icon={<Keyboard className="h-3.5 w-3.5" />} title="8. Tips for smooth sailing">
            <p>Use the question palette on the right (or the Palette button on smaller screens) to jump to any question.</p>
            <p>Flag lengthy questions with <Flag className="inline h-3 w-3" /> Mark for Review &amp; Next and return to them later.</p>
            <p>If the internet drops, keep the exam window open. Answers retry automatically; the server keeps the official time.</p>
            {pre ? <p>Click the checkbox below and then <strong className="text-foreground">Start exam in full screen</strong> to begin. Your timer starts only after you confirm.</p> : null}
          </SectionCard>
        </div>
      </div>
    </Modal>
  );
}
