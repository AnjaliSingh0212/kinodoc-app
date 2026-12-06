"""Phase 12: Add PostgreSQL TTL cache table for Olostep official source lookups.

Revision ID: c4d9a2e17b02
Revises: b2c8e1f49a01
Create Date: 2026-12-03 19:35:00.000000
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "c4d9a2e17b02"
down_revision = "b2c8e1f49a01"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "olostep_cache",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("cache_key", sa.String(length=256), nullable=False),
        sa.Column("kind", sa.String(length=24), nullable=False),
        sa.Column("target", sa.Text(), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column(
            "sources_json",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'[]'::jsonb"),
            nullable=False,
        ),
        sa.Column(
            "fetched_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("cache_key"),
    )
    op.create_index("ix_olostep_cache_expires", "olostep_cache", ["expires_at"])


def downgrade() -> None:
    op.drop_index("ix_olostep_cache_expires", table_name="olostep_cache")
    op.drop_table("olostep_cache")
