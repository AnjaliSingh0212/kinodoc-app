from __future__ import annotations

from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.agents.officer_copilot import run_officer_copilot
from app.api.deps import require_officer
from app.api.v1.applications import serialize_application
from app.db.session import get_db
from app.integrations.n8n import dispatch_workflow_event, retry_failed_workflow_events
from app.models import (
    Application,
    ApplicationDocument,
    ApplicationStatusHistory,
    AuditLog,
    Citizen,
    CitizenProfile,
    Document,
    EligibilityResult,
    Notification,
    Officer,
    Service,
    User,
    WorkflowEventLog,
)
from app.schemas.application import (
    ApplicationListResponse,
    ApplicationSummary,
    AuditLogSummary,
    GreenLaneBatchResponse,
    OfficerCorrectionRequest,
    OfficerDashboardStats,
    OfficerDecisionRequest,
)
from app.services.applications import apply_status_transition
from app.services.approval import apply_approval_stamps
from app.services.storage import StorageError, get_storage_backend

router = APIRouter(prefix="/officer", tags=["Officer Portal"])


def _allowed_departments(officer: Officer) -> set[str] | None:
    depts = list((officer.permissions_json or {}).get("departments") or ["*"])
    if "*" in depts:
        return None
    return {str(d).strip().lower() for d in depts if str(d).strip()}


async def _allowed_service_ids(db: AsyncSession, officer: Officer) -> set[UUID] | None:
    allowed = _allowed_departments(officer)
    if allowed is None:
        return None
    svcs = (await db.scalars(select(Service))).all()
    return {s.id for s in svcs if s.department.strip().lower() in allowed}


async def _assert_officer_access(
    db: AsyncSession,
    officer: Officer,
    app_row: Application,
    *,
    require_perm: str | None = None,
) -> Service | None:
    perms = dict(officer.permissions_json or {})
    if require_perm and perms.get(require_perm) is False:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Officer permission '{require_perm}' is required for this action.",
        )
    svc = await db.scalar(select(Service).where(Service.id == app_row.service_id))
    allowed = _allowed_departments(officer)
    if allowed is not None and (svc is None or svc.department.strip().lower() not in allowed):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Application belongs to a department outside your jurisdiction.",
        )
    return svc


@router.get("/dashboard", response_model=OfficerDashboardStats)
async def get_officer_dashboard(
    current_user: User = Depends(require_officer),
    db: AsyncSession = Depends(get_db),
) -> OfficerDashboardStats:
    assert current_user.officer is not None
    stmt = select(Application)
    allowed_svcs = await _allowed_service_ids(db, current_user.officer)
    if allowed_svcs is not None:
        if not allowed_svcs:
            return OfficerDashboardStats(
                total=0,
                ready_for_review=0,
                under_review=0,
                action_required=0,
                approved=0,
                rejected=0,
            )
        stmt = stmt.where(Application.service_id.in_(allowed_svcs))
    rows = (await db.scalars(stmt)).all()
    counts = {
        "ready_for_review": 0,
        "under_review": 0,
        "action_required": 0,
        "approved": 0,
        "rejected": 0,
    }
    for r in rows:
        if r.status == "Ready for Review":
            counts["ready_for_review"] += 1
        elif r.status == "Under Review":
            counts["under_review"] += 1
        elif r.status == "Action Required":
            counts["action_required"] += 1
        elif r.status == "Approved":
            counts["approved"] += 1
        elif r.status == "Rejected":
            counts["rejected"] += 1
    return OfficerDashboardStats(total=len(rows), **counts)


@router.get("/applications", response_model=ApplicationListResponse)
async def list_application_queue(
    status_filter: str | None = Query(default=None, alias="status"),
    service_slug: str | None = Query(default=None),
    search: str | None = Query(default=None),
    current_user: User = Depends(require_officer),
    db: AsyncSession = Depends(get_db),
) -> ApplicationListResponse:
    assert current_user.officer is not None
    allowed_svcs = await _allowed_service_ids(db, current_user.officer)
    if allowed_svcs is not None and not allowed_svcs:
        return ApplicationListResponse(items=[], total=0)
    stmt = (
        select(Application)
        .where(Application.status != "Draft")
        .order_by(desc(Application.updated_at))
    )
    if allowed_svcs is not None:
        stmt = stmt.where(Application.service_id.in_(allowed_svcs))
    if status_filter:
        stmt = stmt.where(Application.status == status_filter.strip())
    if search:
        stmt = stmt.where(Application.reference_number.ilike(f"%{search.strip()}%"))
    if service_slug:
        svc = await db.scalar(select(Service).where(Service.slug == service_slug.strip()))
        if svc is None or (allowed_svcs is not None and svc.id not in allowed_svcs):
            return ApplicationListResponse(items=[], total=0)
        stmt = stmt.where(Application.service_id == svc.id)

    rows = (await db.scalars(stmt)).all()
    items = [await serialize_application(db, r) for r in rows]
    return ApplicationListResponse(items=items, total=len(items))


@router.post("/applications/approve-green-lane", response_model=GreenLaneBatchResponse)
async def approve_green_lane_batch(
    current_user: User = Depends(require_officer),
    db: AsyncSession = Depends(get_db),
) -> GreenLaneBatchResponse:
    assert current_user.officer is not None
    perms = dict(current_user.officer.permissions_json or {})
    if perms.get("can_decide") is False:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Officer permission 'can_decide' is required for Green-Lane batch approval.",
        )

    allowed_svcs = await _allowed_service_ids(db, current_user.officer)
    if allowed_svcs is not None and not allowed_svcs:
        return GreenLaneBatchResponse(
            approved_count=0, reference_numbers=[], issued_certificate_ids=[]
        )

    stmt = select(Application).where(Application.status == "Ready for Review")
    if allowed_svcs is not None:
        stmt = stmt.where(Application.service_id.in_(allowed_svcs))
    candidates = (await db.scalars(stmt)).all()
    svcs_by_id = {s.id: s for s in (await db.scalars(select(Service))).all()}

    refs: list[str] = []
    cert_ids: list[UUID] = []
    for app_row in candidates:
        findings = dict(app_row.ai_findings_json or {})
        if not findings.get("fast_track_eligible"):
            continue
        issued_doc = await apply_approval_stamps(
            db,
            app_row=app_row,
            service=svcs_by_id.get(app_row.service_id),
            actor_user_id=current_user.id,
            actor_role="officer",
            officer_id=current_user.officer.id,
            badge_code=current_user.officer.badge_code,
            remarks="Batch approved via Officer Green-Lane Fast-Track.",
        )
        refs.append(app_row.reference_number)
        if issued_doc is not None:
            cert_ids.append(issued_doc.id)

    await db.commit()
    return GreenLaneBatchResponse(
        approved_count=len(refs),
        reference_numbers=refs,
        issued_certificate_ids=cert_ids,
    )


@router.get("/applications/{application_id}")
async def get_officer_review_workspace(
    application_id: UUID,
    current_user: User = Depends(require_officer),
    db: AsyncSession = Depends(get_db),
) -> dict:
    assert current_user.officer is not None
    app_row = await db.scalar(select(Application).where(Application.id == application_id))
    if app_row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Application not found.")
    await _assert_officer_access(db, current_user.officer, app_row, require_perm="can_review")

    serialized = await serialize_application(db, app_row)
    profile = await db.scalar(
        select(CitizenProfile).where(CitizenProfile.citizen_id == app_row.citizen_id)
    )
    elig = await db.scalar(
        select(EligibilityResult)
        .where(EligibilityResult.application_id == app_row.id)
        .order_by(desc(EligibilityResult.evaluated_at))
    )
    wf_events = (
        await db.scalars(
            select(WorkflowEventLog)
            .where(WorkflowEventLog.application_id == app_row.id)
            .order_by(desc(WorkflowEventLog.created_at))
        )
    ).all()

    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_role="officer",
            action="officer.viewed_application",
            resource_type="application",
            resource_id=str(app_row.id),
            metadata_json={"reference_number": app_row.reference_number},
        )
    )
    await db.commit()

    return {
        "application": serialized.model_dump(mode="json"),
        "citizen_profile": (
            {
                "full_name": profile.full_name,
                "date_of_birth": profile.date_of_birth.isoformat()
                if profile.date_of_birth
                else None,
                "gender": profile.gender,
                "annual_income_inr": (
                    float(profile.annual_income_inr)
                    if profile.annual_income_inr is not None
                    else None
                ),
                "state": profile.state,
                "district": profile.district,
                "address_line": profile.address_line,
                "pincode": profile.pincode,
                "residency_years": profile.residency_years,
                "verified_facts_json": dict(profile.verified_facts_json or {}),
            }
            if profile is not None
            else None
        ),
        "latest_eligibility": (
            {
                "id": str(elig.id),
                "outcome": elig.outcome,
                "rule_version": elig.rule_version,
                "rule_breakdown": elig.rule_breakdown_json,
                "missing_items": elig.missing_items_json,
                "evaluated_at": elig.evaluated_at.isoformat(),
                "is_deterministic_rule": True,
            }
            if elig is not None
            else None
        ),
        "workflow_events": [
            {
                "id": str(ev.id),
                "event_type": ev.event_type,
                "status": ev.status,
                "attempts": ev.attempts,
                "last_error": ev.last_error,
                "created_at": ev.created_at.isoformat(),
            }
            for ev in wf_events
        ],
    }


@router.get("/applications/{application_id}/documents/{document_id}/file")
async def officer_view_attached_document_file(
    application_id: UUID,
    document_id: UUID,
    current_user: User = Depends(require_officer),
    db: AsyncSession = Depends(get_db),
) -> Response:
    link = await db.scalar(
        select(ApplicationDocument).where(
            ApplicationDocument.application_id == application_id,
            ApplicationDocument.document_id == document_id,
        )
    )
    if link is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Document is not attached to this application.",
        )
    doc = await db.scalar(select(Document).where(Document.id == document_id))
    if doc is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")

    storage = get_storage_backend()
    try:
        content = await storage.read_bytes(doc.storage_key)
    except StorageError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Stored file unavailable."
        ) from exc

    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_role="officer",
            action="officer.inspected_document",
            resource_type="document",
            resource_id=str(doc.id),
            metadata_json={"application_id": str(application_id)},
        )
    )
    await db.commit()

    return Response(
        content=content,
        media_type=doc.mime_type,
        headers={
            "Content-Disposition": f'inline; filename="{doc.original_filename}"',
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.post("/applications/{application_id}/claim", response_model=ApplicationSummary)
async def claim_application_for_review(
    application_id: UUID,
    current_user: User = Depends(require_officer),
    db: AsyncSession = Depends(get_db),
) -> ApplicationSummary:
    assert current_user.officer is not None
    app_row = await db.scalar(select(Application).where(Application.id == application_id))
    if app_row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Application not found.")
    await _assert_officer_access(db, current_user.officer, app_row, require_perm="can_review")

    prev = apply_status_transition(app_row, target_status="Under Review")
    app_row.assigned_officer_id = current_user.officer.id
    db.add(
        ApplicationStatusHistory(
            application_id=app_row.id,
            from_status=prev,
            to_status="Under Review",
            actor_id=current_user.id,
            note="Officer claimed application for review.",
        )
    )
    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_role="officer",
            action="officer.claimed_application",
            resource_type="application",
            resource_id=str(app_row.id),
            metadata_json={"reference_number": app_row.reference_number},
        )
    )
    await db.commit()
    await db.refresh(app_row)
    return await serialize_application(db, app_row)


@router.post("/applications/{application_id}/copilot", response_model=ApplicationSummary)
async def refresh_copilot_findings(
    application_id: UUID,
    current_user: User = Depends(require_officer),
    db: AsyncSession = Depends(get_db),
) -> ApplicationSummary:
    app_row = await db.scalar(select(Application).where(Application.id == application_id))
    if app_row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Application not found.")

    svc = await db.scalar(select(Service).where(Service.id == app_row.service_id))
    links = (
        await db.scalars(
            select(ApplicationDocument).where(ApplicationDocument.application_id == app_row.id)
        )
    ).all()
    docs = (
        (
            await db.scalars(
                select(Document)
                .options(selectinload(Document.extraction))
                .where(Document.id.in_([link.document_id for link in links]))
            )
        ).all()
        if links
        else []
    )
    docs_by_id = {d.id: d for d in docs}
    elig = await db.scalar(
        select(EligibilityResult)
        .where(EligibilityResult.application_id == app_row.id)
        .order_by(desc(EligibilityResult.evaluated_at))
    )

    attached_payload = [
        {
            "requirement_key": link.requirement_key,
            "original_filename": docs_by_id[link.document_id].original_filename,
            "document_type": docs_by_id[link.document_id].document_type,
            "extraction": (
                {
                    "normalized_data": docs_by_id[link.document_id].extraction.normalized_data_json,
                    "confidence_scores": docs_by_id[
                        link.document_id
                    ].extraction.confidence_scores_json,
                    "anomalies": docs_by_id[link.document_id].extraction.anomalies_json,
                }
                if docs_by_id[link.document_id].extraction
                else None
            ),
        }
        for link in links
        if link.document_id in docs_by_id
    ]
    app_row.ai_findings_json = await run_officer_copilot(
        service_name=svc.name if svc else "Government Service",
        reference_number=app_row.reference_number,
        form_data=dict(app_row.form_data_json or {}),
        attached_docs=attached_payload,
        eligibility_summary=(
            {"outcome": elig.outcome, "rule_version": elig.rule_version} if elig else None
        ),
    )
    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_role="officer",
            action="officer.refreshed_copilot",
            resource_type="application",
            resource_id=str(app_row.id),
            metadata_json={"reference_number": app_row.reference_number},
        )
    )
    await db.commit()
    await db.refresh(app_row)
    return await serialize_application(db, app_row)


@router.post(
    "/applications/{application_id}/request-correction",
    response_model=ApplicationSummary,
)
async def request_application_correction(
    application_id: UUID,
    payload: OfficerCorrectionRequest,
    current_user: User = Depends(require_officer),
    db: AsyncSession = Depends(get_db),
) -> ApplicationSummary:
    assert current_user.officer is not None
    app_row = await db.scalar(select(Application).where(Application.id == application_id))
    if app_row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Application not found.")
    await _assert_officer_access(
        db, current_user.officer, app_row, require_perm="can_request_correction"
    )

    prev = apply_status_transition(app_row, target_status="Action Required")
    app_row.assigned_officer_id = current_user.officer.id
    app_row.decision_remarks = payload.remarks.strip()

    citizen = await db.scalar(select(Citizen).where(Citizen.id == app_row.citizen_id))
    db.add(
        ApplicationStatusHistory(
            application_id=app_row.id,
            from_status=prev,
            to_status="Action Required",
            actor_id=current_user.id,
            note=app_row.decision_remarks,
        )
    )
    if citizen is not None:
        db.add(
            Notification(
                user_id=citizen.user_id,
                title=f"Correction requested for {app_row.reference_number}",
                message=app_row.decision_remarks,
                type="correction_requested",
                reference_id=app_row.reference_number,
            )
        )
    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_role="officer",
            action="officer.requested_correction",
            resource_type="application",
            resource_id=str(app_row.id),
            metadata_json={
                "reference_number": app_row.reference_number,
                "remarks": app_row.decision_remarks,
            },
        )
    )

    idem_key = f"application.correction_requested:{app_row.id}:{int(datetime.now(UTC).timestamp())}"
    await dispatch_workflow_event(
        db,
        event_type="application.correction_requested",
        application_id=app_row.id,
        idempotency_key=idem_key,
        payload={
            "reference_number": app_row.reference_number,
            "status": app_row.status,
            "remarks": app_row.decision_remarks,
        },
    )
    await db.commit()
    await db.refresh(app_row)
    return await serialize_application(db, app_row)


@router.post("/applications/{application_id}/decision", response_model=ApplicationSummary)
async def record_officer_decision(
    application_id: UUID,
    payload: OfficerDecisionRequest,
    current_user: User = Depends(require_officer),
    db: AsyncSession = Depends(get_db),
) -> ApplicationSummary:
    assert current_user.officer is not None
    remarks = payload.remarks.strip()
    if payload.decision == "Rejected" and len(remarks) < 5:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=(
                "A reason/remarks (at least 5 characters) is required when rejecting an "
                "application."
            ),
        )

    app_row = await db.scalar(select(Application).where(Application.id == application_id))
    if app_row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Application not found.")
    svc = await _assert_officer_access(
        db, current_user.officer, app_row, require_perm="can_decide"
    )

    if payload.decision == "Approved":
        await apply_approval_stamps(
            db,
            app_row=app_row,
            service=svc,
            actor_user_id=current_user.id,
            actor_role="officer",
            officer_id=current_user.officer.id,
            badge_code=current_user.officer.badge_code,
            remarks=remarks or "Application approved by officer.",
        )
        await db.commit()
        await db.refresh(app_row)
        return await serialize_application(db, app_row)

    prev = apply_status_transition(app_row, target_status=payload.decision)
    decided_ts = datetime.now(UTC)
    app_row.decided_at = decided_ts
    app_row.decided_by_officer_id = current_user.officer.id
    app_row.decision_remarks = remarks or f"Application {payload.decision.lower()} by officer."

    citizen = await db.scalar(select(Citizen).where(Citizen.id == app_row.citizen_id))
    db.add(
        ApplicationStatusHistory(
            application_id=app_row.id,
            from_status=prev,
            to_status=payload.decision,
            actor_id=current_user.id,
            note=app_row.decision_remarks,
        )
    )
    if citizen is not None:
        db.add(
            Notification(
                user_id=citizen.user_id,
                title=f"Application {app_row.reference_number} {payload.decision}",
                message=app_row.decision_remarks,
                type="application_decision",
                reference_id=app_row.reference_number,
            )
        )
    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_role="officer",
            action=f"officer.decision_{payload.decision.lower()}",
            resource_type="application",
            resource_id=str(app_row.id),
            metadata_json={
                "reference_number": app_row.reference_number,
                "decision": payload.decision,
                "remarks": app_row.decision_remarks,
                "officer_badge": current_user.officer.badge_code,
            },
        )
    )

    event_name = f"application.{payload.decision.lower()}"
    idem_key = f"{event_name}:{app_row.id}"
    await dispatch_workflow_event(
        db,
        event_type=event_name,
        application_id=app_row.id,
        idempotency_key=idem_key,
        payload={
            "reference_number": app_row.reference_number,
            "status": app_row.status,
            "decision": payload.decision,
        },
    )
    await db.commit()
    await db.refresh(app_row)
    return await serialize_application(db, app_row)


@router.get("/audit-logs", response_model=list[AuditLogSummary])
async def list_audit_logs(
    limit: int = Query(default=50, ge=1, le=200),
    _: User = Depends(require_officer),
    db: AsyncSession = Depends(get_db),
) -> list[AuditLogSummary]:
    rows = (
        await db.scalars(select(AuditLog).order_by(desc(AuditLog.created_at)).limit(limit))
    ).all()
    return [
        AuditLogSummary(
            id=r.id,
            actor_id=r.actor_id,
            actor_role=r.actor_role,
            action=r.action,
            resource_type=r.resource_type,
            resource_id=r.resource_id,
            metadata=r.metadata_json,
            created_at=r.created_at,
        )
        for r in rows
    ]


@router.post("/workflows/retry-failed")
async def retry_failed_workflows(
    current_user: User = Depends(require_officer),
    db: AsyncSession = Depends(get_db),
) -> dict[str, int]:
    """Re-dispatch persisted FAILED workflow_event_logs entries to n8n."""
    summary = await retry_failed_workflow_events(db)
    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_role="officer",
            action="officer.retried_workflows",
            resource_type="workflow_outbox",
            resource_id="kinodoc-events",
            metadata_json=summary,
        )
    )
    await db.commit()
    return summary
