from typing import Annotated
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy.orm import Session

from .db import get_db
from .models import WebSession
from .security import require_session

router = APIRouter(prefix="/api/settings", tags=["Settings"])
Clock = Annotated[str, Field(pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$")]


class Hours(BaseModel):
    weekday: int = Field(ge=0, le=6)
    start: Clock
    end: Clock

    @model_validator(mode="after")
    def ordered(self):
        if self.start >= self.end:
            raise ValueError("Use an end time later on the same day.")
        return self


class Preferences(BaseModel):
    timezone: str = Field(min_length=1, max_length=128)
    working_hours: list[Hours] = Field(max_length=168)

    @field_validator("timezone")
    @classmethod
    def known_zone(cls, value):
        try:
            ZoneInfo(value)
        except (ValueError, ZoneInfoNotFoundError) as exc:
            raise ValueError("Enter an IANA time zone.") from exc
        return value


@router.get("", response_model=Preferences)
def read(session: Annotated[WebSession, Depends(require_session)]):
    return session.user


@router.put("", response_model=Preferences)
def save(
    body: Preferences,
    session: Annotated[WebSession, Depends(require_session)],
    db: Annotated[Session, Depends(get_db)],
):
    session.user.timezone = body.timezone
    session.user.working_hours = [rule.model_dump() for rule in body.working_hours]
    db.commit()
    return body
