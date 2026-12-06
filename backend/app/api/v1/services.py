from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import desc, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.deps import get_current_user, require_citizen
from app.db.session import get_db
from app.integrations.olostep import get_cached_or_fetch, scrape_official_url
from app.models import CitizenProfile, Document, Service, User
from app.schemas.service import (
    MatchedDocumentSuggestion,
    ServiceListResponse,
    ServiceReadinessItem,
    ServiceReadinessListResponse,
    ServiceRefreshResponse,
    ServiceRuleSummary,
    ServiceSummary,
)
from app.services.applications import build_prefill_form_data
from app.services.eligibility import (
    DOCUMENT_EQUIVALENTS,
    _collect_profile_dict,
    _document_is_expired,
    evaluate_eligibility,
    match_best_vault_documents,
)

router = APIRouter(prefix="/services", tags=["Services"])


def to_service_summary(service: Service) -> ServiceSummary:
    active_rules = [r for r in service.rules if r.is_active]
    active_rule = active_rules[0] if active_rules else None
    rule_summary = None
    if active_rule is not None:
        rule_summary = ServiceRuleSummary(
            id=active_rule.id,
            version=active_rule.version,
            effective_from=active_rule.effective_from,
            required_documents=list(active_rule.required_documents_json or []),
            required_profile_fields=list(active_rule.required_profile_fields_json or []),
            rules_definition=dict(active_rule.rules_definition_json or {}),
        )
    return ServiceSummary(
        id=service.id,
        slug=service.slug,
        name=service.name,
        department=service.department,
        category=service.category,
        description=service.description,
        source_url=service.source_url,
        source_verified_at=service.source_verified_at,
        is_synthetic_demo=service.is_synthetic_demo,
        active_rule=rule_summary,
    )


@router.get("", response_model=ServiceListResponse)
async def list_services(
    search: str | None = Query(default=None),
    category: str | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
) -> ServiceListResponse:
    stmt = (
        select(Service)
        .options(selectinload(Service.rules))
        .where(Service.is_active.is_(True))
        .order_by(Service.name.asc())
    )
    if category:
        stmt = stmt.where(Service.category.ilike(category.strip()))
    if search:
        q = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                Service.name.ilike(q),
                Service.description.ilike(q),
                Service.department.ilike(q),
            )
        )

    rows = (await db.scalars(stmt)).all()
    items = [to_service_summary(svc) for svc in rows]
    return ServiceListResponse(items=items, total=len(items))


def _build_readiness_item(
    svc: Service,
    *,
    profile: CitizenProfile | None,
    documents: list[Document],
) -> ServiceReadinessItem | None:
    active_rules = [r for r in svc.rules if r.is_active]
    if not active_rules:
        return None
    rule = active_rules[0]
    today_date = date.today()
    elig = evaluate_eligibility(
        service=svc,
        rule=rule,
        profile=profile,
        documents=documents,
        today=today_date,
    )
    req_docs = list(rule.required_documents_json or [])
    matched_map = match_best_vault_documents(req_docs, documents, ref_today=today_date)
    suggestions: list[MatchedDocumentSuggestion] = []
    for req_key in req_docs:
        chosen = matched_map.get(req_key)
        if chosen is not None:
            ext = chosen.extraction
            quality = (ext.model_metadata_json or {}).get("image_quality") or {} if ext else {}
            suggestions.append(
                MatchedDocumentSuggestion(
                    requirement_key=req_key,
                    document_id=chosen.id,
                    document_type=chosen.document_type,
                    custom_label=chosen.custom_label,
                    original_filename=chosen.original_filename,
                    is_officer_verified=chosen.verified_by_application_id is not None,
                    verified_by_application_id=chosen.verified_by_application_id,
                    review_status=ext.review_status if ext else None,
                    is_blurry=bool(quality.get("is_blurry")),
                    status="READY",
                )
            )
            continue
        accepted = DOCUMENT_EQUIVALENTS.get(req_key, {req_key})
        expired_docs = [
            d
            for d in documents
            if d.document_type in accepted and _document_is_expired(d, today_date)
        ]
        suggestions.append(
            MatchedDocumentSuggestion(
                requirement_key=req_key,
                document_id=expired_docs[0].id if expired_docs else None,
                document_type=expired_docs[0].document_type if expired_docs else None,
                custom_label=expired_docs[0].custom_label if expired_docs else None,
                original_filename=expired_docs[0].original_filename if expired_docs else None,
                status="EXPIRED" if expired_docs else "MISSING",
            )
        )

    raw_profile_dict = _collect_profile_dict(profile, None)
    prefill = build_prefill_form_data(
        {
            k: v
            for k, v in raw_profile_dict.items()
            if k in set(rule.required_profile_fields_json or []) or k == "full_name"
        }
    )
    verified_all = dict(profile.verified_facts_json or {}) if profile else {}
    verified_for_rule = {
        k: verified_all[k] for k in prefill if k in verified_all
    }
    return ServiceReadinessItem(
        service=to_service_summary(svc),
        outcome=elig.outcome,
        summary=elig.summary,
        rule_breakdown=elig.rule_breakdown,
        missing_items=elig.missing_items,
        matched_documents=suggestions,
        prefilled_form=prefill,
        verified_fields=verified_for_rule,
        ready_to_apply=(
            elig.outcome == "Eligible" and all(s.status == "READY" for s in suggestions)
        ),
    )


@router.get("/readiness", response_model=ServiceReadinessListResponse)
async def list_scheme_readiness(
    current_user: User = Depends(require_citizen),
    db: AsyncSession = Depends(get_db),
) -> ServiceReadinessListResponse:
    assert current_user.citizen is not None
    profile = await db.scalar(
        select(CitizenProfile).where(CitizenProfile.citizen_id == current_user.citizen.id)
    )
    docs = list(
        (
            await db.scalars(
                select(Document)
                .options(selectinload(Document.extraction))
                .where(Document.citizen_id == current_user.citizen.id)
                .order_by(desc(Document.created_at))
            )
        ).all()
    )
    svcs = (
        await db.scalars(
            select(Service)
            .options(selectinload(Service.rules))
            .where(Service.is_active.is_(True))
            .order_by(Service.name.asc())
        )
    ).all()
    items = [
        item
        for svc in svcs
        if (item := _build_readiness_item(svc, profile=profile, documents=docs)) is not None
    ]
    items.sort(key=lambda i: (not i.ready_to_apply, i.outcome != "Eligible", i.service.name))
    return ServiceReadinessListResponse(items=items, total=len(items))


@router.get("/{slug}/readiness", response_model=ServiceReadinessItem)
async def get_scheme_readiness(
    slug: str,
    current_user: User = Depends(require_citizen),
    db: AsyncSession = Depends(get_db),
) -> ServiceReadinessItem:
    assert current_user.citizen is not None
    svc = await db.scalar(
        select(Service)
        .options(selectinload(Service.rules))
        .where(Service.slug == slug, Service.is_active.is_(True))
    )
    if svc is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Service not found.")
    profile = await db.scalar(
        select(CitizenProfile).where(CitizenProfile.citizen_id == current_user.citizen.id)
    )
    docs = list(
        (
            await db.scalars(
                select(Document)
                .options(selectinload(Document.extraction))
                .where(Document.citizen_id == current_user.citizen.id)
                .order_by(desc(Document.created_at))
            )
        ).all()
    )
    item = _build_readiness_item(svc, profile=profile, documents=docs)
    if item is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="Service has no active rules."
        )
    return item


@router.get("/{slug}", response_model=ServiceSummary)
async def get_service_by_slug(
    slug: str,
    db: AsyncSession = Depends(get_db),
) -> ServiceSummary:
    svc = await db.scalar(
        select(Service)
        .options(selectinload(Service.rules))
        .where(Service.slug == slug, Service.is_active.is_(True))
    )
    if svc is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Service not found.")
    return to_service_summary(svc)


@router.post("/{slug}/refresh-sources", response_model=ServiceRefreshResponse)
async def refresh_service_sources(
    slug: str,
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ServiceRefreshResponse:
    svc = await db.scalar(select(Service).where(Service.slug == slug, Service.is_active.is_(True)))
    if svc is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Service not found.")
    if not svc.source_url:
        return ServiceRefreshResponse(
            slug=svc.slug,
            ok=False,
            fallback_used=True,
            source_url=None,
            source_verified_at=svc.source_verified_at,
            excerpt="",
            message="No source URL configured for this service.",
        )

    res = await get_cached_or_fetch(
        db,
        kind="scrape",
        target=svc.source_url,
        fetcher=scrape_official_url,
    )
    if res.ok:
        svc.source_verified_at = res.retrieved_at
    await db.commit()
    await db.refresh(svc)

    return ServiceRefreshResponse(
        slug=svc.slug,
        ok=res.ok,
        fallback_used=res.fallback_used,
        source_url=svc.source_url,
        source_verified_at=svc.source_verified_at,
        excerpt=res.content[:800],
        message=res.error,
    )
