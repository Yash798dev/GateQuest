import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  Bot,
  BookOpen,
  FileText,
  Lightbulb,
  Loader2,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  User
} from 'lucide-react';
import { api, getErrorMessage, isPremiumRequired } from '../lib/api';
import { PremiumLock } from '../components/premium/PremiumUI';
import { useAccessStore } from '../store/accessStore';
import type { QuestionDetailResponse, TutorResponse, TutorSource } from '../lib/types';
import { PageHeader } from '../components/ui/PageHeader';
import { Card, CardBody, CardHeader } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { ErrorState } from '../components/ui/Feedback';
import { MathText } from '../components/MathText';
import { QuestionRenderer } from '../components/QuestionRenderer';
import { cn } from '../utils/cn';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  response?: TutorResponse;
  error?: boolean;
}

const SUGGESTIONS = [
  'Explain the pumping lemma with an example',
  'How does quicksort partition work?',
  'Difference between deadlock and starvation',
  'Explain cache memory mapping',
  'How do I approach NAT questions on eigenvalues?'
];

function sourceLabel(source: TutorSource): string {
  const parts = [
    source.year ? String(source.year) : null,
    source.paperCode,
    source.sessionNumber ? `Session ${source.sessionNumber}` : null,
    `Q${source.questionNumber}`
  ];
  return parts.filter(Boolean).join(' · ');
}

function SourceCard({ source }: { source: TutorSource }) {
  return (
    <div className="rounded-xl border border-border bg-surface/40 p-3">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone="brand" icon={<ShieldCheck className="h-2.5 w-2.5" />}>Verified source</Badge>
          <span className="text-[10.5px] font-medium text-muted-foreground">{sourceLabel(source)}</span>
        </div>
        <div className="flex items-center gap-1">
          <Badge tone="info">{source.type}</Badge>
          <Badge tone="neutral">{source.marks} mark{source.marks === 1 ? '' : 's'}</Badge>
        </div>
      </div>

      <div className="mt-2 max-h-40 overflow-y-auto text-[12px] leading-5 text-foreground">
        <MathText text={source.questionText} />
      </div>

      {source.options.length > 0 ? (
        <ul className="mt-2 space-y-1">
          {source.options.map((option) => (
            <li key={option.label} className="flex gap-2 text-[11px] leading-5 text-muted-foreground">
              <span className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded bg-secondary font-mono text-[9px] font-bold">
                {option.label}
              </span>
              <span className="min-w-0"><MathText text={option.text} /></span>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-border pt-2 text-[11px]">
        <span className="text-muted-foreground">Official key:</span>
        {source.officialAnswers.length > 0 ? (
          <span className="font-mono font-semibold text-success">{source.officialAnswers.join(', ')}</span>
        ) : (
          <span className="text-muted-foreground">Not available</span>
        )}
        {source.alternateAnswers.length > 0 ? (
          <span className="text-muted-foreground">
            · alternate: <span className="font-mono text-foreground">{source.alternateAnswers.join(', ')}</span>
          </span>
        ) : null}
      </div>

      {source.verificationFlagged ? (
        <div className="mt-2 flex items-start gap-1.5 rounded-lg border border-warning/30 bg-warning/8 px-2 py-1.5 text-[10.5px] leading-4 text-warning">
          <ShieldAlert className="mt-0.5 h-3 w-3 shrink-0" />
          <span>
            This source carries a verification flag: {source.verificationStatuses.join('; ') || 'requires review'}. The tutor
            reports the key exactly as stored and does not resolve the flag.
          </span>
        </div>
      ) : null}

      {source.explanation ? (
        <details className="group mt-2 rounded-lg border border-border bg-card px-2 py-1.5">
          <summary className="cursor-pointer text-[10.5px] font-semibold text-muted-foreground group-open:mb-1.5">
            Source explanation
          </summary>
          <div className="max-h-48 overflow-y-auto text-[11px] leading-5 text-muted-foreground">
            <MathText text={source.explanation} />
          </div>
        </details>
      ) : (
        <p className="mt-2 text-[10px] text-muted-foreground">No source explanation is stored for this question.</p>
      )}

      {source.whyOthersAreWrong.length > 0 ? (
        <details className="group mt-1.5 rounded-lg border border-border bg-card px-2 py-1.5">
          <summary className="cursor-pointer text-[10.5px] font-semibold text-muted-foreground group-open:mb-1.5">
            Option notes from source
          </summary>
          <ul className="space-y-1">
            {source.whyOthersAreWrong.map((note) => (
              <li key={note.optionLabel} className="text-[10.5px] leading-4 text-muted-foreground">
                <span className="font-mono font-semibold text-foreground">{note.optionLabel}:</span>{' '}
                <MathText text={note.explanationText} />
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      <div className="mt-2 flex flex-wrap gap-1.5">
        <Link to={`/app/pyq?questionId=${source.questionId}`}>
          <Button size="sm" variant="outline" rightIcon={<ArrowRight className="h-3 w-3" />}>Open in PYQ Explorer</Button>
        </Link>
      </div>
    </div>
  );
}

export default function Tutor() {
  const [params] = useSearchParams();
  const questionId = params.get('questionId') ?? '';
  const [context, setContext] = useState<QuestionDetailResponse | null>(null);
  const [contextError, setContextError] = useState<string | null>(null);
  const [contextLoading, setContextLoading] = useState(Boolean(questionId));

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [tutorLocked, setTutorLocked] = useState(false);
  const canUseTutor = useAccessStore((st) => st.can('ai_tutor.use'));
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!questionId) {
      setContext(null);
      setContextLoading(false);
      return;
    }
    let cancelled = false;
    setContextLoading(true);
    setContextError(null);
    api
      .get<QuestionDetailResponse>(`/questions/${questionId}`)
      .then((data) => {
        if (!cancelled) setContext(data);
      })
      .catch((err) => {
        if (!cancelled) setContextError(getErrorMessage(err, 'Could not load the linked question.'));
      })
      .finally(() => {
        if (!cancelled) setContextLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [questionId]);


  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, sending]);

  const history = useMemo(
    () => messages.filter((m) => !m.error).map((m) => ({ role: m.role, content: m.content })),
    [messages]
  );

  const ask = useCallback(
    async (question: string) => {
      const trimmed = question.trim();
      if (!trimmed || sending) return;
      setInput('');
      const userMessage: ChatMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        content: trimmed
      };
      setMessages((prev) => [...prev, userMessage]);
      setSending(true);
      try {
        const response = await api.post<TutorResponse>('/ai-tutor/ask', {
          question: trimmed,
          ...(questionId ? { questionId } : {}),
          history: history.slice(-6)
        });
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            content: response.answer,
            response
          }
        ]);
      } catch (err) {
        if (isPremiumRequired(err)) {
          setTutorLocked(true);
          setMessages((prev) => prev.slice(0, -1)); // drop the question that was refused
          return;
        }
        setMessages((prev) => [
          ...prev,
          {
            id: `e-${Date.now()}`,
            role: 'assistant',
            content: getErrorMessage(err, 'The tutor could not answer that. Please try again.'),
            error: true
          }
        ]);
      } finally {
        setSending(false);
        window.setTimeout(() => textareaRef.current?.focus(), 50);
      }
    },
    [history, questionId, sending]
  );

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void ask(input);
    }
  };

  if (tutorLocked || !canUseTutor) {
    return (
      <div className="space-y-5">
        <PageHeader eyebrow={<><Bot className="h-3.5 w-3.5" /> Grounded study assistant</>} title="AI Tutor" description="Ask about any concept or question." />
        <PremiumLock
          title="AI Tutor is a Premium feature"
          benefits={['Ask about any GATE concept or question', 'Answers grounded in verified PYQs and official keys', 'Source-linked explanations', 'Works alongside detailed explanations']}
        />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={<><Bot className="h-3.5 w-3.5" /> Grounded study assistant</>}
        title="AI Tutor"
        description="Ask about any concept or question. Answers come from real GATE questions and official keys."
        actions={
          messages.length > 0 ? (
            <Button size="sm" variant="outline" onClick={() => setMessages([])} leftIcon={<RefreshCw className="h-4 w-4" />}>
              New conversation
            </Button>
          ) : (
            <Link to="/app/practice">
              <Button size="sm" leftIcon={<Sparkles className="h-4 w-4" />}>Practise instead</Button>
            </Link>
          )
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        {/* Chat panel */}
        <Card className="flex min-h-[600px] flex-col overflow-hidden">
          <CardHeader
            title="Conversation"
            description="Verified source content only when no language model is configured"
            icon={<Bot className="h-4 w-4" />}
            action={
              <Badge tone="success" icon={<ShieldCheck className="h-2.5 w-2.5" />}>
                Retrieval grounded
              </Badge>
            }
          />

          <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
            {contextLoading ? (
              <div className="flex items-center gap-2 text-[12px] text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading the linked question…
              </div>
            ) : contextError ? (
              <div className="rounded-xl border border-destructive/30 bg-destructive/8 px-3 py-2 text-[12px] text-destructive">
                {contextError}
              </div>
            ) : context ? (
              <div className="rounded-xl border border-primary/25 bg-primary/5 p-3">
                <p className="mb-1.5 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-brand dark:text-primary">
                  <FileText className="h-3 w-3" /> Linked question
                </p>
                <QuestionRenderer question={context} readOnly showBookmark={false} compact />
                <p className="mt-2 text-[10.5px] text-muted-foreground">
                  Ask about this question and the tutor will treat it as the primary source. Official keys are never rewritten.
                </p>
              </div>
            ) : null}

            {messages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center px-2 py-8 text-center">
                <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/12 text-brand dark:text-primary">
                  <Bot className="h-7 w-7" />
                </div>
                <h3 className="text-[15px] font-semibold text-foreground">Ask a GATE CS question</h3>
                <p className="mt-1 max-w-md text-[12.5px] leading-5 text-muted-foreground">
                  The tutor searches the real question bank first. It never invents an official answer, and it flags
                  questions whose stored key needs review.
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-1.5">
                  {SUGGESTIONS.map((suggestion) => (
                    <button
                      key={suggestion}
                      onClick={() => void ask(suggestion)}
                      className="rounded-full border border-border bg-surface/60 px-2.5 py-1 text-[11px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((message) => (
                <div key={message.id} className={cn('flex gap-2.5', message.role === 'user' && 'flex-row-reverse')}>
                  <span
                    className={cn(
                      'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg',
                      message.role === 'user' ? 'bg-secondary text-muted-foreground' : 'bg-primary/12 text-brand dark:text-primary'
                    )}
                  >
                    {message.role === 'user' ? <User className="h-3.5 w-3.5" /> : <Bot className="h-3.5 w-3.5" />}
                  </span>
                  <div className={cn('min-w-0 max-w-[88%] space-y-2', message.role === 'user' && 'text-right')}>
                    <div
                      className={cn(
                        'inline-block rounded-xl px-3 py-2 text-left text-[12.5px] leading-6',
                        message.error
                          ? 'border border-destructive/30 bg-destructive/8 text-destructive'
                          : message.role === 'user'
                            ? 'bg-secondary text-foreground'
                            : 'border border-border bg-surface/60 text-foreground'
                      )}
                    >
                      <MathText text={message.content} />
                    </div>

                    {message.response ? (
                      <div className="space-y-2 text-left">
                        <div
                          className={cn(
                            'flex items-start gap-1.5 rounded-lg border px-2.5 py-1.5 text-[10.5px] leading-4',
                            message.response.answerSource === 'generated_ai'
                              ? 'border-warning/30 bg-warning/8 text-warning'
                              : 'border-success/25 bg-success/8 text-success'
                          )}
                        >
                          {message.response.answerSource === 'generated_ai' ? (
                            <Sparkles className="mt-0.5 h-3 w-3 shrink-0" />
                          ) : (
                            <ShieldCheck className="mt-0.5 h-3 w-3 shrink-0" />
                          )}
                          <span>
                            {message.response.answerSource === 'generated_ai'
                              ? 'AI-generated explanation. Source cards below are verified; general concept text is generated, not official.'
                              : 'Verified source response. No generated text is included.'}
                            {message.response.llmFallback ? ' The language model call failed, so this fell back to verified retrieval.' : ''}
                            {!message.response.llmConfigured ? ' AI generation is not configured in this deployment.' : ''}
                          </span>
                        </div>

                        {message.response.sources.length > 0 ? (
                          <div className="space-y-2">
                            <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                              Retrieved sources ({message.response.sources.length})
                            </p>
                            {message.response.sources.map((source) => (
                              <SourceCard key={source.questionId} source={source} />
                            ))}
                          </div>
                        ) : (
                          <p className="rounded-lg border border-border bg-surface/40 px-2.5 py-1.5 text-[10.5px] text-muted-foreground">
                            No matching source question was found in the bank for this query.
                          </p>
                        )}

                        <p className="text-[9.5px] leading-4 text-muted-foreground/80">{message.response.disclaimer}</p>
                      </div>
                    ) : null}
                  </div>
                </div>
              ))
            )}

            {sending ? (
              <div className="flex gap-2.5">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-brand dark:text-primary">
                  <Bot className="h-3.5 w-3.5" />
                </span>
                <div className="flex items-center gap-2 rounded-xl border border-border bg-surface/60 px-3 py-2 text-[11.5px] text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Searching the question bank…
                </div>
              </div>
            ) : null}
          </div>

          <div className="border-t border-border bg-surface/40 px-3 py-3">
            <div className="flex items-end gap-2">
              <textarea
                ref={textareaRef}
                value={input}
                onChange={(e) => setInput(e.target.value.slice(0, 1500))}
                onKeyDown={onKeyDown}
                rows={2}
                placeholder={questionId ? 'Ask about the linked question…' : 'Ask about a concept, a question type or a specific problem…'}
                className="input-base min-h-[44px] flex-1 resize-none py-2.5 text-[12.5px] leading-5"
                aria-label="Ask the AI tutor"
                disabled={sending}
              />
              <Button
                onClick={() => void ask(input)}
                disabled={!input.trim() || sending}
                loading={sending}
                size="md"
                leftIcon={<Send className="h-4 w-4" />}
              >
                Send
              </Button>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 text-[9.5px] text-muted-foreground">
              <span>Enter to send · Shift+Enter for a new line · {input.length}/1500</span>
              <span>No official rank, percentile or cutoff is ever claimed.</span>
            </div>
          </div>
        </Card>

        {/* Side panel */}
        <div className="space-y-4">
          <Card>
            <CardHeader title="Good questions to ask" description="Tap one to get started" icon={<Lightbulb className="h-4 w-4" />} />
            <CardBody className="pt-3">
              <div className="flex flex-col gap-1.5">
                {[
                  'Explain this question step by step',
                  'Why is the official answer what it is?',
                  'Which topic should I revise for this?',
                  'Give me a similar previous-year question',
                  'Where did I go wrong on this concept?'
                ].map((prompt) => (
                  <button
                    key={prompt}
                    onClick={() => void ask(prompt)}
                    disabled={sending}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface/40 px-2.5 py-2 text-left text-[11.5px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground disabled:opacity-50"
                  >
                    <span>{prompt}</span>
                    <ArrowRight className="h-3 w-3 shrink-0" />
                  </button>
                ))}
              </div>
            </CardBody>
          </Card>

        </div>
      </div>

      {messages.some((m) => m.error) ? (
        <Card>
          <CardBody className="pt-5">
            <ErrorState
              title="Some replies failed"
              message="The conversation history is kept. You can retry the last question by sending it again."
              onRetry={() => {
                const lastUser = [...messages].reverse().find((m) => m.role === 'user');
                if (lastUser) void ask(lastUser.content);
              }}
            />
          </CardBody>
        </Card>
      ) : null}

      <div className="card flex items-start gap-2.5 p-4">
        <BookOpen className="mt-0.5 h-4 w-4 shrink-0 text-brand dark:text-primary" />
        <p className="text-[11.5px] leading-5 text-muted-foreground">
          The tutor is a study aid, not an official GATE authority. It cannot verify an answer key beyond the stored
          dataset, and it will say so when the sources are insufficient instead of guessing. Answers are matched against real question text and shown with their verification flags.
        </p>
      </div>
    </div>
  );
}
