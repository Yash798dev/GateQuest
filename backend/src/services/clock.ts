/**
 * The ONLY source of "now" for trial, subscription and session decisions.
 * All timestamps are generated on the server and never accepted from the client.
 * Tests can freeze or advance the clock without touching the machine's real time.
 */
let offsetMs = 0;
let fixed: number | null = null;

export function now(): Date {
  return new Date(fixed !== null ? fixed : Date.now() + offsetMs);
}

export function addDays(date: Date, days: number): Date {
  // Exact multiples of 24h (no DST shifts): trials end after exactly N * 24 hours.
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

export function addMinutes(date: Date, minutes: number): Date {
  return new Date(date.getTime() + minutes * 60 * 1000);
}

/** Test helpers. */
export const __testClock = {
  advance(ms: number) {
    if (fixed !== null) fixed += ms;
    else offsetMs += ms;
  },
  freeze(at: Date) {
    fixed = at.getTime();
  },
  reset() {
    offsetMs = 0;
    fixed = null;
  }
};
