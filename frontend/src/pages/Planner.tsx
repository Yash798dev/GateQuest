import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Loader2,
  StickyNote,
  Plus,
  RotateCcw,
  Save,
  Settings2,
  Sparkles,
  Target,
  Timer,
  Trash2,
  X
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { api, getErrorMessage } from '../lib/api';
import type { Catalog, PlannerResponse, PlannerSuggestion, StudyTask } from '../lib/types';
import { addDaysISO, dayLabel, formatMinutes, todayISO, weekdayShort } from '../lib/format';
import { PageHeader } from '../components/ui/PageHeader';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Field, Input, Select } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import { Ring } from '../components/ui/Progress';
import { ErrorState, PageSkeleton } from '../components/ui/Feedback';
import { toast } from '../store/toastStore';
import { cn } from '../utils/cn';

const TASK_TYPES = [
  { value: 'study', label: 'Study', icon: BookOpen, tone: 'bg-sky-500/15 text-sky-600 dark:text-sky-300' },
  { value: 'practice', label: 'Practice', icon: Target, tone: 'bg-primary/15 text-brand dark:text-primary' },
  { value: 'revision', label: 'Revision', icon: RotateCcw, tone: 'bg-orange-500/15 text-orange-600 dark:text-orange-300' },
  { value: 'mock', label: 'Mock test', icon: Timer, tone: 'bg-fuchsia-500/15 text-fuchsia-600 dark:text-fuchsia-300' },
  { value: 'notes', label: 'Notes', icon: StickyNote, tone: 'bg-success/15 text-success' }
];

const taskType = (value: string) => TASK_TYPES.find((t) => t.value === value) ?? TASK_TYPES[0];

const DAILY_CHOICES = [30, 60, 90, 120, 180];

function startOfWeek(iso: string): string {
  const date = new Date(`${iso}T00:00:00`);
  const offset = (date.getDay() + 6) % 7; // Monday-based
  return addDaysISO(iso, -offset);
}

function taskTypeLabel(value: string): string {
  return taskType(value).label;
}

interface TaskDraft {
  title: string;
  scheduledDate: string;
  subjectName: string;
  taskType: string;
  durationMinutes: number;
}

export default function Planner() {
  const [data, setData] = useState<PlannerResponse | null>(null);
  const [suggestions, setSuggestions] = useState<PlannerSuggestion[]>([]);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [savingPlan, setSavingPlan] = useState(false);

  const [targetYear, setTargetYear] = useState('');
  const [dailyMinutes, setDailyMinutes] = useState(60);
  const [weeklyHours, setWeeklyHours] = useState(10);
  const [preferredSubjects, setPreferredSubjects] = useState<string[]>([]);

  const [weekStart, setWeekStart] = useState(() => startOfWeek(todayISO()));
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [draft, setDraft] = useState<TaskDraft>({ title: '', scheduledDate: todayISO(), subjectName: '', taskType: 'study', durationMinutes: 45 });
  const [savingTask, setSavingTask] = useState(false);
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);
  const [selectedDay, setSelectedDay] = useState(todayISO);
  const [goalOpen, setGoalOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [plannerData, suggestionData, catalogData] = await Promise.all([
        api.get<PlannerResponse>('/planner'),
        api.get<{ suggestions: PlannerSuggestion[] }>('/planner/suggestions').catch(() => ({ suggestions: [] })),
        api.get<Catalog>('/catalog').catch(() => null)
      ]);
      setData(plannerData);
      setSuggestions(suggestionData.suggestions);
      setCatalog(catalogData);
      setTargetYear(plannerData.plan.targetExamYear ? String(plannerData.plan.targetExamYear) : '');
      setDailyMinutes(plannerData.plan.dailyMinutes);
      setWeeklyHours(plannerData.plan.weeklyHours);
      setPreferredSubjects(plannerData.plan.preferredSubjects ?? []);
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load your study planner.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const tasks = data?.tasks ?? [];

  const weekDays = useMemo(() => Array.from({ length: 7 }).map((_, i) => addDaysISO(weekStart, i)), [weekStart]);

  const weekTasks = useMemo(() => {
    const map: Record<string, StudyTask[]> = {};
    for (const task of tasks) {
      if (task.scheduledDate >= weekStart && task.scheduledDate <= addDaysISO(weekStart, 6)) {
        (map[task.scheduledDate] ??= []).push(task);
      }
    }
    return map;
  }, [tasks, weekStart]);

  const weekStats = useMemo(() => {
    const all = Object.values(weekTasks).flat();
    const completed = all.filter((t) => t.completed).length;
    const plannedMinutes = all.reduce((sum, t) => sum + t.durationMinutes, 0);
    const completedMinutes = all.filter((t) => t.completed).reduce((sum, t) => sum + t.durationMinutes, 0);
    return { total: all.length, completed, plannedMinutes, completedMinutes };
  }, [weekTasks]);

  const today = todayISO();

  const savePlan = async () => {
    setSavingPlan(true);
    try {
      const result = await api.put<{ plan: PlannerResponse['plan'] }>('/planner/plan', {
        targetExamYear: targetYear ? Number(targetYear) : null,
        dailyMinutes,
        weeklyHours,
        preferredSubjects
      });
      setData((prev) => (prev ? { ...prev, plan: result.plan, hasSavedPlan: true } : prev));
      setGoalOpen(false);
      toast.success('Study plan saved', 'Suggestions will use your updated targets.');
      const refreshed = await api.get<{ suggestions: PlannerSuggestion[] }>('/planner/suggestions').catch(() => null);
      if (refreshed) setSuggestions(refreshed.suggestions);
    } catch (err) {
      toast.error('Could not save the plan', getErrorMessage(err));
    } finally {
      setSavingPlan(false);
    }
  };

  const openAddTask = (prefill?: Partial<TaskDraft>) => {
    setDraft({
      title: '',
      scheduledDate: selectedDay,
      subjectName: '',
      taskType: 'study',
      durationMinutes: dailyMinutes || 45,
      ...prefill
    });
    setTaskModalOpen(true);
  };

  const addTask = async () => {
    if (!draft.title.trim()) {
      toast.info('Give the task a title');
      return;
    }
    setSavingTask(true);
    try {
      const created = await api.post<StudyTask>('/planner/tasks', {
        title: draft.title.trim(),
        scheduledDate: draft.scheduledDate,
        subjectName: draft.subjectName || null,
        taskType: draft.taskType,
        durationMinutes: draft.durationMinutes
      });
      setData((prev) => (prev ? { ...prev, tasks: [...prev.tasks, created] } : prev));
      setTaskModalOpen(false);
      setSelectedDay(created.scheduledDate);
      setWeekStart(startOfWeek(created.scheduledDate));
      toast.success('Task added', `${dayLabel(created.scheduledDate)} · ${formatMinutes(created.durationMinutes)}`);
    } catch (err) {
      toast.error('Could not add the task', getErrorMessage(err));
    } finally {
      setSavingTask(false);
    }
  };

  const toggleTask = async (task: StudyTask) => {
    setBusyTaskId(task.id);
    try {
      const updated = await api.patch<StudyTask>(`/planner/tasks/${task.id}`, { completed: !task.completed });
      setData((prev) => (prev ? { ...prev, tasks: prev.tasks.map((t) => (t.id === task.id ? updated : t)) } : prev));
      if (!task.completed) toast.success('Task complete', 'Progress is stored against your real planner.');
    } catch (err) {
      toast.error('Could not update the task', getErrorMessage(err));
    } finally {
      setBusyTaskId(null);
    }
  };

  const deleteTask = async (task: StudyTask) => {
    setBusyTaskId(task.id);
    try {
      await api.del(`/planner/tasks/${task.id}`);
      setData((prev) => (prev ? { ...prev, tasks: prev.tasks.filter((t) => t.id !== task.id) } : prev));
      toast.success('Task removed');
    } catch (err) {
      toast.error('Could not delete the task', getErrorMessage(err));
    } finally {
      setBusyTaskId(null);
    }
  };

  const toggleSubject = (name: string) => {
    setPreferredSubjects((prev) => (prev.includes(name) ? prev.filter((s) => s !== name) : [...prev, name]));
  };

  const suggestionLink = (suggestion: PlannerSuggestion): string => {
    if (suggestion.actionMode === 'revision') return '/app/library?tab=mistakes';
    if (suggestion.actionMode === 'mock') return '/app/mock-tests';
    if (suggestion.actionMode === 'subject' && suggestion.subjectName) {
      const match = catalog?.subjects.find((s) => s.subjectName === suggestion.subjectName);
      return match ? `/app/practice?mode=subject&subject=${encodeURIComponent(match.subjectCode)}` : '/app/practice';
    }
    if (suggestion.topicCode) return `/app/practice?mode=topic&topic=${encodeURIComponent(suggestion.topicCode)}`;
    return '/app/practice';
  };

  if (loading) return <PageSkeleton />;

  if (error || !data) {
    return (
      <Card>
        <ErrorState message={error ?? undefined} onRetry={() => void load()} />
      </Card>
    );
  }

  const weeklyTargetMinutes = weeklyHours * 60;
  const goalPercent = weeklyTargetMinutes > 0 ? Math.min(100, Math.round((weekStats.completedMinutes / weeklyTargetMinutes) * 100)) : 0;
  const selectedTasks = weekTasks[selectedDay] ?? [];
  const isThisWeek = weekStart === startOfWeek(today);

  const showWeek = (start: string) => {
    setWeekStart(start);
    setSelectedDay(start === startOfWeek(today) ? today : start);
  };

  const steps = [
    { title: 'Set your goal', body: 'How many hours a week can you study?', done: data.hasSavedPlan, action: 'Set goal', run: () => setGoalOpen(true) },
    { title: 'Add a study session', body: 'Pick a day, a subject and a duration.', done: tasks.length > 0, action: 'Add session', run: () => openAddTask() },
    { title: 'Tick it when done', body: 'Your progress ring fills up.', done: tasks.some((t) => t.completed), action: null, run: () => undefined }
  ];
  const nextStep = steps.findIndex((step) => !step.done);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Your week at a glance"
        icon={<CalendarDays className="h-3.5 w-3.5" />}
        title="Study planner"
        description="Plan short study sessions, tick them off, and watch your week fill up."
        actions={
          <>
            <Button variant="outline" onClick={() => setGoalOpen(true)} leftIcon={<Settings2 className="h-4 w-4" />}>My goal</Button>
            <Button onClick={() => openAddTask()} leftIcon={<Plus className="h-4 w-4" />}>Add session</Button>
          </>
        }
      />

      {nextStep >= 0 ? (
        <section aria-label="Getting started" className="stagger grid gap-3 md:grid-cols-3">
          {steps.map((step, i) => (
            <div
              key={step.title}
              className={cn(
                'flex items-start gap-3 rounded-2xl border p-4',
                i === nextStep ? 'border-primary/60 bg-primary/10' : 'border-border bg-card'
              )}
            >
              <span
                className={cn(
                  'flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-display text-base font-bold',
                  step.done ? 'bg-success text-success-foreground' : i === nextStep ? 'bg-primary text-primary-foreground' : 'bg-secondary text-muted-foreground'
                )}
              >
                {step.done ? <Check className="h-4 w-4" /> : i + 1}
              </span>
              <div className="min-w-0">
                <p className="text-[14px] font-semibold text-foreground">{step.title}</p>
                <p className="mt-0.5 text-[12.5px] leading-5 text-muted-foreground">{step.body}</p>
                {i === nextStep && step.action ? (
                  <button onClick={step.run} className="mt-2 inline-flex items-center gap-1 text-[13px] font-semibold text-brand hover:underline dark:text-primary">
                    {step.action} <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                ) : null}
              </div>
            </div>
          ))}
        </section>
      ) : null}

      <Card className="flex flex-col items-center gap-6 p-5 sm:flex-row sm:gap-8 sm:p-7">
        <Ring value={goalPercent} max={100} size={132} stroke={12}>
          <span className="font-display text-3xl font-bold leading-none text-foreground">{goalPercent}%</span>
          <span className="mt-1 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">of goal</span>
        </Ring>
        <div className="w-full min-w-0 flex-1 text-center sm:text-left">
          <h2 className="font-display text-xl font-bold text-foreground">
            {weekStats.total === 0
              ? isThisWeek ? 'Your week is a blank page' : 'Nothing planned in this week'
              : weekStats.completed === weekStats.total
                ? 'Everything planned is done'
                : `${weekStats.total - weekStats.completed} session${weekStats.total - weekStats.completed === 1 ? '' : 's'} left this week`}
          </h2>
          <dl className="mt-4 grid grid-cols-3 gap-3">
            {[
              { label: 'Studied', value: formatMinutes(weekStats.completedMinutes) },
              { label: 'Planned', value: formatMinutes(weekStats.plannedMinutes) },
              { label: 'Weekly goal', value: formatMinutes(weeklyTargetMinutes) }
            ].map((item) => (
              <div key={item.label} className="rounded-2xl bg-surface px-3 py-3">
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{item.label}</dt>
                <dd className="mt-1 font-display text-lg font-bold text-foreground sm:text-2xl">{item.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </Card>

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Card className="p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-xl font-bold text-foreground">
              {dayLabel(weekStart)} – {dayLabel(addDaysISO(weekStart, 6))}
            </h2>
            <div className="flex items-center gap-1">
              <Button variant="ghost" size="sm" onClick={() => showWeek(addDaysISO(weekStart, -7))} aria-label="Previous week"><ChevronLeft className="h-4 w-4" /></Button>
              <Button variant="outline" size="sm" onClick={() => showWeek(startOfWeek(today))}>This week</Button>
              <Button variant="ghost" size="sm" onClick={() => showWeek(addDaysISO(weekStart, 7))} aria-label="Next week"><ChevronRight className="h-4 w-4" /></Button>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-7 gap-1.5 sm:gap-2.5" role="tablist" aria-label="Day">
            {weekDays.map((day) => {
              const dayTasks = weekTasks[day] ?? [];
              const active = day === selectedDay;
              return (
                <button
                  key={day}
                  role="tab"
                  aria-selected={active}
                  aria-label={`${dayLabel(day)}, ${dayTasks.length} session${dayTasks.length === 1 ? '' : 's'}`}
                  onClick={() => setSelectedDay(day)}
                  className={cn(
                    'relative flex flex-col items-center gap-1 rounded-2xl border py-3 transition-colors',
                    active ? 'border-transparent text-primary-foreground' : 'border-border text-foreground hover:border-primary/50',
                    !active && day === today && 'border-primary/60'
                  )}
                >
                  {active ? <motion.span layoutId="planner-day" className="absolute inset-0 rounded-2xl bg-primary" transition={{ type: 'spring', stiffness: 420, damping: 34 }} /> : null}
                  <span className="relative text-[10px] font-bold uppercase tracking-wider opacity-70">{weekdayShort(day)}</span>
                  <span className="relative font-display text-xl font-bold leading-none">{Number(day.slice(8))}</span>
                  <span className="relative flex h-1.5 items-center gap-0.5">
                    {dayTasks.slice(0, 3).map((t) => (
                      <i key={t.id} className={cn('h-1.5 w-1.5 rounded-full', active ? 'bg-primary-foreground' : t.completed ? 'bg-success' : 'bg-primary', active && !t.completed && 'opacity-50')} />
                    ))}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mt-6">
            <h3 className="text-[14px] font-semibold text-muted-foreground">
              {selectedDay === today ? 'Today' : `${weekdayShort(selectedDay)}, ${dayLabel(selectedDay)}`}
            </h3>
            <motion.div key={selectedDay} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="mt-3 space-y-2.5">
              {selectedTasks.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-border px-4 py-10 text-center">
                  <p className="font-display text-lg font-semibold text-foreground">A free day, for now</p>
                  <p className="mt-1 text-[13px] text-muted-foreground">Even 30 focused minutes counts.</p>
                  <Button className="mt-4" onClick={() => openAddTask()} leftIcon={<Plus className="h-4 w-4" />}>Add session</Button>
                </div>
              ) : (
                selectedTasks.map((task) => {
                  const type = taskType(task.taskType);
                  return (
                    <div key={task.id} className="flex items-center gap-3 rounded-2xl border border-border bg-surface/50 p-3 sm:p-4">
                      <button
                        onClick={() => void toggleTask(task)}
                        disabled={busyTaskId === task.id}
                        className={cn(
                          'flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 transition-all active:scale-90',
                          task.completed ? 'border-success bg-success text-success-foreground' : 'border-muted-foreground/40 hover:border-success'
                        )}
                        aria-label={task.completed ? `Mark "${task.title}" as not done` : `Mark "${task.title}" as done`}
                      >
                        {task.completed ? <Check className="h-4 w-4" /> : null}
                      </button>
                      <span className={cn('hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl sm:flex', type.tone)}>
                        <type.icon className="h-5 w-5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className={cn('text-[15px] font-semibold leading-snug', task.completed ? 'text-muted-foreground line-through' : 'text-foreground')}>{task.title}</p>
                        <p className="mt-0.5 text-[12.5px] text-muted-foreground">
                          {type.label} · {formatMinutes(task.durationMinutes)}
                          {task.subjectName ? ` · ${task.subjectName}` : ''}
                        </p>
                      </div>
                      <button onClick={() => void deleteTask(task)} disabled={busyTaskId === task.id} className="shrink-0 rounded-lg p-2 text-muted-foreground hover:bg-destructive/10 hover:text-destructive" aria-label={`Delete "${task.title}"`}>
                        {busyTaskId === task.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                      </button>
                    </div>
                  );
                })
              )}
            </motion.div>
          </div>
        </Card>

        <Card className="p-4 sm:p-5">
          <h2 className="flex items-center gap-2 font-display text-lg font-bold text-foreground">
            <Sparkles className="h-4 w-4 text-brand dark:text-primary" /> What to study next
          </h2>
          <p className="mt-1 text-[12.5px] text-muted-foreground">Picked from your own attempts.</p>
          {suggestions.length === 0 ? (
            <div className="mt-4 rounded-2xl border border-dashed border-border px-3 py-6 text-center text-[12.5px] leading-5 text-muted-foreground">
              Solve a few questions and suggestions will appear here.
            </div>
          ) : (
            <ul className="stagger mt-4 space-y-3">
              {suggestions.slice(0, 4).map((suggestion) => (
                <li key={suggestion.id} className="rounded-2xl border border-border bg-surface/50 p-3.5">
                  <p className="text-[13.5px] font-semibold text-foreground">{suggestion.title}</p>
                  <p className="mt-1 text-[12px] leading-5 text-muted-foreground">{suggestion.reason}</p>
                  <div className="mt-3 flex items-center justify-between gap-2">
                    <span className="text-[11.5px] text-muted-foreground">{taskTypeLabel(suggestion.taskType)} · {formatMinutes(suggestion.durationMinutes)}</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() =>
                          openAddTask({
                            title: suggestion.title,
                            subjectName: suggestion.subjectName ?? '',
                            taskType: suggestion.taskType,
                            durationMinutes: suggestion.durationMinutes
                          })
                        }
                        className="rounded-lg border border-border px-2.5 py-1 text-[12px] font-semibold text-foreground hover:border-primary/60"
                      >
                        Plan it
                      </button>
                      <Link to={suggestionLink(suggestion)} className="rounded-lg bg-primary px-2.5 py-1 text-[12px] font-semibold text-primary-foreground hover:brightness-105">
                        Start now
                      </Link>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Modal
        open={goalOpen}
        onClose={() => setGoalOpen(false)}
        title="My study goal"
        description="Used for your progress ring and suggestions."
        size="lg"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setGoalOpen(false)}>Cancel</Button>
            <Button loading={savingPlan} onClick={() => void savePlan()} leftIcon={<Save className="h-4 w-4" />}>Save goal</Button>
          </div>
        }
      >
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Hours per week">
              <Input type="number" min={1} max={80} value={weeklyHours} onChange={(e) => setWeeklyHours(Math.min(80, Math.max(1, Number(e.target.value) || 1)))} />
            </Field>
            <Field label="Target exam year">
              <Select value={targetYear} onChange={(e) => setTargetYear(e.target.value)}>
                <option value="">Not set</option>
                {Array.from({ length: 8 }).map((_, i) => {
                  const year = new Date().getFullYear() + i;
                  return <option key={year} value={year}>{year}</option>;
                })}
              </Select>
            </Field>
          </div>

          <div>
            <p className="label">Usual session length</p>
            <div className="flex flex-wrap gap-2">
              {DAILY_CHOICES.map((minutes) => (
                <button
                  key={minutes}
                  type="button"
                  aria-pressed={dailyMinutes === minutes}
                  onClick={() => setDailyMinutes(minutes)}
                  className={cn('rounded-full border px-3.5 py-1.5 text-[13px] font-medium', dailyMinutes === minutes ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-muted-foreground hover:text-foreground')}
                >
                  {formatMinutes(minutes)}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="label">Subjects to focus on ({preferredSubjects.length} selected)</p>
            <div className="flex flex-wrap gap-2">
              {(catalog?.subjects ?? []).length === 0 ? <p className="text-[13px] text-muted-foreground">Catalog unavailable.</p> : null}
              {(catalog?.subjects ?? []).map((subject) => {
                const active = preferredSubjects.includes(subject.subjectName);
                return (
                  <button
                    key={subject.subjectCode}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleSubject(subject.subjectName)}
                    className={cn('inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] transition-colors', active ? 'border-primary bg-primary/15 text-foreground' : 'border-border text-muted-foreground hover:text-foreground')}
                  >
                    {active ? <Check className="h-3.5 w-3.5" /> : null}
                    {subject.subjectName}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </Modal>

      <Modal
        open={taskModalOpen}
        onClose={() => setTaskModalOpen(false)}
        title="Add a study task"
        description="Plan a concrete session with a date and duration."
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setTaskModalOpen(false)}>Cancel</Button>
            <Button loading={savingTask} onClick={() => void addTask()} leftIcon={<Plus className="h-4 w-4" />}>Add task</Button>
          </div>
        }
      >
        <div className="space-y-3">
          <Field label="Task title" required>
            <Input value={draft.title} onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))} placeholder="e.g. Revise dynamic programming" />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Date">
              <Input type="date" value={draft.scheduledDate} onChange={(e) => setDraft((d) => ({ ...d, scheduledDate: e.target.value }))} />
            </Field>
            <Field label="Duration (minutes)">
              <Input
                type="number"
                min={5}
                max={600}
                value={draft.durationMinutes}
                onChange={(e) => setDraft((d) => ({ ...d, durationMinutes: Math.min(600, Math.max(5, Number(e.target.value) || 5)) }))}
              />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Type">
              <Select value={draft.taskType} onChange={(e) => setDraft((d) => ({ ...d, taskType: e.target.value }))}>
                {TASK_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>{t.label}</option>
                ))}
              </Select>
            </Field>
            <Field label="Subject (optional)">
              <Select value={draft.subjectName} onChange={(e) => setDraft((d) => ({ ...d, subjectName: e.target.value }))}>
                <option value="">No subject</option>
                {(catalog?.subjects ?? []).map((subject) => (
                  <option key={subject.subjectCode} value={subject.subjectName}>{subject.subjectName}</option>
                ))}
              </Select>
            </Field>
          </div>
          {draft.scheduledDate < today ? (
            <p className="flex items-center gap-1.5 text-[11px] text-warning">
              <X className="h-3.5 w-3.5" /> This date is in the past. You can still log it as a completed plan.
            </p>
          ) : null}
        </div>
      </Modal>
    </div>
  );
}
