from collections.abc import Iterator
from functools import lru_cache

from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import DeclarativeBase, Session

from .config import get_config


class Base(DeclarativeBase):
    pass


@lru_cache
def engine() -> Engine:
    return create_engine(
        get_config().database_url,
        pool_pre_ping=True,
        connect_args={"connect_timeout": 5, "client_encoding": "utf8"},
        hide_parameters=True,
    )


def get_db() -> Iterator[Session]:
    with Session(engine(), expire_on_commit=False) as db:
        yield db
