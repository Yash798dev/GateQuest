import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { api } from '../../lib/api';

/** Records that a link from a notification or email was opened (the `ref` it carries). */
export function ClickTracker() {
  const { search } = useLocation();
  useEffect(() => {
    const ref = new URLSearchParams(search).get('ref');
    if (ref && ref !== 'preview' && ref !== 'test') void api.post('/engagement/click', { ref }, { auth: false }).catch(() => undefined);
  }, [search]);
  return null;
}
