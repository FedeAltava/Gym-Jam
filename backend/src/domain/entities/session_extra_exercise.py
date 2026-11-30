"""SessionExtraExercise entity — a catalog exercise added to one session only."""
from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime

from backend.src.domain.value_objects.session_extra_exercise_id import SessionExtraExerciseId
from backend.src.domain.value_objects.workout_session_id import WorkoutSessionId


@dataclass(frozen=True, eq=False)
class SessionExtraExercise:
    # Done on top of the routine day in this session; the routine is untouched.
    id: SessionExtraExerciseId
    session_id: WorkoutSessionId
    # Soft reference to the catalog, like workout_exercises.exercise_id.
    exercise_id: str
    created_at: datetime

    def __eq__(self, other: object) -> bool:
        if not isinstance(other, SessionExtraExercise):
            return NotImplemented
        return self.id == other.id

    def __hash__(self) -> int:
        return hash(self.id)

    @classmethod
    def add(cls, session_id: WorkoutSessionId, exercise_id: str) -> SessionExtraExercise:
        return cls(
            id=SessionExtraExerciseId.generate(),
            session_id=session_id,
            exercise_id=exercise_id,
            created_at=datetime.now(UTC),
        )
