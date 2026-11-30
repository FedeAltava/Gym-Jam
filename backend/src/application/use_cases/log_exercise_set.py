"""LogExerciseSet use case — application layer."""
from __future__ import annotations

from collections.abc import Callable

from returns.result import Failure, Result, Success

from backend.src.application.commands import LogExerciseSetCommand
from backend.src.application.dtos import ExerciseLogDTO
from backend.src.application.errors import (
    ApplicationError,
    DomainViolationError,
    ExtraExerciseNotFoundError,
    SessionAlreadyCompletedError,
    SessionNotFoundError,
    SetAlreadyLoggedError,
    SetExceedsPlanError,
    UnauthorizedError,
    WorkoutNotFoundError,
)
from backend.src.domain.errors.session_errors import (
    SessionAlreadyCompleted,
    SessionError,
    SetAlreadyLogged,
    SetExceedsPlan,
)
from backend.src.domain.repositories.session_repository import SessionRepository
from backend.src.domain.repositories.workout_repository import WorkoutRepository
from backend.src.domain.entities.exercise_log import ExerciseLog
from backend.src.domain.entities.workout_session import WorkoutSession
from backend.src.domain.value_objects import SessionExtraExerciseId, WorkoutExerciseId
from backend.src.domain.value_objects.workout_session_id import WorkoutSessionId


class LogExerciseSetUseCase:
    def __init__(self, workout_repo: WorkoutRepository, session_repo: SessionRepository) -> None:
        self._workout_repo = workout_repo
        self._session_repo = session_repo

    async def execute(self, cmd: LogExerciseSetCommand) -> Result[ExerciseLogDTO, ApplicationError]:
        # 1. Load session
        session_id_result = WorkoutSessionId.from_string(cmd.session_id)
        if isinstance(session_id_result, Failure):
            return Failure(SessionNotFoundError(session_id=cmd.session_id))
        session_id = session_id_result.unwrap()
        session = await self._session_repo.get_by_id(session_id)
        if session is None:
            return Failure(SessionNotFoundError(session_id=cmd.session_id))

        # 2. Authorize
        if session.user_id != cmd.user_id:
            return Failure(UnauthorizedError(user_id=cmd.user_id, workout_id=str(session.workout_id.value)))

        # 3-5. Log against an extra of this session or a planned slot.
        if cmd.session_extra_exercise_id is not None:
            logged = self._log_extra_set(session, cmd)
        else:
            logged = await self._log_planned_set(session, cmd)
        if isinstance(logged, Failure):
            return logged
        log = logged.unwrap()

        # 6. Save and return
        await self._session_repo.save(session)
        return Success(ExerciseLogDTO.from_entity(log))

    def _log_extra_set(
        self, session: WorkoutSession, cmd: LogExerciseSetCommand
    ) -> Result[ExerciseLog, ApplicationError]:
        assert cmd.session_extra_exercise_id is not None
        # An extra of another session is simply absent here.
        extra_id_result = SessionExtraExerciseId.from_string(cmd.session_extra_exercise_id)
        extra = session.find_extra(extra_id_result.unwrap()) if isinstance(extra_id_result, Success) else None
        if extra is None:
            return Failure(ExtraExerciseNotFoundError(extra_id=cmd.session_extra_exercise_id))
        return _domain_result(
            cmd,
            cmd.session_extra_exercise_id,
            lambda: session.log_extra_set(
                extra=extra,
                set_number=cmd.set_number,
                reps_completed=cmd.reps_completed,
                weight_kg=cmd.weight_kg,
            ),
        )

    async def _log_planned_set(
        self, session: WorkoutSession, cmd: LogExerciseSetCommand
    ) -> Result[ExerciseLog, ApplicationError]:
        # 3. Load workout to get exercise
        workout = await self._workout_repo.get_by_id(session.workout_id)
        if workout is None:
            return Failure(WorkoutNotFoundError(workout_id=str(session.workout_id.value)))

        # 4. Find workout exercise by id
        ex_id_result = WorkoutExerciseId.from_string(cmd.workout_exercise_id or "")
        if isinstance(ex_id_result, Failure):
            return Failure(WorkoutNotFoundError(workout_id=str(session.workout_id.value)))
        exercise_id = ex_id_result.unwrap()

        # Scope the exercise lookup to the session's own training day.
        # This prevents cross-day injection: an exercise from a different
        # training day cannot be logged against this session.
        exercise = workout.find_exercise_in_day(session.training_day_id, exercise_id)
        if exercise is None:
            return Failure(WorkoutNotFoundError(workout_id=str(session.workout_id.value)))

        # 5. Delegate to domain — let domain errors propagate as ApplicationError
        return _domain_result(
            cmd,
            cmd.workout_exercise_id or "",
            lambda: session.log_set(
                exercise=exercise,
                set_number=cmd.set_number,
                reps_completed=cmd.reps_completed,
                weight_kg=cmd.weight_kg,
            ),
        )


def _domain_result(
    cmd: LogExerciseSetCommand, exercise_ref: str, log_set: Callable[[], ExerciseLog]
) -> Result[ExerciseLog, ApplicationError]:
    try:
        return Success(log_set())
    except SetAlreadyLogged:
        return Failure(SetAlreadyLoggedError(workout_exercise_id=exercise_ref, set_number=cmd.set_number))
    except SessionAlreadyCompleted:
        return Failure(SessionAlreadyCompletedError(session_id=cmd.session_id))
    except SetExceedsPlan as e:
        return Failure(SetExceedsPlanError(set_number=e.set_number, max_sets=e.max_sets))
    except SessionError as e:
        return Failure(DomainViolationError(domain_error=e, message=str(e)))
