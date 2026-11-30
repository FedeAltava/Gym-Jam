"""Add session_extra_exercises: catalog exercises done on top of the routine
day in one session only, and let workout_logs reference them.

A set now belongs to exactly one of a planned routine slot
(workout_exercise_id) or an extra exercise (session_extra_exercise_id).

Revision ID: 028
Revises: 027
Create Date: 2026-11-30
"""

import sqlalchemy as sa
from alembic import op

revision = "028"
down_revision = "027"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "session_extra_exercises",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column(
            "session_id",
            sa.String(36),
            sa.ForeignKey("workout_sessions.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("exercise_id", sa.String(255), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index(
        "ix_session_extra_exercises_session_id",
        "session_extra_exercises",
        ["session_id"],
    )
    op.add_column(
        "workout_logs",
        sa.Column(
            "session_extra_exercise_id",
            sa.String(36),
            sa.ForeignKey("session_extra_exercises.id", ondelete="CASCADE"),
            nullable=True,
        ),
    )
    # Removing an extra (or its session) looks up its sets by this column.
    op.create_index(
        "ix_workout_logs_session_extra_exercise_id",
        "workout_logs",
        ["session_extra_exercise_id"],
    )
    op.alter_column("workout_logs", "workout_exercise_id", existing_type=sa.String(36), nullable=True)
    op.create_unique_constraint(
        "uq_workout_logs_session_extra_set",
        "workout_logs",
        ["session_id", "session_extra_exercise_id", "set_number"],
    )
    op.create_check_constraint(
        "ck_workout_logs_one_exercise_ref",
        "workout_logs",
        "(workout_exercise_id IS NULL) <> (session_extra_exercise_id IS NULL)",
    )


def downgrade() -> None:
    # Sets of extra exercises have no routine slot to fall back to: they are
    # deleted so workout_exercise_id can be NOT NULL again.
    op.execute("DELETE FROM workout_logs WHERE session_extra_exercise_id IS NOT NULL")
    op.drop_constraint("ck_workout_logs_one_exercise_ref", "workout_logs", type_="check")
    op.drop_constraint("uq_workout_logs_session_extra_set", "workout_logs", type_="unique")
    op.alter_column("workout_logs", "workout_exercise_id", existing_type=sa.String(36), nullable=False)
    op.drop_index("ix_workout_logs_session_extra_exercise_id", table_name="workout_logs")
    op.drop_column("workout_logs", "session_extra_exercise_id")
    op.drop_index("ix_session_extra_exercises_session_id", table_name="session_extra_exercises")
    op.drop_table("session_extra_exercises")
