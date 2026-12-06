from __future__ import annotations

import hashlib
import hmac
import json
import logging
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.state_machine import WORKFLOW_EVENT_SM
from app.models import WorkflowEventLog

logger = logging.getLogger(__name__)


def build_n8n_signature(payload_bytes: bytes, secret: str) -> str:
    return hmac.new(secret.encode("utf-8"), payload_bytes, hashlib.sha256).hexdigest()


async def dispatch_workflow_event(
    db: AsyncSession,
    *,
    event_type: str,
    application_id: UUID | None,
    idempotency_key: str,
    payload: dict[str, Any],
    timeout_seconds: float = 5.0,
) -> WorkflowEventLog:
    """Emit a signed, idempotent workflow event to n8n without mutating authoritative state."""
    existing = await db.scalar(
        select(WorkflowEventLog).where(WorkflowEventLog.idempotency_key == idempotency_key)
    )
    if existing is not None:
        return existing

    settings = get_settings()
    event_body = {
        "event_type": event_type,
        "idempotency_key": idempotency_key,
        "application_id": str(application_id) if application_id else None,
        "timestamp": datetime.now(UTC).isoformat(),
        "data": payload,
    }
    log_row = WorkflowEventLog(
        idempotency_key=idempotency_key,
        event_type=event_type,
        application_id=application_id,
        payload_json=event_body,
        status="PENDING",
        attempts=0,
    )
    db.add(log_row)
    await db.flush()

    webhook_url = f"{settings.n8n_webhook_base_url.rstrip('/')}/kinodoc-events"
    await _deliver_event_log(
        log_row,
        webhook_url=webhook_url,
        secret=settings.n8n_webhook_secret,
        timeout_seconds=timeout_seconds,
    )
    return log_row


async def _deliver_event_log(
    log_row: WorkflowEventLog,
    *,
    webhook_url: str,
    secret: str,
    timeout_seconds: float = 5.0,
) -> bool:
    """Sign canonical JSON payload with HMAC-SHA256 and deliver to n8n webhook."""
    raw_bytes = json.dumps(log_row.payload_json, separators=(",", ":"), sort_keys=True).encode(
        "utf-8"
    )
    signature = build_n8n_signature(raw_bytes, secret)
    log_row.attempts += 1
    try:
        async with httpx.AsyncClient(timeout=timeout_seconds) as client:
            resp = await client.post(
                webhook_url,
                content=raw_bytes,
                headers={
                    "Content-Type": "application/json",
                    "X-Kinodoc-Idempotency-Key": log_row.idempotency_key,
                    "X-Kinodoc-Signature": signature,
                },
            )
            resp.raise_for_status()
        log_row.status = WORKFLOW_EVENT_SM.transition(
            entity_id=log_row.idempotency_key,
            current=log_row.status,
            target="DELIVERED",
        )
        log_row.delivered_at = datetime.now(UTC)
        log_row.last_error = None
        return True
    except Exception as exc:
        log_row.status = WORKFLOW_EVENT_SM.transition(
            entity_id=log_row.idempotency_key,
            current=log_row.status,
            target="FAILED",
            note=type(exc).__name__,
        )
        log_row.last_error = f"{type(exc).__name__}: {str(exc)[:300]}"
        logger.warning(
            "n8n webhook delivery failed for event=%s key=%s (%s); application state unchanged.",
            log_row.event_type,
            log_row.idempotency_key,
            type(exc).__name__,
        )
        return False


async def retry_failed_workflow_events(
    db: AsyncSession,
    *,
    limit: int = 25,
    max_attempts: int = 5,
    timeout_seconds: float = 5.0,
) -> dict[str, int]:
    """Retry persisted FAILED n8n outbox events without mutating application records."""
    settings = get_settings()
    webhook_url = f"{settings.n8n_webhook_base_url.rstrip('/')}/kinodoc-events"
    rows = list(
        (
            await db.scalars(
                select(WorkflowEventLog)
                .where(
                    WorkflowEventLog.status == "FAILED",
                    WorkflowEventLog.attempts < max_attempts,
                )
                .order_by(WorkflowEventLog.created_at.asc())
                .limit(limit)
            )
        ).all()
    )
    delivered = 0
    failed = 0
    for row in rows:
        ok = await _deliver_event_log(
            row,
            webhook_url=webhook_url,
            secret=settings.n8n_webhook_secret,
            timeout_seconds=timeout_seconds,
        )
        if ok:
            delivered += 1
        else:
            failed += 1
    return {"checked": len(rows), "delivered": delivered, "failed": failed}
