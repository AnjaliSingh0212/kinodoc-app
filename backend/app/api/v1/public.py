from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.db.session import get_db
from app.models import Application, CitizenProfile, Document, Service

router = APIRouter(prefix="/public", tags=["Public Verification"])


class PublicVerificationResponse(BaseModel):
    reference_number: str
    verified: bool
    status: str
    service_name: str
    department: str
    citizen_initials: str
    issued_at: str | None = None
    expires_at: str | None = None
    issued_document_sha256: str | None = None
    disclaimer: str = (
        "Synthetic demonstration verification endpoint. Shows non-sensitive authenticity "
        "metadata only; no personal identifiers are disclosed."
    )


def _mask_name(raw_name: str | None) -> str:
    parts = [p for p in (raw_name or "").strip().split() if p]
    if not parts:
        return "Verified Holder"
    return " ".join(f"{p[0].upper()}{'*' * max(2, len(p) - 1)}" for p in parts)


@router.get("/verify/{reference_number}", response_model=PublicVerificationResponse)
async def verify_reference_public(
    reference_number: str,
    db: AsyncSession = Depends(get_db),
) -> PublicVerificationResponse:
    ref = reference_number.strip().upper()
    app_row = await db.scalar(select(Application).where(Application.reference_number == ref))
    if app_row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Application or certificate reference not found.",
        )

    svc = await db.scalar(select(Service).where(Service.id == app_row.service_id))
    profile = await db.scalar(
        select(CitizenProfile).where(CitizenProfile.citizen_id == app_row.citizen_id)
    )
    holder_name = (app_row.form_data_json or {}).get("full_name") or (
        profile.full_name if profile else None
    )

    issued_at = app_row.decided_at.isoformat() if app_row.decided_at else None
    expires_at: str | None = None
    sha256_val: str | None = None
    if app_row.issued_document_id is not None:
        doc = await db.scalar(
            select(Document)
            .options(selectinload(Document.extraction))
            .where(Document.id == app_row.issued_document_id)
        )
        if doc is not None:
            sha256_val = doc.sha256_hash
            if doc.extraction is not None:
                norm = doc.extraction.normalized_data_json or {}
                issued_at = str(norm.get("issue_date") or issued_at or "") or None
                expires_at = str(norm.get("expiry_date") or "") or None

    return PublicVerificationResponse(
        reference_number=app_row.reference_number,
        verified=app_row.status == "Approved",
        status=app_row.status,
        service_name=svc.name if svc else "Government Service",
        department=svc.department if svc else "Civic Administration",
        citizen_initials=_mask_name(str(holder_name) if holder_name else None),
        issued_at=issued_at,
        expires_at=expires_at,
        issued_document_sha256=sha256_val,
    )
