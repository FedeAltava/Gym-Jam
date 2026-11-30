import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';
import type {
  WorkoutSessionResponse,
  ExerciseLogResponse,
  CardioEntryResponse,
  SessionExtraExerciseResponse,
} from '../types/api';
import type { CardioValues } from '../lib/cardio';

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export function useSessionsForDay(workoutId: string, dayId: string) {
  return useQuery({
    queryKey: ['sessions', workoutId, dayId],
    queryFn: () =>
      apiFetch<WorkoutSessionResponse[]>(
        `/workouts/${workoutId}/days/${dayId}/sessions`,
      ),
    enabled: !!workoutId && !!dayId,
  });
}

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

interface StartSessionContext {
  workoutId: string;
  dayId: string;
}

export function useStartSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ workoutId, dayId }: StartSessionContext) =>
      apiFetch<WorkoutSessionResponse>(
        `/workouts/${workoutId}/days/${dayId}/sessions`,
        { method: 'POST', body: JSON.stringify({}) },
      ),
    onSuccess: (_data, { workoutId, dayId }) => {
      qc.invalidateQueries({ queryKey: ['sessions', workoutId, dayId] });
    },
  });
}

interface LogSetPayload {
  sessionId: string;
  // Exactly one: a routine slot or an extra exercise of the session.
  workoutExerciseId?: string;
  sessionExtraExerciseId?: string;
  setNumber: number;
  repsCompleted: number;
  // null = bodyweight exercise (no external weight)
  weightKg: number | null;
  // context for cache invalidation
  workoutId: string;
  dayId: string;
}

export function useLogSet() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      sessionId,
      workoutExerciseId,
      sessionExtraExerciseId,
      setNumber,
      repsCompleted,
      weightKg,
    }: LogSetPayload) => {
      // Last line of defense: JSON.stringify(NaN) serializes to null, which
      // would silently log a weighted exercise as bodyweight. Explicit null is
      // valid (bodyweight set); NaN and negatives are not.
      if (weightKg !== null && (!Number.isFinite(weightKg) || weightKg < 0)) {
        return Promise.reject(
          new Error('El peso debe ser un número válido de 0 o más kg.'),
        );
      }
      if (!Number.isInteger(repsCompleted) || repsCompleted < 1) {
        return Promise.reject(
          new Error('Las repeticiones deben ser un entero de 1 o más.'),
        );
      }
      return apiFetch<ExerciseLogResponse>(`/sessions/${sessionId}/logs`, {
        method: 'POST',
        body: JSON.stringify({
          workout_exercise_id: workoutExerciseId,
          session_extra_exercise_id: sessionExtraExerciseId,
          set_number: setNumber,
          reps_completed: repsCompleted,
          weight_kg: weightKg,
        }),
      });
    },
    onSuccess: (_data, { workoutId, dayId }) => {
      qc.invalidateQueries({ queryKey: ['sessions', workoutId, dayId] });
      qc.invalidateQueries({ queryKey: ['sessions', 'history'] });
      qc.invalidateQueries({ queryKey: ['sessions', 'detail'] });
      qc.invalidateQueries({ queryKey: ['user-stats'] });
    },
  });
}

interface UpdateLogData {
  repsCompleted?: number;
  // undefined = do not change; null = explicit clear (bodyweight set)
  weightKg?: number | null;
}

interface UpdateLogPayload extends UpdateLogData {
  sessionId: string;
  logId: string;
  // context for cache invalidation
  workoutId: string;
  dayId: string;
}

function updateLog(
  sessionId: string,
  logId: string,
  data: UpdateLogData,
): Promise<ExerciseLogResponse> {
  // The PATCH schema distinguishes "field omitted" (no change) from an
  // explicit `weight_kg: null` (clear the weight). NaN would serialize to
  // null and clear a weight by accident, so only a real number or an
  // intentional null passes; undefined omits the field entirely.
  const repsValid = Number.isInteger(data.repsCompleted);
  const weightValid =
    data.weightKg === null || Number.isFinite(data.weightKg);
  if (!repsValid && !weightValid) {
    return Promise.reject(
      new Error('Ingresa nuevas repeticiones o un nuevo peso para actualizar.'),
    );
  }
  return apiFetch<ExerciseLogResponse>(`/sessions/${sessionId}/logs/${logId}`, {
    method: 'PATCH',
    body: JSON.stringify({
      ...(repsValid && { reps_completed: data.repsCompleted }),
      ...(weightValid && { weight_kg: data.weightKg }),
    }),
  });
}

export function useUpdateLog() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ sessionId, logId, repsCompleted, weightKg }: UpdateLogPayload) =>
      updateLog(sessionId, logId, { repsCompleted, weightKg }),
    onSuccess: (_data, { workoutId, dayId }) => {
      qc.invalidateQueries({ queryKey: ['sessions', workoutId, dayId] });
      qc.invalidateQueries({ queryKey: ['sessions', 'history'] });
      qc.invalidateQueries({ queryKey: ['sessions', 'detail'] });
      qc.invalidateQueries({ queryKey: ['user-stats'] });
    },
  });
}

interface CompleteSessionContext {
  sessionId: string;
  workoutId: string;
  dayId: string;
}

export function useCompleteSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ sessionId }: CompleteSessionContext) =>
      apiFetch<WorkoutSessionResponse>(`/sessions/${sessionId}/complete`, {
        method: 'POST',
        body: JSON.stringify({}),
      }),
    onSuccess: (_data, { workoutId, dayId }) => {
      qc.invalidateQueries({ queryKey: ['sessions', workoutId, dayId] });
      qc.invalidateQueries({ queryKey: ['sessions', 'history'] });
      qc.invalidateQueries({ queryKey: ['sessions', 'detail'] });
      qc.invalidateQueries({ queryKey: ['user-stats'] });
    },
  });
}

interface DeleteSessionContext {
  sessionId: string;
  // context for cache invalidation
  workoutId: string;
  dayId: string;
}

export function useDeleteSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ sessionId }: DeleteSessionContext) =>
      apiFetch<void>(`/sessions/${sessionId}`, { method: 'DELETE' }),
    onSuccess: (_data, { workoutId, dayId }) => {
      qc.invalidateQueries({ queryKey: ['sessions', workoutId, dayId] });
      qc.invalidateQueries({ queryKey: ['sessions', 'history'] });
      qc.invalidateQueries({ queryKey: ['sessions', 'detail'] });
      qc.invalidateQueries({ queryKey: ['user-stats'] });
    },
  });
}

interface DeleteExerciseLogContext {
  sessionId: string;
  logId: string;
  // context for cache invalidation
  workoutId: string;
  dayId: string;
}

export function useDeleteExerciseLog() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ sessionId, logId }: DeleteExerciseLogContext) =>
      apiFetch<void>(`/sessions/${sessionId}/logs/${logId}`, { method: 'DELETE' }),
    onSuccess: (_data, { workoutId, dayId }) => {
      qc.invalidateQueries({ queryKey: ['sessions', workoutId, dayId] });
      qc.invalidateQueries({ queryKey: ['sessions', 'history'] });
      qc.invalidateQueries({ queryKey: ['sessions', 'detail'] });
      qc.invalidateQueries({ queryKey: ['user-stats'] });
    },
  });
}

interface SwapExerciseContext {
  sessionId: string;
  workoutExerciseId: string;
  // context for cache invalidation
  workoutId: string;
  dayId: string;
}

function invalidateAfterSwap(
  qc: ReturnType<typeof useQueryClient>,
  { workoutId, dayId }: SwapExerciseContext,
) {
  qc.invalidateQueries({ queryKey: ['sessions', workoutId, dayId] });
  qc.invalidateQueries({ queryKey: ['sessions', 'history'] });
  qc.invalidateQueries({ queryKey: ['sessions', 'detail'] });
}

/** Do another catalog exercise instead of the planned one, this session only. */
export function useSwapExercise() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ sessionId, workoutExerciseId, exerciseId }: SwapExerciseContext & { exerciseId: string }) =>
      apiFetch<WorkoutSessionResponse>(
        `/sessions/${sessionId}/exercises/${workoutExerciseId}/swap`,
        { method: 'PUT', body: JSON.stringify({ exercise_id: exerciseId }) },
      ),
    onSuccess: (_data, ctx) => invalidateAfterSwap(qc, ctx),
  });
}

/** Go back to the planned exercise. */
export function useUndoExerciseSwap() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ sessionId, workoutExerciseId }: SwapExerciseContext) =>
      apiFetch<WorkoutSessionResponse>(
        `/sessions/${sessionId}/exercises/${workoutExerciseId}/swap`,
        { method: 'DELETE' },
      ),
    onSuccess: (_data, ctx) => invalidateAfterSwap(qc, ctx),
  });
}

// ---------------------------------------------------------------------------
// Extra exercises — catalog exercises done on top of the routine day
// ---------------------------------------------------------------------------

/** Add a catalog exercise to this in-progress session only; the routine is untouched. */
export function useAddExtraExercise() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ sessionId, exerciseId }: SessionDayContext & { exerciseId: string }) =>
      apiFetch<SessionExtraExerciseResponse>(`/sessions/${sessionId}/extras`, {
        method: 'POST',
        body: JSON.stringify({ exercise_id: exerciseId }),
      }),
    onSuccess: (_data, { workoutId, dayId }) => {
      qc.invalidateQueries({ queryKey: ['sessions', workoutId, dayId] });
    },
  });
}

/** Remove an extra exercise that has no logged sets. */
export function useRemoveExtraExercise() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ sessionId, extraId }: SessionDayContext & { extraId: string }) =>
      apiFetch<void>(`/sessions/${sessionId}/extras/${extraId}`, { method: 'DELETE' }),
    onSuccess: (_data, { workoutId, dayId }) => {
      qc.invalidateQueries({ queryKey: ['sessions', workoutId, dayId] });
    },
  });
}

interface SessionDayContext {
  sessionId: string;
  // context for cache invalidation
  workoutId: string;
  dayId: string;
}

// ---------------------------------------------------------------------------
// Treadmill cardio — also allowed once the session is completed
// ---------------------------------------------------------------------------

export function useAddCardio() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ sessionId, values }: { sessionId: string; values: CardioValues }) =>
      apiFetch<CardioEntryResponse>(`/sessions/${sessionId}/cardio`, {
        method: 'POST',
        body: JSON.stringify({
          duration_minutes: values.durationMinutes,
          distance_km: values.distanceKm,
          speed_kmh: values.speedKmh,
          incline_percent: values.inclinePercent,
          calories: values.calories,
        }),
      }),
    // Every session view carries the cardio: the day's sessions, history, detail.
    onSuccess: () => qc.invalidateQueries({ queryKey: ['sessions'] }),
  });
}

export function useDeleteCardio() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ sessionId, entryId }: { sessionId: string; entryId: string }) =>
      apiFetch<void>(`/sessions/${sessionId}/cardio/${entryId}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['sessions'] }),
  });
}
