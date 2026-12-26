import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CalendarDays,
  Check,
  CheckCircle2,
  Clock,
  Loader2,
  Plus,
  Save,
  Sparkles,
  Target,
  Trash2,
  X
} from 'lucide-react';
import { api, getErrorMessage } from '../lib/api';
import type { Catalog, PlannerResponse, PlannerSuggestion, StudyTask } from '../lib/types';
import { addDaysISO, dayLabel, formatMinutes, todayISO, weekdayShort } from '../lib/format';
import { PageHeader } from '../components/ui/PageHeader';
import { StatCard } from '../components/ui/StatCard';
import { Card, CardBody, CardHeader } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Field, Input, Select } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import { ProgressBar } from '../components/ui/Progress';
import { EmptyState, ErrorState, PageSkeleton } from '../components/ui/Feedback';
import { toast } from '../store/toastStore';
import { cn } from '../utils/cn';

const TASK_TYPES = [
  { value: 'study', label: 'Study' },
  { value: 'practice', label: 'Practice' },
  { value: 'revision', label: 'Revision' },
  { value: 'mock', label: 'Mock test' },
  { value: 'notes', label: 'Notes' }
];

const TASK_TONE: Record<string, string> = {
  study: 'border-info/30 bg-info/8 text-info',
  practice: 'border-primary/30 bg-primary/8 text-brand dark:text-primary',
  revision: 'border-warning/30 bg-warning/8 text-warning',
  mock: 'border-violet/30 bg-violet/8 text-violet',
  notes: 'border-success/30 bg-success/8 text-success'
};

function startOfWeek(iso: string): string {
  const date = new Date(`${iso}T00:00:00`);
  const offset = (date.getDay() + 6) % 7; // Monday-based
  return addDaysISO(iso, -offset);
}

function taskTypeLabel(value: string): string {
  return TASK_TYPES.find((t) => t.value === value)?.label ?? value;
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
  const todayTasks = weekTasks[today] ?? [];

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
      scheduledDate: today,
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

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={<><CalendarDays className="h-3.5 w-3.5" /> Weekly plan</>}
        title="Study planner"
        description="Set a weekly target, then schedule study sessions against it."
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => openAddTask()} leftIcon={<Plus className="h-4 w-4" />}>Add task</Button>
            <Button size="sm" loading={savingPlan} onClick={() => void savePlan()} leftIcon={<Save className="h-4 w-4" />}>Save plan</Button>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard label="This week" value={`${weekStats.completed}/${weekStats.total}`} hint="Tasks completed" icon={<CheckCircle2 className="h-5 w-5" />} tone={weekStats.total > 0 && weekStats.completed === weekStats.total ? 'success' : 'brand'} />
        <StatCard label="Planned time" value={formatMinutes(weekStats.plannedMinutes)} hint={`Target ${formatMinutes(weeklyTargetMinutes)}`} icon={<Clock className="h-5 w-5" />} tone="info" />
        <StatCard label="Today" value={todayTasks.length} hint={todayTasks.length === 1 ? 'task scheduled' : 'tasks scheduled'} icon={<CalendarDays className="h-5 w-5" />} tone="violet" />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_330px]">
        {/* Week board */}
        <Card>
          <CardHeader
            title="Week board"
            description={`${dayLabel(weekStart)} – ${dayLabel(addDaysISO(weekStart, 6))}`}
            icon={<CalendarDays className="h-4 w-4" />}
            action={
              <div className="flex flex-wrap items-center gap-1.5">
                <Button variant="ghost" size="sm" onClick={() => setWeekStart(addDaysISO(weekStart, -7))} leftIcon={<ArrowRight className="h-3.5 w-3.5 rotate-180" />}>
                  Prev
                </Button>
                <Button variant="outline" size="sm" onClick={() => setWeekStart(startOfWeek(todayISO()))}>This week</Button>
                <Button variant="ghost" size="sm" onClick={() => setWeekStart(addDaysISO(weekStart, 7))} rightIcon={<ArrowRight className="h-3.5 w-3.5" />}>
                  Next
                </Button>
              </div>
            }
          />
          <CardBody className="pt-3">
            <div className="mb-3 flex items-center gap-2">
              <ProgressBar value={weeklyTargetMinutes > 0 ? (weekStats.plannedMinutes / weeklyTargetMinutes) * 100 : 0} className="flex-1" barClassName="h-1.5" tone={weekStats.plannedMinutes >= weeklyTargetMinutes ? 'success' : 'brand'} />
              <span className="shrink-0 text-[10.5px] tabular-nums text-muted-foreground">
                {formatMinutes(weekStats.plannedMinutes)} / {formatMinutes(weeklyTargetMinutes)}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2 md:grid-cols-7">
              {weekDays.map((day) => {
                const dayTasks = weekTasks[day] ?? [];
                const isToday = day === today;
                const done = dayTasks.filter((t) => t.completed).length;
                return (
                  <div
                    key={day}
                    className={cn(
                      'flex min-h-[150px] flex-col rounded-xl border p-2',
                      isToday ? 'border-primary/50 bg-primary/6' : 'border-border bg-surface/40'
                    )}
                  >
                    <div className="mb-1.5 flex items-center justify-between">
                      <div>
                        <p className={cn('text-[10px] font-bold uppercase tracking-wider', isToday ? 'text-brand dark:text-primary' : 'text-muted-foreground')}>
                          {weekdayShort(day)}
                        </p>
                        <p className="text-[11px] font-semibold text-foreground">{dayLabel(day)}</p>
                      </div>
                      <button
                        onClick={() => openAddTask({ scheduledDate: day })}
                        className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                        aria-label={`Add task on ${dayLabel(day)}`}
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="flex-1 space-y-1.5">
                      {dayTasks.length === 0 ? (
                        <p className="rounded-lg border border-dashed border-border px-2 py-3 text-center text-[10px] text-muted-foreground/70">
                          Nothing planned
                        </p>
                      ) : (
                        dayTasks.map((task) => (
                          <div
                            key={task.id}
                            className={cn(
                              'group rounded-lg border px-2 py-1.5 transition-opacity',
                              task.completed ? 'border-border bg-secondary/40 opacity-70' : TASK_TONE[task.taskType] ?? 'border-border bg-card'
                            )}
                          >
                            <div className="flex items-start gap-1.5">
                              <button
                                onClick={() => void toggleTask(task)}
                                disabled={busyTaskId === task.id}
                                className={cn(
                                  'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors',
                                  task.completed ? 'border-success bg-success text-success-foreground' : 'border-current bg-transparent hover:bg-current/10'
                                )}
                                aria-label={task.completed ? 'Mark incomplete' : 'Mark complete'}
                              >
                                {task.completed ? <Check className="h-3 w-3" /> : null}
                              </button>
                              <div className="min-w-0 flex-1">
                                <p className={cn('text-[10.5px] font-medium leading-4', task.completed ? 'text-muted-foreground line-through' : 'text-foreground')}>
                                  {task.title}
                                </p>
                                <p className="mt-0.5 text-[9px] text-muted-foreground">
                                  {taskTypeLabel(task.taskType)} · {formatMinutes(task.durationMinutes)}
                                </p>
                              </div>
                              <button
                                onClick={() => void deleteTask(task)}
                                disabled={busyTaskId === task.id}
                                className="shrink-0 rounded p-0.5 text-muted-foreground opacity-0 transition-opacity hover:text-destructive group-hover:opacity-100"
                                aria-label="Delete task"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                    {dayTasks.length > 0 ? (
                      <p className="mt-1 text-right text-[9px] tabular-nums text-muted-foreground">{done}/{dayTasks.length} done</p>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </CardBody>
        </Card>

        {/* Settings + suggestions */}
        <div className="space-y-4">
          <Card>
            <CardHeader title="Plan settings" description="Used to shape suggestions and targets" icon={<Target className="h-4 w-4" />} />
            <CardBody className="space-y-3 pt-3">
              <Field label="Target exam year">
                <Select value={targetYear} onChange={(e) => setTargetYear(e.target.value)}>
                  <option value="">Not set</option>
                  {Array.from({ length: 8 }).map((_, i) => {
                    const year = new Date().getFullYear() + i;
                    return <option key={year} value={year}>{year}</option>;
                  })}
                </Select>
              </Field>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Daily minutes">
                  <Input
                    type="number"
                    min={10}
                    max={720}
                    value={dailyMinutes}
                    onChange={(e) => setDailyMinutes(Math.min(720, Math.max(10, Number(e.target.value) || 10)))}
                  />
                </Field>
                <Field label="Weekly hours">
                  <Input
                    type="number"
                    min={1}
                    max={80}
                    value={weeklyHours}
                    onChange={(e) => setWeeklyHours(Math.min(80, Math.max(1, Number(e.target.value) || 1)))}
                  />
                </Field>
              </div>

              <div>
                <p className="label">Preferred subjects</p>
                <div className="max-h-44 space-y-1 overflow-y-auto rounded-xl border border-border bg-surface/40 p-2">
                  {(catalog?.subjects ?? []).length === 0 ? (
                    <p className="px-1 py-2 text-[11px] text-muted-foreground">Catalog unavailable.</p>
                  ) : (
                    (catalog?.subjects ?? []).map((subject) => {
                      const active = preferredSubjects.includes(subject.subjectName);
                      return (
                        <button
                          key={subject.subjectCode}
                          onClick={() => toggleSubject(subject.subjectName)}
                          className={cn(
                            'flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[11.5px] transition-colors',
                            active ? 'bg-primary/10 text-foreground' : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground'
                          )}
                        >
                          <span
                            className={cn(
                              'flex h-4 w-4 shrink-0 items-center justify-center rounded border',
                              active ? 'border-primary bg-primary text-primary-foreground' : 'border-border'
                            )}
                          >
                            {active ? <Check className="h-3 w-3" /> : null}
                          </span>
                          <span className="truncate">{subject.subjectName}</span>
                        </button>
                      );
                    })
                  )}
                </div>
                <p className="mt-1 text-[10px] text-muted-foreground">{preferredSubjects.length} selected</p>
              </div>

              <Button className="w-full" loading={savingPlan} onClick={() => void savePlan()} leftIcon={<Save className="h-4 w-4" />}>
                Save plan
              </Button>
              {!data.hasSavedPlan ? (
                <p className="text-[10.5px] leading-4 text-muted-foreground">No saved plan yet — these are the defaults.</p>
              ) : null}
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Smart suggestions"
              description="Built from your own attempt history"
              icon={<Sparkles className="h-4 w-4" />}
              action={<Badge tone="brand">{suggestions.length}</Badge>}
            />
            <CardBody className="pt-2">
              {suggestions.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border bg-surface/40 px-3 py-6 text-center">
                  <p className="text-[12px] font-medium text-foreground">No suggestions right now</p>
                  <p className="mt-1 text-[10.5px] leading-4 text-muted-foreground">
                    Solve a few questions and save a plan to unlock personalised suggestions.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {suggestions.slice(0, 5).map((suggestion) => (
                    <div key={suggestion.id} className="rounded-xl border border-border bg-surface/40 p-2.5">
                      <p className="text-[12px] font-semibold text-foreground">{suggestion.title}</p>
                      <p className="mt-0.5 text-[10.5px] leading-4 text-muted-foreground">{suggestion.reason}</p>
                      <div className="mt-1.5 flex items-center justify-between gap-2">
                        <span className="text-[9.5px] text-muted-foreground">
                          {taskTypeLabel(suggestion.taskType)} · {formatMinutes(suggestion.durationMinutes)}
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() =>
                              openAddTask({
                                title: suggestion.title,
                                subjectName: suggestion.subjectName ?? '',
                                taskType: suggestion.taskType,
                                durationMinutes: suggestion.durationMinutes,
                                scheduledDate: today
                              })
                            }
                            className="rounded-md border border-border px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground hover:text-foreground"
                          >
                            Add
                          </button>
                          <a
                            href={suggestionLink(suggestion)}
                            className="rounded-md border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-brand dark:text-primary"
                          >
                            Start
                          </a>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardBody>
          </Card>
        </div>
      </div>

      <Card>
        <CardHeader title="Today" description={`${todayTasks.length} task${todayTasks.length === 1 ? '' : 's'} scheduled for ${dayLabel(today)}`} icon={<Clock className="h-4 w-4" />} />
        <CardBody className="pt-3">
          {todayTasks.length === 0 ? (
            <EmptyState
              icon={<CalendarDays className="h-6 w-6" />}
              title="Nothing planned for today"
              description="Add a focused session, or pull one in from the suggestions above."
              action={<Button size="sm" onClick={() => openAddTask()} leftIcon={<Plus className="h-4 w-4" />}>Add a task</Button>}
            />
          ) : (
            <div className="space-y-2">
              {todayTasks.map((task) => (
                <div key={task.id} className="flex items-center gap-3 rounded-xl border border-border bg-surface/40 p-2.5">
                  <button
                    onClick={() => void toggleTask(task)}
                    disabled={busyTaskId === task.id}
                    className={cn(
                      'flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border transition-colors',
                      task.completed ? 'border-success bg-success text-success-foreground' : 'border-border hover:border-primary/50'
                    )}
                    aria-label={task.completed ? 'Mark incomplete' : 'Mark complete'}
                  >
                    {task.completed ? <Check className="h-4 w-4" /> : null}
                  </button>
                  <div className="min-w-0 flex-1">
                    <p className={cn('text-[12.5px] font-medium', task.completed ? 'text-muted-foreground line-through' : 'text-foreground')}>{task.title}</p>
                    <p className="text-[10.5px] text-muted-foreground">
                      {taskTypeLabel(task.taskType)} · {formatMinutes(task.durationMinutes)}
                      {task.subjectName ? ` · ${task.subjectName}` : ''}
                    </p>
                  </div>
                  <button onClick={() => void deleteTask(task)} disabled={busyTaskId === task.id} className="rounded-lg p-1.5 text-muted-foreground hover:text-destructive" aria-label="Delete task">
                    {busyTaskId === task.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                  </button>
                </div>
              ))}
            </div>
          )}
        </CardBody>
      </Card>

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
