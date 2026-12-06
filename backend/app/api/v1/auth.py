from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.deps import get_current_user
from app.core.config import get_settings
from app.core.security import create_access_token, hash_password, verify_password
from app.db.session import get_db
from app.models import AuditLog, Citizen, CitizenProfile, ConsentRecord, User
from app.schemas.auth import (
    CitizenRegisterRequest,
    KendraOperatorSummary,
    LoginRequest,
    OfficerSummary,
    TokenResponse,
    UserSummary,
)

router = APIRouter(prefix="/auth", tags=["Authentication"])


def _to_user_summary(user: User) -> UserSummary:
    officer_summary = None
    if user.officer is not None:
        officer_summary = OfficerSummary(
            id=user.officer.id,
            full_name=user.officer.full_name,
            department=user.officer.department,
            badge_code=user.officer.badge_code,
        )
    operator_summary = None
    if user.kendra_operator is not None:
        operator_summary = KendraOperatorSummary(
            id=user.kendra_operator.id,
            full_name=user.kendra_operator.full_name,
            centre_name=user.kendra_operator.centre_name,
            csc_code=user.kendra_operator.csc_code,
            district=user.kendra_operator.district,
            state=user.kendra_operator.state,
        )
    return UserSummary(
        id=user.id,
        email=user.email,
        phone=user.phone,
        role=user.role,
        is_active=user.is_active,
        created_at=user.created_at,
        citizen_id=user.citizen.id if user.citizen is not None else None,
        officer=officer_summary,
        kendra_operator=operator_summary,
    )


@router.post("/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
async def register_citizen(
    payload: CitizenRegisterRequest,
    db: AsyncSession = Depends(get_db),
) -> TokenResponse:
    email_norm = payload.email.strip().lower()
    existing = await db.scalar(select(User).where(User.email == email_norm))
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )
    if payload.phone:
        existing_phone = await db.scalar(select(User).where(User.phone == payload.phone.strip()))
        if existing_phone is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="An account with this phone number already exists.",
            )

    user = User(
        email=email_norm,
        phone=payload.phone.strip() if payload.phone else None,
        password_hash=hash_password(payload.password),
        role="citizen",
        is_active=True,
    )
    db.add(user)
    await db.flush()

    citizen = Citizen(user_id=user.id)
    db.add(citizen)
    await db.flush()

    profile = CitizenProfile(
        citizen_id=citizen.id,
        full_name=payload.full_name.strip() if payload.full_name else None,
        preferred_language=payload.preferred_language,
    )
    consent = ConsentRecord(
        citizen_id=citizen.id,
        scope="account_terms",
        consent_text="Accepted Kinodoc prototype terms and synthetic demonstration notice.",
        channel="web",
    )
    audit = AuditLog(
        actor_id=user.id,
        actor_role="citizen",
        action="citizen.registered",
        resource_type="user",
        resource_id=str(user.id),
        metadata_json={"preferred_language": payload.preferred_language},
    )
    db.add_all([profile, consent, audit])
    await db.commit()

    refreshed = await db.scalar(
        select(User)
        .options(
            selectinload(User.citizen),
            selectinload(User.officer),
            selectinload(User.kendra_operator),
        )
        .where(User.id == user.id)
    )
    settings = get_settings()
    token = create_access_token(user_id=user.id, role=user.role)
    return TokenResponse(
        access_token=token,
        expires_in_minutes=settings.jwt_expiration_minutes,
        user=_to_user_summary(refreshed or user),
    )


@router.post("/login", response_model=TokenResponse)
async def login(
    payload: LoginRequest,
    db: AsyncSession = Depends(get_db),
) -> TokenResponse:
    email_norm = payload.email.strip().lower()
    user = await db.scalar(
        select(User)
        .options(
            selectinload(User.citizen),
            selectinload(User.officer),
            selectinload(User.kendra_operator),
        )
        .where(User.email == email_norm)
    )
    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account has been deactivated.",
        )

    db.add(
        AuditLog(
            actor_id=user.id,
            actor_role=user.role,
            action="user.login",
            resource_type="user",
            resource_id=str(user.id),
            metadata_json={},
        )
    )
    await db.commit()

    settings = get_settings()
    token = create_access_token(user_id=user.id, role=user.role)
    return TokenResponse(
        access_token=token,
        expires_in_minutes=settings.jwt_expiration_minutes,
        user=_to_user_summary(user),
    )


@router.post("/logout", status_code=status.HTTP_200_OK)
async def logout(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_role=current_user.role,
            action="user.logout",
            resource_type="user",
            resource_id=str(current_user.id),
            metadata_json={},
        )
    )
    await db.commit()
    return {"status": "logged_out"}


@router.get("/me", response_model=UserSummary)
async def get_me(current_user: User = Depends(get_current_user)) -> UserSummary:
    return _to_user_summary(current_user)
