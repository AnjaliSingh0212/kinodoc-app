from __future__ import annotations

import pytest
from fastapi import Depends, FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_citizen, require_officer
from app.core.security import create_access_token
from app.db.seed import SYNTHETIC_SERVICES, seed_database
from app.models import AuditLog, ConsentRecord, Service, ServiceRule, User


@pytest.mark.asyncio
async def test_health_endpoint(client: AsyncClient) -> None:
    resp = await client.get("/api/v1/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "ok"
    assert body["app"] == "Kinodoc"
    assert body["database"] == "connected"
    assert body["synthetic_demo_mode"] is True


@pytest.mark.asyncio
async def test_register_requires_terms_and_prevents_duplicates(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    bad_resp = await client.post(
        "/api/v1/auth/register",
        json={
            "email": "reject@demo.kinodoc.in",
            "password": "StrongPassword123",
            "accepted_terms": False,
        },
    )
    assert bad_resp.status_code == 422

    ok_resp = await client.post(
        "/api/v1/auth/register",
        json={
            "email": "Priya.Test@Demo.Kinodoc.In",
            "password": "StrongPassword123",
            "phone": "+919800001111",
            "full_name": "Priya Sharma",
            "preferred_language": "hi",
            "accepted_terms": True,
        },
    )
    assert ok_resp.status_code == 201
    data = ok_resp.json()
    assert data["token_type"] == "bearer"
    assert data["user"]["email"] == "priya.test@demo.kinodoc.in"
    assert data["user"]["role"] == "citizen"
    assert data["user"]["citizen_id"] is not None

    dup_resp = await client.post(
        "/api/v1/auth/register",
        json={
            "email": "priya.test@demo.kinodoc.in",
            "password": "StrongPassword123",
            "accepted_terms": True,
        },
    )
    assert dup_resp.status_code == 409

    # Verify initial consent & audit rows were persisted
    user_row = await db_session.scalar(
        select(User).where(User.email == "priya.test@demo.kinodoc.in")
    )
    assert user_row is not None
    consent_count = await db_session.scalar(select(func.count(ConsentRecord.id)))
    assert (consent_count or 0) >= 1
    audit_count = await db_session.scalar(
        select(func.count(AuditLog.id)).where(AuditLog.action == "citizen.registered")
    )
    assert (audit_count or 0) >= 1


@pytest.mark.asyncio
async def test_seed_idempotency_and_login_rbac(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await seed_database(db_session)
    await seed_database(db_session)  # second run must stay idempotent

    service_count = await db_session.scalar(select(func.count(Service.id)))
    rule_count = await db_session.scalar(select(func.count(ServiceRule.id)))
    assert service_count == len(SYNTHETIC_SERVICES)
    assert rule_count == len(SYNTHETIC_SERVICES)

    # Citizen login
    cit_login = await client.post(
        "/api/v1/auth/login",
        json={"email": "asha.demo@demo.kinodoc.in", "password": "DemoCitizen@123"},
    )
    assert cit_login.status_code == 200
    cit_token = cit_login.json()["access_token"]

    # Officer login
    off_login = await client.post(
        "/api/v1/auth/login",
        json={"email": "officer.demo@demo.kinodoc.in", "password": "DemoOfficer@123"},
    )
    assert off_login.status_code == 200
    off_body = off_login.json()
    assert off_body["user"]["role"] == "officer"
    assert off_body["user"]["officer"]["badge_code"] == "KND-OFF-001"
    off_token = off_body["access_token"]

    # Bad password rejected
    bad_login = await client.post(
        "/api/v1/auth/login",
        json={"email": "asha.demo@demo.kinodoc.in", "password": "WrongPassword"},
    )
    assert bad_login.status_code == 401

    # /me protection
    unauth = await client.get("/api/v1/auth/me")
    assert unauth.status_code == 401

    me_resp = await client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {cit_token}"},
    )
    assert me_resp.status_code == 200
    assert me_resp.json()["email"] == "asha.demo@demo.kinodoc.in"

    # Tampered/expired token rejected
    bad_jwt = create_access_token(
        user_id=off_body["user"]["id"],
        role="officer",
        expires_minutes=-5,
    )
    expired_resp = await client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {bad_jwt}"},
    )
    assert expired_resp.status_code == 401

    # Direct RBAC boundary test via temporary routes on main app deps
    probe = FastAPI()

    @probe.get("/citizen-only")
    async def _c(_=Depends(require_citizen)):
        return {"ok": True}

    @probe.get("/officer-only")
    async def _o(_=Depends(require_officer)):
        return {"ok": True}

    from app.db.session import get_db

    async def _override():
        yield db_session

    probe.dependency_overrides[get_db] = _override

    async with AsyncClient(transport=ASGITransport(app=probe), base_url="http://test") as pac:
        assert (
            await pac.get("/officer-only", headers={"Authorization": f"Bearer {cit_token}"})
        ).status_code == 403
        assert (
            await pac.get("/citizen-only", headers={"Authorization": f"Bearer {off_token}"})
        ).status_code == 403
        assert (
            await pac.get("/officer-only", headers={"Authorization": f"Bearer {off_token}"})
        ).status_code == 200
        assert (
            await pac.get("/citizen-only", headers={"Authorization": f"Bearer {cit_token}"})
        ).status_code == 200
