"""Store frozen, account-owned planning inputs."""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0003_snapshots"
down_revision = "0002_data"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "schedule_snapshots",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("inputs", postgresql.JSONB(), nullable=False),
    )
    op.create_index("ix_snapshots_owner_time", "schedule_snapshots", ["user_id", "created_at"])


def downgrade():
    op.drop_table("schedule_snapshots")
