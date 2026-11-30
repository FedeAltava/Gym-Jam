from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from backend.src.domain.aggregates.workout import Workout
from backend.src.domain.entities.body_weight_entry import BodyWeightEntry
from backend.src.domain.entities.cardio_entry import CardioEntry
from backend.src.domain.entities.diet_plan import DietPlan
from backend.src.domain.entities.exercise import Exercise
from backend.src.domain.entities.exercise_log import ExerciseLog
from backend.src.domain.entities.session_extra_exercise import SessionExtraExercise
from backend.src.domain.entities.training_day import TrainingDay
from backend.src.domain.entities.workout_exercise import WorkoutExercise
from backend.src.domain.entities.workout_session import WorkoutSession


@dataclass(frozen=True)
class ExerciseDTO:
    id: str
    name: str
    muscle_group: str
    is_bodyweight: bool

    @classmethod
    def from_entity(cls, exercise: Exercise) -> "ExerciseDTO":
        return cls(
            id=exercise.id,
            name=exercise.name,
            muscle_group=exercise.muscle_group,
            is_bodyweight=exercise.is_bodyweight,
        )


@dataclass(frozen=True)
class TokenPairDTO:
    access_token: str
    refresh_token: str


@dataclass(frozen=True)
class WorkoutExerciseDTO:
    id: str
    exercise_id: str
    day: str
    order: int
    sets: int
    reps_per_set: int
    weight_kg: float | None

    @classmethod
    def from_entity(cls, exercise: WorkoutExercise) -> "WorkoutExerciseDTO":
        return cls(
            id=str(exercise.id.value),
            exercise_id=exercise.exercise_id,
            day=exercise.day.value,
            order=exercise.order,
            sets=exercise.sets,
            reps_per_set=exercise.reps_per_set,
            weight_kg=exercise.weight_kg,
        )

    @classmethod
    def from_exercise(cls, exercise: WorkoutExercise) -> "WorkoutExerciseDTO":
        return cls.from_entity(exercise)


@dataclass(frozen=True)
class TrainingDayDTO:
    id: str
    day_of_week: str
    order: int
    exercises: tuple[WorkoutExerciseDTO, ...]

    @classmethod
    def from_entity(cls, training_day: TrainingDay) -> "TrainingDayDTO":
        return cls(
            id=str(training_day.id.value),
            day_of_week=training_day.day.value,
            order=training_day.order,
            exercises=tuple(
                WorkoutExerciseDTO.from_entity(ex)
                for ex in training_day.exercises
            ),
        )

    @classmethod
    def from_training_day(cls, training_day: TrainingDay) -> "TrainingDayDTO":
        return cls.from_entity(training_day)


@dataclass(frozen=True)
class WorkoutWithDaysDTO:
    id: str
    user_id: str
    name: str
    description: str | None
    is_active: bool
    training_days: tuple[TrainingDayDTO, ...]

    @classmethod
    def from_aggregate(cls, workout: Workout) -> "WorkoutWithDaysDTO":
        return cls(
            id=str(workout.id.value),
            user_id=workout.user_id,
            name=workout.name.value,
            description=workout.description,
            is_active=workout.is_active,
            training_days=tuple(
                TrainingDayDTO.from_entity(td)
                for td in sorted(
                    workout.get_training_days().values(),
                    key=lambda td: td.order,
                )
            ),
        )

    @classmethod
    def from_workout(cls, workout: Workout) -> "WorkoutWithDaysDTO":
        return cls.from_aggregate(workout)


@dataclass(frozen=True)
class ExerciseLogDTO:
    id: str
    session_id: str
    # Exactly one is set: a planned routine slot or an extra of the session.
    workout_exercise_id: str | None
    set_number: int
    reps_completed: int
    weight_kg: float | None
    session_extra_exercise_id: str | None = None

    @classmethod
    def from_entity(cls, log: ExerciseLog) -> "ExerciseLogDTO":
        return cls(
            id=str(log.id.value),
            session_id=str(log.session_id.value),
            workout_exercise_id=(
                str(log.workout_exercise_id.value) if log.workout_exercise_id is not None else None
            ),
            set_number=log.set_number,
            reps_completed=log.reps_completed,
            weight_kg=log.weight_kg,
            session_extra_exercise_id=(
                str(log.session_extra_exercise_id.value)
                if log.session_extra_exercise_id is not None
                else None
            ),
        )


@dataclass(frozen=True)
class LastSetDTO:
    exercise_id: str
    set_number: int
    reps_completed: int
    weight_kg: float | None


@dataclass(frozen=True)
class ExerciseSwapDTO:
    workout_exercise_id: str
    exercise_id: str


@dataclass(frozen=True)
class SessionExtraExerciseDTO:
    """A catalog exercise done on top of the routine day, this session only."""

    id: str
    exercise_id: str

    @classmethod
    def from_entity(cls, extra: SessionExtraExercise) -> "SessionExtraExerciseDTO":
        return cls(id=str(extra.id.value), exercise_id=extra.exercise_id)


@dataclass(frozen=True)
class CardioEntryDTO:
    """Treadmill cardio recorded in a session; every value is optional."""

    id: str
    duration_minutes: int | None
    distance_km: float | None
    speed_kmh: float | None
    incline_percent: float | None
    calories: int | None

    @classmethod
    def from_entity(cls, entry: CardioEntry) -> "CardioEntryDTO":
        return cls(
            id=str(entry.id.value),
            duration_minutes=entry.duration_minutes,
            distance_km=entry.distance_km,
            speed_kmh=entry.speed_kmh,
            incline_percent=entry.incline_percent,
            calories=entry.calories,
        )


@dataclass(frozen=True)
class SessionHistoryLogDTO:
    id: str
    # None for a set of an extra exercise of the session.
    workout_exercise_id: str | None
    # Catalog exercise actually done for this set (a swap replaces the plan's).
    exercise_id: str
    exercise_name: str
    muscle_group: str | None
    set_number: int
    reps_completed: int
    weight_kg: float | None


@dataclass(frozen=True)
class SessionRecordDTO:
    """A personal record this session holds, with the set that achieved it."""

    exercise_id: str
    weight_kg: float
    reps: int
    # Epley estimate of the record set, rounded to 0.1 kg.
    estimated_one_rep_max_kg: float


@dataclass(frozen=True)
class SessionHistoryItemDTO:
    id: str
    workout_id: str
    training_day_id: str
    workout_name: str
    day_of_week: str
    started_at: str
    completed_at: str | None
    status: str
    logs: tuple[SessionHistoryLogDTO, ...]
    # PRs achieved in this session; always len(records).
    pr_count: int = 0
    records: tuple[SessionRecordDTO, ...] = ()
    # completed_at - started_at in whole seconds; None while in progress.
    duration_seconds: int | None = None
    cardio: tuple[CardioEntryDTO, ...] = ()


@dataclass(frozen=True)
class PaginatedSessionHistoryDTO:
    items: tuple[SessionHistoryItemDTO, ...]
    total: int
    page: int
    page_size: int


@dataclass(frozen=True)
class UserStatsDTO:
    total_sessions: int
    streak: int
    total_prs: int
    weekly_volume_kg: float
    weekly_sessions: int
    weekly_prs: int


@dataclass(frozen=True)
class WorkoutSessionDTO:
    id: str
    user_id: str
    workout_id: str
    training_day_id: str
    started_at: str
    status: str
    completed_at: str | None
    logs: tuple[ExerciseLogDTO, ...]
    # completed_at - started_at in whole seconds; None while in progress.
    duration_seconds: int | None = None
    # Planned exercises replaced in this session only.
    swaps: tuple[ExerciseSwapDTO, ...] = ()
    # Treadmill cardio recorded in this session, in the order it was added.
    cardio: tuple[CardioEntryDTO, ...] = ()
    # Exercises done on top of the routine day, in the order they were added.
    extras: tuple[SessionExtraExerciseDTO, ...] = ()

    @classmethod
    def from_aggregate(cls, session: WorkoutSession) -> "WorkoutSessionDTO":
        duration_seconds = (
            int((session.completed_at - session.started_at).total_seconds())
            if session.completed_at is not None
            else None
        )
        return cls(
            id=str(session.id.value),
            user_id=session.user_id,
            workout_id=str(session.workout_id.value),
            training_day_id=str(session.training_day_id.value),
            started_at=session.started_at.isoformat(),
            status=session.status,
            completed_at=session.completed_at.isoformat() if session.completed_at is not None else None,
            logs=tuple(ExerciseLogDTO.from_entity(log) for log in session.logs),
            duration_seconds=duration_seconds,
            swaps=tuple(
                ExerciseSwapDTO(workout_exercise_id=str(we_id.value), exercise_id=exercise_id)
                for we_id, exercise_id in session.swaps.items()
            ),
            cardio=tuple(CardioEntryDTO.from_entity(entry) for entry in session.cardio),
            extras=tuple(SessionExtraExerciseDTO.from_entity(extra) for extra in session.extras),
        )


@dataclass(frozen=True)
class DietPlanDTO:
    id: str
    user_id: str
    title: str
    calories: int | None
    menu_json: dict
    uploaded_at: datetime
    group_id: str | None = None
    person: str | None = None
    completed: bool = False

    @classmethod
    def from_aggregate(cls, plan: DietPlan) -> "DietPlanDTO":
        return cls(
            id=str(plan.id.value),
            user_id=plan.user_id,
            title=plan.title,
            calories=plan.calories,
            menu_json=plan.menu,
            uploaded_at=plan.uploaded_at,
            group_id=plan.group_id,
            person=plan.person,
            completed=plan.completed,
        )


@dataclass(frozen=True)
class DietPlanSummaryDTO:
    id: str
    user_id: str
    title: str
    calories: int | None
    uploaded_at: datetime
    group_id: str | None = None
    person: str | None = None
    completed: bool = False

    @classmethod
    def from_aggregate(cls, plan: DietPlan) -> "DietPlanSummaryDTO":
        return cls(
            id=str(plan.id.value),
            user_id=plan.user_id,
            title=plan.title,
            calories=plan.calories,
            uploaded_at=plan.uploaded_at,
            group_id=plan.group_id,
            person=plan.person,
            completed=plan.completed,
        )


@dataclass(frozen=True)
class BodyWeightEntryDTO:
    measured_on: str  # ISO date, YYYY-MM-DD
    weight_kg: float

    @classmethod
    def from_entity(cls, entry: BodyWeightEntry) -> "BodyWeightEntryDTO":
        return cls(measured_on=entry.measured_on.isoformat(), weight_kg=entry.weight_kg)
