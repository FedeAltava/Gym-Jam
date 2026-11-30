"""Sessions router — application layer entry point for workout session endpoints."""
from __future__ import annotations

from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from returns.result import Failure
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from backend.src.application.commands import (
    AddCardioEntryCommand,
    AddSessionExtraExerciseCommand,
    CompleteWorkoutSessionCommand,
    DeleteCardioEntryCommand,
    DeleteExerciseLogCommand,
    DeleteWorkoutSessionCommand,
    GetSessionHistoryQuery,
    GetSessionsForDayCommand,
    LogExerciseSetCommand,
    RemoveSessionExtraExerciseCommand,
    StartWorkoutSessionCommand,
    SwapSessionExerciseCommand,
    UpdateExerciseLogCommand,
)
from backend.src.application.use_cases.complete_workout_session import CompleteWorkoutSessionUseCase
from backend.src.application.use_cases.delete_exercise_log import DeleteExerciseLogUseCase
from backend.src.application.use_cases.delete_workout_session import DeleteWorkoutSessionUseCase
from backend.src.application.use_cases.get_session_history import GetSessionHistoryUseCase
from backend.src.application.use_cases.get_sessions_for_day import GetSessionsForDayUseCase
from backend.src.application.use_cases.get_workout_session import GetWorkoutSessionUseCase
from backend.src.application.use_cases.log_exercise_set import LogExerciseSetUseCase
from backend.src.application.use_cases.session_cardio import AddCardioEntryUseCase, DeleteCardioEntryUseCase
from backend.src.application.use_cases.session_extra_exercises import (
    AddSessionExtraExerciseUseCase,
    RemoveSessionExtraExerciseUseCase,
)
from backend.src.application.use_cases.start_workout_session import StartWorkoutSessionUseCase
from backend.src.application.use_cases.swap_session_exercise import SwapSessionExerciseUseCase
from backend.src.application.use_cases.update_exercise_log import UpdateExerciseLogUseCase
from backend.src.infrastructure.database import get_session
from backend.src.presentation.dependencies import (
    complete_idle_sessions,
    get_add_cardio_entry_uc,
    get_add_extra_exercise_uc,
    get_complete_session_uc,
    get_current_user_id,
    get_delete_cardio_entry_uc,
    get_delete_log_uc,
    get_delete_session_uc,
    get_get_sessions_for_day_uc,
    get_log_exercise_set_uc,
    get_remove_extra_exercise_uc,
    get_get_workout_session_uc,
    get_session_history_uc,
    get_start_session_uc,
    get_swap_session_exercise_uc,
    get_update_log_uc,
)
from backend.src.presentation.schemas.session_schemas import (
    AddCardioRequest,
    AddExtraExerciseRequest,
    CardioEntryResponse,
    ExerciseLogResponse,
    LogSetRequest,
    PaginatedSessionHistoryResponse,
    SessionExtraExerciseResponse,
    SessionHistoryItemResponse,
    SwapExerciseRequest,
    UpdateLogRequest,
    WorkoutSessionResponse,
)

router = APIRouter(redirect_slashes=False)


@router.post(
    "/workouts/{workout_id}/days/{day_id}/sessions",
    status_code=201,
    response_model=WorkoutSessionResponse,
    dependencies=[Depends(complete_idle_sessions)],
)
async def start_session(
    workout_id: str,
    day_id: str,
    uc: StartWorkoutSessionUseCase = Depends(get_start_session_uc),
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session),
) -> WorkoutSessionResponse:
    cmd = StartWorkoutSessionCommand(
        user_id=user_id,
        workout_id=workout_id,
        training_day_id=day_id,
    )
    result = await uc.execute(cmd)
    if isinstance(result, Failure):
        raise result.failure()
    try:
        await session.commit()
    except IntegrityError:
        await session.rollback()
        raise HTTPException(status_code=409, detail="Session already in progress for this training day")
    return WorkoutSessionResponse.from_dto(result.unwrap())


@router.get(
    "/workouts/{workout_id}/days/{day_id}/sessions",
    status_code=200,
    response_model=list[WorkoutSessionResponse],
    dependencies=[Depends(complete_idle_sessions)],
)
async def get_sessions_for_day(
    workout_id: str,
    day_id: str,
    uc: GetSessionsForDayUseCase = Depends(get_get_sessions_for_day_uc),
    user_id: str = Depends(get_current_user_id),
) -> list[WorkoutSessionResponse]:
    cmd = GetSessionsForDayCommand(
        user_id=user_id,
        workout_id=workout_id,
        training_day_id=day_id,
    )
    result = await uc.execute(cmd)
    if isinstance(result, Failure):
        raise result.failure()
    return [WorkoutSessionResponse.from_dto(dto) for dto in result.unwrap()]


# Router is mounted with prefix="" (see main.py), so this is GET /sessions.
@router.get(
    "/sessions",
    status_code=200,
    response_model=PaginatedSessionHistoryResponse,
    dependencies=[Depends(complete_idle_sessions)],
)
async def get_session_history(
    workout_id: str | None = None,
    day_id: str | None = None,
    status: Literal["completed", "in_progress"] | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    uc: GetSessionHistoryUseCase = Depends(get_session_history_uc),
    user_id: str = Depends(get_current_user_id),
) -> PaginatedSessionHistoryResponse:
    offset = (page - 1) * page_size
    query = GetSessionHistoryQuery(
        user_id=user_id,
        workout_id=workout_id,
        day_id=day_id,
        status=status,
        date_from=date_from,
        date_to=date_to,
        limit=page_size,
        offset=offset,
    )
    result = await uc.execute(query)
    if isinstance(result, Failure):
        raise result.failure()
    return PaginatedSessionHistoryResponse.from_dto(result.unwrap())


@router.get(
    "/sessions/{session_id}",
    status_code=200,
    response_model=SessionHistoryItemResponse,
)
async def get_session_detail(
    session_id: str,
    uc: GetWorkoutSessionUseCase = Depends(get_get_workout_session_uc),
    user_id: str = Depends(get_current_user_id),
) -> SessionHistoryItemResponse:
    result = await uc.execute(session_id=session_id, user_id=user_id)
    if isinstance(result, Failure):
        raise result.failure()
    return SessionHistoryItemResponse.from_dto(result.unwrap())


@router.post(
    "/sessions/{session_id}/logs",
    status_code=201,
    response_model=ExerciseLogResponse,
)
async def log_exercise_set(
    session_id: str,
    body: LogSetRequest,
    uc: LogExerciseSetUseCase = Depends(get_log_exercise_set_uc),
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session),
) -> ExerciseLogResponse:
    cmd = LogExerciseSetCommand(
        user_id=user_id,
        session_id=session_id,
        workout_exercise_id=body.workout_exercise_id,
        session_extra_exercise_id=body.session_extra_exercise_id,
        set_number=body.set_number,
        reps_completed=body.reps_completed,
        weight_kg=body.weight_kg,
    )
    result = await uc.execute(cmd)
    if isinstance(result, Failure):
        raise result.failure()
    try:
        await session.commit()
    except IntegrityError:
        await session.rollback()
        raise HTTPException(status_code=409, detail="Set already logged (concurrent request)")
    return ExerciseLogResponse.from_dto(result.unwrap())


@router.patch(
    "/sessions/{session_id}/logs/{log_id}",
    status_code=200,
    response_model=ExerciseLogResponse,
)
async def update_exercise_log(
    session_id: str,
    log_id: str,
    body: UpdateLogRequest,
    uc: UpdateExerciseLogUseCase = Depends(get_update_log_uc),
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session),
) -> ExerciseLogResponse:
    cmd = UpdateExerciseLogCommand(
        user_id=user_id,
        session_id=session_id,
        log_id=log_id,
        reps_completed=body.reps_completed,
        weight_kg=body.weight_kg,
        # model_fields_set = fields explicitly present in the request body.
        # Lets the use case distinguish "omitted" from "sent as null" so an
        # explicit weight_kg: null clears the stored weight.
        fields_set=frozenset(body.model_fields_set),
    )
    result = await uc.execute(cmd)
    if isinstance(result, Failure):
        raise result.failure()
    await session.commit()
    return ExerciseLogResponse.from_dto(result.unwrap())


@router.delete(
    "/sessions/{session_id}/logs/{log_id}",
    status_code=204,
)
async def delete_exercise_log(
    session_id: str,
    log_id: str,
    uc: DeleteExerciseLogUseCase = Depends(get_delete_log_uc),
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session),
) -> None:
    cmd = DeleteExerciseLogCommand(user_id=user_id, session_id=session_id, log_id=log_id)
    result = await uc.execute(cmd)
    if isinstance(result, Failure):
        raise result.failure()
    await session.commit()


async def _swap(
    uc: SwapSessionExerciseUseCase,
    session: AsyncSession,
    cmd: SwapSessionExerciseCommand,
) -> WorkoutSessionResponse:
    result = await uc.execute(cmd)
    if isinstance(result, Failure):
        raise result.failure()
    try:
        await session.commit()
    except IntegrityError:
        await session.rollback()
        raise HTTPException(status_code=409, detail="Exercise swap changed concurrently")
    return WorkoutSessionResponse.from_dto(result.unwrap())


@router.put(
    "/sessions/{session_id}/exercises/{workout_exercise_id}/swap",
    status_code=200,
    response_model=WorkoutSessionResponse,
)
async def swap_session_exercise(
    session_id: str,
    workout_exercise_id: str,
    body: SwapExerciseRequest,
    uc: SwapSessionExerciseUseCase = Depends(get_swap_session_exercise_uc),
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session),
) -> WorkoutSessionResponse:
    """Do another catalog exercise instead of the planned one, this session only."""
    cmd = SwapSessionExerciseCommand(
        user_id=user_id,
        session_id=session_id,
        workout_exercise_id=workout_exercise_id,
        exercise_id=body.exercise_id,
    )
    return await _swap(uc, session, cmd)


@router.delete(
    "/sessions/{session_id}/exercises/{workout_exercise_id}/swap",
    status_code=200,
    response_model=WorkoutSessionResponse,
)
async def undo_session_exercise_swap(
    session_id: str,
    workout_exercise_id: str,
    uc: SwapSessionExerciseUseCase = Depends(get_swap_session_exercise_uc),
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session),
) -> WorkoutSessionResponse:
    """Go back to the planned exercise."""
    cmd = SwapSessionExerciseCommand(
        user_id=user_id,
        session_id=session_id,
        workout_exercise_id=workout_exercise_id,
        exercise_id=None,
    )
    return await _swap(uc, session, cmd)


@router.post(
    "/sessions/{session_id}/cardio",
    status_code=201,
    response_model=CardioEntryResponse,
)
async def add_cardio_entry(
    session_id: str,
    body: AddCardioRequest,
    uc: AddCardioEntryUseCase = Depends(get_add_cardio_entry_uc),
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session),
) -> CardioEntryResponse:
    """Record treadmill cardio in the session, also once it is completed."""
    cmd = AddCardioEntryCommand(
        user_id=user_id,
        session_id=session_id,
        duration_minutes=body.duration_minutes,
        distance_km=body.distance_km,
        speed_kmh=body.speed_kmh,
        incline_percent=body.incline_percent,
        calories=body.calories,
    )
    result = await uc.execute(cmd)
    if isinstance(result, Failure):
        raise result.failure()
    await session.commit()
    return CardioEntryResponse.from_dto(result.unwrap())


@router.delete(
    "/sessions/{session_id}/cardio/{entry_id}",
    status_code=204,
)
async def delete_cardio_entry(
    session_id: str,
    entry_id: str,
    uc: DeleteCardioEntryUseCase = Depends(get_delete_cardio_entry_uc),
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session),
) -> None:
    cmd = DeleteCardioEntryCommand(user_id=user_id, session_id=session_id, entry_id=entry_id)
    result = await uc.execute(cmd)
    if isinstance(result, Failure):
        raise result.failure()
    await session.commit()


@router.post(
    "/sessions/{session_id}/extras",
    status_code=201,
    response_model=SessionExtraExerciseResponse,
)
async def add_session_extra_exercise(
    session_id: str,
    body: AddExtraExerciseRequest,
    uc: AddSessionExtraExerciseUseCase = Depends(get_add_extra_exercise_uc),
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session),
) -> SessionExtraExerciseResponse:
    """Add a catalog exercise to this in-progress session only; the routine is untouched."""
    cmd = AddSessionExtraExerciseCommand(user_id=user_id, session_id=session_id, exercise_id=body.exercise_id)
    result = await uc.execute(cmd)
    if isinstance(result, Failure):
        raise result.failure()
    await session.commit()
    return SessionExtraExerciseResponse.from_dto(result.unwrap())


@router.delete(
    "/sessions/{session_id}/extras/{extra_id}",
    status_code=204,
)
async def remove_session_extra_exercise(
    session_id: str,
    extra_id: str,
    uc: RemoveSessionExtraExerciseUseCase = Depends(get_remove_extra_exercise_uc),
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session),
) -> None:
    """Remove an extra exercise without logged sets from an in-progress session."""
    cmd = RemoveSessionExtraExerciseCommand(user_id=user_id, session_id=session_id, extra_id=extra_id)
    result = await uc.execute(cmd)
    if isinstance(result, Failure):
        raise result.failure()
    await session.commit()


@router.post(
    "/sessions/{session_id}/complete",
    status_code=200,
    response_model=WorkoutSessionResponse,
)
async def complete_session(
    session_id: str,
    uc: CompleteWorkoutSessionUseCase = Depends(get_complete_session_uc),
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session),
) -> WorkoutSessionResponse:
    cmd = CompleteWorkoutSessionCommand(user_id=user_id, session_id=session_id)
    result = await uc.execute(cmd)
    if isinstance(result, Failure):
        raise result.failure()
    await session.commit()
    return WorkoutSessionResponse.from_dto(result.unwrap())


@router.delete(
    "/sessions/{session_id}",
    status_code=204,
)
async def delete_session(
    session_id: str,
    uc: DeleteWorkoutSessionUseCase = Depends(get_delete_session_uc),
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session),
) -> None:
    cmd = DeleteWorkoutSessionCommand(user_id=user_id, session_id=session_id)
    result = await uc.execute(cmd)
    if isinstance(result, Failure):
        raise result.failure()
    await session.commit()
