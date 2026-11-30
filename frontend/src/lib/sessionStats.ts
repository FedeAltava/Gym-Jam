/** Session time as "1h 5min", "12min" or "45s"; "—" when unknown. */
export function formatDuration(seconds: number | null): string {
  if (seconds === null || seconds < 0) return '—';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (h > 0) return `${h}h ${m}min`;
  if (m > 0) return `${m}min`;
  return `${seconds}s`;
}

/** Kilos moved: reps × weight of every set; bodyweight sets add nothing. */
export function computeVolume(logs: { reps_completed: number; weight_kg: number | null }[]): number {
  return logs.reduce((sum, l) => sum + (l.reps_completed * (l.weight_kg ?? 0)), 0);
}
