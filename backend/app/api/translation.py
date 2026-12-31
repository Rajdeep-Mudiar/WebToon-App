"""Comic translation, background chapter queue, language catalog, and translation reports."""

from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.db.database import get_db
from app.db.models import TranslationJob, TranslationReport, User
from app.providers.base import SUPPORTED_LANGUAGES
from app.schemas import (
    TranslateChapterRequest,
    TranslatePageRequest,
    TranslationReportRequest,
)
from app.services.comic_translation_service import comic_translation_service
from app.services.translation_queue_service import translation_queue_service

router = APIRouter(prefix="/translate", tags=["translation"])


def _serialize_job(job: TranslationJob) -> dict:
    return {
        "id": job.id,
        "comic_id": job.comic_id,
        "chapter_id": job.chapter_id,
        "page_id": job.page_id,
        "source_language": job.source_language,
        "target_language": job.target_language,
        "mode": job.mode,
        "provider": job.provider,
        "model": job.model,
        "priority": job.priority,
        "status": job.status,
        "progress": job.progress,
        "attempts": job.attempts,
        "error_message": job.error_message,
        "technical_error": job.technical_error,
        "created_at": job.created_at.isoformat() if job.created_at else None,
        "completed_at": job.completed_at.isoformat() if job.completed_at else None,
    }


@router.get("/languages")
def list_languages():
    return {"languages": SUPPORTED_LANGUAGES}


@router.post("/page")
def translate_page(
    payload: TranslatePageRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    outcome = comic_translation_service.translate_page(
        db=db,
        user_id=user.id,
        page_id=payload.page_id,
        target_language=payload.target_language,
        source_language=payload.source_language,
        mode=payload.mode,
        preferred_provider=payload.preferred_provider,
        ocr_engine=payload.ocr_engine,
        force_refresh=payload.force_refresh,
    )
    return outcome.to_dict()


@router.post("/chapter")
def translate_chapter(
    payload: TranslateChapterRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    jobs = translation_queue_service.enqueue_chapter(
        db=db,
        user_id=user.id,
        chapter_id=payload.chapter_id,
        current_page_number=payload.current_page_number,
        source_language=payload.source_language,
        target_language=payload.target_language,
        mode=payload.mode,
    )
    return {"queued": len(jobs), "jobs": [_serialize_job(j) for j in jobs]}


@router.get("/jobs")
def list_jobs(
    chapter_id: Optional[str] = Query(None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = db.query(TranslationJob).filter(TranslationJob.user_id == user.id)
    if chapter_id:
        q = q.filter(TranslationJob.chapter_id == chapter_id)
    jobs = q.order_by(TranslationJob.created_at.desc()).limit(50).all()
    return {"jobs": [_serialize_job(j) for j in jobs]}


@router.post("/jobs/{job_id}/retry")
def retry_job(
    job_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    job = translation_queue_service.retry_job(db, user.id, job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Translation job not found.")
    return {"job": _serialize_job(job)}


@router.post("/jobs/{job_id}/cancel")
def cancel_job(
    job_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    job = translation_queue_service.cancel_job(db, user.id, job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Translation job not found.")
    return {"job": _serialize_job(job)}


@router.post("/chapter/{chapter_id}/pause")
def pause_chapter(
    chapter_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    count = translation_queue_service.pause_chapter(db, user.id, chapter_id)
    return {"paused": count}


@router.post("/chapter/{chapter_id}/resume")
def resume_chapter(
    chapter_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    count = translation_queue_service.resume_chapter(db, user.id, chapter_id)
    return {"resumed": count}


@router.post("/report")
def report_translation(
    payload: TranslationReportRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    report = TranslationReport(
        user_id=user.id,
        comic_id=payload.comic_id,
        page_id=payload.page_id,
        bubble_id=payload.bubble_id,
        target_language=payload.target_language,
        current_translation=payload.current_translation,
        suggested_translation=payload.suggested_translation,
        reason=payload.reason.strip(),
    )
    db.add(report)
    db.commit()
    db.refresh(report)
    return {"ok": True, "report_id": report.id, "message": "Thank you! Your translation feedback was saved."}
