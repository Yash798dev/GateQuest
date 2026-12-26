import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, KeyRound, Mail } from 'lucide-react';
import { api, getErrorMessage } from '../../lib/api';
import { AuthLayout } from './AuthLayout';
import { Button } from '../../components/ui/Button';
import { Field, Input } from '../../components/ui/Input';
import { InlineNotice } from '../../components/ui/Feedback';

interface ForgotResponse {
  success: boolean;
  message: string;
  devResetToken?: string;
}

export default function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ForgotResponse | null>(null);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (loading) return;
    setError(null);
    setLoading(true);
    try {
      const data = await api.post<ForgotResponse>('/auth/forgot-password', { email: email.trim() }, { auth: false });
      setResult(data);
    } catch (err) {
      setError(getErrorMessage(err, 'Could not start the password reset.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      title="Reset your password"
      subtitle="Enter the email on your account and we will start the reset process."
      footer={
        <>
          Remembered it?{' '}
          <Link to="/login" className="font-semibold text-brand hover:underline dark:text-primary">
            Back to sign in
          </Link>
        </>
      }
    >
      {result ? (
        <div className="space-y-4">
          <InlineNotice tone="success" title="Reset requested">
            {result.message}
          </InlineNotice>
          {result.devResetToken ? (
            <div className="rounded-xl border border-warning/30 bg-warning/8 p-3">
              <p className="text-[11px] font-bold uppercase tracking-wider text-warning">Development mode</p>
              <p className="mt-1 text-[12px] leading-5 text-muted-foreground">
                Email delivery is not configured, so the reset token is shown here. It expires in one hour.
              </p>
              <Link to={`/reset-password?token=${encodeURIComponent(result.devResetToken)}`} className="mt-2 block">
                <Button size="sm" variant="outline" className="w-full" rightIcon={<ArrowRight className="h-4 w-4" />}>
                  Continue to reset password
                </Button>
              </Link>
            </div>
          ) : null}
          <Button variant="outline" className="w-full" onClick={() => setResult(null)}>
            Use a different email
          </Button>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4">
          {error ? <InlineNotice tone="danger" title="Request failed">{error}</InlineNotice> : null}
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
          <Button type="submit" className="w-full" loading={loading} leftIcon={<Mail className="h-4 w-4" />}>
            Send reset link
          </Button>
          <p className="flex items-start gap-2 text-[11px] leading-5 text-muted-foreground">
            <KeyRound className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            For your security, we do not reveal whether an email is registered. If it exists, a reset token is created.
          </p>
        </form>
      )}
    </AuthLayout>
  );
}
