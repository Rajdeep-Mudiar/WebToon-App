"""KawaiiToon AI Translation FastAPI application entrypoint."""

from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.api import ai_settings, auth, comics, dashboard, glossary, translation
from app.core.config import settings
from app.core.logging_utils import logger
from app.db.database import SessionLocal
from app.db.migrations import run_migrations
from app.db.seed import seed_database
from app.services.translation_queue_service import translation_queue_service


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings.static_dir.mkdir(parents=True, exist_ok=True)
    settings.comics_dir.mkdir(parents=True, exist_ok=True)
    settings.cache_dir.mkdir(parents=True, exist_ok=True)
    settings.covers_dir.mkdir(parents=True, exist_ok=True)

    run_migrations()
    db = SessionLocal()
    try:
        seed_database(db)
    finally:
        db.close()

    translation_queue_service.start()
    logger.info("%s ready at %s", settings.app_name, settings.public_base_url)
    yield
    translation_queue_service.stop()


app = FastAPI(
    title=settings.app_name,
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins if "*" not in settings.cors_origins else ["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

settings.static_dir.mkdir(parents=True, exist_ok=True)
app.mount("/static", StaticFiles(directory=str(settings.static_dir)), name="static")

prefix = settings.api_v1_prefix
app.include_router(auth.router, prefix=prefix)
app.include_router(comics.router, prefix=prefix)
app.include_router(ai_settings.router, prefix=prefix)
app.include_router(translation.router, prefix=prefix)
app.include_router(glossary.router, prefix=prefix)
app.include_router(dashboard.router, prefix=prefix)


@app.get("/health")
def health_check():
    return {"status": "ok", "service": settings.app_name, "version": "1.0.0"}
