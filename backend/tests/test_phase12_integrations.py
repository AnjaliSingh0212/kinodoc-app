from __future__ import annotations

import hashlib
import hmac
import json
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
import pytest
from httpx import AsyncClient
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.db.seed import seed_database
from app.integrations.n8n import dispatch_workflow_event
from app.integrations.olostep import OlostepResponse
from app.models import OlostepCache, WorkflowEventLog


async def _login(client: AsyncClient, email: str, password: str) -> str:
    resp = await client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200
    return resp.json()["access_token"]


@pytest.mark.asyncio
async def test_olostep_db_cache_hit_and_stale_fallback(
    client: AsyncClient, db_session: AsyncSession, monkeypatch
) -> None:
    await seed_database(db_session)
    token = await _login(client, "asha.demo@demo.kinodoc.in", "DemoCitizen@123")
    calls = 0

    async def _live_ok(url: str) -> OlostepResponse:
        nonlocal calls
        calls += 1
        return OlostepResponse(
            ok=True,
            source_url=url,
            content="# Official Maharashtra Portal\nIncome cert limit INR 8,00,000.",
            sources=[url],
            fallback_used=False,
        )

    monkeypatch.setattr("app.api.v1.services.scrape_official_url", _live_ok)
    r1 = await client.post(
        "/api/v1/services/income-certificate/refresh-sources",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert r1.status_code == 200
    assert r1.json()["ok"] is True
    assert calls == 1

    # Second call must serve from PostgreSQL cache (no second fetcher call)
    r2 = await client.post(
        "/api/v1/services/income-certificate/refresh-sources",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert r2.status_code == 200
    assert "Official Maharashtra Portal" in r2.json()["excerpt"]
    assert calls == 1

    # Expire cache & simulate live timeout -> serves stale cached copy cleanly
    cache_rows = (await db_session.scalars(select(OlostepCache))).all()
    for cr in cache_rows:
        cr.expires_at = datetime.now(UTC) - timedelta(hours=1)
    await db_session.commit()

    async def _live_fail(url: str) -> OlostepResponse:
        nonlocal calls
        calls += 1
        return OlostepResponse(
            ok=False,
            source_url=url,
            content="",
            fallback_used=True,
            error="ReadTimeout",
        )

    monkeypatch.setattr("app.api.v1.services.scrape_official_url", _live_fail)
    r3 = await client.post(
        "/api/v1/services/income-certificate/refresh-sources",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert r3.status_code == 200
    assert r3.json()["ok"] is True
    assert r3.json()["fallback_used"] is True
    assert "Official Maharashtra Portal" in r3.json()["excerpt"]
    assert calls == 2

    await db_session.execute(delete(OlostepCache))
    await db_session.commit()


@pytest.mark.asyncio
async def test_n8n_failed_outbox_retry_recovery(
    client: AsyncClient, db_session: AsyncSession, monkeypatch
) -> None:
    await seed_database(db_session)
    officer_token = await _login(client, "officer.demo@demo.kinodoc.in", "DemoOfficer@123")
    monkeypatch.setenv("N8N_WEBHOOK_BASE_URL", "http://127.0.0.1:59999/webhook")
    get_settings.cache_clear()

    ev = await dispatch_workflow_event(
        db_session,
        event_type="application.submitted",
        application_id=None,
        idempotency_key="p12-retry-test-001",
        payload={"reference_number": "KND-2026-RETRY1", "recipient_email": "asha@demo.kinodoc.in"},
        timeout_seconds=0.5,
    )
    await db_session.commit()
    assert ev.status == "FAILED"

    captured_sig: dict[str, str] = {}

    class _MockAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def post(self, url: str, content: bytes, headers: dict[str, str]):
            expected = hmac.new(
                get_settings().n8n_webhook_secret.encode("utf-8"),
                content,
                hashlib.sha256,
            ).hexdigest()
            captured_sig["matched"] = str(headers.get("X-Kinodoc-Signature") == expected)
            req = httpx.Request("POST", url)
            return httpx.Response(200, request=req, json={"ok": True})

    monkeypatch.setattr("app.integrations.n8n.httpx.AsyncClient", _MockAsyncClient)
    res = await client.post(
        "/api/v1/officer/workflows/retry-failed",
        headers={"Authorization": f"Bearer {officer_token}"},
    )
    assert res.status_code == 200
    assert res.json()["delivered"] >= 1
    assert res.json()["failed"] == 0
    assert captured_sig.get("matched") == "True"

    db_session.expire_all()
    refreshed = await db_session.scalar(
        select(WorkflowEventLog).where(WorkflowEventLog.idempotency_key == "p12-retry-test-001")
    )
    assert refreshed is not None and refreshed.status == "DELIVERED"


def test_n8n_workflow_json_has_hmac_and_mailpit() -> None:
    wf_path = (
        Path(__file__).resolve().parents[2] / "n8n" / "workflows" / "kinodoc_notifications.json"
    )
    data = json.loads(wf_path.read_text(encoding="utf-8"))
    node_names = {n["name"] for n in data["nodes"]}
    assert "Verify HMAC & Format Email" in node_names
    assert "Send Mailpit SMTP & Log" in node_names
