import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BookOpen, BrainCircuit, Lightbulb, Play, Timer } from 'lucide-react';
import { api } from '../../lib/api';
import type { FiltersResponse, HomeResponse, Question } from '../../lib/types';
import { formatNumber } from '../../lib/format';
import { useAuthStore } from '../../store/authStore';
import type { EngagementState } from '../../store/engagementStore';
import { Card, CardBody, CardHeader } from '../ui/Card';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { MathText } from '../MathText';

/** What a learner sees until their first answer; the normal dashboard takes over from then on. */
export function InactiveDashboard({ state, home }: { state: EngagementState; home: HomeResponse }) {
  const user = useAuthStore((s) => s.user);
  const [question, setQuestion] = useState<Question | null>(null);
  const [subjects, setSubjects] = useState<Array<{ subjectCode: string; subjectName: string }>>([]);
  const first = state.firstQuestionId;
  const start = first ? `/app/pyq?questionId=${first}` : '/app/practice';

  useEffect(() => {
    if (first) api.get<Question>(`/questions/${first}`).then(setQuestion).catch(() => undefined);
    api.get<FiltersResponse>('/questions/filters').then((f) => setSubjects(f.subjects)).catch(() => undefined);
  }, [first]);

  const name = (user?.displayName ?? 'there').split(' ')[0];

  return (
    <div className="stagger space-y-4 sm:space-y-5" data-testid="inactive-dashboard">
      <section className="overflow-hidden rounded-2xl bg-gradient-to-br from-[#1e1b6b] to-[#4f46e5] p-5 text-white sm:p-8">
        <p className="text-sm font-semibold text-white/80">Welcome, {name}</p>
        <h1 className="mt-1 max-w-xl font-display text-2xl font-extrabold leading-tight sm:text-3xl">{state.inactiveDashboard?.headline}</h1>
        <p className="mt-2 text-sm text-white/80">
          Your status: 0 of {formatNumber(home.stats.totalQuestions)} questions attempted
          {user?.targetExamYear ? ` · targeting GATE ${user.targetExamYear}` : ''}. The first one takes about a minute.
        </p>
        <Link to={start} className="mt-4 inline-block">
          <Button size="lg" leftIcon={<Play className="h-4 w-4" />} data-testid="inactive-start">Start Practising</Button>
        </Link>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        {question ? (
          <Card className="border-primary/40">
            <CardHeader title="A good first question" description={`${question.subject?.subjectName ?? ''} · ${question.topic?.topicName ?? ''}`} icon={<Lightbulb className="h-4 w-4" />} />
            <CardBody className="pt-3">
              <Badge tone="success">{question.difficulty}</Badge>
              <div className="mt-2 line-clamp-5 text-sm leading-6 text-foreground"><MathText text={question.questionText} /></div>
              <Link to={start} className="mt-4 inline-block">
                <Button size="sm" rightIcon={<ArrowRight className="h-4 w-4" />}>Attempt my first question</Button>
              </Link>
            </CardBody>
          </Card>
        ) : null}

        {state.challenge ? (
          <Card>
            <CardHeader title="Daily Brain Challenge" description="One fresh question every day" icon={<BrainCircuit className="h-4 w-4" />} />
            <CardBody className="pt-3">
              <p className="text-sm leading-6 text-muted-foreground">Decide on your answer, submit it, then read why it is right. It also starts your challenge streak.</p>
              <Link to="/app/challenge" className="mt-4 inline-block">
                <Button size="sm" variant="outline" rightIcon={<ArrowRight className="h-4 w-4" />}>Open today’s challenge</Button>
              </Link>
            </CardBody>
          </Card>
        ) : null}
      </div>

      {subjects.length ? (
        <Card>
          <CardHeader title="Or choose a subject you like" />
          <CardBody className="flex flex-wrap gap-2 pt-3">
            {subjects.map((s) => (
              <Link
                key={s.subjectCode}
                to={`/app/practice?mode=subject&subject=${encodeURIComponent(s.subjectCode)}`}
                className="rounded-full border border-border px-3 py-1.5 text-xs font-semibold text-foreground hover:border-primary/60 hover:bg-secondary/60"
              >
                {s.subjectName}
              </Link>
            ))}
          </CardBody>
        </Card>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-3">
        {[
          { to: '/app/pyq', icon: BookOpen, title: 'Previous year questions', body: 'Real GATE questions by year and subject.' },
          { to: '/app/subjects', icon: Lightbulb, title: 'Explanations', body: 'See why each option is right or wrong.' },
          { to: '/app/mock-tests', icon: Timer, title: 'Mock tests', body: 'Timed papers with exam-style marking.' }
        ].map((f) => (
          <Link key={f.to} to={f.to} className="card card-hover p-4">
            <f.icon className="h-5 w-5 text-brand dark:text-primary" />
            <p className="mt-2 text-sm font-semibold text-foreground">{f.title}</p>
            <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{f.body}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
