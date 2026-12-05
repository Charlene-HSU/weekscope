"""Create workspace-owned Google connections, calendar windows and tasks."""

import sqlalchemy as sa

from alembic import op

revision = "0002_data"
down_revision = "0001_accounts"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "google_connections",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("subject", sa.String(255), nullable=False),
        sa.Column("active", sa.Boolean(), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("encrypted_token", sa.LargeBinary()),
        sa.Column("calendars", sa.JSON(), nullable=False),
        sa.Column("selected_calendar_ids", sa.JSON(), nullable=False),
        sa.Column("last_successful_sync", sa.DateTime(timezone=True)),
        sa.UniqueConstraint("user_id", "id"),
        sa.UniqueConstraint("user_id", "subject"),
    )
    op.create_index(
        "uq_google_active_user",
        "google_connections",
        ["user_id"],
        unique=True,
        postgresql_where=sa.text("active"),
    )
    op.create_table(
        "calendar_windows",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("connection_id", sa.Uuid(), nullable=False),
        sa.Column("start", sa.DateTime(timezone=True), nullable=False),
        sa.Column("end", sa.DateTime(timezone=True), nullable=False),
        sa.Column("busy", sa.JSON(), nullable=False),
        sa.ForeignKeyConstraint(
            ["user_id", "connection_id"],
            ["google_connections.user_id", "google_connections.id"],
            ondelete="CASCADE",
        ),
        sa.UniqueConstraint("user_id", "connection_id", "start", "end"),
        sa.CheckConstraint('"end" > start', name="positive_calendar_window"),
    )
    op.create_table(
        "tasks",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("connection_id", sa.Uuid()),
        sa.Column("list_id", sa.Text()),
        sa.Column("source_task_id", sa.Text()),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("scheduled_date", sa.Date()),
        sa.Column("deadline", sa.DateTime(timezone=True)),
        sa.Column("remaining_minutes", sa.Integer()),
        sa.Column("active", sa.Boolean(), nullable=False),
        sa.ForeignKeyConstraint(
            ["user_id", "connection_id"],
            ["google_connections.user_id", "google_connections.id"],
            ondelete="CASCADE",
        ),
        sa.UniqueConstraint("user_id", "connection_id", "list_id", "source_task_id"),
        sa.CheckConstraint(
            "(connection_id IS NULL AND list_id IS NULL AND source_task_id IS NULL) OR "
            "(connection_id IS NOT NULL AND list_id IS NOT NULL AND source_task_id IS NOT NULL)",
            name="task_source_key",
        ),
        sa.CheckConstraint("remaining_minutes >= 0", name="nonnegative_remaining_minutes"),
    )
    op.create_index("ix_tasks_user_id", "tasks", ["user_id"])


def downgrade() -> None:
    op.drop_table("tasks")
    op.drop_table("calendar_windows")
    op.drop_table("google_connections")
