import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  Clock,
  KeyRound,
  Lock,
  Save,
  ShieldCheck,
  User as UserIcon
} from 'lucide-react';
import { api, getErrorMessage } from '../lib/api';
import type { HomeResponse, User } from '../lib/types';
import { getInitials } from '../lib/format';
import { PageHeader } from '../components/ui/PageHeader';
import { PreferencesCard } from '../components/engagement/PreferencesCard';
import { Card, CardBody, CardHeader } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Field, Input, Select } from '../components/ui/Input';
import { ErrorState, PageSkeleton } from '../components/ui/Feedback';
import { useAuthStore } from '../store/authStore';
import { toast } from '../store/toastStore';
import { DEPARTMENTS } from '../lib/departments';

export default function Profile() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);
  const logout = useAuthStore((s) => s.logout);

  const [home, setHome] = useState<HomeResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState({
    fullName: '',
    displayName: '',
    avatarUrl: '',
    targetExamYear: '',
    targetDepartment: ''
  });
  const [savingProfile, setSavingProfile] = useState(false);

  const [passwords, setPasswords] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [me, homeData] = await Promise.all([
        api.get<User>('/auth/me'),
        api.get<HomeResponse>('/home')
      ]);
      setUser(me);
      setHome(homeData);
      setForm({
        fullName: me.fullName,
        displayName: me.displayName,
        avatarUrl: me.avatarUrl ?? '',
        targetExamYear: me.targetExamYear ? String(me.targetExamYear) : '',
        targetDepartment: me.targetDepartment === 'EC' ? 'EC' : 'CS'
      });
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load your profile.'));
    } finally {
      setLoading(false);
    }
  }, [setUser]);

  useEffect(() => {
    void load();
  }, [load]);

  const saveProfile = async () => {
    if (form.fullName.trim().length < 2) {
      toast.info('Full name is too short');
      return;
    }
    if (form.displayName.trim().length < 2) {
      toast.info('Display name is too short');
      return;
    }
    if (form.avatarUrl.trim() && !/^https?:\/\//i.test(form.avatarUrl.trim())) {
      toast.info('Avatar URL must start with http:// or https://');
      return;
    }
    setSavingProfile(true);
    try {
      const updated = await api.put<User>('/auth/profile', {
        fullName: form.fullName.trim(),
        displayName: form.displayName.trim(),
        avatarUrl: form.avatarUrl.trim() || null,
        targetExamYear: form.targetExamYear ? Number(form.targetExamYear) : null,
        targetDepartment: form.targetDepartment || null
      });
      setUser(updated);
      const current = updated.targetDepartment === 'EC' ? 'EC' : 'CS';
      const asked = form.targetDepartment !== current;
      setForm((f) => ({ ...f, targetDepartment: current }));
      if (asked) {
        toast.info('Please wait for admin acceptance', 'Your department change request was sent. Nothing changes until it is approved.');
      } else {
        toast.success('Profile updated');
      }
    } catch (err) {
      toast.error('Could not update the profile', getErrorMessage(err));
    } finally {
      setSavingProfile(false);
    }
  };

  const changePassword = async () => {
    setPasswordError(null);
    if (!passwords.currentPassword) {
      setPasswordError('Enter your current password.');
      return;
    }
    if (passwords.newPassword.length < 8) {
      setPasswordError('The new password must be at least 8 characters.');
      return;
    }
    if (passwords.newPassword !== passwords.confirmPassword) {
      setPasswordError('The new password and confirmation do not match.');
      return;
    }
    setChangingPassword(true);
    try {
      await api.post('/auth/change-password', {
        currentPassword: passwords.currentPassword,
        newPassword: passwords.newPassword
      });
      setPasswords({ currentPassword: '', newPassword: '', confirmPassword: '' });
      toast.success('Password changed', 'Use the new password the next time you sign in.');
    } catch (err) {
      setPasswordError(getErrorMessage(err, 'Could not change the password.'));
    } finally {
      setChangingPassword(false);
    }
  };

  const signOut = () => {
    logout();
    navigate('/login', { replace: true });
  };

  if (loading) return <PageSkeleton />;

  if (error || !user) {
    return (
      <Card>
        <ErrorState message={error ?? undefined} onRetry={() => void load()} />
      </Card>
    );
  }

  const progress = user.progress;
  const request = user.departmentRequest;
  const pending = request?.status === 'PENDING';
  const departmentName = (code: string) => DEPARTMENTS.find((d) => d.code === code)?.name ?? code;
  const level = progress?.level ?? home?.level ?? null;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={<><UserIcon className="h-3.5 w-3.5" /> Account</>}
        title="Profile"
        description="Your details and account settings."
        actions={
          <>
            <Button variant="ghost" size="sm" onClick={signOut}>Sign out</Button>
          </>
        }
      />

      <div className="mx-auto grid max-w-3xl grid-cols-1 gap-4">
        {/* Identity + stats */}
        <div className="space-y-4">
          <Card className="overflow-hidden">
            <div className="relative h-24 bg-gradient-to-br from-primary/25 via-primary/10 to-transparent">
              <div className="absolute inset-0 opacity-40 [background-image:radial-gradient(hsl(var(--primary)/0.35)_1px,transparent_1px)] [background-size:14px_14px]" aria-hidden />
            </div>
            <CardBody className="-mt-12 pt-0">
              <div className="flex items-end gap-3">
                <span className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl border-4 border-card bg-primary/15 font-display text-2xl font-bold text-brand shadow-sm dark:text-primary">
                  {user.avatarUrl ? (
                    <img src={user.avatarUrl} alt="" className="h-full w-full object-cover" />
                  ) : (
                    getInitials(user.displayName)
                  )}
                </span>
                <div className="min-w-0 pb-1">
                  <h2 className="truncate font-display text-lg font-bold text-foreground">{user.displayName}</h2>
                  <p className="truncate text-2xs text-muted-foreground">{user.email}</p>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap gap-1.5">
                {user.isAdmin ? <Badge tone="violet" icon={<ShieldCheck className="h-2.5 w-2.5" />}>Administrator</Badge> : null}
                {user.isVerified ? <Badge tone="success" icon={<CheckCircle2 className="h-2.5 w-2.5" />}>Verified</Badge> : <Badge tone="warning">Unverified</Badge>}
                {level ? <Badge tone="brand">Level {level.level} · {level.name}</Badge> : null}
              </div>

            </CardBody>
          </Card>

        </div>

        {/* Forms + XP history */}
        <div className="space-y-4">
          <Card>
            <CardHeader
              title="Edit profile"
              description="Your display name appears on the leaderboard and in shared views"
              icon={<UserIcon className="h-4 w-4" />}
            />
            <CardBody className="pt-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Full name" required>
                  <Input value={form.fullName} onChange={(e) => setForm((f) => ({ ...f, fullName: e.target.value }))} maxLength={120} />
                </Field>
                <Field label="Display name" required>
                  <Input value={form.displayName} onChange={(e) => setForm((f) => ({ ...f, displayName: e.target.value }))} maxLength={60} />
                </Field>
                <Field label="Avatar URL" hint="Optional. Must start with http:// or https://" className="sm:col-span-2">
                  <Input value={form.avatarUrl} onChange={(e) => setForm((f) => ({ ...f, avatarUrl: e.target.value }))} placeholder="https://example.com/avatar.png" />
                </Field>
                <Field label="Target exam year">
                  <Select value={form.targetExamYear} onChange={(e) => setForm((f) => ({ ...f, targetExamYear: e.target.value }))}>
                    <option value="">Not set</option>
                    {Array.from({ length: 8 }).map((_, i) => {
                      const year = new Date().getFullYear() + i;
                      return <option key={year} value={year}>{year}</option>;
                    })}
                  </Select>
                </Field>
                <Field label="Department" hint={pending ? 'Locked while your request is being reviewed.' : 'Set at registration. A change needs admin approval.'}>
                  <Select value={form.targetDepartment} disabled={pending} onChange={(e) => setForm((f) => ({ ...f, targetDepartment: e.target.value }))}>
                    {DEPARTMENTS.map((dept) => (
                      <option key={dept.code} value={dept.code}>{dept.name}</option>
                    ))}
                  </Select>
                </Field>
              </div>
              {request && pending ? (
                <div role="status" className="mt-4 flex items-start gap-2.5 rounded-xl border border-warning/40 bg-warning/10 px-3.5 py-3">
                  <Clock className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                  <p className="text-xs leading-5 text-foreground">
                    <span className="font-semibold">Waiting for admin acceptance.</span> You asked to move to{' '}
                    {departmentName(request.toDepartment)}. You keep your current department until an admin approves it.
                  </p>
                </div>
              ) : request?.status === 'REJECTED' ? (
                <p className="mt-4 flex items-start gap-2 text-xs leading-5 text-muted-foreground">
                  <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  Your request to move to {departmentName(request.toDepartment)} was declined.
                  {request.decisionNote ? ` ${request.decisionNote}` : ''}
                </p>
              ) : null}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                <p className="text-2xs text-muted-foreground">Email changes are not supported from this screen.</p>
                <Button loading={savingProfile} onClick={() => void saveProfile()} leftIcon={<Save className="h-4 w-4" />}>Save changes</Button>
              </div>
            </CardBody>
          </Card>

          <details className="group">
            <summary className="card cursor-pointer list-none px-4 py-3 text-sm font-semibold text-foreground">Change password</summary>
            <div className="mt-3">
            <Card>
              <CardHeader title="Change password" description="At least 8 characters" icon={<KeyRound className="h-4 w-4" />} />
              <CardBody className="space-y-3 pt-3">
                <Field label="Current password" required>
                  <Input
                    type="password"
                    value={passwords.currentPassword}
                    onChange={(e) => setPasswords((p) => ({ ...p, currentPassword: e.target.value }))}
                    autoComplete="current-password"
                  />
                </Field>
                <Field label="New password" required>
                  <Input
                    type="password"
                    value={passwords.newPassword}
                    onChange={(e) => setPasswords((p) => ({ ...p, newPassword: e.target.value }))}
                    autoComplete="new-password"
                  />
                </Field>
                <Field label="Confirm new password" required>
                  <Input
                    type="password"
                    value={passwords.confirmPassword}
                    onChange={(e) => setPasswords((p) => ({ ...p, confirmPassword: e.target.value }))}
                    autoComplete="new-password"
                  />
                </Field>
                {passwordError ? <p className="rounded-lg border border-destructive/30 bg-destructive/8 px-2.5 py-1.5 text-2xs text-destructive">{passwordError}</p> : null}
                <Button className="w-full" loading={changingPassword} onClick={() => void changePassword()} leftIcon={<KeyRound className="h-4 w-4" />}>
                  Update password
                </Button>
              </CardBody>
            </Card>
            </div>
          </details>
        </div>
      </div>
      <PreferencesCard />
    </div>
  );
}
