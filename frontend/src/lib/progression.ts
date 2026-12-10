import type { SessionHistoryItemResponse } from '../types/api';

// Double progression: reps go up inside a range and the weight goes up once
// every set reaches its top. The routine's reps per set is the top of the range.
const RANGE_WIDTH = 4;

export interface RepRange {
  bottom: number;
  top: number;
}

/** Rep range of an exercise whose routine asks for `top` reps per set (12 → 8-12). */
export function repRange(top: number): RepRange {
  return { bottom: Math.max(1, top - RANGE_WIDTH), top };
}

export interface DoneSet {
  reps: number;
  weightKg: number | null;
}

/**
 * Sets 1..plannedSets of an exercise in the latest completed session that did
 * it, in set order; null when there is none or it missed a planned set.
 */
export function latestSessionSets(
  history: SessionHistoryItemResponse[],
  exerciseId: string,
  plannedSets: number,
): DoneSet[] | null {
  const latest = [...history]
    .sort((a, b) => new Date(b.started_at).getTime() - new Date(a.started_at).getTime())
    .find((session) => session.logs.some((log) => log.exercise_id === exerciseId));
  if (!latest) return null;

  const done: DoneSet[] = [];
  for (let setNumber = 1; setNumber <= plannedSets; setNumber++) {
    const log = latest.logs.find((l) => l.exercise_id === exerciseId && l.set_number === setNumber);
    if (!log) return null;
    done.push({ reps: log.reps_completed, weightKg: log.weight_kg });
  }
  return done;
}

export type ProgressionKind = 'add-weight' | 'add-rep' | 'too-heavy' | 'reps-top';

/** A set pre-filled by the hint; marks flag the values the app proposes. */
export interface SetProposal {
  reps: number;
  weightKg: number | null;
  repsMark: 'changed' | 'plus-one' | null;
  weightMark: boolean;
}

export interface ProgressionHint {
  kind: ProgressionKind;
  title: string;
  message: string;
  sets: SetProposal[];
}

function formatKg(kg: number): string {
  return kg.toLocaleString('es-ES', { maximumFractionDigits: 2, useGrouping: false });
}

/** "La última vez: 12 · 12 · 12 con 40 kg." — per set "reps × kg" when the weights differ. */
function lastTime(sets: DoneSet[], isBodyweight: boolean): string {
  const reps = sets.map((s) => s.reps).join(' · ');
  if (isBodyweight) return `La última vez: ${reps}.`;
  const weights = new Set(sets.map((s) => s.weightKg ?? 0));
  if (weights.size === 1) return `La última vez: ${reps} con ${formatKg([...weights][0])} kg.`;
  return `La última vez: ${sets.map((s) => `${s.reps} × ${formatKg(s.weightKg ?? 0)}`).join(' · ')} kg.`;
}

const unchanged = (sets: DoneSet[]): SetProposal[] =>
  sets.map((s) => ({ reps: s.reps, weightKg: s.weightKg, repsMark: null, weightMark: false }));

/** What to do today with an exercise, from its last session's sets. */
export function progressionHint({
  lastSets,
  topReps,
  isBodyweight,
}: {
  lastSets: DoneSet[];
  topReps: number;
  isBodyweight: boolean;
}): ProgressionHint {
  const { bottom, top } = repRange(topReps);
  const last = lastTime(lastSets, isBodyweight);
  const allAtTop = lastSets.every((s) => s.reps >= top);

  if (allAtTop && isBodyweight) {
    return {
      kind: 'reps-top',
      title: 'Llegaste al tope de repeticiones',
      message: `${last} Prueba una variante más difícil o baja más lento.`,
      sets: unchanged(lastSets),
    };
  }
  if (allAtTop) {
    return {
      kind: 'add-weight',
      title: 'Toca subir peso',
      message: `${last} Pon el peso nuevo y apunta a ${bottom} reps. Si el salto es grande, súbelo solo en la primera serie.`,
      sets: lastSets.map((s) => ({ reps: bottom, weightKg: s.weightKg, repsMark: 'changed', weightMark: true })),
    };
  }
  if (!isBodyweight && lastSets.every((s) => s.reps < bottom)) {
    return { kind: 'too-heavy', title: 'Peso demasiado alto: baja un poco', message: last, sets: unchanged(lastSets) };
  }
  return {
    kind: 'add-rep',
    title: 'Hoy: +1 repetición por serie',
    message: last,
    sets: lastSets.map((s) =>
      s.reps >= top
        ? { reps: s.reps, weightKg: s.weightKg, repsMark: null, weightMark: false }
        : { reps: s.reps + 1, weightKg: s.weightKg, repsMark: 'plus-one', weightMark: false },
    ),
  };
}
