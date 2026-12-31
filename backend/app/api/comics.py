"""Comics, chapters, pages, bookmarks, and comic page upload endpoints."""

from __future__ import annotations

import json
import uuid
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from PIL import Image
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_optional_user
from app.core.config import settings
from app.db.database import get_db
from app.db.models import Bookmark, Chapter, Comic, ComicPage, User
from app.schemas import BookmarkUpdateRequest
from app.services.image_processing_service import image_processing_service

router = APIRouter(tags=["comics"])


def _serialize_comic_card(comic: Comic, bookmarked: bool = False) -> dict:
    return {
        "id": comic.id,
        "slug": comic.slug,
        "title": comic.title,
        "authors": comic.authors,
        "comic_type": comic.comic_type,
        "genres": json.loads(comic.genres_json or "[]"),
        "synopsis": comic.synopsis,
        "status": comic.status,
        "original_language": comic.original_language,
        "cover_url": comic.cover_url,
        "banner_url": comic.banner_url,
        "rating": comic.rating,
        "views": comic.views,
        "is_featured": comic.is_featured,
        "is_public": comic.is_public,
        "allow_shared_cache": comic.allow_shared_cache,
        "chapter_count": len(comic.chapters),
        "updated_label": comic.updated_label,
        "bookmarked": bookmarked,
    }


@router.get("/comics")
def list_comics(
    q: Optional[str] = Query(None),
    comic_type: Optional[str] = Query(None),
    genre: Optional[str] = Query(None),
    featured_only: bool = Query(False),
    user: Optional[User] = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    query = db.query(Comic)
    if user:
        query = query.filter((Comic.is_public.is_(True)) | (Comic.creator_id == user.id))
    else:
        query = query.filter(Comic.is_public.is_(True))

    if comic_type and comic_type.lower() not in ("all", "semua"):
        query = query.filter(Comic.comic_type.ilike(comic_type))
    if featured_only:
        query = query.filter(Comic.is_featured.is_(True))

    comics = query.order_by(Comic.is_featured.desc(), Comic.views.desc()).all()
    if q:
        ql = q.strip().lower()
        comics = [
            c
            for c in comics
            if ql in c.title.lower() or ql in c.authors.lower() or ql in c.synopsis.lower()
        ]
    if genre:
        gl = genre.strip().lower()
        comics = [
            c for c in comics if any(gl == g.lower() for g in json.loads(c.genres_json or "[]"))
        ]

    bookmarked_ids = set()
    if user:
        bookmarked_ids = {
            b.comic_id
            for b in db.query(Bookmark.comic_id).filter(Bookmark.user_id == user.id).all()
        }

    return {"comics": [_serialize_comic_card(c, c.id in bookmarked_ids) for c in comics]}


@router.get("/comics/{comic_id}")
def get_comic_detail(
    comic_id: str,
    user: Optional[User] = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    comic = db.query(Comic).filter((Comic.id == comic_id) | (Comic.slug == comic_id)).first()
    if not comic:
        raise HTTPException(status_code=404, detail="Comic not found.")
    if not comic.is_public and (not user or comic.creator_id != user.id):
        raise HTTPException(status_code=403, detail="This comic is private.")

    bm = None
    if user:
        bm = (
            db.query(Bookmark)
            .filter(Bookmark.user_id == user.id, Bookmark.comic_id == comic.id)
            .first()
        )
    data = _serialize_comic_card(comic, bm is not None)
    data["last_chapter_id"] = bm.last_chapter_id if bm else None
    data["last_page_number"] = bm.last_page_number if bm else 1
    data["glossary_version"] = comic.glossary_version
    data["chapters"] = [
        {
            "id": ch.id,
            "chapter_number": ch.chapter_number,
            "title": ch.title,
            "page_count": len(ch.pages),
            "is_released": ch.is_released,
        }
        for ch in sorted(comic.chapters, key=lambda c: c.chapter_number, reverse=True)
    ]
    return {"comic": data}


@router.get("/chapters/{chapter_id}")
def get_chapter_pages(
    chapter_id: str,
    user: Optional[User] = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    chapter = db.query(Chapter).filter(Chapter.id == chapter_id).first()
    if not chapter or not chapter.comic:
        raise HTTPException(status_code=404, detail="Chapter not found.")
    comic = chapter.comic
    if not comic.is_public and (not user or comic.creator_id != user.id):
        raise HTTPException(status_code=403, detail="This chapter is private.")

    all_chapters = sorted(comic.chapters, key=lambda c: c.chapter_number)
    idx = next((i for i, c in enumerate(all_chapters) if c.id == chapter.id), 0)
    prev_ch_id = all_chapters[idx - 1].id if idx > 0 else None
    next_ch_id = all_chapters[idx + 1].id if idx + 1 < len(all_chapters) else None

    return {
        "chapter": {
            "id": chapter.id,
            "comic_id": comic.id,
            "comic_title": comic.title,
            "original_language": comic.original_language,
            "chapter_number": chapter.chapter_number,
            "title": chapter.title,
            "prev_chapter_id": prev_ch_id,
            "next_chapter_id": next_ch_id,
            "pages": [
                {
                    "id": p.id,
                    "page_number": p.page_number,
                    "image_url": p.image_url,
                    "width": p.width,
                    "height": p.height,
                    "image_hash": p.image_hash[:12],
                }
                for p in sorted(chapter.pages, key=lambda pg: pg.page_number)
            ],
        }
    }


@router.post("/comics/{comic_id}/bookmark")
def toggle_bookmark(
    comic_id: str,
    payload: Optional[BookmarkUpdateRequest] = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    comic = db.query(Comic).filter(Comic.id == comic_id).first()
    if not comic:
        raise HTTPException(status_code=404, detail="Comic not found.")
    bm = (
        db.query(Bookmark)
        .filter(Bookmark.user_id == user.id, Bookmark.comic_id == comic.id)
        .first()
    )
    if bm and payload is None:
        db.delete(bm)
        db.commit()
        return {"bookmarked": False}
    if not bm:
        bm = Bookmark(user_id=user.id, comic_id=comic.id)
        db.add(bm)
    if payload:
        bm.last_chapter_id = payload.last_chapter_id or bm.last_chapter_id
        bm.last_page_number = max(1, payload.last_page_number)
    db.commit()
    return {"bookmarked": True}


@router.get("/bookmarks")
def list_bookmarks(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rows = db.query(Bookmark).filter(Bookmark.user_id == user.id).all()
    results = []
    for bm in rows:
        comic = db.query(Comic).filter(Comic.id == bm.comic_id).first()
        if comic:
            item = _serialize_comic_card(comic, True)
            item["last_chapter_id"] = bm.last_chapter_id
            item["last_page_number"] = bm.last_page_number
            results.append(item)
    return {"bookmarks": results}


@router.post("/chapters/{chapter_id}/pages/upload")
async def upload_comic_page(
    chapter_id: str,
    file: UploadFile = File(...),
    page_number: Optional[int] = Form(None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    chapter = db.query(Chapter).filter(Chapter.id == chapter_id).first()
    if not chapter or not chapter.comic:
        raise HTTPException(status_code=404, detail="Chapter not found.")
    if chapter.comic.creator_id and chapter.comic.creator_id != user.id and user.role != "admin":
        raise HTTPException(status_code=403, detail="Only the creator can upload pages to this chapter.")

    ext = Path(file.filename or "page.png").suffix.lower()
    if ext not in (".png", ".jpg", ".jpeg", ".webp"):
        raise HTTPException(status_code=400, detail="Only PNG, JPG, or WebP comic images are allowed.")

    content = await file.read()
    if len(content) > 15 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Image file exceeds 15 MB limit.")

    filename = f"upload_{uuid.uuid4().hex}{ext}"
    out_path = settings.comics_dir / filename
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_bytes(content)

    with Image.open(out_path) as im:
        width, height = im.size
    img_hash = image_processing_service.compute_file_hash(out_path)
    next_num = page_number or (len(chapter.pages) + 1)

    page = ComicPage(
        chapter_id=chapter.id,
        page_number=next_num,
        image_path=str(out_path),
        image_url=f"/static/comics/{filename}",
        image_hash=img_hash,
        width=width,
        height=height,
    )
    db.add(page)
    db.commit()
    db.refresh(page)
    return {
        "page": {
            "id": page.id,
            "page_number": page.page_number,
            "image_url": page.image_url,
            "width": width,
            "height": height,
        }
    }
