"""Concurrent changes to one session on PostgreSQL (row lock in get_by_id).

SQLite ignores FOR UPDATE, so this only runs with GYMJAM_TEST_POSTGRES_URL set
to a PostgreSQL database migrated to head (alembic upgrade head), e.g.
postgresql+asyncpg://postgres:secret@localhost:5432/gymjam.
"""
from __future__ import annotations

import asyncio
import os
import uuid
from datetime import UTC, datetime

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from backend.src.domain.value_objects.workout_session_id import WorkoutSessionId
from backend.src.infrastructure.persistence.models import (
    TrainingDayModel,
    UserModel,
    WorkoutModel,
    WorkoutSessionModel,
)
from backend.src.infrastructure.persistence.session_repository import SqlAlchemySessionRepository

POSTGRES_URL = os.environ.get("GYMJAM_TEST_POSTGRES_URL")
pytestmark = pytest.mark.skipif(not POSTGRES_URL, reason="needs PostgreSQL: set GYMJAM_TEST_POSTGRES_URL")


async def _seed_session(factory: async_sessionmaker[AsyncSession]) -> WorkoutSessionId:
    user_id, workout_id, day_id, session_id = (str(uuid.uuid4()) for _ in range(4))
    now = datetime.now(UTC)
    async with factory() as db:
        db.add(UserModel(id=user_id, email=f"{user_id}@example.com", hashed_password="$stub$", created_at=now))
        await db.flush()
        db.add(WorkoutModel(
            id=workout_id, user_id=user_id, name="Lock", description=None,
            is_active=True, created_at=now, updated_at=now,
        ))
        await db.flush()
        db.add(TrainingDayModel(id=day_id, workout_id=workout_id, day_of_week="MONDAY", created_at=now))
        await db.flush()
        db.add(WorkoutSessionModel(
            id=session_id, user_id=user_id, workout_id=workout_id, training_day_id=day_id, started_at=now,
        ))
        await db.commit()
    return WorkoutSessionId.from_string(session_id).unwrap()


async def test_a_second_change_waits_for_the_first_and_keeps_both() -> None:
    # Without the lock both requests load the same state and the second save
    # drops what the first one added (cardio here, a logged set in the app).
    engine = create_async_engine(POSTGRES_URL)
    factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    try:
        session_id = await _seed_session(factory)
        async with factory() as first, factory() as second:
            first_repo = SqlAlchemySessionRepository(first)
            second_repo = SqlAlchemySessionRepository(second)
            first_state = await first_repo.get_by_id(session_id)
            assert first_state is not None
            second_load = asyncio.ensure_future(second_repo.get_by_id(session_id))
            await asyncio.sleep(0.5)

            assert not second_load.done()  # waiting on the session row

            first_state.add_cardio(duration_minutes=10)
            await first_repo.save(first_state)
            await first.commit()
            second_state = await asyncio.wait_for(second_load, timeout=5)
            assert second_state is not None
            assert [entry.duration_minutes for entry in second_state.cardio] == [10]
            second_state.add_cardio(duration_minutes=20)
            await second_repo.save(second_state)
            await second.commit()

        async with factory() as check:
            final = await SqlAlchemySessionRepository(check).get_by_id(session_id)
            assert final is not None
            assert sorted(entry.duration_minutes for entry in final.cardio) == [10, 20]
    finally:
        await engine.dispose()
