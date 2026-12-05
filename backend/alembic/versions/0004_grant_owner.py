"""A Google data grant can serve one active workspace per OAuth project."""

import sqlalchemy as sa

from alembic import op

revision = "0004_grant_owner"
down_revision = "0003_snapshots"
branch_labels = None
depends_on = None


def upgrade():
    op.create_index(
        "uq_google_active_subject",
        "google_connections",
        ["subject"],
        unique=True,
        postgresql_where=sa.text("active"),
    )


def downgrade():
    op.drop_index("uq_google_active_subject", table_name="google_connections")
