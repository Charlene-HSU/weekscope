from sqlalchemy import create_engine, pool

from alembic import context
from weekscope import data_models, models, schedule_models  # noqa: F401
from weekscope.config import get_config
from weekscope.db import Base

metadata = Base.metadata


def run_migrations_offline() -> None:
    context.configure(url=get_config().database_url, target_metadata=metadata, literal_binds=True)
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    db = create_engine(get_config().database_url, poolclass=pool.NullPool, hide_parameters=True)
    with db.connect() as connection:
        context.configure(connection=connection, target_metadata=metadata)
        with context.begin_transaction():
            context.run_migrations()
    db.dispose()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
