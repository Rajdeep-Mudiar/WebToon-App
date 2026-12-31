"""Thread-safe priority background translation queue with dedup, pause, resume, cancel, and retry."""

from __future__ import annotations

import threading
import time
from datetime import datetime, timezone
from typing import List, Optional

from sqlalchemy.orm import Session

from app.core.logging_utils import logger
from app.db.database import SessionLocal
from app.db.models import ComicPage, TranslationJob
from app.services.comic_translation_service import comic_translation_service
from app.services.translation_cache_service import translation_cache_service


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class TranslationQueueService:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._wake = threading.Event()
        self._worker: Optional[threading.Thread] = None
        self._stop = False

    def start(self) -> None:
        with self._lock:
            if self._worker and self._worker.is_alive():
                return
            self._stop = False
            self._worker = threading.Thread(
                target=self._run_loop, name="kawaiitoon-translation-worker", daemon=True
            )
            self._worker.start()
            logger.info("Background translation queue worker started")

    def stop(self) -> None:
        self._stop = True
        self._wake.set()

    def enqueue_page(
        self,
        db: Session,
        user_id: str,
        page_id: str,
        source_language: str = "auto",
        target_language: str = "en",
        mode: str = "auto",
        priority: int = 1,
    ) -> TranslationJob:
        page = db.query(ComicPage).filter(ComicPage.id == page_id).first()
        if not page or not page.chapter or not page.chapter.comic:
            raise KeyError("Comic page not found.")
        chapter = page.chapter
        comic = chapter.comic

        cache_key = translation_cache_service.build_cache_key(
            comic_id=comic.id,
            chapter_id=chapter.id,
            page_id=page.id,
            image_hash=page.image_hash,
            source_language=source_language,
            target_language=target_language,
            glossary_version=comic.glossary_version,
            engine_version=f"mode:{mode}",
        )

        # Deduplicate simultaneous queued/running jobs for the same cache key
        existing = (
            db.query(TranslationJob)
            .filter(
                TranslationJob.cache_key == cache_key,
                TranslationJob.status.in_(["queued", "running", "paused"]),
            )
            .first()
        )
        if existing:
            if priority < existing.priority:
                existing.priority = priority
                db.commit()
            return existing

        job = TranslationJob(
            user_id=user_id,
            comic_id=comic.id,
            chapter_id=chapter.id,
            page_id=page.id,
            cache_key=cache_key,
            source_language=source_language,
            target_language=target_language,
            mode=mode,
            priority=priority,
            status="queued",
            progress=0,
        )
        db.add(job)
        db.commit()
        db.refresh(job)
        self._wake.set()
        return job

    def enqueue_chapter(
        self,
        db: Session,
        user_id: str,
        chapter_id: str,
        current_page_number: int = 1,
        source_language: str = "auto",
        target_language: str = "en",
        mode: str = "auto",
    ) -> List[TranslationJob]:
        pages = (
            db.query(ComicPage)
            .filter(ComicPage.chapter_id == chapter_id)
            .order_by(ComicPage.page_number.asc())
            .all()
        )
        jobs: List[TranslationJob] = []
        for p in pages:
            if p.page_number == current_page_number:
                prio = 1
            elif p.page_number == current_page_number + 1:
                prio = 2
            else:
                prio = 3
            jobs.append(
                self.enqueue_page(
                    db=db,
                    user_id=user_id,
                    page_id=p.id,
                    source_language=source_language,
                    target_language=target_language,
                    mode=mode,
                    priority=prio,
                )
            )
        return jobs

    def pause_chapter(self, db: Session, user_id: str, chapter_id: str) -> int:
        updated = (
            db.query(TranslationJob)
            .filter(
                TranslationJob.user_id == user_id,
                TranslationJob.chapter_id == chapter_id,
                TranslationJob.status == "queued",
            )
            .update({"status": "paused"}, synchronize_session=False)
        )
        db.commit()
        return int(updated)

    def resume_chapter(self, db: Session, user_id: str, chapter_id: str) -> int:
        updated = (
            db.query(TranslationJob)
            .filter(
                TranslationJob.user_id == user_id,
                TranslationJob.chapter_id == chapter_id,
                TranslationJob.status == "paused",
            )
            .update({"status": "queued"}, synchronize_session=False)
        )
        db.commit()
        if updated:
            self._wake.set()
        return int(updated)

    def cancel_job(self, db: Session, user_id: str, job_id: str) -> Optional[TranslationJob]:
        job = (
            db.query(TranslationJob)
            .filter(TranslationJob.id == job_id, TranslationJob.user_id == user_id)
            .first()
        )
        if not job:
            return None
        if job.status in ("queued", "paused"):
            job.status = "cancelled"
            job.completed_at = _utcnow()
            db.commit()
            db.refresh(job)
        return job

    def retry_job(self, db: Session, user_id: str, job_id: str) -> Optional[TranslationJob]:
        job = (
            db.query(TranslationJob)
            .filter(TranslationJob.id == job_id, TranslationJob.user_id == user_id)
            .first()
        )
        if not job:
            return None
        job.status = "queued"
        job.error_message = None
        job.technical_error = None
        job.progress = 0
        job.completed_at = None
        db.commit()
        db.refresh(job)
        self._wake.set()
        return job

    def _run_loop(self) -> None:
        while not self._stop:
            processed = self._process_one()
            if not processed:
                self._wake.wait(timeout=2.0)
                self._wake.clear()
            else:
                time.sleep(0.05)

    def _process_one(self) -> bool:
        db = SessionLocal()
        try:
            job = (
                db.query(TranslationJob)
                .filter(TranslationJob.status == "queued")
                .order_by(TranslationJob.priority.asc(), TranslationJob.created_at.asc())
                .first()
            )
            if not job:
                return False

            job.status = "running"
            job.started_at = _utcnow()
            job.attempts = (job.attempts or 0) + 1
            job.progress = 20
            db.commit()

            outcome = comic_translation_service.translate_page(
                db=db,
                user_id=job.user_id,
                page_id=job.page_id,
                target_language=job.target_language,
                source_language=job.source_language,
                mode=job.mode,
            )

            job.provider = outcome.provider
            job.model = outcome.model
            job.completed_at = _utcnow()
            if outcome.success:
                job.status = "completed"
                job.progress = 100
                job.error_message = None
                job.technical_error = None
            else:
                job.status = "failed"
                job.progress = 0
                job.error_message = outcome.error_message
                job.technical_error = outcome.technical_error
            db.commit()
            return True
        except Exception as exc:
            logger.exception("Queue worker crashed on job: %s", exc)
            return False
        finally:
            db.close()


translation_queue_service = TranslationQueueService()
