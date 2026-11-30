"""SessionExtraExerciseId frozen dataclass with Result-based factory — domain value object."""
import uuid
from dataclasses import dataclass
from enum import Enum

from returns.result import Failure, Result, Success

_NIL = uuid.UUID(int=0)


class SessionExtraExerciseIdError(Enum):
    INVALID_FORMAT = "INVALID_FORMAT"
    NIL_UUID = "NIL_UUID"


@dataclass(frozen=True)
class SessionExtraExerciseId:
    value: uuid.UUID

    @classmethod
    def generate(cls) -> "SessionExtraExerciseId":
        return cls(value=uuid.uuid4())

    @classmethod
    def from_string(cls, raw: str) -> Result["SessionExtraExerciseId", SessionExtraExerciseIdError]:
        try:
            parsed = uuid.UUID(raw)
        except ValueError:
            return Failure(SessionExtraExerciseIdError.INVALID_FORMAT)
        if parsed == _NIL:
            return Failure(SessionExtraExerciseIdError.NIL_UUID)
        return Success(cls(value=parsed))
