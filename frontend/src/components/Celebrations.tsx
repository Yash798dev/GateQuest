import { motion } from 'framer-motion';
import { ArrowRight, Award, Sparkles, Star, Trophy, Zap } from 'lucide-react';
import { Button } from './ui/Button';
import type { LevelInfo, UnlockedAchievement } from '../lib/types';

export function LevelUpModal({
  open,
  level,
  onClose
}: {
  open: boolean;
  level: LevelInfo | { from: number; to: number; name: string } | null;
  onClose: () => void;
}) {
  if (!open || !level) return null;
  const levelNumber = 'level' in level ? level.level : level.to;
  const levelName = 'name' in level ? level.name : 'New level';

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center p-5">
      <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={onClose} />
      <motion.div
        initial={{ opacity: 0, scale: 0.9, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 260, damping: 20 }}
        className="relative z-10 w-full max-w-sm overflow-hidden rounded-3xl border border-primary/30 bg-card p-7 text-center shadow-glow"
      >
        <ConfettiBurst />
        <div className="mx-auto mb-4 flex h-20 w-20 items-center justify-center rounded-2xl bg-primary/15 text-brand shadow-glow dark:text-primary">
          <Trophy className="h-10 w-10" />
        </div>
        <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-brand dark:text-primary">Level up</p>
        <h2 className="mt-1 font-display text-3xl font-extrabold text-foreground">Level {levelNumber}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{levelName}</p>
        <p className="mt-4 text-[13px] leading-6 text-muted-foreground">
          Your consistency is paying off. Keep solving to unlock the next tier and its rewards.
        </p>
        <Button className="mt-6 w-full" onClick={onClose} rightIcon={<ArrowRight className="h-4 w-4" />}>
          Keep going
        </Button>
      </motion.div>
    </div>
  );
}

export function AchievementModal({
  achievement,
  onClose
}: {
  achievement: UnlockedAchievement | null;
  onClose: () => void;
}) {
  if (!achievement) return null;
  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center p-5">
      <div className="absolute inset-0 bg-black/75 backdrop-blur-sm" onClick={onClose} />
      <motion.div
        initial={{ opacity: 0, scale: 0.92, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 280, damping: 22 }}
        className="relative z-10 w-full max-w-sm rounded-3xl border border-violet/30 bg-card p-6 text-center shadow-2xl"
      >
        <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-2xl bg-violet/15 text-violet">
          <Award className="h-8 w-8" />
        </div>
        <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-violet">Achievement unlocked</p>
        <h2 className="mt-1 text-xl font-bold text-foreground">{achievement.name}</h2>
        <p className="mt-2 text-[13px] leading-6 text-muted-foreground">{achievement.description}</p>
        <Button variant="outline" className="mt-5 w-full" onClick={onClose}>
          Nice
        </Button>
      </motion.div>
    </div>
  );
}

export function XpBurst({ amount }: { amount: number }) {
  if (!amount) return null;
  return (
    <motion.span
      initial={{ opacity: 0, y: 4, scale: 0.8 }}
      animate={{ opacity: 1, y: -2, scale: 1 }}
      className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-bold text-brand dark:text-primary"
    >
      <Zap className="h-3 w-3" />+{amount} XP
    </motion.span>
  );
}

export function ConfettiBurst() {
  const pieces = Array.from({ length: 26 });
  const colors = ['#FFD60A', '#FFE566', '#FFFFFF', '#A3A3A3', '#FFC400', '#E5E5E5'];
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      {pieces.map((_, i) => {
        const left = (i * 37) % 100;
        const delay = (i % 7) * 0.08;
        const duration = 1.6 + (i % 5) * 0.2;
        const drift = ((i % 9) - 4) * 18;
        return (
          <span
            key={i}
            className="absolute top-0 block h-2 w-1.5 rounded-sm animate-confetti"
            style={{
              left: `${left}%`,
              backgroundColor: colors[i % colors.length],
              animationDelay: `${delay}s`,
              animationDuration: `${duration}s`,
              ['--tx' as string]: `${drift}px`,
              ['--rot' as string]: `${360 + (i % 4) * 180}deg`
            }}
          />
        );
      })}
    </div>
  );
}

export function CelebrationIcons() {
  return (
    <div className="flex items-center gap-1 text-brand dark:text-primary">
      <Sparkles className="h-4 w-4" />
      <Star className="h-3 w-3" />
    </div>
  );
}
