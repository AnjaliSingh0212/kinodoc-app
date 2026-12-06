from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.heartbeat import emit_heartbeat_once
from app.db.session import get_db

router = APIRouter(tags=["System"])


@router.get("/health")
async def health_check(db: AsyncSession = Depends(get_db)) -> dict[str, object]:
    settings = get_settings()
    await db.execute(text("SELECT 1"))
    return {
        "status": "ok",
        "app": settings.app_name,
        "environment": settings.environment,
        "database": "connected",
        "synthetic_demo_mode": True,
    }


@router.get("/health/heartbeat")
async def health_heartbeat(db: AsyncSession = Depends(get_db)) -> dict[str, object]:
    return await emit_heartbeat_once(db)
