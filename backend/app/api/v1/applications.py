from __future__ import annotations

from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.agents.officer_copilot import run_officer_copilot
from app.api.deps import require_citizen
from app.api.v1.documents import to_document_summary
from app.db.session import get_db
from app.integrations.n8n import dispatch_workflow_event
from app.models import (
    Application,
    ApplicationDocument,
    ApplicationStatusHistory,
    AuditLog,
    Citizen,
    CitizenProfile,
    ConsentRecord,
    Document,
    EligibilityResult,
    Notification,
    Officer,
    Service,
    ServiceRule,
    User,
)
from app.schemas.application import (
    ApplicationAttachmentSummary,
    ApplicationCreateRequest,
    ApplicationListResponse,
    ApplicationSummary,
    ApplicationUpdateRequest,
    AttachmentInput,
    CorrectionResponseRequest,
    StatusHistoryItem,
)
from app.services.applications import (
    apply_status_transition,
    build_prefill_form_data,
    generate_reference_number,
    validate_submission_completeness,
)
from app.services.approval import apply_approval_stamps
from app.services.eligibility import detect_document_value_conflicts, evaluate_eligibility


def _values_equal(a: object, b: object) -> bool:
    try:
        return abs(float(a) - float(b)) <= 0.01  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return str(a).strip() == str(b).strip()


GREEN_LANE_AUTO_APPROVE_SLUGS = {
    "trade-licence-renewal",
    "residential-building-permit",
    "public-record-age-correction",
}

router = APIRouter(prefix="/applications", tags=["Applications"])


async def serialize_application(db: AsyncSession, app_row: Application) -> ApplicationSummary:
    svc = await db.scalar(select(Service).where(Service.id == app_row.service_id))
    attachments_rows = (
        await db.scalars(
            select(ApplicationDocument).where(ApplicationDocument.application_id == app_row.id)
        )
    ).all()
    doc_ids = [a.document_id for a in attachments_rows]
    docs_by_id: dict[UUID, Document] = {}
    if doc_ids:
        docs = (
            await db.scalars(
                select(Document)
                .options(selectinload(Document.extraction))
                .where(Document.id.in_(doc_ids))
            )
        ).all()
        docs_by_id = {d.id: d for d in docs}

    history_rows = (
        await db.scalars(
            select(ApplicationStatusHistory)
            .where(ApplicationStatusHistory.application_id == app_row.id)
            .order_by(ApplicationStatusHistory.created_at.asc())
        )
    ).all()

    return ApplicationSummary(
        id=app_row.id,
        reference_number=app_row.reference_number,
        citizen_id=app_row.citizen_id,
        service_id=app_row.service_id,
        service_slug=svc.slug if svc else "",
        service_name=svc.name if svc else "",
        rule_version_used=app_row.rule_version_used,
        status=app_row.status,
        form_data=dict(app_row.form_data_json or {}),
        consent_record_id=app_row.consent_record_id,
        issued_document_id=app_row.issued_document_id,
        assigned_officer_id=app_row.assigned_officer_id,
        submitted_by_user_id=app_row.submitted_by_user_id,
        ai_findings=app_row.ai_findings_json,
        submitted_at=app_row.submitted_at,
        decided_at=app_row.decided_at,
        decision_remarks=app_row.decision_remarks,
        created_at=app_row.created_at,
        updated_at=app_row.updated_at,
        attachments=[
            ApplicationAttachmentSummary(
                id=a.id,
                requirement_key=a.requirement_key,
                document_id=a.document_id,
                attached_at=a.attached_at,
                document=(
                    to_document_summary(docs_by_id[a.document_id])
                    if a.document_id in docs_by_id
                    else None
                ),
            )
            for a in attachments_rows
        ],
        history=[
            StatusHistoryItem(
                id=h.id,
                from_status=h.from_status,
                to_status=h.to_status,
                actor_id=h.actor_id,
                note=h.note,
                created_at=h.created_at,
            )
            for h in history_rows
        ],
    )


async def _sync_attachments(
    db: AsyncSession,
    *,
    application_id: UUID,
    citizen_id: UUID,
    attachments: list[AttachmentInput],
) -> dict[str, Document]:
    """Replace application document links after verifying citizen ownership of every document."""
    existing = (
        await db.scalars(
            select(ApplicationDocument).where(ApplicationDocument.application_id == application_id)
        )
    ).all()
    for row in existing:
        await db.delete(row)
    await db.flush()

    resolved: dict[str, Document] = {}
    for item in attachments:
        req_key = item.requirement_key.strip().upper()
        doc = await db.scalar(
            select(Document)
            .options(selectinload(Document.extraction))
            .where(Document.id == item.document_id, Document.citizen_id == citizen_id)
        )
        if doc is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Document '{item.document_id}' not found in your vault.",
            )
        db.add(
            ApplicationDocument(
                application_id=application_id,
                document_id=doc.id,
                requirement_key=req_key,
            )
        )
        resolved[req_key] = doc
    await db.flush()
    return resolved


async def _load_attachments_map(db: AsyncSession, *, application_id: UUID) -> dict[str, Document]:
    links = (
        await db.scalars(
            select(ApplicationDocument).where(ApplicationDocument.application_id == application_id)
        )
    ).all()
    if not links:
        return {}
    doc_ids = [link.document_id for link in links]
    docs = (
        await db.scalars(
            select(Document)
            .options(selectinload(Document.extraction))
            .where(Document.id.in_(doc_ids))
        )
    ).all()
    docs_by_id = {d.id: d for d in docs}
    return {
        link.requirement_key: docs_by_id[link.document_id]
        for link in links
        if link.document_id in docs_by_id
    }


async def _get_active_service_and_rule(
    db: AsyncSession, service_id: UUID
) -> tuple[Service, ServiceRule]:
    svc = await db.scalar(
        select(Service).options(selectinload(Service.rules)).where(Service.id == service_id)
    )
    if svc is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Service not found.")
    active_rules = [r for r in svc.rules if r.is_active]
    if not active_rules:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="Service has no active rules."
        )
    return svc, active_rules[0]


async def _run_submission_pipeline(
    db: AsyncSession,
    *,
    app_row: Application,
    citizen: Citizen,
    actor_user: User,
    actor_role: str = "citizen",
    event_type: str,
    note: str,
) -> None:
    svc, rule = await _get_active_service_and_rule(db, app_row.service_id)
    attached_map = await _load_attachments_map(db, application_id=app_row.id)
    missing = validate_submission_completeness(
        rule=rule,
        form_data=dict(app_row.form_data_json or {}),
        attached_docs_by_req=attached_map,
    )
    if missing:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={
                "message": "Application is missing mandatory fields or documents.",
                "missing_items": missing,
            },
        )

    profile = await db.scalar(select(CitizenProfile).where(CitizenProfile.citizen_id == citizen.id))

    prev_1 = apply_status_transition(app_row, target_status="Submitted")
    app_row.submitted_at = app_row.submitted_at or datetime.now(UTC)
    app_row.submitted_by_user_id = app_row.submitted_by_user_id or actor_user.id
    db.add(
        ApplicationStatusHistory(
            application_id=app_row.id,
            from_status=prev_1,
            to_status="Submitted",
            actor_id=actor_user.id,
            note=note,
        )
    )

    prev_2 = apply_status_transition(app_row, target_status="Processing")
    db.add(
        ApplicationStatusHistory(
            application_id=app_row.id,
            from_status=prev_2,
            to_status="Processing",
            actor_id=actor_user.id,
            note="Running preliminary deterministic completeness and rule checks.",
        )
    )

    elig = evaluate_eligibility(
        service=svc,
        rule=rule,
        profile=profile,
        documents=list(attached_map.values()),
        overrides=dict(app_row.form_data_json or {}),
    )
    elig_row = EligibilityResult(
        citizen_id=citizen.id,
        application_id=app_row.id,
        service_id=svc.id,
        rule_version=elig.rule_version,
        outcome=elig.outcome,
        rule_breakdown_json=elig.rule_breakdown,
        missing_items_json=elig.missing_items,
    )
    db.add(elig_row)

    attached_payload = [
        {
            "requirement_key": req_key,
            "original_filename": doc.original_filename,
            "document_type": doc.document_type,
            "extraction": (
                {
                    "normalized_data": doc.extraction.normalized_data_json,
                    "confidence_scores": doc.extraction.confidence_scores_json,
                    "anomalies": doc.extraction.anomalies_json,
                }
                if doc.extraction
                else None
            ),
        }
        for req_key, doc in attached_map.items()
    ]
    findings = await run_officer_copilot(
        service_name=svc.name,
        reference_number=app_row.reference_number,
        form_data=dict(app_row.form_data_json or {}),
        attached_docs=attached_payload,
        eligibility_summary={
            "outcome": elig.outcome,
            "rule_version": elig.rule_version,
            "rule_breakdown": elig.rule_breakdown,
        },
    )

    doc_conflicts = detect_document_value_conflicts(
        dict(app_row.form_data_json or {}), list(attached_map.values())
    )
    verified_facts = dict(profile.verified_facts_json or {}) if profile else {}
    form_data = dict(app_row.form_data_json or {})
    req_fields = list(rule.required_profile_fields_json or [])
    verified_match = all(
        fk not in verified_facts
        or _values_equal(verified_facts[fk].get("value"), form_data.get(fk, ""))
        for fk in req_fields
        if form_data.get(fk) not in (None, "")
    )
    is_green_lane = (
        elig.outcome == "Eligible"
        and bool(attached_map)
        and all(d.verified_by_application_id is not None for d in attached_map.values())
        and findings.get("risk_level") == "LOW"
        and not findings.get("discrepancies")
        and not doc_conflicts
        and verified_match
    )
    findings = {**findings, "fast_track_eligible": is_green_lane}
    app_row.ai_findings_json = findings

    prev_3 = apply_status_transition(app_row, target_status="Ready for Review")
    db.add(
        ApplicationStatusHistory(
            application_id=app_row.id,
            from_status=prev_3,
            to_status="Ready for Review",
            actor_id=actor_user.id,
            note="Preliminary checks complete; queued for authorized officer review.",
        )
    )
    db.add(
        Notification(
            user_id=citizen.user_id,
            title=f"Application {app_row.reference_number} queued for review",
            message=f"Your {svc.name} application is now Ready for Review.",
            type="application_status",
            reference_id=app_row.reference_number,
        )
    )
    if app_row.assigned_officer_id is not None:
        assigned_officer = await db.scalar(
            select(Officer).where(Officer.id == app_row.assigned_officer_id)
        )
        if assigned_officer is not None:
            db.add(
                Notification(
                    user_id=assigned_officer.user_id,
                    title=f"Correction submitted for {app_row.reference_number}",
                    message=f"Citizen updated {svc.name} and returned it for your review.",
                    type="officer_assignment",
                    reference_id=app_row.reference_number,
                )
            )
    db.add(
        AuditLog(
            actor_id=actor_user.id,
            actor_role=actor_role,
            action=event_type,
            resource_type="application",
            resource_id=str(app_row.id),
            metadata_json={
                "reference_number": app_row.reference_number,
                "eligibility_outcome": elig.outcome,
                "fast_track_eligible": is_green_lane,
                "citizen_id": str(citizen.id),
            },
        )
    )

    idem_key = f"{event_type}:{app_row.id}:{int(datetime.now(UTC).timestamp())}"
    await dispatch_workflow_event(
        db,
        event_type=event_type,
        application_id=app_row.id,
        idempotency_key=idem_key,
        payload={
            "reference_number": app_row.reference_number,
            "service_slug": svc.slug,
            "status": app_row.status,
            "eligibility_outcome": elig.outcome,
            "fast_track_eligible": is_green_lane,
        },
    )

    if is_green_lane and svc.slug in GREEN_LANE_AUTO_APPROVE_SLUGS:
        await apply_approval_stamps(
            db,
            app_row=app_row,
            service=svc,
            actor_user_id=actor_user.id,
            actor_role="system",
            officer_id=None,
            badge_code="AUTO-GREEN-LANE",
            remarks=(
                "Auto-approved via Green-Lane using 100% Officer-Verified documents and zero "
                "discrepancies."
            ),
            auto_approved=True,
        )


async def create_application_draft_for_citizen(
    db: AsyncSession,
    *,
    payload: ApplicationCreateRequest,
    citizen: Citizen,
    actor_user: User,
    actor_role: str = "citizen",
    channel: str = "web",
    operator_user_id: UUID | None = None,
) -> Application:
    svc = await db.scalar(
        select(Service)
        .options(selectinload(Service.rules))
        .where(Service.slug == payload.service_slug, Service.is_active.is_(True))
    )
    if svc is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Service not found.")
    active_rules = [r for r in svc.rules if r.is_active]
    if not active_rules:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="No active rules configured."
        )
    rule = active_rules[0]

    existing_active = await db.scalar(
        select(Application).where(
            Application.citizen_id == citizen.id,
            Application.service_id == svc.id,
            Application.status.in_(
                (
                    "Draft",
                    "Submitted",
                    "Processing",
                    "Ready for Review",
                    "Under Review",
                    "Action Required",
                )
            ),
        )
    )
    if existing_active is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "message": (
                    f"An active application ({existing_active.reference_number}, "
                    f"status: {existing_active.status}) already exists for this scheme."
                ),
                "existing_application_id": str(existing_active.id),
                "reference_number": existing_active.reference_number,
                "status": existing_active.status,
            },
        )

    form_data: dict = {}
    if payload.prefill_from_profile:
        if not payload.consent_confirmed:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Explicit citizen consent is required before reusing profile information.",
            )
        profile = await db.scalar(
            select(CitizenProfile).where(CitizenProfile.citizen_id == citizen.id)
        )
        if profile is not None:
            form_data = build_prefill_form_data(
                {
                    "full_name": profile.full_name,
                    "date_of_birth": profile.date_of_birth,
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
                }
            )

    form_data.update(payload.form_data)
    app_row = Application(
        reference_number=generate_reference_number(),
        citizen_id=citizen.id,
        service_id=svc.id,
        rule_version_used=rule.version,
        status="Draft",
        form_data_json=form_data,
        submitted_by_user_id=actor_user.id,
    )
    db.add(app_row)
    await db.flush()

    if payload.prefill_from_profile and payload.consent_confirmed:
        consent = ConsentRecord(
            citizen_id=citizen.id,
            scope="profile_reuse",
            application_id=app_row.id,
            consent_text=payload.consent_text,
            channel=channel,
            operator_user_id=operator_user_id,
        )
        db.add(consent)
        await db.flush()
        app_row.consent_record_id = consent.id

    if payload.attachments:
        await _sync_attachments(
            db,
            application_id=app_row.id,
            citizen_id=citizen.id,
            attachments=payload.attachments,
        )

    db.add(
        ApplicationStatusHistory(
            application_id=app_row.id,
            from_status=None,
            to_status="Draft",
            actor_id=actor_user.id,
            note="Application draft created.",
        )
    )
    db.add(
        AuditLog(
            actor_id=actor_user.id,
            actor_role=actor_role,
            action="application.draft_created",
            resource_type="application",
            resource_id=str(app_row.id),
            metadata_json={
                "reference_number": app_row.reference_number,
                "service": svc.slug,
                "citizen_id": str(citizen.id),
            },
        )
    )
    await db.commit()
    await db.refresh(app_row)
    return app_row


@router.post("", response_model=ApplicationSummary, status_code=status.HTTP_201_CREATED)
async def create_application_draft(
    payload: ApplicationCreateRequest,
    current_user: User = Depends(require_citizen),
    db: AsyncSession = Depends(get_db),
) -> ApplicationSummary:
    assert current_user.citizen is not None
    app_row = await create_application_draft_for_citizen(
        db,
        payload=payload,
        citizen=current_user.citizen,
        actor_user=current_user,
        actor_role="citizen",
        channel="web",
    )
    return await serialize_application(db, app_row)


@router.patch("/{application_id}", response_model=ApplicationSummary)
async def update_application_draft(
    application_id: UUID,
    payload: ApplicationUpdateRequest,
    current_user: User = Depends(require_citizen),
    db: AsyncSession = Depends(get_db),
) -> ApplicationSummary:
    assert current_user.citizen is not None
    app_row = await db.scalar(
        select(Application).where(
            Application.id == application_id, Application.citizen_id == current_user.citizen.id
        )
    )
    if app_row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Application not found.")
    if app_row.status != "Draft":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Only Draft applications can be edited directly.",
        )

    if payload.form_data is not None:
        merged = dict(app_row.form_data_json or {})
        merged.update(payload.form_data)
        app_row.form_data_json = merged

    if payload.attachments is not None:
        await _sync_attachments(
            db,
            application_id=app_row.id,
            citizen_id=current_user.citizen.id,
            attachments=payload.attachments,
        )

    await db.commit()
    await db.refresh(app_row)
    return await serialize_application(db, app_row)


@router.post("/{application_id}/submit", response_model=ApplicationSummary)
async def submit_application(
    application_id: UUID,
    current_user: User = Depends(require_citizen),
    db: AsyncSession = Depends(get_db),
) -> ApplicationSummary:
    assert current_user.citizen is not None
    app_row = await db.scalar(
        select(Application).where(
            Application.id == application_id, Application.citizen_id == current_user.citizen.id
        )
    )
    if app_row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Application not found.")

    await _run_submission_pipeline(
        db,
        app_row=app_row,
        citizen=current_user.citizen,
        actor_user=current_user,
        actor_role="citizen",
        event_type="application.submitted",
        note="Submitted by citizen.",
    )
    await db.commit()
    await db.refresh(app_row)
    return await serialize_application(db, app_row)


@router.post("/{application_id}/respond-correction", response_model=ApplicationSummary)
async def respond_to_correction_request(
    application_id: UUID,
    payload: CorrectionResponseRequest,
    current_user: User = Depends(require_citizen),
    db: AsyncSession = Depends(get_db),
) -> ApplicationSummary:
    assert current_user.citizen is not None
    app_row = await db.scalar(
        select(Application).where(
            Application.id == application_id, Application.citizen_id == current_user.citizen.id
        )
    )
    if app_row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Application not found.")
    if app_row.status != "Action Required":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Correction response is only allowed when status is Action Required.",
        )

    merged = dict(app_row.form_data_json or {})
    merged.update(payload.form_data)
    app_row.form_data_json = merged

    if payload.attachments is not None:
        await _sync_attachments(
            db,
            application_id=app_row.id,
            citizen_id=current_user.citizen.id,
            attachments=payload.attachments,
        )

    await _run_submission_pipeline(
        db,
        app_row=app_row,
        citizen=current_user.citizen,
        actor_user=current_user,
        actor_role="citizen",
        event_type="application.ready_for_review",
        note=payload.citizen_note
        or "Citizen updated information in response to correction request.",
    )
    await db.commit()
    await db.refresh(app_row)
    return await serialize_application(db, app_row)


@router.get("", response_model=ApplicationListResponse)
async def list_my_applications(
    current_user: User = Depends(require_citizen),
    db: AsyncSession = Depends(get_db),
) -> ApplicationListResponse:
    assert current_user.citizen is not None
    rows = (
        await db.scalars(
            select(Application)
            .where(Application.citizen_id == current_user.citizen.id)
            .order_by(desc(Application.updated_at))
        )
    ).all()
    items = [await serialize_application(db, r) for r in rows]
    return ApplicationListResponse(items=items, total=len(items))


@router.get("/{application_id}", response_model=ApplicationSummary)
async def get_my_application(
    application_id: UUID,
    current_user: User = Depends(require_citizen),
    db: AsyncSession = Depends(get_db),
) -> ApplicationSummary:
    assert current_user.citizen is not None
    app_row = await db.scalar(
        select(Application).where(
            Application.id == application_id, Application.citizen_id == current_user.citizen.id
        )
    )
    if app_row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Application not found.")
    return await serialize_application(db, app_row)
