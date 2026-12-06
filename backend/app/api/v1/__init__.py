from fastapi import APIRouter

from app.api.v1 import (
    applications,
    assistant,
    auth,
    documents,
    eligibility,
    health,
    kendra,
    notifications,
    officer,
    profile,
    public,
    services,
)

api_router = APIRouter()
api_router.include_router(health.router)
api_router.include_router(auth.router)
api_router.include_router(documents.router)
api_router.include_router(profile.router)
api_router.include_router(services.router)
api_router.include_router(eligibility.router)
api_router.include_router(applications.router)
api_router.include_router(officer.router)
api_router.include_router(notifications.router)
api_router.include_router(assistant.router)
api_router.include_router(public.router)
api_router.include_router(kendra.router)
