import { useState } from 'react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { RefreshCw } from 'lucide-react';
import { Card, CardBody, CardHeader } from '../../../components/ui/Card';
import { StatCard } from '../../../components/ui/StatCard';
import { Button } from '../../../components/ui/Button';
import { ErrorState, PageSkeleton } from '../../../components/ui/Feedback';
import { formatNumber } from '../../../lib/format';
import { RangePicker, lastDays, useAdmin } from './shared';

interface OverviewData {
  totals: Record<string, number>;
  email: { sent: number; delivered: number; opened: number; clicked: number; clickRate: number };
  series: Array<{ day: string; activeUsers: number; attempts: number; registrations: number }>;
}

export function Overview() {
  const [range, setRange] = useState(() => lastDays(30));
  const { data, error, load } = useAdmin<OverviewData>(`/overview?from=${range.from}&to=${range.to}`);

  if (error) return <Card><ErrorState message={error} onRetry={() => void load()} /></Card>;
  if (!data) return <PageSkeleton />;
  const t = data.totals;
  const tiles: Array<[string, string, string?]> = [
    ['Registered users', formatNumber(t.registered), `${formatNumber(t.registeredInRange)} joined in range`],
    ['Active (3 days)', formatNumber(t.active)],
    ['Never attempted', formatNumber(t.neverAttempted)],
    ['Inactive 3+ days', formatNumber(t.inactive3)],
    ['Inactive 7+ days', formatNumber(t.inactive7)],
    ['First question today', formatNumber(t.firstAttemptToday)],
    ['Daily active', formatNumber(t.dau)],
    ['Weekly active', formatNumber(t.wau)],
    ['Monthly active', formatNumber(t.mau)],
    ['Attempts today', formatNumber(t.attemptsToday)],
    ['Challenge participants', formatNumber(t.challengeParticipants), 'in range'],
    ['Challenge completion', `${t.challengeCompletionRate}%`, 'in range'],
    ['Push opt-in', `${t.pushOptInRate}%`],
    ['Email subscribed', `${t.emailSubscribedRate}%`],
    ['Emails sent', formatNumber(data.email.sent), `${data.email.clicked} clicked (${data.email.clickRate}%)`],
    ['Activation rate', `${t.activationRate}%`, 'attempted at least one']
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <RangePicker value={range} onChange={setRange} />
        <Button size="sm" variant="outline" leftIcon={<RefreshCw className="h-3.5 w-3.5" />} onClick={() => void load()}>Refresh</Button>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map(([label, value, hint]) => <StatCard key={label} label={label} value={value} hint={hint} />)}
      </div>
      <Card>
        <CardHeader title="Daily activity" description="India-time days" />
        <CardBody className="pt-3">
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data.series}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis dataKey="day" tickFormatter={(d: string) => d.slice(5)} tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} width={36} />
                <Tooltip contentStyle={{ background: 'hsl(var(--popover))', border: '1px solid hsl(var(--border))', borderRadius: 10, fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Line type="monotone" dataKey="activeUsers" name="Active users" stroke="#2563eb" strokeWidth={2} dot={false} />
                <Line type="monotone" dataKey="attempts" name="Attempts" stroke="#059669" strokeWidth={2} dot={false} />
                <Line type="monotone" dataKey="registrations" name="Sign-ups" stroke="#d97706" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </CardBody>
      </Card>
    </div>
  );
}
