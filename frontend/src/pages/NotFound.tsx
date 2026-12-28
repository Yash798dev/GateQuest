import { Link } from 'react-router-dom';
import { Compass, Home, Zap } from 'lucide-react';
import { Button } from '../components/ui/Button';

export default function NotFound() {
  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-background px-4">
      <div className="hero-grid absolute inset-0 opacity-40" aria-hidden />
      <div className="glow-orb left-1/3 top-1/4 h-64 w-64 bg-primary/30" aria-hidden />
      <div className="relative z-10 max-w-md text-center">
        <Link to="/" className="mb-8 inline-flex items-center gap-2">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <Zap className="h-5 w-5" strokeWidth={2.4} />
          </span>
          <span className="font-display text-base font-extrabold tracking-tight">GATE QUEST</span>
        </Link>
        <p className="font-display text-6xl font-extrabold tracking-tight text-brand dark:text-primary">404</p>
        <h1 className="mt-2 font-bold text-page">This question isn’t in the paper.</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          The page you’re looking for may have moved, or the link is incomplete.
        </p>
        <div className="mt-6 flex flex-col justify-center gap-2 sm:flex-row">
          <Link to="/app">
            <Button leftIcon={<Home className="h-4 w-4" />}>Go to dashboard</Button>
          </Link>
          <Link to="/app/practice">
            <Button variant="outline" leftIcon={<Compass className="h-4 w-4" />}>Practice instead</Button>
          </Link>
        </div>
      </div>
    </div>
  );
}
