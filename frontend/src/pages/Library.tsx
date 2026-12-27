import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  Bookmark,
  Check,
  CheckCircle2,
  FolderOpen,
  Loader2,
  PenLine,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X
} from 'lucide-react';
import { api, getErrorMessage } from '../lib/api';
import type {
  BookmarkItem,
  BookmarksResponse,
  Catalog,
  MistakeItem,
  MistakesResponse,
  NoteItem,
  PracticeStartResponse,
  Question
} from '../lib/types';
import { formatDateTime, relativeTime } from '../lib/format';
import { PageHeader } from '../components/ui/PageHeader';
import { Card, CardBody, CardHeader } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Field, Input, Select, Textarea } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import { Tabs } from '../components/ui/Tabs';
import { EmptyState, ErrorState, PageSkeleton } from '../components/ui/Feedback';
import { MathText } from '../components/MathText';
import { PracticeSession } from './practice/PracticeSession';
import { PyqQuestion } from './pyq/PyqQuestion';
import { useQuestionPatches } from './pyq/questionSet';
import { toast } from '../store/toastStore';
import { cn } from '../utils/cn';

type LibraryTab = 'bookmarks' | 'notes' | 'mistakes';
type MistakeFilter = 'all' | 'needs' | 'revised';

function excerpt(text: string, max = 170): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

interface TileItem {
  id: string;
  question: Question;
  note?: string | null;
  wrongCount?: number;
  revised?: boolean;
}

/** Order of the tiles, and therefore of Next / Previous. */
function byOldest(a: Question, b: Question): number {
  return (a.session?.paper?.exam?.year ?? 0) - (b.session?.paper?.exam?.year ?? 0) || a.questionNumber - b.questionNumber;
}

/** MetPYQ-style grid of "2004 Q.31" tiles; each opens the exam-style question page. */
function TilePanel({
  title,
  subtitle,
  items,
  emptyTitle,
  emptyText,
  onPractise,
  practising,
  filters,
  hrefFor
}: {
  title: string;
  subtitle: string;
  items: TileItem[];
  emptyTitle: string;
  emptyText: string;
  onPractise: () => void;
  practising: boolean;
  filters?: React.ReactNode;
  hrefFor: (questionId: string) => string;
}) {
  const sorted = [...items].sort((a, b) => byOldest(a.question, b.question));
  return (
    <div className="rounded-2xl border border-border bg-card p-5 sm:p-6">
      <h2 className="font-display text-xl font-bold">{title}</h2>
      <p className="mt-1 text-[13px] text-muted-foreground">{subtitle}</p>
      {filters ? <div className="mt-3">{filters}</div> : null}

      {sorted.length === 0 ? (
        <EmptyState
          icon={<Bookmark className="h-6 w-6" />}
          title={emptyTitle}
          description={emptyText}
          action={<Link to="/app/pyq"><Button size="sm">Browse previous-year questions</Button></Link>}
        />
      ) : (
        <>
          <div className="stagger mt-4 grid grid-cols-3 gap-2.5 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-8">
            {sorted.map((item) => {
              const q = item.question;
              const year = q.session?.paper?.exam?.year;
              return (
                <Link
                  key={item.id}
                  to={hrefFor(item.id)}
                  title={[q.subject?.subjectName, q.topic?.topicName, item.note].filter(Boolean).join(' · ')}
                  className={cn(
                    'relative rounded-xl border bg-surface/50 px-3 py-2.5 transition-all hover:-translate-y-0.5 hover:border-primary/60 hover:bg-secondary/60',
                    item.revised ? 'border-success/40' : 'border-border'
                  )}
                >
                  <span className="block font-display text-[15px] font-bold leading-tight text-foreground">{year ?? '—'}</span>
                  <span className="mt-0.5 flex items-center gap-1.5 text-[14px] font-bold leading-tight text-foreground">
                    Q.{q.questionNumber}
                    {q.type !== 'MCQ' ? (
                      <span className="rounded bg-secondary px-1 py-px text-[8.5px] font-bold uppercase text-muted-foreground">{q.type}</span>
                    ) : null}
                  </span>
                  {item.wrongCount && item.wrongCount > 1 ? (
                    <span className="absolute right-1.5 top-1.5 rounded-full bg-destructive/15 px-1.5 text-[9px] font-bold text-destructive">
                      ×{item.wrongCount}
                    </span>
                  ) : null}
                  {item.revised ? <Check className="absolute right-1.5 top-1.5 h-3 w-3 text-success" /> : null}
                </Link>
              );
            })}
          </div>
          <div className="mt-5">
            <Button variant="outline" size="lg" loading={practising} onClick={onPractise} leftIcon={<Play className="h-4 w-4" />}>
              Practise these
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

interface NoteDraft {
  id: string | null;
  title: string;
  content: string;
  subjectCode: string;
  questionId: string | null;
}

export default function Library() {
  const [params, setParams] = useSearchParams();
  const initialTab = (params.get('tab') as LibraryTab) || 'bookmarks';
  const [tab, setTab] = useState<LibraryTab>(initialTab === 'notes' || initialTab === 'mistakes' ? initialTab : 'bookmarks');
  const [subjectFilter, setSubjectFilter] = useState(params.get('subject') ?? '');
  const [query, setQuery] = useState('');

  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>([]);
  const [collections, setCollections] = useState<string[]>([]);
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [mistakes, setMistakes] = useState<MistakeItem[]>([]);
  const [mistakeCounts, setMistakeCounts] = useState<{ total: number; needsRevision: number; revised: number }>({ total: 0, needsRevision: 0, revised: 0 });
  const [catalog, setCatalog] = useState<Catalog | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [collectionFilter, setCollectionFilter] = useState('all');
  const [mistakeFilter, setMistakeFilter] = useState<MistakeFilter>(() => {
    const status = params.get('status');
    return status === 'needs' || status === 'revised' ? status : 'all';
  });
  const questionId = params.get('questionId');
  const { apply, onPatch } = useQuestionPatches();

  const [noteDraft, setNoteDraft] = useState<NoteDraft | null>(null);
  const [savingNote, setSavingNote] = useState(false);
  const [busyNoteId, setBusyNoteId] = useState<string | null>(null);
  const [noteToDelete, setNoteToDelete] = useState<NoteItem | null>(null);

  const [starting, setStarting] = useState<string | null>(null);
  const [session, setSession] = useState<PracticeStartResponse | null>(null);

  const practise = async (revisionType: 'incorrect' | 'bookmarked') => {
    setStarting(revisionType);
    try {
      const data = await api.post<PracticeStartResponse>('/practice/start', {
        mode: 'revision',
        filters: { revisionType, count: 65 }
      });
      if (data.questions.length === 0) {
        toast.info('Nothing to practise yet', data.reason ?? undefined);
        return;
      }
      setSession(data);
    } catch (err) {
      toast.error('Could not start practice', getErrorMessage(err));
    } finally {
      setStarting(null);
    }
  };

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [bookmarkResult, notesResult, mistakesResult, catalogResult] = await Promise.allSettled([
        api.get<BookmarksResponse>('/bookmarks'),
        api.get<{ notes: NoteItem[]; total: number }>('/notes'),
        api.get<MistakesResponse>('/mistakes'),
        api.get<Catalog>('/catalog')
      ]);

      if (bookmarkResult.status === 'fulfilled') {
        setBookmarks(bookmarkResult.value.bookmarks);
        setCollections(bookmarkResult.value.collections);
      }
      if (notesResult.status === 'fulfilled') setNotes(notesResult.value.notes);
      if (mistakesResult.status === 'fulfilled') {
        setMistakes(mistakesResult.value.mistakes);
        setMistakeCounts(mistakesResult.value.counts);
      }
      if (catalogResult.status === 'fulfilled') setCatalog(catalogResult.value);

      const allFailed = [bookmarkResult, notesResult, mistakesResult].every((r) => r.status === 'rejected');
      if (allFailed) {
        setError(getErrorMessage((bookmarkResult as PromiseRejectedResult).reason, 'Could not load your library.'));
      }
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load your library.'));
    } finally {
      setLoading(false);
    }
  }, []);

  // Reload on returning from a question, so removed bookmarks and revised mistakes show up.
  const viewingQuestion = Boolean(questionId);
  useEffect(() => {
    if (!viewingQuestion) void load();
  }, [load, viewingQuestion]);

  // Opened straight on a question (refresh or shared link): the list is still needed for Next / Previous.
  useEffect(() => {
    if (params.get('questionId')) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const next = new URLSearchParams(params);
    if (tab === 'bookmarks') next.delete('tab');
    else next.set('tab', tab);
    if (subjectFilter) next.set('subject', subjectFilter);
    else next.delete('subject');
    if (mistakeFilter === 'all') next.delete('status');
    else next.set('status', mistakeFilter);
    setParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, subjectFilter, mistakeFilter]);

  const subjectByCode = useMemo(() => {
    const map = new Map<string, string>();
    for (const subject of catalog?.subjects ?? []) map.set(subject.subjectCode, subject.subjectName);
    return map;
  }, [catalog]);

  const filteredBookmarks = useMemo(() => {
    const q = query.trim().toLowerCase();
    return bookmarks.filter((item) => {
      if (collectionFilter !== 'all' && item.collection !== collectionFilter) return false;
      if (subjectFilter && item.question.subject?.subjectCode !== subjectFilter) return false;
      if (!q) return true;
      return (
        item.question.questionText.toLowerCase().includes(q) ||
        (item.notes ?? '').toLowerCase().includes(q) ||
        item.collection.toLowerCase().includes(q) ||
        (item.question.topic?.topicName ?? '').toLowerCase().includes(q)
      );
    });
  }, [bookmarks, collectionFilter, query, subjectFilter]);

  const filteredNotes = useMemo(() => {
    const q = query.trim().toLowerCase();
    return notes.filter((note) => {
      if (subjectFilter && note.subjectCode !== subjectFilter) return false;
      if (!q) return true;
      return (
        note.title.toLowerCase().includes(q) ||
        note.content.toLowerCase().includes(q) ||
        (note.question?.questionText ?? '').toLowerCase().includes(q)
      );
    });
  }, [notes, query, subjectFilter]);

  const filteredMistakes = useMemo(() => {
    const q = query.trim().toLowerCase();
    return mistakes.filter((item) => {
      if (mistakeFilter === 'needs' && !item.needsRevision) return false;
      if (mistakeFilter === 'revised' && item.needsRevision) return false;
      if (subjectFilter && item.question.subject?.subjectCode !== subjectFilter) return false;
      if (!q) return true;
      return (
        item.question.questionText.toLowerCase().includes(q) ||
        (item.question.topic?.topicName ?? '').toLowerCase().includes(q) ||
        (item.question.subject?.subjectName ?? '').toLowerCase().includes(q)
      );
    });
  }, [mistakeFilter, mistakes, query, subjectFilter]);

  const subjectOptions = useMemo(() => {
    if (tab === 'bookmarks') {
      const map = new Map<string, string>();
      for (const item of bookmarks) {
        if (item.question.subject) map.set(item.question.subject.subjectCode, item.question.subject.subjectName);
      }
      return Array.from(map.entries()).map(([code, name]) => ({ code, name })).sort((a, b) => a.name.localeCompare(b.name));
    }
    if (tab === 'mistakes') {
      const map = new Map<string, string>();
      for (const item of mistakes) {
        if (item.question.subject) map.set(item.question.subject.subjectCode, item.question.subject.subjectName);
      }
      return Array.from(map.entries()).map(([code, name]) => ({ code, name })).sort((a, b) => a.name.localeCompare(b.name));
    }
    return (catalog?.subjects ?? []).map((s) => ({ code: s.subjectCode, name: s.subjectName })).sort((a, b) => a.name.localeCompare(b.name));
  }, [bookmarks, catalog, mistakes, tab]);

  const openNewNote = () => {
    setNoteDraft({
      id: null,
      title: '',
      content: '',
      subjectCode: subjectFilter || '',
      questionId: null
    });
  };

  const openEditNote = (note: NoteItem) => {
    setNoteDraft({
      id: note.id,
      title: note.title,
      content: note.content,
      subjectCode: note.subjectCode ?? '',
      questionId: note.questionId
    });
  };

  const saveNote = async () => {
    if (!noteDraft) return;
    if (!noteDraft.title.trim()) {
      toast.info('Give the note a title');
      return;
    }
    if (!noteDraft.content.trim()) {
      toast.info('Write something in the note');
      return;
    }
    setSavingNote(true);
    try {
      const body = {
        title: noteDraft.title.trim(),
        content: noteDraft.content.trim(),
        subjectCode: noteDraft.subjectCode || null,
        questionId: noteDraft.questionId
      };
      if (noteDraft.id) {
        const updated = await api.put<NoteItem>(`/notes/${noteDraft.id}`, body);
        setNotes((prev) => prev.map((n) => (n.id === updated.id ? updated : n)));
        toast.success('Note updated');
      } else {
        const created = await api.post<NoteItem>('/notes', body);
        setNotes((prev) => [created, ...prev]);
        toast.success('Note saved', 'Your note is stored against your account.');
      }
      setNoteDraft(null);
    } catch (err) {
      toast.error('Could not save the note', getErrorMessage(err));
    } finally {
      setSavingNote(false);
    }
  };

  const deleteNote = async () => {
    if (!noteToDelete) return;
    setBusyNoteId(noteToDelete.id);
    try {
      await api.del(`/notes/${noteToDelete.id}`);
      setNotes((prev) => prev.filter((n) => n.id !== noteToDelete.id));
      setNoteToDelete(null);
      toast.success('Note deleted');
    } catch (err) {
      toast.error('Could not delete the note', getErrorMessage(err));
    } finally {
      setBusyNoteId(null);
    }
  };

  if (session) {
    return (
      <PracticeSession
        questions={session.questions}
        sessionId={session.sessionId}
        mode={session.mode}
        onExit={() => {
          setSession(null);
          void load();
        }}
        onRestart={() => {
          setSession(null);
          void load();
        }}
      />
    );
  }

  const hrefFor = (id: string) => {
    const next = new URLSearchParams(params);
    next.set('questionId', id);
    return `/app/library?${next.toString()}`;
  };

  // A question opened from here stays here, so Next / Previous walk the mistake book or bookmarks.
  if (questionId) {
    const mistakeMode = tab === 'mistakes';
    const back = new URLSearchParams(params);
    back.delete('questionId');
    const backHref = back.toString() ? `/app/library?${back.toString()}` : '/app/library';
    const source = mistakeMode ? filteredMistakes : filteredBookmarks;
    return (
      <PyqQuestion
        key={questionId}
        questionId={questionId}
        set={{
          title: mistakeMode ? 'Mistake book' : 'Bookmarks',
          crumbs: [
            { label: 'Notes & mistakes', to: '/app/library' },
            { label: mistakeMode ? 'Mistake book' : 'Bookmarks', to: backHref }
          ],
          backHref,
          items: loading ? null : apply(source.map((item) => item.question).sort(byOldest)),
          hrefFor,
          onPatch
        }}
      />
    );
  }

  if (loading) return <PageSkeleton />;

  if (error) {
    return (
      <Card>
        <ErrorState message={error} onRetry={() => void load()} />
      </Card>
    );
  }

  const searchPlaceholder =
    tab === 'bookmarks' ? 'Search saved questions…' : tab === 'notes' ? 'Search your notes…' : 'Search mistakes…';

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={<><FolderOpen className="h-3.5 w-3.5" /> Personal library</>}
        title="Notes & mistakes"
        description="Saved questions, your notes and the questions you got wrong."
        actions={
          tab === 'notes' ? (
            <Button size="sm" onClick={openNewNote} leftIcon={<Plus className="h-4 w-4" />}>New note</Button>
          ) : (
            <Link to="/app/pyq">
              <Button size="sm" variant="outline" leftIcon={<Bookmark className="h-4 w-4" />}>Find questions</Button>
            </Link>
          )
        }
      />

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <Tabs
          value={tab}
          onChange={(value) => {
            setTab(value);
            setQuery('');
          }}
          tabs={[
            { value: 'bookmarks', label: 'Bookmarks', count: bookmarks.length, icon: <Bookmark className="h-3.5 w-3.5" /> },
            { value: 'notes', label: 'Notes', count: notes.length, icon: <PenLine className="h-3.5 w-3.5" /> },
            { value: 'mistakes', label: 'Mistake book', count: mistakes.length, icon: <RotateCcw className="h-3.5 w-3.5" /> }
          ]}
        />
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={searchPlaceholder}
              className="h-9 pl-8 pr-8 text-[12px]"
              aria-label={searchPlaceholder}
            />
            {query ? (
              <button onClick={() => setQuery('')} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground" aria-label="Clear search">
                <X className="h-3 w-3" />
              </button>
            ) : null}
          </div>
          <Select
            value={subjectFilter}
            onChange={(e) => setSubjectFilter(e.target.value)}
            className="h-9 w-full text-[12px] sm:w-44"
            aria-label="Filter by subject"
          >
            <option value="">All subjects</option>
            {subjectOptions.map((subject) => (
              <option key={subject.code} value={subject.code}>{subject.name}</option>
            ))}
          </Select>
          {tab === 'bookmarks' ? (
            <Select
              value={collectionFilter}
              onChange={(e) => setCollectionFilter(e.target.value)}
              className="h-9 w-full text-[12px] sm:w-40"
              aria-label="Filter by collection"
            >
              <option value="all">All collections</option>
              {collections.map((collection) => (
                <option key={collection} value={collection}>{collection}</option>
              ))}
            </Select>
          ) : null}
        </div>
      </div>

      {tab === 'bookmarks' ? (
        <TilePanel
          title="Bookmarked"
          subtitle={`${filteredBookmarks.length} of ${bookmarks.length} saved question${bookmarks.length === 1 ? '' : 's'}`}
          items={filteredBookmarks.map((item) => ({ id: item.questionId, question: item.question, note: item.notes }))}
          emptyTitle={bookmarks.length === 0 ? 'No bookmarks yet' : 'No bookmarks match this filter'}
          emptyText={
            bookmarks.length === 0
              ? 'Tap Bookmark on any previous-year question to keep it here.'
              : 'Try another collection, subject or search term.'
          }
          hrefFor={hrefFor}
          onPractise={() => void practise('bookmarked')}
          practising={starting === 'bookmarked'}
        />
      ) : null}

      {tab === 'notes' ? (
        <Card>
          <CardHeader
            title="Your notes"
            description={`${filteredNotes.length} of ${notes.length} shown · stored on your account, not in this browser`}
            icon={<PenLine className="h-4 w-4" />}
            action={<Button size="sm" onClick={openNewNote} leftIcon={<Plus className="h-3.5 w-3.5" />}>New note</Button>}
          />
          <CardBody className="pt-2">
            {filteredNotes.length === 0 ? (
              <EmptyState
                icon={<PenLine className="h-6 w-6" />}
                title={notes.length === 0 ? 'No notes yet' : 'No notes match this filter'}
                description={
                  notes.length === 0
                    ? 'Write short concept notes, formulas or mistakes to revisit. You can link a note to a specific question.'
                    : 'Try a different subject or search term.'
                }
                action={notes.length === 0 ? <Button size="sm" onClick={openNewNote} leftIcon={<Plus className="h-4 w-4" />}>Write your first note</Button> : undefined}
              />
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {filteredNotes.map((note) => (
                  <div key={note.id} className="flex flex-col rounded-xl border border-border bg-surface/40 p-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-[13px] font-semibold text-foreground">{note.title}</p>
                        <p className="mt-0.5 text-[10px] text-muted-foreground">
                          {note.subjectCode ? subjectByCode.get(note.subjectCode) ?? note.subjectCode : 'No subject'}
                          {' · updated '}
                          {relativeTime(note.updatedAt)}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-0.5">
                        <button onClick={() => openEditNote(note)} className="rounded-md p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground" aria-label="Edit note">
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button onClick={() => setNoteToDelete(note)} className="rounded-md p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive" aria-label="Delete note">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    <MathText text={note.content} className="mt-2 line-clamp-5 text-[12px] leading-5 text-muted-foreground" />
                    {note.question ? (
                      <div className="mt-2 rounded-lg border border-border bg-card px-2 py-1.5">
                        <p className="text-[9.5px] font-semibold uppercase tracking-wider text-muted-foreground">Linked question</p>
                        <p className="mt-0.5 line-clamp-2 text-[10.5px] leading-4 text-foreground">{excerpt(note.question.questionText, 130)}</p>
                        <Link to={`/app/pyq?questionId=${note.questionId}`} className="mt-1 inline-flex items-center gap-1 text-[10px] font-medium text-brand hover:underline dark:text-primary">
                          Open question <ArrowRight className="h-2.5 w-2.5" />
                        </Link>
                      </div>
                    ) : null}
                    <p className="mt-auto pt-2 text-[9.5px] text-muted-foreground/70">Created {formatDateTime(note.createdAt)}</p>
                  </div>
                ))}
              </div>
            )}
          </CardBody>
        </Card>
      ) : null}

      {tab === 'mistakes' ? (
        <TilePanel
          title="Got wrong"
          subtitle={`${filteredMistakes.length} question${filteredMistakes.length === 1 ? '' : 's'} to revisit`}
          items={filteredMistakes.map((item) => ({
            id: item.questionId,
            question: item.question,
            wrongCount: item.wrongCount,
            revised: !item.needsRevision
          }))}
          emptyTitle={mistakes.length === 0 ? 'Your mistake book is empty' : 'No mistakes match this filter'}
          emptyText={
            mistakes.length === 0
              ? 'Questions you answer wrongly are added here automatically. You can also tap “Add to mistake book” on any question.'
              : 'Try another status, subject or search term.'
          }
          hrefFor={hrefFor}
          onPractise={() => void practise('incorrect')}
          practising={starting === 'incorrect'}
          filters={
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { value: 'all' as MistakeFilter, label: 'All', count: mistakes.length },
                  { value: 'needs' as MistakeFilter, label: 'Needs revision', count: mistakeCounts.needsRevision },
                  { value: 'revised' as MistakeFilter, label: 'Revised', count: mistakeCounts.revised }
                ]
              ).map((option) => (
                <button
                  key={option.value}
                  onClick={() => setMistakeFilter(option.value)}
                  className={cn(
                    'rounded-full border px-3 py-1 text-[12px] font-medium transition-colors',
                    mistakeFilter === option.value
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border text-muted-foreground hover:text-foreground'
                  )}
                >
                  {option.label} ({option.count})
                </button>
              ))}
            </div>
          }
        />
      ) : null}

      <div className="card flex items-start gap-2.5 p-4">
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
        <p className="text-[11.5px] leading-5 text-muted-foreground">
          Bookmarks, notes and revision status are stored against your account. A mistake is recorded automatically when
          a graded attempt is incorrect — nothing here is seeded or simulated.
        </p>
      </div>

      {/* Note editor modal */}
      <Modal
        open={Boolean(noteDraft)}
        onClose={() => setNoteDraft(null)}
        title={noteDraft?.id ? 'Edit note' : 'New note'}
        description="Notes are saved to your account and can be linked to a subject."
        size="lg"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setNoteDraft(null)}>Cancel</Button>
            <Button loading={savingNote} onClick={() => void saveNote()} leftIcon={<Check className="h-4 w-4" />}>
              {noteDraft?.id ? 'Save changes' : 'Create note'}
            </Button>
          </div>
        }
      >
        {noteDraft ? (
          <div className="space-y-3">
            <Field label="Title" required>
              <Input
                value={noteDraft.title}
                onChange={(e) => setNoteDraft((d) => (d ? { ...d, title: e.target.value } : d))}
                placeholder="e.g. Master theorem cases"
                maxLength={200}
              />
            </Field>
            <Field label="Subject">
              <Select
                value={noteDraft.subjectCode}
                onChange={(e) => setNoteDraft((d) => (d ? { ...d, subjectCode: e.target.value } : d))}
              >
                <option value="">No subject</option>
                {(catalog?.subjects ?? []).map((subject) => (
                  <option key={subject.subjectCode} value={subject.subjectCode}>{subject.subjectName}</option>
                ))}
              </Select>
            </Field>
            <Field label="Content" required hint="Plain text. LaTeX with $…$ is rendered when you view notes.">
              <Textarea
                value={noteDraft.content}
                onChange={(e) => setNoteDraft((d) => (d ? { ...d, content: e.target.value } : d))}
                placeholder="Write the idea, formula or mistake pattern you want to remember."
                className="min-h-[180px]"
                maxLength={20000}
              />
            </Field>
            <p className="text-[10.5px] text-muted-foreground">
              {noteDraft.content.trim().length} / 20000 characters
            </p>
          </div>
        ) : null}
      </Modal>

      {/* Delete note confirmation */}
      <Modal
        open={Boolean(noteToDelete)}
        onClose={() => setNoteToDelete(null)}
        title="Delete this note?"
        description="This permanently removes the note from your account."
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setNoteToDelete(null)}>Keep note</Button>
            <Button variant="danger" loading={Boolean(noteToDelete && busyNoteId === noteToDelete.id)} onClick={() => void deleteNote()} leftIcon={<Trash2 className="h-4 w-4" />}>
              Delete
            </Button>
          </div>
        }
      >
        <p className="text-[12.5px] leading-5 text-muted-foreground">
          {noteToDelete?.title ? <span className="font-semibold text-foreground">“{noteToDelete.title}”</span> : 'This note'} will be
          removed. Linked questions and attempts are not affected.
        </p>
      </Modal>

      {busyNoteId && !noteToDelete ? (
        <div className="fixed bottom-4 left-4 z-30 flex items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-[11px] text-muted-foreground shadow-lg">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Updating notes…
        </div>
      ) : null}
    </div>
  );
}
