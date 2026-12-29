import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, UserPlus } from 'lucide-react';
import { useAuthStore } from '../../store/authStore';
import { toast } from '../../store/toastStore';
import { AuthLayout, PasswordStrength } from './AuthLayout';
import { Button } from '../../components/ui/Button';
import { Field, Input, Select } from '../../components/ui/Input';
import { AuthErrorNotice } from './AuthErrors';
import { DEPARTMENTS } from '../../lib/departments';

const YEARS = [2027, 2028, 2029, 2030];

export default function Register() {
  const register = useAuthStore((s) => s.register);
  const navigate = useNavigate();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [targetYear, setTargetYear] = useState('2027');
  const [department, setDepartment] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (loading) return;
    setError(null);
    if (password.length < 8) {
      setError(new Error('Password must be at least 8 characters long.'));
      return;
    }
    if (password !== confirm) {
      setError(new Error('The two passwords do not match.'));
      return;
    }
    if (!department) {
      setError(new Error('Please select your department.'));
      return;
    }
    setLoading(true);
    try {
      const user = await register({
        fullName: fullName.trim(),
        email: email.trim(),
        password,
        targetExamYear: Number(targetYear),
        targetDepartment: department
      });
      toast.success(`Welcome, ${user.displayName.split(' ')[0]}`, 'Your first daily quests are live.');
      navigate('/app', { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      title="Create your account"
      subtitle="Start with a free account. Your progress, notes and streaks are saved automatically."
      footer={
        <>
          Already have an account?{' '}
          <Link to="/login" className="font-semibold text-brand hover:underline dark:text-primary">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} className="space-y-4">
        {error ? <AuthErrorNotice error={error} fallback="Could not create your account." title="Could not register" /> : null}

        <Field label="Full name" htmlFor="fullName" required>
          <Input
            id="fullName"
            autoComplete="name"
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="e.g. Ananya Sharma"
          />
        </Field>

        <Field label="Email address" htmlFor="email" required>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
          />
        </Field>

        <Field label="Password" htmlFor="password" required hint="Use at least 8 characters.">
          <div className="relative">
            <Input
              id="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Create a password"
              className="pr-11"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-muted-foreground hover:text-foreground"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          {password ? <div className="mt-2"><PasswordStrength password={password} /></div> : null}
        </Field>

        <Field label="Confirm password" htmlFor="confirm" required>
          <Input
            id="confirm"
            type={showPassword ? 'text' : 'password'}
            autoComplete="new-password"
            required
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            placeholder="Repeat your password"
            className={confirm && confirm !== password ? 'border-destructive/60' : undefined}
          />
        </Field>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Target year" htmlFor="year">
            <Select id="year" value={targetYear} onChange={(e) => setTargetYear(e.target.value)}>
              {YEARS.map((year) => (
                <option key={year} value={year}>
                  {year}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Department" htmlFor="department" required>
            <Select id="department" required value={department} onChange={(e) => setDepartment(e.target.value)}>
              <option value="" disabled>
                Select…
              </option>
              {DEPARTMENTS.map((d) => (
                <option key={d.code} value={d.code}>
                  {d.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        <Button type="submit" className="w-full" loading={loading} leftIcon={<UserPlus className="h-4 w-4" />}>
          Create account
        </Button>

        <p className="text-center text-2xs leading-5 text-muted-foreground">
          By creating an account you agree to use the question bank for personal preparation. GATE QUEST is an
          independent tool and is not affiliated with any examination authority. We email you study reminders and daily
          challenges; you can unsubscribe at any time.
        </p>
      </form>
    </AuthLayout>
  );
}
