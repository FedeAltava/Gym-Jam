"""SQL resolution of the catalog exercise a logged set was done for."""
from __future__ import annotations

from sqlalchemy import Select, func
from sqlalchemy.sql.elements import ColumnElement

from backend.src.infrastructure.persistence.models import (
    SessionExerciseSwapModel,
    SessionExtraExerciseModel,
    WorkoutExerciseModel,
    WorkoutLogModel,
)


def done_exercise_id() -> ColumnElement[str]:
    # A session swap replaces the plan row's catalog id for that session; a
    # set of an extra exercise has no plan row and carries its own.
    return func.coalesce(
        SessionExerciseSwapModel.exercise_id,
        WorkoutExerciseModel.exercise_id,
        SessionExtraExerciseModel.exercise_id,
    )


def join_done_exercise(stmt: Select) -> Select:
    """Join a statement selecting from workout_logs to the rows `done_exercise_id` reads."""
    return (
        stmt.outerjoin(
            WorkoutExerciseModel,
            WorkoutLogModel.workout_exercise_id == WorkoutExerciseModel.id,
        )
        .outerjoin(
            SessionExerciseSwapModel,
            (SessionExerciseSwapModel.session_id == WorkoutLogModel.session_id)
            & (SessionExerciseSwapModel.workout_exercise_id == WorkoutLogModel.workout_exercise_id),
        )
        .outerjoin(
            SessionExtraExerciseModel,
            WorkoutLogModel.session_extra_exercise_id == SessionExtraExerciseModel.id,
        )
    )
