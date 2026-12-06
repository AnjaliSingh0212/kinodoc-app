from __future__ import annotations

import argparse
import asyncio
import logging
import time
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.key_pool import get_gemini_key_pool
from app.core.config import configure_logging
from app.db.session import AsyncSessionLocal
from app.models import Application, Document, WorkflowEventLog

heartbeat_logger = logging.getLogger("kinodoc.heartbeat")
_PROCESS_START = time.monotonic()


async def collect_heartbeat_snapshot(db: AsyncSession) -> dict[str, Any]:
    """Collect live database, key-pool, application queue, document, and n8n metrics."""
    t0 = time.perf_counter()
    await db.execute(text("SELECT 1"))
    db_ms = round((time.perf_counter() - t0) * 1000, 2)

    app_rows = (
        await db.execute(
            select(Application.status, func.count(Application.id)).group_by(Application.status)
        )
    ).all()
    doc_rows = (
        await db.execute(
            select(Document.processing_status, func.count(Document.id)).group_by(
                Document.processing_status
            )
        )
    ).all()
    wf_rows = (
        await db.execute(
            select(WorkflowEventLog.status, func.count(WorkflowEventLog.id)).group_by(
                WorkflowEventLog.status
            )
        )
    ).all()

    pool = get_gemini_key_pool()
    key_states = pool.snapshot()

    return {
        "status": "alive",
        "timestamp": datetime.now(UTC).isoformat(),
        "uptime_seconds": round(time.monotonic() - _PROCESS_START, 1),
        "database": {"status": "ok", "latency_ms": db_ms},
        "gemini_keys": key_states,
        "applications_by_status": {k: int(v) for k, v in app_rows},
        "documents_by_status": {k: int(v) for k, v in doc_rows},
        "workflow_events_by_status": {k: int(v) for k, v in wf_rows},
    }


def format_heartbeat_line(snapshot: dict[str, Any]) -> str:
    keys = snapshot["gemini_keys"]
    healthy_keys = sum(1 for k in keys if k["state"] == "HEALTHY")
    return (
        f"[HEARTBEAT] uptime={snapshot['uptime_seconds']}s "
        f"db={snapshot['database']['status']}({snapshot['database']['latency_ms']}ms) "
        f"keys={healthy_keys}/{len(keys)}_healthy "
        f"apps={snapshot['applications_by_status']} "
        f"docs={snapshot['documents_by_status']} "
        f"n8n={snapshot['workflow_events_by_status']}"
    )


async def emit_heartbeat_once(db: AsyncSession | None = None) -> dict[str, Any]:
    if db is not None:
        snap = await collect_heartbeat_snapshot(db)
    else:
        async with AsyncSessionLocal() as session:
            snap = await collect_heartbeat_snapshot(session)
    heartbeat_logger.info(format_heartbeat_line(snap))
    return snap


async def run_heartbeat_loop(interval_seconds: float, stop_event: asyncio.Event) -> None:
    """Emit periodic CLI heartbeat logs until stop_event is set."""
    if interval_seconds <= 0:
        return
    while not stop_event.is_set():
        try:
            await emit_heartbeat_once()
        except Exception as exc:
            heartbeat_logger.error("[HEARTBEAT] degraded error=%s", type(exc).__name__)
        try:
            await asyncio.wait_for(stop_event.wait(), timeout=interval_seconds)
        except TimeoutError:
            continue


async def _cli_main(interval: float, once: bool) -> None:
    configure_logging()
    if once:
        await emit_heartbeat_once()
        return
    stop_event = asyncio.Event()
    await run_heartbeat_loop(interval, stop_event)


def main() -> None:
    parser = argparse.ArgumentParser(description="Kinodoc CLI heartbeat monitor")
    parser.add_argument("--once", action="store_true", help="Emit one heartbeat log and exit")
    parser.add_argument("--interval", type=float, default=15.0, help="Seconds between heartbeats")
    args = parser.parse_args()
    try:
        asyncio.run(_cli_main(args.interval, args.once))
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
