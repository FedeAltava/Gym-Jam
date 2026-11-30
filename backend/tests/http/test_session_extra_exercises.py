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
    WorkoutExerciseModel,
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


# ── Probes from the independent verification ─────────────────────────────────
# Byte-identical routine, the same 404 body as a swap, no writes on rejection,
# coexisting set numbers, and personal records read through an extra.


async def _probe_start(client, day: str = "MONDAY", exercise: str = "bench-press") -> tuple[str, str, str, str]:
    r = await client.post("/workouts", json={"name": f"V {uuid.uuid4().hex[:6]}", "training_days": []})
    assert r.status_code == 201
    wid = r.json()["id"]
    assert (await client.post(f"/workouts/{wid}/training-days", json={"day_of_week": day})).status_code == 201
    r = await client.post(f"/workouts/{wid}/training-days/{day}/exercises", json={"exercise_id": exercise, "sets": 3})
    assert r.status_code == 201
    slot = r.json()["id"]
    day_id = (await client.get(f"/workouts/{wid}")).json()["training_days"][0]["id"]
    r = await client.post(f"/workouts/{wid}/days/{day_id}/sessions", json={})
    assert r.status_code == 201
    return wid, day_id, slot, r.json()["id"]


async def _probe_extra(client, sid: str, exercise_id: str = "barbell-bicep-curl") -> str:
    r = await client.post(f"/sessions/{sid}/extras", json={"exercise_id": exercise_id})
    assert r.status_code == 201, r.text
    body = r.json()
    assert set(body) == {"id", "exercise_id"} and body["exercise_id"] == exercise_id
    return body["id"]


async def _probe_log(client, sid: str, ref: dict, set_number: int = 1, reps: int = 10, kg: float | None = 20.0):
    return await client.post(
        f"/sessions/{sid}/logs", json={**ref, "set_number": set_number, "reps_completed": reps, "weight_kg": kg}
    )


async def _probe_snapshot(db, sid: str) -> tuple:
    extras = (await db.execute(sqlalchemy.select(SessionExtraExerciseModel.__table__).where(SessionExtraExerciseModel.session_id == sid))).all()
    logs = (await db.execute(sqlalchemy.select(WorkoutLogModel.__table__).where(WorkoutLogModel.session_id == sid))).all()
    slots = (await db.execute(sqlalchemy.select(WorkoutExerciseModel.__table__))).all()
    return (sorted(map(tuple, extras)), sorted(map(tuple, logs)), sorted(map(tuple, slots)))


# ── S1 ───────────────────────────────────────────────────────────────────────


async def test_probe_s1_add_extra_keeps_order_and_routine_untouched(client, session) -> None:
    wid, day_id, slot, sid = await _probe_start(client)
    routine_before = (await client.get(f"/workouts/{wid}")).content
    e1 = await _probe_extra(client, sid, "barbell-bicep-curl")
    e2 = await _probe_extra(client, sid, "triceps-pushdown")
    e3 = await _probe_extra(client, sid, "barbell-bicep-curl")  # same exercise twice is accepted
    s = await _day_session(client, wid, day_id, sid)
    assert s["extras"] == [
        {"id": e1, "exercise_id": "barbell-bicep-curl"},
        {"id": e2, "exercise_id": "triceps-pushdown"},
        {"id": e3, "exercise_id": "barbell-bicep-curl"},
    ]
    assert (await client.get(f"/workouts/{wid}")).content == routine_before
    assert (await client.get(f"/sessions/{sid}")).status_code == 200


async def test_probe_s1_unknown_exercise_same_error_as_swap(client, session) -> None:
    wid, day_id, slot, sid = await _probe_start(client)
    before = await _probe_snapshot(session, sid)
    r_swap = await client.put(f"/sessions/{sid}/exercises/{slot}/swap", json={"exercise_id": "no-such-exercise"})
    r = await client.post(f"/sessions/{sid}/extras", json={"exercise_id": "no-such-exercise"})
    assert r_swap.status_code == 404 and r.status_code == 404
    assert r.json() == r_swap.json()
    assert (await client.post(f"/sessions/{sid}/extras", json={"exercise_id": ""})).status_code == 422
    assert (await client.post(f"/sessions/{sid}/extras", json={})).status_code == 422
    assert await _probe_snapshot(session, sid) == before


async def test_probe_s1_errors_401_403_404_409(client, client_user2, auth_client, session) -> None:
    wid, day_id, slot, sid = await _probe_start(client)
    before = await _probe_snapshot(session, sid)
    body = {"exercise_id": "barbell-bicep-curl"}
    assert (await auth_client.post(f"/sessions/{sid}/extras", json=body)).status_code == 401
    assert (await client_user2.post(f"/sessions/{sid}/extras", json=body)).status_code == 403
    assert (await client.post(f"/sessions/{uuid.uuid4()}/extras", json=body)).status_code == 404
    assert (await client.post("/sessions/not-a-uuid/extras", json=body)).status_code == 404
    assert await _probe_snapshot(session, sid) == before
    assert (await client.post(f"/sessions/{sid}/complete")).status_code == 200
    r = await client.post(f"/sessions/{sid}/extras", json=body)
    assert r.status_code == 409
    assert await _probe_snapshot(session, sid) == before


async def test_probe_s1_remove_extra(client, client_user2, auth_client, session) -> None:
    wid, day_id, slot, sid = await _probe_start(client)
    _, _, _, other_sid = await _probe_start(client, "TUESDAY")
    e1 = await _probe_extra(client, sid)
    e2 = await _probe_extra(client, sid, "triceps-pushdown")
    other_extra = await _probe_extra(client, other_sid)
    before = await _probe_snapshot(session, sid)
    assert (await auth_client.delete(f"/sessions/{sid}/extras/{e1}")).status_code == 401
    assert (await client_user2.delete(f"/sessions/{sid}/extras/{e1}")).status_code == 403
    assert (await client.delete(f"/sessions/{sid}/extras/{uuid.uuid4()}")).status_code == 404
    assert (await client.delete(f"/sessions/{sid}/extras/garbage")).status_code == 404
    assert (await client.delete(f"/sessions/{sid}/extras/{other_extra}")).status_code == 404
    assert (await client.delete(f"/sessions/{uuid.uuid4()}/extras/{e1}")).status_code == 404
    assert await _probe_snapshot(session, sid) == before
    # With sets → 409; after deleting the set → 204
    r = await _probe_log(client, sid, {"session_extra_exercise_id": e1})
    assert r.status_code == 201
    assert (await client.delete(f"/sessions/{sid}/extras/{e1}")).status_code == 409
    assert (await client.delete(f"/sessions/{sid}/logs/{r.json()['id']}")).status_code == 204
    assert (await client.delete(f"/sessions/{sid}/extras/{e1}")).status_code == 204
    assert (await _day_session(client, wid, day_id, sid))["extras"] == [{"id": e2, "exercise_id": "triceps-pushdown"}]
    assert (await client.delete(f"/sessions/{sid}/extras/{e1}")).status_code == 404
    # Completed session → 409
    assert (await client.post(f"/sessions/{sid}/complete")).status_code == 200
    assert (await client.delete(f"/sessions/{sid}/extras/{e2}")).status_code == 409


# ── S2 ───────────────────────────────────────────────────────────────────────


async def test_probe_s2_log_extra_set_shape_and_rules(client, session) -> None:
    wid, day_id, slot, sid = await _probe_start(client)
    e1 = await _probe_extra(client, sid)
    r = await _probe_log(client, sid, {"session_extra_exercise_id": e1}, set_number=1, reps=10, kg=20.0)
    assert r.status_code == 201, r.text
    log = r.json()
    assert log["workout_exercise_id"] is None and log["session_extra_exercise_id"] == e1
    assert log["set_number"] == 1 and log["reps_completed"] == 10 and log["weight_kg"] == 20.0
    # planned slot with the same set number coexists and keeps null extra ref
    r2 = await _probe_log(client, sid, {"workout_exercise_id": slot}, set_number=1, kg=60.0)
    assert r2.status_code == 201 and r2.json()["session_extra_exercise_id"] is None
    assert r2.json()["workout_exercise_id"] == slot
    # duplicate set for the extra → 409 (planned one does not collide)
    assert (await _probe_log(client, sid, {"session_extra_exercise_id": e1}, set_number=1)).status_code == 409
    # extra has no planned set count: set 4 allowed; planned slots have no cap either
    assert (await _probe_log(client, sid, {"session_extra_exercise_id": e1}, set_number=4)).status_code == 201
    assert (await _probe_log(client, sid, {"workout_exercise_id": slot}, set_number=4)).status_code == 201
    # set/reps < 1 → 422, bodyweight (null kg) ok
    assert (await _probe_log(client, sid, {"session_extra_exercise_id": e1}, set_number=0)).status_code == 422
    assert (await _probe_log(client, sid, {"session_extra_exercise_id": e1}, set_number=2, reps=0)).status_code == 422
    assert (await _probe_log(client, sid, {"session_extra_exercise_id": e1}, set_number=2, kg=None)).status_code == 201
    s = await _day_session(client, wid, day_id, sid)
    assert sorted((log["session_extra_exercise_id"] or "", log["set_number"]) for log in s["logs"]) == [
        ("", 1), ("", 4), (e1, 1), (e1, 2), (e1, 4)
    ]
    # update + delete by log id
    r = await client.patch(f"/sessions/{sid}/logs/{log['id']}", json={"reps_completed": 12, "weight_kg": 22.5})
    assert r.status_code == 200, r.text
    assert r.json()["reps_completed"] == 12 and r.json()["session_extra_exercise_id"] == e1
    assert (await client.delete(f"/sessions/{sid}/logs/{log['id']}")).status_code == 204


async def test_probe_s2_both_neither_404s_403_401_409(client, client_user2, auth_client, session) -> None:
    wid, day_id, slot, sid = await _probe_start(client)
    _, _, _, other_sid = await _probe_start(client, "TUESDAY")
    e1 = await _probe_extra(client, sid)
    other_extra = await _probe_extra(client, other_sid)
    before = await _probe_snapshot(session, sid)
    assert (await _probe_log(client, sid, {"workout_exercise_id": slot, "session_extra_exercise_id": e1})).status_code == 422
    assert (await _probe_log(client, sid, {})).status_code == 422
    assert (await _probe_log(client, sid, {"workout_exercise_id": None, "session_extra_exercise_id": None})).status_code == 422
    assert (await _probe_log(client, sid, {"session_extra_exercise_id": other_extra})).status_code == 404
    assert (await _probe_log(client, sid, {"session_extra_exercise_id": str(uuid.uuid4())})).status_code == 404
    assert (await _probe_log(client, sid, {"session_extra_exercise_id": "garbage"})).status_code == 404
    assert (await _probe_log(client, sid, {"session_extra_exercise_id": ""})).status_code in (404, 422)
    assert (await client_user2.post(f"/sessions/{sid}/logs", json={"session_extra_exercise_id": e1, "set_number": 1, "reps_completed": 10, "weight_kg": 20.0})).status_code == 403
    assert (await auth_client.post(f"/sessions/{sid}/logs", json={"session_extra_exercise_id": e1, "set_number": 1, "reps_completed": 10, "weight_kg": 20.0})).status_code == 401
    assert await _probe_snapshot(session, sid) == before
    assert (await client.post(f"/sessions/{sid}/complete")).status_code == 200
    assert (await _probe_log(client, sid, {"session_extra_exercise_id": e1})).status_code == 409
    assert await _probe_snapshot(session, sid) == before


# ── S3 ───────────────────────────────────────────────────────────────────────


async def test_probe_s3_history_list_detail_pr_last_sets_volume_and_cascade(client, session) -> None:
    wid, day_id, slot, sid = await _probe_start(client, "WEDNESDAY")
    e1 = await _probe_extra(client, sid, "barbell-bicep-curl")
    assert (await _probe_log(client, sid, {"workout_exercise_id": slot}, 1, 10, 60.0)).status_code == 201
    assert (await _probe_log(client, sid, {"session_extra_exercise_id": e1}, 1, 10, 20.0)).status_code == 201
    assert (await _probe_log(client, sid, {"session_extra_exercise_id": e1}, 2, 8, 22.5)).status_code == 201
    stats_before = (await client.get("/users/me/stats")).json()
    r = await client.post(f"/sessions/{sid}/complete")
    assert r.status_code == 200
    detail = (await client.get(f"/sessions/{sid}")).json()
    extra_logs = [log for log in detail["logs"] if log["workout_exercise_id"] is None]
    assert len(extra_logs) == 2
    for log in extra_logs:
        assert log["exercise_id"] == "barbell-bicep-curl"
        assert log["exercise_name"] == "Curl de bíceps con barra"
        assert log["muscle_group"] == "Brazos"
    assert len(detail["logs"]) == 3
    # PR for the extra on completion (and the planned one)
    assert detail["pr_count"] == 2
    assert {r_["exercise_id"] for r_ in detail["records"]} == {"bench-press", "barbell-bicep-curl"}
    curl_record = next(r_ for r_ in detail["records"] if r_["exercise_id"] == "barbell-bicep-curl")
    assert curl_record["weight_kg"] == 22.5 and curl_record["reps"] == 8
    listed = next(s for s in (await client.get("/sessions", params={"page_size": 100})).json()["items"] if s["id"] == sid)
    assert listed["logs"] == detail["logs"] and listed["pr_count"] == 2
    # last sets include the extra
    r = await client.get("/exercises/last-sets", params=[("exercise_id", "barbell-bicep-curl")])
    assert r.status_code == 200
    assert r.json() == [
        {"exercise_id": "barbell-bicep-curl", "set_number": 1, "reps_completed": 10, "weight_kg": 20.0},
        {"exercise_id": "barbell-bicep-curl", "set_number": 2, "reps_completed": 8, "weight_kg": 22.5},
    ]
    # weekly volume includes the extra sets: 600 + 200 + 180
    stats = (await client.get("/users/me/stats")).json()
    assert stats["weekly_volume_kg"] - stats_before["weekly_volume_kg"] == 600.0 + 200.0 + 180.0
    assert stats["total_prs"] - stats_before["total_prs"] == 2
    # PR previous best is read through the extra: a later weaker planned set is no PR
    wid2, day2, slot2, sid2 = await _probe_start(client, "THURSDAY", "barbell-bicep-curl")
    assert (await _probe_log(client, sid2, {"workout_exercise_id": slot2}, 1, 8, 20.0)).status_code == 201
    assert (await client.post(f"/sessions/{sid2}/complete")).status_code == 200
    assert (await client.get(f"/sessions/{sid2}")).json()["pr_count"] == 0
    # stronger planned set beats the extra's record
    wid3, day3, slot3, sid3 = await _probe_start(client, "FRIDAY", "barbell-bicep-curl")
    assert (await _probe_log(client, sid3, {"workout_exercise_id": slot3}, 1, 10, 25.0)).status_code == 201
    assert (await client.post(f"/sessions/{sid3}/complete")).status_code == 200
    assert (await client.get(f"/sessions/{sid3}")).json()["pr_count"] == 1
    # session delete cascades extras and their logs
    extra_ids = (await session.execute(sqlalchemy.select(SessionExtraExerciseModel.id).where(SessionExtraExerciseModel.session_id == sid))).scalars().all()
    assert extra_ids == [e1]
    assert (await client.delete(f"/sessions/{sid}")).status_code == 204
    assert (await session.execute(sqlalchemy.select(SessionExtraExerciseModel.id).where(SessionExtraExerciseModel.session_id == sid))).scalars().all() == []
    assert (await session.execute(sqlalchemy.select(WorkoutLogModel.id).where(WorkoutLogModel.session_id == sid))).scalars().all() == []


async def test_probe_s3_extra_without_weight_no_pr_and_history_in_progress(client) -> None:
    wid, day_id, slot, sid = await _probe_start(client, "SATURDAY")
    e1 = await _probe_extra(client, sid, "triceps-pushdown")
    assert (await _probe_log(client, sid, {"session_extra_exercise_id": e1}, 1, 12, None)).status_code == 201
    # in-progress history shows the extra set too
    item = next(s for s in (await client.get("/sessions", params={"status": "in_progress", "page_size": 100})).json()["items"] if s["id"] == sid)
    assert [(log["exercise_name"], log["muscle_group"], log["workout_exercise_id"]) for log in item["logs"]] == [
        ("Extensión de tríceps en polea", "Brazos", None)
    ]
    assert (await client.post(f"/sessions/{sid}/complete")).status_code == 200
    assert (await client.get(f"/sessions/{sid}")).json()["pr_count"] == 0
