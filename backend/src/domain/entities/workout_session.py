"""WorkoutSession aggregate root — owns ExerciseLog children."""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import UTC, datetime

from returns.result import Failure, Result, Success

from backend.src.domain.entities.cardio_entry import CardioEntry
from backend.src.domain.entities.exercise_log import ExerciseLog
from backend.src.domain.entities.session_extra_exercise import SessionExtraExercise
from backend.src.domain.entities.workout_exercise import WorkoutExercise
from backend.src.domain.errors.session_errors import (
    CardioEntryNotFound,
    ExerciseHasLoggedSets,
    ExtraExerciseNotFound,
    InvalidRepsCompleted,
    InvalidSetNumber,
    LogNotFound,
    SessionAlreadyCompleted,
    SetAlreadyLogged,
    SetExceedsPlan,
)
from backend.src.domain.value_objects.cardio_entry_id import CardioEntryId
from backend.src.domain.value_objects.exercise_log_id import ExerciseLogId
from backend.src.domain.value_objects.session_extra_exercise_id import SessionExtraExerciseId
from backend.src.domain.value_objects.training_day_id import TrainingDayId
from backend.src.domain.value_objects.workout_exercise_id import WorkoutExerciseId
from backend.src.domain.value_objects.workout_id import WorkoutId
from backend.src.domain.value_objects.workout_session_id import WorkoutSessionId


@dataclass(eq=False)
class WorkoutSession:
    id: WorkoutSessionId
    user_id: str
    workout_id: WorkoutId
    training_day_id: TrainingDayId
    started_at: datetime
    completed_at: datetime | None = field(default=None)
    _logs: list[ExerciseLog] = field(default_factory=list, repr=False)
    # Planned slot -> catalog exercise done instead, for this session only.
    _swaps: dict[WorkoutExerciseId, str] = field(default_factory=dict, repr=False)
    # Treadmill cardio recorded in this session, in the order it was added.
    _cardio: list[CardioEntry] = field(default_factory=list, repr=False)
    # Catalog exercises done on top of the routine day, in the order added.
    _extras: list[SessionExtraExercise] = field(default_factory=list, repr=False)

    def __eq__(self, other: object) -> bool:
        if not isinstance(other, WorkoutSession):
            return NotImplemented
        return self.id == other.id

    def __hash__(self) -> int:
        return hash(self.id)

    @property
    def status(self) -> str:
        return "completed" if self.completed_at is not None else "in_progress"

    @property
    def logs(self) -> list[ExerciseLog]:
        return list(self._logs)

    @property
    def swaps(self) -> dict[WorkoutExerciseId, str]:
        return dict(self._swaps)

    @property
    def cardio(self) -> list[CardioEntry]:
        return list(self._cardio)

    @property
    def extras(self) -> list[SessionExtraExercise]:
        return list(self._extras)

    def find_extra(self, extra_id: SessionExtraExerciseId) -> SessionExtraExercise | None:
        return next((extra for extra in self._extras if extra.id == extra_id), None)

    def log_set(
        self,
        exercise: WorkoutExercise,
        set_number: int,
        reps_completed: int,
        weight_kg: float | None,
    ) -> ExerciseLog:
        if self.completed_at is not None:
            raise SessionAlreadyCompleted()

        if set_number < 1:
            raise SetExceedsPlan(set_number=set_number, max_sets=exercise.sets)

        if reps_completed < 1:
            raise InvalidRepsCompleted(reps=reps_completed)

        for existing_log in self._logs:
            if (
                existing_log.workout_exercise_id == exercise.id
                and existing_log.set_number == set_number
            ):
                raise SetAlreadyLogged(
                    workout_exercise_id=str(exercise.id.value),
                    set_number=set_number,
                )

        log = ExerciseLog(
            id=ExerciseLogId.generate(),
            session_id=self.id,
            workout_exercise_id=exercise.id,
            set_number=set_number,
            reps_completed=reps_completed,
            weight_kg=weight_kg,
        )
        self._logs.append(log)
        return log

    def log_extra_set(
        self,
        extra: SessionExtraExercise,
        set_number: int,
        reps_completed: int,
        weight_kg: float | None,
    ) -> ExerciseLog:
        """Log a set of an extra exercise; an extra has no planned set count."""
        if self.completed_at is not None:
            raise SessionAlreadyCompleted()

        if extra not in self._extras:
            raise ExtraExerciseNotFound(extra_id=str(extra.id.value))

        if set_number < 1:
            raise InvalidSetNumber(set_number=set_number)

        if reps_completed < 1:
            raise InvalidRepsCompleted(reps=reps_completed)

        for existing_log in self._logs:
            if (
                existing_log.session_extra_exercise_id == extra.id
                and existing_log.set_number == set_number
            ):
                raise SetAlreadyLogged(
                    workout_exercise_id=str(extra.id.value),
                    set_number=set_number,
                )

        log = ExerciseLog(
            id=ExerciseLogId.generate(),
            session_id=self.id,
            workout_exercise_id=None,
            set_number=set_number,
            reps_completed=reps_completed,
            weight_kg=weight_kg,
            session_extra_exercise_id=extra.id,
        )
        self._logs.append(log)
        return log

    def remove_log(self, log_id: ExerciseLogId) -> Result[None, LogNotFound]:
        # No completed-session guard on purpose: log edits on completed
        # sessions are allowed (consistent with UpdateExerciseLogUseCase).
        log = next((entry for entry in self._logs if entry.id == log_id), None)
        if log is None:
            return Failure(LogNotFound(log_id=str(log_id.value)))
        self._logs.remove(log)
        return Success(None)

    def swap_exercise(self, exercise: WorkoutExercise, exercise_id: str) -> None:
        """Do `exercise_id` instead of the planned exercise in this session.

        Swapping back to the planned exercise removes the swap. Logged sets
        would silently change exercise, so a slot with sets cannot be swapped.
        """
        if self.completed_at is not None:
            raise SessionAlreadyCompleted()

        if any(log.workout_exercise_id == exercise.id for log in self._logs):
            raise ExerciseHasLoggedSets(workout_exercise_id=str(exercise.id.value))

        if exercise_id == exercise.exercise_id:
            self._swaps.pop(exercise.id, None)
        else:
            self._swaps[exercise.id] = exercise_id

    def add_extra_exercise(self, exercise_id: str) -> SessionExtraExercise:
        """Do catalog exercise `exercise_id` on top of the routine day, this session only."""
        if self.completed_at is not None:
            raise SessionAlreadyCompleted()
        extra = SessionExtraExercise.add(self.id, exercise_id)
        self._extras.append(extra)
        return extra

    def remove_extra_exercise(
        self, extra_id: SessionExtraExerciseId
    ) -> Result[None, ExtraExerciseNotFound]:
        """Drop an extra added by mistake. Its sets would be lost, so an
        extra with logged sets cannot be removed (same rule as a swap)."""
        extra = self.find_extra(extra_id)
        if extra is None:
            return Failure(ExtraExerciseNotFound(extra_id=str(extra_id.value)))
        if self.completed_at is not None:
            raise SessionAlreadyCompleted()
        if any(log.session_extra_exercise_id == extra_id for log in self._logs):
            raise ExerciseHasLoggedSets(workout_exercise_id=str(extra_id.value))
        self._extras.remove(extra)
        return Success(None)

    def add_cardio(
        self,
        *,
        duration_minutes: int | None = None,
        distance_km: float | None = None,
        speed_kmh: float | None = None,
        incline_percent: float | None = None,
        calories: int | None = None,
    ) -> CardioEntry:
        # No completed-session guard on purpose: cardio usually comes after
        # the last set, often once the session is already finished.
        entry = CardioEntry.record(
            self.id,
            duration_minutes=duration_minutes,
            distance_km=distance_km,
            speed_kmh=speed_kmh,
            incline_percent=incline_percent,
            calories=calories,
        )
        self._cardio.append(entry)
        return entry

    def remove_cardio(self, entry_id: CardioEntryId) -> Result[None, CardioEntryNotFound]:
        # Allowed on completed sessions too, like add_cardio and remove_log.
        entry = next((item for item in self._cardio if item.id == entry_id), None)
        if entry is None:
            return Failure(CardioEntryNotFound(entry_id=str(entry_id.value)))
        self._cardio.remove(entry)
        return Success(None)

    def complete(self, at: datetime | None = None) -> None:
        # `at` backdates an automatic completion to the session's last activity.
        if self.completed_at is None:
            self.completed_at = at or datetime.now(UTC)
