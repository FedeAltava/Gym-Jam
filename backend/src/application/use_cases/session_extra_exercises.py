"""Session extra exercise use cases — add and remove catalog exercises done on
top of the routine day, for one session only."""
from __future__ import annotations

from returns.result import Failure, Result, Success

from backend.src.application.commands import (
    AddSessionExtraExerciseCommand,
    RemoveSessionExtraExerciseCommand,
)
from backend.src.application.dtos import SessionExtraExerciseDTO
from backend.src.application.errors import (
    ApplicationError,
    ExerciseNotFoundError,
    ExtraExerciseHasLoggedSetsError,
    ExtraExerciseNotFoundError,
    SessionAlreadyCompletedError,
)
from backend.src.application.use_cases.session_cardio import _load_owned_session
from backend.src.domain.errors.session_errors import ExerciseHasLoggedSets, SessionAlreadyCompleted
from backend.src.domain.repositories.exercise_repository import ExerciseRepository
from backend.src.domain.repositories.session_repository import SessionRepository
from backend.src.domain.value_objects import SessionExtraExerciseId


class AddSessionExtraExerciseUseCase:
    """The routine plan is untouched: the session records the extra exercise
    and its sets reference it instead of a planned slot."""

    def __init__(self, session_repo: SessionRepository, exercise_repo: ExerciseRepository) -> None:
        self._session_repo = session_repo
        self._exercise_repo = exercise_repo

    async def execute(
        self, cmd: AddSessionExtraExerciseCommand
    ) -> Result[SessionExtraExerciseDTO, ApplicationError]:
        loaded = await _load_owned_session(self._session_repo, cmd.session_id, cmd.user_id)
        if isinstance(loaded, Failure):
            return loaded
        session = loaded.unwrap()

        # Same check as a swap to a catalog exercise.
        if not await self._exercise_repo.exists(cmd.exercise_id):
            return Failure(ExerciseNotFoundError(exercise_id=cmd.exercise_id))

        try:
            extra = session.add_extra_exercise(cmd.exercise_id)
        except SessionAlreadyCompleted:
            return Failure(SessionAlreadyCompletedError(session_id=cmd.session_id))

        await self._session_repo.save(session)
        return Success(SessionExtraExerciseDTO.from_entity(extra))


class RemoveSessionExtraExerciseUseCase:
    def __init__(self, session_repo: SessionRepository) -> None:
        self._session_repo = session_repo

    async def execute(self, cmd: RemoveSessionExtraExerciseCommand) -> Result[None, ApplicationError]:
        loaded = await _load_owned_session(self._session_repo, cmd.session_id, cmd.user_id)
        if isinstance(loaded, Failure):
            return loaded
        session = loaded.unwrap()

        # An extra of another session is simply absent here — same 404 as a
        # nonexistent extra.
        extra_id_result = SessionExtraExerciseId.from_string(cmd.extra_id)
        if isinstance(extra_id_result, Failure):
            return Failure(ExtraExerciseNotFoundError(extra_id=cmd.extra_id))
        try:
            removed = session.remove_extra_exercise(extra_id_result.unwrap())
        except SessionAlreadyCompleted:
            return Failure(SessionAlreadyCompletedError(session_id=cmd.session_id))
        except ExerciseHasLoggedSets:
            return Failure(ExtraExerciseHasLoggedSetsError(extra_id=cmd.extra_id))
        if isinstance(removed, Failure):
            return Failure(ExtraExerciseNotFoundError(extra_id=cmd.extra_id))

        await self._session_repo.save(session)
        return Success(None)
