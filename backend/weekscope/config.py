"""Environment-specific configuration. Secrets are never included in the object repr."""

import os
from dataclasses import dataclass
from functools import lru_cache
from urllib.parse import urlsplit


@dataclass(frozen=True, repr=False)
class Config:
    public_origin: str
    database_url: str
    google_client_id: str
    google_client_secret: str
    github_client_id: str
    github_client_secret: str
    google_data_client_id: str
    google_data_client_secret: str
    token_encryption_keys: str

    @property
    def secure_cookies(self) -> bool:
        return self.public_origin.startswith("https://")


@lru_cache
def get_config() -> Config:
    origin = os.getenv("PUBLIC_ORIGIN", "http://localhost:8000").rstrip("/")
    parsed = urlsplit(origin)
    loopback = parsed.hostname in {"localhost", "127.0.0.1", "::1"}
    if (
        not parsed.hostname
        or parsed.username is not None
        or parsed.password is not None
        or parsed.query
        or parsed.fragment
        or parsed.path
        or not (parsed.scheme == "https" or (parsed.scheme == "http" and loopback))
    ):
        raise ValueError("PUBLIC_ORIGIN must be an HTTPS origin or local loopback HTTP origin.")
    database_url = os.getenv("DATABASE_URL", "postgresql+psycopg://localhost/weekscope")
    if database_url.startswith("postgresql://"):
        database_url = database_url.replace("postgresql://", "postgresql+psycopg://", 1)
    if not database_url.startswith("postgresql+psycopg://"):
        raise ValueError("DATABASE_URL must use PostgreSQL.")
    return Config(
        public_origin=origin,
        database_url=database_url,
        google_client_id=os.getenv("GOOGLE_CLIENT_ID", ""),
        google_client_secret=os.getenv("GOOGLE_CLIENT_SECRET", ""),
        github_client_id=os.getenv("GITHUB_CLIENT_ID", ""),
        github_client_secret=os.getenv("GITHUB_CLIENT_SECRET", ""),
        google_data_client_id=os.getenv("GOOGLE_DATA_CLIENT_ID", ""),
        google_data_client_secret=os.getenv("GOOGLE_DATA_CLIENT_SECRET", ""),
        token_encryption_keys=os.getenv("TOKEN_ENCRYPTION_KEYS", ""),
    )
