import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Filter,
  Grid3x3,
  Loader2,
  Play,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  X
} from 'lucide-react';
import { api, buildQuery, getErrorMessage } from '../lib/api';
import type {
  Catalog,
  FiltersResponse,
  PracticeStartResponse,
  Question,
  QuestionDetailResponse,
  QuestionListResponse,
  StatelessAnswerResponse
} from '../lib/types';
import { formatNumber, relativeTime } from '../lib/format';
import { PageHeader } from '../components/ui/PageHeader';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Field, Input, Select } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import { ErrorState, EmptyState, InlineNotice, Skeleton } from '../components/ui/Feedback';
import { QuestionRenderer, SolutionPanel } from '../components/QuestionRenderer';
import { AnswerInput, isAnswerEmpty, type AnswerValue } from '../components/AnswerInput';
import { BookmarkButton } from '../components/BookmarkButton';
import { cn } from '../utils/cn';
import { PracticeSession } from './practice/PracticeSession';

const PAGE_SIZE = 25;

const SORTS = [
  { value: 'order', label: 'Paper order (newest first)' },
  { value: 'year_asc', label: 'Oldest first' },
  { value: 'difficulty', label: 'Difficulty (easy → hard)' },
  { value: 'recent', label: 'Recently imported' }
];

export default function PyqExplorer() {
  const [params, setParams] = useSearchParams();

  const [filters, setFilters] = useState<FiltersResponse | null>(null);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [metaLoading, setMetaLoading] = useState(true);
  const [metaError, setMetaError] = useState<string | null>(null);

  const [year, setYear] = useState(params.get('year') ?? '');
  const [paper, setPaper] = useState(params.get('paper') ?? '');
  const [session, setSession] = useState(params.get('session') ?? '');
  const [subject, setSubject] = useState(params.get('subject') ?? '');
  const [topic, setTopic] = useState(params.get('topic') ?? '');
  const [type, setType] = useState(params.get('type') ?? '');
  const [difficulty, setDifficulty] = useState(params.get('difficulty') ?? '');
  const [marks, setMarks] = useState(params.get('marks') ?? '');
  const [section, setSection] = useState(params.get('section') ?? '');
  const [attempted, setAttempted] = useState(params.get('attempted') ?? '');
  const [status, setStatus] = useState(params.get('status') ?? '');
  const [bookmarked, setBookmarked] = useState(params.get('bookmarked') === 'true');
  const [sort, setSort] = useState(params.get('sort') ?? 'order');
  const [searchInput, setSearchInput] = useState(params.get('query') ?? '');
  const [query, setQuery] = useState(params.get('query') ?? '');
  const [page, setPage] = useState(Number(params.get('page') ?? '1') || 1);
  const [showFilters, setShowFilters] = useState(false);

  const [questions, setQuestions] = useState<Question[]>([]);
  const [total, setTotal] = useState(0);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(params.get('questionId'));
  const [detail, setDetail] = useState<QuestionDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailRetry] = useState(0);

  const [attemptAnswer, setAttemptAnswer] = useState<AnswerValue>(null);
  const [attemptResult, setAttemptResult] = useState<StatelessAnswerResponse | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [browseOpen, setBrowseOpen] = useState(false);
  const [paletteQuestions, setPaletteQuestions] = useState<Question[]>([]);
  const [paletteLoading, setPaletteLoading] = useState(false);
  const [jumpValue, setJumpValue] = useState('');

  const [inlineSession, setInlineSession] = useState<PracticeStartResponse | null>(null);
  const [startingSingle, setStartingSingle] = useState(false);

  const loadMeta = useCallback(async () => {
    setMetaLoading(true);
    setMetaError(null);
    try {
      const [filtersData, catalogData] = await Promise.all([
        api.get<FiltersResponse>('/questions/filters'),
        api.get<Catalog>('/catalog')
      ]);
      setFilters(filtersData);
      setCatalog(catalogData);
    } catch (error) {
      setMetaError(getErrorMessage(error, 'Could not load the question bank structure.'));
    } finally {
      setMetaLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMeta();
  }, [loadMeta]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQuery(searchInput.trim());
      setPage(1);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // Keep the URL in sync so links and refreshes preserve the explorer state.
  useEffect(() => {
    const next: Record<string, string> = {};
    if (year) next.year = year;
    if (paper) next.paper = paper;
    if (session) next.session = session;
    if (subject) next.subject = subject;
    if (topic) next.topic = topic;
    if (type) next.type = type;
    if (difficulty) next.difficulty = difficulty;
    if (marks) next.marks = marks;
    if (section) next.section = section;
    if (attempted) next.attempted = attempted;
    if (status) next.status = status;
    if (bookmarked) next.bookmarked = 'true';
    if (sort !== 'order') next.sort = sort;
    if (query) next.query = query;
    if (page > 1) next.page = String(page);
    if (selectedId) next.questionId = selectedId;
    setParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [year, paper, session, subject, topic, type, difficulty, marks, section, attempted, status, bookmarked, sort, query, page, selectedId]);

  const buildQuestionQuery = useCallback(
    (limit: number, offset: number) =>
      buildQuery({
        year: year || undefined,
        paper: paper || undefined,
        session: session || undefined,
        subject: subject || undefined,
        topic: topic || undefined,
        type: type || undefined,
        difficulty: difficulty || undefined,
        marks: marks || undefined,
        section: section || undefined,
        attempted: attempted || undefined,
        status: status || undefined,
        bookmarked: bookmarked ? 'true' : undefined,
        query: query || undefined,
        sort,
        limit,
        offset
      }),
    [year, paper, session, subject, topic, type, difficulty, marks, section, attempted, status, bookmarked, query, sort]
  );

  const loadQuestions = useCallback(async () => {
    setListLoading(true);
    setListError(null);
    try {
      const data = await api.get<QuestionListResponse>(`/questions${buildQuestionQuery(PAGE_SIZE, (page - 1) * PAGE_SIZE)}`);
      setQuestions(data.questions);
      setTotal(data.total);
    } catch (error) {
      setListError(getErrorMessage(error, 'Could not load questions.'));
    } finally {
      setListLoading(false);
    }
  }, [buildQuestionQuery, page]);

  useEffect(() => {
    void loadQuestions();
  }, [loadQuestions]);

  // Initial deep-link to a specific question.
  useEffect(() => {
    const initial = params.get('questionId');
    if (initial) setSelectedId(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    setDetailError(null);
    setAttemptAnswer(null);
    setAttemptResult(null);
    setCheckError(null);
    api
      .get<QuestionDetailResponse>(`/questions/${selectedId}`)
      .then((data) => {
        if (!cancelled) setDetail(data);
      })
      .catch((error) => {
        if (!cancelled) setDetailError(getErrorMessage(error, 'Could not load this question.'));
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId, detailRetry]);

  const topics = useMemo(() => {
    if (!catalog) return [];
    return subject ? catalog.topics.filter((t) => t.subjectCode === subject) : catalog.topics;
  }, [catalog, subject]);

  const yearsWithCounts = useMemo(() => {
    if (!filters) return [];
    return filters.years.map((y) => {
      const papers = filters.papers.filter((p) => p.year === y);
      const count = papers.reduce((sum, p) => sum + p.sessions.reduce((sSum, s) => sSum + s.questionCount, 0), 0);
      return { year: y, papers, count };
    });
  }, [filters]);

  const clearFilters = () => {
    setYear('');
    setPaper('');
    setSession('');
    setSubject('');
    setTopic('');
    setType('');
    setDifficulty('');
    setMarks('');
    setSection('');
    setAttempted('');
    setStatus('');
    setBookmarked(false);
    setSearchInput('');
    setQuery('');
    setSort('order');
    setPage(1);
  };

  const activeFilterCount = [year, paper, session, subject, topic, type, difficulty, marks, section, attempted, status].filter(Boolean).length + (bookmarked ? 1 : 0);

  const openPalette = async () => {
    setPaletteOpen(true);
    setPaletteLoading(true);
    try {
      const data = await api.get<QuestionListResponse>(`/questions${buildQuestionQuery(100, 0)}`);
      setPaletteQuestions(data.questions);
    } catch {
      setPaletteQuestions(questions);
    } finally {
      setPaletteLoading(false);
    }
  };

  const paletteList = paletteQuestions.length > 0 ? paletteQuestions : questions;
  const selectedIndex = selectedId ? paletteList.findIndex((q) => q.id === selectedId) : -1;

  const selectQuestion = (id: string) => {
    setSelectedId(id);
    setPaletteOpen(false);
  };

  const goRelative = (direction: -1 | 1) => {
    if (selectedIndex === -1) {
      if (paletteList.length > 0) selectQuestion(paletteList[0].id);
      return;
    }
    const nextIndex = selectedIndex + direction;
    if (nextIndex >= 0 && nextIndex < paletteList.length) {
      selectQuestion(paletteList[nextIndex].id);
    }
  };

  const checkAnswer = async () => {
    if (!detail) return;
    if (isAnswerEmpty(attemptAnswer)) {
      setCheckError('Choose an option or enter a value first.');
      return;
    }
    setChecking(true);
    setCheckError(null);
    try {
      const result = await api.post<StatelessAnswerResponse>(`/questions/${detail.id}/answer`, { answer: attemptAnswer });
      setAttemptResult(result);
    } catch (error) {
      setCheckError(getErrorMessage(error, 'Could not grade this answer.'));
    } finally {
      setChecking(false);
    }
  };

  const startSinglePractice = async () => {
    if (!detail) return;
    setStartingSingle(true);
    try {
      const data = await api.post<PracticeStartResponse>('/practice/start', {
        mode: 'custom',
        filters: { questionId: [detail.id], count: 1, shuffle: false }
      });
      if (data.questions.length > 0) {
        setInlineSession(data);
        setSelectedId(null);
      }
    } catch {
      setStartingSingle(false);
    } finally {
      setStartingSingle(false);
    }
  };

  if (inlineSession) {
    return (
      <PracticeSession
        questions={inlineSession.questions}
        sessionId={inlineSession.sessionId}
        mode="custom"
        onExit={() => setInlineSession(null)}
        onRestart={() => setInlineSession(null)}
      />
    );
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const sessionLabel = year && paper && session ? `${year} · ${paper} · Session ${session}` : null;

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow={<><BookOpen className="h-3.5 w-3.5" /> Previous-year questions</>}
        title="PYQ Explorer"
        description="Search, filter and self-test every GATE CS previous-year question, with official answers and explanations."
        actions={
          sessionLabel ? (
            <a href={`/app/practice?mode=pyq&year=${year}&paper=${encodeURIComponent(paper)}&session=${session}`}>
              <Button size="sm" leftIcon={<Play className="h-4 w-4" />}>Practice this paper</Button>
            </a>
          ) : undefined
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[250px_minmax(0,1fr)]">
        {/* Hierarchy — collapsible on small screens, sticky sidebar on desktop */}
        <aside className="space-y-3">
          <button
            type="button"
            onClick={() => setBrowseOpen((v) => !v)}
            aria-expanded={browseOpen}
            className="card flex w-full items-center justify-between px-4 py-3 text-left lg:hidden"
            data-testid="pyq-browse-toggle"
          >
            <span className="flex items-center gap-2 text-[13px] font-semibold text-foreground">
              <BookOpen className="h-4 w-4 text-brand dark:text-primary" />
              Browse by year, paper &amp; subject
            </span>
            <ChevronDown className={cn('h-4 w-4 text-muted-foreground transition-transform', !browseOpen && '-rotate-90')} />
          </button>
          <div className={cn('space-y-3 lg:sticky lg:top-20 lg:block', browseOpen ? 'block' : 'hidden')}>
          <div className="card p-3">
            <div className="flex items-center justify-between px-1 pb-2">
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">Papers</p>
              <span className="text-[10px] font-medium text-muted-foreground">CS</span>
            </div>
            {metaLoading ? (
              <div className="space-y-2 p-1">
                {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-9 w-full" />)}
              </div>
            ) : (
              <div className="max-h-[52vh] space-y-1 overflow-y-auto pr-1">
                <button
                  onClick={() => { setYear(''); setPaper(''); setSession(''); setPage(1); }}
                  className={cn(
                    'flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[12.5px] font-medium transition-colors',
                    !year ? 'bg-primary/12 text-foreground' : 'text-muted-foreground hover:bg-secondary/70 hover:text-foreground'
                  )}
                >
                  All years
                  <span className="text-[10px] tabular-nums">{filters ? formatNumber(filters.totalQuestions) : ''}</span>
                </button>
                {yearsWithCounts.map(({ year: y, papers, count }) => {
                  const expanded = year === String(y);
                  return (
                    <div key={y}>
                      <button
                        onClick={() => {
                          if (expanded) {
                            setYear('');
                            setPaper('');
                            setSession('');
                          } else {
                            setYear(String(y));
                            setPaper('');
                            setSession('');
                          }
                          setPage(1);
                        }}
                        className={cn(
                          'flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[12.5px] font-medium transition-colors',
                          expanded ? 'bg-primary/12 text-foreground' : 'text-muted-foreground hover:bg-secondary/70 hover:text-foreground'
                        )}
                      >
                        <span className="flex items-center gap-1.5">
                          <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', !expanded && '-rotate-90')} />
                          {y}
                        </span>
                        <span className="text-[10px] tabular-nums">{count}</span>
                      </button>
                      {expanded ? (
                        <div className="ml-4 mt-0.5 space-y-0.5 border-l border-border pl-2">
                          {papers.map((p) => (
                            <div key={p.paperCode}>
                              <button
                                onClick={() => { setPaper(p.paperCode); setSession(''); setPage(1); }}
                                className={cn(
                                  'w-full rounded-md px-2 py-1.5 text-left text-[11.5px] font-medium transition-colors',
                                  paper === p.paperCode ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground'
                                )}
                              >
                                {p.paperCode}
                              </button>
                              <div className="ml-2 space-y-0.5">
                                {p.sessions.map((s) => (
                                  <button
                                    key={s.sessionNumber}
                                    onClick={() => {
                                      setPaper(p.paperCode);
                                      setSession(String(s.sessionNumber));
                                      setPage(1);
                                    }}
                                    className={cn(
                                      'flex w-full items-center justify-between rounded-md px-2 py-1 text-left text-[11px] transition-colors',
                                      paper === p.paperCode && session === String(s.sessionNumber)
                                        ? 'bg-primary/12 text-brand dark:text-primary'
                                        : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground'
                                    )}
                                  >
                                    <span>Session {s.sessionNumber}</span>
                                    <span className="tabular-nums">{s.questionCount}</span>
                                  </button>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          </div>
        </aside>

        {/* Main */}
        <div className="min-w-0 space-y-3">
          <div className="card p-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search question text, subject or topic…"
                  className="pl-9 pr-9"
                  aria-label="Search questions"
                />
                {searchInput ? (
                  <button
                    onClick={() => setSearchInput('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
                    aria-label="Clear search"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                ) : null}
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant={showFilters || activeFilterCount > 0 ? 'subtle' : 'outline'}
                  size="md"
                  leftIcon={<SlidersHorizontal className="h-4 w-4" />}
                  onClick={() => setShowFilters((v) => !v)}
                  className="shrink-0"
                >
                  Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
                </Button>
                <Select value={sort} onChange={(e) => { setSort(e.target.value); setPage(1); }} className="w-auto min-w-[150px]" aria-label="Sort questions">
                  {SORTS.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </Select>
              </div>
            </div>

            {showFilters ? (
              <div className="mt-3 space-y-3 border-t border-border pt-3">
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                  <Field label="Subject">
                    <Select value={subject} onChange={(e) => { setSubject(e.target.value); setTopic(''); setPage(1); }}>
                      <option value="">All subjects</option>
                      {(catalog?.subjects ?? []).map((s) => (
                        <option key={s.subjectCode} value={s.subjectCode}>{s.subjectName}</option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Topic">
                    <Select value={topic} onChange={(e) => { setTopic(e.target.value); setPage(1); }}>
                      <option value="">All topics</option>
                      {topics.map((t) => (
                        <option key={`${t.subjectCode}::${t.topicCode}`} value={t.topicCode}>
                          {subject ? t.topicName : `${t.topicName} · ${t.subjectName}`}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Type">
                    <Select value={type} onChange={(e) => { setType(e.target.value); setPage(1); }}>
                      <option value="">All types</option>
                      {filters?.types.map((t) => (
                        <option key={t.value} value={t.value}>{t.value} ({t.count})</option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Difficulty">
                    <Select value={difficulty} onChange={(e) => { setDifficulty(e.target.value); setPage(1); }}>
                      <option value="">Any difficulty</option>
                      {filters?.difficulties.map((d) => (
                        <option key={d.value} value={d.value}>{d.value} ({d.count})</option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Marks">
                    <Select value={marks} onChange={(e) => { setMarks(e.target.value); setPage(1); }}>
                      <option value="">Any marks</option>
                      {filters?.marks.map((m) => (
                        <option key={m.value} value={m.value}>{m.value} mark{m.value === 1 ? '' : 's'} ({m.count})</option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Section">
                    <Select value={section} onChange={(e) => { setSection(e.target.value); setPage(1); }}>
                      <option value="">Any section</option>
                      {filters?.sections.map((s) => (
                        <option key={s.value} value={s.value}>{s.value} ({s.count})</option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Your history">
                    <Select value={attempted} onChange={(e) => { setAttempted(e.target.value); setStatus(''); setPage(1); }}>
                      <option value="">Any question</option>
                      <option value="unattempted">Not attempted</option>
                      <option value="attempted">Attempted</option>
                    </Select>
                  </Field>
                  <Field label="Last result">
                    <Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
                      <option value="">Any result</option>
                      <option value="correct">Correct</option>
                      <option value="incorrect">Incorrect</option>
                    </Select>
                  </Field>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-[12px] text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={bookmarked}
                      onChange={(e) => { setBookmarked(e.target.checked); setPage(1); }}
                      className="h-4 w-4 rounded border-input accent-[hsl(var(--primary))]"
                    />
                    Only bookmarked questions
                  </label>
                  <Button variant="ghost" size="sm" leftIcon={<RotateCcw className="h-3.5 w-3.5" />} onClick={clearFilters}>
                    Clear all filters
                  </Button>
                </div>
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 px-1" role="group" aria-label="Quick filters">
            {[
              { label: 'All', active: !attempted && !status && !bookmarked, set: () => { setAttempted(''); setStatus(''); setBookmarked(false); } },
              { label: 'Not attempted', active: attempted === 'unattempted', set: () => { setAttempted('unattempted'); setStatus(''); setBookmarked(false); } },
              { label: 'Got wrong', active: status === 'incorrect', set: () => { setAttempted(''); setStatus('incorrect'); setBookmarked(false); } },
              { label: 'Bookmarked', active: bookmarked, set: () => { setAttempted(''); setStatus(''); setBookmarked(true); } }
            ].map((chip) => (
              <button
                key={chip.label}
                type="button"
                aria-pressed={chip.active}
                onClick={() => { chip.set(); setPage(1); }}
                className={cn(
                  'rounded-full border px-3 py-1 text-[12px] font-medium transition-colors',
                  chip.active ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-surface/60 text-muted-foreground hover:border-primary/40 hover:text-foreground'
                )}
              >
                {chip.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <p className="text-[12px] text-muted-foreground">
              {listLoading ? 'Loading questions…' : <><span className="font-semibold text-foreground">{formatNumber(total)}</span> questions match</>}
              {sessionLabel ? <span> · {sessionLabel}</span> : null}
            </p>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => void openPalette()} leftIcon={<Grid3x3 className="h-3.5 w-3.5" />}>
                Palette
              </Button>
              <Button variant="ghost" size="sm" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} leftIcon={<ChevronLeft className="h-3.5 w-3.5" />}>
                Prev
              </Button>
              <span className="text-[11px] tabular-nums text-muted-foreground">Page {page} / {totalPages}</span>
              <Button variant="ghost" size="sm" disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))} rightIcon={<ChevronRight className="h-3.5 w-3.5" />}>
                Next
              </Button>
            </div>
          </div>

          {listError ? (
            <div className="card"><ErrorState message={listError} onRetry={() => void loadQuestions()} /></div>
          ) : listLoading ? (
            <div className="space-y-2.5">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="card p-4">
                  <Skeleton className="h-3.5 w-40" />
                  <Skeleton className="mt-3 h-4 w-full" />
                  <Skeleton className="mt-2 h-4 w-4/5" />
                </div>
              ))}
            </div>
          ) : questions.length === 0 ? (
            <div className="card">
              <EmptyState
                icon={<Filter className="h-6 w-6" />}
                title="No questions match"
                description="Try a different year, remove a filter, or clear your search."
                action={<Button variant="outline" onClick={clearFilters}>Clear filters</Button>}
              />
            </div>
          ) : (
            <div className="space-y-2.5">
              {questions.map((question, index) => {
                const state = question.userState;
                const number = (page - 1) * PAGE_SIZE + index + 1;
                return (
                  <button
                    key={question.id}
                    onClick={() => setSelectedId(question.id)}
                    className={cn(
                      'card w-full p-3.5 text-left transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-glow',
                      selectedId === question.id && 'border-primary/50 shadow-glow'
                    )}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-3">
                        <span className="mt-0.5 flex h-9 w-9 shrink-0 flex-col items-center justify-center rounded-lg border border-border bg-surface text-[10px] font-bold leading-none text-muted-foreground">
                          <span className="text-[9px] opacity-70">#{number}</span>
                          <span className="mt-0.5">Q{question.questionNumber}</span>
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] text-muted-foreground">
                            <span className="font-semibold text-foreground">
                              {question.session?.paper?.exam?.year} · {question.session?.paper?.paperCode} · S{question.session?.sessionNumber}
                            </span>
                            <Badge tone="info">{question.type}</Badge>
                            <Badge tone="neutral">{question.marks}m</Badge>
                            <Badge tone={question.difficulty === 'Easy' ? 'success' : question.difficulty === 'Medium' ? 'warning' : 'danger'}>
                              {question.difficulty}
                            </Badge>
                            {state?.attempted ? (
                              <Badge tone={state.lastIsCorrect ? 'success' : 'danger'}>
                                {state.lastIsCorrect ? 'Correct before' : 'Incorrect before'}
                              </Badge>
                            ) : null}
                            {state?.bookmarked ? <Badge tone="brand">Saved</Badge> : null}
                            {state?.inMistakeBook && !state.mistakeRevisedAt ? <Badge tone="warning">Mistake</Badge> : null}
                          </div>
                          <p className="mt-1.5 line-clamp-2 text-[13px] leading-6 text-foreground">
                            {question.questionText.replace(/\s+/g, ' ').slice(0, 220)}
                          </p>
                          <p className="mt-1 truncate text-[10.5px] text-muted-foreground">
                            {question.subject?.subjectName} · {question.topic?.topicName}
                          </p>
                        </div>
                      </div>
                      <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-muted-foreground" />
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {totalPages > 1 ? (
            <div className="flex items-center justify-center gap-1.5 pt-1">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(1)}>First</Button>
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} leftIcon={<ChevronLeft className="h-3.5 w-3.5" />}>Prev</Button>
              <span className="px-2 text-[12px] tabular-nums text-muted-foreground">{page} / {totalPages}</span>
              <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)} rightIcon={<ChevronRight className="h-3.5 w-3.5" />}>Next</Button>
              <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage(totalPages)}>Last</Button>
            </div>
          ) : null}
        </div>
      </div>

      {/* Detail drawer */}
      <AnimatePresence>
        {selectedId ? (
          <div className="fixed inset-0 z-[70]">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-black/60 backdrop-blur-sm"
              onClick={() => setSelectedId(null)}
            />
            <motion.aside
              initial={{ x: 60, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: 60, opacity: 0 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="absolute inset-y-0 right-0 flex w-full max-w-xl flex-col border-l border-border bg-card shadow-2xl"
              role="dialog"
              aria-label="Question detail"
            >
              <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
                <div className="flex items-center gap-1.5">
                  <Button variant="ghost" size="sm" onClick={() => goRelative(-1)} disabled={selectedIndex <= 0} leftIcon={<ArrowLeft className="h-4 w-4" />}>
                    Prev
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => goRelative(1)} disabled={selectedIndex === -1 || selectedIndex >= paletteList.length - 1} rightIcon={<ArrowRight className="h-4 w-4" />}>
                    Next
                  </Button>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button variant="ghost" size="sm" onClick={() => void openPalette()} leftIcon={<Grid3x3 className="h-3.5 w-3.5" />}>Palette</Button>
                  <button
                    onClick={() => setSelectedId(null)}
                    className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                    aria-label="Close question"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
                {detailLoading ? (
                  <div className="space-y-3">
                    <Skeleton className="h-4 w-48" />
                    <Skeleton className="h-5 w-full" />
                    <Skeleton className="h-5 w-5/6" />
                    <Skeleton className="h-28 w-full" />
                    <Skeleton className="h-12 w-full" />
                  </div>
                ) : detailError ? (
                  <ErrorState message={detailError} onRetry={() => setSelectedId(selectedId)} />
                ) : detail ? (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <BookmarkButton questionId={detail.id} initialState={detail.userState} />
                        {detail.userState?.inMistakeBook ? (
                          <Badge tone={detail.userState.mistakeRevisedAt ? 'success' : 'warning'}>
                            {detail.userState.mistakeRevisedAt ? 'Mistake revised' : `Mistake ×${detail.userState.mistakeWrongCount ?? 1}`}
                          </Badge>
                        ) : null}
                      </div>
                      <a href={`/app/tutor?questionId=${detail.id}`}>
                        <Button variant="ghost" size="sm" leftIcon={<Sparkles className="h-3.5 w-3.5" />}>Ask tutor</Button>
                      </a>
                    </div>

                    <QuestionRenderer question={detail} readOnly showBookmark={false} />

                    {/* Self-test */}
                    <div className="rounded-xl border border-border bg-surface/50 p-3.5">
                      <div className="mb-2 flex items-center justify-between">
                        <p className="text-[12px] font-semibold text-foreground">Try it yourself</p>
                        {attemptResult ? (
                          <Badge tone={attemptResult.isCorrect ? 'success' : attemptResult.mta ? 'warning' : 'danger'}>
                            {attemptResult.mta ? 'Marks to all' : attemptResult.isCorrect ? 'Correct' : 'Incorrect'}
                          </Badge>
                        ) : (
                          <span className="text-[10.5px] text-muted-foreground">Self-check · not saved to progress</span>
                        )}
                      </div>
                      <AnswerInput
                        type={detail.type}
                        options={detail.options}
                        value={attemptAnswer}
                        onChange={setAttemptAnswer}
                        correctAnswers={attemptResult?.correctAnswers}
                        revealResult={Boolean(attemptResult)}
                        disabled={Boolean(attemptResult)}
                      />
                      {checkError ? <p className="mt-2 text-[11px] font-medium text-destructive">{checkError}</p> : null}
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        {attemptResult ? (
                          <>
                            <Button
                              variant="outline"
                              size="sm"
                              leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
                              onClick={() => {
                                setAttemptResult(null);
                                setAttemptAnswer(null);
                              }}
                            >
                              Try again
                            </Button>
                            <Button size="sm" loading={startingSingle} leftIcon={<Play className="h-3.5 w-3.5" />} onClick={() => void startSinglePractice()}>
                              Practice for XP
                            </Button>
                          </>
                        ) : (
                          <Button size="sm" loading={checking} onClick={() => void checkAnswer()}>Check answer</Button>
                        )}
                      </div>
                      {attemptResult ? (
                        <SolutionPanel
                          className="mt-3"
                          correctAnswers={attemptResult.correctAnswers}
                          acceptedAnswers={attemptResult.acceptedAnswers}
                          mta={attemptResult.mta}
                          verificationStatus={attemptResult.verificationStatus}
                          verificationNote={attemptResult.verificationNote}
                          explanation={attemptResult.explanation}
                          whyOthersAreWrong={attemptResult.whyOthersAreWrong}
                          userAnswer={Array.isArray(attemptAnswer) ? attemptAnswer : attemptAnswer ? [attemptAnswer] : []}
                          isCorrect={attemptResult.isCorrect}
                          marksObtained={attemptResult.marksObtained}
                        />
                      ) : null}
                    </div>

                    {detail.userState?.lastAttemptAt ? (
                      <p className="text-[11px] text-muted-foreground">
                        Last attempted {relativeTime(detail.userState.lastAttemptAt)} ·{' '}
                        {detail.userState.correctAttempts}/{detail.userState.attempts} attempts correct
                      </p>
                    ) : null}

                    {detail.related.length > 0 ? (
                      <div>
                        <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Related questions</p>
                        <div className="space-y-1.5">
                          {detail.related.map((related) => (
                            <button
                              key={related.id}
                              onClick={() => selectQuestion(related.id)}
                              className="flex w-full items-center justify-between gap-2 rounded-lg border border-border bg-surface/50 px-3 py-2 text-left text-[12px] transition-colors hover:border-primary/40"
                            >
                              <span className="truncate text-foreground">
                                Q{related.questionNumber} · {related.session?.paper?.exam?.year} {related.session?.paper?.paperCode} · {related.questionText.replace(/\s+/g, ' ').slice(0, 80)}
                              </span>
                              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </motion.aside>
          </div>
        ) : null}
      </AnimatePresence>

      {/* Palette */}
      <Modal
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        title="Question palette"
        description="Jump straight to any question in the current selection."
        size="lg"
      >
        <div className="space-y-3">
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Jump to question number" className="max-w-[220px]">
              <Input
                value={jumpValue}
                onChange={(e) => setJumpValue(e.target.value.replace(/[^0-9]/g, ''))}
                placeholder="e.g. 42"
                inputMode="numeric"
              />
            </Field>
            <Button
              variant="outline"
              onClick={() => {
                const number = Number(jumpValue);
                if (!number) return;
                const match = paletteList.find((q) => q.questionNumber === number);
                if (match) selectQuestion(match.id);
              }}
              disabled={!jumpValue}
            >
              Jump
            </Button>
            <p className="pb-2.5 text-[11px] text-muted-foreground">
              {paletteList.length > 0 ? `${paletteList.length} questions loaded` : 'Open a filtered list first'}
            </p>
          </div>

          {paletteLoading ? (
            <div className="grid grid-cols-8 gap-1.5">
              {Array.from({ length: 32 }).map((_, i) => <Skeleton key={i} className="h-8 w-full" />)}
            </div>
          ) : paletteList.length === 0 ? (
            <EmptyState title="No questions to show" description="Adjust your filters and open the palette again." />
          ) : (
            <div className="max-h-[52vh] space-y-3 overflow-y-auto pr-1">
              {Object.entries(
                paletteList.reduce<Record<string, Question[]>>((groups, question) => {
                  const key = `${question.session?.paper?.exam?.year ?? '—'} · ${question.session?.paper?.paperCode ?? '—'} · S${question.session?.sessionNumber ?? '—'}`;
                  (groups[key] ??= []).push(question);
                  return groups;
                }, {})
              ).map(([label, group]) => (
                <div key={label}>
                  <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{label}</p>
                  <div className="grid grid-cols-8 gap-1.5 sm:grid-cols-10">
                    {group.map((question) => {
                      const state = question.userState;
                      const isSelected = question.id === selectedId;
                      return (
                        <button
                          key={question.id}
                          onClick={() => selectQuestion(question.id)}
                          title={`Q${question.questionNumber} · ${question.type} · ${question.marks}m`}
                          className={cn(
                            'flex h-8 items-center justify-center rounded-md border text-[11px] font-semibold transition-colors',
                            isSelected
                              ? 'border-primary bg-primary text-primary-foreground'
                              : state?.attempted
                                ? state.lastIsCorrect
                                  ? 'border-success/40 bg-success/12 text-success'
                                  : 'border-destructive/40 bg-destructive/12 text-destructive'
                                : state?.bookmarked
                                  ? 'border-primary/40 bg-primary/10 text-brand dark:text-primary'
                                  : 'border-border bg-surface text-muted-foreground hover:border-primary/40 hover:text-foreground'
                          )}
                        >
                          {question.questionNumber}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 border-t border-border pt-3 text-[10.5px] text-muted-foreground">
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-success/40" /> Correct before</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-destructive/40" /> Incorrect before</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-primary/40" /> Bookmarked</span>
            <span className="ml-auto">Palette loads the first 100 matches.</span>
          </div>
        </div>
      </Modal>

      {metaError ? (
        <div className="fixed bottom-4 left-1/2 z-[65] w-[92%] max-w-md -translate-x-1/2">
          <InlineNotice tone="danger" title="Question bank metadata unavailable">{metaError}</InlineNotice>
        </div>
      ) : null}

      {metaLoading ? (
        <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading bank structure…
        </div>
      ) : null}
    </div>
  );
}
