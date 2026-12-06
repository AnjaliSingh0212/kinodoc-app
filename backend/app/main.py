from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1 import api_router
from app.core.config import configure_logging, get_settings
from app.core.heartbeat import run_heartbeat_loop


@asynccontextmanager
async def lifespan(_: FastAPI):
    configure_logging()
    settings = get_settings()
    stop_event = asyncio.Event()
    hb_task = asyncio.create_task(
        run_heartbeat_loop(settings.heartbeat_interval_seconds, stop_event)
    )
    try:
        yield
    finally:
        stop_event.set()
        hb_task.cancel()
        with suppress(asyncio.CancelledError):
            await hb_task


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title=f"{settings.app_name} API",
        version="0.1.0",
        description=(
            "Kinodoc — AI-assisted citizen service and officer verification platform "
            "(Synthetic Demo)."
        ),
        lifespan=lifespan,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.include_router(api_router, prefix=settings.api_v1_prefix)
    return app


app = create_app()
