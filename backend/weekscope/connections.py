import logging
from datetime import UTC, date, datetime
from typing import Annotated, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import delete, select, text
from sqlalchemy.orm import Session

from . import google, providers
from .config import get_config
from .data_models import CalendarWindow, GoogleConnection, Task
from .db import get_db
from .models import User, WebSession
from .scheduler import merge, week_bounds
from .security import new_flow, require_session, session_for_request, take_flow

router = APIRouter(prefix="/api/connections/google", tags=["Google data"])
Db = Annotated[Session, Depends(get_db)]
Workspace = Annotated[WebSession, Depends(require_session)]


class Calendar(BaseModel):
    id: str
    name: str


class ConnectionView(BaseModel):
    connected: bool
    status: Literal["disconnected", "pending", "ready", "incomplete", "reauthorize"]
    last_successful_sync: datetime | None = None
    calendars: list[Calendar] = Field(default_factory=list)
    selected_calendar_ids: list[str] = Field(default_factory=list)


class Selection(BaseModel):
    calendar_ids: list[str] = Field(max_length=1000)


class SyncWeek(BaseModel):
    week_start: date

    @field_validator("week_start")
    @classmethod
    def monday(cls, value):
        if value.weekday() != 0 or not 2 <= value.year <= 9998:
            raise ValueError("Choose a Monday in the supported range.")
        return value


class Authorization(BaseModel):
    url: str


def lock_google_grant(db: Session, subject: str):
    # Google revocation applies to the subject and OAuth project across issued tokens.
    db.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"),
        {"key": "google-data:" + subject},
    )


def active(db, owner, lock=False):
    query = select(GoogleConnection).where(
        GoogleConnection.user_id == owner, GoogleConnection.active
    )
    return db.scalar(query.with_for_update() if lock else query)


def require_active(db, owner):
    conn = active(db, owner, lock=True)
    if conn is None:
        raise HTTPException(409, "Connect Google Calendar and Tasks first.")
    return conn


def view(conn):
    if conn is None:
        return ConnectionView(connected=False, status="disconnected")
    return ConnectionView(
        connected=True,
        status=conn.status,
        calendars=conn.calendars,
        selected_calendar_ids=conn.selected_calendar_ids,
        last_successful_sync=conn.last_successful_sync.astimezone(UTC)
        if conn.last_successful_sync
        else None,
    )


def windows(conn):
    return delete(CalendarWindow).where(
        CalendarWindow.user_id == conn.user_id, CalendarWindow.connection_id == conn.id
    )


def overlaps(start, end):
    return (CalendarWindow.start < end, CalendarWindow.end > start)


@router.get("", response_model=ConnectionView)
def connection(db: Db, session: Workspace):
    return view(active(db, session.user_id))


@router.post("/start", response_model=Authorization)
def start(db: Db, session: Workspace):
    state, flow = new_flow(db, "google", "data", session=session)
    try:
        google.cipher()
        url = providers.authorization(flow, state)
    except providers.ProviderError as exc:
        raise HTTPException(503, "Google connection is unavailable. Try again.") from exc
    db.commit()
    return Authorization(url=url)


@router.get("/callback", response_class=RedirectResponse)
def callback(db: Db, request: Request, state: str = "", code: str = "", error: str = ""):
    def redirect(status):
        return RedirectResponse("/settings?connection=" + status, 303)

    flow = take_flow(db, request, state, "google", ("data",))
    if flow is None:
        return redirect("failed")
    if error or not code:
        return redirect("cancelled")
    try:
        tokens = providers.exchange(flow, code)
        subject = providers.google_subject(
            tokens.get("id_token", ""), get_config().google_data_client_id, flow.nonce
        )
        if not set(providers.DATA_SCOPES[1:]).issubset(tokens.get("scope", "").split()):
            raise providers.ProviderError()
        authorized = session_for_request(db, request)
        if not authorized or authorized.id != flow.session_id:
            return redirect("failed")
        owner = authorized.user_id
        if db.scalar(select(User).where(User.id == owner).with_for_update()) is None:
            return redirect("failed")
        if session_for_request(db, request, lock=True) is None:
            return redirect("failed")
        lock_google_grant(db, subject)
        holder = db.scalar(
            select(GoogleConnection.user_id).where(
                GoogleConnection.subject == subject, GoogleConnection.active
            )
        )
        if holder is not None and holder != owner:
            return redirect("in_use")
        with google.client(tokens["access_token"]) as api:
            calendars = google.calendars(api)
        current = active(db, owner, lock=True)
        if current and current.subject != subject:
            return redirect("failed")
        conn = current or db.scalar(
            select(GoogleConnection).where(
                GoogleConnection.user_id == owner, GoogleConnection.subject == subject
            )
        )
        if conn is None:
            conn = GoogleConnection(
                id=uuid4(),
                user_id=owner,
                subject=subject,
                selected_calendar_ids=[c["id"] for c in calendars if c["primary"]],
            )
            db.add(conn)
        if tokens.get("refresh_token"):
            conn.encrypted_token = google.protect(conn, tokens["refresh_token"])
        if not conn.encrypted_token:
            return redirect("failed")
        conn.active, conn.status, conn.calendars = True, "pending", calendars
        db.execute(windows(conn))
        db.commit()
    except google.READ_ERRORS:
        return redirect("failed")
    return redirect("connected")


@router.put("/calendars", response_model=ConnectionView)
def select_calendars(body: Selection, db: Db, session: Workspace):
    conn = require_active(db, session.user_id)
    selection = sorted(set(body.calendar_ids))
    if not set(selection).issubset(c["id"] for c in conn.calendars):
        raise HTTPException(422, "Select calendars from this connection.")
    if set(selection) != set(conn.selected_calendar_ids):
        conn.selected_calendar_ids = selection
        conn.status = "pending"
        db.execute(windows(conn))
    db.commit()
    return view(conn)


def import_tasks(db, conn, rows):
    prior = {
        (t.list_id, t.source_task_id): t
        for t in db.scalars(
            select(Task).where(Task.user_id == conn.user_id, Task.connection_id == conn.id)
        )
    }
    for key, (title, due) in rows.items():
        task = prior.pop(key, None)
        if task is None:
            task = Task(
                user_id=conn.user_id, connection_id=conn.id, list_id=key[0], source_task_id=key[1]
            )
            db.add(task)
        task.title, task.scheduled_date, task.active = title, due, True
    for removed in prior.values():
        removed.active = False


@router.post("/sync", response_model=ConnectionView)
def sync(body: SyncWeek, db: Db, session: Workspace):
    conn = require_active(db, session.user_id)
    start, end = week_bounds(body.week_start, session.user.timezone)
    try:
        with google.client(google.refresh(conn)) as api:
            calendars = google.calendars(api)
            # Keep the refreshed list available for correcting removed calendar selections.
            conn.calendars = calendars
            if not set(conn.selected_calendar_ids).issubset(c["id"] for c in calendars):
                raise providers.ProviderError()
            busy = google.read_busy(api, conn.selected_calendar_ids, start, end)
            rows = google.read_tasks(api)
    except google.GrantExpired:
        conn.status = "reauthorize"
        db.execute(windows(conn))
    except google.READ_ERRORS:
        conn.status = "incomplete"
        db.execute(windows(conn).where(*overlaps(start, end)))
    else:
        db.execute(windows(conn).where(*overlaps(start, end)))
        db.add(
            CalendarWindow(
                user_id=conn.user_id, connection_id=conn.id, start=start, end=end, busy=busy
            )
        )
        import_tasks(db, conn, rows)
        conn.status, conn.last_successful_sync = "ready", datetime.now(UTC)
    db.commit()
    logging.getLogger("uvicorn.error").info("google_sync outcome=%s", conn.status)
    return view(conn)


def revoke_owned_connection(db: Session, owner: UUID):
    # Caller holds the user lock; callback, disconnect and deletion take locks in the same order.
    conn = active(db, owner, lock=True)
    if conn is None:
        return
    lock_google_grant(db, conn.subject)
    try:
        google.revoke(conn)
    except providers.ProviderError as exc:
        raise HTTPException(503, "Google could not revoke access. Try again.") from exc
    conn.active, conn.status, conn.encrypted_token, conn.calendars = False, "disconnected", None, []
    db.execute(windows(conn))


@router.delete("", status_code=204)
def disconnect(db: Db, session: Workspace):
    db.scalar(select(User).where(User.id == session.user_id).with_for_update())
    revoke_owned_connection(db, session.user_id)
    db.commit()
    return Response(status_code=204)


def availability(db: Session, user_id: UUID, start: datetime, end: datetime):
    conn = active(db, user_id)
    if not conn:
        return [], []
    rows = db.scalars(
        select(CalendarWindow)
        .where(
            CalendarWindow.user_id == user_id,
            CalendarWindow.connection_id == conn.id,
            *overlaps(start, end),
        )
        .order_by(CalendarWindow.start)
    )
    busy, unknown = [], []
    cursor = start
    for row in rows:
        if row.start > cursor:
            unknown.append((cursor, row.start))
        cursor = max(cursor, row.end)
        for item in row.busy:
            busy.append(
                (
                    max(start, datetime.fromisoformat(item["start"])),
                    min(end, datetime.fromisoformat(item["end"])),
                )
            )
    if cursor < end:
        unknown.append((cursor, end))
    return merge(busy), unknown
