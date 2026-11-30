"""Session request/response schemas."""
from __future__ import annotations

from pydantic import BaseModel, Field, model_validator

from backend.src.application.dtos import (
    CardioEntryDTO,
    ExerciseLogDTO,
    ExerciseSwapDTO,
    PaginatedSessionHistoryDTO,
    SessionExtraExerciseDTO,
    SessionHistoryItemDTO,
    SessionHistoryLogDTO,
    SessionRecordDTO,
    WorkoutSessionDTO,
)


# ── Request schemas ───────────────────────────────────────────────────────────


class LogSetRequest(BaseModel):
    # Exactly one: a planned routine slot or an extra exercise of the session.
    workout_exercise_id: str | None = None
    session_extra_exercise_id: str | None = None
    set_number: int = Field(ge=1)
    reps_completed: int = Field(ge=1)
    # Optional: bodyweight exercises log sets without external weight.
    weight_kg: float | None = Field(default=None, ge=0.0)

    @model_validator(mode="after")
    def _one_exercise_reference(self) -> "LogSetRequest":
        if (self.workout_exercise_id is None) == (self.session_extra_exercise_id is None):
            raise ValueError("Send exactly one of workout_exercise_id or session_extra_exercise_id.")
        return self


class SwapExerciseRequest(BaseModel):
    # Catalog exercise done instead of the planned one, this session only.
    exercise_id: str = Field(min_length=1)


class AddExtraExerciseRequest(BaseModel):
    # Catalog exercise done on top of the routine day, this session only.
    exercise_id: str = Field(min_length=1)


class AddCardioRequest(BaseModel):
    # Treadmill cardio. Every value is optional; the domain requires at least
    # one and checks the ranges (incline 0-40 %, everything else > 0).
    duration_minutes: int | None = None
    distance_km: float | None = None
    speed_kmh: float | None = None
    incline_percent: float | None = None
    calories: int | None = None


class UpdateLogRequest(BaseModel):
    # Omitted field = no change. Explicit `"weight_kg": null` = clear the
    # weight (bodyweight set). The router forwards `model_fields_set` so the
    # use case can tell both cases apart.
    reps_completed: int | None = Field(default=None, ge=1)
    weight_kg: float | None = Field(default=None, ge=0.0)


# ── Response schemas ──────────────────────────────────────────────────────────


class ExerciseLogResponse(BaseModel):
    id: str
    session_id: str
    # Exactly one is set: a planned routine slot or an extra of the session.
    workout_exercise_id: str | None
    session_extra_exercise_id: str | None
    set_number: int
    reps_completed: int
    weight_kg: float | None

    @classmethod
    def from_dto(cls, dto: ExerciseLogDTO) -> "ExerciseLogResponse":
        return cls(
            id=dto.id,
            session_id=dto.session_id,
            workout_exercise_id=dto.workout_exercise_id,
            session_extra_exercise_id=dto.session_extra_exercise_id,
            set_number=dto.set_number,
            reps_completed=dto.reps_completed,
            weight_kg=dto.weight_kg,
        )


class ExerciseSwapResponse(BaseModel):
    workout_exercise_id: str
    exercise_id: str

    @classmethod
    def from_dto(cls, dto: ExerciseSwapDTO) -> "ExerciseSwapResponse":
        return cls(workout_exercise_id=dto.workout_exercise_id, exercise_id=dto.exercise_id)


class SessionExtraExerciseResponse(BaseModel):
    id: str
    exercise_id: str

    @classmethod
    def from_dto(cls, dto: SessionExtraExerciseDTO) -> "SessionExtraExerciseResponse":
        return cls(id=dto.id, exercise_id=dto.exercise_id)


class CardioEntryResponse(BaseModel):
    id: str
    duration_minutes: int | None
    distance_km: float | None
    speed_kmh: float | None
    incline_percent: float | None
    calories: int | None

    @classmethod
    def from_dto(cls, dto: CardioEntryDTO) -> "CardioEntryResponse":
        return cls(
            id=dto.id,
            duration_minutes=dto.duration_minutes,
            distance_km=dto.distance_km,
            speed_kmh=dto.speed_kmh,
            incline_percent=dto.incline_percent,
            calories=dto.calories,
        )


class WorkoutSessionResponse(BaseModel):
    id: str
    user_id: str
    workout_id: str
    training_day_id: str
    started_at: str
    status: str
    completed_at: str | None
    # Whole seconds between started_at and completed_at; null in progress.
    duration_seconds: int | None
    logs: list[ExerciseLogResponse]
    # Planned exercises replaced in this session only.
    swaps: list[ExerciseSwapResponse]
    # Treadmill cardio recorded in this session, in the order it was added.
    cardio: list[CardioEntryResponse]
    # Exercises done on top of the routine day, in the order they were added.
    extras: list[SessionExtraExerciseResponse]

    @classmethod
    def from_dto(cls, dto: WorkoutSessionDTO) -> "WorkoutSessionResponse":
        return cls(
            id=dto.id,
            user_id=dto.user_id,
            workout_id=dto.workout_id,
            training_day_id=dto.training_day_id,
            started_at=dto.started_at,
            status=dto.status,
            completed_at=dto.completed_at,
            duration_seconds=dto.duration_seconds,
            logs=[ExerciseLogResponse.from_dto(log) for log in dto.logs],
            swaps=[ExerciseSwapResponse.from_dto(swap) for swap in dto.swaps],
            cardio=[CardioEntryResponse.from_dto(entry) for entry in dto.cardio],
            extras=[SessionExtraExerciseResponse.from_dto(extra) for extra in dto.extras],
        )


class SessionHistoryLogResponse(BaseModel):
    id: str
    # Null for a set of an extra exercise of the session.
    workout_exercise_id: str | None
    # Catalog exercise actually done for this set (a swap replaces the plan's).
    exercise_id: str
    exercise_name: str
    muscle_group: str | None
    set_number: int
    reps_completed: int
    weight_kg: float | None

    @classmethod
    def from_dto(cls, dto: SessionHistoryLogDTO) -> "SessionHistoryLogResponse":
        return cls(
            id=dto.id,
            workout_exercise_id=dto.workout_exercise_id,
            exercise_id=dto.exercise_id,
            exercise_name=dto.exercise_name,
            muscle_group=dto.muscle_group,
            set_number=dto.set_number,
            reps_completed=dto.reps_completed,
            weight_kg=dto.weight_kg,
        )


class SessionRecordResponse(BaseModel):
    exercise_id: str
    weight_kg: float
    reps: int
    # Epley estimate of the record set, rounded to 0.1 kg.
    estimated_one_rep_max_kg: float

    @classmethod
    def from_dto(cls, dto: SessionRecordDTO) -> "SessionRecordResponse":
        return cls(
            exercise_id=dto.exercise_id,
            weight_kg=dto.weight_kg,
            reps=dto.reps,
            estimated_one_rep_max_kg=dto.estimated_one_rep_max_kg,
        )


class SessionHistoryItemResponse(BaseModel):
    id: str
    workout_id: str
    training_day_id: str
    workout_name: str
    day_of_week: str
    started_at: str
    completed_at: str | None
    status: str  # "completed" | "in_progress" — derived from completed_at
    # PRs achieved in this session — drives the PR badge in Historial.
    # Always len(records).
    pr_count: int
    # The records this session holds, with the exact set that achieved each.
    records: list[SessionRecordResponse]
    # Whole seconds between started_at and completed_at; null in progress.
    duration_seconds: int | None
    logs: list[SessionHistoryLogResponse]
    # Treadmill cardio recorded in this session, in the order it was added.
    cardio: list[CardioEntryResponse]

    @classmethod
    def from_dto(cls, dto: SessionHistoryItemDTO) -> "SessionHistoryItemResponse":
        return cls(
            id=dto.id,
            workout_id=dto.workout_id,
            training_day_id=dto.training_day_id,
            workout_name=dto.workout_name,
            day_of_week=dto.day_of_week,
            started_at=dto.started_at,
            completed_at=dto.completed_at,
            status=dto.status,
            pr_count=dto.pr_count,
            records=[SessionRecordResponse.from_dto(record) for record in dto.records],
            duration_seconds=dto.duration_seconds,
            logs=[SessionHistoryLogResponse.from_dto(log) for log in dto.logs],
            cardio=[CardioEntryResponse.from_dto(entry) for entry in dto.cardio],
        )


class PaginatedSessionHistoryResponse(BaseModel):
    items: list[SessionHistoryItemResponse]
    total: int
    page: int
    page_size: int

    @classmethod
    def from_dto(cls, dto: PaginatedSessionHistoryDTO) -> "PaginatedSessionHistoryResponse":
        return cls(
            items=[SessionHistoryItemResponse.from_dto(item) for item in dto.items],
            total=dto.total,
            page=dto.page,
            page_size=dto.page_size,
        )
