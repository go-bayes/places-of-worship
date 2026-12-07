// a contributor's own page (portal climb, round 5; lane a's a1): counts with
// their denominators, a calendar of contributions by day, and standing among
// contributors only once twenty or more contribute. every figure comes from
// the change records (their counter rows) alone; no other person's figures
// leave the backend, only the caller's own standing band

export const CALENDAR_DAYS = 371;
export const STANDING_MIN = 20;
export const STANDING_BANDS = [1, 5, 10, 25, 50] as const;

export const dayOf = (at: number): string => new Date(at).toISOString().slice(0, 10);

// proposals by the day they were made, acceptances by the day they were
// accepted, over the last CALENDAR_DAYS days; active days only, in order
export function calendarOf(changes: readonly { created_at: number; decision?: { outcome: string; at: number } | null }[], now: number): { day: string; proposed: number; accepted: number }[] {
  const since = now - CALENDAR_DAYS * 86400000;
  const days = new Map<string, { proposed: number; accepted: number }>();
  const at = (d: string) => {
    let x = days.get(d);
    if (!x) days.set(d, (x = { proposed: 0, accepted: 0 }));
    return x;
  };
  for (const c of changes) {
    if (c.created_at >= since) at(dayOf(c.created_at)).proposed += 1;
    if (c.decision?.outcome === "accepted" && c.decision.at >= since) at(dayOf(c.decision.at)).accepted += 1;
  }
  return [...days.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, x]) => ({ day, ...x }));
}

// the caller's band among contributors by accepted changes: the smallest of
// 1, 5, 10, 25 and 50 per cent that holds their rank; null under twenty
// contributors, with nothing accepted, or outside the top half
export function standingOf(mine: number, everyone: readonly number[]): { top_percent: (typeof STANDING_BANDS)[number] } | null {
  if (everyone.length < STANDING_MIN || mine <= 0) return null;
  const above = everyone.filter((n) => n > mine).length;
  const percent = ((above + 1) / everyone.length) * 100;
  const band = STANDING_BANDS.find((b) => percent <= b);
  return band ? { top_percent: band } : null;
}
