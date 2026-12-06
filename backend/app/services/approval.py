from __future__ import annotations

from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.integrations.n8n import dispatch_workflow_event
from app.models import (
    Application,
    ApplicationDocument,
    ApplicationStatusHistory,
    AuditLog,
    Citizen,
    CitizenProfile,
    Document,
    Notification,
    Service,
)
from app.services.applications import apply_status_transition
from app.services.certificate_issuer import issue_official_certificate_to_vault


async def apply_approval_stamps(
    db: AsyncSession,
    *,
    app_row: Application,
    service: Service | None,
    actor_user_id: UUID,
    actor_role: str,
    officer_id: UUID | None,
    badge_code: str,
    remarks: str,
    auto_approved: bool = False,
) -> Document | None:
    """Approve application, stamp verified facts/docs, mint Vault certificate, and log audit."""
    prev = apply_status_transition(app_row, target_status="Approved")
    decided_ts = datetime.now(UTC)
    app_row.decided_at = decided_ts
    if officer_id is not None:
        app_row.decided_by_officer_id = officer_id
    app_row.decision_remarks = remarks

    profile = await db.scalar(
        select(CitizenProfile).where(CitizenProfile.citizen_id == app_row.citizen_id)
    )
    if profile is not None:
        verified = dict(profile.verified_facts_json or {})
        form_payload = dict(app_row.form_data_json or {})
        for key in (
            "full_name",
            "date_of_birth",
            "gender",
            "annual_income_inr",
            "state",
            "district",
            "address_line",
            "pincode",
            "residency_years",
        ):
            val = form_payload.get(key)
            if val is None or val == "":
                val = getattr(profile, key, None)
                if hasattr(val, "isoformat"):
                    val = val.isoformat()
                elif key == "annual_income_inr" and val is not None:
                    val = float(val)
            if val not in (None, ""):
                verified[key] = {
                    "value": val,
                    "verified_by_application_id": str(app_row.id),
                    "reference_number": app_row.reference_number,
                    "verified_at": decided_ts.isoformat(),
                    "officer_badge": badge_code,
                }
        profile.verified_facts_json = verified

    links = (
        await db.scalars(
            select(ApplicationDocument).where(ApplicationDocument.application_id == app_row.id)
        )
    ).all()
    attached_doc_ids = [link.document_id for link in links]
    if attached_doc_ids:
        attached_docs = (
            await db.scalars(select(Document).where(Document.id.in_(attached_doc_ids)))
        ).all()
        for doc in attached_docs:
            doc.verified_by_application_id = app_row.id
            doc.verified_at = decided_ts

    issued_doc = await issue_official_certificate_to_vault(
        db,
        app_row=app_row,
        service=service,
        officer_badge=badge_code,
        decided_at=decided_ts,
    )

    citizen = await db.scalar(select(Citizen).where(Citizen.id == app_row.citizen_id))
    db.add(
        ApplicationStatusHistory(
            application_id=app_row.id,
            from_status=prev,
            to_status="Approved",
            actor_id=actor_user_id,
            note=remarks,
        )
    )
    if citizen is not None:
        cert_note = (
            f" Digital certificate saved to your Locker ({issued_doc.custom_label})."
            if issued_doc is not None
            else ""
        )
        db.add(
            Notification(
                user_id=citizen.user_id,
                title=f"Application {app_row.reference_number} Approved",
                message=f"{remarks}{cert_note}",
                type="application_decision",
                reference_id=app_row.reference_number,
            )
        )

    audit_action = "system.auto_approved" if auto_approved else "officer.decision_approved"
    db.add(
        AuditLog(
            actor_id=actor_user_id,
            actor_role=actor_role,
            action=audit_action,
            resource_type="application",
            resource_id=str(app_row.id),
            metadata_json={
                "reference_number": app_row.reference_number,
                "decision": "Approved",
                "remarks": remarks,
                "officer_badge": badge_code,
                "issued_document_id": str(issued_doc.id) if issued_doc else None,
            },
        )
    )

    await dispatch_workflow_event(
        db,
        event_type="application.approved",
        application_id=app_row.id,
        idempotency_key=f"application.approved:{app_row.id}",
        payload={
            "reference_number": app_row.reference_number,
            "status": app_row.status,
            "decision": "Approved",
            "issued_document_id": str(issued_doc.id) if issued_doc else None,
        },
    )
    return issued_doc
