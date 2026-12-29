/** Today (plus n days) as an India-time calendar key, matching how the server counts days. */
export const addDaysToToday = (days: number) => new Date(Date.now() + (330 + days * 1440) * 60_000).toISOString().slice(0, 10);
