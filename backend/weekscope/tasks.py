"""Workspace tasks and local planning fields. Editing never writes to Google."""

from datetime import date
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StringConstraints
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from .data_models import GoogleConnection, Task
from .db import get_db
from .models import WebSession
from .security import require_session

router = APIRouter(prefix="/api/tasks", tags=["Tasks"])
Db = Annotated[Session, Depends(get_db)]
Workspace = Annotated[WebSession, Depends(require_session)]
Minutes = Annotated[int, Field(ge=0, le=2_147_483_647, strict=True)]


class TaskPlan(BaseModel):
    model_config = ConfigDict(extra="forbid")
    deadline: AwareDatetime | None = None
    remaining_minutes: Minutes | None = None


class CreateTask(TaskPlan):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4096)]


class TaskView(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    title: str
    remaining_minutes: int | None
    deadline: AwareDatetime | None
    scheduled_date: date | None


def _visible(user_id: UUID):
    active_sources = select(GoogleConnection.id).where(
        GoogleConnection.user_id == user_id, GoogleConnection.active
    )
    return select(Task).where(
        Task.user_id == user_id,
        Task.active,
        or_(Task.connection_id.is_(None), Task.connection_id.in_(active_sources)),
    )


def list_active_tasks(db: Session, user_id: UUID) -> list[Task]:
    return list(db.scalars(_visible(user_id).order_by(Task.id)))


@router.get("", response_model=list[TaskView])
def list_tasks(db: Db, session: Workspace):
    return list_active_tasks(db, session.user_id)


@router.post("", status_code=201, response_model=TaskView)
def create_task(body: CreateTask, db: Db, session: Workspace):
    task = Task(user_id=session.user_id, **body.model_dump())
    db.add(task)
    db.commit()
    return task


@router.get("/{task_id}", response_model=TaskView)
def get_task(task_id: UUID, db: Db, session: Workspace):
    task = db.scalar(_visible(session.user_id).where(Task.id == task_id))
    if task is None:
        raise HTTPException(404, "Task not found")
    return task


@router.patch("/{task_id}", response_model=TaskView)
def update_task(task_id: UUID, body: TaskPlan, db: Db, session: Workspace):
    task = db.scalar(_visible(session.user_id).where(Task.id == task_id).with_for_update())
    if task is None:
        raise HTTPException(404, "Task not found")
    for key, value in body.model_dump(exclude_unset=True).items():
        setattr(task, key, value)
    db.commit()
    return task
