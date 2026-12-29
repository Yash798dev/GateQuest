import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { MailX } from 'lucide-react';
import { api, getErrorMessage } from '../lib/api';
import { Button } from '../components/ui/Button';
import { Card, CardBody } from '../components/ui/Card';

/** Reached from the email footer; works without signing in. Nothing changes until the button is pressed. */
export default function Unsubscribe() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [state, setState] = useState<'ask' | 'off' | 'on'>('ask');
  const [error, setError] = useState<string | null>(token ? null : 'This link is incomplete.');
  const [busy, setBusy] = useState(false);

  const set = async (resubscribe: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await api.post('/email/unsubscribe', { token, resubscribe }, { auth: false });
      setState(resubscribe ? 'on' : 'off');
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md">
        <CardBody className="p-6 text-center">
          <MailX className="mx-auto h-10 w-10 text-brand dark:text-primary" />
          <h1 className="mt-3 font-display text-xl font-bold text-foreground">
            {state === 'off' ? 'You are unsubscribed' : state === 'on' ? 'You are subscribed again' : 'Unsubscribe from GateQuest emails?'}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {state === 'off' ? 'We will not send you any more reminder or challenge emails.' : 'You can change this at any time in your profile.'}
          </p>
          {error ? <p className="mt-3 text-sm font-medium text-destructive">{error}</p> : null}
          <div className="mt-5 flex flex-col gap-2">
            {state === 'off' ? (
              <Button variant="outline" loading={busy} onClick={() => void set(true)}>Subscribe me again</Button>
            ) : (
              <Button loading={busy} disabled={!token} onClick={() => void set(false)}>Unsubscribe</Button>
            )}
            <Link to="/app" className="text-xs font-semibold text-brand hover:underline dark:text-primary">Go to GateQuest</Link>
          </div>
        </CardBody>
      </Card>
    </main>
  );
}
