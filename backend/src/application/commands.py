from dataclasses import dataclass
from datetime import date


@dataclass(frozen=True)
class CreateWorkoutCommand:
    user_id: str
    name: str
    description: str | None
    training_days: tuple[str, ...]  # DayOfWeek string values


@dataclass(frozen=True)
class AddExerciseToWorkoutCommand:
    workout_id: str
    user_id: str
    day_of_week: str
    exercise_id: str
    sets: int = 3
    reps_per_set: int = 10
    weight_kg: float | None = None


@dataclass(frozen=True)
class RemoveExerciseFromWorkoutCommand:
    workout_id: str
    user_id: str
    day_of_week: str
    workout_exercise_id: str


@dataclass(frozen=True)
class AddTrainingDayCommand:
    workout_id: str
    user_id: str
    day_of_week: str


@dataclass(frozen=True)
class RemoveTrainingDayCommand:
    workout_id: str
    user_id: str
    day_of_week: str


@dataclass(frozen=True)
class ReorderExercisesCommand:
    workout_id: str
    user_id: str
    day_of_week: str
    ordered_exercise_ids: tuple[str, ...]


@dataclass(frozen=True)
class ReorderTrainingDaysCommand:
    workout_id: str
    user_id: str
    ordered_day_ids: tuple[str, ...]


@dataclass(frozen=True)
class GetWorkoutWithDaysQuery:
    workout_id: str
    user_id: str


@dataclass(frozen=True)
class DeleteWorkoutCommand:
    workout_id: str
    user_id: str


@dataclass(frozen=True)
class RenameWorkoutCommand:
    workout_id: str
    user_id: str
    new_name: str


@dataclass(frozen=True)
class StartWorkoutSessionCommand:
    user_id: str
    workout_id: str
    training_day_id: str


@dataclass(frozen=True)
class LogExerciseSetCommand:
    user_id: str
    session_id: str
    # Exactly one of a planned routine slot or an extra of this session.
    workout_exercise_id: str | None
    set_number: int
    reps_completed: int
    weight_kg: float | None
    session_extra_exercise_id: str | None = None


@dataclass(frozen=True)
class SwapSessionExerciseCommand:
    user_id: str
    session_id: str
    workout_exercise_id: str
    # None = undo: go back to the planned exercise.
    exercise_id: str | None


@dataclass(frozen=True)
class UpdateExerciseLogCommand:
    user_id: str
    session_id: str
    log_id: str
    reps_completed: int | None = None
    weight_kg: float | None = None
    # Fields explicitly present in the request body. Distinguishes "field
    # omitted" from "field sent as null" (e.g. clearing weight_kg).
    fields_set: frozenset[str] = frozenset()


@dataclass(frozen=True)
class DeleteExerciseLogCommand:
    user_id: str
    session_id: str
    log_id: str


@dataclass(frozen=True)
class AddCardioEntryCommand:
    user_id: str
    session_id: str
    duration_minutes: int | None = None
    distance_km: float | None = None
    speed_kmh: float | None = None
    incline_percent: float | None = None
    calories: int | None = None


@dataclass(frozen=True)
class DeleteCardioEntryCommand:
    user_id: str
    session_id: str
    entry_id: str


@dataclass(frozen=True)
class AddSessionExtraExerciseCommand:
    user_id: str
    session_id: str
    # Catalog exercise done on top of the routine day, this session only.
    exercise_id: str


@dataclass(frozen=True)
class RemoveSessionExtraExerciseCommand:
    user_id: str
    session_id: str
    extra_id: str


@dataclass(frozen=True)
class CompleteWorkoutSessionCommand:
    user_id: str
    session_id: str


@dataclass(frozen=True)
class DeleteWorkoutSessionCommand:
    user_id: str
    session_id: str


@dataclass(frozen=True)
class GetSessionsForDayCommand:
    user_id: str
    workout_id: str
    training_day_id: str


@dataclass(frozen=True)
class UpdateUserPreferencesCommand:
    user_id: str
    # None = leave the field unchanged (partial update).
    rest_seconds: int | None = None
    units: str | None = None


@dataclass(frozen=True)
class GetUserStatsQuery:
    user_id: str


@dataclass(frozen=True)
class GetSessionHistoryQuery:
    user_id: str
    workout_id: str | None = None
    day_id: str | None = None
    status: str | None = None  # "completed" | "in_progress" | None (no filter)
    date_from: date | None = None
    date_to: date | None = None
    limit: int = 20
    offset: int = 0


@dataclass(frozen=True)
class RegisterUserCommand:
    email: str
    password: str


@dataclass(frozen=True)
class SetWorkoutActiveCommand:
    workout_id: str
    user_id: str
    is_active: bool


@dataclass(frozen=True)
class GetWorkoutsByUserQuery:
    user_id: str
    limit: int = 50
    offset: int = 0


@dataclass(frozen=True)
class UploadDietPlanCommand:
    user_id: str
    pdf_bytes: bytes
    filename: str


@dataclass(frozen=True)
class GetDietPlanQuery:
    user_id: str
    diet_plan_id: str


@dataclass(frozen=True)
class DeleteDietPlanCommand:
    user_id: str
    diet_plan_id: str


@dataclass(frozen=True)
class SetDietPlanCompletedCommand:
    user_id: str
    diet_plan_id: str
    completed: bool


@dataclass(frozen=True)
class ListDietPlansQuery:
    user_id: str



@dataclass(frozen=True)
class RecordBodyWeightCommand:
    user_id: str
    measured_on: date
    weight_kg: float


@dataclass(frozen=True)
class DeleteBodyWeightCommand:
    user_id: str
    measured_on: date
