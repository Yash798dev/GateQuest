import { Link } from 'react-router-dom';
import { Laptop, ShieldAlert } from 'lucide-react';
import { ApiError, errorCode, getErrorMessage } from '../../lib/api';
import { InlineNotice } from '../../components/ui/Feedback';
import { relativeTime } from '../../lib/format';

/** Turns a sign-in / registration failure into the right explanation. Server messages are shown verbatim. */
export function AuthErrorNotice({ error, fallback, title }: { error: unknown; fallback: string; title: string }) {
  const code = errorCode(error);
  const message = getErrorMessage(error, fallback);
  const data = error instanceof ApiError ? (error.data as { activeDevice?: { name: string; type: string; platform: string }; lastActivityAt?: string }) : undefined;

  if (code === 'ANOTHER_DEVICE_ACTIVE') {
    return (
      <InlineNotice tone="warning" title="Another device is signed in" icon={<Laptop className="h-4 w-4" />}>
        <p>{message}</p>
        {data?.activeDevice ? (
          <p className="mt-1 text-[12px]">
            Active: <span className="font-medium text-foreground">{data.activeDevice.name}</span>
            {data.lastActivityAt ? ` · last activity ${relativeTime(data.lastActivityAt)}` : ''}. Your session on that device was <strong>not</strong> ended.
          </p>
        ) : null}
        <p className="mt-1 text-[12px]">If you no longer have access to it, you can sign in here automatically once it has been idle for a while.</p>
      </InlineNotice>
    );
  }
  if (code === 'DEVICE_LIMIT_EXCEEDED' || code === 'DEVICE_BOUND_TO_OTHER_ACCOUNT' || code === 'DEVICE_REVOKED') {
    return (
      <InlineNotice tone="danger" title={code === 'DEVICE_LIMIT_EXCEEDED' ? 'Device limit reached' : 'This device cannot be used'} icon={<ShieldAlert className="h-4 w-4" />}>
        <p>{message}</p>
        <p className="mt-2">
          <Link to="/device-replacement" className="font-semibold text-brand hover:underline dark:text-primary">Request a device replacement</Link>
        </p>
      </InlineNotice>
    );
  }
  return <InlineNotice tone="danger" title={title}>{message}</InlineNotice>;
}
