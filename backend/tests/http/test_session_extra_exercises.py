"""Extra exercises added to an in-progress session, outside the routine.

POST /sessions/{id}/extras adds a catalog exercise to the session only,
DELETE /sessions/{id}/extras/{extra_id} removes one without sets, and
POST /sessions/{id}/logs logs its sets with `session_extra_exercise_id`.
"""
from __future__ import annotations

import uuid

import pytest
import sqlalchemy

from backend.src.infrastructure.persistence.models import (
    SessionExtraExerciseModel,
    WorkoutLogModel,
)

# ── Helpers ──────────────────────────────────────────────────────────────────


async def _start_session(client) -> tuple[str, str, str, str]:
    """Workout with a Monday day holding bench press; start a session.

    Returns (workout_id, day_id, planned_slot_id, session_id).
    """
    r = await client.post("/workouts", json={"name": f"Extras {uuid.uuid4().hex[:8]}", "training_days": []})
    assert r.status_code == 201
    wid = r.json()["id"]
    assert (await client.post(f"/workouts/{wid}/training-days", json={"day_of_week": "MONDAY"})).status_code == 201
    r = await client.post(
        f"/workouts/{wid}/training-days/MONDAY/exercises", json={"exercise_id": "bench-press", "sets": 3}
    )
    assert r.status_code == 201
    slot_id = r.json()["id"]
    day_id = (await client.get(f"/workouts/{wid}")).json()["training_days"][0]["id"]
    r = await client.post(f"/workouts/{wid}/days/{day_id}/sessions", json={})
    assert r.status_code == 201
    assert r.json()["extras"] == []
    return wid, day_id, slot_id, r.json()["id"]


async def _add_extra(client, session_id: str, exercise_id: str = "barbell-bicep-curl") -> dict:
    r = await client.post(f"/sessions/{session_id}/extras", json={"exercise_id": exercise_id})
    assert r.status_code == 201, r.text
    return r.json()


async def _log_extra(client, session_id: str, extra_id: str, set_number: int = 1, weight: float | None = 20.0):
    return await client.post(
        f"/sessions/{session_id}/logs",
        json={
            "session_extra_exercise_id": extra_id,
            "set_number": set_number,
            "reps_completed": 10,
            "weight_kg": weight,
        },
    )


async def _day_session(client, wid: str, day_id: str, session_id: str) -> dict:
    r = await client.get(f"/workouts/{wid}/days/{day_id}/sessions")
    assert r.status_code == 200
    return next(s for s in r.json() if s["id"] == session_id)


async def _extra_rows(session, session_id: str) -> list[str]:
    rows = await session.execute(
        sqlalchemy.select(SessionExtraExerciseModel.exercise_id).where(
            SessionExtraExerciseModel.session_id == session_id
        )
    )
    return list(rows.scalars().all())


# ── S1: add an extra exercise ────────────────────────────────────────────────


async def test_add_extra_returns_it_and_the_session_lists_it_without_touching_the_routine(client) -> None:
    wid, day_id, _, sid = await _start_session(client)
    routine_before = (await client.get(f"/workouts/{wid}")).json()

    extra = await _add_extra(client, sid, "barbell-bicep-curl")

    assert uuid.UUID(extra["id"])
    assert extra["exercise_id"] == "barbell-bicep-curl"
    assert (await _day_session(client, wid, day_id, sid))["extras"] == [extra]
    assert (await client.get(f"/workouts/{wid}")).json() == routine_before


async def test_extras_are_listed_in_the_order_they_were_added(client) -> None:
    wid, day_id, _, sid = await _start_session(client)
    added = [await _add_extra(client, sid, ex) for ex in ("barbell-bicep-curl", "cable-overhead-triceps", "hammer-curl")]

    assert (await _day_session(client, wid, day_id, sid))["extras"] == added


async def test_add_unknown_or_empty_exercise_is_rejected_and_writes_nothing(client, session) -> None:
    _, _, _, sid = await _start_session(client)

    r = await client.post(f"/sessions/{sid}/extras", json={"exercise_id": "no-such-exercise"})
    assert r.status_code == 404
    r = await client.post(f"/sessions/{sid}/extras", json={"exercise_id": ""})
    assert r.status_code == 422

    assert await _extra_rows(session, sid) == []


async def test_add_extra_to_a_completed_session_returns_409(client, session) -> None:
    _, _, _, sid = await _start_session(client)
    assert (await client.post(f"/sessions/{sid}/complete", json={})).status_code == 200

    r = await client.post(f"/sessions/{sid}/extras", json={"exercise_id": "hammer-curl"})

    assert r.status_code == 409
    assert await _extra_rows(session, sid) == []


@pytest.mark.parametrize("session_id", [str(uuid.uuid4()), "not-a-uuid"])
async def test_add_extra_to_a_missing_session_returns_404(client, session_id: str) -> None:
    r = await client.post(f"/sessions/{session_id}/extras", json={"exercise_id": "hammer-curl"})

    assert r.status_code == 404


async def test_extras_of_another_users_session_are_forbidden(client, client_user2, session) -> None:
    _, _, _, sid = await _start_session(client)
    extra = await _add_extra(client, sid)

    assert (await client_user2.post(f"/sessions/{sid}/extras", json={"exercise_id": "hammer-curl"})).status_code == 403
    assert (await client_user2.delete(f"/sessions/{sid}/extras/{extra['id']}")).status_code == 403
    assert (await _log_extra(client_user2, sid, extra["id"])).status_code == 403

    assert await _extra_rows(session, sid) == ["barbell-bicep-curl"]


async def test_extras_require_authentication(auth_client) -> None:
    sid = str(uuid.uuid4())

    assert (await auth_client.post(f"/sessions/{sid}/extras", json={"exercise_id": "hammer-curl"})).status_code == 401
    assert (await auth_client.delete(f"/sessions/{sid}/extras/{uuid.uuid4()}")).status_code == 401


# ── S1: remove an extra added by mistake ─────────────────────────────────────


async def test_remove_extra_without_sets_returns_204_and_drops_it(client, session) -> None:
    wid, day_id, _, sid = await _start_session(client)
    keep = await _add_extra(client, sid, "hammer-curl")
    drop = await _add_extra(client, sid, "barbell-bicep-curl")

    r = await client.delete(f"/sessions/{sid}/extras/{drop['id']}")

    assert r.status_code == 204
    assert (await _day_session(client, wid, day_id, sid))["extras"] == [keep]
    assert await _extra_rows(session, sid) == ["hammer-curl"]


async def test_remove_extra_with_logged_sets_returns_409_and_keeps_it(client, session) -> None:
    _, _, _, sid = await _start_session(client)
    extra = await _add_extra(client, sid)
    assert (await _log_extra(client, sid, extra["id"])).status_code == 201

    r = await client.delete(f"/sessions/{sid}/extras/{extra['id']}")

    assert r.status_code == 409
    assert await _extra_rows(session, sid) == ["barbell-bicep-curl"]


async def test_remove_extra_of_a_completed_session_returns_409(client, session) -> None:
    _, _, _, sid = await _start_session(client)
    extra = await _add_extra(client, sid)
    assert (await client.post(f"/sessions/{sid}/complete", json={})).status_code == 200

    r = await client.delete(f"/sessions/{sid}/extras/{extra['id']}")

    assert r.status_code == 409
    assert await _extra_rows(session, sid) == ["barbell-bicep-curl"]


async def test_remove_missing_or_foreign_extra_returns_404(client, session) -> None:
    _, _, _, sid = await _start_session(client)
    await _add_extra(client, sid)
    _, _, _, other_sid = await _start_session(client)
    other = await _add_extra(client, other_sid, "hammer-curl")

    for extra_id in (str(uuid.uuid4()), "not-a-uuid", other["id"]):
        r = await client.delete(f"/sessions/{sid}/extras/{extra_id}")
        assert r.status_code == 404, extra_id

    assert await _extra_rows(session, sid) == ["barbell-bicep-curl"]
    assert await _extra_rows(session, other_sid) == ["hammer-curl"]


# ── S2: log sets for an extra ────────────────────────────────────────────────


async def test_log_set_for_an_extra_is_returned_and_listed_in_the_session(client) -> None:
    wid, day_id, _, sid = await _start_session(client)
    extra = await _add_extra(client, sid)

    r = await _log_extra(client, sid, extra["id"], set_number=1, weight=22.5)

    assert r.status_code == 201
    log = r.json()
    assert log["session_extra_exercise_id"] == extra["id"]
    assert log["workout_exercise_id"] is None
    assert (log["set_number"], log["reps_completed"], log["weight_kg"]) == (1, 10, 22.5)
    assert (await _day_session(client, wid, day_id, sid))["logs"] == [log]


async def test_planned_slot_logs_keep_working_and_carry_no_extra_id(client) -> None:
    _, _, slot_id, sid = await _start_session(client)

    r = await client.post(
        f"/sessions/{sid}/logs",
        json={"workout_exercise_id": slot_id, "set_number": 1, "reps_completed": 8, "weight_kg": 60.0},
    )

    assert r.status_code == 201
    assert r.json()["workout_exercise_id"] == slot_id
    assert r.json()["session_extra_exercise_id"] is None


async def test_log_set_needs_exactly_one_exercise_reference(client, session) -> None:
    _, _, slot_id, sid = await _start_session(client)
    extra = await _add_extra(client, sid)
    base = {"set_number": 1, "reps_completed": 10, "weight_kg": 20.0}

    both = {**base, "workout_exercise_id": slot_id, "session_extra_exercise_id": extra["id"]}
    assert (await client.post(f"/sessions/{sid}/logs", json=both)).status_code == 422
    assert (await client.post(f"/sessions/{sid}/logs", json=base)).status_code == 422

    count = await session.execute(
        sqlalchemy.select(sqlalchemy.func.count()).select_from(WorkoutLogModel).where(WorkoutLogModel.session_id == sid)
    )
    assert count.scalar_one() == 0


async def test_log_set_for_a_missing_or_foreign_extra_returns_404(client) -> None:
    _, _, _, sid = await _start_session(client)
    _, _, _, other_sid = await _start_session(client)
    other = await _add_extra(client, other_sid)

    for extra_id in (str(uuid.uuid4()), "not-a-uuid", other["id"]):
        assert (await _log_extra(client, sid, extra_id)).status_code == 404, extra_id


async def test_extra_sets_follow_the_same_set_rules(client) -> None:
    _, _, _, sid = await _start_session(client)
    extra = await _add_extra(client, sid)
    assert (await _log_extra(client, sid, extra["id"], set_number=1)).status_code == 201

    assert (await _log_extra(client, sid, extra["id"], set_number=1)).status_code == 409
    assert (await _log_extra(client, sid, extra["id"], set_number=0)).status_code == 422
    assert (await _log_extra(client, sid, extra["id"], set_number=4)).status_code == 201
    assert (await client.post(f"/sessions/{sid}/complete", json={})).status_code == 200
    assert (await _log_extra(client, sid, extra["id"], set_number=5)).status_code == 409


async def test_extra_set_can_be_updated_and_deleted(client, session) -> None:
    wid, day_id, _, sid = await _start_session(client)
    extra = await _add_extra(client, sid)
    log_id = (await _log_extra(client, sid, extra["id"])).json()["id"]

    r = await client.patch(f"/sessions/{sid}/logs/{log_id}", json={"reps_completed": 12, "weight_kg": 25.0})
    assert r.status_code == 200
    assert (r.json()["reps_completed"], r.json()["weight_kg"]) == (12, 25.0)
    assert r.json()["session_extra_exercise_id"] == extra["id"]

    assert (await client.delete(f"/sessions/{sid}/logs/{log_id}")).status_code == 204
    assert (await _day_session(client, wid, day_id, sid))["logs"] == []
    # Without sets the extra can be removed again.
    assert (await client.delete(f"/sessions/{sid}/extras/{extra['id']}")).status_code == 204


async def test_deleting_the_session_removes_its_extras_and_their_sets(client, session) -> None:
    _, _, _, sid = await _start_session(client)
    extra = await _add_extra(client, sid)
    assert (await _log_extra(client, sid, extra["id"])).status_code == 201

    assert (await client.delete(f"/sessions/{sid}")).status_code == 204

    assert await _extra_rows(session, sid) == []
    logs = await session.execute(
        sqlalchemy.select(sqlalchemy.func.count()).select_from(WorkoutLogModel).where(WorkoutLogModel.session_id == sid)
    )
    assert logs.scalar_one() == 0


# ── S3: it counts like any other exercise ────────────────────────────────────


async def test_history_shows_extra_sets_with_catalog_name_and_muscle(client) -> None:
    _, _, slot_id, sid = await _start_session(client)
    extra = await _add_extra(client, sid, "barbell-bicep-curl")
    assert (
        await client.post(
            f"/sessions/{sid}/logs",
            json={"workout_exercise_id": slot_id, "set_number": 1, "reps_completed": 8, "weight_kg": 60.0},
        )
    ).status_code == 201
    assert (await _log_extra(client, sid, extra["id"], weight=20.0)).status_code == 201
    assert (await client.post(f"/sessions/{sid}/complete", json={})).status_code == 200

    detail = (await client.get(f"/sessions/{sid}")).json()
    listed = next(s for s in (await client.get("/sessions")).json()["items"] if s["id"] == sid)

    for item in (detail, listed):
        by_exercise = {log["exercise_id"]: log for log in item["logs"]}
        assert set(by_exercise) == {"bench-press", "barbell-bicep-curl"}
        curl = by_exercise["barbell-bicep-curl"]
        assert curl["workout_exercise_id"] is None
        assert curl["exercise_name"] != "barbell-bicep-curl"  # resolved from the catalog
        assert curl["muscle_group"]
        assert (curl["reps_completed"], curl["weight_kg"]) == (10, 20.0)


async def test_completing_records_a_personal_record_for_the_extra(client) -> None:
    _, _, _, sid = await _start_session(client)
    extra = await _add_extra(client, sid, "concentration-curl")
    assert (await _log_extra(client, sid, extra["id"], weight=14.0)).status_code == 201

    assert (await client.post(f"/sessions/{sid}/complete", json={})).status_code == 200

    detail = (await client.get(f"/sessions/{sid}")).json()
    assert detail["pr_count"] == 1
    assert [(r["exercise_id"], r["weight_kg"], r["reps"]) for r in detail["records"]] == [
        ("concentration-curl", 14.0, 10)
    ]


async def test_extra_sets_feed_last_set_suggestions(client) -> None:
    _, _, _, sid = await _start_session(client)
    extra = await _add_extra(client, sid, "incline-dumbbell-curl")
    assert (await _log_extra(client, sid, extra["id"], set_number=1, weight=12.0)).status_code == 201

    r = await client.get("/exercises/last-sets", params=[("exercise_id", "incline-dumbbell-curl")])

    assert r.status_code == 200
    assert [(s["exercise_id"], s["set_number"], s["reps_completed"], s["weight_kg"]) for s in r.json()] == [
        ("incline-dumbbell-curl", 1, 10, 12.0)
    ]


async def test_extra_sets_count_in_weekly_volume(client) -> None:
    _, _, _, sid = await _start_session(client)
    extra = await _add_extra(client, sid)
    assert (await _log_extra(client, sid, extra["id"], weight=20.0)).status_code == 201
    before = (await client.get("/users/me/stats")).json()["weekly_volume_kg"]

    assert (await client.post(f"/sessions/{sid}/complete", json={})).status_code == 200

    assert (await client.get("/users/me/stats")).json()["weekly_volume_kg"] == before + 200.0
