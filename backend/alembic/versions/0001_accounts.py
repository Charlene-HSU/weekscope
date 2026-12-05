"""Create private workspaces, identities, shared sessions and single-use authorizations."""

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

from alembic import op

revision = "0001_accounts"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("timezone", sa.String(128), nullable=False),
        sa.Column("working_hours", JSONB(), nullable=False),
    )
    op.create_table(
        "auth_identities",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("provider", sa.String(16), nullable=False),
        sa.Column("subject", sa.String(255), nullable=False),
        sa.UniqueConstraint("provider", "subject", name="uq_identity_provider_subject"),
        sa.UniqueConstraint("user_id", "provider", name="uq_identity_user_provider"),
    )
    op.create_table(
        "web_sessions",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column(
            "user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column(
            "identity_id",
            sa.Uuid(),
            sa.ForeignKey("auth_identities.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("csrf_token", sa.String(64), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
    )
    for column in ["expires_at", "user_id", "identity_id"]:
        op.create_index(f"ix_web_sessions_{column}", "web_sessions", [column])
    op.create_table(
        "oauth_flows",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("provider", sa.String(16), nullable=False),
        sa.Column("purpose", sa.String(16), nullable=False),
        sa.Column(
            "session_id", sa.String(64), sa.ForeignKey("web_sessions.id", ondelete="CASCADE")
        ),
        sa.Column("browser_digest", sa.String(64)),
        sa.Column("next_provider", sa.String(16)),
        sa.Column("nonce", sa.String(64), nullable=False),
        sa.Column("verifier", sa.String(96), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
    )
    for column in ["expires_at", "session_id"]:
        op.create_index(f"ix_oauth_flows_{column}", "oauth_flows", [column])


def downgrade() -> None:
    for table in ["oauth_flows", "web_sessions", "auth_identities", "users"]:
        op.drop_table(table)
