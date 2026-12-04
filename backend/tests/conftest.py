"""Use a new PostgreSQL schema for each run, with the real migrations and routes."""

import os
from uuid import uuid4

import pytest
from alembic.config import Config
from fastapi.responses import Response
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from alembic import command
from weekscope.config import get_config
from weekscope.db import engine
from weekscope.main import app
from weekscope.models import AuthIdentity, User
from weekscope.security import SESSION_COOKIE, issue_session


@pytest.fixture(scope="session")
def database():
    raw = os.getenv("TEST_DATABASE_URL")
    if not raw:
        pytest.skip("Set TEST_DATABASE_URL to run PostgreSQL integration tests.")
    url = make_url(raw)
    schema = "test_" + uuid4().hex
    admin = create_engine(url)
    with admin.begin() as con:
        con.execute(text(f'CREATE SCHEMA "{schema}"'))
    with pytest.MonkeyPatch.context() as patch:
        patch.setenv(
            "DATABASE_URL",
            url.update_query_dict({"options": f"-csearch_path={schema}"}).render_as_string(
                hide_password=False
            ),
        )
        patch.setenv("PUBLIC_ORIGIN", "http://localhost:8000")
        for name in (
            "GOOGLE_CLIENT_ID",
            "GOOGLE_CLIENT_SECRET",
            "GITHUB_CLIENT_ID",
            "GITHUB_CLIENT_SECRET",
            "GOOGLE_DATA_CLIENT_ID",
            "GOOGLE_DATA_CLIENT_SECRET",
        ):
            patch.setenv(name, "fictional-" + name.lower())
        from cryptography.fernet import Fernet

        patch.setenv("TOKEN_ENCRYPTION_KEYS", Fernet.generate_key().decode())
        get_config.cache_clear()
        engine.cache_clear()
        try:
            command.upgrade(Config("alembic.ini"), "head")
            yield engine()
        finally:
            engine().dispose()
            engine.cache_clear()
            get_config.cache_clear()
            with admin.begin() as con:
                con.execute(text(f'DROP SCHEMA "{schema}" CASCADE'))
            admin.dispose()


@pytest.fixture
def db(database):
    with Session(database, expire_on_commit=False) as session:
        yield session


@pytest.fixture
def client(database):
    with TestClient(app, base_url="http://localhost:8000", follow_redirects=False) as result:
        yield result


@pytest.fixture
def authenticated(db):
    clients = []

    def create(timezone="UTC"):
        user = User(timezone=timezone)
        db.add(user)
        db.flush()
        identity = AuthIdentity(provider="github", subject=str(uuid4().int), user_id=user.id)
        db.add(identity)
        db.flush()
        response = Response()
        session = issue_session(db, identity, response)
        db.commit()
        client = TestClient(app, base_url="http://localhost:8000", follow_redirects=False)
        client.headers["X-CSRF-Token"] = session.csrf_token
        from http.cookies import SimpleCookie

        jar = SimpleCookie()
        jar.load(response.headers["set-cookie"])
        client.cookies.set(
            SESSION_COOKIE, jar[SESSION_COOKIE].value, domain="localhost.local", path="/"
        )
        clients.append(client)
        return client, user

    yield create
    for client in clients:
        client.close()
