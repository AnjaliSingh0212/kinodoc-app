from __future__ import annotations

import json
from pathlib import Path

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.assistant_agent import build_citizen_assistant_tools
from app.core.config import get_settings
from app.db.seed import seed_database
from app.integrations.olostep import OlostepResponse


async def _login(client: AsyncClient, email: str, password: str) -> str:
    resp = await client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200
    return resp.json()["access_token"]


@pytest.mark.asyncio
async def test_assistant_tools_tenant_scoping_and_olostep_hook(monkeypatch) -> None:
    async def _mock_olostep(query: str) -> OlostepResponse:
        return OlostepResponse(
            ok=True,
            source_url="https://aaplesarkar.mahaonline.gov.in/",
            content=f"Official info for {query}",
            sources=["https://aaplesarkar.mahaonline.gov.in/"],
        )

    monkeypatch.setattr("app.agents.assistant_agent.search_public_guidance", _mock_olostep)

    tools = build_citizen_assistant_tools(
        services_snapshot=[
            {
                "slug": "income-certificate",
                "name": "Income Certificate (Synthetic Demo)",
                "description": "Annual income proof.",
                "required_documents": ["IDENTITY_PROOF", "INCOME_PROOF"],
            }
        ],
        citizen_context_snapshot={
            "profile": {"full_name": "Asha Deshmukh", "state": "Maharashtra"},
            "vault_documents": [],
            "applications": [],
        },
    )
    get_services, get_ctx, search_guidance, check_readiness, diagnose_blockers = tools
    assert callable(check_readiness)
    assert callable(diagnose_blockers)
    svc_json = json.loads(get_services("income"))
    assert len(svc_json) == 1
    assert svc_json[0]["slug"] == "income-certificate"

    ctx_json = json.loads(get_ctx())
    assert ctx_json["profile"]["full_name"] == "Asha Deshmukh"

    olo_json = json.loads(await search_guidance("income certificate maharashtra"))
    assert olo_json["ok"] is True
    assert "aaplesarkar.mahaonline.gov.in" in olo_json["sources"][0]


@pytest.mark.asyncio
async def test_assistant_chat_fallback_persistence_and_language(
    client: AsyncClient, db_session: AsyncSession, tmp_path: Path, monkeypatch
) -> None:
    monkeypatch.setenv("AGY_STATE_DIR", str(tmp_path / "agy_state"))
    monkeypatch.setenv("GEMINI_KEY_1", "")
    monkeypatch.setenv("GEMINI_KEY_2", "")
    monkeypatch.setenv("GEMINI_KEY_3", "")
    get_settings.cache_clear()

    await seed_database(db_session)
    asha_token = await _login(client, "asha.demo@demo.kinodoc.in", "DemoCitizen@123")
    rohan_token = await _login(client, "rohan.demo@demo.kinodoc.in", "DemoCitizen@123")
    officer_token = await _login(client, "officer.demo@demo.kinodoc.in", "DemoOfficer@123")

    # Officer cannot use Citizen Assistant endpoint (403)
    off_chat = await client.post(
        "/api/v1/assistant/chat",
        headers={"Authorization": f"Bearer {officer_token}"},
        json={"message": "Hello", "language": "en"},
    )
    assert off_chat.status_code == 403

    # Turn 1 (English)
    t1 = await client.post(
        "/api/v1/assistant/chat",
        headers={"Authorization": f"Bearer {asha_token}"},
        json={"message": "What documents are needed for income certificate?", "language": "en"},
    )
    assert t1.status_code == 200
    b1 = t1.json()
    assert b1["fallback_used"] is True
    assert "does not constitute an official" in b1["preliminary_disclaimer"].lower()
    assert len(b1["citations"]) >= 1
    cid = b1["conversation_id"]

    # Turn 2 in same conversation (Hindi)
    t2 = await client.post(
        "/api/v1/assistant/chat",
        headers={"Authorization": f"Bearer {asha_token}"},
        json={
            "message": "Domicile certificate requirements?",
            "language": "hi",
            "conversation_id": cid,
        },
    )
    assert t2.status_code == 200
    assert t2.json()["conversation_id"] == cid

    # Sessions persisted for Asha, isolated from Rohan
    asha_sessions = await client.get(
        "/api/v1/assistant/sessions",
        headers={"Authorization": f"Bearer {asha_token}"},
    )
    assert asha_sessions.status_code == 200
    assert len(asha_sessions.json()) == 1
    assert len(asha_sessions.json()[0]["turns"]) == 4  # 2 user + 2 assistant

    rohan_sessions = await client.get(
        "/api/v1/assistant/sessions",
        headers={"Authorization": f"Bearer {rohan_token}"},
    )
    assert rohan_sessions.status_code == 200
    assert rohan_sessions.json() == []
