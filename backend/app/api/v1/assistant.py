from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.agents.assistant_agent import load_citizen_sessions, run_citizen_assistant_chat
from app.api.deps import require_citizen
from app.api.v1.services import _build_readiness_item
from app.db.session import get_db
from app.models import (
    Application,
    AuditLog,
    CitizenProfile,
    Document,
    EligibilityResult,
    Service,
    User,
)
from app.schemas.assistant import (
    AssistantChatRequest,
    AssistantChatResponse,
    AssistantSessionSummary,
)

router = APIRouter(prefix="/assistant", tags=["Kinodoc Assistant"])


@router.post("/chat", response_model=AssistantChatResponse)
async def chat_with_assistant(
    payload: AssistantChatRequest,
    current_user: User = Depends(require_citizen),
    db: AsyncSession = Depends(get_db),
) -> AssistantChatResponse:
    assert current_user.citizen is not None
    citizen = current_user.citizen

    services = (
        await db.scalars(
            select(Service).options(selectinload(Service.rules)).where(Service.is_active.is_(True))
        )
    ).all()
    services_snapshot = []
    for svc in services:
        active_rules = [r for r in svc.rules if r.is_active]
        rule = active_rules[0] if active_rules else None
        services_snapshot.append(
            {
                "slug": svc.slug,
                "name": svc.name,
                "department": svc.department,
                "category": svc.category,
                "description": svc.description,
                "source_url": svc.source_url,
                "source_verified_at": (
                    svc.source_verified_at.isoformat() if svc.source_verified_at else None
                ),
                "is_synthetic_demo": svc.is_synthetic_demo,
                "rule_version": rule.version if rule else None,
                "required_documents": rule.required_documents_json if rule else [],
                "required_profile_fields": rule.required_profile_fields_json if rule else [],
                "rules_definition": rule.rules_definition_json if rule else {},
            }
        )

    services_by_id = {svc.id: svc for svc in services}
    profile = await db.scalar(select(CitizenProfile).where(CitizenProfile.citizen_id == citizen.id))
    docs = (
        await db.scalars(
            select(Document)
            .options(selectinload(Document.extraction))
            .where(Document.citizen_id == citizen.id)
        )
    ).all()
    apps = (
        await db.scalars(
            select(Application)
            .where(Application.citizen_id == citizen.id)
            .order_by(desc(Application.updated_at))
            .limit(10)
        )
    ).all()
    eligs = (
        await db.scalars(
            select(EligibilityResult)
            .where(EligibilityResult.citizen_id == citizen.id)
            .order_by(desc(EligibilityResult.evaluated_at))
            .limit(10)
        )
    ).all()

    readiness_summary = []
    for svc in services:
        item = _build_readiness_item(svc, profile=profile, documents=list(docs))
        if item is None:
            continue
        readiness_summary.append(
            {
                "slug": svc.slug,
                "name": svc.name,
                "outcome": item.outcome,
                "summary": item.summary,
                "ready_to_apply": item.ready_to_apply,
                "missing_documents": [
                    m.requirement_key for m in item.matched_documents if m.status == "MISSING"
                ],
                "expired_documents": [
                    m.requirement_key for m in item.matched_documents if m.status == "EXPIRED"
                ],
                "missing_profile_fields": [
                    m["key"]
                    for m in item.missing_items
                    if m.get("kind") == "profile_field" and m.get("key")
                ],
            }
        )

    citizen_context_snapshot = {
        "screen_context": {
            "current_route": payload.current_route,
            "active_service_slug": payload.active_service_slug,
            "active_application_id": payload.active_application_id,
        },
        "profile": (
            {
                "full_name": profile.full_name,
                "state": profile.state,
                "district": profile.district,
                "annual_income_inr": (
                    float(profile.annual_income_inr)
                    if profile.annual_income_inr is not None
                    else None
                ),
                "residency_years": profile.residency_years,
                "preferred_language": profile.preferred_language,
            }
            if profile
            else {}
        ),
        "vault_documents": [
            {
                "document_type": d.document_type,
                "custom_label": d.custom_label,
                "filename": d.original_filename,
                "processing_status": d.processing_status,
                "verified": d.verified_by_application_id is not None,
            }
            for d in docs
        ],
        "applications": [
            {
                "id": str(a.id),
                "service_slug": (
                    services_by_id[a.service_id].slug if a.service_id in services_by_id else None
                ),
                "service_name": (
                    services_by_id[a.service_id].name if a.service_id in services_by_id else None
                ),
                "reference_number": a.reference_number,
                "status": a.status,
                "decision_remarks": a.decision_remarks,
                "rule_version_used": a.rule_version_used,
            }
            for a in apps
        ],
        "readiness_summary": readiness_summary,
        "recent_eligibility_checks": [
            {
                "outcome": e.outcome,
                "rule_version": e.rule_version,
                "missing_items": e.missing_items_json,
            }
            for e in eligs
        ],
    }

    reply = await run_citizen_assistant_chat(
        citizen_id=citizen.id,
        message=payload.message,
        language=payload.language,
        conversation_id=payload.conversation_id,
        services_snapshot=services_snapshot,
        citizen_context_snapshot=citizen_context_snapshot,
        db=db,
    )

    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_role="citizen",
            action="assistant.chat_turn",
            resource_type="assistant_session",
            resource_id=reply.conversation_id,
            metadata_json={
                "language": payload.language,
                "model": reply.model,
                "fallback_used": reply.fallback_used,
            },
        )
    )
    await db.commit()
    return reply


@router.get("/sessions", response_model=list[AssistantSessionSummary])
async def list_my_assistant_sessions(
    current_user: User = Depends(require_citizen),
    db: AsyncSession = Depends(get_db),
) -> list[AssistantSessionSummary]:
    assert current_user.citizen is not None
    return await load_citizen_sessions(db, current_user.citizen.id)
