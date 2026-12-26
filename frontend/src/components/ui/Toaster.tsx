import { AnimatePresence, motion } from 'framer-motion';
import { Award, CheckCircle2, Info, Sparkles, X, XCircle } from 'lucide-react';
import { useToastStore, type ToastVariant } from '../../store/toastStore';
import { cn } from '../../utils/cn';

const ICONS: Record<ToastVariant, typeof Info> = {
  success: CheckCircle2,
  error: XCircle,
  info: Info,
  xp: Sparkles,
  achievement: Award
};

const TONES: Record<ToastVariant, string> = {
  success: 'border-success/30 text-success',
  error: 'border-destructive/30 text-destructive',
  info: 'border-info/30 text-info',
  xp: 'border-primary/30 text-brand dark:text-primary',
  achievement: 'border-violet/30 text-violet'
};

export function Toaster() {
  const toasts = useToastStore((s) => s.toasts);
  const dismiss = useToastStore((s) => s.dismiss);

  return (
    <div className="pointer-events-none fixed bottom-4 right-3 z-[100] flex w-[calc(100%-1.5rem)] max-w-sm flex-col gap-2 sm:bottom-5 sm:right-5">
      <AnimatePresence initial={false}>
        {toasts.map((toast) => {
          const Icon = ICONS[toast.variant];
          return (
            <motion.div
              key={toast.id}
              layout
              initial={{ opacity: 0, y: 16, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, x: 24, scale: 0.97 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className={cn(
                'pointer-events-auto flex items-start gap-3 rounded-xl border bg-card/95 px-3.5 py-3 shadow-xl backdrop-blur',
                TONES[toast.variant]
              )}
            >
              <Icon className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold text-foreground">{toast.title}</p>
                {toast.description ? (
                  <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{toast.description}</p>
                ) : null}
              </div>
              <button
                onClick={() => dismiss(toast.id)}
                className="rounded p-0.5 text-muted-foreground transition-colors hover:text-foreground"
                aria-label="Dismiss notification"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
