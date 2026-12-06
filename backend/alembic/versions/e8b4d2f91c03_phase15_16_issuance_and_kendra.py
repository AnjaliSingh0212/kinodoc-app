"""Phase 15 & 16: Add certificate issuance, officer assignment, and Seva Kendra operator models.

Revision ID: e8b4d2f91c03
Revises: d7f3c918e2b4
Create Date: 2026-12-05 19:50:00.000000
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "e8b4d2f91c03"
down_revision = "d7f3c918e2b4"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "kendra_operators",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            unique=True,
            nullable=False,
        ),
        sa.Column("full_name", sa.String(length=200), nullable=False),
        sa.Column("centre_name", sa.String(length=200), nullable=False),
        sa.Column("csc_code", sa.String(length=64), unique=True, nullable=False),
        sa.Column("district", sa.String(length=100), nullable=False),
        sa.Column("state", sa.String(length=100), nullable=False),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
    )
    op.add_column(
        "applications",
        sa.Column(
            "assigned_officer_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("officers.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.add_column(
        "applications",
        sa.Column(
            "submitted_by_user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.add_column(
        "applications",
        sa.Column(
            "issued_document_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey(
                "documents.id",
                ondelete="SET NULL",
                name="fk_applications_issued_document",
            ),
            nullable=True,
        ),
    )
    op.add_column(
        "documents",
        sa.Column(
            "uploaded_by_user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.add_column(
        "consent_records",
        sa.Column(
            "operator_user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )


def downgrade() -> None:
    op.drop_column("consent_records", "operator_user_id")
    op.drop_column("documents", "uploaded_by_user_id")
    op.drop_column("applications", "issued_document_id")
    op.drop_column("applications", "submitted_by_user_id")
    op.drop_column("applications", "assigned_officer_id")
    op.drop_table("kendra_operators")
