import { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { useSearchParams } from 'react-router-dom';
import {
  BookOpen,
  CalendarRange,
  Check,
  Clock,
  Filter,
  Hash,
  Library,
  Layers,
  Loader2,
  Play,
  RotateCcw,
  Shuffle,
  Sparkles,
  Target,
  AlertTriangle,
  CheckCircle2,
  Shapes
} from 'lucide-react';
import { api, buildQuery, getErrorMessage } from '../lib/api';
import type { Catalog, FiltersResponse, PracticeStartResponse, QuestionListResponse } from '../lib/types';
import { formatNumber } from '../lib/format';
import { subjectIcon } from '../lib/subjectIcon';
import { Card, CardBody, CardHeader } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Field, Input, Select, Checkbox } from '../components/ui/Input';
import { ErrorState, InlineNotice, PageSkeleton } from '../components/ui/Feedback';
import { cn } from '../utils/cn';
import { PracticeSession } from './practice/PracticeSession';

type Mode = 'subject' | 'topic' | 'custom' | 'random' | 'weak' | 'revision' | 'pyq';

const MODES: Array<{ value: Mode; label: string; description: string; icon: typeof Target; tag: string }> = [
  { value: 'subject', label: 'Subject', description: 'One subject, all topics.', icon: Layers, tag: 'Popular' },
  { value: 'topic', label: 'Topic', description: 'One topic at a time.', icon: Target, tag: 'Focused' },
  { value: 'random', label: 'Quick mixed', description: 'Mixed questions from the whole bank.', icon: Shuffle, tag: 'Warm-up' },
  { value: 'weak', label: 'Weak areas', description: 'Questions from topics you find hard.', icon: AlertTriangle, tag: 'Smart' },
  { value: 'revision', label: 'Revision', description: 'Mistakes, bookmarks and skipped questions.', icon: RotateCcw, tag: 'Recall' },
  { value: 'pyq', label: 'Full paper', description: 'One complete previous-year session in order.', icon: BookOpen, tag: 'Exam feel' },
  { value: 'custom', label: 'Custom', description: 'Combine year, paper, type, marks and more.', icon: Filter, tag: 'Advanced' }
];

const COUNTS = [5, 10, 20, 30, 65];

export default function PracticePage() {
  const [params] = useSearchParams();
  const initialMode = (params.get('mode') as Mode | null) ?? 'subject';

  const [filters, setFilters] = useState<FiltersResponse | null>(null);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [mode, setMode] = useState<Mode>(MODES.some((m) => m.value === initialMode) ? initialMode : 'subject');
  const [count, setCount] = useState(20);
  const [subjectCode, setSubjectCode] = useState(params.get('subject') ?? '');
  const [topicCode, setTopicCode] = useState(params.get('topic') ?? '');
  const [year, setYear] = useState(params.get('year') ?? '');
  const [paper, setPaper] = useState(params.get('paper') ?? '');
  const [session, setSession] = useState(params.get('session') ?? '');
  const [type, setType] = useState('');
  const [difficulty, setDifficulty] = useState('');
  const [marks, setMarks] = useState('');
  const [section, setSection] = useState('');
  const [shuffle, setShuffle] = useState(true);
  const [unattemptedOnly, setUnattemptedOnly] = useState(false);
  const [excludeCorrect, setExcludeCorrect] = useState(false);
  const [revisionType, setRevisionType] = useState('incorrect');

  const [preview, setPreview] = useState<number | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [emptyReason, setEmptyReason] = useState<string | null>(null);
  const [sessionData, setSessionData] = useState<PracticeStartResponse | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [filtersData, catalogData] = await Promise.all([
        api.get<FiltersResponse>('/questions/filters'),
        api.get<Catalog>('/catalog')
      ]);
      setFilters(filtersData);
      setCatalog(catalogData);
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load practice options.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const subjects = catalog?.subjects ?? [];
  const topics = useMemo(() => {
    if (!catalog) return [];
    if (!subjectCode) return catalog.topics;
    return catalog.topics.filter((topic) => topic.subjectCode === subjectCode);
  }, [catalog, subjectCode]);

  useEffect(() => {
    if (subjectCode && topicCode && !topics.some((topic) => topic.topicCode === topicCode)) {
      setTopicCode('');
    }
  }, [subjectCode, topicCode, topics]);

  const papersForYear = useMemo(() => {
    if (!filters) return [];
    if (!year) return filters.papers;
    return filters.papers.filter((p) => String(p.year) === year);
  }, [filters, year]);

  const sessionsForPaper = useMemo(() => {
    if (!filters) return [];
    const match = filters.papers.find((p) => String(p.year) === year && p.paperCode === paper);
    return match?.sessions ?? [];
  }, [filters, year, paper]);

  useEffect(() => {
    if (paper && !papersForYear.some((p) => p.paperCode === paper)) setPaper('');
  }, [papersForYear, paper]);

  useEffect(() => {
    if (session && !sessionsForPaper.some((s) => String(s.sessionNumber) === session)) setSession('');
  }, [sessionsForPaper, session]);

  const buildFilters = useCallback(() => {
    const payload: Record<string, unknown> = {};
    if (mode === 'subject') {
      if (subjectCode) payload.subject = [subjectCode];
      if (type) payload.type = [type];
      if (difficulty) payload.difficulty = [difficulty];
    } else if (mode === 'topic') {
      if (topicCode) payload.topic = [topicCode];
      if (type) payload.type = [type];
      if (difficulty) payload.difficulty = [difficulty];
    } else if (mode === 'pyq') {
      if (year) payload.year = [Number(year)];
      if (paper) payload.paper = [paper];
      if (session) payload.session = [Number(session)];
      payload.shuffle = false;
    } else if (mode === 'revision') {
      payload.revisionType = revisionType;
    } else if (mode === 'custom' || mode === 'random') {
      if (year) payload.year = [Number(year)];
      if (paper) payload.paper = [paper];
      if (session) payload.session = [Number(session)];
      if (subjectCode) payload.subject = [subjectCode];
      if (topicCode) payload.topic = [topicCode];
      if (type) payload.type = [type];
      if (difficulty) payload.difficulty = [difficulty];
      if (marks) payload.marks = [Number(marks)];
      if (section) payload.section = [section];
      payload.shuffle = shuffle;
      if (unattemptedOnly) payload.unattemptedOnly = true;
      if (excludeCorrect) payload.excludeCorrect = true;
    }
    payload.count = mode === 'pyq' && !count ? 65 : count;
    return payload;
  }, [
    count,
    difficulty,
    excludeCorrect,
    marks,
    mode,
    paper,
    revisionType,
    section,
    session,
    shuffle,
    subjectCode,
    topicCode,
    type,
    unattemptedOnly,
    year
  ]);

  // Live count preview from the real questions endpoint (debounced).
  useEffect(() => {
    if (mode === 'weak' || mode === 'revision') {
      setPreview(null);
      return;
    }
    if (mode === 'subject' && !subjectCode) {
      setPreview(null);
      return;
    }
    if (mode === 'topic' && !topicCode) {
      setPreview(null);
      return;
    }
    if (mode === 'pyq' && (!year || !paper || !session)) {
      setPreview(null);
      return;
    }
    const query = buildQuery({
      year: year || undefined,
      paper: paper || undefined,
      session: session || undefined,
      subject: mode === 'subject' || mode === 'custom' || mode === 'random' ? subjectCode || undefined : undefined,
      topic: mode === 'topic' ? topicCode || undefined : undefined,
      type: type || undefined,
      difficulty: difficulty || undefined,
      marks: marks || undefined,
      section: section || undefined,
      limit: 1
    });
    let cancelled = false;
    setPreviewLoading(true);
    const timer = window.setTimeout(() => {
      api
        .get<QuestionListResponse>(`/questions${query}`)
        .then((data) => {
          if (!cancelled) setPreview(data.total);
        })
        .catch(() => {
          if (!cancelled) setPreview(null);
        })
        .finally(() => {
          if (!cancelled) setPreviewLoading(false);
        });
    }, 400);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      setPreviewLoading(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, subjectCode, topicCode, year, paper, session, type, difficulty, marks, section]);

  const start = async () => {
    setStarting(true);
    setStartError(null);
    setEmptyReason(null);
    try {
      const payload = buildFilters();
      const data = await api.post<PracticeStartResponse>('/practice/start', { mode, filters: payload });
      if (data.questions.length === 0) {
        setEmptyReason(data.reason ?? 'No questions match this selection. Try widening your filters.');
        return;
      }
      setSessionData(data);
    } catch (err) {
      setStartError(getErrorMessage(err, 'Could not start the practice session.'));
    } finally {
      setStarting(false);
    }
  };

  const resetSession = () => {
    setSessionData(null);
    setEmptyReason(null);
    setStartError(null);
  };

  if (loading) return <PageSkeleton />;

  if (error || !filters || !catalog) {
    return (
      <Card>
        <ErrorState message={error ?? undefined} onRetry={() => void load()} />
      </Card>
    );
  }

  if (sessionData) {
    return (
      <PracticeSession
        questions={sessionData.questions}
        sessionId={sessionData.sessionId}
        mode={sessionData.mode}
        onExit={resetSession}
        onRestart={() => {
          resetSession();
          void start();
        }}
      />
    );
  }

  const activeMode = MODES.find((m) => m.value === mode)!;
  const totalBank = filters.totalQuestions;
  const setSize = preview !== null ? Math.min(preview, count) : count;
  const subjectName = subjects.find((s) => s.subjectCode === subjectCode)?.subjectName;
  const topicName = topics.find((t) => t.topicCode === topicCode)?.topicName;
  const heroStats = [
    { label: 'Questions', value: formatNumber(totalBank), icon: Library },
    { label: 'Subjects', value: subjects.length, icon: Shapes },
    { label: 'Topics', value: catalog.topics.length, icon: Target },
    { label: 'Years of papers', value: filters.years.length, icon: CalendarRange }
  ];

  const selectMode = (value: Mode) => {
    setMode(value);
    setEmptyReason(null);
    setStartError(null);
    if (value === 'pyq' && count !== 65) setCount(65);
  };

  return (
    <div className="stagger space-y-5">
      {/* Arena banner */}
      <section className="relative overflow-hidden rounded-3xl border border-primary/30 bg-card p-5 shadow-card dark:shadow-card-dark sm:p-7">
        <div className="glow-orb -right-10 -top-20 h-60 w-60 animate-float bg-primary/25" aria-hidden />
        <div className="glow-orb -bottom-24 left-1/4 h-52 w-52 bg-primary/10" aria-hidden />
        <div className="relative flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.14em] text-brand dark:text-primary">
              <Sparkles className="h-3.5 w-3.5" /> Practice arena
            </span>
            <h1 className="mt-3 font-display text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">
              Build a <span className="gradient-text italic">practice set</span>
            </h1>
            <p className="mt-1.5 max-w-md text-[13px] leading-6 text-muted-foreground sm:text-sm">
              Pick how you want to train, choose a size and start. Every answer is graded instantly.
            </p>
          </div>
          <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {heroStats.map((stat) => (
              <div key={stat.label} className="rounded-2xl border border-border bg-surface/60 px-4 py-3 backdrop-blur">
                <stat.icon className="h-4 w-4 text-brand dark:text-primary" />
                <dd className="mt-2 font-display text-2xl font-bold leading-none text-foreground">{stat.value}</dd>
                <dt className="mt-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{stat.label}</dt>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* Mode picker */}
      <div>
        <StepTitle step={1} title="Choose how to train" />
        <div className="mt-3 grid grid-cols-2 gap-2.5 md:grid-cols-4 xl:grid-cols-7" role="group" aria-label="Practice mode">
          {MODES.map((item, i) => {
            const active = item.value === mode;
            return (
              <motion.button
                key={item.value}
                type="button"
                data-mode={item.value}
                aria-pressed={active}
                onClick={() => selectMode(item.value)}
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.04 }}
                whileHover={{ y: -5 }}
                whileTap={{ scale: 0.97 }}
                className={cn(
                  'group relative flex flex-col items-start overflow-hidden rounded-2xl border-2 p-3.5 text-left transition-colors',
                  active ? 'border-primary bg-primary/10 shadow-glow' : 'border-border bg-card hover:border-primary/50'
                )}
              >
                <item.icon
                  className="pointer-events-none absolute -bottom-3 -right-3 h-16 w-16 text-foreground/[0.04] transition-transform duration-500 group-hover:-rotate-12 group-hover:scale-110"
                  aria-hidden
                />
                <span className="flex w-full items-start justify-between">
                  <span
                    className={cn(
                      'flex h-10 w-10 items-center justify-center rounded-xl transition-transform duration-300 group-hover:-rotate-6',
                      active ? 'bg-primary text-primary-foreground' : 'bg-secondary text-muted-foreground'
                    )}
                  >
                    <item.icon className="h-5 w-5" />
                  </span>
                  {active ? <CheckCircle2 className="h-4 w-4 text-brand dark:text-primary" /> : null}
                </span>
                <span className="mt-3 text-[9.5px] font-bold uppercase tracking-[0.14em] text-brand dark:text-primary">{item.tag}</span>
                <span className="text-[13.5px] font-semibold text-foreground">{item.label}</span>
                <span className="mt-0.5 text-[11px] leading-4 text-muted-foreground">{item.description}</span>
              </motion.button>
            );
          })}
        </div>
      </div>

      <div>
        <StepTitle step={2} title="Set it up and start" />
        <div className="mt-3 grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
          <Card>
            <CardHeader title={activeMode.label} description={activeMode.description} icon={<activeMode.icon className="h-4 w-4" />} />
            <CardBody className="space-y-4">
              {mode === 'subject' ? (
                <div className="space-y-3">
                  <div>
                    <p className="label">Subject</p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3" role="group" aria-label="Subject">
                      {subjects.map((subject) => {
                        const Icon = subjectIcon(subject.subjectName);
                        const active = subject.subjectCode === subjectCode;
                        return (
                          <button
                            key={subject.subjectCode}
                            type="button"
                            data-subject={subject.subjectCode}
                            aria-pressed={active}
                            onClick={() => setSubjectCode(active ? '' : subject.subjectCode)}
                            className={cn(
                              'group flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-all hover:-translate-y-0.5',
                              active ? 'border-primary bg-primary/10' : 'border-border bg-surface/40 hover:border-primary/50'
                            )}
                          >
                            <span
                              className={cn(
                                'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-transform group-hover:scale-110',
                                active ? 'bg-primary text-primary-foreground' : 'bg-primary/10 text-brand dark:text-primary'
                              )}
                            >
                              <Icon className="h-4 w-4" />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block text-[12.5px] font-semibold leading-4 text-foreground">{subject.subjectName}</span>
                              <span className="block text-[10.5px] text-muted-foreground">{subject.questionCount} questions</span>
                            </span>
                            {active ? <Check className="h-4 w-4 shrink-0 text-brand dark:text-primary" /> : null}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <details className="rounded-xl border border-border bg-surface/40 px-3.5 py-3">
                    <summary className="cursor-pointer text-[12.5px] font-medium text-foreground">
                      Optional filters — question type &amp; difficulty
                    </summary>
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      <Field label="Question type">
                        <Select value={type} onChange={(e) => setType(e.target.value)}>
                          <option value="">All types</option>
                          {filters.types.map((t) => (
                            <option key={t.value} value={t.value}>{t.value} ({t.count})</option>
                          ))}
                        </Select>
                      </Field>
                      <Field label="Difficulty">
                        <Select value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>
                          <option value="">Any difficulty</option>
                          {filters.difficulties.map((d) => (
                            <option key={d.value} value={d.value}>{d.value} ({d.count})</option>
                          ))}
                        </Select>
                      </Field>
                    </div>
                  </details>
                </div>
              ) : null}

              {mode === 'topic' ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Field label="Subject">
                      <Select value={subjectCode} onChange={(e) => setSubjectCode(e.target.value)}>
                        <option value="">All subjects</option>
                        {subjects.map((subject) => (
                          <option key={subject.subjectCode} value={subject.subjectCode}>{subject.subjectName}</option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Topic">
                      <Select value={topicCode} onChange={(e) => setTopicCode(e.target.value)}>
                        <option value="">Choose a topic…</option>
                        {topics.map((topic) => (
                          <option key={`${topic.subjectCode}::${topic.topicCode}`} value={topic.topicCode}>
                            {topic.topicName} ({topic.questionCount})
                          </option>
                        ))}
                      </Select>
                    </Field>
                  </div>
                  <details className="rounded-xl border border-border bg-surface/40 px-3.5 py-3">
                    <summary className="cursor-pointer text-[12.5px] font-medium text-foreground">
                      Optional filters — question type &amp; difficulty
                    </summary>
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      <Field label="Question type">
                        <Select value={type} onChange={(e) => setType(e.target.value)}>
                          <option value="">All types</option>
                          {filters.types.map((t) => (
                            <option key={t.value} value={t.value}>{t.value}</option>
                          ))}
                        </Select>
                      </Field>
                      <Field label="Difficulty">
                        <Select value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>
                          <option value="">Any difficulty</option>
                          {filters.difficulties.map((d) => (
                            <option key={d.value} value={d.value}>{d.value}</option>
                          ))}
                        </Select>
                      </Field>
                    </div>
                  </details>
                </div>
              ) : null}

              {mode === 'custom' || mode === 'random' ? (
                <div className="space-y-3">
                  {mode === 'random' ? (
                    <p className="text-[12.5px] leading-6 text-muted-foreground">
                      A mixed set of {count} questions from the whole bank. Want a narrower set? Open the optional filters below.
                    </p>
                  ) : null}
                  <details
                    key={mode}
                    open={mode === 'custom'}
                    className="rounded-xl border border-border bg-surface/40 px-3.5 py-3"
                  >
                    <summary className="cursor-pointer text-[12.5px] font-medium text-foreground">
                      {mode === 'custom' ? 'Filters' : 'Optional filters — year, paper, subject, type, marks & more'}
                    </summary>
                    <div className="mt-3 space-y-3">
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <Field label="Year">
                          <Select value={year} onChange={(e) => setYear(e.target.value)}>
                            <option value="">Any year</option>
                            {filters.years.map((y) => (
                              <option key={y} value={y}>{y}</option>
                            ))}
                          </Select>
                        </Field>
                        <Field label="Paper">
                          <Select value={paper} onChange={(e) => setPaper(e.target.value)}>
                            <option value="">Any paper</option>
                            {papersForYear.map((p) => (
                              <option key={`${p.year}-${p.paperCode}`} value={p.paperCode}>
                                {p.year} · {p.paperCode}
                              </option>
                            ))}
                          </Select>
                        </Field>
                        <Field label="Session">
                          <Select value={session} onChange={(e) => setSession(e.target.value)}>
                            <option value="">Any session</option>
                            {sessionsForPaper.map((s) => (
                              <option key={s.sessionNumber} value={s.sessionNumber}>
                                Session {s.sessionNumber} ({s.questionCount})
                              </option>
                            ))}
                          </Select>
                        </Field>
                      </div>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <Field label="Subject">
                          <Select value={subjectCode} onChange={(e) => setSubjectCode(e.target.value)}>
                            <option value="">All subjects</option>
                            {subjects.map((subject) => (
                              <option key={subject.subjectCode} value={subject.subjectCode}>{subject.subjectName}</option>
                            ))}
                          </Select>
                        </Field>
                        <Field label="Topic">
                          <Select value={topicCode} onChange={(e) => setTopicCode(e.target.value)}>
                            <option value="">All topics</option>
                            {topics.map((topic) => (
                              <option key={`${topic.subjectCode}::${topic.topicCode}`} value={topic.topicCode}>
                                {subjectCode ? topic.topicName : `${topic.topicName} · ${topic.subjectName}`}
                              </option>
                            ))}
                          </Select>
                        </Field>
                      </div>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                        <Field label="Type">
                          <Select value={type} onChange={(e) => setType(e.target.value)}>
                            <option value="">All</option>
                            {filters.types.map((t) => (
                              <option key={t.value} value={t.value}>{t.value}</option>
                            ))}
                          </Select>
                        </Field>
                        <Field label="Difficulty">
                          <Select value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>
                            <option value="">Any</option>
                            {filters.difficulties.map((d) => (
                              <option key={d.value} value={d.value}>{d.value}</option>
                            ))}
                          </Select>
                        </Field>
                        <Field label="Marks">
                          <Select value={marks} onChange={(e) => setMarks(e.target.value)}>
                            <option value="">Any</option>
                            {filters.marks.map((m) => (
                              <option key={m.value} value={m.value}>{m.value} mark{m.value === 1 ? '' : 's'}</option>
                            ))}
                          </Select>
                        </Field>
                        <Field label="Section">
                          <Select value={section} onChange={(e) => setSection(e.target.value)}>
                            <option value="">Any</option>
                            {filters.sections.map((s) => (
                              <option key={s.value} value={s.value}>{s.value}</option>
                            ))}
                          </Select>
                        </Field>
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <Checkbox label="Shuffle questions" description="Randomise the order of this set." checked={shuffle} onChange={setShuffle} />
                        <Checkbox
                          label="Only unattempted"
                          description="Exclude questions you have already answered."
                          checked={unattemptedOnly}
                          onChange={setUnattemptedOnly}
                        />
                        <Checkbox
                          label="Exclude mastered"
                          description="Hide questions you have answered correctly before."
                          checked={excludeCorrect}
                          onChange={setExcludeCorrect}
                        />
                      </div>
                    </div>
                  </details>
                </div>
              ) : null}

              {mode === 'pyq' ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <Field label="Year">
                      <Select value={year} onChange={(e) => setYear(e.target.value)}>
                        <option value="">Choose year…</option>
                        {filters.years.map((y) => (
                          <option key={y} value={y}>{y}</option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Paper">
                      <Select value={paper} onChange={(e) => setPaper(e.target.value)}>
                        <option value="">Choose paper…</option>
                        {papersForYear.map((p) => (
                          <option key={`${p.year}-${p.paperCode}`} value={p.paperCode}>{p.paperCode}</option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Session">
                      <Select value={session} onChange={(e) => setSession(e.target.value)}>
                        <option value="">Choose session…</option>
                        {sessionsForPaper.map((s) => (
                          <option key={s.sessionNumber} value={s.sessionNumber}>
                            Session {s.sessionNumber} ({s.questionCount} Qs)
                          </option>
                        ))}
                      </Select>
                    </Field>
                  </div>
                  <p className="text-[12px] text-muted-foreground">Questions keep the original paper order.</p>
                </div>
              ) : null}

              {mode === 'weak' ? (
                <p className="text-[13px] leading-6 text-muted-foreground">
                  Targets topics where your accuracy is below 70% (after 2+ attempts). Solve a few questions in other modes to unlock it.
                </p>
              ) : null}

              {mode === 'revision' ? (
                <div className="space-y-3">
                  <Field label="Revision queue">
                    <Select value={revisionType} onChange={(e) => setRevisionType(e.target.value)}>
                      <option value="incorrect">Mistakes to revise</option>
                      <option value="bookmarked">Bookmarked questions</option>
                      <option value="skipped">Skipped questions</option>
                      <option value="all">Everything queued</option>
                    </Select>
                  </Field>
                  <p className="text-[12px] text-muted-foreground">Mistakes leave the queue once you answer them correctly.</p>
                </div>
              ) : null}

              {/* Count */}
              {mode !== 'pyq' ? (
                <div>
                  <p className="label">Number of questions</p>
                  <div className="flex flex-wrap gap-1.5">
                    {COUNTS.map((value) => (
                      <button
                        key={value}
                        onClick={() => setCount(value)}
                        className={cn(
                          'rounded-lg border px-3 py-1.5 text-[12px] font-semibold transition-colors',
                          count === value
                            ? 'border-primary bg-primary text-primary-foreground'
                            : 'border-border bg-surface/60 text-muted-foreground hover:border-primary/40 hover:text-foreground'
                        )}
                      >
                        {value}
                      </button>
                    ))}
                    <div className="flex items-center gap-1.5">
                      <Input
                        type="number"
                        min={1}
                        max={65}
                        value={count}
                        onChange={(e) => setCount(Math.min(65, Math.max(1, Number(e.target.value) || 1)))}
                        className="h-9 w-20 text-center"
                        aria-label="Custom question count"
                      />
                      <span className="text-[11px] text-muted-foreground">max 65</span>
                    </div>
                  </div>
                </div>
              ) : null}

            </CardBody>
          </Card>

          {/* Your set */}
          <aside className="card relative overflow-hidden p-5 lg:sticky lg:top-20">
            <div className="glow-orb -right-12 -top-12 h-36 w-36 bg-primary/20" aria-hidden />
            <p className="relative text-[10.5px] font-bold uppercase tracking-[0.16em] text-brand dark:text-primary">Your set</p>
            <div className="relative mt-2 flex items-end gap-2">
              <motion.span
                key={setSize}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                className="font-display text-5xl font-extrabold leading-none text-foreground"
              >
                {mode === 'weak' || mode === 'revision' ? count : setSize}
              </motion.span>
              <span className="pb-1 text-[12px] text-muted-foreground">
                {mode === 'weak' || mode === 'revision' ? 'questions at most' : 'questions'}
              </span>
            </div>
            <ul className="relative mt-4 space-y-2.5 border-t border-border pt-4 text-[12.5px] text-muted-foreground">
              <SummaryRow icon={activeMode.icon} label="Mode" value={activeMode.label} />
              {(mode === 'subject' || mode === 'topic') && (topicName && mode === 'topic' ? topicName : subjectName) ? (
                <SummaryRow
                  icon={BookOpen}
                  label={mode === 'topic' && topicName ? 'Topic' : 'Subject'}
                  value={mode === 'topic' && topicName ? topicName : subjectName!}
                />
              ) : null}
              <SummaryRow icon={Clock} label="Time needed" value={`about ${Math.max(1, Math.round((mode === 'weak' || mode === 'revision' ? count : setSize) * 2.5))} min`} />
              {preview !== null ? (
                <SummaryRow icon={Hash} label="Matching" value={previewLoading ? 'Counting…' : formatNumber(preview)} />
              ) : null}
            </ul>

            <div className="relative mt-4 space-y-3">
              {startError ? <InlineNotice tone="danger" title="Could not start">{startError}</InlineNotice> : null}
              {emptyReason ? <InlineNotice tone="warning" title="Nothing to practise here">{emptyReason}</InlineNotice> : null}
              <Button
                size="lg"
                className="w-full"
                onClick={() => void start()}
                loading={starting}
                leftIcon={starting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                data-testid="start-practice"
              >
                Start practice
              </Button>
              <p className="flex items-start gap-1.5 text-[11px] leading-4 text-muted-foreground">
                <Sparkles className="mt-0.5 h-3 w-3 shrink-0 text-brand dark:text-primary" />
                Answer a question and similar flash cards appear under it.
              </p>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}

function StepTitle({ step, title }: { step: number; title: string }) {
  return (
    <h2 className="flex items-center gap-2.5 font-display text-lg font-bold text-foreground">
      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-primary text-[13px] font-bold text-primary-foreground">{step}</span>
      {title}
    </h2>
  );
}

function SummaryRow({ icon: Icon, label, value }: { icon: typeof Target; label: string; value: string }) {
  return (
    <li className="flex items-start gap-2.5">
      <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand dark:text-primary" />
      <span className="shrink-0">{label}</span>
      <span className="ml-auto min-w-0 text-right font-semibold text-foreground">{value}</span>
    </li>
  );
}
