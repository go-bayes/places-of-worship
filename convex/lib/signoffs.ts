// the lead's sign-offs of an import source, read from appended rows (round 5
// repair): a sign-off row names a source, licence and attribution; a
// withdrawal is a later row of the same table naming the sign-off it withdraws
// (`withdraws`, that row's signoff_hash) with the lead's reason as its note.
// no row is edited. a row from before this repair may carry `withdrawn` on the
// sign-off itself; it is read the same way
export interface SignoffRow {
  licence: string;
  attribution: string;
  by: unknown;
  at: number;
  note: string;
  signoff_hash: string;
  withdraws?: string;
  withdrawn?: { by: unknown; at: number; reason: string };
}

const sameTerms = (licence: string, attribution: string) => (s: SignoffRow) => s.licence === licence && s.attribution === attribution;

// the withdrawal of each sign-off, by the sign-off's hash
function withdrawals<T extends SignoffRow>(rows: readonly T[]): Map<string, { by: T["by"]; at: number; reason: string }> {
  const out = new Map<string, { by: T["by"]; at: number; reason: string }>();
  for (const r of rows) {
    if (r.withdraws) out.set(r.withdraws, { by: r.by, at: r.at, reason: r.note });
    else if (r.withdrawn) out.set(r.signoff_hash, { by: r.withdrawn.by as T["by"], at: r.withdrawn.at, reason: r.withdrawn.reason });
  }
  return out;
}

// the sign-off that stands for these terms: a sign-off row no later row withdraws
export function standingSignoff<T extends SignoffRow>(rows: readonly T[], licence: string, attribution: string): T | null {
  const gone = withdrawals(rows);
  return rows.filter(sameTerms(licence, attribution)).find((s) => !s.withdraws && !gone.has(s.signoff_hash)) ?? null;
}

// the latest withdrawal for these terms when no sign-off stands, or null
export function latestWithdrawal<T extends SignoffRow>(rows: readonly T[], licence: string, attribution: string): { by: T["by"]; at: number; reason: string } | null {
  if (standingSignoff(rows, licence, attribution)) return null;
  const gone = withdrawals(rows);
  const mine = rows.filter(sameTerms(licence, attribution)).filter((s) => !s.withdraws).map((s) => gone.get(s.signoff_hash)).filter((w): w is NonNullable<typeof w> => !!w);
  return mine.sort((a, b) => b.at - a.at)[0] ?? null;
}
