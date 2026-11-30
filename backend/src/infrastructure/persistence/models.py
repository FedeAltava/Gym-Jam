from __future__ import annotations
from datetime import date, datetime, UTC
from sqlalchemy import String, Boolean, Integer, Float, ForeignKey, Text, UniqueConstraint, CheckConstraint, Index, Date, DateTime, func, text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    pass


class UserModel(Base):
    __tablename__ = "users"
    __table_args__ = (
        Index("uix_users_email_lower", func.lower(text("email")), unique=True),
    )
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    email: Mapped[str] = mapped_column(String(255), nullable=False)
    hashed_password: Mapped[str] = mapped_column(String(255), nullable=False)
    # Python-side default fills ORM instances pre-commit; server_default covers
    # rows inserted without the column (e.g. metadata.create_all test seeds).
    rest_seconds: Mapped[int] = mapped_column(Integer, nullable=False, default=90, server_default="90")
    units: Mapped[str] = mapped_column(String(2), nullable=False, default="kg", server_default="kg")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(UTC))
    # Tracks the last password change; embedded in JWT so tokens issued before
    # a password change are rejected even before access token expiry.
    # NULL for existing rows (pre-migration) — treated as "never changed".
    password_changed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True, default=None)


class RefreshTokenModel(Base):
    __tablename__ = "refresh_tokens"
    __table_args__ = (Index("ix_refresh_tokens_user_id", "user_id"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # Set when the token was revoked by rotation (id of the replacing token).
    # NULL on logout revocation — the reuse grace window only applies to rotation.
    replaced_by_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(UTC))


class ExerciseModel(Base):
    __tablename__ = "exercises"
    id: Mapped[str] = mapped_column(String(100), primary_key=True)
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    muscle_group: Mapped[str] = mapped_column(String(50), nullable=False)
    is_bodyweight: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(UTC))


class WorkoutModel(Base):
    __tablename__ = "workouts"
    __table_args__ = (Index("ix_workouts_user_id", "user_id"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    description: Mapped[str | None] = mapped_column(String(500), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(UTC))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(UTC))
    training_days: Mapped[list[TrainingDayModel]] = relationship(
        "TrainingDayModel", back_populates="workout", cascade="all, delete-orphan", lazy="selectin"
    )


class TrainingDayModel(Base):
    __tablename__ = "training_days"
    __table_args__ = (UniqueConstraint("workout_id", "day_of_week"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    workout_id: Mapped[str] = mapped_column(String(36), ForeignKey("workouts.id", ondelete="CASCADE"), nullable=False)
    day_of_week: Mapped[str] = mapped_column(String(10), nullable=False)
    order: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(UTC))
    workout: Mapped[WorkoutModel] = relationship("WorkoutModel", back_populates="training_days")
    exercises: Mapped[list[WorkoutExerciseModel]] = relationship(
        "WorkoutExerciseModel", back_populates="training_day", cascade="all, delete-orphan", lazy="selectin"
    )


class WorkoutExerciseModel(Base):
    __tablename__ = "workout_exercises"
    __table_args__ = (
        UniqueConstraint("training_day_id", "order_in_day"),
        Index("ix_workout_exercises_exercise_id", "exercise_id"),
        Index("ix_workout_exercises_workout_id", "workout_id"),
    )
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    workout_id: Mapped[str] = mapped_column(String(36), ForeignKey("workouts.id", ondelete="CASCADE"), nullable=False)
    training_day_id: Mapped[str] = mapped_column(String(36), ForeignKey("training_days.id", ondelete="CASCADE"), nullable=False)
    # Deliberate soft reference (no FK to exercises): legacy rows hold free-text
    # ids that predate the catalog. Integrity is enforced in the use case layer
    # (AddExerciseToWorkoutUseCase validates against the catalog).
    exercise_id: Mapped[str] = mapped_column(String(255), nullable=False)
    order_in_day: Mapped[int] = mapped_column(Integer, nullable=False)
    sets: Mapped[int] = mapped_column(Integer, nullable=False, server_default="3")
    reps_per_set: Mapped[int] = mapped_column(Integer, nullable=False, server_default="10")
    weight_kg: Mapped[float | None] = mapped_column(Float, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(UTC))
    training_day: Mapped[TrainingDayModel] = relationship("TrainingDayModel", back_populates="exercises")


class WorkoutSessionModel(Base):
    __tablename__ = "workout_sessions"
    __table_args__ = (
        Index("ix_workout_sessions_user_id", "user_id"),
        Index("ix_workout_sessions_workout_id", "workout_id"),
        Index("ix_workout_sessions_training_day_id", "training_day_id"),
        # Serves GET /sessions history: filter by user + ORDER BY started_at.
        # Kept in sync with migration 009.
        Index("ix_workout_sessions_user_started", "user_id", "started_at"),
        # Prevents two concurrent POST /sessions from creating two in-progress
        # sessions for the same (user, training_day). Partial index: only one
        # NULL completed_at row per (user_id, training_day_id) is allowed.
        # Kept in sync with migration 014.
        Index(
            "uix_one_inprogress_per_day",
            "user_id",
            "training_day_id",
            unique=True,
            postgresql_where=text("completed_at IS NULL"),
            sqlite_where=text("completed_at IS NULL"),
        ),
    )
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    workout_id: Mapped[str] = mapped_column(String(36), ForeignKey("workouts.id", ondelete="CASCADE"), nullable=False)
    training_day_id: Mapped[str] = mapped_column(String(36), ForeignKey("training_days.id", ondelete="CASCADE"), nullable=False)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    duration_minutes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(UTC))
    logs: Mapped[list["WorkoutLogModel"]] = relationship(
        "WorkoutLogModel", back_populates="session", cascade="all, delete-orphan", lazy="selectin"
    )
    swaps: Mapped[list["SessionExerciseSwapModel"]] = relationship(
        "SessionExerciseSwapModel", cascade="all, delete-orphan", lazy="selectin"
    )
    cardio: Mapped[list["SessionCardioEntryModel"]] = relationship(
        "SessionCardioEntryModel",
        cascade="all, delete-orphan",
        lazy="selectin",
        order_by="SessionCardioEntryModel.created_at",
    )
    extras: Mapped[list["SessionExtraExerciseModel"]] = relationship(
        "SessionExtraExerciseModel",
        cascade="all, delete-orphan",
        lazy="selectin",
        order_by="SessionExtraExerciseModel.created_at",
    )


class WorkoutLogModel(Base):
    __tablename__ = "workout_logs"
    __table_args__ = (
        UniqueConstraint("session_id", "workout_exercise_id", "set_number"),
        # Kept in sync with migration 028: a set belongs to exactly one of a
        # planned routine slot or an extra exercise of its session.
        UniqueConstraint(
            "session_id", "session_extra_exercise_id", "set_number",
            name="uq_workout_logs_session_extra_set",
        ),
        CheckConstraint(
            "(workout_exercise_id IS NULL) <> (session_extra_exercise_id IS NULL)",
            name="ck_workout_logs_one_exercise_ref",
        ),
        Index("ix_workout_logs_session_id", "session_id"),
        Index("ix_workout_logs_workout_exercise_id", "workout_exercise_id"),
        Index("ix_workout_logs_session_extra_exercise_id", "session_extra_exercise_id"),
    )
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    session_id: Mapped[str] = mapped_column(String(36), ForeignKey("workout_sessions.id", ondelete="CASCADE"), nullable=False)
    workout_exercise_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("workout_exercises.id", ondelete="CASCADE"), nullable=True)
    session_extra_exercise_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("session_extra_exercises.id", ondelete="CASCADE"), nullable=True
    )
    set_number: Mapped[int] = mapped_column(Integer, nullable=False)
    reps_completed: Mapped[int] = mapped_column(Integer, nullable=False)
    weight_kg: Mapped[float | None] = mapped_column(Float, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(UTC))
    session: Mapped["WorkoutSessionModel"] = relationship("WorkoutSessionModel", back_populates="logs")


class SessionExerciseSwapModel(Base):
    # A planned exercise replaced by another catalog exercise for one session
    # only; the routine plan is untouched. Kept in sync with migration 021.
    __tablename__ = "session_exercise_swaps"
    session_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("workout_sessions.id", ondelete="CASCADE"), primary_key=True
    )
    workout_exercise_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("workout_exercises.id", ondelete="CASCADE"), primary_key=True
    )
    # Soft reference to the catalog, like workout_exercises.exercise_id;
    # existence is checked in SwapSessionExerciseUseCase.
    exercise_id: Mapped[str] = mapped_column(String(255), nullable=False)


class SessionCardioEntryModel(Base):
    # Treadmill cardio recorded in one session; every value is optional.
    # Kept in sync with migration 027.
    __tablename__ = "session_cardio_entries"
    __table_args__ = (
        Index("ix_session_cardio_entries_session_id", "session_id"),
    )
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    session_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("workout_sessions.id", ondelete="CASCADE"), nullable=False
    )
    duration_minutes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    distance_km: Mapped[float | None] = mapped_column(Float, nullable=True)
    speed_kmh: Mapped[float | None] = mapped_column(Float, nullable=True)
    incline_percent: Mapped[float | None] = mapped_column(Float, nullable=True)
    calories: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class SessionExtraExerciseModel(Base):
    # A catalog exercise done on top of the routine day in one session only;
    # the routine is untouched. Kept in sync with migration 028.
    __tablename__ = "session_extra_exercises"
    __table_args__ = (
        Index("ix_session_extra_exercises_session_id", "session_id"),
    )
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    session_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("workout_sessions.id", ondelete="CASCADE"), nullable=False
    )
    # Soft reference to the catalog, like workout_exercises.exercise_id;
    # existence is checked in AddSessionExtraExerciseUseCase.
    exercise_id: Mapped[str] = mapped_column(String(255), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class PersonalRecordModel(Base):
    __tablename__ = "personal_records"
    __table_args__ = (
        # One row per (user, catalog exercise): the set with the best
        # estimated one-rep max ever logged (weight_kg × reps). Upserted in
        # Python (SELECT-then-INSERT, ADR 4) — the UNIQUE constraint is the
        # backstop. Kept in sync with migration 025.
        UniqueConstraint("user_id", "exercise_id", name="uq_personal_records_user_exercise"),
        Index("ix_personal_records_user", "user_id"),
        # Serves the pr_count LEFT JOIN in session history.
        Index("ix_personal_records_session_id", "session_id"),
    )
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    # Soft reference to the exercise catalog, same rationale as
    # workout_exercises.exercise_id (legacy free-text ids, no FK).
    exercise_id: Mapped[str] = mapped_column(String(255), nullable=False)
    weight_kg: Mapped[float] = mapped_column(Float, nullable=False)
    # Reps of the record set, so the app can show the exact set.
    reps: Mapped[int] = mapped_column(Integer, nullable=False)
    achieved_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    session_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("workout_sessions.id", ondelete="CASCADE"), nullable=False
    )


class PasswordResetTokenModel(Base):
    __tablename__ = "password_reset_tokens"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)


class BodyWeightEntryModel(Base):
    # One weigh-in per user and day; recording the same day again updates the
    # row. Kept in sync with migration 022.
    __tablename__ = "body_weight_entries"
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    measured_on: Mapped[date] = mapped_column(Date, primary_key=True)
    weight_kg: Mapped[float] = mapped_column(Float, nullable=False)


class DietPlanModel(Base):
    __tablename__ = "diet_plans"
    __table_args__ = (
        # Serves list_by_user: filter by user + ORDER BY uploaded_at DESC.
        Index("ix_diet_plans_user_uploaded", "user_id", "uploaded_at"),
        # Serves delete_group_for_user.
        Index("ix_diet_plans_user_group", "user_id", "group_id"),
    )
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    title: Mapped[str] = mapped_column(Text, nullable=False)
    calories: Mapped[int | None] = mapped_column(Integer, nullable=True)
    menu_json: Mapped[str] = mapped_column(Text, nullable=False)
    uploaded_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC)
    )
    group_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    person: Mapped[str | None] = mapped_column(String(50), nullable=True)
    completed: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )
