import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, LifeBuoy } from 'lucide-react';
import { api, fetchDeviceChallenge, getErrorMessage } from '../../lib/api';
import { buildDeviceProof, describeThisDevice } from '../../lib/deviceKey';
import type { DeviceInfo } from '../../lib/types';
import { AuthLayout } from './AuthLayout';
import { Button } from '../../components/ui/Button';
import { Field, Input, Select, Textarea } from '../../components/ui/Input';
import { InlineNotice } from '../../components/ui/Feedback';

/**
 * Public page (the person cannot sign in on this device - that is why they are here).
 * Step 1: prove the password and pick the device to replace. Step 2: this device signs a proof of its own key.
 * Nothing changes until a GateQuest administrator verifies identity and approves.
 */
export default function DeviceReplacement() {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [oldDeviceId, setOldDeviceId] = useState('');
  const [reason, setReason] = useState('');
  const [contact, setContact] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [doneMessage, setDoneMessage] = useState('');
  const here = describeThisDevice();

  const lookup = async (e: FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError(null);
    setLoading(true);
    try {
      const res = await api.post<{ devices: DeviceInfo[] }>('/auth/device-replacement/devices', { email: email.trim(), password }, { auth: false });
      setDevices(res.devices);
      setOldDeviceId(res.devices[0]?.id ?? '');
      setStep(2);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError(null);
    setLoading(true);
    try {
      const device = await buildDeviceProof(email.trim(), 'replace', fetchDeviceChallenge);
      const res = await api.post<{ message: string }>(
        '/auth/device-replacement',
        { email: email.trim(), password, oldDeviceId, reason: reason.trim(), contactNote: contact.trim() || undefined, device },
        { auth: false }
      );
      setDoneMessage(res.message);
      setStep(3);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      title="Request a device replacement"
      subtitle="Lost a phone, bought a new laptop or reinstalled your system? We verify it is really you before changing anything."
      footer={<Link to="/login" className="font-semibold text-brand hover:underline dark:text-primary">Back to sign in</Link>}
    >
      {step === 1 ? (
        <form onSubmit={lookup} className="space-y-4">
          {error ? <InlineNotice tone="danger" title="Could not continue">{error}</InlineNotice> : null}
          <Field label="Account email" htmlFor="dr-email" required>
            <Input id="dr-email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label="Password" htmlFor="dr-pw" required>
            <Input id="dr-pw" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <Button type="submit" className="w-full" loading={loading} leftIcon={<LifeBuoy className="h-4 w-4" />}>Continue</Button>
        </form>
      ) : null}

      {step === 2 ? (
        <form onSubmit={submit} className="space-y-4">
          {error ? <InlineNotice tone="danger" title="Could not send the request">{error}</InlineNotice> : null}
          <InlineNotice tone="info" title="This device will become the replacement">{here.name} ({here.type})</InlineNotice>
          <Field label="Which registered device should be replaced?" htmlFor="dr-old" required>
            <Select id="dr-old" value={oldDeviceId} onChange={(e) => setOldDeviceId(e.target.value)} required>
              {devices.map((d) => (
                <option key={d.id} value={d.id}>{d.name} · {d.platform} · registered {new Date(d.registeredAt).toLocaleDateString('en-IN')}</option>
              ))}
            </Select>
          </Field>
          <Field label="What happened?" htmlFor="dr-reason" required hint="At least 10 characters.">
            <Textarea id="dr-reason" rows={3} required minLength={10} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. My phone was stolen on 12 March." />
          </Field>
          <Field label="How can we reach you to verify? (optional)" htmlFor="dr-contact" hint="A phone number or WhatsApp. Used only for this verification.">
            <Input id="dr-contact" maxLength={300} value={contact} onChange={(e) => setContact(e.target.value)} />
          </Field>
          <Button type="submit" className="w-full" loading={loading}>Send request</Button>
        </form>
      ) : null}

      {step === 3 ? (
        <div className="space-y-4 text-center">
          <CheckCircle2 className="mx-auto h-10 w-10 text-success" />
          <p className="text-[14px] leading-6 text-foreground">{doneMessage}</p>
          <p className="text-[12.5px] text-muted-foreground">Your trial and Premium dates will not change.</p>
          <Link to="/login"><Button variant="outline">Back to sign in</Button></Link>
        </div>
      ) : null}
    </AuthLayout>
  );
}
