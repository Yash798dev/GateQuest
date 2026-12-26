import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  Bookmark,
  Check,
  CheckCircle2,
  ChevronDown,
  FolderOpen,
  Loader2,
  PenLine,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Search,
  StickyNote,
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
  Question
} from '../lib/types';
import { formatDateTime, relativeTime } from '../lib/format';
import { PageHeader } from '../components/ui/PageHeader';
import { Card, CardBody, CardHeader } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Field, Input, Select, Textarea } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import { Tabs } from '../components/ui/Tabs';
import { EmptyState, ErrorState, PageSkeleton } from '../components/ui/Feedback';
import { QuestionRenderer } from '../components/QuestionRenderer';
import { MathText } from '../components/MathText';
import { toast } from '../store/toastStore';
import { cn } from '../utils/cn';

type LibraryTab = 'bookmarks' | 'notes' | 'mistakes';
type MistakeFilter = 'all' | 'needs' | 'revised';

function excerpt(text: string, max = 170): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

function questionContext(question: Question): string {
  const year = question.session?.paper?.exam?.year;
  const paper = question.session?.paper?.paperCode;
  const parts = [year ? String(year) : null, paper ?? null, `Q${question.questionNumber}`, question.type, `${question.marks} mark${question.marks === 1 ? '' : 's'}`];
  return parts.filter(Boolean).join(' · ');
}

interface NoteDraft {
  id: string | null;
  title: string;
  content: string;
  subjectCode: string;
  questionId: string | null;
}

interface BookmarkDraft {
  questionId: string;
  notes: string;
  collection: string;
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

  const [expanded, setExpanded] = useState<string | null>(null);
  const [collectionFilter, setCollectionFilter] = useState('all');
  const [mistakeFilter, setMistakeFilter] = useState<MistakeFilter>('all');

  const [bookmarkDraft, setBookmarkDraft] = useState<BookmarkDraft | null>(null);
  const [savingBookmark, setSavingBookmark] = useState(false);
  const [busyBookmarkId, setBusyBookmarkId] = useState<string | null>(null);

  const [noteDraft, setNoteDraft] = useState<NoteDraft | null>(null);
  const [savingNote, setSavingNote] = useState(false);
  const [busyNoteId, setBusyNoteId] = useState<string | null>(null);
  const [noteToDelete, setNoteToDelete] = useState<NoteItem | null>(null);

  const [busyMistakeId, setBusyMistakeId] = useState<string | null>(null);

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

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const next = new URLSearchParams(params);
    if (tab === 'bookmarks') next.delete('tab');
    else next.set('tab', tab);
    if (subjectFilter) next.set('subject', subjectFilter);
    else next.delete('subject');
    setParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, subjectFilter]);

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

  const openBookmarkEdit = (item: BookmarkItem) => {
    setBookmarkDraft({ questionId: item.questionId, notes: item.notes ?? '', collection: item.collection });
  };

  const saveBookmark = async () => {
    if (!bookmarkDraft) return;
    setSavingBookmark(true);
    try {
      await api.put(`/bookmarks/${bookmarkDraft.questionId}`, {
        notes: bookmarkDraft.notes.trim() || null,
        collection: bookmarkDraft.collection.trim() || 'Saved'
      });
      setBookmarks((prev) =>
        prev.map((item) =>
          item.questionId === bookmarkDraft.questionId
            ? { ...item, notes: bookmarkDraft.notes.trim() || null, collection: bookmarkDraft.collection.trim() || 'Saved' }
            : item
        )
      );
      const nextCollections = Array.from(
        new Set(bookmarks.map((b) => (b.questionId === bookmarkDraft.questionId ? bookmarkDraft.collection.trim() || 'Saved' : b.collection)))
      ).sort((a, b) => a.localeCompare(b));
      setCollections(nextCollections.includes('Saved') ? nextCollections : ['Saved', ...nextCollections]);
      setBookmarkDraft(null);
      toast.success('Bookmark updated');
    } catch (err) {
      toast.error('Could not update the bookmark', getErrorMessage(err));
    } finally {
      setSavingBookmark(false);
    }
  };

  const removeBookmark = async (item: BookmarkItem) => {
    setBusyBookmarkId(item.id);
    try {
      await api.del(`/bookmarks/${item.questionId}`);
      setBookmarks((prev) => prev.filter((b) => b.id !== item.id));
      toast.success('Bookmark removed', 'The question stays in your attempt history.');
    } catch (err) {
      toast.error('Could not remove the bookmark', getErrorMessage(err));
    } finally {
      setBusyBookmarkId(null);
    }
  };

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

  const toggleMistake = async (item: MistakeItem) => {
    setBusyMistakeId(item.questionId);
    try {
      const result = await api.patch<{ questionId: string; revisedAt: string | null; needsRevision: boolean }>(
        `/mistakes/${item.questionId}`,
        { revised: item.needsRevision }
      );
      setMistakes((prev) =>
        prev.map((m) =>
          m.questionId === item.questionId
            ? { ...m, revisedAt: result.revisedAt, needsRevision: result.needsRevision }
            : m
        )
      );
      setMistakeCounts((prev) => {
        const delta = item.needsRevision ? -1 : 1;
        return { ...prev, needsRevision: Math.max(0, prev.needsRevision + delta), revised: Math.max(0, prev.revised - delta) };
      });
      toast.success(result.needsRevision ? 'Marked as needing revision' : 'Marked as revised');
    } catch (err) {
      toast.error('Could not update the mistake book', getErrorMessage(err));
    } finally {
      setBusyMistakeId(null);
    }
  };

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
            setExpanded(null);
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
        <Card>
          <CardHeader
            title="Saved questions"
            description={`${filteredBookmarks.length} of ${bookmarks.length} shown`}
            icon={<Bookmark className="h-4 w-4" />}
          />
          <CardBody className="pt-2">
            {filteredBookmarks.length === 0 ? (
              <EmptyState
                icon={<Bookmark className="h-6 w-6" />}
                title={bookmarks.length === 0 ? 'No bookmarks yet' : 'No bookmarks match this filter'}
                description={
                  bookmarks.length === 0
                    ? 'Use the bookmark button on any question to keep it here, with an optional note and collection.'
                    : 'Try another collection, subject or search term.'
                }
                action={
                  bookmarks.length === 0 ? (
                    <Link to="/app/pyq"><Button size="sm">Browse PYQs</Button></Link>
                  ) : (
                    <Button size="sm" variant="outline" onClick={() => { setCollectionFilter('all'); setSubjectFilter(''); setQuery(''); }}>Clear filters</Button>
                  )
                }
              />
            ) : (
              <ul className="divide-y divide-border">
                {filteredBookmarks.map((item) => {
                  const isOpen = expanded === item.id;
                  return (
                    <li key={item.id} className="py-3">
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge tone="brand">{item.collection}</Badge>
                            <span className="text-[10.5px] text-muted-foreground">{questionContext(item.question)}</span>
                            <span className="text-[10px] text-muted-foreground/70">saved {relativeTime(item.bookmarkedAt)}</span>
                          </div>
                          <button
                            onClick={() => setExpanded(isOpen ? null : item.id)}
                            className="mt-1 block w-full text-left"
                          >
                            <p className="line-clamp-2 text-[12.5px] leading-5 text-foreground">
                              <span className="font-semibold">Q{item.question.questionNumber}.</span>{' '}
                              {excerpt(item.question.questionText, 220)}
                            </p>
                            {item.notes ? (
                              <p className="mt-1 flex items-start gap-1.5 rounded-lg border border-border bg-surface/50 px-2 py-1.5 text-[11px] leading-4 text-muted-foreground">
                                <StickyNote className="mt-0.5 h-3 w-3 shrink-0" /> {item.notes}
                              </p>
                            ) : null}
                            <p className="mt-1 text-[10px] text-muted-foreground">
                              {item.question.subject?.subjectName ?? 'Unclassified'}
                              {item.question.topic ? ` · ${item.question.topic.topicName}` : ''} · click to {isOpen ? 'collapse' : 'open'}
                            </p>
                          </button>
                        </div>
                        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                          <Button size="sm" variant="ghost" onClick={() => openBookmarkEdit(item)} leftIcon={<Pencil className="h-3.5 w-3.5" />}>
                            Edit
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            loading={busyBookmarkId === item.id}
                            onClick={() => void removeBookmark(item)}
                            leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                          >
                            Remove
                          </Button>
                          <ChevronDown className={cn('h-4 w-4 text-muted-foreground transition-transform', isOpen && 'rotate-180')} />
                        </div>
                      </div>

                      {isOpen ? (
                        <div className="mt-3 space-y-3 rounded-xl border border-border bg-card p-3.5">
                          <QuestionRenderer question={item.question} readOnly showBookmark={false} />
                          <div className="flex flex-wrap gap-2 border-t border-border pt-3">
                            <Link to={`/app/pyq?questionId=${item.questionId}`}>
                              <Button size="sm" variant="outline" rightIcon={<ArrowRight className="h-3.5 w-3.5" />}>Open in PYQ Explorer</Button>
                            </Link>
                            {item.question.topic ? (
                              <Link to={`/app/practice?mode=topic&topic=${encodeURIComponent(item.question.topic.topicCode)}`}>
                                <Button size="sm" variant="ghost" leftIcon={<Play className="h-3.5 w-3.5" />}>Practise this topic</Button>
                              </Link>
                            ) : null}
                            <Link to={`/app/tutor?questionId=${item.questionId}`}>
                              <Button size="sm" variant="ghost">Ask the tutor</Button>
                            </Link>
                          </div>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </CardBody>
        </Card>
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
        <Card>
          <CardHeader
            title="Mistake book"
            description="Every question you answered incorrectly, ordered by revision status"
            icon={<RotateCcw className="h-4 w-4" />}
            action={
              <div className="flex items-center gap-1">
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
                      'rounded-lg border px-2 py-1 text-[10.5px] font-medium transition-colors',
                      mistakeFilter === option.value
                        ? 'border-primary/50 bg-primary/10 text-brand dark:text-primary'
                        : 'border-border text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {option.label} ({option.count})
                  </button>
                ))}
              </div>
            }
          />
          <CardBody className="pt-2">
            {filteredMistakes.length === 0 ? (
              <EmptyState
                icon={<RotateCcw className="h-6 w-6" />}
                title={mistakes.length === 0 ? 'Your mistake book is empty' : 'No mistakes match this filter'}
                description={
                  mistakes.length === 0
                    ? 'Questions you answer incorrectly are added here automatically, so you can revisit them deliberately.'
                    : 'Try another status, subject or search term.'
                }
                action={mistakes.length === 0 ? <Link to="/app/practice"><Button size="sm">Start practising</Button></Link> : undefined}
              />
            ) : (
              <ul className="divide-y divide-border">
                {filteredMistakes.map((item) => {
                  const isOpen = expanded === item.questionId;
                  return (
                    <li key={item.questionId} className="py-3">
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge tone={item.needsRevision ? 'warning' : 'success'}>
                              {item.needsRevision ? 'Needs revision' : 'Revised'}
                            </Badge>
                            <Badge tone="danger">{item.wrongCount}× wrong</Badge>
                            <span className="text-[10.5px] text-muted-foreground">{questionContext(item.question)}</span>
                          </div>
                          <button onClick={() => setExpanded(isOpen ? null : item.questionId)} className="mt-1 block w-full text-left">
                            <p className="line-clamp-2 text-[12.5px] leading-5 text-foreground">
                              <span className="font-semibold">Q{item.question.questionNumber}.</span>{' '}
                              {excerpt(item.question.questionText, 220)}
                            </p>
                            <p className="mt-1 text-[10px] text-muted-foreground">
                              {item.question.subject?.subjectName ?? 'Unclassified'}
                              {item.question.topic ? ` · ${item.question.topic.topicName}` : ''} · last wrong {relativeTime(item.lastWrongAt)}
                              {item.revisedAt ? ` · revised ${relativeTime(item.revisedAt)}` : ''}
                            </p>
                          </button>
                        </div>
                        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                          <Button
                            size="sm"
                            variant={item.needsRevision ? 'success' : 'outline'}
                            loading={busyMistakeId === item.questionId}
                            onClick={() => void toggleMistake(item)}
                            leftIcon={item.needsRevision ? <Check className="h-3.5 w-3.5" /> : <RotateCcw className="h-3.5 w-3.5" />}
                          >
                            {item.needsRevision ? 'Mark revised' : 'Reopen'}
                          </Button>
                          <ChevronDown className={cn('h-4 w-4 text-muted-foreground transition-transform', isOpen && 'rotate-180')} />
                        </div>
                      </div>

                      {isOpen ? (
                        <div className="mt-3 space-y-3 rounded-xl border border-border bg-card p-3.5">
                          <QuestionRenderer question={item.question} readOnly showBookmark={false} />
                          <div className="flex flex-wrap gap-2 border-t border-border pt-3">
                            <Link to={`/app/pyq?questionId=${item.questionId}`}>
                              <Button size="sm" variant="outline" rightIcon={<ArrowRight className="h-3.5 w-3.5" />}>See official key</Button>
                            </Link>
                            {item.question.topic ? (
                              <Link to={`/app/practice?mode=topic&topic=${encodeURIComponent(item.question.topic.topicCode)}`}>
                                <Button size="sm" variant="ghost" leftIcon={<Play className="h-3.5 w-3.5" />}>Practise this topic</Button>
                              </Link>
                            ) : null}
                            <Link to={`/app/tutor?questionId=${item.questionId}`}>
                              <Button size="sm" variant="ghost">Ask the tutor</Button>
                            </Link>
                          </div>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </CardBody>
        </Card>
      ) : null}

      <div className="card flex items-start gap-2.5 p-4">
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
        <p className="text-[11.5px] leading-5 text-muted-foreground">
          Bookmarks, notes and revision status are stored against your account. A mistake is recorded automatically when
          a graded attempt is incorrect — nothing here is seeded or simulated.
        </p>
      </div>

      {/* Bookmark edit modal */}
      <Modal
        open={Boolean(bookmarkDraft)}
        onClose={() => setBookmarkDraft(null)}
        title="Edit bookmark"
        description="Change the collection or add a short note for yourself."
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setBookmarkDraft(null)}>Cancel</Button>
            <Button loading={savingBookmark} onClick={() => void saveBookmark()} leftIcon={<Check className="h-4 w-4" />}>Save bookmark</Button>
          </div>
        }
      >
        {bookmarkDraft ? (
          <div className="space-y-3">
            <Field label="Collection">
              <Input
                value={bookmarkDraft.collection}
                onChange={(e) => setBookmarkDraft((d) => (d ? { ...d, collection: e.target.value } : d))}
                placeholder="e.g. Revision, Tricky, Formulas"
                maxLength={40}
              />
            </Field>
            <Field label="Note" hint="Optional. Shown with the saved question.">
              <Textarea
                value={bookmarkDraft.notes}
                onChange={(e) => setBookmarkDraft((d) => (d ? { ...d, notes: e.target.value } : d))}
                placeholder="Why did you save this question?"
                maxLength={5000}
              />
            </Field>
            <div className="flex flex-wrap gap-1.5">
              {collections.slice(0, 8).map((collection) => (
                <button
                  key={collection}
                  onClick={() => setBookmarkDraft((d) => (d ? { ...d, collection } : d))}
                  className="rounded-full border border-border px-2 py-0.5 text-[10.5px] text-muted-foreground hover:border-primary/40 hover:text-foreground"
                >
                  {collection}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </Modal>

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
