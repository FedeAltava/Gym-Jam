import { exerciseProgress, sessionsWithoutImprovement } from './exerciseProgress';
import type { SessionHistoryItemResponse } from '../types/api';

function session(
  id: string,
  startedAt: string,
  logs: [string, number, number, number | null][],
): SessionHistoryItemResponse {
  return {
    id,
    workout_id: 'w1',
    training_day_id: 'day1',
    workout_name: 'Torso A',
    day_of_week: 'MONDAY',
    started_at: startedAt,
    completed_at: startedAt,
    status: 'completed',
    duration_seconds: 3600,
    pr_count: 0,
    records: [],
    cardio: [],
    logs: logs.map(([exerciseId, set, reps, kg], i) => ({
      id: `${id}-${i}`,
      workout_exercise_id: null,
      exercise_id: exerciseId,
      exercise_name: exerciseId,
      muscle_group: null,
      set_number: set,
      reps_completed: reps,
      weight_kg: kg,
    })),
  } as SessionHistoryItemResponse;
}

const HISTORY = [
  // Newest first, as GET /sessions lists them.
  session('s3', '2026-11-17T06:30:00Z', [
    ['press', 1, 8, 35],
    ['press', 2, 9, 32.5],
  ]),
  session('s2', '2026-11-10T06:30:00Z', [
    ['press', 1, 9, 32.5],
    ['row', 1, 10, 50],
  ]),
  session('s1', '2026-11-03T06:30:00Z', [['press', 1, 10, 30]]),
];

describe('exerciseProgress', () => {
  it('gives the best estimated 1RM of each session with the exercise, oldest first', () => {
    const progress = exerciseProgress(HISTORY, 'press', 'e1rm');

    expect(progress.points).toEqual([
      { startedAt: '2026-11-03T06:30:00Z', value: 40 },
      // 32.5 × (1 + 9/30) = 42.25 → 42.3
      { startedAt: '2026-11-10T06:30:00Z', value: 42.3 },
      // 35 × (1 + 8/30) = 44.33 beats 32.5 × (1 + 9/30) = 42.25 → 44.3
      { startedAt: '2026-11-17T06:30:00Z', value: 44.3 },
    ]);
    expect(progress.unit).toBe('kg');
  });

  it('gives the heaviest weight of each session', () => {
    expect(exerciseProgress(HISTORY, 'press', 'max-weight').points.map((p) => p.value)).toEqual([30, 32.5, 35]);
  });

  it('keeps only the latest sessions shown on the chart', () => {
    const many = Array.from({ length: 10 }, (_, i) =>
      session(`s${i}`, `2026-10-${String(i + 1).padStart(2, '0')}T06:30:00Z`, [['press', 1, 10, 30 + i]]),
    );

    const points = exerciseProgress(many, 'press', 'max-weight').points;
    expect(points).toHaveLength(8);
    expect(points[0].value).toBe(32);
    expect(points[7].value).toBe(39);
  });

  it('counts the most reps of a session for a bodyweight exercise', () => {
    const history = [
      session('s2', '2026-11-10T06:30:00Z', [
        ['pullup', 1, 8, null],
        ['pullup', 2, 9, null],
      ]),
      session('s1', '2026-11-03T06:30:00Z', [['pullup', 1, 7, null]]),
    ];

    const progress = exerciseProgress(history, 'pullup', 'e1rm');
    expect(progress.points.map((p) => p.value)).toEqual([7, 9]);
    expect(progress.unit).toBe('reps');
  });

  it('is empty without sessions of the exercise', () => {
    expect(exerciseProgress(HISTORY, 'curl', 'e1rm').points).toEqual([]);
  });
});

describe('sessionsWithoutImprovement', () => {
  it('counts the latest sessions that did not beat the best before them', () => {
    expect(sessionsWithoutImprovement([40, 42.3, 44.3, 44.3, 43.2, 44.3])).toBe(3);
  });

  it('is zero when the latest session is a new best', () => {
    expect(sessionsWithoutImprovement([40, 44.3, 43, 45])).toBe(0);
    expect(sessionsWithoutImprovement([40])).toBe(0);
    expect(sessionsWithoutImprovement([])).toBe(0);
  });
});
