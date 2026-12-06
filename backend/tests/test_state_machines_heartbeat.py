from __future__ import annotations

import logging

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.state_machine import (
    APPLICATION_SM,
    CONSENT_SM,
    DOCUMENT_PROCESSING_SM,
    EXTRACTION_REVIEW_SM,
    KEY_SLOT_SM,
    WORKFLOW_EVENT_SM,
    InvalidStateTransitionError,
)
from app.db.seed import seed_database


def test_formalized_state_machines_accept_valid_and_reject_invalid(caplog) -> None:
    caplog.set_level(logging.INFO, logger="kinodoc.state")

    assert (
        DOCUMENT_PROCESSING_SM.transition(
            entity_id="doc-1", current="UPLOADED", target="PROCESSING"
        )
        == "PROCESSING"
    )
    assert (
        DOCUMENT_PROCESSING_SM.transition(
            entity_id="doc-1", current="PROCESSING", target="COMPLETED"
        )
        == "COMPLETED"
    )
    with pytest.raises(InvalidStateTransitionError):
        DOCUMENT_PROCESSING_SM.transition(entity_id="doc-1", current="UPLOADED", target="COMPLETED")

    assert (
        EXTRACTION_REVIEW_SM.transition(entity_id="doc-1", current="PENDING", target="CONFIRMED")
        == "CONFIRMED"
    )

    assert (
        WORKFLOW_EVENT_SM.transition(entity_id="wf-1", current="PENDING", target="DELIVERED")
        == "DELIVERED"
    )
    with pytest.raises(InvalidStateTransitionError):
        WORKFLOW_EVENT_SM.transition(entity_id="wf-1", current="DELIVERED", target="FAILED")

    assert CONSENT_SM.transition(entity_id="c-1", current="ACTIVE", target="REVOKED") == "REVOKED"
    with pytest.raises(InvalidStateTransitionError):
        CONSENT_SM.transition(entity_id="c-1", current="REVOKED", target="REVOKED")

    assert (
        KEY_SLOT_SM.transition(entity_id="account_1", current="HEALTHY", target="COOLING_DOWN")
        == "COOLING_DOWN"
    )

    with pytest.raises(InvalidStateTransitionError):
        APPLICATION_SM.transition(entity_id="app-1", current="Approved", target="Draft")

    assert any("[STATE] machine=document_processing" in r.message for r in caplog.records)


@pytest.mark.asyncio
async def test_consent_revocation_and_heartbeat_endpoint(
    client: AsyncClient, db_session: AsyncSession, caplog
) -> None:
    caplog.set_level(logging.INFO, logger="kinodoc.heartbeat")
    await seed_database(db_session)

    login = await client.post(
        "/api/v1/auth/login",
        json={"email": "asha.demo@demo.kinodoc.in", "password": "DemoCitizen@123"},
    )
    assert login.status_code == 200
    token = login.json()["access_token"]

    c_resp = await client.post(
        "/api/v1/profile/consents",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "scope": "profile_reuse",
            "consent_text": "Temporary consent record for revocation test.",
        },
    )
    assert c_resp.status_code == 201
    cid = c_resp.json()["id"]

    rev1 = await client.post(
        f"/api/v1/profile/consents/{cid}/revoke",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert rev1.status_code == 200
    assert rev1.json()["revoked_at"] is not None

    # Double revoke blocked by CONSENT_SM (409)
    rev2 = await client.post(
        f"/api/v1/profile/consents/{cid}/revoke",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert rev2.status_code == 409

    hb = await client.get("/api/v1/health/heartbeat")
    assert hb.status_code == 200
    hb_body = hb.json()
    assert hb_body["status"] == "alive"
    assert hb_body["database"]["status"] == "ok"
    assert isinstance(hb_body["gemini_keys"], list)
    assert any("[HEARTBEAT]" in r.message for r in caplog.records)
