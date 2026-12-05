"""Private Google grants, coverage of FreeBusy reads, and editable task estimates."""

from datetime import date, datetime
from uuid import UUID, uuid4

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    LargeBinary,
    String,
    Text,
    UniqueConstraint,
    Uuid,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base


class GoogleConnection(Base):
    __tablename__ = "google_connections"
    __table_args__ = (
        UniqueConstraint("user_id", "id"),
        UniqueConstraint("user_id", "subject"),
        Index("uq_google_active_user", "user_id", unique=True, postgresql_where=text("active")),
        Index("uq_google_active_subject", "subject", unique=True, postgresql_where=text("active")),
    )

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    subject: Mapped[str] = mapped_column(String(255))
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    status: Mapped[str] = mapped_column(String(16), default="pending")
    encrypted_token: Mapped[bytes | None] = mapped_column(LargeBinary)
    calendars: Mapped[list[dict]] = mapped_column(JSON, default=list)
    selected_calendar_ids: Mapped[list[str]] = mapped_column(JSON, default=list)
    last_successful_sync: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class CalendarWindow(Base):
    """This entire range was read from every selected calendar in one successful sync."""

    __tablename__ = "calendar_windows"
    __table_args__ = (
        ForeignKeyConstraint(
            ["user_id", "connection_id"],
            ["google_connections.user_id", "google_connections.id"],
            ondelete="CASCADE",
        ),
        UniqueConstraint("user_id", "connection_id", "start", "end"),
        CheckConstraint('"end" > start', name="positive_calendar_window"),
    )

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(Uuid)
    connection_id: Mapped[UUID] = mapped_column(Uuid)
    start: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    end: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    busy: Mapped[list[dict]] = mapped_column(JSON)


class Task(Base):
    __tablename__ = "tasks"
    __table_args__ = (
        ForeignKeyConstraint(
            ["user_id", "connection_id"],
            ["google_connections.user_id", "google_connections.id"],
            ondelete="CASCADE",
        ),
        UniqueConstraint("user_id", "connection_id", "list_id", "source_task_id"),
        CheckConstraint(
            "(connection_id IS NULL AND list_id IS NULL AND source_task_id IS NULL) OR "
            "(connection_id IS NOT NULL AND list_id IS NOT NULL AND source_task_id IS NOT NULL)",
            name="task_source_key",
        ),
        CheckConstraint("remaining_minutes >= 0", name="nonnegative_remaining_minutes"),
    )

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    connection_id: Mapped[UUID | None] = mapped_column(Uuid)
    list_id: Mapped[str | None] = mapped_column(Text)
    source_task_id: Mapped[str | None] = mapped_column(Text)
    title: Mapped[str] = mapped_column(Text)
    scheduled_date: Mapped[date | None] = mapped_column(Date)
    deadline: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    remaining_minutes: Mapped[int | None] = mapped_column(Integer)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
