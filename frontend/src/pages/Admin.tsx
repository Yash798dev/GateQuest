import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  GraduationCap,
  MessageSquareHeart,
  Megaphone,
  Activity,
  AlertTriangle,
  BarChart3,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Database,
  FileJson,
  Flag,
  Gauge,
  HardDrive,
  Layers,
  Loader2,
  RefreshCw,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  Upload,
  UserCheck,
  Users,
  Video,
  UserX,
  Zap
} from 'lucide-react';
import { api, getErrorMessage } from '../lib/api';
import type {
  AdminDashboardResponse,
  AdminHealth,
  AdminImportStatus,
  AdminUser,
  DatasetValidationResult,
  QualityQuestion
} from '../lib/types';
import { formatDateTime, formatNumber, relativeTime } from '../lib/format';
import { PageHeader } from '../components/ui/PageHeader';
import { StatCard } from '../components/ui/StatCard';
import { Card, CardBody, CardHeader } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Field, Input, Select, Textarea } from '../components/ui/Input';
import { Tabs } from '../components/ui/Tabs';
import { ProgressBar } from '../components/ui/Progress';
import { EmptyState, ErrorState, InlineNotice, PageSkeleton } from '../components/ui/Feedback';
import { toast } from '../store/toastStore';
import { useAuthStore } from '../store/authStore';
import { cn } from '../utils/cn';
import { SecurityPanel } from './admin/SecurityPanel';
import { BillingPanel } from './admin/BillingPanel';
import { DepartmentPanel } from './admin/DepartmentPanel';
import { FeedbackPanel } from './admin/FeedbackPanel';
import { VideoPanel } from './admin/VideoPanel';
import { EngagementPanel } from './admin/engagement/EngagementPanel';

type AdminTab = 'overview' | 'users' | 'departments' | 'feedback' | 'security' | 'billing' | 'quality' | 'dataset' | 'system' | 'videos' | 'engagement';

const QUALITY_FLAGS = [
  { value: 'all_flagged', label: 'All flagged' },
  { value: 'conflict', label: 'Official key conflict' },
  { value: 'mta', label: 'Marks to all' },
  { value: 'alternate', label: 'Alternate keys' },
  { value: 'requires_review', label: 'Needs visual review' },
  { value: 'missing_explanation', label: 'Missing explanation' },
  { value: 'missing_key', label: 'Missing answer key' },
  { value: 'diagram_no_file', label: 'Diagram without file' }
];

const PAGE_SIZE = 10;

function verificationTone(status: string): 'success' | 'warning' | 'danger' | 'info' | 'neutral' {
  if (status.includes('conflict')) return 'danger';
  if (status.includes('mta') || status.includes('requires_visual')) return 'warning';
  if (status.includes('alternate')) return 'info';
  if (status.includes('independently') || status.includes('verified')) return 'success';
  return 'neutral';
}

export default function Admin() {
  const currentUser = useAuthStore((s) => s.user);

  const [tab, setTab] = useState<AdminTab>('overview');
  const [departmentPending, setDepartmentPending] = useState(0);
  const loadDepartmentPending = useCallback(() => {
    api
      .get<{ total: number }>('/admin/department-requests?status=PENDING')
      .then((data) => setDepartmentPending(data.total))
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    loadDepartmentPending();
  }, [loadDepartmentPending]);
  const [newFeedback, setNewFeedback] = useState(0);
  const loadNewFeedback = useCallback(() => {
    api
      .get<{ unresolved: number }>('/admin/feedback?status=new')
      .then((data) => setNewFeedback(data.unresolved))
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    loadNewFeedback();
  }, [loadNewFeedback]);
  const [dashboard, setDashboard] = useState<AdminDashboardResponse | null>(null);
  const [health, setHealth] = useState<AdminHealth | null>(null);
  const [importStatus, setImportStatus] = useState<AdminImportStatus | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  // Users
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [usersTotal, setUsersTotal] = useState(0);
  const [usersLoading, setUsersLoading] = useState(true);
  const [usersError, setUsersError] = useState<string | null>(null);
  const [userQuery, setUserQuery] = useState('');
  const [appliedUserQuery, setAppliedUserQuery] = useState('');
  const [userPage, setUserPage] = useState(0);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);

  // Quality queue
  const [quality, setQuality] = useState<QualityQuestion[]>([]);
  const [qualityTotal, setQualityTotal] = useState(0);
  const [qualityLoading, setQualityLoading] = useState(true);
  const [qualityError, setQualityError] = useState<string | null>(null);
  const [qualityFlag, setQualityFlag] = useState('all_flagged');
  const [qualityQuery, setQualityQuery] = useState('');
  const [appliedQualityQuery, setAppliedQualityQuery] = useState('');
  const [qualityPage, setQualityPage] = useState(0);

  // Dataset validator
  const [datasetText, setDatasetText] = useState('');
  const [datasetResult, setDatasetResult] = useState<DatasetValidationResult | null>(null);
  const [datasetError, setDatasetError] = useState<string | null>(null);
  const [validating, setValidating] = useState(false);
  const [datasetFileName, setDatasetFileName] = useState<string | null>(null);

  const loadOverview = useCallback(async (withSpinner = true) => {
    if (withSpinner) setOverviewLoading(true);
    else setRefreshing(true);
    setOverviewError(null);
    try {
      const [dashboardData, healthData, importData] = await Promise.all([
        api.get<AdminDashboardResponse>('/admin/dashboard'),
        api.get<AdminHealth>('/admin/health').catch(() => null),
        api.get<AdminImportStatus>('/admin/import-status').catch(() => null)
      ]);
      setDashboard(dashboardData);
      setHealth(healthData);
      setImportStatus(importData);
    } catch (err) {
      setOverviewError(getErrorMessage(err, 'Could not load the admin dashboard.'));
    } finally {
      setOverviewLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  // Debounce the user search.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setAppliedUserQuery(userQuery.trim());
      setUserPage(0);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [userQuery]);

  const loadUsers = useCallback(async () => {
    setUsersLoading(true);
    setUsersError(null);
    try {
      const params = new URLSearchParams({
        limit: String(PAGE_SIZE),
        offset: String(userPage * PAGE_SIZE)
      });
      if (appliedUserQuery) params.set('query', appliedUserQuery);
      const data = await api.get<{ users: AdminUser[]; total: number; limit: number; offset: number }>(`/admin/users?${params.toString()}`);
      setUsers(data.users);
      setUsersTotal(data.total);
    } catch (err) {
      setUsersError(getErrorMessage(err, 'Could not load users.'));
    } finally {
      setUsersLoading(false);
    }
  }, [appliedUserQuery, userPage]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  // Debounce the quality search.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setAppliedQualityQuery(qualityQuery.trim());
      setQualityPage(0);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [qualityQuery]);

  const loadQuality = useCallback(async () => {
    setQualityLoading(true);
    setQualityError(null);
    try {
      const params = new URLSearchParams({
        flag: qualityFlag,
        limit: String(PAGE_SIZE),
        offset: String(qualityPage * PAGE_SIZE)
      });
      if (appliedQualityQuery) params.set('query', appliedQualityQuery);
      const data = await api.get<{ questions: QualityQuestion[]; total: number; limit: number; offset: number }>(
        `/admin/quality-questions?${params.toString()}`
      );
      setQuality(data.questions);
      setQualityTotal(data.total);
    } catch (err) {
      setQualityError(getErrorMessage(err, 'Could not load the quality queue.'));
    } finally {
      setQualityLoading(false);
    }
  }, [appliedQualityQuery, qualityFlag, qualityPage]);

  useEffect(() => {
    void loadQuality();
  }, [loadQuality]);

  const updateUser = async (user: AdminUser, patch: { isAdmin?: boolean; isActive?: boolean }) => {
    setBusyUserId(user.id);
    try {
      const data = await api.patch<{ user: AdminUser }>(`/admin/users/${user.id}`, patch);
      setUsers((prev) => prev.map((u) => (u.id === user.id ? { ...u, ...data.user } : u)));
      toast.success('User updated', `${data.user.displayName} · ${data.user.isAdmin ? 'administrator' : 'student'}${data.user.isActive ? '' : ' · deactivated'}`);
    } catch (err) {
      toast.error('Could not update the user', getErrorMessage(err));
    } finally {
      setBusyUserId(null);
    }
  };

  const runValidation = async () => {
    setDatasetError(null);
    setDatasetResult(null);
    let parsed: unknown;
    try {
      parsed = JSON.parse(datasetText);
    } catch {
      setDatasetError('The pasted text is not valid JSON.');
      return;
    }
    const questions = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { questions?: unknown }).questions)
        ? (parsed as { questions: unknown[] }).questions
        : null;
    if (!questions) {
      setDatasetError('Send a JSON array of questions, or an object with a "questions" array.');
      return;
    }
    if (questions.length === 0) {
      setDatasetError('The dataset array is empty.');
      return;
    }
    if (questions.length > 2000) {
      setDatasetError('Datasets larger than 2000 questions are not accepted through the browser validator.');
      return;
    }
    if (datasetText.length > 5 * 1024 * 1024) {
      setDatasetError('The dataset exceeds the 5 MB request limit.');
      return;
    }
    setValidating(true);
    try {
      const result = await api.post<DatasetValidationResult>('/admin/validate-dataset', questions);
      setDatasetResult(result);
      if (result.valid) toast.success('Dataset is valid', `${result.summary.totalQuestions} questions passed validation.`);
      else toast.info('Validation found issues', `${result.summary.errorCount} errors and ${result.summary.warningCount} warnings.`);
    } catch (err) {
      setDatasetError(getErrorMessage(err, 'Could not validate the dataset.'));
    } finally {
      setValidating(false);
    }
  };

  const onFile = async (file: File | null) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setDatasetError('The selected file exceeds the 5 MB request limit.');
      return;
    }
    try {
      const text = await file.text();
      setDatasetText(text);
      setDatasetFileName(file.name);
      setDatasetResult(null);
      setDatasetError(null);
    } catch {
      setDatasetError('Could not read the selected file.');
    }
  };

  const yearRows = useMemo(() => {
    const rows = importStatus?.questionsByYear ?? dashboard?.questionsByYear ?? [];
    return [...rows].sort((a, b) => b.year - a.year);
  }, [dashboard, importStatus]);

  const maxYearQuestions = Math.max(1, ...yearRows.map((row) => row.questions));

  if (overviewLoading && !dashboard) return <PageSkeleton />;

  if (overviewError && !dashboard) {
    return (
      <Card>
        <ErrorState message={overviewError} onRetry={() => void loadOverview()} />
      </Card>
    );
  }

  if (!dashboard) return null;

  const usersPageCount = Math.max(1, Math.ceil(usersTotal / PAGE_SIZE));
  const qualityPageCount = Math.max(1, Math.ceil(qualityTotal / PAGE_SIZE));

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={<><ShieldCheck className="h-3.5 w-3.5" /> Administrator</>}
        title="Admin console"
        description="Real platform health, content-quality signals and user management. Dataset validation is a dry run — it never writes to the database."
        actions={
          <Button variant="outline" size="sm" loading={refreshing} onClick={() => void loadOverview(false)} leftIcon={<RefreshCw className="h-4 w-4" />}>
            Refresh
          </Button>
        }
      />

      <Tabs
        value={tab}
        onChange={(value) => setTab(value)}
        tabs={[
          { value: 'overview', label: 'Overview', icon: <Gauge className="h-3.5 w-3.5" /> },
          { value: 'users', label: 'Users', count: usersTotal, icon: <Users className="h-3.5 w-3.5" /> },
          { value: 'departments', label: 'Department requests', count: departmentPending, icon: <GraduationCap className="h-3.5 w-3.5" /> },
          { value: 'feedback', label: 'Feedback', count: newFeedback, icon: <MessageSquareHeart className="h-3.5 w-3.5" /> },
          { value: 'engagement', label: 'Engagement', icon: <Megaphone className="h-3.5 w-3.5" /> },
          { value: 'videos', label: 'Video lessons', icon: <Video className="h-3.5 w-3.5" /> },
          { value: 'security', label: 'Security alerts', icon: <ShieldAlert className="h-3.5 w-3.5" /> },
          { value: 'billing', label: 'Subscriptions & payments', icon: <Zap className="h-3.5 w-3.5" /> },
          { value: 'quality', label: 'Content quality', count: dashboard.contentQuality.flaggedQuestions, icon: <ShieldAlert className="h-3.5 w-3.5" /> },
          { value: 'dataset', label: 'Dataset validator', icon: <FileJson className="h-3.5 w-3.5" /> },
          { value: 'system', label: 'System', icon: <Server className="h-3.5 w-3.5" /> }
        ]}
        className="w-full"
      />

      {tab === 'overview' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Total users" value={formatNumber(dashboard.stats.totalUsers)} hint={`${formatNumber(dashboard.stats.activeUsers7d)} active in 7 days`} icon={<Users className="h-5 w-5" />} tone="brand" />
            <StatCard label="Questions" value={formatNumber(dashboard.stats.totalQuestions)} hint={`${formatNumber(dashboard.stats.totalAttempts)} graded attempts`} icon={<BookOpen className="h-5 w-5" />} tone="info" />
            <StatCard label="Submitted mocks" value={formatNumber(dashboard.stats.submittedMocks)} hint={`${formatNumber(dashboard.stats.totalXpAwarded)} XP in ledger`} icon={<Zap className="h-5 w-5" />} tone="success" />
            <StatCard label="Saved content" value={formatNumber(dashboard.stats.totalBookmarks + dashboard.stats.totalNotes)} hint={`${formatNumber(dashboard.stats.totalBookmarks)} bookmarks · ${formatNumber(dashboard.stats.totalNotes)} notes`} icon={<Layers className="h-5 w-5" />} tone="violet" />
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader title="Questions by year" description="Imported sessions and question volume" icon={<BarChart3 className="h-4 w-4" />} />
              <CardBody className="space-y-2 pt-3">
                {yearRows.length === 0 ? (
                  <p className="py-3 text-center text-xs text-muted-foreground">No sessions imported.</p>
                ) : (
                  yearRows.map((row) => (
                    <div key={row.year} className="flex items-center gap-2.5">
                      <span className="w-10 shrink-0 text-2xs font-semibold tabular-nums text-foreground">{row.year}</span>
                      <ProgressBar value={row.questions} max={maxYearQuestions} className="flex-1" barClassName="h-2" tone="brand" />
                      <span className="w-20 shrink-0 text-right text-2xs tabular-nums text-muted-foreground">
                        {formatNumber(row.questions)} Q · {row.sessions} S
                      </span>
                    </div>
                  ))
                )}
              </CardBody>
            </Card>
            <Card>
              <CardHeader title="Recent users" description="Newest accounts" icon={<Users className="h-4 w-4" />} />
              <CardBody className="pt-2">
                {dashboard.recentUsers.length === 0 ? (
                  <p className="py-4 text-center text-xs text-muted-foreground">No users yet.</p>
                ) : (
                  <ul className="divide-y divide-border">
                    {dashboard.recentUsers.map((user) => (
                      <li key={user.id} className="py-2">
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-xs font-medium text-foreground">{user.displayName}</p>
                          {user.isAdmin ? <Badge tone="violet">admin</Badge> : user.isActive ? <Badge tone="success">active</Badge> : <Badge tone="danger">inactive</Badge>}
                        </div>
                        <p className="truncate text-2xs text-muted-foreground">{user.email} · joined {relativeTime(user.createdAt)}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </CardBody>
            </Card>
          </div>
        </div>
      ) : null}

      {tab === 'users' ? (
        <Card>
          <CardHeader
            title="Users"
            description={`${formatNumber(usersTotal)} accounts · promote admins or deactivate accounts`}
            icon={<Users className="h-4 w-4" />}
            action={
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={userQuery}
                  onChange={(e) => setUserQuery(e.target.value)}
                  placeholder="Search name or email…"
                  className="h-9 pl-8 text-xs"
                  aria-label="Search users"
                />
              </div>
            }
          />
          <CardBody className="pt-2">
            {usersLoading ? (
              <div className="flex items-center justify-center gap-2 py-10 text-xs text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading users…
              </div>
            ) : usersError ? (
              <ErrorState message={usersError} onRetry={() => void loadUsers()} />
            ) : users.length === 0 ? (
              <EmptyState icon={<Users className="h-6 w-6" />} title="No users match" description="Try a different search term." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-border text-2xs uppercase tracking-wider text-muted-foreground">
                      <th className="py-2 pr-2 font-semibold">User</th>
                      <th className="py-2 pr-2 font-semibold">Role</th>
                      <th className="py-2 pr-2 font-semibold">Level / XP</th>
                      <th className="py-2 pr-2 font-semibold">Activity</th>
                      <th className="py-2 pr-2 font-semibold">Joined</th>
                      <th className="py-2 text-right font-semibold">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.map((user) => {
                      const isSelf = user.id === currentUser?.id;
                      return (
                        <tr key={user.id} className="border-b border-border/60 last:border-0">
                          <td className="py-2.5 pr-2">
                            <p className="font-medium text-foreground">
                              {user.displayName} {isSelf ? <span className="text-2xs text-muted-foreground">(you)</span> : null}
                            </p>
                            <p className="text-2xs text-muted-foreground">{user.email}</p>
                            {user.targetExamYear || user.targetDepartment ? (
                              <p className="text-2xs text-muted-foreground">{user.targetDepartment ?? ''} {user.targetExamYear ?? ''}</p>
                            ) : null}
                          </td>
                          <td className="py-2.5 pr-2">
                            <div className="flex flex-col gap-1">
                              {user.isAdmin ? <Badge tone="violet" icon={<ShieldCheck className="h-2.5 w-2.5" />}>admin</Badge> : <Badge tone="neutral">student</Badge>}
                              {user.isActive ? <Badge tone="success">active</Badge> : <Badge tone="danger">inactive</Badge>}
                            </div>
                          </td>
                          <td className="py-2.5 pr-2">
                            <p className="font-semibold tabular-nums text-foreground">
                              Lv {user.progress?.level.level ?? 1} · {formatNumber(user.progress?.totalXP ?? 0)} XP
                            </p>
                            <p className="text-2xs text-muted-foreground">{user.progress?.levelName ?? 'Beginner'}</p>
                          </td>
                          <td className="py-2.5 pr-2">
                            <p className="tabular-nums text-foreground">
                              {user.counts?.attempts ?? 0} attempts · {user.counts?.mockTests ?? 0} mocks
                            </p>
                            <p className="text-2xs text-muted-foreground">
                              {user.counts?.bookmarks ?? 0} bookmarks · {user.counts?.notes ?? 0} notes
                            </p>
                          </td>
                          <td className="py-2.5 pr-2 text-2xs text-muted-foreground">{relativeTime(user.createdAt)}</td>
                          <td className="py-2.5">
                            <div className="flex items-center justify-end gap-1">
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={isSelf || busyUserId === user.id}
                                loading={busyUserId === user.id}
                                onClick={() => void updateUser(user, { isAdmin: !user.isAdmin })}
                                leftIcon={user.isAdmin ? <UserX className="h-3.5 w-3.5" /> : <UserCheck className="h-3.5 w-3.5" />}
                                title={isSelf ? 'You cannot change your own admin role' : undefined}
                              >
                                {user.isAdmin ? 'Demote' : 'Promote'}
                              </Button>
                              <Button
                                size="sm"
                                variant={user.isActive ? 'ghost' : 'outline'}
                                disabled={isSelf || busyUserId === user.id}
                                onClick={() => void updateUser(user, { isActive: !user.isActive })}
                                leftIcon={user.isActive ? <UserX className="h-3.5 w-3.5" /> : <UserCheck className="h-3.5 w-3.5" />}
                              >
                                {user.isActive ? 'Deactivate' : 'Activate'}
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            <div className="mt-3 flex items-center justify-between border-t border-border pt-3">
              <p className="text-2xs text-muted-foreground">
                Page {userPage + 1} of {usersPageCount} · {formatNumber(usersTotal)} users
              </p>
              <div className="flex items-center gap-1.5">
                <Button size="sm" variant="outline" disabled={userPage === 0} onClick={() => setUserPage((p) => Math.max(0, p - 1))} leftIcon={<ChevronLeft className="h-3.5 w-3.5" />}>
                  Prev
                </Button>
                <Button size="sm" variant="outline" disabled={userPage >= usersPageCount - 1} onClick={() => setUserPage((p) => Math.min(usersPageCount - 1, p + 1))} rightIcon={<ChevronRight className="h-3.5 w-3.5" />}>
                  Next
                </Button>
              </div>
            </div>

            <InlineNotice tone="warning" title="Role changes are live">
              Promotion grants full admin access immediately. You cannot remove your own admin role or deactivate your own
              account — the server rejects both.
            </InlineNotice>
          </CardBody>
        </Card>
      ) : null}

      {tab === 'feedback' ? <FeedbackPanel onChanged={loadNewFeedback} /> : null}
      {tab === 'videos' ? <VideoPanel /> : null}
      {tab === 'engagement' ? <EngagementPanel /> : null}
      {tab === 'security' ? <SecurityPanel /> : null}
      {tab === 'billing' ? <BillingPanel /> : null}
      {tab === 'departments' ? <DepartmentPanel onChanged={loadDepartmentPending} /> : null}

      {tab === 'quality' ? (
        <Card>
          <CardHeader
            title="Content quality queue"
            description="Questions whose stored answer keys or media need a human check"
            icon={<ShieldAlert className="h-4 w-4" />}
            action={
              <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center">
                <Select value={qualityFlag} onChange={(e) => { setQualityFlag(e.target.value); setQualityPage(0); }} className="h-9 text-xs">
                  {QUALITY_FLAGS.map((flag) => (
                    <option key={flag.value} value={flag.value}>{flag.label}</option>
                  ))}
                </Select>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={qualityQuery}
                    onChange={(e) => setQualityQuery(e.target.value)}
                    placeholder="Search text or subject…"
                    className="h-9 pl-8 text-xs"
                    aria-label="Search quality queue"
                  />
                </div>
              </div>
            }
          />
          <CardBody className="pt-2">
            {qualityLoading ? (
              <div className="flex items-center justify-center gap-2 py-10 text-xs text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading the queue…
              </div>
            ) : qualityError ? (
              <ErrorState message={qualityError} onRetry={() => void loadQuality()} />
            ) : quality.length === 0 ? (
              <EmptyState icon={<CheckCircle2 className="h-6 w-6" />} title="Nothing flagged in this view" description="The stored dataset has no questions matching this quality flag." />
            ) : (
              <ul className="divide-y divide-border">
                {quality.map((question) => (
                  <li key={question.id} className="py-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-2xs font-semibold text-foreground">
                        {question.year} · {question.paperCode} · Session {question.sessionNumber} · Q{question.questionNumber}
                      </span>
                      <Badge tone="info">{question.type}</Badge>
                      <Badge tone="neutral">{question.marks} mark{question.marks === 1 ? '' : 's'}</Badge>
                      <Badge tone="neutral">{question.section}</Badge>
                      {question.subjectName ? <span className="text-2xs text-muted-foreground">{question.subjectName}</span> : null}
                      {question.topicName ? <span className="text-2xs text-muted-foreground">· {question.topicName}</span> : null}
                    </div>
                    <p className="mt-1 line-clamp-3 text-xs leading-5 text-foreground">
                      {question.questionText.replace(/\s+/g, ' ')}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      {question.answerKeys.length === 0 ? (
                        <Badge tone="danger">No key</Badge>
                      ) : (
                        question.answerKeys.map((key, index) => (
                          <span key={`${key.answer}-${index}`} className="inline-flex items-center gap-1 rounded-md border border-border bg-surface/50 px-1.5 py-0.5">
                            <span className="font-mono text-2xs font-semibold text-foreground">{key.answer}</span>
                            {key.isAlternate ? <span className="text-2xs text-info">alt</span> : null}
                            <Badge tone={verificationTone(key.verificationStatus)} className="!px-1 !py-0 !text-2xs">
                              {key.verificationStatus}
                            </Badge>
                          </span>
                        ))
                      )}
                      <span className={cn('text-2xs', question.hasExplanation ? 'text-success' : 'text-warning')}>
                        {question.hasExplanation ? 'Explanation present' : 'No explanation'}
                      </span>
                      {question.optionCount > 0 ? (
                        <span className={cn('text-2xs', question.optionExplanationCount >= question.optionCount ? 'text-success' : 'text-muted-foreground')}>
                          {question.optionExplanationCount}/{question.optionCount} option notes
                        </span>
                      ) : null}
                      {question.diagramDescription ? <span className="text-2xs text-info">diagram description</span> : null}
                    </div>
                    {question.explanationExcerpt ? (
                      <p className="mt-1 line-clamp-2 text-2xs leading-snug text-muted-foreground">{question.explanationExcerpt}</p>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}

            <div className="mt-3 flex items-center justify-between border-t border-border pt-3">
              <p className="text-2xs text-muted-foreground">
                Page {qualityPage + 1} of {qualityPageCount} · {formatNumber(qualityTotal)} flagged questions
              </p>
              <div className="flex items-center gap-1.5">
                <Button size="sm" variant="outline" disabled={qualityPage === 0} onClick={() => setQualityPage((p) => Math.max(0, p - 1))} leftIcon={<ChevronLeft className="h-3.5 w-3.5" />}>
                  Prev
                </Button>
                <Button size="sm" variant="outline" disabled={qualityPage >= qualityPageCount - 1} onClick={() => setQualityPage((p) => Math.min(qualityPageCount - 1, p + 1))} rightIcon={<ChevronRight className="h-3.5 w-3.5" />}>
                  Next
                </Button>
              </div>
            </div>
          </CardBody>
        </Card>
      ) : null}

      {tab === 'dataset' ? (
        <div className="space-y-4">
          <Card>
            <CardHeader
              title="Dataset dry-run validator"
              description="Paste or upload a JSON array. Validation runs in memory and writes nothing to the database."
              icon={<FileJson className="h-4 w-4" />}
            />
            <CardBody className="space-y-3 pt-3">
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-surface/60 px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-primary/40">
                  <Upload className="h-3.5 w-3.5" />
                  Choose JSON file
                  <input
                    type="file"
                    accept=".json,application/json"
                    className="hidden"
                    onChange={(e) => void onFile(e.target.files?.[0] ?? null)}
                  />
                </label>
                {datasetFileName ? <span className="text-2xs text-muted-foreground">{datasetFileName}</span> : null}
                <span className="text-2xs text-muted-foreground">Max 2000 questions · 5 MB request limit</span>
              </div>

              <Field label="Dataset JSON" hint="An array of question objects, or an object with a questions array.">
                <Textarea
                  value={datasetText}
                  onChange={(e) => {
                    setDatasetText(e.target.value);
                    setDatasetResult(null);
                    setDatasetError(null);
                  }}
                  placeholder={'[\n  {\n    "question_number": 1,\n    "type": "MCQ",\n    ...\n  }\n]'}
                  className="min-h-[260px] font-mono text-2xs leading-5"
                  spellCheck={false}
                />
              </Field>

              {datasetError ? (
                <p className="rounded-lg border border-destructive/30 bg-destructive/8 px-2.5 py-2 text-xs text-destructive">{datasetError}</p>
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                <p className="text-2xs text-muted-foreground">{datasetText.length.toLocaleString()} characters pasted</p>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    onClick={() => {
                      setDatasetText('');
                      setDatasetResult(null);
                      setDatasetError(null);
                      setDatasetFileName(null);
                    }}
                  >
                    Clear
                  </Button>
                  <Button loading={validating} onClick={() => void runValidation()} leftIcon={<ShieldCheck className="h-4 w-4" />} disabled={!datasetText.trim()}>
                    Validate dataset
                  </Button>
                </div>
              </div>
            </CardBody>
          </Card>

          {datasetResult ? (
            <Card>
              <CardHeader
                title={datasetResult.valid ? 'Dataset passed validation' : 'Dataset has issues'}
                description={datasetResult.note}
                icon={datasetResult.valid ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
                action={<Badge tone={datasetResult.valid ? 'success' : 'danger'}>{datasetResult.valid ? 'Valid' : 'Invalid'}</Badge>}
              />
              <CardBody className="space-y-3 pt-3">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
                  {[
                    { label: 'Questions', value: formatNumber(datasetResult.summary.totalQuestions) },
                    { label: 'Total marks', value: formatNumber(datasetResult.summary.totalMarks) },
                    { label: 'Unique identities', value: formatNumber(datasetResult.summary.uniqueQuestionIdentities) },
                    { label: 'Errors / warnings', value: `${datasetResult.summary.errorCount} / ${datasetResult.summary.warningCount}` }
                  ].map((row) => (
                    <div key={row.label} className="rounded-xl border border-border bg-surface/40 px-2.5 py-2">
                      <p className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">{row.label}</p>
                      <p className="mt-0.5 font-display text-lg font-bold text-foreground">{row.value}</p>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="info">MCQ {datasetResult.summary.byType.MCQ}</Badge>
                  <Badge tone="info">MSQ {datasetResult.summary.byType.MSQ}</Badge>
                  <Badge tone="info">NAT {datasetResult.summary.byType.NAT}</Badge>
                  {Object.entries(datasetResult.summary.errorCountByField).map(([field, count]) => (
                    <Badge key={field} tone="danger">{field}: {count}</Badge>
                  ))}
                </div>

                {datasetResult.errors.length > 0 ? (
                  <div>
                    <p className="mb-1 text-2xs font-bold uppercase tracking-wider text-destructive">Errors</p>
                    <ul className="max-h-64 space-y-1 overflow-y-auto">
                      {datasetResult.errors.map((issue, index) => (
                        <li key={`e-${index}`} className="rounded-lg border border-destructive/25 bg-destructive/6 px-2 py-1.5 text-2xs leading-snug">
                          <span className="font-semibold text-destructive">#{issue.questionNumber ?? issue.index} · {issue.field}:</span>{' '}
                          <span className="text-muted-foreground">{issue.message}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {datasetResult.warnings.length > 0 ? (
                  <div>
                    <p className="mb-1 text-2xs font-bold uppercase tracking-wider text-warning">Warnings</p>
                    <ul className="max-h-64 space-y-1 overflow-y-auto">
                      {datasetResult.warnings.map((issue, index) => (
                        <li key={`w-${index}`} className="rounded-lg border border-warning/25 bg-warning/6 px-2 py-1.5 text-2xs leading-snug">
                          <span className="font-semibold text-warning">#{issue.questionNumber ?? issue.index} · {issue.field}:</span>{' '}
                          <span className="text-muted-foreground">{issue.message}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {datasetResult.truncated ? (
                  <p className="text-2xs text-warning">The issue list was truncated. Fix the reported errors and validate again.</p>
                ) : null}
              </CardBody>
            </Card>
          ) : null}
        </div>
      ) : null}

      {tab === 'system' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="API status"
              value={health?.status ?? 'unknown'}
              hint={health ? `DB ${health.database} · ${health.dbLatencyMs} ms` : 'Health endpoint unavailable'}
              icon={<Activity className="h-5 w-5" />}
              tone={health?.status === 'healthy' ? 'success' : 'danger'}
            />
            <StatCard label="Questions" value={formatNumber(health?.counts.questions ?? importStatus?.totalQuestions ?? 0)} hint="Rows in the bank" icon={<Database className="h-5 w-5" />} tone="brand" />
            <StatCard label="Users" value={formatNumber(health?.counts.users ?? 0)} hint={`${formatNumber(health?.counts.attempts ?? 0)} attempts`} icon={<Users className="h-5 w-5" />} tone="info" />
            <StatCard label="Uptime" value={health ? `${Math.floor(health.runtime.uptimeSeconds / 60)}m` : '—'} hint={health ? `${health.runtime.memoryUsedMb} MB heap used` : 'No runtime data'} icon={<Cpu className="h-5 w-5" />} tone="violet" />
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader title="Runtime" description="Node process and service configuration" icon={<Server className="h-4 w-4" />} />
              <CardBody className="space-y-1.5 pt-3 text-xs">
                {health ? (
                  <>
                    {[
                      { label: 'Node version', value: health.runtime.nodeVersion },
                      { label: 'Environment', value: health.runtime.environment },
                      { label: 'Database', value: `${health.database} · ${health.dbLatencyMs} ms` },
                      { label: 'Heap used', value: `${health.runtime.memoryUsedMb} MB` },
                      { label: 'Resident memory', value: `${health.runtime.memoryTotalMb} MB` },
                      { label: 'Tutor mode', value: health.services.tutorMode },
                      { label: 'LLM configured', value: health.services.tutorLlmConfigured ? 'Yes' : 'No' },
                      { label: 'Checked at', value: formatDateTime(health.timestamp) }
                    ].map((row) => (
                      <div key={row.label} className="flex items-center justify-between gap-2 border-b border-border/60 pb-1 last:border-0">
                        <span className="text-muted-foreground">{row.label}</span>
                        <span className="font-medium text-foreground">{row.value}</span>
                      </div>
                    ))}
                  </>
                ) : (
                  <p className="py-3 text-center text-muted-foreground">Health endpoint did not respond.</p>
                )}
              </CardBody>
            </Card>

            <Card>
              <CardHeader title="Import status" description="What the current dataset actually contains" icon={<HardDrive className="h-4 w-4" />} />
              <CardBody className="space-y-1.5 pt-3 text-xs">
                {importStatus ? (
                  <>
                    {[
                      { label: 'Questions', value: formatNumber(importStatus.totalQuestions) },
                      { label: 'Answer key rows', value: formatNumber(importStatus.answerKeys.totalRows) },
                      { label: 'Questions with keys', value: formatNumber(importStatus.answerKeys.questionsWithKeys) },
                      { label: 'Missing keys', value: formatNumber(importStatus.answerKeys.questionsMissingKeys) },
                      { label: 'Explanations', value: formatNumber(importStatus.explanations.total) },
                      { label: 'Missing explanations', value: formatNumber(importStatus.explanations.missing) },
                      { label: 'MCQ/MSQ missing option notes', value: formatNumber(importStatus.explanations.mcqMsqMissingOptionExplanations) },
                      { label: 'Diagram descriptions', value: `${importStatus.diagrams.withDescription}/${importStatus.diagrams.total}` },
                      { label: 'Diagram files', value: formatNumber(importStatus.diagrams.withFile) },
                      { label: 'Source documents', value: formatNumber(importStatus.sourceDocuments) }
                    ].map((row) => (
                      <div key={row.label} className="flex items-center justify-between gap-2 border-b border-border/60 pb-1 last:border-0">
                        <span className="text-muted-foreground">{row.label}</span>
                        <span className="font-medium text-foreground">{row.value}</span>
                      </div>
                    ))}
                    <p className="pt-1 text-2xs leading-snug text-muted-foreground">{importStatus.datasetNote}</p>
                  </>
                ) : (
                  <p className="py-3 text-center text-muted-foreground">Import status unavailable.</p>
                )}
              </CardBody>
            </Card>
          </div>

          <Card>
            <CardHeader title="Verification breakdown" description="Every stored answer-key verification status" icon={<ShieldCheck className="h-4 w-4" />} />
            <CardBody className="pt-3">
              {(importStatus?.answerKeys.verificationBreakdown ?? dashboard.contentQuality.verificationBreakdown).length === 0 ? (
                <p className="py-3 text-center text-xs text-muted-foreground">No verification metadata.</p>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {(importStatus?.answerKeys.verificationBreakdown ?? dashboard.contentQuality.verificationBreakdown).map((row) => (
                    <div key={row.status} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface/40 px-2.5 py-1.5">
                      <span className="min-w-0 break-words font-mono text-2xs text-muted-foreground">{row.status}</span>
                      <div className="flex shrink-0 items-center gap-1">
                        <Badge tone={verificationTone(row.status)}>{row.questionCount} Q</Badge>
                        <span className="text-2xs text-muted-foreground">{row.keyRows} rows</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardBody>
          </Card>

          <div className="card flex items-start gap-2.5 p-4">
            <Flag className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            <p className="text-xs leading-5 text-muted-foreground">
              This console exposes real counts and health only. There is no seed button, no fake analytics and no destructive
              dataset write path. Dataset validation is strictly a dry run.
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}
