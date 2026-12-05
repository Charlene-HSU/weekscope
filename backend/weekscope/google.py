"""Read-only operations using the current workspace's Google data grant."""

import json
from datetime import date, datetime
from urllib.parse import quote

import httpx
from cryptography.fernet import Fernet, InvalidToken, MultiFernet
from pydantic import ValidationError

from .config import get_config
from .data_models import GoogleConnection
from .providers import GOOGLE_TOKEN, ProviderError
from .scheduler import Slot

CALENDAR = "https://www.googleapis.com/calendar/v3"
TASKS = "https://tasks.googleapis.com/tasks/v1"


class GrantExpired(ProviderError):
    pass


def cipher():
    try:
        return MultiFernet(
            [Fernet(k.strip()) for k in get_config().token_encryption_keys.split(",")]
        )
    except (ValueError, TypeError) as exc:
        raise ProviderError() from exc


def protect(conn: GoogleConnection, token: str):
    return cipher().encrypt(json.dumps([str(conn.user_id), str(conn.id), token]).encode())


def unprotect(conn: GoogleConnection) -> str:
    try:
        owner, identifier, token = json.loads(cipher().decrypt(conn.encrypted_token or b""))
        if owner != str(conn.user_id) or identifier != str(conn.id) or not token:
            raise ProviderError()
        return token
    except (InvalidToken, ValueError, TypeError) as exc:
        raise ProviderError() from exc


def refresh(conn: GoogleConnection):
    config = get_config()
    try:
        response = httpx.post(
            GOOGLE_TOKEN,
            timeout=12,
            data={
                "client_id": config.google_data_client_id,
                "client_secret": config.google_data_client_secret,
                "grant_type": "refresh_token",
                "refresh_token": unprotect(conn),
            },
        )
        if response.status_code == 400 and response.json().get("error") == "invalid_grant":
            raise GrantExpired()
        response.raise_for_status()
        data = response.json()
        if data.get("refresh_token"):
            conn.encrypted_token = protect(conn, data["refresh_token"])
        return data["access_token"]
    except (httpx.HTTPError, ValueError, TypeError, KeyError) as exc:
        raise ProviderError() from exc


def revoke(conn: GoogleConnection):
    if not conn.encrypted_token:
        return
    try:
        response = httpx.post(
            "https://oauth2.googleapis.com/revoke", timeout=12, data={"token": unprotect(conn)}
        )
        if response.status_code == 400 and response.json().get("error") == "invalid_token":
            return
        response.raise_for_status()
    except (httpx.HTTPError, ValueError) as exc:
        raise ProviderError() from exc


def pages(client: httpx.Client, url: str, **params):
    seen = set()
    while True:
        response = client.get(url, params=params)
        response.raise_for_status()
        body = response.json()
        yield from body.get("items", [])
        next_page = body.get("nextPageToken")
        if not next_page:
            return
        if next_page in seen:
            raise ProviderError()
        seen.add(next_page)
        params["pageToken"] = next_page


def client(access_token: str):
    return httpx.Client(headers={"Authorization": "Bearer " + access_token}, timeout=15)


def calendars(api: httpx.Client):
    return [
        {
            "id": c["id"],
            "name": c.get("summaryOverride") or c["summary"],
            "primary": bool(c.get("primary")),
        }
        for c in pages(api, CALENDAR + "/users/me/calendarList", maxResults=250)
    ]


def read_tasks(api: httpx.Client):
    rows = {}
    for task_list in pages(api, TASKS + "/users/@me/lists", maxResults=100):
        list_id = task_list["id"]
        url = f"{TASKS}/lists/{quote(list_id, safe='')}/tasks"
        for item in pages(
            api,
            url,
            maxResults=100,
            showCompleted="false",
            showHidden="false",
            showDeleted="false",
            showAssigned="true",
        ):
            if item.get("status") == "completed" or item.get("deleted") or item.get("hidden"):
                continue
            due = date.fromisoformat(item["due"][:10]) if item.get("due") else None
            rows[(list_id, item["id"])] = (item.get("title", ""), due)
    return rows


def read_busy(api: httpx.Client, selection: list[str], start: datetime, end: datetime):
    slots = []
    for offset in range(0, len(selection), 50):
        group = selection[offset : offset + 50]
        response = api.post(
            CALENDAR + "/freeBusy",
            json={
                "timeMin": start.isoformat(),
                "timeMax": end.isoformat(),
                "items": [{"id": i} for i in group],
            },
        )
        response.raise_for_status()
        result = response.json()
        for calendar_id in group:
            entry = result["calendars"][calendar_id]
            if entry.get("errors"):
                raise ProviderError()
            slots.extend(Slot.model_validate(b).model_dump(mode="json") for b in entry["busy"])
    return slots


# Narrow the errors handled by the import transaction to provider/response failures.
READ_ERRORS = (ProviderError, httpx.HTTPError, ValueError, KeyError, TypeError, ValidationError)
