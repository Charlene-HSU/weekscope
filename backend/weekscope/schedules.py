from datetime import UTC, date, datetime, timedelta
from typing import Annotated, Literal
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, field_validator
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from .connections import availability
from .db import get_db
from .models import WebSession
from .schedule_models import ScheduleSnapshot
from .scheduler import (
    ChangeResult,
    Slot,
    SnapshotInput,
    TaskInput,
    WeekPlan,
    differences,
    plan,
    week_bounds,
    working_slots,
)
from .security import require_session
from .tasks import list_active_tasks

router = APIRouter(prefix="/api", tags=["Planning"])
Db = Annotated[Session, Depends(get_db)]
Workspace = Annotated[WebSession, Depends(require_session)]


class WeekRequest(BaseModel):
    week_start: date | None = None

    @field_validator("week_start")
    @classmethod
    def validate_week(cls, value):
        if value is not None and (value.weekday() != 0 or not 2 <= value.year <= 9998):
            raise ValueError("Choose a Monday in the supported calendar range.")
        return value


class ScheduleView(WeekPlan):
    snapshot_id: UUID


class Unavailable(Slot):
    kind: Literal["unavailable"]


class SimulationRequest(BaseModel):
    snapshot_id: UUID
    change: Unavailable


class SimulationView(BaseModel):
    schedule: ScheduleView
    changes: list[ChangeResult]


def consistent_inputs(db: Db):
    # Runs before session lookup, so the settings, calendars and tasks share one MVCC snapshot.
    db.connection(execution_options={"isolation_level": "REPEATABLE READ"})


@router.post(
    "/schedules",
    response_model=ScheduleView,
    status_code=201,
    dependencies=[Depends(consistent_inputs)],
)
def create_snapshot(body: WeekRequest, db: Db, session: Workspace):
    now = datetime.now(UTC)
    user = session.user
    today = now.astimezone(ZoneInfo(user.timezone)).date()
    monday = body.week_start or today - timedelta(days=today.weekday())
    start, end = week_bounds(monday, user.timezone)
    busy, unknown = availability(db, user.id, start, end)
    inputs = SnapshotInput(
        week_start=monday,
        timezone=user.timezone,
        calculated_at=now,
        working=working_slots(monday, user.timezone, user.working_hours),
        busy=[Slot(start=a, end=b) for a, b in busy],
        unknown=[Slot(start=a, end=b) for a, b in unknown],
        tasks=[
            TaskInput(
                id=str(t.id),
                title=t.title,
                estimate_minutes=t.remaining_minutes,
                deadline=t.deadline,
                scheduled_date=t.scheduled_date,
            )
            for t in list_active_tasks(db, user.id)
        ],
    )
    snapshot = ScheduleSnapshot(
        user_id=user.id, created_at=now, inputs=inputs.model_dump(mode="json")
    )
    db.add(snapshot)
    db.commit()
    # Prune under the default isolation level so concurrent requests can clean up safely.
    db.execute(
        delete(ScheduleSnapshot).where(
            ScheduleSnapshot.user_id == user.id,
            ScheduleSnapshot.created_at < now - timedelta(days=14),
        )
    )
    db.commit()
    return ScheduleView(snapshot_id=snapshot.id, **plan(inputs).model_dump())


@router.post("/simulations", response_model=SimulationView)
def simulate(body: SimulationRequest, db: Db, session: Workspace):
    record = db.scalar(
        select(ScheduleSnapshot).where(
            ScheduleSnapshot.id == body.snapshot_id, ScheduleSnapshot.user_id == session.user_id
        )
    )
    if record is None:
        raise HTTPException(404, "Snapshot not found. Open this week again.")
    inputs = SnapshotInput.model_validate(record.inputs)
    start, end = week_bounds(inputs.week_start, inputs.timezone)
    change = body.change
    if (
        change.start < start
        or change.end > end
        or any(t.second or t.microsecond for t in (change.start, change.end))
    ):
        raise HTTPException(422, "Choose whole minutes within the selected week.")
    original = plan(inputs)
    simulated = plan(inputs, [change])
    return SimulationView(
        schedule=ScheduleView(snapshot_id=record.id, **simulated.model_dump()),
        changes=differences(original, simulated),
    )
