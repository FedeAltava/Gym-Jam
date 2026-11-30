export interface UserResponse {
  id: string;
  email: string;
  created_at: string;
  rest_seconds: number;
  units: 'kg' | 'lb';
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
}

export interface ExerciseResponse {
  id: string;
  name: string;
  muscle_group: string;
  is_bodyweight: boolean;
}

export interface WorkoutExerciseResponse {
  id: string;
  exercise_id: string;
  order: number;
  sets: number;
  reps_per_set: number;
  weight_kg: number | null;
}

export interface TrainingDayResponse {
  id: string;
  day_of_week: string;
  order: number;
  exercises: WorkoutExerciseResponse[];
}

export interface ExerciseLogResponse {
  id: string;
  session_id: string;
  // Exactly one is set: a routine slot or an extra exercise of the session.
  workout_exercise_id: string | null;
  session_extra_exercise_id: string | null;
  set_number: number;
  reps_completed: number;
  weight_kg: number | null;
}

// Latest logged set with this set number of a catalog exercise (GET /exercises/last-sets).
export interface LastSetResponse {
  exercise_id: string;
  set_number: number;
  reps_completed: number;
  weight_kg: number | null;
}

// A planned exercise replaced by another catalog exercise for one session only.
export interface ExerciseSwapResponse {
  workout_exercise_id: string;
  exercise_id: string;
}

// A catalog exercise done on top of the routine day, this session only.
export interface SessionExtraExerciseResponse {
  id: string;
  exercise_id: string;
}

// Treadmill cardio recorded in a session; every value is optional.
export interface CardioEntryResponse {
  id: string;
  duration_minutes: number | null;
  distance_km: number | null;
  speed_kmh: number | null;
  incline_percent: number | null;
  calories: number | null;
}

export interface WorkoutSessionResponse {
  id: string;
  workout_id: string;
  training_day_id: string;
  started_at: string;
  status: 'in_progress' | 'completed';
  completed_at: string | null;
  // Whole seconds between started_at and completed_at; null in progress.
  duration_seconds: number | null;
  logs: ExerciseLogResponse[];
  swaps: ExerciseSwapResponse[];
  // In the order it was added.
  cardio: CardioEntryResponse[];
  // In the order they were added.
  extras: SessionExtraExerciseResponse[];
}

export interface WorkoutResponse {
  id: string;
  name: string;
  description: string | null;
  is_active: boolean;
  training_days: TrainingDayResponse[];
}

export interface ApiError {
  detail: string;
}

// ─── Nutrition / Diet Plan types ─────────────────────────────────────────────

export interface DietPlanSummary {
  id: string;
  user_id: string;
  title: string;
  calories: number | null;
  uploaded_at: string;
  /** Variants of the same menu (one per person) share a group_id. */
  group_id?: string | null;
  person?: string | null;
  /** Ticked once the menu was followed; shared by every variant of a group. */
  completed?: boolean;
}

export interface MealOption {
  name: string;
  ingredients: string[];
}

export interface DayMeal {
  name: string;
  ingredients: string[];
  is_free: boolean;
}

export interface SharedMeals {
  desayuno: MealOption[];
  almuerzo_options: MealOption[];
  merienda: MealOption[];
}

export interface DayMenu {
  day: string;
  comida: DayMeal;
  cena: DayMeal;
}

export interface ParsedMenu {
  title: string;
  calories: number | null;
  shared: SharedMeals;
  days: DayMenu[];
}

export interface DietPlan {
  id: string;
  user_id: string;
  title: string;
  calories: number | null;
  menu_json: ParsedMenu;
  uploaded_at: string;
  group_id?: string | null;
  person?: string | null;
  completed?: boolean;
}

export interface UserStats {
  total_sessions: number;
  streak: number;
  total_prs: number;
  weekly_volume_kg: number;
  weekly_sessions: number;
  weekly_prs: number;
}

export interface SessionHistoryLogResponse {
  id: string;
  // Null for a set of an extra exercise of the session.
  workout_exercise_id: string | null;
  // Catalog exercise actually done for this set (a swap replaces the plan's).
  exercise_id: string;
  exercise_name: string;
  muscle_group: string | null;
  set_number: number;
  reps_completed: number;
  weight_kg: number | null;
}

export interface SessionHistoryResponse {
  items: SessionHistoryItemResponse[];
  total: number;
  page: number;
  page_size: number;
}

// A personal record a session holds, with the exact set that achieved it.
export interface SessionRecordResponse {
  exercise_id: string;
  weight_kg: number;
  reps: number;
  // Epley estimate of the record set, rounded to 0.1 kg.
  estimated_one_rep_max_kg: number;
}

export interface SessionHistoryItemResponse {
  id: string;
  workout_id: string;
  training_day_id: string;
  workout_name: string;
  day_of_week: string;
  started_at: string;
  completed_at: string | null;
  status: 'completed' | 'in_progress';
  duration_seconds: number | null;
  // Always records.length.
  pr_count: number;
  records: SessionRecordResponse[];
  logs: SessionHistoryLogResponse[];
  // In the order it was added.
  cardio: CardioEntryResponse[];
}

// One body weight measurement per day (kg).
export interface BodyWeightEntryResponse {
  measured_on: string; // YYYY-MM-DD
  weight_kg: number;
}
