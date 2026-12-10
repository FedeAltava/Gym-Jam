import type { SessionHistoryItemResponse } from '../types/api';

/** Sessions shown on an exercise's progress chart, the latest ones. */
export const SESSIONS_SHOWN = 8;

export type ProgressMetric = 'e1rm' | 'max-weight';

/** Epley, the same estimate the backend ranks personal records by. */
export function estimatedOneRepMax(weightKg: number, reps: number): number {
  return weightKg * (1 + reps / 30);
}

export interface ProgressPoint {
  startedAt: string;
  value: number;
}

export interface ExerciseProgress {
  points: ProgressPoint[];
  // A bodyweight exercise (no weight logged) is tracked by its most reps.
  unit: 'kg' | 'reps';
}

const round1 = (value: number) => Math.round(value * 10) / 10;

/**
 * Best value of each completed session that did the exercise, oldest first,
 * limited to the latest SESSIONS_SHOWN sessions.
 */
export function exerciseProgress(
  history: SessionHistoryItemResponse[],
  exerciseId: string,
  metric: ProgressMetric,
): ExerciseProgress {
  const sessions = history
    .map((session) => ({ session, logs: session.logs.filter((log) => log.exercise_id === exerciseId) }))
    .filter(({ logs }) => logs.length > 0)
    .sort((a, b) => new Date(a.session.started_at).getTime() - new Date(b.session.started_at).getTime())
    .slice(-SESSIONS_SHOWN);
  const weighted = sessions.some(({ logs }) => logs.some((log) => log.weight_kg !== null));

  const points = sessions.map(({ session, logs }) => {
    const values = logs.map((log) => {
      if (!weighted) return log.reps_completed;
      if (log.weight_kg === null) return 0;
      return metric === 'e1rm' ? estimatedOneRepMax(log.weight_kg, log.reps_completed) : log.weight_kg;
    });
    return { startedAt: session.started_at, value: round1(Math.max(...values)) };
  });
  return { points, unit: weighted ? 'kg' : 'reps' };
}

/** How many of the latest values did not beat the best value before them. */
export function sessionsWithoutImprovement(values: number[]): number {
  let count = 0;
  for (let i = values.length - 1; i > 0; i--) {
    const bestBefore = Math.max(...values.slice(0, i));
    if (values[i] > bestBefore) break;
    count++;
  }
  return count;
}
