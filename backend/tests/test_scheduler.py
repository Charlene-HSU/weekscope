from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest

from weekscope.scheduler import Slot, SnapshotInput, TaskInput, differences, plan, working_slots

MON = date(2030, 1, 7)


def at(day=0, hour=0, minute=0, second=0):
    return datetime(2030, 1, 7 + day, hour, minute, second, tzinfo=UTC)


def slot(day, a, b):
    return Slot(start=at(day, a), end=at(day, b))


FRIDAY_DEADLINE = at(4, 17)


def task(key="design", minutes=300, due=FRIDAY_DEADLINE):
    return TaskInput(id=key, title=key.title(), estimate_minutes=minutes, deadline=due)


def snapshot(**overrides):
    return SnapshotInput(
        **{
            "week_start": MON,
            "timezone": "UTC",
            "calculated_at": at(),
            "working": [slot(2, 9, 11), slot(3, 9, 11), slot(4, 9, 12)],
            "busy": [],
            "unknown": [],
            "tasks": [task()],
            **overrides,
        }
    )


@pytest.mark.parametrize("booked,shortfall", [(False, 0), (True, 120)])
def test_lost_thursday(booked, shortfall):
    frozen = snapshot(busy=[slot(4, 10, 12)] if booked else [])
    original = plan(frozen)
    assert original.tasks[0].slots == [slot(2, 9, 11), slot(3, 9, 11), slot(4, 9, 10)]
    simulated = plan(frozen, [slot(3, 9, 11)])
    [change] = differences(original, simulated)
    assert change.shortfall_delta_minutes == shortfall
    assert change.new_slots == [slot(2, 9, 11), slot(4, 9, 10 if booked else 12)]
    assert plan(frozen) == original


def test_overlap_deadline_stable_ties_and_missing_inputs():
    frozen = snapshot(
        working=[slot(0, 9, 14), slot(0, 13, 15)],
        busy=[slot(0, 10, 12), slot(0, 11, 13)],
        unknown=[slot(0, 14, 15)],
        calculated_at=at(0, 9, 30, 1),
        tasks=[
            task("b", 60),
            task("a", 60),
            task("later", 90, at(8)),
            task("missing", None),
            task("undated", 30, None),
        ],
    )
    tasks = {t.id: t for t in plan(frozen).tasks}
    assert tasks["a"].slots == [
        Slot(start=at(0, 9, 31), end=at(0, 10)),
        Slot(start=at(0, 13), end=at(0, 13, 31)),
    ]
    assert tasks["b"].shortfall_minutes == 31
    assert tasks["later"].remaining_minutes == 90 and tasks["later"].shortfall_minutes is None
    assert tasks["missing"].shortfall_minutes is None and not tasks["missing"].slots
    assert tasks["undated"].remaining_minutes == 30 and not tasks["undated"].slots
    assert plan(frozen) == plan(frozen.model_copy(update={"tasks": list(reversed(frozen.tasks))}))


def test_deadline_cuts_slot_leaves_suffix_for_next_task():
    result = plan(
        snapshot(
            working=[slot(0, 8, 10)],
            tasks=[
                task("early", 100, at(0, 8, 30, 59)),
                task("next", 90),
            ],
        )
    )
    assert result.tasks[0].shortfall_minutes == 70
    assert result.tasks[1].slots == [Slot(start=at(0, 8, 30), end=at(0, 10))]


@pytest.mark.parametrize("monday,minutes", [(date(2030, 3, 4), 60), (date(2030, 10, 28), 180)])
def test_dst_real_minutes(monday, minutes):
    intervals = working_slots(
        monday, "America/New_York", [{"weekday": 6, "start": "01:00", "end": "03:00"}]
    )
    assert sum((s.end - s.start) / timedelta(minutes=1) for s in intervals) == minutes
    assert all(s.start.astimezone(ZoneInfo("America/New_York")).weekday() == 6 for s in intervals)
