import { useState } from 'react';
import { api, getErrorMessage } from '../../../lib/api';
import { Card, CardBody, CardHeader } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { Badge } from '../../../components/ui/Badge';
import { Field, Input, Select, Toggle } from '../../../components/ui/Input';
import { Modal } from '../../../components/ui/Modal';
import { ErrorState, PageSkeleton } from '../../../components/ui/Feedback';
import { MathText } from '../../../components/MathText';
import { formatDate } from '../../../lib/format';
import { toast } from '../../../store/toastStore';
import { addDaysToToday } from './dates';
import { Pager, Table, Td, useAdmin } from './shared';

interface Challenge {
  id: string;
  day: string;
  enabled: boolean;
  source: string;
  questionId: string;
  preview: string;
  subject: string;
  difficulty: string;
  opened: number;
  submitted: number;
  correct: number;
  incorrect: number;
  correctRate: number | null;
  averageSeconds: number | null;
}

interface Candidates {
  total: number;
  subjects: Array<{ subjectCode: string; subjectName: string }>;
  questions: Array<{ id: string; preview: string; difficulty: string; subject: string; usedOn: string[] }>;
}

interface FullQuestion {
  question: { id: string; questionText: string; options: Array<{ optionLabel: string; optionText: string }> };
  correctAnswers: string[];
  explanation: string | null;
}

export function Challenges() {
  const [department, setDepartment] = useState('CS');
  const [day, setDay] = useState(() => addDaysToToday(1));
  const [subject, setSubject] = useState('');
  const [difficulty, setDifficulty] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [preview, setPreview] = useState<FullQuestion | null>(null);

  const list = useAdmin<{ today: string; challenges: Challenge[] }>(`/challenges?department=${department}`);
  const candidates = useAdmin<Candidates>(`/challenge-candidates?department=${department}&subject=${subject}&difficulty=${difficulty}&search=${encodeURIComponent(search)}&page=${page}`);

  const run = async (action: () => Promise<unknown>, done: string) => {
    try {
      await action();
      toast.success(done);
      await list.load();
    } catch (err) {
      toast.error('That did not work', getErrorMessage(err));
    }
  };
  const show = async (questionId: string) => {
    try {
      setPreview(await api.get<FullQuestion>(`/admin/engagement/questions/${questionId}`));
    } catch (err) {
      toast.error('Could not load the question', getErrorMessage(err));
    }
  };

  if (list.error) return <Card><ErrorState message={list.error} onRetry={() => void list.load()} /></Card>;
  if (!list.data) return <PageSkeleton />;
  const today = list.data.today;

  return (
    <div className="space-y-4">
      <Field label="Department" className="max-w-xs">
        <Select value={department} onChange={(e) => { setDepartment(e.target.value); setSubject(''); setPage(0); }}>
          <option value="CS">Computer Science</option>
          <option value="EC">Electronics and Communication</option>
        </Select>
      </Field>

      <Card className="overflow-hidden">
        <CardHeader title="Current, upcoming and past" description="A day with nothing scheduled picks its own question" />
        <CardBody className="px-0 pt-2">
          <Table head={['Day', 'Question', 'Opened', 'Answered', 'Correct / wrong', 'Correct %', 'Avg time', 'On']}>
            {list.data.challenges.map((c) => (
              <tr key={c.id}>
                <Td className="whitespace-nowrap">
                  {formatDate(c.day)}
                  <span className="mt-1 block"><Badge tone={c.day === today ? 'brand' : c.day > today ? 'info' : 'neutral'}>{c.day === today ? 'Today' : c.day > today ? 'Upcoming' : 'Past'}</Badge></span>
                </Td>
                <Td className="max-w-sm">
                  <button className="line-clamp-2 text-left hover:underline" onClick={() => void show(c.questionId)}>{c.preview}</button>
                  <span className="block text-2xs text-muted-foreground">{c.subject} · {c.difficulty} · {c.source === 'manual' ? 'chosen by admin' : 'automatic'}</span>
                </Td>
                <Td>{c.opened}</Td>
                <Td>{c.submitted}</Td>
                <Td>{c.correct} / {c.incorrect}</Td>
                <Td>{c.correctRate === null ? '—' : `${c.correctRate}%`}</Td>
                <Td>{c.averageSeconds === null ? '—' : `${c.averageSeconds}s`}</Td>
                <Td>
                  <Toggle label={`Enable challenge of ${c.day}`} checked={c.enabled} onChange={(enabled) => void run(() => api.patch(`/admin/engagement/challenges/${c.id}`, { enabled }), enabled ? 'Enabled' : 'Disabled')} />
                  {c.day >= today ? <Button size="sm" variant="ghost" onClick={() => { setDay(c.day); document.getElementById('gq-pick')?.scrollIntoView({ behavior: 'smooth' }); }}>Change</Button> : null}
                </Td>
              </tr>
            ))}
          </Table>
        </CardBody>
      </Card>

      <div id="gq-pick">
        <Card className="overflow-hidden">
          <CardHeader title="Schedule a question" description="Only verified single-answer questions without figures are listed" />
          <CardBody className="space-y-3 pt-3">
            <div className="grid gap-2 sm:grid-cols-4">
              <Field label="For day"><Input type="date" min={today} value={day} onChange={(e) => setDay(e.target.value)} /></Field>
              <Field label="Subject">
                <Select value={subject} onChange={(e) => { setSubject(e.target.value); setPage(0); }}>
                  <option value="">All subjects</option>
                  {candidates.data?.subjects.map((s) => <option key={s.subjectCode} value={s.subjectCode}>{s.subjectName}</option>)}
                </Select>
              </Field>
              <Field label="Difficulty">
                <Select value={difficulty} onChange={(e) => { setDifficulty(e.target.value); setPage(0); }}>
                  <option value="">Any</option><option>Easy</option><option>Medium</option><option>Hard</option>
                </Select>
              </Field>
              <Field label="Search text"><Input value={search} onChange={(e) => { setSearch(e.target.value); setPage(0); }} /></Field>
            </div>
            <div className="divide-y divide-border">
              {candidates.data?.questions.map((q) => (
                <div key={q.id} className="flex flex-wrap items-center gap-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 text-sm text-foreground">{q.preview}</p>
                    <p className="text-2xs text-muted-foreground">{q.subject} · {q.difficulty}{q.usedOn.length ? ` · already used ${q.usedOn.join(', ')}` : ''}</p>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => void show(q.id)}>Preview</Button>
                  <Button size="sm" onClick={() => void run(() => api.post('/admin/engagement/challenges', { day, department, questionId: q.id }), `Scheduled for ${formatDate(day)}`)}>Schedule</Button>
                </div>
              ))}
              {candidates.data && !candidates.data.questions.length ? <p className="py-4 text-center text-sm text-muted-foreground">No matching questions.</p> : null}
            </div>
            <Pager page={page} total={candidates.data?.total ?? 0} pageSize={10} onPage={setPage} />
          </CardBody>
        </Card>
      </div>

      <Modal open={Boolean(preview)} onClose={() => setPreview(null)} size="lg" title="Question preview" description="Students do not see the answer until they submit">
        {preview ? (
          <div className="space-y-3 text-sm">
            <div className="text-foreground"><MathText text={preview.question.questionText} /></div>
            {preview.question.options.map((o) => (
              <div key={o.optionLabel} className={`rounded-lg border p-2.5 ${preview.correctAnswers.includes(o.optionLabel) ? 'border-success bg-success/10' : 'border-border'}`}>
                <strong className="mr-2">{o.optionLabel}</strong><MathText text={o.optionText} />
              </div>
            ))}
            {preview.explanation ? <div className="rounded-lg bg-secondary/50 p-3 text-muted-foreground"><MathText text={preview.explanation} /></div> : null}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
