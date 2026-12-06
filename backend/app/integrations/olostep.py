from __future__ import annotations

import hashlib
import logging
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.db.session import AsyncSessionLocal
from app.models import OlostepCache

logger = logging.getLogger(__name__)

OLOSTEP_BASE_URL = "https://api.olostep.com/v1"


@dataclass(slots=True)
class OlostepResponse:
    ok: bool
    source_url: str | None
    content: str
    sources: list[str] = field(default_factory=list)
    retrieved_at: datetime = field(default_factory=lambda: datetime.now(UTC))
    fallback_used: bool = False
    cached: bool = False
    error: str | None = None


def _build_cache_key(kind: str, target: str) -> str:
    digest = hashlib.sha256(target.strip().encode("utf-8")).hexdigest()[:48]
    return f"{kind}:{digest}"


async def get_cached_or_fetch(
    db: AsyncSession | None,
    *,
    kind: str,
    target: str,
    fetcher: Callable[[str], Awaitable[OlostepResponse]],
    ttl_hours: int = 24,
) -> OlostepResponse:
    """Serve fresh Olostep results from Postgres TTL cache; fall back to stale cache on error."""
    cache_key = _build_cache_key(kind, target)
    now = datetime.now(UTC)

    async def _run_with_session(session: AsyncSession) -> OlostepResponse:
        row = await session.scalar(select(OlostepCache).where(OlostepCache.cache_key == cache_key))
        if row is not None and row.expires_at > now:
            return OlostepResponse(
                ok=True,
                source_url=row.sources_json[0] if row.sources_json else None,
                content=row.content,
                sources=[str(s) for s in (row.sources_json or [])],
                retrieved_at=row.fetched_at,
                fallback_used=False,
                cached=True,
            )

        live = await fetcher(target)
        if live.ok and live.content:
            expires = now + timedelta(hours=ttl_hours)
            if row is None:
                session.add(
                    OlostepCache(
                        cache_key=cache_key,
                        kind=kind,
                        target=target[:1000],
                        content=live.content,
                        sources_json=live.sources,
                        fetched_at=live.retrieved_at,
                        expires_at=expires,
                    )
                )
            else:
                row.content = live.content
                row.sources_json = live.sources
                row.fetched_at = live.retrieved_at
                row.expires_at = expires
            await session.flush()
            return live

        if row is not None:
            return OlostepResponse(
                ok=True,
                source_url=row.sources_json[0] if row.sources_json else None,
                content=row.content,
                sources=[str(s) for s in (row.sources_json or [])],
                retrieved_at=row.fetched_at,
                fallback_used=True,
                cached=True,
                error=f"Serving cached copy after live lookup failed ({live.error}).",
            )
        return live

    if db is not None:
        return await _run_with_session(db)

    try:
        async with AsyncSessionLocal() as session:
            res = await _run_with_session(session)
            await session.commit()
            return res
    except Exception:
        return await fetcher(target)


async def scrape_official_url(url: str, *, timeout_seconds: float = 6.0) -> OlostepResponse:
    """Fetch public service page markdown via Olostep /v1/scrapes without sending citizen PII."""
    settings = get_settings()
    if not settings.olostep_api_key:
        return OlostepResponse(
            ok=False,
            source_url=url,
            content="",
            fallback_used=True,
            error="OLOSTEP API key is not configured; using catalog baseline.",
        )

    headers = {
        "Authorization": f"Bearer {settings.olostep_api_key}",
        "Content-Type": "application/json",
    }
    payload: dict[str, Any] = {
        "url_to_scrape": url,
        "formats": ["markdown"],
    }

    try:
        async with httpx.AsyncClient(timeout=timeout_seconds) as client:
            resp = await client.post(
                f"{OLOSTEP_BASE_URL}/scrapes",
                headers=headers,
                json=payload,
            )
            resp.raise_for_status()
            data = resp.json()
            result = data.get("result") or data
            markdown = str(result.get("markdown_content") or result.get("markdown") or "")
            return OlostepResponse(
                ok=True,
                source_url=url,
                content=markdown[:6000],
                sources=[url],
            )
    except Exception as exc:
        logger.warning("Olostep scrape failed for %s: %s", url, type(exc).__name__)
        return OlostepResponse(
            ok=False,
            source_url=url,
            content="",
            fallback_used=True,
            error=f"Olostep unavailable ({type(exc).__name__}); using configured source metadata.",
        )


async def search_public_guidance(query: str, *, timeout_seconds: float = 6.0) -> OlostepResponse:
    """Retrieve public government service guidance via Olostep /v1/answers (no citizen PII)."""
    settings = get_settings()
    if not settings.olostep_api_key:
        return OlostepResponse(
            ok=False,
            source_url=None,
            content="",
            fallback_used=True,
            error="OLOSTEP API key is not configured.",
        )

    headers = {
        "Authorization": f"Bearer {settings.olostep_api_key}",
        "Content-Type": "application/json",
    }
    task = (
        "Answer strictly using official Indian government portals (.gov.in) when available "
        f"and include official source URLs. Topic: {query}"
    )

    try:
        async with httpx.AsyncClient(timeout=timeout_seconds) as client:
            resp = await client.post(
                f"{OLOSTEP_BASE_URL}/answers",
                headers=headers,
                json={"task": task},
            )
            resp.raise_for_status()
            data = resp.json()
            result = data.get("result") or data
            answer = str(
                result.get("json_content") or result.get("answer") or result.get("text") or ""
            )
            raw_sources = result.get("sources") or data.get("sources") or []
            sources = [str(s) for s in raw_sources if s]
            return OlostepResponse(
                ok=True,
                source_url=sources[0] if sources else None,
                content=answer[:4000],
                sources=sources,
            )
    except Exception as exc:
        logger.warning("Olostep answer lookup failed: %s", type(exc).__name__)
        return OlostepResponse(
            ok=False,
            source_url=None,
            content="",
            fallback_used=True,
            error=f"Olostep lookup unavailable ({type(exc).__name__}).",
        )
