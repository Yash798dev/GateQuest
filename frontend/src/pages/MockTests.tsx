import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Clock,
  FileText,
  Flag,
  History,
  Loader2,
  Monitor,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Target,
  Timer,
  Trophy,
  XCircle
} from 'lucide-react';
import { api, getErrorMessage, isPremiumRequired } from '../lib/api';
import { PremiumLock } from '../components/premium/PremiumUI';
import { useAccessStore } from '../store/accessStore';
import type { Catalog, FiltersResponse, MockSummary, MockTestDetail } from '../lib/types';
import { formatMinutes, formatNumber, formatPercent, relativeTime } from '../lib/format';
import { useAuthStore } from '../store/authStore';
import { PageHeader } from '../components/ui/PageHeader';
import { Card, CardBody, CardHeader } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Field, Input, Select } from '../components/ui/Input';
import { EmptyState, ErrorState, PageSkeleton } from '../components/ui/Feedback';
import { ProgressBar } from '../components/ui/Progress';
import { Tabs } from '../components/ui/Tabs';
import { ExamInstructions, type ExamMeta } from '../components/exam/ExamInstructions';
import { useDesktopOnly } from '../hooks/useDesktopOnly';
import { requestExamFullscreen, exitExamFullscreen } from '../hooks/useExamProctoring';
import { toast } from '../store/toastStore';
import { cn } from '../utils/cn';

type Mode = 'official' | 'custom';
type FilterTab = 'all' | 'in_progress' | 'submitted';

interface PendingStart {
  body: Record<string, unknown>;
  title: string;
  meta: ExamMeta;
}

const CUSTOM_COUNTS = [10, 20, 30, 45, 65];

const MODES: Array<{ value: Mode; icon: typeof FileText; title: string; tag: string; body: string }> = [
  {
    value: 'official',
    icon: FileText,
    title: 'Full GATE paper',
    tag: 'Exam-day simulation',
    body: 'An official previous-year session with the original questions, order, marks and duration.'
  },
  {
    value: 'custom',
    icon: SlidersHorizontal,
    title: 'Custom test',
    tag: 'Focused practice',
    body: 'Choose how many questions, a subject and a difficulty for a shorter timed test.'
  }
];

function statusBadge(status: MockSummary['status']) {
  return status === 'submitted' ? <Badge tone="success">Submitted</Badge> : <Badge tone="warning">In progress</Badge>;
}

export default function MockTests() {
  const navigate = useNavigate();
  const isDesktop = useDesktopOnly();
  const [params] = useSearchParams();
  const user = useAuthStore((s) => s.user);

  const [tests, setTests] = useState<MockSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<FilterTab>('all');

  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [filters, setFilters] = useState<FiltersResponse | null>(null);
  const [metaLoading, setMetaLoading] = useState(true);

  const [mode, setMode] = useState<Mode>('official');
  const [builderOpen, setBuilderOpen] = useState(true);

  const [year, setYear] = useState(params.get('year') ?? '');
  const [paper, setPaper] = useState(params.get('paper') ?? '');
  const [sessionId, setSessionId] = useState(params.get('sessionId') ?? '');
  const [testName, setTestName] = useState('');
  const [count, setCount] = useState(20);
  const [durationInput, setDurationInput] = useState('30');
  const [subject, setSubject] = useState('');
  const [difficulty, setDifficulty] = useState('');
  const [type, setType] = useState('');

  const [pendingStart, setPendingStart] = useState<PendingStart | null>(null);
  const [creating, setCreating] = useState(false);
  const [refused, setRefused] = useState(false);
  const canStartMock = useAccessStore((st) => st.can('mock_test.start'));
  const refreshAccess = useAccessStore((st) => st.refresh);

  const loadTests = useCallback(async () => {
    setError(null);
    try {
      const data = await api.get<{ mockTests: MockSummary[] }>('/mock-tests');
      setTests(data.mockTests);
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load your mock tests.'));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadMeta = useCallback(async () => {
    try {
      const [catalogData, filtersData] = await Promise.all([
        api.get<Catalog>('/catalog'),
        api.get<FiltersResponse>('/questions/filters')
      ]);
      setCatalog(catalogData);
      setFilters(filtersData);
      const firstExam = catalogData.exams[0];
      const firstPaper = firstExam?.papers[0];
      if (!year && firstExam) setYear(String(firstExam.year));
      if (!paper && firstPaper) setPaper(firstPaper.paperCode);
    } catch {
      // Builder degrades gracefully; the test list still works.
    } finally {
      setMetaLoading(false);
    }
  }, [paper, year]);

  useEffect(() => {
    void loadTests();
    void loadMeta();
  }, [loadTests, loadMeta]);

  const exams = catalog?.exams ?? [];
  const papersForYear = useMemo(() => {
    if (!catalog) return [];
    if (!year) return catalog.exams.flatMap((exam) => exam.papers);
    return catalog.exams.find((exam) => String(exam.year) === year)?.papers ?? [];
  }, [catalog, year]);

  const sessionsForPaper = useMemo(() => {
    const match = papersForYear.find((p) => p.paperCode === paper);
    return match?.sessions ?? [];
  }, [papersForYear, paper]);

  useEffect(() => {
    if (!paper && papersForYear.length > 0) setPaper(papersForYear[0].paperCode);
    if (paper && !papersForYear.some((p) => p.paperCode === paper)) {
      setPaper(papersForYear[0]?.paperCode ?? '');
      setSessionId('');
    }
  }, [paper, papersForYear]);

  useEffect(() => {
    if (sessionsForPaper.length > 0 && !sessionsForPaper.some((s) => s.id === sessionId)) {
      setSessionId(sessionsForPaper[0].id);
    }
  }, [sessionsForPaper, sessionId]);

  const selectedSession = sessionsForPaper.find((s) => s.id === sessionId);
  const selectedPaper = papersForYear.find((p) => p.paperCode === paper);

  const filtered = useMemo(() => {
    if (tab === 'all') return tests;
    return tests.filter((t) => t.status === tab);
  }, [tab, tests]);

  const stats = useMemo(() => {
    const submitted = tests.filter((t) => t.status === 'submitted');
    const inProgress = tests.filter((t) => t.status === 'in_progress');
    const best = submitted.reduce<MockSummary | null>((acc, t) => {
      if (!acc) return t;
      const accPct = acc.totalMarks > 0 ? (acc.marksObtained ?? 0) / acc.totalMarks : 0;
      const pct = t.totalMarks > 0 ? (t.marksObtained ?? 0) / t.totalMarks : 0;
      return pct > accPct ? t : acc;
    }, null);
    const avg =
      submitted.length > 0
        ? submitted.reduce((sum, t) => sum + (t.totalMarks > 0 ? ((t.marksObtained ?? 0) / t.totalMarks) * 100 : 0), 0) /
          submitted.length
        : 0;
    return { submitted: submitted.length, inProgress: inProgress.length, best, avg };
  }, [tests]);

  /** Step 1: validate the builder and open the pre-exam instructions. */
  const prepareStart = () => {
    if (!isDesktop) {
      toast.error('Laptop or desktop required', 'Mock exams cannot be started on phones or tablets.');
      return;
    }
    if (mode === 'official') {
      if (!sessionId || !selectedSession || !selectedPaper) {
        toast.info('Choose a session', 'Pick a year, paper and session to start the full paper.');
        return;
      }
      const cleanName = testName.trim();
      const title = cleanName || `${year} ${selectedPaper.paperCode} · Session ${selectedSession.sessionNumber} · Full Paper`;
      setPendingStart({
        body: { sessionId, testName: cleanName || undefined },
        title,
        meta: {
          questions: selectedSession.questionCount,
          durationMinutes: selectedPaper.durationMinutes,
          totalMarks: selectedPaper.totalMarks,
          sessionLabel: `${year} ${selectedPaper.paperCode} · Session ${selectedSession.sessionNumber}`
        }
      });
      return;
    }

    const cleanName = testName.trim();
    const duration = Math.min(240, Math.max(5, Math.round(Number(durationInput) || 30)));
    if (String(duration) !== durationInput) setDurationInput(String(duration));
    setPendingStart({
      body: {
        count,
        durationMinutes: duration,
        testName: cleanName || undefined,
        filters: {
          ...(subject ? { subject: [subject] } : {}),
          ...(difficulty ? { difficulty: [difficulty] } : {}),
          ...(type ? { type: [type] } : {})
        }
      },
      title: cleanName || `Custom Mock · ${count} questions`,
      meta: {
        questions: count,
        durationMinutes: duration
      }
    });
  };

  /** Step 2: create the mock and open the proctored exam in full-screen. */
  const confirmStart = async () => {
    if (!pendingStart || creating) return;
    // Must be requested inside the click gesture, before any await.
    requestExamFullscreen();
    setCreating(true);
    try {
      const detail = await api.post<MockTestDetail>('/mock-tests', pendingStart.body);
      setPendingStart(null);
      navigate(`/app/mock-tests/${detail.id}/run`, { state: { examStarted: true } });
    } catch (err) {
      exitExamFullscreen();
      if (isPremiumRequired(err)) {
        setRefused(true);
        void refreshAccess();
      } else {
        toast.error('Could not start the mock test', getErrorMessage(err));
      }
      setPendingStart(null);
    } finally {
      setCreating(false);
    }
  };

  if (loading) return <PageSkeleton />;

  if (error) {
    return (
      <Card>
        <ErrorState message={error} onRetry={() => { setLoading(true); void loadTests(); }} />
      </Card>
    );
  }

  const scrollToBuilder = () => {
    setBuilderOpen(true);
    window.requestAnimationFrame(() => {
      document.getElementById('mock-builder')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  return (
    <div className="space-y-5">
      {!canStartMock || refused ? (
        <PremiumLock
          title="Starting new mock exams is a Premium feature"
          description="Your free trial has ended. Upgrade to GateQuest Premium to start full-length mock tests. Mock tests you already started can still be finished, and your past results stay available."
        />
      ) : null}
      <PageHeader
        eyebrow={<><Timer className="h-3.5 w-3.5" /> Exam simulation</>}
        title="Mock Tests"
        description="Full GATE papers or custom timed tests, with the real marking scheme."
        actions={
          <Button
            variant={builderOpen ? 'outline' : 'primary'}
            leftIcon={<Play className="h-4 w-4" />}
            onClick={() => setBuilderOpen((v) => !v)}
          >
            {builderOpen ? 'Hide builder' : 'New mock test'}
          </Button>
        }
      />

      {!isDesktop ? (
        <div className="card flex items-start gap-3 border-warning/40 p-4" role="alert">
          <Monitor className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
          <p className="text-[13px] leading-6 text-muted-foreground">
            <span className="font-semibold text-foreground">Mock exams need a laptop or desktop.</span> Open this page on a computer
            (window at least 1024&nbsp;px wide) to start or resume an exam.
          </p>
        </div>
      ) : null}

      {stats.submitted > 0 ? (
      <div className="card grid grid-cols-3 divide-x divide-border overflow-hidden">
        <div className="px-2.5 py-3.5 sm:px-5">
          <p className="flex items-center gap-1.5 text-[9.5px] font-bold uppercase tracking-wider text-muted-foreground sm:text-[10px]">
            <CheckCircle2 className="hidden h-3.5 w-3.5 shrink-0 text-brand dark:text-primary sm:block" /> <span className="truncate">Completed</span>
          </p>
          <p className="mt-1 font-display text-xl font-bold text-foreground sm:text-2xl">{stats.submitted}</p>
          <p className="mt-0.5 truncate text-[10.5px] text-muted-foreground sm:text-[11px]">
            {stats.inProgress > 0 ? `${stats.inProgress} in progress` : 'None in progress'}
          </p>
        </div>
        <div className="px-2.5 py-3.5 sm:px-5">
          <p className="flex items-center gap-1.5 text-[9.5px] font-bold uppercase tracking-wider text-muted-foreground sm:text-[10px]">
            <BarChart3 className="hidden h-3.5 w-3.5 shrink-0 text-brand dark:text-primary sm:block" /> <span className="truncate">Average</span>
          </p>
          <p className="mt-1 font-display text-xl font-bold text-foreground sm:text-2xl">
            {stats.submitted > 0 ? formatPercent(stats.avg, 1) : '—'}
          </p>
          <p className="mt-0.5 truncate text-[10.5px] text-muted-foreground sm:text-[11px]">Across all mocks</p>
        </div>
        <div className="px-2.5 py-3.5 sm:px-5">
          <p className="flex items-center gap-1.5 text-[9.5px] font-bold uppercase tracking-wider text-muted-foreground sm:text-[10px]">
            <Trophy className="hidden h-3.5 w-3.5 shrink-0 text-brand dark:text-primary sm:block" /> <span className="truncate">Best result</span>
          </p>
          <p className="mt-1 font-display text-xl font-bold text-foreground sm:text-2xl">
            {stats.best ? `${stats.best.marksObtained ?? 0}/${stats.best.totalMarks}` : '—'}
          </p>
          <p className="mt-0.5 truncate text-[10.5px] text-muted-foreground sm:text-[11px]">{stats.best ? stats.best.testName : 'No mock yet'}</p>
        </div>
      </div>
      ) : null}

      {builderOpen ? (
        <Card id="mock-builder" className="scroll-mt-20">
          <CardHeader
            title="Create a mock test"
            description="Pick a mode — both use the official GATE marking scheme."
            icon={<Sparkles className="h-4 w-4" />}
          />
          <CardBody className="space-y-4">
            {/* Mode selection */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" role="group" aria-label="Mock test type">
              {MODES.map((item) => {
                const active = mode === item.value;
                return (
                  <button
                    key={item.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setMode(item.value)}
                    className={cn(
                      'flex items-start gap-3 rounded-2xl border-2 p-4 text-left transition-all',
                      active
                        ? 'border-primary bg-primary/10'
                        : 'border-border bg-surface/40 hover:border-primary/40 hover:bg-surface/70'
                    )}
                  >
                    <span
                      className={cn(
                        'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors',
                        active ? 'bg-primary text-primary-foreground' : 'bg-secondary text-muted-foreground'
                      )}
                    >
                      <item.icon className="h-5 w-5" />
                    </span>
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-foreground">{item.title}</span>
                        <span className="rounded-full border border-border bg-card px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                          {item.tag}
                        </span>
                      </span>
                      <span className="mt-1 block text-[12px] leading-5 text-muted-foreground">{item.body}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            {mode === 'official' ? (
              <div className="space-y-3">
                {metaLoading ? (
                  <div className="flex items-center gap-2 text-[12px] text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" /> Loading paper catalog…
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <Field label="Year">
                      <Select value={year} onChange={(e) => { setYear(e.target.value); setSessionId(''); }}>
                        {exams.map((exam) => (
                          <option key={exam.year} value={exam.year}>{exam.year}</option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Paper">
                      <Select value={paper} onChange={(e) => { setPaper(e.target.value); setSessionId(''); }}>
                        {papersForYear.map((p) => (
                          <option key={p.paperCode} value={p.paperCode}>{p.paperCode}</option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Session">
                      <Select value={sessionId} onChange={(e) => setSessionId(e.target.value)}>
                        {sessionsForPaper.map((s) => (
                          <option key={s.id} value={s.id}>Session {s.sessionNumber} · {s.questionCount} questions</option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Test name (optional)">
                      <Input value={testName} onChange={(e) => setTestName(e.target.value)} placeholder="e.g. 2025 Paper 1 full run" />
                    </Field>
                  </div>
                )}
                {selectedPaper && selectedSession ? (
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-border bg-surface/50 px-3.5 py-3 text-[12px] text-muted-foreground">
                    <span className="font-semibold text-foreground">{selectedPaper.paperName || selectedPaper.paperCode}</span>
                    <span>· {formatNumber(selectedSession.questionCount)} questions</span>
                    <span>· {formatNumber(selectedPaper.totalMarks)} marks</span>
                    <span>· {formatMinutes(selectedPaper.durationMinutes)}</span>
                    <span>· Session {selectedSession.sessionNumber}</span>
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <Field label="Number of questions">
                    <Select value={String(count)} onChange={(e) => setCount(Number(e.target.value))}>
                      {CUSTOM_COUNTS.map((value) => (
                        <option key={value} value={value}>{value} questions</option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Duration (minutes)">
                    <Input
                      type="number"
                      min={5}
                      max={240}
                      value={durationInput}
                      onChange={(e) => setDurationInput(e.target.value)}
                      onBlur={() =>
                        setDurationInput((current) =>
                          String(Math.min(240, Math.max(5, Math.round(Number(current) || 30))))
                        )
                      }
                    />
                  </Field>
                  <Field label="Subject">
                    <Select value={subject} onChange={(e) => setSubject(e.target.value)}>
                      <option value="">All subjects</option>
                      {catalog?.subjects.map((s) => (
                        <option key={s.subjectCode} value={s.subjectCode}>{s.subjectName}</option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Difficulty">
                    <Select value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>
                      <option value="">Any difficulty</option>
                      {filters?.difficulties.map((d) => (
                        <option key={d.value} value={d.value}>{d.value} ({d.count})</option>
                      ))}
                    </Select>
                  </Field>
                </div>
                <details className="rounded-xl border border-border bg-surface/40 px-3.5 py-3">
                  <summary className="cursor-pointer text-[12.5px] font-medium text-foreground">
                    Optional settings — question type &amp; test name
                  </summary>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <Field label="Question type">
                      <Select value={type} onChange={(e) => setType(e.target.value)}>
                        <option value="">All types</option>
                        {filters?.types.map((t) => (
                          <option key={t.value} value={t.value}>{t.value} ({t.count})</option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Test name (optional)">
                      <Input value={testName} onChange={(e) => setTestName(e.target.value)} placeholder="e.g. DBMS sprint" />
                    </Field>
                  </div>
                </details>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
              <p className="max-w-md text-[11px] leading-5 text-muted-foreground">
                {mode === 'official'
                  ? 'Next: exam rules and a quick declaration. The timer starts only after you accept.'
                  : 'Next: exam rules and a quick declaration. Wrong MCQs carry negative marks; MSQ and NAT do not.'}
              </p>
              <Button onClick={prepareStart} leftIcon={<Play className="h-4 w-4" />} data-testid="mock-continue">
                Continue to instructions
              </Button>
            </div>
          </CardBody>
        </Card>
      ) : null}

      <Card>
        <CardHeader
          title="Your mock tests"
          description={`${tests.length} total · ${stats.inProgress} in progress`}
          icon={<History className="h-4 w-4" />}
        />
        <CardBody className="pt-3">
          <Tabs
            size="sm"
            className="mb-3"
            value={tab}
            onChange={(value) => setTab(value as FilterTab)}
            tabs={[
              { value: 'all', label: 'All', count: tests.length },
              { value: 'in_progress', label: 'In progress', count: tests.filter((t) => t.status === 'in_progress').length },
              { value: 'submitted', label: 'Completed', count: tests.filter((t) => t.status === 'submitted').length }
            ]}
          />
          {filtered.length === 0 ? (
            <EmptyState
              icon={<Timer className="h-6 w-6" />}
              title={tests.length === 0 ? 'No mock tests yet' : 'Nothing in this tab'}
              description={
                tests.length === 0
                  ? 'Sit a previous-year paper under real exam conditions. Your score is marked exactly as GATE marks it.'
                  : 'Switch tabs to see your other mock tests.'
              }
              action={
                tests.length === 0 ? (
                  <Button onClick={scrollToBuilder} leftIcon={<Play className="h-4 w-4" />}>
                    Build your first mock
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <ul className="divide-y divide-border">
              {filtered.map((test) => {
                const pct = test.totalMarks > 0 ? ((test.marksObtained ?? 0) / test.totalMarks) * 100 : 0;
                return (
                  <li key={test.id} className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="truncate text-[13.5px] font-semibold text-foreground">{test.testName}</p>
                        {statusBadge(test.status)}
                        {test.isOfficial ? <Badge tone="brand">Official session</Badge> : <Badge tone="neutral">Custom</Badge>}
                      </div>
                      <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
                        {test.session ? (
                          <span>{test.session.year} · {test.session.paperCode} · Session {test.session.sessionNumber}</span>
                        ) : null}
                        <span className="inline-flex items-center gap-1"><Target className="h-3 w-3" /> {test.totalQuestions} questions</span>
                        <span className="inline-flex items-center gap-1"><Clock className="h-3 w-3" /> {formatMinutes(test.durationMinutes)}</span>
                        <span>{test.status === 'submitted' ? `Submitted ${relativeTime(test.submittedAt)}` : `Started ${relativeTime(test.startedAt)}`}</span>
                      </p>
                      {test.status === 'submitted' ? (
                        <div className="mt-2 flex max-w-md items-center gap-3">
                          <ProgressBar value={pct} tone={pct >= 60 ? 'success' : pct >= 35 ? 'warning' : 'danger'} className="flex-1" barClassName="h-1.5" />
                          <span className="shrink-0 text-[11px] font-semibold tabular-nums text-foreground">
                            {test.marksObtained ?? 0}/{test.totalMarks} · {formatPercent(pct, 1)}
                          </span>
                        </div>
                      ) : (
                        <p className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                          <span className="inline-flex items-center gap-1 text-foreground"><CheckCircle2 className="h-3 w-3" /> {test.answeredCount} answered</span>
                          <span className="inline-flex items-center gap-1"><Flag className="h-3 w-3" /> {test.markedForReviewCount} marked</span>
                          <span className="inline-flex items-center gap-1"><XCircle className="h-3 w-3" /> {test.unattemptedCount} unattempted</span>
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {test.status === 'submitted' ? (
                        <>
                          <Link to={`/app/mock-tests/${test.id}/result`}>
                            <Button size="sm" variant="outline" rightIcon={<ArrowRight className="h-3.5 w-3.5" />}>View result</Button>
                          </Link>
                          <Link to={`/app/mock-tests/${test.id}/run`}>
                            <Button size="sm" variant="ghost" leftIcon={<RotateCcw className="h-3.5 w-3.5" />}>Review answers</Button>
                          </Link>
                        </>
                      ) : (
                        <Link to={`/app/mock-tests/${test.id}/run`}>
                          <Button size="sm" disabled={!isDesktop} leftIcon={<Play className="h-3.5 w-3.5" />}>Resume exam</Button>
                        </Link>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </CardBody>
      </Card>

      {/* Pre-exam General Instructions + declaration */}
      <ExamInstructions
        open={Boolean(pendingStart)}
        onClose={() => {
          if (!creating) setPendingStart(null);
        }}
        mode="pre"
        testName={pendingStart?.title ?? 'Mock Test'}
        meta={pendingStart?.meta ?? { questions: 0, durationMinutes: 0 }}
        candidateName={user?.displayName ?? user?.fullName}
        onConfirm={() => void confirmStart()}
        loading={creating}
      />
    </div>
  );
}
