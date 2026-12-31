"""Seed realistic pastel manga/manhwa/manhua comics with real multi-bubble page PNGs and demo account."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict, List

from PIL import Image, ImageDraw, ImageFont
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.logging_utils import logger
from app.core.security import hash_password
from app.db.models import Chapter, Comic, ComicGlossary, ComicPage, User
from app.services.ai_provider_manager import ai_provider_manager
from app.services.image_processing_service import image_processing_service
from app.services.local_translation_service import local_translation_service
from app.services.text_rendering_service import find_font_path


def _fit_cover(path: Path, size: tuple[int, int]) -> Image.Image:
    if path.exists():
        img = Image.open(path).convert("RGB")
        # Aspect-fill crop
        src_ratio = img.width / img.height
        dst_ratio = size[0] / size[1]
        if src_ratio > dst_ratio:
            new_w = int(img.height * dst_ratio)
            left = (img.width - new_w) // 2
            img = img.crop((left, 0, left + new_w, img.height))
        else:
            new_h = int(img.width / dst_ratio)
            top = (img.height - new_h) // 2
            img = img.crop((0, top, img.width, top + new_h))
        return img.resize(size, Image.Resampling.LANCZOS)
    # Fallback pastel gradient panel
    return Image.new("RGB", size, (245, 236, 255))


def _render_comic_page(
    output_path: Path,
    art_paths: List[Path],
    bubbles: List[Dict[str, Any]],
    language: str,
    panel_tint: tuple[int, int, int],
    page_label: str,
) -> List[Dict[str, Any]]:
    """Render a crisp 800x1160 pastel 2-panel comic page PNG with real dialogue speech bubbles."""
    W, H = 800, 1160
    canvas = Image.new("RGB", (W, H), (252, 249, 255))
    draw = ImageDraw.Draw(canvas)

    # Outer pastel frame
    draw.rectangle([16, 16, W - 16, H - 16], outline=(218, 208, 244), width=3)

    # Top panel (520px tall)
    p1_art = _fit_cover(art_paths[0], (736, 510))
    canvas.paste(p1_art, (32, 34))
    draw.rectangle([32, 34, 768, 544], outline=(62, 50, 92), width=4)

    # Bottom panel (520px tall)
    bottom_src = art_paths[1] if len(art_paths) > 1 else art_paths[0]
    p2_art = _fit_cover(bottom_src, (736, 510))
    canvas.paste(p2_art, (32, 574))
    draw.rectangle([32, 574, 768, 1084], outline=(62, 50, 92), width=4)

    font_path = find_font_path(language)
    bubble_font = ImageFont.truetype(font_path, 24) if font_path else ImageFont.load_default()
    small_font = ImageFont.truetype(find_font_path("en") or "", 18) if find_font_path("en") else ImageFont.load_default()

    stored_bubbles: List[Dict[str, Any]] = []
    for b in bubbles:
        x, y, bw, bh = b["bbox"]["x"], b["bbox"]["y"], b["bbox"]["w"], b["bbox"]["h"]
        fill_color = tuple(b.get("fill", (255, 255, 255)))
        # Soft drop shadow
        draw.rounded_rectangle(
            [x + 4, y + 6, x + bw + 4, y + bh + 6],
            radius=28,
            fill=(206, 194, 232),
        )
        # Speech bubble body
        draw.rounded_rectangle(
            [x, y, x + bw, y + bh],
            radius=28,
            fill=fill_color,
            outline=(56, 44, 84),
            width=3,
        )
        # Draw original dialogue centered inside bubble
        text = b["text"]
        lines = text.split("\n")
        line_h = 30
        total_h = line_h * len(lines)
        cy = y + (bh - total_h) // 2
        for line in lines:
            tb = draw.textbbox((0, 0), line, font=bubble_font)
            lw = tb[2] - tb[0]
            cx = x + (bw - lw) // 2
            draw.text((cx, cy), line, font=bubble_font, fill=(38, 30, 62))
            cy += line_h

        stored_bubbles.append(
            {
                "id": b["id"],
                "text": text.replace("\n", " "),
                "bbox": {"x": x + 8, "y": y + 8, "w": bw - 16, "h": bh - 16},
                "language": language,
                "speaker_hint": b.get("speaker_hint"),
            }
        )

    # Footer badge
    draw.rounded_rectangle([32, 1102, 230, 1134], radius=14, fill=panel_tint)
    draw.text((50, 1108), page_label, font=small_font, fill=(72, 58, 116))

    output_path.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(str(output_path), format="PNG", optimize=True)
    return stored_bubbles


SAMPLE_COMICS = [
    {
        "slug": "magic-and-languages",
        "title": "Magic & Languages",
        "authors": "Hana Sora & KawaiiToon Studio",
        "comic_type": "Manga",
        "genres": ["Fantasy", "Comedy", "Slice of Life", "School"],
        "synopsis": (
            "When Miku discovers a glowing pastel grimoire in the school library, every speech bubble "
            "around her magically transforms across Japanese, Korean, French, and English! Follow her "
            "hilarious quest to translate the lost academy archives."
        ),
        "status": "Ongoing",
        "original_language": "ja",
        "cover": "hero_magic_languages.png",
        "banner": "hero_magic_languages.png",
        "rating": 4.9,
        "views": 48200,
        "is_featured": True,
        "updated_label": "12m ago",
        "glossary": [
            ("ミク", "Miku", "character", "Energetic protagonist who loves languages."),
            ("魔法の辞典", "Grimoire of Tongues", "term", "The glowing pastel spellbook."),
            ("先輩", "senpai", "honorific", "Keep Japanese honorific for warmth."),
        ],
        "chapters": [
            {
                "number": 1,
                "title": "Chapter 1: The Glowing Grimoire",
                "pages": [
                    {
                        "art": ["hero_magic_languages.png", "cover_cozy_manga.png"],
                        "tint": (236, 228, 255),
                        "bubbles": [
                            {
                                "id": "bubble_1",
                                "text": "こんにちは！\nこの本すごい！",
                                "bbox": {"x": 456, "y": 54, "w": 286, "h": 116},
                                "speaker_hint": "Miku",
                            },
                            {
                                "id": "bubble_2",
                                "text": "待ってよ先輩、\n文字が光ってる！",
                                "bbox": {"x": 58, "y": 398, "w": 292, "h": 116},
                                "speaker_hint": "Miku",
                                "fill": (255, 240, 247),
                            },
                            {
                                "id": "bubble_3",
                                "text": "魔法の辞典だ！\n読めるかな？",
                                "bbox": {"x": 442, "y": 604, "w": 296, "h": 118},
                                "speaker_hint": "Sora",
                            },
                        ],
                    },
                    {
                        "art": ["avatar_lavender_girl.png", "avatar_bear_girl.png"],
                        "tint": (255, 232, 244),
                        "bubbles": [
                            {
                                "id": "bubble_1",
                                "text": "わあ！全部\n英語になった！",
                                "bbox": {"x": 62, "y": 62, "w": 276, "h": 114},
                                "speaker_hint": "Miku",
                            },
                            {
                                "id": "bubble_2",
                                "text": "これで世界のみんなと\n話せるね！",
                                "bbox": {"x": 438, "y": 606, "w": 304, "h": 118},
                                "speaker_hint": "Yuna",
                                "fill": (236, 248, 255),
                            },
                        ],
                    },
                ],
            },
            {
                "number": 2,
                "title": "Chapter 2: Secret Library Club",
                "pages": [
                    {
                        "art": ["avatar_fairy_girl.png", "mascot_ai_robot.png"],
                        "tint": (230, 246, 255),
                        "bubbles": [
                            {
                                "id": "bubble_1",
                                "text": "ここは秘密の\n図書室だよ。",
                                "bbox": {"x": 462, "y": 60, "w": 276, "h": 112},
                                "speaker_hint": "Aoi",
                            },
                            {
                                "id": "bubble_2",
                                "text": "翻訳ロボットに\nまかせてね！",
                                "bbox": {"x": 64, "y": 612, "w": 286, "h": 116},
                                "speaker_hint": "Pip",
                                "fill": (255, 244, 248),
                            },
                        ],
                    },
                ],
            },
        ],
    },
    {
        "slug": "sakura-daydream",
        "title": "Sakura Daydream",
        "authors": "Min-ji Park",
        "comic_type": "Manhwa",
        "genres": ["Romance", "School", "Drama", "4-Koma"],
        "synopsis": (
            "Every spring beneath the sakura trees, two shy comic club members trade sketchbook "
            "panels instead of speaking aloud—until their drawings start predicting tomorrow."
        ),
        "status": "Ongoing",
        "original_language": "ko",
        "cover": "hero_reader_phone.png",
        "banner": "hero_reader_phone.png",
        "rating": 4.8,
        "views": 35900,
        "is_featured": True,
        "updated_label": "48m ago",
        "glossary": [
            ("하나", "Hana", "character", "Soft-spoken manga illustrator."),
            ("민수 오빠", "Minsu-oppa", "honorific", "Senior club president."),
        ],
        "chapters": [
            {
                "number": 1,
                "title": "Chapter 1: Cherry Blossom Notes",
                "pages": [
                    {
                        "art": ["hero_reader_phone.png", "cover_polaroid_pop.png"],
                        "tint": (255, 232, 244),
                        "bubbles": [
                            {
                                "id": "bubble_1",
                                "text": "안녕하세요!\n오늘 만화 봤어?",
                                "bbox": {"x": 58, "y": 58, "w": 286, "h": 116},
                                "speaker_hint": "Hana",
                            },
                            {
                                "id": "bubble_2",
                                "text": "정말 예쁘다!\n같이 읽자!",
                                "bbox": {"x": 452, "y": 604, "w": 284, "h": 116},
                                "speaker_hint": "Minsu",
                                "fill": (236, 248, 255),
                            },
                        ],
                    },
                ],
            },
        ],
    },
    {
        "slug": "mint-cat-bookshop",
        "title": "The Mint Cat Bookshop",
        "authors": "Lin Mei",
        "comic_type": "Manhua",
        "genres": ["Fantasy", "Slice of Life", "Adventure", "Comedy"],
        "synopsis": (
            "On a rainy alley corner hides a tiny bookshop run by a wise mint cat. Every guest "
            "who opens a dusty volume wakes up inside the comic panel of their own wish."
        ),
        "status": "Ongoing",
        "original_language": "zh",
        "cover": "mascot_mint_cat.png",
        "banner": "bg_pastel_clouds.png",
        "rating": 4.9,
        "views": 29400,
        "is_featured": False,
        "updated_label": "2h ago",
        "glossary": [
            ("薄荷猫", "Minty", "character", "Owner of the magical bookshop."),
        ],
        "chapters": [
            {
                "number": 1,
                "title": "Chapter 1: Rainy Day Opening",
                "pages": [
                    {
                        "art": ["mascot_mint_cat.png", "icon_book_stack.png"],
                        "tint": (222, 246, 238),
                        "bubbles": [
                            {
                                "id": "bubble_1",
                                "text": "欢迎光临！\n想看哪一本？",
                                "bbox": {"x": 454, "y": 58, "w": 286, "h": 114},
                                "speaker_hint": "Minty",
                            },
                            {
                                "id": "bubble_2",
                                "text": "太好了！\n这本书真温暖。",
                                "bbox": {"x": 62, "y": 608, "w": 290, "h": 114},
                                "speaker_hint": "Mei",
                                "fill": (255, 242, 248),
                            },
                        ],
                    },
                ],
            },
        ],
    },
    {
        "slug": "starlight-hoodie-club",
        "title": "Starlight Hoodie Club",
        "authors": "Riko Tan",
        "comic_type": "Manga",
        "genres": ["4-Koma", "Comedy", "Adventure", "Action"],
        "synopsis": (
            "Four pastel-hoodie friends build a late-night scanlation club powered by snacks, "
            "stickers, and a curious baby-blue translation bot named Pip."
        ),
        "status": "Completed",
        "original_language": "ja",
        "cover": "avatar_bear_girl.png",
        "banner": "bg_pink_halftone.png",
        "rating": 4.7,
        "views": 19800,
        "is_featured": False,
        "updated_label": "1d ago",
        "glossary": [
            ("ピップ", "Pip", "character", "Tiny blue reading robot mascot."),
        ],
        "chapters": [
            {
                "number": 1,
                "title": "Chapter 1: Hello, Pip!",
                "pages": [
                    {
                        "art": ["avatar_star_boy.png", "mascot_ai_robot.png"],
                        "tint": (236, 228, 255),
                        "bubbles": [
                            {
                                "id": "bubble_1",
                                "text": "今日も翻訳\nがんばろう！",
                                "bbox": {"x": 458, "y": 60, "w": 276, "h": 112},
                                "speaker_hint": "Haru",
                            },
                            {
                                "id": "bubble_2",
                                "text": "キャッシュのおかげで\nすごく速いよ！",
                                "bbox": {"x": 58, "y": 608, "w": 300, "h": 116},
                                "speaker_hint": "Pip",
                                "fill": (234, 248, 255),
                            },
                        ],
                    },
                ],
            },
        ],
    },
]


def seed_database(db: Session) -> None:
    """Idempotently seed demo user, local model catalog, sample comics, pages, and glossaries."""
    local_translation_service.seed_catalog(db)

    demo_email = "demo@kawaiitoon.app"
    demo_user = db.query(User).filter(User.email == demo_email).first()
    if not demo_user:
        demo_user = User(
            email=demo_email,
            username="miku_reader",
            display_name="Miku",
            avatar_key="avatar_lavender_girl.png",
            password_hash=hash_password("kawaii1234"),
            role="creator",
        )
        db.add(demo_user)
        db.commit()
        db.refresh(demo_user)
        ai_provider_manager.ensure_user_defaults(db, demo_user.id)
        logger.info("Seeded demo account: %s", demo_email)

    settings.comics_dir.mkdir(parents=True, exist_ok=True)
    settings.cache_dir.mkdir(parents=True, exist_ok=True)

    for cdata in SAMPLE_COMICS:
        comic = db.query(Comic).filter(Comic.slug == cdata["slug"]).first()
        if comic:
            continue

        comic = Comic(
            slug=cdata["slug"],
            title=cdata["title"],
            authors=cdata["authors"],
            comic_type=cdata["comic_type"],
            genres_json=json.dumps(cdata["genres"]),
            synopsis=cdata["synopsis"],
            status=cdata["status"],
            original_language=cdata["original_language"],
            cover_url=f"/static/covers/{cdata['cover']}",
            banner_url=f"/static/covers/{cdata['banner']}",
            rating=cdata["rating"],
            views=cdata["views"],
            is_featured=cdata["is_featured"],
            is_public=True,
            allow_shared_cache=True,
            creator_id=demo_user.id,
            updated_label=cdata["updated_label"],
        )
        db.add(comic)
        db.flush()

        for orig, trans, ttype, desc in cdata.get("glossary", []):
            db.add(
                ComicGlossary(
                    comic_id=comic.id,
                    original_term=orig,
                    translated_term=trans,
                    term_type=ttype,
                    description=desc,
                    created_by=demo_user.id,
                )
            )

        for ch_data in cdata["chapters"]:
            chapter = Chapter(
                comic_id=comic.id,
                chapter_number=ch_data["number"],
                title=ch_data["title"],
                is_released=True,
            )
            db.add(chapter)
            db.flush()

            for p_idx, p_data in enumerate(ch_data["pages"], start=1):
                filename = f"{cdata['slug']}_ch{ch_data['number']}_p{p_idx}.png"
                out_path = settings.comics_dir / filename
                art_paths = [settings.covers_dir / a for a in p_data["art"]]
                bubbles_meta = _render_comic_page(
                    output_path=out_path,
                    art_paths=art_paths,
                    bubbles=p_data["bubbles"],
                    language=cdata["original_language"],
                    panel_tint=p_data["tint"],
                    page_label=f"CH {ch_data['number']} · PAGE {p_idx}",
                )
                img_hash = image_processing_service.compute_file_hash(out_path)
                db.add(
                    ComicPage(
                        chapter_id=chapter.id,
                        page_number=p_idx,
                        image_path=str(out_path),
                        image_url=f"/static/comics/{filename}",
                        image_hash=img_hash,
                        width=800,
                        height=1160,
                        seed_bubbles_json=json.dumps(bubbles_meta, ensure_ascii=False),
                    )
                )
        db.commit()
        logger.info("Seeded comic '%s' with real multi-bubble pages", comic.title)
