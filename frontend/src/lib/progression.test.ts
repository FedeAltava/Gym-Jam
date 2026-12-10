import { latestSessionSets, progressionHint, repRange } from './progression';
import type { SessionHistoryItemResponse } from '../types/api';

function session(
  id: string,
  startedAt: string,
  logs: { exerciseId: string; set: number; reps: number; kg: number | null }[],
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
    logs: logs.map((l, i) => ({
      id: `${id}-${i}`,
      workout_exercise_id: 'we1',
      exercise_id: l.exerciseId,
      exercise_name: l.exerciseId,
      muscle_group: 'Pecho',
      set_number: l.set,
      reps_completed: l.reps,
      weight_kg: l.kg,
    })),
  } as SessionHistoryItemResponse;
}

const sets = (reps: number[], kg: number | null) => reps.map((r) => ({ reps: r, weightKg: kg }));

describe('repRange', () => {
  it('takes the routine reps as the top and four less as the bottom', () => {
    expect(repRange(12)).toEqual({ bottom: 8, top: 12 });
    expect(repRange(15)).toEqual({ bottom: 11, top: 15 });
  });

  it('never goes below one rep', () => {
    expect(repRange(3)).toEqual({ bottom: 1, top: 3 });
  });
});

describe('latestSessionSets', () => {
  const history = [
    session('old', '2026-12-01T06:30:00Z', [
      { exerciseId: 'bench', set: 1, reps: 10, kg: 40 },
      { exerciseId: 'bench', set: 2, reps: 10, kg: 40 },
    ]),
    session('new', '2026-12-08T06:30:00Z', [
      { exerciseId: 'bench', set: 2, reps: 11, kg: 42.5 },
      { exerciseId: 'bench', set: 1, reps: 12, kg: 42.5 },
      { exerciseId: 'bench', set: 3, reps: 9, kg: 42.5 },
      { exerciseId: 'row', set: 1, reps: 8, kg: 50 },
    ]),
  ];

  it("returns the planned sets of the exercise's latest session, in set order", () => {
    expect(latestSessionSets(history, 'bench', 2)).toEqual(sets([12, 11], 42.5));
  });

  it('ignores sets beyond the planned ones', () => {
    expect(latestSessionSets(history, 'bench', 3)).toEqual([
      { reps: 12, weightKg: 42.5 },
      { reps: 11, weightKg: 42.5 },
      { reps: 9, weightKg: 42.5 },
    ]);
  });

  it('gives nothing when that session missed a planned set, without falling back to an older one', () => {
    expect(latestSessionSets(history, 'row', 2)).toBeNull();
  });

  it('gives nothing without a session of the exercise', () => {
    expect(latestSessionSets(history, 'curl', 3)).toBeNull();
    expect(latestSessionSets([], 'bench', 3)).toBeNull();
  });
});

describe('progressionHint', () => {
  it('asks to add weight once every set reached the top, aiming at the bottom with the same weight', () => {
    const hint = progressionHint({ lastSets: sets([12, 12, 12], 40), topReps: 12, isBodyweight: false });

    expect(hint.kind).toBe('add-weight');
    expect(hint.title).toBe('Toca subir peso');
    expect(hint.message).toBe(
      'La última vez: 12 · 12 · 12 con 40 kg. Pon el peso nuevo y apunta a 8 reps. Si el salto es grande, súbelo solo en la primera serie.',
    );
    expect(hint.sets).toEqual([1, 2, 3].map(() => ({ reps: 8, weightKg: 40, repsMark: 'changed', weightMark: true })));
  });

  it('adds one rep per set below the top, capped at the top, and keeps the weight', () => {
    const hint = progressionHint({ lastSets: sets([15, 14, 12], 17.5), topReps: 15, isBodyweight: false });

    expect(hint.kind).toBe('add-rep');
    expect(hint.title).toBe('Hoy: +1 repetición por serie');
    expect(hint.message).toBe('La última vez: 15 · 14 · 12 con 17,5 kg.');
    expect(hint.sets).toEqual([
      { reps: 15, weightKg: 17.5, repsMark: null, weightMark: false },
      { reps: 15, weightKg: 17.5, repsMark: 'plus-one', weightMark: false },
      { reps: 13, weightKg: 17.5, repsMark: 'plus-one', weightMark: false },
    ]);
  });

  it('never lowers a set that went past the top', () => {
    const hint = progressionHint({ lastSets: sets([13, 10], 40), topReps: 12, isBodyweight: false });

    expect(hint.sets.map((s) => s.reps)).toEqual([13, 11]);
    expect(hint.sets[0].repsMark).toBeNull();
  });

  it('warns that the weight is too heavy when every set fell below the bottom', () => {
    const hint = progressionHint({ lastSets: sets([7, 6, 6], 45), topReps: 12, isBodyweight: false });

    expect(hint.kind).toBe('too-heavy');
    expect(hint.title).toBe('Peso demasiado alto: baja un poco');
    expect(hint.message).toBe('La última vez: 7 · 6 · 6 con 45 kg.');
    expect(hint.sets).toEqual([7, 6, 6].map((r) => ({ reps: r, weightKg: 45, repsMark: null, weightMark: false })));
  });

  it('lists reps and weight per set when the weights differ', () => {
    const hint = progressionHint({
      lastSets: [
        { reps: 8, weightKg: 45 },
        { reps: 12, weightKg: 40 },
      ],
      topReps: 12,
      isBodyweight: false,
    });

    expect(hint.message).toBe('La última vez: 8 × 45 · 12 × 40 kg.');
    expect(hint.sets.map((s) => s.weightKg)).toEqual([45, 40]);
  });

  it('only adds reps on a bodyweight exercise, and points to a harder variant at the top', () => {
    const below = progressionHint({ lastSets: sets([5, 4], null), topReps: 12, isBodyweight: true });
    expect(below.kind).toBe('add-rep');
    expect(below.message).toBe('La última vez: 5 · 4.');
    expect(below.sets).toEqual([
      { reps: 6, weightKg: null, repsMark: 'plus-one', weightMark: false },
      { reps: 5, weightKg: null, repsMark: 'plus-one', weightMark: false },
    ]);

    const top = progressionHint({ lastSets: sets([12, 12], null), topReps: 12, isBodyweight: true });
    expect(top.kind).toBe('reps-top');
    expect(top.title).toBe('Llegaste al tope de repeticiones');
    expect(top.message).toBe('La última vez: 12 · 12. Prueba una variante más difícil o baja más lento.');
    expect(top.sets.every((s) => s.repsMark === null && !s.weightMark)).toBe(true);
  });
});
