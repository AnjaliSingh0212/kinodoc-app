"""Phase 13: Store citizen assistant sessions in PostgreSQL.

Revision ID: d7f3c918e2b4
Revises: c4d9a2e17b02
Create Date: 2026-12-03 19:45:00.000000
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "d7f3c918e2b4"
down_revision = "c4d9a2e17b02"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "assistant_sessions",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "citizen_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("citizens.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("conversation_id", sa.String(length=128), nullable=False),
        sa.Column("title", sa.String(length=120), nullable=False),
        sa.Column("language", sa.String(length=8), nullable=False),
        sa.Column(
            "turns_json",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'[]'::jsonb"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.UniqueConstraint(
            "citizen_id",
            "conversation_id",
            name="uq_assistant_sessions_citizen_conv",
        ),
    )
    op.create_index(
        "ix_assistant_sessions_citizen_updated",
        "assistant_sessions",
        ["citizen_id", "updated_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_assistant_sessions_citizen_updated", table_name="assistant_sessions")
    op.drop_table("assistant_sessions")
