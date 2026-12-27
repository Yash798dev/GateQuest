import { useState } from 'react';
import { motion } from 'framer-motion';
import { Bug, Copy, Heart, HelpCircle, Lightbulb, Mail, MessageSquareHeart, Send, Star } from 'lucide-react';
import { Button } from '../components/ui/Button';
import { Card, CardBody } from '../components/ui/Card';
import { PageHeader } from '../components/ui/PageHeader';
import { Field, Textarea } from '../components/ui/Input';
import { departmentLabel } from '../lib/departments';
import { useAuthStore } from '../store/authStore';
import { toast } from '../store/toastStore';
import { cn } from '../utils/cn';

const FEEDBACK_EMAIL = 'codeconqueror798@gmail.com';

const KINDS = [
  { id: 'Idea', icon: Lightbulb, hint: 'What would make GATE QUEST better for you?' },
  { id: 'Problem', icon: Bug, hint: 'What happened, on which page, and what did you expect?' },
  { id: 'Question', icon: HelpCircle, hint: 'What would you like to know?' },
  { id: 'Praise', icon: Heart, hint: 'What is working well for you?' }
] as const;

/** Mail links are cut off by some browsers and mail apps beyond this. */
const MESSAGE_LIMIT = 1500;

export default function Feedback() {
  const department = useAuthStore((s) => s.user?.targetDepartment);
  const [kind, setKind] = useState<(typeof KINDS)[number]['id']>('Idea');
  const [rating, setRating] = useState(0);
  const [message, setMessage] = useState('');

  const subject = `GATE QUEST feedback: ${kind}`;
  const body = [
    message.trim(),
    '',
    '---',
    rating ? `Rating: ${rating}/5` : null,
    `Department: ${departmentLabel(department)}`
  ]
    .filter((line) => line !== null)
    .join('\n');

  const ready = () => {
    if (message.trim()) return true;
    toast.info('Write your feedback first', 'A sentence or two is enough.');
    return false;
  };

  const openGmail = () => {
    if (!ready()) return;
    const url = `https://mail.google.com/mail/?view=cm&fs=1&to=${FEEDBACK_EMAIL}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const openMailApp = () => {
    if (!ready()) return;
    window.location.href = `mailto:${FEEDBACK_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  };

  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${what} copied`);
    } catch {
      toast.error('Could not copy', 'Select the text and copy it manually.');
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader
        eyebrow="We are listening"
        icon={<MessageSquareHeart className="h-3.5 w-3.5" />}
        title="Feedback"
        description="Tell us what to fix or build next. Your message opens as an email, ready to send."
      />

      <Card>
        <CardBody className="space-y-5 p-4 sm:p-6">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4" role="radiogroup" aria-label="Kind of feedback">
            {KINDS.map((item) => {
              const active = kind === item.id;
              return (
                <motion.button
                  key={item.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  whileHover={{ y: -3 }}
                  whileTap={{ scale: 0.96 }}
                  onClick={() => setKind(item.id)}
                  className={cn(
                    'flex flex-col items-center gap-2 rounded-2xl border px-3 py-4 text-[13px] font-semibold transition-colors',
                    active ? 'border-primary bg-primary/15 text-foreground' : 'border-border bg-surface/50 text-muted-foreground hover:text-foreground'
                  )}
                >
                  <item.icon className={cn('h-5 w-5', active && 'text-brand dark:text-primary')} />
                  {item.id}
                </motion.button>
              );
            })}
          </div>

          <div>
            <p className="label">How is GATE QUEST so far? (optional)</p>
            <div className="flex gap-1">
              {[1, 2, 3, 4, 5].map((value) => (
                <motion.button
                  key={value}
                  type="button"
                  whileHover={{ scale: 1.2 }}
                  whileTap={{ scale: 0.85 }}
                  onClick={() => setRating(value === rating ? 0 : value)}
                  className="rounded-lg p-1"
                  aria-label={`${value} star${value === 1 ? '' : 's'}`}
                  aria-pressed={value <= rating}
                >
                  <Star className={cn('h-7 w-7 transition-colors', value <= rating ? 'fill-primary text-primary' : 'text-muted-foreground/50')} />
                </motion.button>
              ))}
            </div>
          </div>

          <Field label="Your message" required>
            <Textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={KINDS.find((item) => item.id === kind)?.hint}
              className="min-h-[160px]"
              maxLength={MESSAGE_LIMIT}
              data-testid="feedback-message"
            />
          </Field>
          <p className="!mt-1 text-right text-[11px] tabular-nums text-muted-foreground">{message.length} / {MESSAGE_LIMIT}</p>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap">
            <Button size="lg" onClick={openGmail} leftIcon={<Send className="h-4 w-4" />} data-testid="feedback-gmail">
              Send with Gmail
            </Button>
            <Button size="lg" variant="outline" onClick={openMailApp} leftIcon={<Mail className="h-4 w-4" />}>
              Use my email app
            </Button>
            <Button size="lg" variant="ghost" onClick={() => ready() && void copy(body, 'Message')} leftIcon={<Copy className="h-4 w-4" />}>
              Copy message
            </Button>
          </div>
        </CardBody>
      </Card>

      <p className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground">
        Or write to us directly at
        <button type="button" onClick={() => void copy(FEEDBACK_EMAIL, 'Email address')} className="inline-flex items-center gap-1.5 font-semibold text-foreground underline-offset-4 hover:underline">
          {FEEDBACK_EMAIL} <Copy className="h-3.5 w-3.5" />
        </button>
      </p>
    </div>
  );
}
