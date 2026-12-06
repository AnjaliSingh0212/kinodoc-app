"""Phase 10: verify-once provenance columns and document custom labels/subtypes.

Revision ID: b2c8e1f49a01
Revises: 9458b6911884
Create Date: 2026-12-03 19:15:00.000000
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "b2c8e1f49a01"
down_revision = "9458b6911884"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "citizen_profiles",
        sa.Column(
            "verified_facts_json",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'{}'::jsonb"),
            nullable=False,
        ),
    )
    op.add_column(
        "documents",
        sa.Column("document_subtype", sa.String(length=80), nullable=True),
    )
    op.add_column(
        "documents",
        sa.Column("custom_label", sa.String(length=120), nullable=True),
    )
    op.add_column(
        "documents",
        sa.Column("verified_by_application_id", postgresql.UUID(as_uuid=True), nullable=True),
    )
    op.add_column(
        "documents",
        sa.Column("verified_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_foreign_key(
        "fk_documents_verified_application",
        "documents",
        "applications",
        ["verified_by_application_id"],
        ["id"],
        ondelete="SET NULL",
    )


def downgrade() -> None:
    op.drop_constraint("fk_documents_verified_application", "documents", type_="foreignkey")
    op.drop_column("documents", "verified_at")
    op.drop_column("documents", "verified_by_application_id")
    op.drop_column("documents", "custom_label")
    op.drop_column("documents", "document_subtype")
    op.drop_column("citizen_profiles", "verified_facts_json")
