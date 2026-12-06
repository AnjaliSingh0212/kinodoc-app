from __future__ import annotations

from uuid import UUID

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.security import decode_access_token
from app.db.session import get_db
from app.models import User

bearer_scheme = HTTPBearer(auto_error=False)


async def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: AsyncSession = Depends(get_db),
) -> User:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication credentials were not provided.",
        )

    try:
        payload = decode_access_token(credentials.credentials)
        user_id = UUID(str(payload["sub"]))
    except (jwt.PyJWTError, KeyError, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired authentication token.",
        ) from exc

    stmt = (
        select(User)
        .options(
            selectinload(User.citizen),
            selectinload(User.officer),
            selectinload(User.kendra_operator),
        )
        .where(User.id == user_id)
    )
    user = await db.scalar(stmt)
    if user is None or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User account is inactive or does not exist.",
        )
    return user


async def require_citizen(current_user: User = Depends(get_current_user)) -> User:
    if current_user.role != "citizen" or current_user.citizen is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Citizen role required for this resource.",
        )
    return current_user


async def require_officer(current_user: User = Depends(get_current_user)) -> User:
    if current_user.role != "officer" or current_user.officer is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Authorized officer role required for this resource.",
        )
    return current_user


async def require_operator(current_user: User = Depends(get_current_user)) -> User:
    if (
        current_user.role != "operator"
        or current_user.kendra_operator is None
        or not current_user.kendra_operator.is_active
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Active Seva Kendra operator role required for this resource.",
        )
    return current_user
