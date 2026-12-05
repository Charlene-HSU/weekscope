"""Deterministic, minute-resolution planning. All arithmetic uses UTC instants."""

from collections import deque
from collections.abc import Iterable
from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from pydantic import AwareDatetime, BaseModel, Field, model_validator

MINUTE = timedelta(minutes=1)
DAY = timedelta(days=1)


class Slot(BaseModel):
    start: AwareDatetime
    end: AwareDatetime

    @model_validator(mode="after")
    def positive_duration(self):
        if self.end.astimezone(UTC) <= self.start.astimezone(UTC):
            raise ValueError("End must be later than start.")
        return self


class TaskInput(BaseModel):
    id: str
    title: str
    estimate_minutes: int | None = Field(ge=0)
    deadline: AwareDatetime | None
    scheduled_date: date | None = None


class PlanTask(TaskInput):
    slots: list[Slot]
    remaining_minutes: int | None
    shortfall_minutes: int | None


class SnapshotInput(BaseModel):
    week_start: date
    timezone: str
    calculated_at: AwareDatetime
    working: list[Slot]
    busy: list[Slot]
    unknown: list[Slot]
    tasks: list[TaskInput]


class WeekPlan(SnapshotInput):
    tasks: list[PlanTask]


def week_bounds(monday: date, timezone: str) -> tuple[datetime, datetime]:
    zone = ZoneInfo(timezone)
    return (
        datetime.combine(monday, time.min, zone).astimezone(UTC),
        datetime.combine(monday + 7 * DAY, time.min, zone).astimezone(UTC),
    )


def working_slots(monday: date, timezone: str, hours: list[dict]) -> list[Slot]:
    """Map wall-clock rules to real minutes, including both folds on DST days."""
    zone = ZoneInfo(timezone)
    rules: dict[int, list[tuple[time, time]]] = {}
    for rule in hours:
        rules.setdefault(rule["weekday"], []).append(
            (time.fromisoformat(rule["start"]), time.fromisoformat(rule["end"]))
        )
    cursor, stop = week_bounds(monday, timezone)
    slots = []
    opened = None
    while cursor < stop:
        local = cursor.astimezone(zone)
        clock = local.time()
        active = any(a <= clock < b for a, b in rules.get(local.weekday(), ()))
        if active and opened is None:
            opened = cursor
        elif not active and opened is not None:
            slots.append(Slot(start=opened, end=cursor))
            opened = None
        cursor += MINUTE
    if opened is not None:
        slots.append(Slot(start=opened, end=stop))
    return slots


def floor_minute(value: datetime) -> datetime:
    return value.astimezone(UTC).replace(second=0, microsecond=0)


def ceil_minute(value: datetime) -> datetime:
    lower = floor_minute(value)
    return lower if lower == value.astimezone(UTC) else lower + MINUTE


def merge(intervals: Iterable[tuple[datetime, datetime]]) -> list[tuple[datetime, datetime]]:
    merged = []
    for start, end in sorted(intervals):
        if start >= end:
            continue
        if merged and start <= merged[-1][1]:
            merged[-1] = (merged[-1][0], max(merged[-1][1], end))
        else:
            merged.append((start, end))
    return merged


def available(snapshot: SnapshotInput, unavailable: list[Slot]) -> deque:
    start, end = week_bounds(snapshot.week_start, snapshot.timezone)
    start = max(start, ceil_minute(snapshot.calculated_at))
    working = merge(
        (max(start, ceil_minute(s.start)), min(end, floor_minute(s.end))) for s in snapshot.working
    )
    blocked = deque(
        merge(
            (floor_minute(s.start), ceil_minute(s.end))
            for s in [*snapshot.busy, *snapshot.unknown, *unavailable]
        )
    )
    free = deque()
    for cursor, limit in working:
        while blocked and blocked[0][0] < limit:
            a, b = blocked[0]
            if a > cursor:
                free.append((cursor, a))
            cursor = max(cursor, b)
            if b > limit:
                break
            blocked.popleft()
        if cursor < limit:
            free.append((cursor, limit))
    return free


def plan(snapshot: SnapshotInput, unavailable: list[Slot] | None = None) -> WeekPlan:
    _, end = week_bounds(snapshot.week_start, snapshot.timezone)
    free = available(snapshot, unavailable or [])
    result = []
    for task in sorted(
        snapshot.tasks,
        key=lambda t: (
            t.deadline.astimezone(UTC) if t.deadline else datetime.max.replace(tzinfo=UTC),
            t.id,
        ),
    ):
        left = task.estimate_minutes
        slots = []
        deadline = floor_minute(task.deadline) if task.deadline else None
        while left and deadline and free and free[0][0] < deadline:
            start, stop = free[0]
            minutes = min(left, (min(stop, deadline) - start) // MINUTE)
            finish = start + minutes * MINUTE
            slots.append(Slot(start=start, end=finish))
            left -= minutes
            if finish == stop:
                free.popleft()
            else:
                free[0] = (finish, stop)
        shortfall = left if task.deadline and task.deadline.astimezone(UTC) <= end else None
        result.append(
            PlanTask(
                **task.model_dump(),
                slots=slots,
                remaining_minutes=left,
                shortfall_minutes=shortfall,
            )
        )
    return WeekPlan(**snapshot.model_dump(exclude={"tasks"}), tasks=result)


class ChangeResult(BaseModel):
    id: str
    title: str
    original_slots: list[Slot]
    new_slots: list[Slot]
    original_shortfall_minutes: int | None
    new_shortfall_minutes: int | None
    shortfall_delta_minutes: int | None


def differences(original: WeekPlan, simulated: WeekPlan) -> list[ChangeResult]:
    changes = []
    for before, after in zip(original.tasks, simulated.tasks, strict=True):
        if before.slots == after.slots and before.shortfall_minutes == after.shortfall_minutes:
            continue
        previous, current = before.shortfall_minutes, after.shortfall_minutes
        changes.append(
            ChangeResult(
                id=after.id,
                title=after.title,
                original_slots=before.slots,
                new_slots=after.slots,
                original_shortfall_minutes=previous,
                new_shortfall_minutes=current,
                shortfall_delta_minutes=current - previous
                if current is not None and previous is not None
                else None,
            )
        )
    return changes
