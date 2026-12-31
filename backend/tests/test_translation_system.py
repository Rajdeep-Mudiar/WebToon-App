"""Comprehensive tests for encryption, isolation, rotation, quota groups, pipeline, cache, glossary, and API."""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

# Use isolated temp SQLite database for tests
TEST_DB = BACKEND_DIR / "tests" / "_test_kawaiitoon.db"
os.environ["DATABASE_URL"] = f"sqlite:///{TEST_DB.as_posix()}"
os.environ["ENCRYPTION_MASTER_KEY"] = "test-master-secret-key-for-kawaiitoon-suite-2026"
os.environ["JWT_SECRET_KEY"] = "test-jwt-secret-key-for-kawaiitoon-suite-2026-32b"

from app.core.security import KeyCipher, mask_api_key, reset_key_cipher_cache, scrub_secrets
from app.db.database import Base, SessionLocal, engine
from app.db.models import Comic, ComicPage, TranslationCache, User, UserAPIKey
from app.db.seed import seed_database
from app.main import app
from app.providers.base import (
    ClassifiedError,
    ProviderAPIError,
    ProviderTranslationResult,
    TranslationBubbleInput,
    TranslationBubbleOutput,
    build_comic_translation_prompt,
    parse_and_validate_translations,
)
from app.services.api_key_manager import api_key_manager
from app.services.api_key_rotation_service import APIKeyRotationService
from app.services.comic_translation_service import comic_translation_service
from app.services.glossary_service import glossary_service
from app.services.translation_cache_service import translation_cache_service


@pytest.fixture(autouse=True)
def setup_clean_db():
    reset_key_cipher_cache()
    if TEST_DB.exists():
        engine.dispose()
        TEST_DB.unlink()
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_database(db)
    finally:
        db.close()
    yield
    engine.dispose()
    if TEST_DB.exists():
        try:
            TEST_DB.unlink()
        except OSError:
            pass


def _register_and_login(client: TestClient, email: str, username: str) -> tuple[str, dict]:
    resp = client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "username": username,
            "display_name": username.title(),
            "password": "StrongPassword123!",
        },
    )
    assert resp.status_code == 201, resp.text
    data = resp.json()
    return data["access_token"], data["user"]


def test_encryption_masking_and_secret_scrubbing():
    cipher = KeyCipher("super-secret-master-key")
    raw = "AIzaSyExampleKey1234567890ABCD82X"
    encrypted = cipher.encrypt(raw)
    assert encrypted != raw
    assert raw not in encrypted
    assert cipher.decrypt(encrypted) == raw
    assert cipher.fingerprint(raw) == cipher.fingerprint(raw)

    masked = mask_api_key(raw)
    assert masked.startswith("AIzaSy")
    assert masked.endswith("82X")
    assert "ExampleKey" not in masked

    scrubbed = scrub_secrets(f"Failed with key {raw} and Bearer sk-or-v1-abcdefghijkl12345678")
    assert raw not in scrubbed
    assert "sk-or-v1-abcdefghijkl12345678" not in scrubbed


def test_api_key_crud_encryption_and_user_isolation():
    client = TestClient(app)
    token_a, user_a = _register_and_login(client, "alice@example.com", "alice")
    token_b, _user_b = _register_and_login(client, "bob@example.com", "bob")
    h_a = {"Authorization": f"Bearer {token_a}"}
    h_b = {"Authorization": f"Bearer {token_b}"}

    # Alice adds two Gemini keys + one OpenRouter key
    r1 = client.post(
        "/api/v1/ai/keys",
        headers=h_a,
        json={"provider": "gemini", "key_name": "Gemini Main", "api_key": "AIzaSyAliceMainKey000000001"},
    )
    r2 = client.post(
        "/api/v1/ai/keys",
        headers=h_a,
        json={"provider": "gemini", "key_name": "Gemini Backup", "api_key": "AIzaSyAliceBackupKey0000002"},
    )
    r3 = client.post(
        "/api/v1/ai/keys",
        headers=h_a,
        json={"provider": "openrouter", "key_name": "OR Main", "api_key": "sk-or-v1-aliceopenrouter123456"},
    )
    assert r1.status_code == 201 and r2.status_code == 201 and r3.status_code == 201
    k1, k2 = r1.json()["key"], r2.json()["key"]

    # Raw key must NEVER appear in API response
    assert "AIzaSyAliceMainKey000000001" not in json.dumps(k1)
    assert "encrypted_key" not in k1
    assert k1["masked_key"].startswith("AIzaSy")

    # Verify encrypted at rest in DB
    db = SessionLocal()
    try:
        db_key = db.query(UserAPIKey).filter(UserAPIKey.id == k1["id"]).first()
        assert db_key is not None
        assert "AIzaSyAliceMainKey000000001" not in db_key.encrypted_key
    finally:
        db.close()

    # Reorder Alice's Gemini keys so k2 becomes priority 1
    reorder = client.post(
        "/api/v1/ai/keys/reorder",
        headers=h_a,
        json={"ordered_key_ids": [k2["id"], k1["id"]]},
    )
    assert reorder.status_code == 200
    gem_keys = [k for k in reorder.json()["keys"] if k["provider"] == "gemini"]
    assert gem_keys[0]["id"] == k2["id"] and gem_keys[0]["priority"] == 1

    # Disable key
    dis = client.patch(f"/api/v1/ai/keys/{k1['id']}", headers=h_a, json={"is_enabled": False})
    assert dis.status_code == 200 and dis.json()["key"]["status"] == "disabled"

    # Strict user isolation: Bob CANNOT see, update, test, or delete Alice's key
    bob_list = client.get("/api/v1/ai/keys", headers=h_b)
    assert bob_list.status_code == 200 and bob_list.json()["keys"] == []
    assert client.patch(f"/api/v1/ai/keys/{k1['id']}", headers=h_b, json={"key_name": "Hacked"}).status_code == 404
    assert client.delete(f"/api/v1/ai/keys/{k1['id']}", headers=h_b).status_code == 404

    # Alice can delete her own key
    assert client.delete(f"/api/v1/ai/keys/{k1['id']}", headers=h_a).status_code == 200


def test_rotation_respects_quota_groups_invalid_keys_and_400():
    db = SessionLocal()
    try:
        user = db.query(User).filter(User.email == "demo@kawaiitoon.app").first()
        assert user is not None

        # Key 1 and Key 2 share "GCP-Project-A"; Key 3 is in "GCP-Project-B"; Key 4 is OpenRouter
        k1 = api_key_manager.create_key(
            db, user.id, "gemini", "Gem A1", "AIzaSyGroupAKeyOne111111111", project_group_label="GCP-Project-A", priority=1
        )
        k2 = api_key_manager.create_key(
            db, user.id, "gemini", "Gem A2", "AIzaSyGroupAKeyTwo222222222", project_group_label="GCP-Project-A", priority=2
        )
        k3 = api_key_manager.create_key(
            db, user.id, "gemini", "Gem B1", "AIzaSyGroupBKeyThree3333333", project_group_label="GCP-Project-B", priority=3
        )
        assert k1.quota_group_id == k2.quota_group_id
        assert k1.quota_group_id != k3.quota_group_id

        rotator = APIKeyRotationService(sleep_fn=lambda _s: None)
        bubbles = [TranslationBubbleInput(id="bubble_1", text="こんにちは！")]
        called_keys = []

        def fake_gemini_translate(api_key, model, bubbles, **_kwargs):
            called_keys.append(api_key)
            if api_key == "AIzaSyGroupAKeyOne111111111":
                raise ProviderAPIError(
                    ClassifiedError(
                        category="daily_quota",
                        status_code=429,
                        user_message="Daily quota exhausted",
                        technical_detail="quota",
                        should_rotate_quota_group=True,
                        mark_key_status="daily_exhausted",
                        cooldown_seconds=3600,
                    )
                )
            return ProviderTranslationResult(
                translations=[
                    TranslationBubbleOutput(
                        id="bubble_1", original="こんにちは！", translated="Hey there!", character="Miku", tone="happy"
                    )
                ],
                provider="gemini",
                model="gemini-2.5-flash",
                input_tokens=40,
                output_tokens=20,
            )

        with patch("app.providers.gemini_provider.GeminiProvider.translate", side_effect=fake_gemini_translate):
            outcome = rotator.execute_translation_with_rotation(
                db=db,
                user_id=user.id,
                bubbles=bubbles,
                source_language="ja",
                target_language="en",
            )

        assert outcome.success is True
        # CRITICAL: Key 2 (same GCP-Project-A quota group) MUST be skipped; rotated straight to Key 3!
        assert called_keys == ["AIzaSyGroupAKeyOne111111111", "AIzaSyGroupBKeyThree3333333"]
        assert outcome.key_used.id == k3.id

        # Now verify 400 Bad Request does NOT blindly rotate across keys
        bad_calls = []

        def fake_400(api_key, **_kwargs):
            bad_calls.append(api_key)
            raise ProviderAPIError(
                ClassifiedError(
                    category="bad_request",
                    status_code=400,
                    user_message="Invalid model parameter",
                    technical_detail="400 bad request",
                    should_rotate_quota_group=False,
                )
            )

        with patch("app.providers.gemini_provider.GeminiProvider.translate", side_effect=fake_400):
            bad_out = rotator.execute_translation_with_rotation(
                db=db,
                user_id=user.id,
                bubbles=bubbles,
                source_language="ja",
                target_language="en",
            )
        assert bad_out.success is False
        assert len(bad_calls) == 1
    finally:
        db.close()


def test_prompt_glossary_and_json_validation():
    bubbles = [
        TranslationBubbleInput(id="bubble_1", text="待ってよ先輩！"),
        TranslationBubbleInput(id="bubble_2", text="魔法の辞典だ！"),
    ]
    sys_p, usr_p = build_comic_translation_prompt(
        bubbles=bubbles,
        source_language="ja",
        target_language="hi",
        glossary=[{"original_term": "魔法の辞典", "translated_term": "भाषा का जादुई ग्रंथ", "term_type": "term"}],
        context_summary="Miku finds a glowing grimoire.",
        previous_dialogue=["Miku: Hello!"],
    )
    assert "Hindi" in sys_p
    assert "भाषा का जादुई ग्रंथ" in usr_p
    assert "Miku finds a glowing grimoire." in usr_p

    valid_json = json.dumps(
        {
            "translations": [
                {"id": "bubble_1", "original": "待ってよ先輩！", "translated": "रुको, सेनपाई!", "character": "Miku", "tone": "excited"},
                {"id": "bubble_2", "original": "魔法の辞典だ！", "translated": "यह भाषा का जादुई ग्रंथ है!", "character": "Sora", "tone": "amazed"},
            ]
        },
        ensure_ascii=False,
    )
    parsed = parse_and_validate_translations(f"```json\n{valid_json}\n```", bubbles)
    assert len(parsed) == 2 and parsed[0].translated == "रुको, सेनपाई!"

    # Malformed JSON must raise ValueError safely
    with pytest.raises(ValueError):
        parse_and_validate_translations("not valid json {{{", bubbles)

    # Incomplete bubble list must raise ValueError safely
    incomplete = json.dumps({"translations": [{"id": "bubble_1", "original": "x", "translated": "Wait!"}]})
    with pytest.raises(ValueError):
        parse_and_validate_translations(incomplete, bubbles)


def test_full_pipeline_rendering_shared_cache_and_glossary_invalidation():
    db = SessionLocal()
    try:
        user_a = db.query(User).filter(User.email == "demo@kawaiitoon.app").first()
        comic = db.query(Comic).filter(Comic.slug == "magic-and-languages").first()
        page = comic.chapters[0].pages[0]

        api_key_manager.create_key(
            db, user_a.id, "gemini", "Demo Gem", "AIzaSyPipelineTestKey99999999"
        )
        ai_call_count = 0

        def fake_translate(api_key, model, bubbles, **_kwargs):
            nonlocal ai_call_count
            ai_call_count += 1
            return ProviderTranslationResult(
                translations=[
                    TranslationBubbleOutput(
                        id=b.id,
                        original=b.text,
                        translated=f"Localized line {idx + 1}!",
                        character="Miku",
                        tone="excited",
                    )
                    for idx, b in enumerate(bubbles)
                ],
                provider="gemini",
                model="gemini-2.5-flash",
                input_tokens=120,
                output_tokens=60,
            )

        with patch("app.providers.gemini_provider.GeminiProvider.translate", side_effect=fake_translate):
            # 1st translation runs full OCR -> AI -> OpenCV inpaint -> Pillow render -> cache
            res1 = comic_translation_service.translate_page(
                db=db, user_id=user_a.id, page_id=page.id, target_language="en"
            )
            assert res1.success is True
            assert res1.cache_hit is False
            assert len(res1.bubbles) == 3
            assert res1.translated_image_url is not None
            rendered_file = BACKEND_DIR / res1.translated_image_url.lstrip("/")
            assert rendered_file.exists() and rendered_file.stat().st_size > 5000
            assert ai_call_count == 1

            # 2nd request hits shared public cache -> ZERO extra AI call!
            res2 = comic_translation_service.translate_page(
                db=db, user_id=user_a.id, page_id=page.id, target_language="en"
            )
            assert res2.success is True
            assert res2.cache_hit is True
            assert ai_call_count == 1

            # Updating glossary bumps glossary_version -> invalidates stale cache!
            glossary_service.upsert_entry(
                db, comic.id, "すごい", "awesome", "term", "Natural slang", user_a.id
            )
            res3 = comic_translation_service.translate_page(
                db=db, user_id=user_a.id, page_id=page.id, target_language="en"
            )
            assert res3.success is True
            assert res3.cache_hit is False
            assert ai_call_count == 2

        # Verify private comic cache isolation
        comic.is_public = False
        comic.allow_shared_cache = False
        db.commit()
        cache_entry = (
            db.query(TranslationCache)
            .filter(TranslationCache.page_id == page.id)
            .first()
        )
        cache_entry.cache_scope = "private"
        cache_entry.owner_user_id = user_a.id
        db.commit()
        assert translation_cache_service.is_authorized(cache_entry, user_a.id, comic) is True
        assert translation_cache_service.is_authorized(cache_entry, "some-other-user", comic) is False
    finally:
        db.close()


def test_end_to_end_api_routes_dashboard_and_local_models():
    client = TestClient(app)
    assert client.get("/health").status_code == 200

    # Login with seeded demo user
    login = client.post(
        "/api/v1/auth/login",
        json={"email": "demo@kawaiitoon.app", "password": "kawaii1234"},
    )
    assert login.status_code == 200
    headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

    # Comics & detail & chapters
    comics_resp = client.get("/api/v1/comics", headers=headers)
    assert comics_resp.status_code == 200
    comics = comics_resp.json()["comics"]
    assert len(comics) >= 4
    first_id = comics[0]["id"]

    detail = client.get(f"/api/v1/comics/{first_id}", headers=headers)
    assert detail.status_code == 200
    ch_id = detail.json()["comic"]["chapters"][0]["id"]

    chapter = client.get(f"/api/v1/chapters/{ch_id}", headers=headers)
    assert chapter.status_code == 200
    assert len(chapter.json()["chapter"]["pages"]) >= 1

    # Bookmark toggle
    assert client.post(f"/api/v1/comics/{first_id}/bookmark", headers=headers).json()["bookmarked"] is True

    # Providers, languages, preferences, dashboard, local models
    assert len(client.get("/api/v1/ai/providers", headers=headers).json()["providers"]) == 3
    assert len(client.get("/api/v1/translate/languages").json()["languages"]) >= 10
    assert client.get("/api/v1/ai/preferences", headers=headers).status_code == 200

    dash = client.get("/api/v1/dashboard/usage", headers=headers)
    assert dash.status_code == 200
    assert "quota_transparency" in dash.json()
    assert dash.json()["quota_transparency"]["has_official_quota"] is False

    local_models = client.get("/api/v1/local-models", headers=headers)
    assert local_models.status_code == 200
    assert len(local_models.json()["models"]) >= 5

    # Local mode honestly reports missing offline package instead of faking translation
    page_id = chapter.json()["chapter"]["pages"][0]["id"]
    local_tr = client.post(
        "/api/v1/translate/page",
        headers=headers,
        json={"page_id": page_id, "target_language": "en", "mode": "local"},
    )
    assert local_tr.status_code == 200
    assert local_tr.json()["success"] is False
    assert "Argos Translate" in local_tr.json()["error_message"]

    # Translation report
    rep = client.post(
        "/api/v1/translate/report",
        headers=headers,
        json={
            "comic_id": first_id,
            "page_id": page_id,
            "bubble_id": "bubble_1",
            "reason": "Tone could be more casual.",
        },
    )
    assert rep.status_code == 200 and rep.json()["ok"] is True
