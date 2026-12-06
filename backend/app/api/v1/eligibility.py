from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.deps import require_citizen
from app.db.session import get_db
from app.models import AuditLog, CitizenProfile, Document, EligibilityResult, Service, User
from app.schemas.service import EligibilityCheckRequest, EligibilityCheckResponse
from app.services.eligibility import evaluate_eligibility

router = APIRouter(prefix="/eligibility", tags=["Eligibility"])


@router.post("/check", response_model=EligibilityCheckResponse)
async def check_eligibility(
    payload: EligibilityCheckRequest,
    current_user: User = Depends(require_citizen),
    db: AsyncSession = Depends(get_db),
) -> EligibilityCheckResponse:
    assert current_user.citizen is not None
    citizen = current_user.citizen

    service = await db.scalar(
        select(Service)
        .options(selectinload(Service.rules))
        .where(Service.slug == payload.service_slug, Service.is_active.is_(True))
    )
    if service is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Service not found.")

    active_rules = [r for r in service.rules if r.is_active]
    if not active_rules:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="No active rule version configured for this service.",
        )
    rule = active_rules[0]

    profile = await db.scalar(select(CitizenProfile).where(CitizenProfile.citizen_id == citizen.id))
    docs = list(
        (
            await db.scalars(
                select(Document)
                .options(selectinload(Document.extraction))
                .where(Document.citizen_id == citizen.id)
            )
        ).all()
    )

    eval_result = evaluate_eligibility(
        service=service,
        rule=rule,
        profile=profile,
        documents=docs,
        overrides=payload.overrides,
    )

    record = EligibilityResult(
        citizen_id=citizen.id,
        service_id=service.id,
        rule_version=eval_result.rule_version,
        outcome=eval_result.outcome,
        rule_breakdown_json=eval_result.rule_breakdown,
        missing_items_json=eval_result.missing_items,
    )
    db.add(record)
    await db.flush()

    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_role="citizen",
            action="eligibility.checked",
            resource_type="eligibility_result",
            resource_id=str(record.id),
            metadata_json={
                "service_slug": service.slug,
                "rule_version": eval_result.rule_version,
                "outcome": eval_result.outcome,
            },
        )
    )
    await db.commit()
    await db.refresh(record)

    return EligibilityCheckResponse(
        id=record.id,
        service_slug=service.slug,
        service_name=service.name,
        outcome=record.outcome,
        rule_version=record.rule_version,
        source_url=service.source_url,
        source_verified_at=service.source_verified_at,
        summary=eval_result.summary,
        rule_breakdown=record.rule_breakdown_json,
        missing_items=record.missing_items_json,
        evaluated_at=record.evaluated_at,
        is_synthetic_demo=service.is_synthetic_demo,
    )


@router.get("/history", response_model=list[EligibilityCheckResponse])
async def list_eligibility_history(
    current_user: User = Depends(require_citizen),
    db: AsyncSession = Depends(get_db),
) -> list[EligibilityCheckResponse]:
    assert current_user.citizen is not None
    rows = (
        await db.scalars(
            select(EligibilityResult)
            .where(EligibilityResult.citizen_id == current_user.citizen.id)
            .order_by(desc(EligibilityResult.evaluated_at))
            .limit(20)
        )
    ).all()

    services_by_id = {s.id: s for s in (await db.scalars(select(Service))).all()}
    output: list[EligibilityCheckResponse] = []
    for rec in rows:
        svc = services_by_id.get(rec.service_id)
        if svc is None:
            continue
        output.append(
            EligibilityCheckResponse(
                id=rec.id,
                service_slug=svc.slug,
                service_name=svc.name,
                outcome=rec.outcome,
                rule_version=rec.rule_version,
                source_url=svc.source_url,
                source_verified_at=svc.source_verified_at,
                summary=f"Evaluated outcome: {rec.outcome} ({rec.rule_version})",
                rule_breakdown=rec.rule_breakdown_json,
                missing_items=rec.missing_items_json,
                evaluated_at=rec.evaluated_at,
                is_synthetic_demo=svc.is_synthetic_demo,
            )
        )
    return output
