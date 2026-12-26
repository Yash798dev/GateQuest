// Presentation helpers shared across pages.

export function getInitials(name: string | null | undefined): string {
  if (!name) return 'GQ';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'GQ';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return new Intl.NumberFormat('en-IN').format(value);
}

export function formatPercent(value: number | null | undefined, digits = 0): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return `${value.toFixed(digits)}%`;
}

export function formatMarks(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/0$/, '');
}

export function formatDate(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatDateTime(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit'
  });
}

export function relativeTime(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return '—';
  const diffMs = Date.now() - date.getTime();
  const minutes = Math.round(diffMs / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days}d ago`;
  return formatDate(date);
}

export function formatClock(totalSeconds: number | null | undefined): string {
  if (totalSeconds === null || totalSeconds === undefined || Number.isNaN(totalSeconds)) return '--:--';
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function formatDuration(seconds: number | null | undefined): string {
  if (!seconds || seconds <= 0) return '0m';
  const mins = Math.round(seconds / 60);
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

export function formatMinutes(minutes: number | null | undefined): string {
  if (!minutes || minutes <= 0) return '0m';
  if (minutes < 60) return `${Math.round(minutes)}m`;
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return m ? `${h}h ${m}m` : `${h}h`;
}

export const QUESTION_TYPE_LABEL: Record<string, string> = {
  MCQ: 'MCQ',
  MSQ: 'MSQ',
  NAT: 'NAT'
};

export const QUESTION_TYPE_HINT: Record<string, string> = {
  MCQ: 'Single correct option',
  MSQ: 'One or more correct options',
  NAT: 'Numerical answer'
};

export const PRACTICE_MODE_LABEL: Record<string, string> = {
  subject: 'Subject practice',
  topic: 'Topic practice',
  custom: 'Custom practice',
  random: 'Random practice',
  pyq: 'Previous year paper',
  weak: 'Weak areas',
  revision: 'Revision',
  mock: 'Mock test'
};

export function modeLabel(mode: string | null | undefined): string {
  if (!mode) return 'Practice';
  return PRACTICE_MODE_LABEL[mode] ?? mode.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export const DIFFICULTY_TONE: Record<string, 'success' | 'warning' | 'danger'> = {
  Easy: 'success',
  Medium: 'warning',
  Hard: 'danger'
};

export function verificationLabel(statuses: string[] | string | null | undefined): {
  label: string;
  tone: 'success' | 'warning' | 'danger' | 'info' | 'neutral';
  detail: string;
} {
  const list = Array.isArray(statuses) ? statuses : statuses ? [statuses] : [];
  if (list.some((s) => s.includes('conflict'))) {
    return {
      label: 'Key conflict flagged',
      tone: 'danger',
      detail: 'The published key conflicts with an independent calculation. Treat this question’s answer with caution.'
    };
  }
  if (list.some((s) => s.includes('mta'))) {
    return {
      label: 'Marks to all',
      tone: 'warning',
      detail: 'GATE awarded full marks to every candidate for this question.'
    };
  }
  if (list.some((s) => s.includes('requires_visual') || s.includes('specialist_review'))) {
    return {
      label: 'Review recommended',
      tone: 'warning',
      detail: 'The answer was matched to the official key but the explanation needs a visual or specialist review.'
    };
  }
  if (list.some((s) => s.includes('alternate'))) {
    return {
      label: 'Official key + alternate',
      tone: 'info',
      detail: 'The official answer key lists an alternate accepted answer for this question.'
    };
  }
  if (list.some((s) => s.includes('independently'))) {
    return {
      label: 'Verified independently',
      tone: 'success',
      detail: 'The answer matches the official key and was independently re-calculated.'
    };
  }
  if (list.length > 0) {
    return {
      label: 'Official key matched',
      tone: 'success',
      detail: 'The answer was matched against the official GATE answer key.'
    };
  }
  return { label: 'Unverified', tone: 'neutral', detail: 'No verification record is attached to this question.' };
}

export function statusTone(status: string): 'success' | 'warning' | 'danger' | 'info' | 'neutral' {
  switch (status) {
    case 'correct':
      return 'success';
    case 'incorrect':
      return 'danger';
    case 'unattempted':
      return 'neutral';
    case 'in_progress':
      return 'warning';
    case 'submitted':
      return 'success';
    default:
      return 'info';
  }
}

export function truncate(text: string | null | undefined, length = 160): string {
  if (!text) return '';
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > length ? `${clean.slice(0, length).trimEnd()}…` : clean;
}

export function todayISO(): string {
  const now = new Date();
  const offset = now.getTimezoneOffset();
  return new Date(now.getTime() - offset * 60000).toISOString().slice(0, 10);
}

export function addDaysISO(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00`);
  date.setDate(date.getDate() + days);
  const offset = date.getTimezoneOffset();
  return new Date(date.getTime() - offset * 60000).toISOString().slice(0, 10);
}

export function weekdayShort(iso: string): string {
  const date = new Date(`${iso}T00:00:00`);
  return date.toLocaleDateString('en-IN', { weekday: 'short' });
}

export function dayLabel(iso: string): string {
  const date = new Date(`${iso}T00:00:00`);
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

/** Money is handled as integer paise everywhere; only formatted here for display. */
export function formatPrice(paise: number | null | undefined, currency = 'INR'): string {
  if (paise === null || paise === undefined) return '—';
  const major = paise / 100;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency,
    minimumFractionDigits: Number.isInteger(major) ? 0 : 2,
    maximumFractionDigits: 2
  }).format(major);
}

/** "4 days", "6 hours", "12 minutes" for a remaining-time label. */
export function formatRemaining(seconds: number | null | undefined): string {
  const s = Math.max(0, Math.floor(seconds ?? 0));
  const days = Math.floor(s / 86400);
  if (days >= 1) return `${days} day${days === 1 ? '' : 's'}`;
  const hours = Math.floor(s / 3600);
  if (hours >= 1) return `${hours} hour${hours === 1 ? '' : 's'}`;
  const minutes = Math.max(1, Math.floor(s / 60));
  return `${minutes} minute${minutes === 1 ? '' : 's'}`;
}
