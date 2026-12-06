from __future__ import annotations

import os
from collections.abc import AsyncGenerator

import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.db.session import Base, create_engine_and_sessionmaker, get_db
from app.main import app


@pytest_asyncio.fixture(scope="session")
async def test_db_engine():
    settings = get_settings()
    test_url = os.environ.get("TEST_DATABASE_URL", settings.test_database_url)
    engine, session_factory = create_engine_and_sessionmaker(test_url)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
        await conn.run_sync(Base.metadata.create_all)
    yield engine, session_factory
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
    await engine.dispose()


@pytest_asyncio.fixture()
async def db_session(test_db_engine) -> AsyncGenerator[AsyncSession, None]:
    _, session_factory = test_db_engine
    async with session_factory() as session:
        yield session


@pytest_asyncio.fixture()
async def client(test_db_engine) -> AsyncGenerator[AsyncClient, None]:
    _, session_factory = test_db_engine

    async def _override_get_db() -> AsyncGenerator[AsyncSession, None]:
        async with session_factory() as session:
            yield session

    app.dependency_overrides[get_db] = _override_get_db
    async with AsyncClient(
        transport=ASGITransport(app=app),
        base_url="http://test",
    ) as ac:
        yield ac
    app.dependency_overrides.clear()
