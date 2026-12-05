import pytest


@pytest.mark.parametrize("method", ["GET", "HEAD", "POST", "PATCH", "DELETE", "OPTIONS"])
def test_unknown_api_routes_return_404(client, method):
    assert client.request(method, "/api/unknown/example").status_code == 404


def test_known_path_with_wrong_method_returns_405(client):
    assert client.get("/api/simulations").status_code == 405


def test_concurrent_task_update_does_not_mix_snapshot_inputs(authenticated, database, monkeypatch):
    from sqlalchemy import update
    from sqlalchemy.orm import Session

    from weekscope import schedules
    from weekscope.data_models import Task

    client, user = authenticated()
    task = client.post(
        "/api/tasks", json={"title": "Fictional plan", "remaining_minutes": 75}
    ).json()
    read_coverage = schedules.availability

    def update_after_calendar_read(db, user_id, start, end):
        coverage = read_coverage(db, user_id, start, end)
        with Session(database) as writer:
            writer.execute(update(Task).where(Task.user_id == user.id).values(remaining_minutes=30))
            writer.commit()
        return coverage

    monkeypatch.setattr(schedules, "availability", update_after_calendar_read)
    snapshot = client.post("/api/schedules", json={}).json()
    assert snapshot["tasks"][0]["estimate_minutes"] == 75
    assert client.get("/api/tasks/" + task["id"]).json()["remaining_minutes"] == 30
