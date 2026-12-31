# KawaiiToon — AI-Powered Comic Translation Mobile App & Backend

A production-oriented, user-funded comic-reading mobile app (**Expo / React Native + TypeScript**) and modular backend (**FastAPI + SQLAlchemy + OpenCV + Pillow + Fernet encryption**). Every reader brings their own AI API keys (Google Gemini, OpenRouter, Groq) with intelligent provider-compliant key rotation, shared authorized translation caching, comic glossary memory, and optional offline local models.

Visual design is inspired directly by the pastel lavender-pink shoujo comic aesthetic inside `images/`.

---

## Project Structure

```
08_WebToon/
├── images/          # Original visual design references (preserved)
├── backend/         # FastAPI backend, encrypted multi-key manager, OCR/render pipeline, queue, tests
├── mobile/          # Expo React Native TypeScript mobile app (iOS, Android, Web)
├── desktop app/     # Tauri 2 + React + Vite desktop app (Windows, with signed auto-updater)
└── site/            # Comic-themed GitHub Pages download site
```

---

## 1. Backend Setup

```bash
cd backend
cp .env.example .env
# Generate a strong encryption master key for API keys at rest:
python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
# Paste it into ENCRYPTION_MASTER_KEY inside backend/.env

pip install -r requirements.txt
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

### Environment Variables (`backend/.env`)

| Variable | Description |
|---|---|
| `DATABASE_URL` | SQLite default (`sqlite:///./kawaiitoon.db`) or PostgreSQL (`postgresql+psycopg://...`) |
| `JWT_SECRET_KEY` | Secret used to sign session JWT tokens (use 32+ random chars in production) |
| `ENCRYPTION_MASTER_KEY` | Fernet master key used to encrypt user AI API keys before DB storage (**required in production**) |
| `CORS_ORIGINS` | Comma-separated allowed origins |
| `DEFAULT_CACHE_TTL_DAYS` | Translation cache expiration window (default: `30`) |
| `MAX_ROTATION_ATTEMPTS` | Maximum eligible key/provider evaluations per request (default: `4`) |
| `ENABLE_LOCAL_FALLBACK` | Allow falling back to installed offline models in Automatic mode |

Demo account seeded automatically on startup:
- **Email:** `demo@kawaiitoon.app`
- **Password:** `kawaii1234`

Run the backend test suite:

```bash
cd backend
python -m pytest -v
```

---

## 2. Mobile App Setup

```bash
cd mobile
npm install
npx expo start
```

- Press `a` for Android emulator, `i` for iOS simulator, or `w` for Web preview.
- On a **physical phone**, open **Configure Backend URL** on the login screen (or Profile → Backend Server URL) and enter your computer's LAN IP, e.g. `http://192.168.1.10:8000`.
- **Security:** AI provider API keys are **never** stored on the phone or in `AsyncStorage` — only your session JWT token is stored locally.

---

## 3. Configuring User API Keys

1. Sign in and open **Profile → AI & Translation** (or tap **AI Keys** on Home).
2. Tap **Add Key**.
3. Choose a provider (**Google Gemini**, **OpenRouter**, or **Groq**).
4. Enter a custom name, your API key, an optional **Quota / Project Group Label** (to group multiple keys sharing the same underlying project quota), and optional preferred model.
5. Tap **Test Connection** to verify before saving.
6. Use the **↑ / ↓** priority controls to reorder keys per provider, toggle keys on/off, or switch between **Automatic**, **My API Keys**, and **Free Local** modes.

---

## 4. Installing Optional Local OCR & Translation Models

To avoid forced multi-GB downloads, offline engines are modular and installed only when needed on the backend server:

```bash
# Comic OCR (choose one)
pip install paddleocr paddlepaddle    # Best for JP / KR / ZH / EN
pip install easyocr                   # Lightweight PyTorch alternative

# Offline translation (no API key required)
pip install argostranslate            # Supports JA/KO/ZH -> EN, EN -> ES, etc.
# OPUS-MT (EN -> HI, etc.)
pip install transformers sentencepiece torch
```

After installing, open **Profile → Local Offline Models** in the app and tap **Refresh**.

---

## 5. Adding Additional AI Providers

The provider layer is modular — adding a new AI service does **not** require rewriting the translation engine:

1. Create `backend/app/providers/my_provider.py` implementing `BaseAIProvider` (`app/providers/base.py`):
   - `validate_key(api_key)`
   - `list_models(api_key=None)`
   - `check_availability(api_key, model=None)`
   - `translate(api_key, model, bubbles, source_language, target_language, glossary, context_summary, previous_dialogue)`
   - `get_usage_information(api_key)` *(return `status="unavailable"` if provider does not expose quota endpoints)*
   - `classify_error(status_code, body, exc)`
2. Reuse `build_comic_translation_prompt()` and `parse_and_validate_translations()` from `app/providers/base.py`.
3. Register it with one line in `backend/app/providers/registry.py`:
   ```python
   register_provider(MyProvider())
   ```

The new provider automatically appears in Settings, key management, rotation, analytics, and the reader!

---

## 6. Key Rotation & Quota Compliance

- Keys sharing the same `project_group_label` share one `APIQuotaGroup` row.
- If a project hits a rate limit (`429`) or daily quota exhaustion, **all keys in that quota group pause** until cooldown/reset — keys are never rotated blindly to bypass provider quotas.
- `401 Unauthorized` marks a key `invalid` so it is skipped until updated.
- `400 Bad Request` stops rotation immediately and reports the issue cleanly.
- Transient `5xx`/network timeouts retry with controlled exponential backoff + jitter.

---

## 7. In-App Android Updates

KawaiiToon checks GitHub Releases for newer `.apk` releases:
- Silent check on app startup (toggleable under **Profile → Auto-Check Updates**).
- Manual **Check for Updates** button under **Profile → Settings**.
- Shows release notes, a direct-GitHub download warning (with *Do not show again*), live download progress, and opens Android's installer while preserving local settings.

---

## 8. Desktop App (`desktop app/`)

A pastel **Tauri 2 + React + TypeScript** desktop reader with a collapsible lavender sidebar (`Ctrl+B`), drag-and-drop API key priority reordering, side-by-side bilingual comic reader, and built-in one-click updates:

```bash
cd "desktop app"
npm install
npm run dev        # Browser UI preview at http://127.0.0.1:1420
npm run tauri dev  # Native desktop window
npm run tauri build
```

Desktop releases are triggered on `v*` tags (separate from `mobile-v*` tags used for Android APK releases).
