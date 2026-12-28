import { useState } from 'react';
import { motion } from 'framer-motion';
import { Bug, Heart, HelpCircle, Lightbulb, MessageSquareHeart, Send, Star } from 'lucide-react';
import { Button } from '../components/ui/Button';
import { Card, CardBody } from '../components/ui/Card';
import { PageHeader } from '../components/ui/PageHeader';
import { Field, Textarea } from '../components/ui/Input';
import { api, getErrorMessage } from '../lib/api';
import { toast } from '../store/toastStore';
import { cn } from '../utils/cn';

const KINDS = [
  { id: 'Idea', icon: Lightbulb, hint: 'What would make GATE QUEST better for you?' },
  { id: 'Problem', icon: Bug, hint: 'What happened, on which page, and what did you expect?' },
  { id: 'Question', icon: HelpCircle, hint: 'What would you like to know?' },
  { id: 'Praise', icon: Heart, hint: 'What is working well for you?' }
] as const;

/** Matches the server's limit. */
const MESSAGE_LIMIT = 1500;

export default function Feedback() {
  const [kind, setKind] = useState<(typeof KINDS)[number]['id']>('Idea');
  const [rating, setRating] = useState(0);
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  const send = async () => {
    if (!message.trim()) {
      toast.info('Write your feedback first', 'A sentence or two is enough.');
      return;
    }
    setSending(true);
    try {
      await api.post('/feedback', { kind, rating: rating || null, message });
      setMessage('');
      setRating(0);
      setSent(true);
      toast.success('Feedback sent', 'Thank you. The team can read it now.');
    } catch (err) {
      // the message stays in the box, so nothing has to be typed again
      toast.error('Could not send your feedback', getErrorMessage(err));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader
        eyebrow="We are listening"
        icon={<MessageSquareHeart className="h-3.5 w-3.5" />}
        title="Feedback"
        description="Tell us what to fix or build next. Your message goes straight to our team."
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
                    'flex flex-col items-center gap-2 rounded-2xl border px-3 py-4 text-sm font-semibold transition-colors',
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
              onChange={(e) => {
                setMessage(e.target.value);
                setSent(false);
              }}
              placeholder={KINDS.find((item) => item.id === kind)?.hint}
              className="min-h-[160px]"
              maxLength={MESSAGE_LIMIT}
              data-testid="feedback-message"
            />
          </Field>
          <p className="!mt-1 text-right text-2xs tabular-nums text-muted-foreground">{message.length} / {MESSAGE_LIMIT}</p>

          <Button size="lg" onClick={() => void send()} loading={sending} leftIcon={<Send className="h-4 w-4" />} data-testid="feedback-send">
            Send feedback
          </Button>
          {sent ? (
            <p role="status" className="text-sm font-medium text-success">
              Your feedback was sent. Thank you.
            </p>
          ) : null}
        </CardBody>
      </Card>
    </div>
  );
}
