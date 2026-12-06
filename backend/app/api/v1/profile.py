from __future__ import annotations

from datetime import UTC, date, datetime
from decimal import Decimal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.deps import require_citizen
from app.core.state_machine import CONSENT_SM, EXTRACTION_REVIEW_SM
from app.db.session import get_db
from app.models import AuditLog, CitizenProfile, ConsentRecord, Document, User
from app.schemas.profile import (
    ApplyExtractionRequest,
    CitizenProfileResponse,
    ConsentCreateRequest,
    ConsentSummary,
    ProfileUpdateRequest,
)
from app.services.eligibility import _compute_age
from app.services.ocr_pipeline import ALLOWED_DOCUMENT_TYPES

router = APIRouter(prefix="/profile", tags=["Citizen Profile"])

COMPLETENESS_FIELDS = [
    "full_name",
    "date_of_birth",
    "annual_income_inr",
    "state",
    "district",
    "address_line",
    "pincode",
    "residency_years",
]


def _build_profile_response(
    profile: CitizenProfile,
    consents: list[ConsentRecord],
) -> CitizenProfileResponse:
    missing = [f for f in COMPLETENESS_FIELDS if getattr(profile, f) in (None, "")]
    filled = len(COMPLETENESS_FIELDS) - len(missing)
    pct = round((filled / len(COMPLETENESS_FIELDS)) * 100)
    computed_age = (
        _compute_age(profile.date_of_birth, date.today()) if profile.date_of_birth else None
    )
    extra = dict(profile.extra_attributes_json or {})
    active_terms = next(
        (c for c in consents if c.scope == "account_terms" and c.revoked_at is None),
        None,
    )
    terms_accepted_at = active_terms.granted_at if active_terms else None
    return CitizenProfileResponse(
        id=profile.id,
        citizen_id=profile.citizen_id,
        full_name=profile.full_name,
        date_of_birth=profile.date_of_birth,
        computed_age=computed_age,
        gender=profile.gender,
        annual_income_inr=(
            float(profile.annual_income_inr) if profile.annual_income_inr is not None else None
        ),
        state=profile.state,
        district=profile.district,
        address_line=profile.address_line,
        pincode=profile.pincode,
        residency_years=profile.residency_years,
        preferred_language=profile.preferred_language,
        avatar_url=extra.get("avatar_url"),
        terms_accepted=bool(active_terms is not None or extra.get("terms_accepted_at")),
        terms_accepted_at=terms_accepted_at,
        completeness_percent=pct,
        missing_fields=missing,
        verified_facts=dict(profile.verified_facts_json or {}),
        consents=[
            ConsentSummary(
                id=c.id,
                scope=c.scope,
                application_id=c.application_id,
                consent_text=c.consent_text,
                granted_at=c.granted_at,
                revoked_at=c.revoked_at,
                channel=c.channel,
            )
            for c in consents
        ],
        updated_at=profile.updated_at,
    )


async def _load_profile_and_consents(
    db: AsyncSession, citizen_id: UUID
) -> tuple[CitizenProfile, list[ConsentRecord]]:
    profile = await db.scalar(select(CitizenProfile).where(CitizenProfile.citizen_id == citizen_id))
    if profile is None:
        profile = CitizenProfile(citizen_id=citizen_id)
        db.add(profile)
        await db.flush()
    consents = list(
        (
            await db.scalars(
                select(ConsentRecord)
                .where(ConsentRecord.citizen_id == citizen_id)
                .order_by(desc(ConsentRecord.granted_at))
            )
        ).all()
    )
    return profile, consents


@router.get("", response_model=CitizenProfileResponse)
async def get_my_profile(
    current_user: User = Depends(require_citizen),
    db: AsyncSession = Depends(get_db),
) -> CitizenProfileResponse:
    assert current_user.citizen is not None
    profile, consents = await _load_profile_and_consents(db, current_user.citizen.id)
    return _build_profile_response(profile, consents)


@router.put("", response_model=CitizenProfileResponse)
async def update_my_profile(
    payload: ProfileUpdateRequest,
    current_user: User = Depends(require_citizen),
    db: AsyncSession = Depends(get_db),
) -> CitizenProfileResponse:
    assert current_user.citizen is not None
    profile, consents = await _load_profile_and_consents(db, current_user.citizen.id)

    updates = payload.model_dump(exclude_unset=True)
    _unset = object()
    avatar_update = updates.pop("avatar_url", _unset)
    accept_terms = updates.pop("accept_terms", None)

    if avatar_update is not _unset:
        extra = dict(profile.extra_attributes_json or {})
        if avatar_update:
            allowed_prefix = (
                avatar_update.startswith("preset:")
                or avatar_update.startswith("data:image/png;base64,")
                or avatar_update.startswith("data:image/jpeg;base64,")
                or avatar_update.startswith("data:image/webp;base64,")
            )
            if not allowed_prefix:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Unsupported profile image format. Use PNG, JPEG, WebP, or a preset avatar.",
                )
            extra["avatar_url"] = avatar_update
        else:
            extra.pop("avatar_url", None)
        profile.extra_attributes_json = extra

    if accept_terms is True:
        has_active_terms = any(
            c.scope == "account_terms" and c.revoked_at is None for c in consents
        )
        if not has_active_terms:
            new_consent = ConsentRecord(
                citizen_id=current_user.citizen.id,
                scope="account_terms",
                consent_text="Accepted Kinodoc terms of use and citizen locker sharing consent.",
                channel="web",
            )
            db.add(new_consent)
            consents.insert(0, new_consent)
        extra = dict(profile.extra_attributes_json or {})
        extra["terms_accepted_at"] = datetime.now(UTC).isoformat()
        profile.extra_attributes_json = extra

    verified = dict(profile.verified_facts_json or {})
    invalidated_fields: list[str] = []
    for field_name, val in updates.items():
        if field_name in verified:
            prev_verified = verified[field_name].get("value")
            norm_val = (
                val.isoformat()
                if hasattr(val, "isoformat")
                else (float(val) if isinstance(val, Decimal) else val)
            )
            if str(prev_verified) != str(norm_val):
                verified.pop(field_name, None)
                invalidated_fields.append(field_name)
        setattr(profile, field_name, val)

    if invalidated_fields:
        profile.verified_facts_json = verified
        db.add(
            AuditLog(
                actor_id=current_user.id,
                actor_role="citizen",
                action="profile.verified_claim_invalidated",
                resource_type="citizen_profile",
                resource_id=str(profile.id),
                metadata_json={"invalidated_fields": sorted(invalidated_fields)},
            )
        )

    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_role="citizen",
            action="profile.updated",
            resource_type="citizen_profile",
            resource_id=str(profile.id),
            metadata_json={"updated_fields": sorted(updates.keys())},
        )
    )
    await db.commit()
    await db.refresh(profile)
    return _build_profile_response(profile, consents)


async def apply_extraction_for_citizen(
    db: AsyncSession,
    *,
    citizen_id: UUID,
    document_id: UUID,
    payload: ApplyExtractionRequest,
    actor_user: User,
    actor_role: str = "citizen",
) -> CitizenProfileResponse:
    doc = await db.scalar(
        select(Document)
        .options(selectinload(Document.extraction))
        .where(
            Document.id == document_id,
            Document.citizen_id == citizen_id,
        )
    )
    if doc is None or doc.extraction is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Document or extraction not found.",
        )

    if doc.extraction.review_status not in ("CONFIRMED", "CORRECTED"):
        if not payload.confirm_document:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Review and confirm extracted fields before applying them to your profile.",
            )
        target_status = "CORRECTED" if payload.overrides else "CONFIRMED"
        doc.extraction.review_status = EXTRACTION_REVIEW_SM.transition(
            entity_id=str(doc.id),
            current=doc.extraction.review_status,
            target=target_status,
        )
        doc.extraction.reviewed_at = datetime.now(UTC)

    if payload.document_type is not None:
        dt = payload.document_type.strip().upper()
        if dt not in ALLOWED_DOCUMENT_TYPES:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Unsupported document_type. Allowed: {sorted(ALLOWED_DOCUMENT_TYPES)}",
            )
        doc.document_type = dt
    if payload.custom_label is not None:
        doc.custom_label = payload.custom_label.strip()[:120] or None

    norm = dict(doc.extraction.normalized_data_json or {})
    if payload.overrides:
        norm.update(payload.overrides)
        doc.extraction.normalized_data_json = norm

    mapping: dict[str, object] = {}
    if norm.get("person_name"):
        mapping["full_name"] = norm["person_name"]
    if norm.get("date_of_birth"):
        mapping["date_of_birth"] = date.fromisoformat(str(norm["date_of_birth"])[:10])
    if norm.get("gender"):
        mapping["gender"] = str(norm["gender"])[:32]
    if norm.get("annual_income_inr") is not None:
        mapping["annual_income_inr"] = Decimal(str(norm["annual_income_inr"]))
    if norm.get("state"):
        mapping["state"] = norm["state"]
    if norm.get("district"):
        mapping["district"] = norm["district"]
    if norm.get("address"):
        mapping["address_line"] = norm["address"]
    if norm.get("pincode"):
        mapping["pincode"] = norm["pincode"]
    if norm.get("residency_years") is not None:
        mapping["residency_years"] = int(norm["residency_years"])
    if payload.overrides:
        for ok_key in ("full_name", "address_line", "gender", "state", "district", "pincode"):
            if payload.overrides.get(ok_key) not in (None, ""):
                mapping[ok_key] = str(payload.overrides[ok_key]).strip()
        if payload.overrides.get("date_of_birth"):
            mapping["date_of_birth"] = date.fromisoformat(
                str(payload.overrides["date_of_birth"])[:10]
            )
        if payload.overrides.get("annual_income_inr") not in (None, ""):
            mapping["annual_income_inr"] = Decimal(str(payload.overrides["annual_income_inr"]))
        if payload.overrides.get("residency_years") not in (None, ""):
            mapping["residency_years"] = int(payload.overrides["residency_years"])

    selected = set(payload.fields) if payload.fields is not None else set(mapping.keys())
    profile, consents = await _load_profile_and_consents(db, citizen_id)
    applied_fields: list[str] = []
    for key, value in mapping.items():
        if key in selected:
            setattr(profile, key, value)
            applied_fields.append(key)

    db.add(
        AuditLog(
            actor_id=actor_user.id,
            actor_role=actor_role,
            action="profile.applied_extraction",
            resource_type="citizen_profile",
            resource_id=str(profile.id),
            metadata_json={
                "citizen_id": str(citizen_id),
                "source_document_id": str(document_id),
                "applied_fields": applied_fields,
            },
        )
    )
    await db.commit()
    await db.refresh(profile)
    return _build_profile_response(profile, consents)


@router.post("/apply-extraction/{document_id}", response_model=CitizenProfileResponse)
async def apply_document_extraction_to_profile(
    document_id: UUID,
    payload: ApplyExtractionRequest,
    current_user: User = Depends(require_citizen),
    db: AsyncSession = Depends(get_db),
) -> CitizenProfileResponse:
    assert current_user.citizen is not None
    return await apply_extraction_for_citizen(
        db,
        citizen_id=current_user.citizen.id,
        document_id=document_id,
        payload=payload,
        actor_user=current_user,
        actor_role="citizen",
    )


@router.post("/consents", response_model=ConsentSummary, status_code=status.HTTP_201_CREATED)
async def record_consent(
    payload: ConsentCreateRequest,
    current_user: User = Depends(require_citizen),
    db: AsyncSession = Depends(get_db),
) -> ConsentSummary:
    assert current_user.citizen is not None
    consent = ConsentRecord(
        citizen_id=current_user.citizen.id,
        scope=payload.scope,
        application_id=payload.application_id,
        consent_text=payload.consent_text,
        channel="web",
    )
    db.add(consent)
    await db.flush()
    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_role="citizen",
            action="citizen.consent_recorded",
            resource_type="consent_record",
            resource_id=str(consent.id),
            metadata_json={"scope": payload.scope},
        )
    )
    await db.commit()
    await db.refresh(consent)
    return ConsentSummary(
        id=consent.id,
        scope=consent.scope,
        application_id=consent.application_id,
        consent_text=consent.consent_text,
        granted_at=consent.granted_at,
        revoked_at=consent.revoked_at,
        channel=consent.channel,
    )


@router.post("/consents/{consent_id}/revoke", response_model=ConsentSummary)
async def revoke_consent(
    consent_id: UUID,
    current_user: User = Depends(require_citizen),
    db: AsyncSession = Depends(get_db),
) -> ConsentSummary:
    assert current_user.citizen is not None
    consent = await db.scalar(
        select(ConsentRecord).where(
            ConsentRecord.id == consent_id,
            ConsentRecord.citizen_id == current_user.citizen.id,
        )
    )
    if consent is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Consent record not found."
        )

    current_state = "ACTIVE" if consent.revoked_at is None else "REVOKED"
    CONSENT_SM.transition(entity_id=str(consent.id), current=current_state, target="REVOKED")
    consent.revoked_at = datetime.now(UTC)
    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_role="citizen",
            action="citizen.consent_revoked",
            resource_type="consent_record",
            resource_id=str(consent.id),
            metadata_json={"scope": consent.scope},
        )
    )
    await db.commit()
    await db.refresh(consent)
    return ConsentSummary(
        id=consent.id,
        scope=consent.scope,
        application_id=consent.application_id,
        consent_text=consent.consent_text,
        granted_at=consent.granted_at,
        revoked_at=consent.revoked_at,
        channel=consent.channel,
    )
