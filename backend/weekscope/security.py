import hashlib
import secrets
from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import Depends, HTTPException, Request, Response
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from .config import get_config
from .db import get_db
from .models import AuthIdentity, OAuthFlow, WebSession

SESSION_COOKIE = "weekscope_session"
FLOW_COOKIE = "weekscope_flow"
SESSION_LIFETIME = timedelta(days=14)
FLOW_LIFETIME = timedelta(minutes=10)


def digest(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def cookie(response: Response, name: str, value: str, lifetime: timedelta):
    response.set_cookie(
        name,
        value,
        httponly=True,
        secure=get_config().secure_cookies,
        samesite="lax",
        max_age=int(lifetime.total_seconds()),
        path="/",
    )


def session_for_request(db: Session, request: Request, *, lock=False) -> WebSession | None:
    token = request.cookies.get(SESSION_COOKIE)
    if not token:
        return None
    query = select(WebSession).where(
        WebSession.id == digest(token), WebSession.expires_at > datetime.now(UTC)
    )
    return db.scalar(query.with_for_update(read=True) if lock else query)


def require_session(request: Request, db: Annotated[Session, Depends(get_db)]) -> WebSession:
    session = session_for_request(db, request)
    if session is None:
        raise HTTPException(401, "Sign in to open your workspace.")
    if request.method not in {"GET", "HEAD", "OPTIONS"}:
        provided = request.headers.get("X-CSRF-Token", "").encode()
        origin = request.headers.get("origin")
        if not secrets.compare_digest(provided, session.csrf_token.encode()) or (
            origin is not None and origin != get_config().public_origin
        ):
            raise HTTPException(403, "Refresh the page and try again.")
    return session


def issue_session(db: Session, identity: AuthIdentity, response: Response):
    token = secrets.token_urlsafe(32)
    db.execute(delete(WebSession).where(WebSession.expires_at <= datetime.now(UTC)))
    session = WebSession(
        id=digest(token),
        user_id=identity.user_id,
        identity_id=identity.id,
        csrf_token=secrets.token_urlsafe(32),
        expires_at=datetime.now(UTC) + SESSION_LIFETIME,
    )
    db.add(session)
    cookie(response, SESSION_COOKIE, token, SESSION_LIFETIME)
    return session


def new_flow(
    db: Session,
    provider: str,
    purpose: str,
    *,
    session: WebSession | None = None,
    browser: str | None = None,
    next_provider: str | None = None,
):
    raw = secrets.token_urlsafe(32)
    db.execute(delete(OAuthFlow).where(OAuthFlow.expires_at <= datetime.now(UTC)))
    flow = OAuthFlow(
        id=digest(raw),
        provider=provider,
        purpose=purpose,
        session_id=session.id if session else None,
        browser_digest=digest(browser) if browser else None,
        next_provider=next_provider,
        nonce=secrets.token_urlsafe(32),
        verifier=secrets.token_urlsafe(48),
        expires_at=datetime.now(UTC) + FLOW_LIFETIME,
    )
    db.add(flow)
    return raw, flow


def take_flow(db: Session, request: Request, raw: str, provider: str, purposes: tuple[str, ...]):
    """Consume the matching flow before contacting a provider, even for cancelled callbacks."""
    flow = db.scalar(
        select(OAuthFlow)
        .where(
            OAuthFlow.id == digest(raw),
            OAuthFlow.provider == provider,
            OAuthFlow.purpose.in_(purposes),
            OAuthFlow.expires_at > datetime.now(UTC),
        )
        .with_for_update()
    )
    if flow is None:
        return None
    if flow.session_id:
        session = session_for_request(db, request)
        if session is None or session.id != flow.session_id:
            return None
    elif flow.browser_digest != digest(request.cookies.get(FLOW_COOKIE, "")):
        return None
    db.delete(flow)
    db.commit()
    return flow
