from datetime import date, timedelta
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

import httpx
from sqlalchemy import select

from weekscope import google, providers
from weekscope.data_models import GoogleConnection, Task
from weekscope.models import User
from weekscope.schedule_models import ScheduleSnapshot


def test_private_schedule_stays_frozen(authenticated, db):
    client, user = authenticated("Asia/Taipei")
    other, _ = authenticated()
    # Future week with five hours due Friday. A later edit must not change the frozen result.
    week = date.today() + timedelta(weeks=3)
    monday = week - timedelta(days=week.weekday())
    fri = (monday + timedelta(days=4)).isoformat()
    wed = (monday + timedelta(days=2)).isoformat()
    thu = (monday + timedelta(days=3)).isoformat()
    assert (
        client.put(
            "/api/settings",
            json={
                "timezone": "Asia/Taipei",
                "working_hours": [
                    {"weekday": n, "start": "09:00", "end": end}
                    for n, end in ((2, "11:00"), (3, "11:00"), (4, "10:00"))
                ],
            },
        ).status_code
        == 200
    )
    task = client.post(
        "/api/tasks",
        json={
            "title": "Fictional proposal",
            "remaining_minutes": 300,
            "deadline": fri + "T12:00:00+08:00",
        },
    ).json()
    assert other.get("/api/tasks/" + task["id"]).status_code == 404
    assert other.patch("/api/tasks/" + task["id"], json={"remaining_minutes": 6}).status_code == 404
    baseline = client.post("/api/schedules", json={"week_start": str(monday)}).json()
    assert baseline["tasks"][0]["shortfall_minutes"] == 0
    assert baseline["tasks"][0]["slots"][0]["start"] == wed + "T01:00:00Z"
    assert (
        client.patch("/api/tasks/" + task["id"], json={"remaining_minutes": 40}).status_code == 200
    )
    change = {
        "snapshot_id": baseline["snapshot_id"],
        "change": {
            "kind": "unavailable",
            "start": thu + "T09:00:00+08:00",
            "end": thu + "T11:00:00+08:00",
        },
    }
    assert other.post("/api/simulations", json=change).status_code == 404
    result = client.post("/api/simulations", json=change).json()
    assert result["changes"][0]["shortfall_delta_minutes"] == 120
    assert result["changes"][0]["original_slots"] == baseline["tasks"][0]["slots"]
    assert client.post("/api/simulations", json=change).json() == result
    assert client.get("/api/tasks/" + task["id"]).json()["remaining_minutes"] == 40
    assert client.delete("/api/account").status_code == 204
    assert not db.scalar(select(ScheduleSnapshot).where(ScheduleSnapshot.user_id == user.id))
    assert not db.scalar(select(Task).where(Task.user_id == user.id))
    assert client.get("/api/session").status_code == 401


def test_google_grant_pages_sync_and_reconnection(authenticated, db, monkeypatch):
    client, user = authenticated()
    other, other_user = authenticated()
    davis = str(uuid4())
    revoked, reads = [], []
    failure = []

    def fixtures(req: httpx.Request):
        path, params = req.url.path, req.url.params
        reads.append((path, params.get("pageToken")))
        if path.endswith("/calendarList"):
            return httpx.Response(
                200,
                json={
                    "items": [{"id": "primary@fiction.invalid", "summary": "Work", "primary": True}]
                },
            )
        if path.endswith("/freeBusy"):
            entry = {"busy": [{"start": "2030-01-08T09:00:00Z", "end": "2030-01-08T10:00:00Z"}]}
            if "calendar" in failure:
                entry = {"errors": [{"reason": "notFound"}]}
            return httpx.Response(200, json={"calendars": {"primary@fiction.invalid": entry}})
        if path.endswith("/users/@me/lists"):
            return httpx.Response(
                200,
                json={"items": [{"id": "list-1"}], "nextPageToken": "lists-next"}
                if "pageToken" not in params
                else {"items": [{"id": "list-2"}]},
            )
        if path.endswith("/list-1/tasks"):
            if "pageToken" in params:
                if "tasks" in failure:
                    return httpx.Response(503)
                return httpx.Response(
                    200, json={"items": [{"id": "b", "title": "Fictional reading"}]}
                )
            return httpx.Response(
                200,
                json={
                    "items": [
                        {"id": "a", "title": "Fictional sketch", "due": "2030-01-10T00:00:00Z"}
                    ],
                    "nextPageToken": "tasks-next",
                },
            )
        return httpx.Response(200, json={})

    monkeypatch.setattr(
        google, "client", lambda access: httpx.Client(transport=httpx.MockTransport(fixtures))
    )
    monkeypatch.setattr(
        providers,
        "exchange",
        lambda flow, code: {
            "id_token": "mock",
            "access_token": "mock",
            "refresh_token": "fixture-grant",
            "scope": " ".join(providers.DATA_SCOPES),
        },
    )
    monkeypatch.setattr(providers, "google_subject", lambda token, aud, nonce: davis)
    monkeypatch.setattr(google, "refresh", lambda conn: google.unprotect(conn))
    monkeypatch.setattr(google, "revoke", lambda conn: revoked.append(conn.user_id))

    def connect(browser):
        target = browser.post("/api/connections/google/start").json()["url"]
        raw = parse_qs(urlsplit(target).query)["state"][0]
        assert (
            browser.get("/api/connections/google/callback", params={"state": raw, "code": "mock"})
            .headers["location"]
            .endswith("connected")
        )

    connect(client)
    main_grant = db.scalar(select(GoogleConnection).where(GoogleConnection.user_id == user.id))
    assert b"fixture-grant" not in main_grant.encrypted_token
    assert client.get("/api/session").json()["providers"] == ["github"]
    body = {"week_start": "2030-01-07"}
    sync = "/api/connections/google/sync"
    assert client.post("/api/schedules", json=body).json()["unknown"]
    assert client.post(sync, json=body).json()["status"] == "ready"
    tasks = client.get("/api/tasks").json()
    assert len(tasks) == 2
    task = next(t for t in tasks if t["scheduled_date"])
    assert task["scheduled_date"] == "2030-01-10" and task["deadline"] is None
    assert (
        client.patch(
            "/api/tasks/" + task["id"],
            json={"remaining_minutes": 50, "deadline": "2030-01-11T09:00:00Z"},
        ).status_code
        == 200
    )
    last = client.post(sync, json=body).json()["last_successful_sync"]
    assert (
        len(client.get("/api/tasks").json()) == 2
        and client.get("/api/tasks/" + task["id"]).json()["remaining_minutes"] == 50
    )
    assert client.post("/api/schedules", json=body).json()["busy"] == [
        {"start": "2030-01-08T09:00:00Z", "end": "2030-01-08T10:00:00Z"}
    ]
    for failure_type in ("tasks", "calendar"):
        failure[:] = [failure_type]
        status = client.post(sync, json=body).json()
        assert status["status"] == "incomplete" and status["last_successful_sync"] == last
        assert client.post("/api/schedules", json=body).json()["unknown"]
    failure.clear()
    target = other.post("/api/connections/google/start").json()["url"]
    raw = parse_qs(urlsplit(target).query)["state"][0]
    assert (
        other.get("/api/connections/google/callback", params={"state": raw, "code": "fixture"})
        .headers["location"]
        .endswith("in_use")
    )
    assert not other.get("/api/connections/google").json()["connected"]
    davis = str(uuid4())
    connect(other)
    assert other.post(sync, json=body).json()["status"] == "ready"
    davis = main_grant.subject
    assert client.delete("/api/connections/google").status_code == 204
    assert revoked == [user.id]
    assert client.get("/api/session").json()["providers"] == ["github"]
    assert other.post(sync, json=body).json()["status"] == "ready"
    assert other.get("/api/tasks/" + task["id"]).status_code == 404
    assert not client.get("/api/connections/google").json()["connected"]
    db.refresh(main_grant)
    assert main_grant.encrypted_token is None
    connect(client)
    assert client.post(sync, json=body).json()["status"] == "ready"
    assert client.get("/api/tasks/" + task["id"]).json()["remaining_minutes"] == 50
    assert client.delete("/api/account").status_code == 204
    assert revoked == [user.id, user.id]
    assert db.scalar(select(GoogleConnection).where(GoogleConnection.user_id == user.id)) is None
    assert db.get(User, other_user.id)
    assert ("/tasks/v1/lists/list-1/tasks", "tasks-next") in reads


def test_spa_health_and_private_api(client, tmp_path, monkeypatch):
    (tmp_path / "index.html").write_text("<title>Weekscope</title>")
    monkeypatch.setenv("FRONTEND_DIST", str(tmp_path))
    for route in ("/", "/settings", "/tasks"):
        assert client.get(route).text == "<title>Weekscope</title>"
    for route in ("/health/live", "/health/ready", "/api/openapi.json"):
        assert client.get(route).status_code == 200
    assert client.get("/api/missing").status_code == 404
    assert client.get("/assets/missing.js").status_code == 404
    assert client.get("/api/tasks").status_code == 401
    assert client.post("/api/schedules", json={}).status_code == 401
    assert client.get("/api/connections/google").status_code == 401


def test_account_deletion_retries_grant_revocation(authenticated, db, monkeypatch):
    client, user = authenticated()
    conn = GoogleConnection(id=uuid4(), user_id=user.id, subject=str(uuid4()))
    conn.encrypted_token = google.protect(conn, "fictional-grant")
    db.add(conn)
    db.commit()

    def temporary_outage(_):
        raise providers.ProviderError()

    monkeypatch.setattr(google, "revoke", temporary_outage)
    assert client.delete("/api/account").status_code == 503
    assert client.get("/api/session").status_code == 200
    assert client.get("/api/connections/google").json()["connected"]
    monkeypatch.setattr(google, "revoke", lambda conn: None)
    assert client.delete("/api/account").status_code == 204
    assert client.get("/api/session").status_code == 401
