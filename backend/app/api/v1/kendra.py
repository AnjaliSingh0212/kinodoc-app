from __future__ import annotations

from secrets import token_hex
from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from pydantic import BaseModel, Field
from sqlalchemy import desc, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.deps import require_operator
from app.api.v1.applications import (
    _run_submission_pipeline,
    create_application_draft_for_citizen,
    serialize_application,
)
from app.api.v1.documents import to_document_summary, upload_document_for_citizen
from app.api.v1.profile import _build_profile_response, apply_extraction_for_citizen
from app.api.v1.services import _build_readiness_item
from app.core.security import hash_password
from app.db.session import get_db
from app.models import (
    Application,
    AuditLog,
    Citizen,
    CitizenProfile,
    ConsentRecord,
    Document,
    Service,
    User,
)
from app.schemas.application import (
    ApplicationCreateRequest,
    ApplicationListResponse,
    ApplicationSummary,
)
from app.schemas.document import DocumentSummary, DocumentUploadResponse
from app.schemas.profile import ApplyExtractionRequest, CitizenProfileResponse
from app.schemas.service import ServiceReadinessItem

router = APIRouter(prefix="/kendra", tags=["Seva Kendra Counter"])


class KendraCitizenLookupItem(BaseModel):
    citizen_id: UUID
    full_name: str | None
    masked_phone: str | None
    email: str
    state: str | None
    district: str | None
    doc_count: int


class KendraOnboardRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=200)
    phone: str = Field(min_length=8, max_length=32)
    email: str | None = Field(default=None, max_length=255)
    preferred_language: str = Field(default="en", pattern="^(en|hi|mr)$")
    consent_confirmed: bool = False
    consent_otp: str | None = Field(default="000000", max_length=12)


class KendraCitizenWorkspaceSummary(BaseModel):
    citizen_id: UUID
    profile: CitizenProfileResponse
    documents: list[DocumentSummary]
    readiness: list[ServiceReadinessItem]


def _mask_phone(phone: str | None) -> str | None:
    if not phone or len(phone) < 4:
        return phone
    return f"{'*' * (len(phone) - 4)}{phone[-4:]}"


async def _get_citizen_or_404(db: AsyncSession, citizen_id: UUID) -> Citizen:
    citizen = await db.scalar(
        select(Citizen)
        .options(selectinload(Citizen.profile), selectinload(Citizen.consents))
        .where(Citizen.id == citizen_id)
    )
    if citizen is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Citizen not found.")
    return citizen


@router.get("/citizens/lookup", response_model=list[KendraCitizenLookupItem])
async def lookup_walk_in_citizens(
    q: str = Query(min_length=2, max_length=120),
    _: User = Depends(require_operator),
    db: AsyncSession = Depends(get_db),
) -> list[KendraCitizenLookupItem]:
    needle = f"%{q.strip()}%"
    users = (
        await db.scalars(
            select(User)
            .options(selectinload(User.citizen).selectinload(Citizen.profile))
            .where(
                User.role == "citizen",
                or_(User.phone.ilike(needle), User.email.ilike(needle)),
            )
            .limit(10)
        )
    ).all()
    if not users:
        prof_rows = (
            await db.scalars(
                select(CitizenProfile)
                .where(CitizenProfile.full_name.ilike(needle))
                .limit(10)
            )
        ).all()
        c_ids = [p.citizen_id for p in prof_rows]
        if c_ids:
            users = (
                await db.scalars(
                    select(User)
                    .join(Citizen, Citizen.user_id == User.id)
                    .options(selectinload(User.citizen).selectinload(Citizen.profile))
                    .where(Citizen.id.in_(c_ids))
                )
            ).all()

    out: list[KendraCitizenLookupItem] = []
    for u in users:
        if u.citizen is None:
            continue
        docs = (
            await db.scalars(select(Document.id).where(Document.citizen_id == u.citizen.id))
        ).all()
        prof = u.citizen.profile
        out.append(
            KendraCitizenLookupItem(
                citizen_id=u.citizen.id,
                full_name=prof.full_name if prof else None,
                masked_phone=_mask_phone(u.phone),
                email=u.email,
                state=prof.state if prof else None,
                district=prof.district if prof else None,
                doc_count=len(docs),
            )
        )
    return out


@router.post("/citizens/onboard", response_model=KendraCitizenWorkspaceSummary)
async def onboard_or_open_walk_in_citizen(
    payload: KendraOnboardRequest,
    current_user: User = Depends(require_operator),
    db: AsyncSession = Depends(get_db),
) -> KendraCitizenWorkspaceSummary:
    assert current_user.kendra_operator is not None
    if not payload.consent_confirmed:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="In-person citizen consent is required at the Seva Kendra counter.",
        )
    otp = (payload.consent_otp or "000000").strip()
    if otp != "000000":
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Invalid walk-in verification OTP (demo simulation expects 000000).",
        )

    phone_clean = payload.phone.strip()
    email_clean = (
        payload.email.strip().lower()
        if payload.email and payload.email.strip()
        else f"walkin.{phone_clean.replace('+', '')}@kendra.kinodoc.in"
    )
    user = await db.scalar(
        select(User)
        .options(selectinload(User.citizen))
        .where(or_(User.phone == phone_clean, User.email == email_clean))
    )
    action_name = "kendra.citizen_accessed"
    if user is None:
        user = User(
            email=email_clean,
            phone=phone_clean,
            password_hash=hash_password(token_hex(12)),
            role="citizen",
            is_active=True,
        )
        db.add(user)
        await db.flush()
        citizen = Citizen(user_id=user.id)
        db.add(citizen)
        await db.flush()
        db.add(
            CitizenProfile(
                citizen_id=citizen.id,
                full_name=payload.full_name.strip(),
                preferred_language=payload.preferred_language,
            )
        )
        action_name = "kendra.citizen_onboarded"
    else:
        if user.citizen is None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Matching user account is not a citizen account.",
            )
        citizen = user.citizen

    op = current_user.kendra_operator
    db.add(
        ConsentRecord(
            citizen_id=citizen.id,
            scope="seva_kendra_assisted",
            consent_text=(
                f"Citizen granted in-person consent at {op.centre_name} ({op.csc_code})."
            ),
            channel="seva_kendra",
            operator_user_id=current_user.id,
        )
    )
    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_role="operator",
            action=action_name,
            resource_type="citizen",
            resource_id=str(citizen.id),
            metadata_json={"csc_code": op.csc_code, "otp_verified": True},
        )
    )
    await db.commit()
    return await get_walk_in_citizen_workspace(citizen.id, current_user, db)


@router.get("/citizens/{citizen_id}/summary", response_model=KendraCitizenWorkspaceSummary)
async def get_walk_in_citizen_workspace(
    citizen_id: UUID,
    _: User = Depends(require_operator),
    db: AsyncSession = Depends(get_db),
) -> KendraCitizenWorkspaceSummary:
    citizen = await _get_citizen_or_404(db, citizen_id)
    profile = citizen.profile
    if profile is None:
        profile = CitizenProfile(citizen_id=citizen.id)
        db.add(profile)
        await db.commit()
        await db.refresh(profile)

    docs = list(
        (
            await db.scalars(
                select(Document)
                .options(selectinload(Document.extraction))
                .where(Document.citizen_id == citizen.id)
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
    readiness = [
        item
        for svc in svcs
        if (item := _build_readiness_item(svc, profile=profile, documents=docs)) is not None
    ]
    return KendraCitizenWorkspaceSummary(
        citizen_id=citizen.id,
        profile=_build_profile_response(profile, citizen.consents),
        documents=[to_document_summary(d) for d in docs],
        readiness=readiness,
    )


@router.post("/citizens/{citizen_id}/documents/upload", response_model=DocumentUploadResponse)
async def kendra_upload_citizen_document(
    citizen_id: UUID,
    file: UploadFile = File(...),
    document_type: str = Form("AUTO"),
    custom_label: str | None = Form(None),
    current_user: User = Depends(require_operator),
    db: AsyncSession = Depends(get_db),
) -> DocumentUploadResponse:
    citizen = await _get_citizen_or_404(db, citizen_id)
    return await upload_document_for_citizen(
        db,
        citizen_id=citizen.id,
        file=file,
        document_type=document_type,
        custom_label=custom_label,
        actor_user=current_user,
        actor_role="operator",
    )


@router.post(
    "/citizens/{citizen_id}/profile/apply-extraction/{document_id}",
    response_model=CitizenProfileResponse,
)
async def kendra_confirm_and_apply_extraction(
    citizen_id: UUID,
    document_id: UUID,
    payload: ApplyExtractionRequest,
    current_user: User = Depends(require_operator),
    db: AsyncSession = Depends(get_db),
) -> CitizenProfileResponse:
    citizen = await _get_citizen_or_404(db, citizen_id)
    return await apply_extraction_for_citizen(
        db,
        citizen_id=citizen.id,
        document_id=document_id,
        payload=payload,
        actor_user=current_user,
        actor_role="operator",
    )


@router.post("/citizens/{citizen_id}/applications", response_model=ApplicationSummary)
async def kendra_create_citizen_application(
    citizen_id: UUID,
    payload: ApplicationCreateRequest,
    current_user: User = Depends(require_operator),
    db: AsyncSession = Depends(get_db),
) -> ApplicationSummary:
    citizen = await _get_citizen_or_404(db, citizen_id)
    app_row = await create_application_draft_for_citizen(
        db,
        payload=payload,
        citizen=citizen,
        actor_user=current_user,
        actor_role="operator",
        channel="seva_kendra",
        operator_user_id=current_user.id,
    )
    return await serialize_application(db, app_row)


@router.post("/applications/{application_id}/submit", response_model=ApplicationSummary)
async def kendra_submit_citizen_application(
    application_id: UUID,
    current_user: User = Depends(require_operator),
    db: AsyncSession = Depends(get_db),
) -> ApplicationSummary:
    assert current_user.kendra_operator is not None
    app_row = await db.scalar(select(Application).where(Application.id == application_id))
    if app_row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Application not found.")
    citizen = await _get_citizen_or_404(db, app_row.citizen_id)
    op = current_user.kendra_operator
    await _run_submission_pipeline(
        db,
        app_row=app_row,
        citizen=citizen,
        actor_user=current_user,
        actor_role="operator",
        event_type="application.submitted",
        note=f"Submitted at {op.centre_name} ({op.csc_code}).",
    )
    await db.commit()
    await db.refresh(app_row)
    return await serialize_application(db, app_row)


@router.get("/submissions", response_model=ApplicationListResponse)
async def list_kendra_submissions(
    current_user: User = Depends(require_operator),
    db: AsyncSession = Depends(get_db),
) -> ApplicationListResponse:
    rows = (
        await db.scalars(
            select(Application)
            .where(Application.submitted_by_user_id == current_user.id)
            .order_by(desc(Application.updated_at))
            .limit(25)
        )
    ).all()
    items = [await serialize_application(db, r) for r in rows]
    return ApplicationListResponse(items=items, total=len(items))
