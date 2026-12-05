from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from weekscope import providers
from weekscope.config import get_config
from weekscope.main import app
from weekscope.models import AuthIdentity
from weekscope.security import SESSION_COOKIE


def state(url):
    return parse_qs(urlsplit(url).query)["state"][0]


def signin(client, provider, code):
    start = client.get(f"/api/auth/{provider}/start")
    assert start.status_code == 303
    query = parse_qs(urlsplit(start.headers["location"]).query)
    assert query["code_challenge_method"] == ["S256"]
    if provider == "google":
        assert query["scope"] == ["openid"]
    path = f"/api/auth/{provider}/callback"
    args = {"code": code, "state": query["state"][0]}
    return client.get(path, params=args), path, args


def csrf(client):
    data = client.get("/api/session").json()
    client.headers["X-CSRF-Token"] = data["csrf_token"]
    return data


@pytest.fixture
def fictional_provider(monkeypatch):
    # The public profile has a numeric ID, a mutable handle and no public email.
    private = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    keys = SimpleNamespace(
        get_signing_key_from_jwt=lambda token: SimpleNamespace(key=private.public_key())
    )
    monkeypatch.setattr(providers, "signing_keys", lambda: keys)
    uid = uuid4().int

    def exchange(flow, code):
        now = datetime.now(UTC)
        claims = {
            "iss": "https://accounts.google.com",
            "aud": get_config().google_client_id,
            "sub": code,
            "email": "fictional@example.invalid",
            "nonce": flow.nonce,
            "auth_time": int(now.timestamp()),
            "iat": now,
            "exp": now + timedelta(minutes=5),
        }
        return {
            "access_token": "public-profile",
            "id_token": jwt.encode(claims, private, algorithm="RS256"),
        }

    monkeypatch.setattr(providers, "exchange", exchange)

    def github(url, **kwargs):
        assert url == "https://api.github.com/user"
        return httpx.Response(
            200,
            request=httpx.Request("GET", url),
            json={"id": uid, "login": str(uuid4()), "email": None},
        )

    monkeypatch.setattr(providers.httpx, "get", github)
    return str(uid)


def test_signin_link_restart_cancellation_and_signout(client, fictional_provider, database):
    assert client.get("/api/settings").status_code == 401
    google_subject = str(uuid4())
    with TestClient(app, base_url="http://localhost:8000", follow_redirects=False) as other:
        assert signin(other, "google", google_subject)[0].headers["location"] == "/"
        other_id = csrf(other)["user_id"]
        response, path, args = signin(client, "github", "code")
        assert response.headers["location"] == "/"
        info = csrf(client)
        assert info["providers"] == ["github"] and info["user_id"] != other_id
        assert client.get(path, params=args).headers["location"].endswith("expired_flow")
        assert client.delete("/api/auth/identities/github").status_code == 409
        assert (
            client.put(
                "/api/settings", json={"timezone": "Asia/Taipei", "working_hours": []}
            ).status_code
            == 200
        )
        assert other.get("/api/settings").json()["timezone"] == "UTC"
        database.dispose()
        assert client.get("/api/settings").json() == {
            "timezone": "Asia/Taipei",
            "working_hours": [],
        }

        def link_to(subject):
            first = client.post("/api/auth/link/google").json()["url"]
            second = client.get(
                "/api/auth/github/callback", params={"state": state(first), "code": "fresh"}
            )
            return client.get(
                "/api/auth/google/callback",
                params={"state": state(second.headers["location"]), "code": subject},
            )

        assert (
            link_to(google_subject)
            .headers["location"]
            .endswith("auth_error=identity_in_use&provider=google")
        )
        assert csrf(other)["providers"] == ["google"] and csrf(client)["providers"] == ["github"]
        free = str(uuid4())
        assert link_to(free).headers["location"] == "/settings"
        assert csrf(client)["providers"] == ["github", "google"]
        old = client.cookies.get(SESSION_COOKIE)
        assert client.post("/api/auth/signout").status_code == 204
        with TestClient(app, cookies={SESSION_COOKIE: old}) as expired:
            assert expired.get("/api/settings").status_code == 401
        signin(client, "google", free)
        assert csrf(client)["user_id"] == info["user_id"]
        assert client.get("/api/settings").json()["timezone"] == "Asia/Taipei"
        assert client.delete("/api/auth/identities/google").status_code == 409
        assert csrf(client)["providers"] == ["github", "google"]
        assert client.delete("/api/auth/identities/github").status_code == 204
        assert csrf(client)["providers"] == ["google"]

    start = client.get("/api/auth/google/start")
    callback_state = state(start.headers["location"])
    assert (
        client.get(
            "/api/auth/google/callback", params={"state": callback_state, "error": "access_denied"}
        )
        .headers["location"]
        .endswith("cancelled")
    )
    assert (
        client.get("/api/auth/google/callback", params={"state": callback_state, "code": "unused"})
        .headers["location"]
        .endswith("expired_flow")
    )


def test_single_identity_for_concurrent_first_logins(db, fictional_provider):
    def enter(_):
        with TestClient(app, base_url="http://localhost:8000", follow_redirects=False) as browser:
            assert signin(browser, "github", "code")[0].headers["location"] == "/"
            return csrf(browser)["user_id"]

    with ThreadPoolExecutor(2) as pool:
        first, second = pool.map(enter, range(2))
    assert first == second
    assert (
        db.scalar(
            select(func.count())
            .select_from(AuthIdentity)
            .where(AuthIdentity.subject == fictional_provider, AuthIdentity.provider == "github")
        )
        == 1
    )


def test_session_binding_and_settings_validation(authenticated):
    first, _ = authenticated()
    second, _ = authenticated()
    raw = state(first.post("/api/auth/link/google").json()["url"])
    assert (
        second.get("/api/auth/github/callback", params={"state": raw, "code": "unused"})
        .headers["location"]
        .endswith("expired_flow")
    )
    invalid = {"timezone": "Moon/Sea", "working_hours": []}
    assert first.put("/api/settings", json=invalid).status_code == 422
    assert (
        first.put("/api/settings", json=invalid, headers={"X-CSRF-Token": "missing"}).status_code
        == 403
    )


def test_oidc_validates_signature_issuer_audience_nonce_and_expiry(monkeypatch):
    private = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    wrong = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    monkeypatch.setattr(
        providers,
        "signing_keys",
        lambda: SimpleNamespace(
            get_signing_key_from_jwt=lambda token: SimpleNamespace(key=private.public_key())
        ),
    )
    now = datetime.now(UTC)
    claims = {
        "sub": "fiction",
        "iss": "accounts.google.com",
        "aud": "test",
        "exp": now + timedelta(minutes=3),
        "iat": now,
        "nonce": "nonce",
    }

    def token(changes, key=private):
        return jwt.encode({**claims, **changes}, key, algorithm="RS256")

    assert providers.google_subject(token({}), "test", "nonce") == "fiction"
    for invalid in [
        token({}, wrong),
        token({"iss": "other"}),
        token({"aud": "another"}),
        token({"exp": now - timedelta(seconds=1)}),
        token({"nonce": "expired"}),
    ]:
        with pytest.raises(providers.ProviderError):
            providers.google_subject(invalid, "test", "nonce")


def test_google_reauth_checks_signed_authentication_time(monkeypatch):
    private = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    monkeypatch.setattr(
        providers,
        "signing_keys",
        lambda: SimpleNamespace(
            get_signing_key_from_jwt=lambda token: SimpleNamespace(key=private.public_key())
        ),
    )
    now = datetime.now(UTC)
    claims = {
        "iss": "accounts.google.com",
        "sub": "fiction",
        "aud": "client",
        "iat": now,
        "nonce": "fresh",
        "exp": now + timedelta(minutes=5),
    }

    def verify(extra):
        return providers.google_subject(
            jwt.encode({**claims, **extra}, private, algorithm="RS256"),
            "client",
            "fresh",
            require_recent=True,
        )

    assert verify({"auth_time": int(now.timestamp())}) == "fiction"
    with pytest.raises(providers.MissingAuthenticationTime):
        verify({})
    with pytest.raises(providers.RecentSignInRequired):
        verify({"auth_time": int(now.timestamp()) - 700})


def test_matching_public_emails_remain_separate_during_google_initiated_link(
    client, database, fictional_provider, monkeypatch
):
    # Both public profiles carry the same address. Only provider subjects identify an account.
    def matching_email(url, **kwargs):
        return httpx.Response(
            200,
            request=httpx.Request("GET", url),
            json={
                "id": int(fictional_provider),
                "login": "renamed-account",
                "email": "fictional@example.invalid",
            },
        )

    monkeypatch.setattr(providers.httpx, "get", matching_email)
    google_id = str(uuid4())
    signin(client, "google", google_id)
    linked = csrf(client)
    with TestClient(app, base_url="http://localhost:8000", follow_redirects=False) as second:
        signin(second, "github", "code")
        assert csrf(second)["user_id"] != linked["user_id"]
    first = client.post("/api/auth/link/github").json()["url"]
    retry = client.get(
        "/api/auth/google/callback", params={"state": state(first), "code": google_id}
    )
    assert urlsplit(retry.headers["location"]).hostname == "github.com"
    conflict = client.get(
        "/api/auth/github/callback",
        params={"state": state(retry.headers["location"]), "code": "fresh"},
    )
    assert conflict.headers["location"].endswith("identity_in_use&provider=github")
    assert csrf(client)["providers"] == ["google"]
