import secrets
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import RedirectResponse
from pydantic import BaseModel
from sqlalchemy import delete, select, text
from sqlalchemy.orm import Session

from . import providers
from .connections import revoke_owned_connection
from .db import get_db
from .models import AuthIdentity, User, WebSession
from .security import (
    FLOW_COOKIE,
    FLOW_LIFETIME,
    SESSION_COOKIE,
    cookie,
    digest,
    issue_session,
    new_flow,
    require_session,
    session_for_request,
    take_flow,
)

router = APIRouter(prefix="/api", tags=["Accounts"])
Provider = Literal["google", "github"]
Db = Annotated[Session, Depends(get_db)]
Workspace = Annotated[WebSession, Depends(require_session)]


class SessionView(BaseModel):
    user_id: UUID
    csrf_token: str
    providers: list[Provider]
    current_provider: Provider


class RedirectTarget(BaseModel):
    url: str


def error_redirect(reason: str, settings: bool = False, provider: str | None = None):
    # On settings, name the sign-in method being linked so the error appears beside it.
    query = "?auth_error=" + reason + ("&provider=" + provider if settings and provider else "")
    return RedirectResponse(("/settings" if settings else "/") + query, 303)


@router.get("/auth/{provider}/start", response_class=RedirectResponse)
def start(provider: Provider, db: Db):
    browser = secrets.token_urlsafe(32)
    state, flow = new_flow(db, provider, "signin", browser=browser)
    try:
        response = RedirectResponse(providers.authorization(flow, state), 303)
    except providers.ProviderError:
        return error_redirect("provider_unavailable")
    db.commit()
    cookie(response, FLOW_COOKIE, browser, FLOW_LIFETIME)
    return response


def identity_lock(db: Session, provider: str, subject: str):
    # Serialize creation even when the identity row does not exist yet.
    db.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"),
        {"key": provider + ":" + subject},
    )


def find_identity(db: Session, provider: str, subject: str):
    return db.scalar(
        select(AuthIdentity).where(
            AuthIdentity.provider == provider, AuthIdentity.subject == subject
        )
    )


def owner_lock(db: Session, user_id: UUID):
    return db.scalar(select(User).where(User.id == user_id).with_for_update())


@router.get("/auth/{provider}/callback", response_class=RedirectResponse)
def callback(
    provider: Provider, request: Request, db: Db, state: str = "", code: str = "", error: str = ""
):
    flow = take_flow(db, request, state, provider, ("signin", "reauth", "link"))
    if flow is None:
        return error_redirect("expired_flow")
    linking = flow.purpose != "signin"
    target = (flow.next_provider or provider) if linking else None
    if error or not code:
        return error_redirect("cancelled", linking, target)
    try:
        subject = providers.identity(flow, code)
    except providers.RecentSignInRequired:
        return error_redirect("reauth_required", True, target)
    except providers.MissingAuthenticationTime:
        return error_redirect("reauth_unavailable", True, target)
    except providers.ProviderError:
        return error_redirect("provider_unavailable", linking, target)
    identity_lock(db, provider, subject)
    existing = find_identity(db, provider, subject)
    if linking:
        session = session_for_request(db, request)
        if (
            session is None
            or session.id != flow.session_id
            or owner_lock(db, session.user_id) is None
            or session_for_request(db, request, lock=True) is None
        ):
            return error_redirect("expired_flow", True, target)
        if flow.purpose == "reauth":
            if not existing or existing.id != session.identity_id:
                return error_redirect("identity_mismatch", True, target)
            raw, next_flow = new_flow(db, flow.next_provider, "link", session=session)
            try:
                destination = providers.authorization(next_flow, raw)
            except providers.ProviderError:
                return error_redirect("provider_unavailable", True, target)
            db.commit()
            return RedirectResponse(destination, 303)
        if existing:
            if existing.user_id != session.user_id:
                return error_redirect("identity_in_use", True, target)
        else:
            linked = db.scalar(
                select(AuthIdentity.id).where(
                    AuthIdentity.provider == provider, AuthIdentity.user_id == session.user_id
                )
            )
            if linked:
                return error_redirect("already_linked", True, target)
            db.add(AuthIdentity(user_id=session.user_id, provider=provider, subject=subject))
        db.commit()
        return RedirectResponse("/settings", 303)
    if existing is None:
        user = User()
        db.add(user)
        db.flush()
        existing = AuthIdentity(user_id=user.id, provider=provider, subject=subject)
        db.add(existing)
        db.flush()
    response = RedirectResponse("/", 303)
    old = request.cookies.get(SESSION_COOKIE)
    if old:
        db.execute(delete(WebSession).where(WebSession.id == digest(old)))
    issue_session(db, existing, response)
    db.commit()
    response.delete_cookie(FLOW_COOKIE)
    return response


@router.get("/session", response_model=SessionView)
def current(db: Db, session: Workspace):
    linked = db.scalars(
        select(AuthIdentity.provider)
        .where(AuthIdentity.user_id == session.user_id)
        .order_by(AuthIdentity.provider)
    )
    return SessionView(
        user_id=session.user_id,
        csrf_token=session.csrf_token,
        current_provider=session.identity.provider,
        providers=list(linked),
    )


@router.post("/auth/link/{provider}", response_model=RedirectTarget)
def link(provider: Provider, db: Db, session: Workspace):
    if db.scalar(
        select(AuthIdentity.id).where(
            AuthIdentity.user_id == session.user_id, AuthIdentity.provider == provider
        )
    ):
        raise HTTPException(409, "This sign-in method is already linked.")
    state, flow = new_flow(
        db, session.identity.provider, "reauth", session=session, next_provider=provider
    )
    try:
        url = providers.authorization(flow, state)
    except providers.ProviderError as exc:
        raise HTTPException(503, "Sign-in is unavailable. Try again.") from exc
    db.commit()
    return RedirectTarget(url=url)


@router.delete("/auth/identities/{provider}", status_code=204)
def unlink(provider: Provider, db: Db, session: Workspace):
    owner_lock(db, session.user_id)
    identities = list(
        db.scalars(select(AuthIdentity).where(AuthIdentity.user_id == session.user_id))
    )
    if len(identities) <= 1:
        raise HTTPException(409, "Keep at least one sign-in method.")
    identity = next((i for i in identities if i.provider == provider), None)
    if identity is None:
        raise HTTPException(404, "Sign-in method not found.")
    if identity.id == session.identity_id:
        # Removing it would cascade to this session and sign the user out without warning.
        raise HTTPException(409, "Sign in with another method before removing this one.")
    db.delete(identity)
    db.commit()
    return Response(status_code=204)


@router.post("/auth/signout", status_code=204)
def signout(db: Db, session: Workspace):
    db.delete(session)
    db.commit()
    response = Response(status_code=204)
    response.delete_cookie(SESSION_COOKIE)
    return response


@router.delete("/account", status_code=204)
def delete_account(db: Db, session: Workspace):
    user = owner_lock(db, session.user_id)
    if user is not None:
        revoke_owned_connection(db, user.id)
        db.delete(user)
    db.commit()
    response = Response(status_code=204)
    response.delete_cookie(SESSION_COOKIE)
    return response
