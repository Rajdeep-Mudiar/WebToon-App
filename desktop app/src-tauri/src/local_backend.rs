use aes_gcm::{
    aead::{Aead, KeyInit},
    Aes256Gcm, Nonce,
};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use chrono::{DateTime, Duration, Utc};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, HashSet},
    fs,
    path::PathBuf,
    sync::Mutex,
};
use tauri::State;
use uuid::Uuid;

// ---------------------------------------------------------------------------
// Storage structs (persisted inside %APPDATA%\KawaiiToon\store.json)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalUser {
    pub id: String,
    pub email: String,
    pub username: String,
    pub display_name: String,
    pub avatar_key: String,
    pub role: String,
    pub password_salt: String,
    pub password_hash: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PublicUser {
    pub id: String,
    pub email: String,
    pub username: String,
    pub display_name: String,
    pub avatar_key: String,
    pub role: String,
}

impl From<&LocalUser> for PublicUser {
    fn from(u: &LocalUser) -> Self {
        Self {
            id: u.id.clone(),
            email: u.email.clone(),
            username: u.username.clone(),
            display_name: u.display_name.clone(),
            avatar_key: u.avatar_key.clone(),
            role: u.role.clone(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoredKey {
    pub id: String,
    pub user_id: String,
    pub provider: String,
    pub key_name: String,
    pub encrypted_key: String,
    pub masked_key: String,
    pub preferred_model: Option<String>,
    pub project_group_label: Option<String>,
    pub priority: i32,
    pub is_enabled: bool,
    pub status: String,
    pub last_used_at: Option<String>,
    pub last_error: Option<String>,
    pub cooldown_until: Option<String>,
    pub requests_count: i32,
    pub success_count: i32,
    pub failure_count: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PublicKey {
    pub id: String,
    pub provider: String,
    pub key_name: String,
    pub masked_key: String,
    pub preferred_model: Option<String>,
    pub project_group_label: Option<String>,
    pub quota_group_status: String,
    pub priority: i32,
    pub is_enabled: bool,
    pub status: String,
    pub last_used_at: Option<String>,
    pub last_error: Option<String>,
    pub requests_count: i32,
    pub success_count: i32,
    pub failure_count: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalPrefs {
    pub preferred_provider: String,
    pub provider_order: Vec<String>,
    pub translation_mode: String,
    pub source_language: String,
    pub target_language: String,
    pub display_mode: String,
    pub ocr_engine: String,
    pub auto_translate_next: bool,
    pub rotation_enabled: bool,
    pub respect_quota_groups: bool,
    pub allow_local_fallback: bool,
}

impl Default for LocalPrefs {
    fn default() -> Self {
        Self {
            preferred_provider: "gemini".into(),
            provider_order: vec!["gemini".into(), "openrouter".into(), "groq".into()],
            translation_mode: "auto".into(),
            source_language: "auto".into(),
            target_language: "en".into(),
            display_mode: "bubble_overlay".into(),
            ocr_engine: "auto".into(),
            auto_translate_next: true,
            rotation_enabled: true,
            respect_quota_groups: true,
            allow_local_fallback: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UsageEntry {
    pub user_id: String,
    pub provider: String,
    pub input_tokens: i64,
    pub output_tokens: i64,
    pub translated_pages: i64,
    pub cache_hit: bool,
    pub success: bool,
    pub day: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct LocalStore {
    pub users: Vec<LocalUser>,
    pub keys: Vec<StoredKey>,
    pub prefs: HashMap<String, LocalPrefs>,
    pub quota_cooldowns: HashMap<String, String>,
    pub usage: Vec<UsageEntry>,
    pub cache: HashMap<String, Value>,
    pub active_user_id: Option<String>,
}

pub struct BackendState {
    pub store_path: PathBuf,
    pub key_bytes: [u8; 32],
    pub data: Mutex<LocalStore>,
}

impl BackendState {
    pub fn load() -> Self {
        let base_dir = dirs::data_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join("KawaiiToon");
        let _ = fs::create_dir_all(&base_dir);
        let key_path = base_dir.join("vault.key");
        let store_path = base_dir.join("store.json");

        let key_bytes = if key_path.exists() {
            let raw = fs::read(&key_path).unwrap_or_default();
            if raw.len() == 32 {
                let mut arr = [0u8; 32];
                arr.copy_from_slice(&raw);
                arr
            } else {
                generate_and_save_key(&key_path)
            }
        } else {
            generate_and_save_key(&key_path)
        };

        let mut store: LocalStore = fs::read_to_string(&store_path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();

        // Ensure seeded demo account exists out of the box
        if !store.users.iter().any(|u| u.email == "demo@kawaiitoon.app") {
            let (salt, hash) = hash_password("kawaii1234", None);
            store.users.push(LocalUser {
                id: Uuid::new_v4().to_string(),
                email: "demo@kawaiitoon.app".into(),
                username: "miku_reader".into(),
                display_name: "Miku".into(),
                avatar_key: "avatar_lavender_girl.png".into(),
                role: "creator".into(),
                password_salt: salt,
                password_hash: hash,
                created_at: Utc::now().to_rfc3339(),
            });
            save_store(&store_path, &store);
        }

        Self {
            store_path,
            key_bytes,
            data: Mutex::new(store),
        }
    }

    fn encrypt(&self, plaintext: &str) -> Result<String, String> {
        let cipher = Aes256Gcm::new_from_slice(&self.key_bytes).map_err(|e| e.to_string())?;
        let mut nonce_bytes = [0u8; 12];
        rand::thread_rng().fill_bytes(&mut nonce_bytes);
        let nonce = Nonce::from_slice(&nonce_bytes);
        let ct = cipher
            .encrypt(nonce, plaintext.as_bytes())
            .map_err(|_| "Could not encrypt credential.".to_string())?;
        let mut combined = Vec::with_capacity(12 + ct.len());
        combined.extend_from_slice(&nonce_bytes);
        combined.extend_from_slice(&ct);
        Ok(B64.encode(combined))
    }

    fn decrypt(&self, encoded: &str) -> Result<String, String> {
        let raw = B64.decode(encoded).map_err(|_| "Invalid stored key.".to_string())?;
        if raw.len() < 13 {
            return Err("Corrupted stored key.".into());
        }
        let (nonce_bytes, ct) = raw.split_at(12);
        let cipher = Aes256Gcm::new_from_slice(&self.key_bytes).map_err(|e| e.to_string())?;
        let pt = cipher
            .decrypt(Nonce::from_slice(nonce_bytes), ct)
            .map_err(|_| "Could not unlock stored key.".to_string())?;
        String::from_utf8(pt).map_err(|_| "Stored key encoding invalid.".into())
    }
}

fn generate_and_save_key(path: &PathBuf) -> [u8; 32] {
    let mut arr = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut arr);
    let _ = fs::write(path, arr);
    arr
}

fn save_store(path: &PathBuf, store: &LocalStore) {
    if let Ok(json_str) = serde_json::to_string_pretty(store) {
        let _ = fs::write(path, json_str);
    }
}

fn hash_password(password: &str, existing_salt: Option<&str>) -> (String, String) {
    let salt = match existing_salt {
        Some(s) => s.to_string(),
        None => {
            let mut b = [0u8; 16];
            rand::thread_rng().fill_bytes(&mut b);
            hex::encode(b)
        }
    };
    let mut hasher = Sha256::new();
    hasher.update(salt.as_bytes());
    hasher.update(b":");
    hasher.update(password.as_bytes());
    (salt, hex::encode(hasher.finalize()))
}

fn mask_key(raw: &str) -> String {
    let s = raw.trim();
    if s.len() <= 8 {
        return "********".into();
    }
    let prefix = if s.len() >= 16 { 6 } else { 3 };
    let suffix = if s.len() >= 12 { 3 } else { 2 };
    let stars = "*".repeat((s.len() - prefix - suffix).clamp(6, 15));
    format!("{}{}{}", &s[..prefix], stars, &s[s.len() - suffix..])
}

fn group_fp(user_id: &str, provider: &str, label: &Option<String>, key_id: &str) -> String {
    match label {
        Some(l) if !l.trim().is_empty() => format!("{}:{}:grp:{}", user_id, provider, l.trim().to_lowercase()),
        _ => format!("{}:{}:key:{}", user_id, provider, key_id),
    }
}

fn is_cooldown_active(ts: &Option<String>) -> bool {
    if let Some(s) = ts {
        if let Ok(dt) = DateTime::parse_from_rfc3339(s) {
            return Utc::now() < dt.with_timezone(&Utc);
        }
    }
    false
}

fn to_public_key(k: &StoredKey, store: &LocalStore) -> PublicKey {
    let fp = group_fp(&k.user_id, &k.provider, &k.project_group_label, &k.id);
    let q_status = if is_cooldown_active(&store.quota_cooldowns.get(&fp).cloned()) {
        "rate_limited".to_string()
    } else {
        "available".to_string()
    };
    PublicKey {
        id: k.id.clone(),
        provider: k.provider.clone(),
        key_name: k.key_name.clone(),
        masked_key: k.masked_key.clone(),
        preferred_model: k.preferred_model.clone(),
        project_group_label: k.project_group_label.clone(),
        quota_group_status: q_status,
        priority: k.priority,
        is_enabled: k.is_enabled,
        status: k.status.clone(),
        last_used_at: k.last_used_at.clone(),
        last_error: k.last_error.clone(),
        requests_count: k.requests_count,
        success_count: k.success_count,
        failure_count: k.failure_count,
    }
}

// ---------------------------------------------------------------------------
// Auth commands
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn local_register(
    state: State<'_, BackendState>,
    email: String,
    username: String,
    display_name: String,
    password: String,
) -> Result<Value, String> {
    let email = email.trim().to_lowercase();
    let username = username.trim().to_lowercase();
    if email.len() < 5 || !email.contains('@') {
        return Err("Please enter a valid email address.".into());
    }
    if password.len() < 6 {
        return Err("Password must be at least 6 characters.".into());
    }
    let mut store = state.data.lock().map_err(|_| "State locked.")?;
    if store.users.iter().any(|u| u.email == email) {
        return Err("An account with this email already exists.".into());
    }
    if store.users.iter().any(|u| u.username == username) {
        return Err("This username is already taken.".into());
    }
    let (salt, hash) = hash_password(&password, None);
    let user = LocalUser {
        id: Uuid::new_v4().to_string(),
        email,
        username,
        display_name: display_name.trim().to_string(),
        avatar_key: "avatar_lavender_girl.png".into(),
        role: "reader".into(),
        password_salt: salt,
        password_hash: hash,
        created_at: Utc::now().to_rfc3339(),
    };
    let pub_user = PublicUser::from(&user);
    store.active_user_id = Some(user.id.clone());
    store.users.push(user);
    save_store(&state.store_path, &store);
    Ok(json!({ "access_token": format!("local:{}", pub_user.id), "user": pub_user }))
}

#[tauri::command]
pub fn local_login(
    state: State<'_, BackendState>,
    email: String,
    password: String,
) -> Result<Value, String> {
    let email = email.trim().to_lowercase();
    let mut store = state.data.lock().map_err(|_| "State locked.")?;
    let user = store
        .users
        .iter()
        .find(|u| u.email == email)
        .cloned()
        .ok_or_else(|| "Invalid email or password.".to_string())?;
    let (_, check) = hash_password(&password, Some(&user.password_salt));
    if check != user.password_hash {
        return Err("Invalid email or password.".into());
    }
    store.active_user_id = Some(user.id.clone());
    save_store(&state.store_path, &store);
    Ok(json!({ "access_token": format!("local:{}", user.id), "user": PublicUser::from(&user) }))
}

#[tauri::command]
pub fn local_me(state: State<'_, BackendState>, user_id: String) -> Result<Value, String> {
    let store = state.data.lock().map_err(|_| "State locked.")?;
    let user = store
        .users
        .iter()
        .find(|u| u.id == user_id)
        .ok_or_else(|| "Session expired. Please sign in again.".to_string())?;
    Ok(json!({ "user": PublicUser::from(user) }))
}

#[tauri::command]
pub fn local_update_profile(
    state: State<'_, BackendState>,
    user_id: String,
    display_name: Option<String>,
    avatar_key: Option<String>,
) -> Result<Value, String> {
    let mut store = state.data.lock().map_err(|_| "State locked.")?;
    let user = store
        .users
        .iter_mut()
        .find(|u| u.id == user_id)
        .ok_or_else(|| "Account not found.".to_string())?;
    if let Some(dn) = display_name {
        user.display_name = dn.trim().to_string();
    }
    if let Some(ak) = avatar_key {
        user.avatar_key = ak;
    }
    let pub_u = PublicUser::from(&*user);
    save_store(&state.store_path, &store);
    Ok(json!({ "user": pub_u }))
}

// ---------------------------------------------------------------------------
// Providers, API keys & preferences
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn local_list_providers(state: State<'_, BackendState>, user_id: String) -> Result<Value, String> {
    let store = state.data.lock().map_err(|_| "State locked.")?;
    let defs = vec![
        ("gemini", "Google Gemini", "Primary AI translation engine using Gemini Flash models.", "https://ai.google.dev/gemini-api/docs/models", "AIza..."),
        ("openrouter", "OpenRouter", "Multi-model gateway with free and paid model options.", "https://openrouter.ai/docs", "sk-or-v1-..."),
        ("groq", "Groq", "Fast inference provider for low-latency text translation.", "https://console.groq.com/docs/models", "gsk_..."),
    ];
    let providers: Vec<Value> = defs
        .into_iter()
        .enumerate()
        .map(|(i, (id, name, desc, docs, hint))| {
            let matching: Vec<&StoredKey> = store
                .keys
                .iter()
                .filter(|k| k.user_id == user_id && k.provider == id)
                .collect();
            let active = matching.iter().filter(|k| k.is_enabled && k.status == "active").count();
            json!({
                "id": id,
                "display_name": name,
                "description": desc,
                "docs_url": docs,
                "key_prefix_hint": hint,
                "preferred_model": "auto",
                "auto_select_model": true,
                "is_enabled": true,
                "priority": i + 1,
                "key_count": matching.len(),
                "active_key_count": active
            })
        })
        .collect();
    Ok(json!({ "providers": providers }))
}

#[tauri::command]
pub fn local_list_provider_models(provider: String) -> Result<Value, String> {
    let models = match provider.as_str() {
        "gemini" => vec![
            json!({ "id": "auto", "display_name": "Auto (Best Available Flash)", "description": "Automatically detects and uses the newest Flash model available on your key.", "free_tier_note": "Always avoids retired model IDs.", "is_recommended": true, "is_deprecated": false }),
            json!({ "id": "gemini-3.5-flash", "display_name": "Gemini 3.5 Flash", "description": "Fast multimodal model ideal for comic dialogue.", "free_tier_note": "Depends on your Google AI Studio account tier.", "is_recommended": false, "is_deprecated": false }),
            json!({ "id": "gemini-3.5-flash-lite", "display_name": "Gemini 3.5 Flash-Lite", "description": "Lightweight cost-efficient multimodal model.", "free_tier_note": "Subject to account limits.", "is_recommended": false, "is_deprecated": false }),
            json!({ "id": "gemini-2.5-flash", "display_name": "Gemini 2.5 Flash", "description": "Previous Flash model (legacy fallback).", "free_tier_note": "Availability varies by account age.", "is_recommended": false, "is_deprecated": true }),
        ],
        "openrouter" => vec![
            json!({ "id": "openrouter/free", "display_name": "OpenRouter Free Auto-Router", "description": "Automatically routes to an available free model (including vision).", "free_tier_note": "Recommended — adapts automatically as free models change.", "is_recommended": true, "is_deprecated": false }),
            json!({ "id": "nvidia/nemotron-3.5-super-vl:free", "display_name": "Nemotron 3.5 Super VL (Free)", "description": "Strong open multimodal vision model via OpenRouter.", "free_tier_note": "Free-tier rate limits apply.", "is_recommended": false, "is_deprecated": false }),
        ],
        _ => vec![
            json!({ "id": "auto", "display_name": "Auto (Best Live Groq Model)", "description": "Checks your Groq account live and picks an active vision or text model.", "free_tier_note": "Automatically skips deprecated models.", "is_recommended": true, "is_deprecated": false }),
            json!({ "id": "qwen/qwen3.8-27b", "display_name": "Qwen 3.8 27B (Vision)", "description": "Multimodal model supporting text and comic page images.", "free_tier_note": "Depends on your Groq organization tier.", "is_recommended": false, "is_deprecated": false }),
            json!({ "id": "meta-llama/llama-4-maverick-17b-128e-instruct", "display_name": "Llama 4 Maverick (Vision)", "description": "Large MoE multimodal vision model on Groq.", "free_tier_note": "Depends on your Groq organization tier.", "is_recommended": false, "is_deprecated": false }),
            json!({ "id": "llama-3.3-70b-versatile", "display_name": "Llama 3.3 70B Versatile (Text)", "description": "Fast text-only model for bundled sample bubbles.", "free_tier_note": "Depends on your Groq organization tier.", "is_recommended": false, "is_deprecated": false }),
        ],
    };
    Ok(json!({ "provider": provider, "models": models }))
}

#[tauri::command]
pub fn local_list_keys(state: State<'_, BackendState>, user_id: String) -> Result<Value, String> {
    let store = state.data.lock().map_err(|_| "State locked.")?;
    let mut keys: Vec<PublicKey> = store
        .keys
        .iter()
        .filter(|k| k.user_id == user_id)
        .map(|k| to_public_key(k, &store))
        .collect();
    keys.sort_by_key(|k| (k.provider.clone(), k.priority));
    Ok(json!({ "keys": keys }))
}

#[tauri::command]
pub fn local_create_key(
    state: State<'_, BackendState>,
    user_id: String,
    provider: String,
    key_name: String,
    api_key: String,
    preferred_model: Option<String>,
    project_group_label: Option<String>,
    is_enabled: bool,
) -> Result<Value, String> {
    let cleaned = api_key.trim();
    if cleaned.len() < 8 {
        return Err("API key appears too short.".into());
    }
    let encrypted = state.encrypt(cleaned)?;
    let mut store = state.data.lock().map_err(|_| "State locked.")?;
    let prov = provider.to_lowercase();
    let count = store.keys.iter().filter(|k| k.user_id == user_id && k.provider == prov).count() as i32;
    let rec = StoredKey {
        id: Uuid::new_v4().to_string(),
        user_id,
        provider: prov,
        key_name: key_name.trim().to_string(),
        encrypted_key: encrypted,
        masked_key: mask_key(cleaned),
        preferred_model,
        project_group_label: project_group_label.filter(|s| !s.trim().is_empty()),
        priority: count + 1,
        is_enabled,
        status: if is_enabled { "active".into() } else { "disabled".into() },
        last_used_at: None,
        last_error: None,
        cooldown_until: None,
        requests_count: 0,
        success_count: 0,
        failure_count: 0,
    };
    let pub_key = to_public_key(&rec, &store);
    store.keys.push(rec);
    save_store(&state.store_path, &store);
    Ok(json!({ "key": pub_key }))
}

#[tauri::command]
pub fn local_update_key(
    state: State<'_, BackendState>,
    user_id: String,
    key_id: String,
    key_name: Option<String>,
    api_key: Option<String>,
    preferred_model: Option<String>,
    project_group_label: Option<String>,
    is_enabled: Option<bool>,
) -> Result<Value, String> {
    let new_encrypted = match api_key.as_deref().map(str::trim) {
        Some(k) if !k.is_empty() => Some((state.encrypt(k)?, mask_key(k))),
        _ => None,
    };
    let mut store = state.data.lock().map_err(|_| "State locked.")?;
    let idx = store
        .keys
        .iter()
        .position(|k| k.id == key_id && k.user_id == user_id)
        .ok_or_else(|| "API key not found.".to_string())?;
    {
        let rec = &mut store.keys[idx];
        if let Some(n) = key_name {
            rec.key_name = n.trim().to_string();
        }
        if let Some(pm) = preferred_model {
            let trimmed = pm.trim();
            rec.preferred_model = if trimmed.is_empty() || trimmed.eq_ignore_ascii_case("auto") {
                None
            } else {
                Some(trimmed.to_string())
            };
        }
        if let Some(pg) = project_group_label {
            rec.project_group_label = if pg.trim().is_empty() { None } else { Some(pg) };
        }
        if let Some((enc, masked)) = new_encrypted {
            rec.encrypted_key = enc;
            rec.masked_key = masked;
            rec.status = "active".into();
            rec.last_error = None;
            rec.cooldown_until = None;
        }
        if let Some(en) = is_enabled {
            rec.is_enabled = en;
            rec.status = if !en {
                "disabled".into()
            } else if rec.status == "disabled" {
                "active".into()
            } else {
                rec.status.clone()
            };
        }
    }
    let pub_key = to_public_key(&store.keys[idx], &store);
    save_store(&state.store_path, &store);
    Ok(json!({ "key": pub_key }))
}

#[tauri::command]
pub fn local_delete_key(state: State<'_, BackendState>, user_id: String, key_id: String) -> Result<Value, String> {
    let mut store = state.data.lock().map_err(|_| "State locked.")?;
    let before = store.keys.len();
    store.keys.retain(|k| !(k.id == key_id && k.user_id == user_id));
    if store.keys.len() == before {
        return Err("API key not found.".into());
    }
    save_store(&state.store_path, &store);
    Ok(json!({ "deleted": true }))
}

#[tauri::command]
pub fn local_reorder_keys(
    state: State<'_, BackendState>,
    user_id: String,
    ordered_key_ids: Vec<String>,
) -> Result<Value, String> {
    let mut store = state.data.lock().map_err(|_| "State locked.")?;
    let mut counters: HashMap<String, i32> = HashMap::new();
    for kid in ordered_key_ids {
        if let Some(k) = store.keys.iter_mut().find(|k| k.id == kid && k.user_id == user_id) {
            let entry = counters.entry(k.provider.clone()).or_insert(0);
            *entry += 1;
            k.priority = *entry;
        }
    }
    let mut pub_keys: Vec<PublicKey> = store
        .keys
        .iter()
        .filter(|k| k.user_id == user_id)
        .map(|k| to_public_key(k, &store))
        .collect();
    pub_keys.sort_by_key(|k| (k.provider.clone(), k.priority));
    save_store(&state.store_path, &store);
    Ok(json!({ "keys": pub_keys }))
}

#[tauri::command]
pub fn local_get_preferences(state: State<'_, BackendState>, user_id: String) -> Result<Value, String> {
    let store = state.data.lock().map_err(|_| "State locked.")?;
    let pref = store.prefs.get(&user_id).cloned().unwrap_or_default();
    Ok(json!({ "preferences": pref }))
}

#[tauri::command]
pub fn local_update_preferences(
    state: State<'_, BackendState>,
    user_id: String,
    patch: Value,
) -> Result<Value, String> {
    let mut store = state.data.lock().map_err(|_| "State locked.")?;
    let pref = store.prefs.entry(user_id).or_default();
    if let Some(v) = patch.get("preferred_provider").and_then(Value::as_str) {
        pref.preferred_provider = v.to_lowercase();
    }
    if let Some(v) = patch.get("translation_mode").and_then(Value::as_str) {
        pref.translation_mode = v.to_string();
    }
    if let Some(v) = patch.get("target_language").and_then(Value::as_str) {
        pref.target_language = v.to_string();
    }
    if let Some(v) = patch.get("display_mode").and_then(Value::as_str) {
        pref.display_mode = v.to_string();
    }
    if let Some(v) = patch.get("auto_translate_next").and_then(Value::as_bool) {
        pref.auto_translate_next = v;
    }
    if let Some(v) = patch.get("rotation_enabled").and_then(Value::as_bool) {
        pref.rotation_enabled = v;
    }
    if let Some(v) = patch.get("respect_quota_groups").and_then(Value::as_bool) {
        pref.respect_quota_groups = v;
    }
    if let Some(v) = patch.get("allow_local_fallback").and_then(Value::as_bool) {
        pref.allow_local_fallback = v;
    }
    let cloned = pref.clone();
    save_store(&state.store_path, &store);
    Ok(json!({ "preferences": cloned }))
}

// ---------------------------------------------------------------------------
// Real Provider API Testing & Comic Translation (Gemini / OpenRouter / Groq)
// ---------------------------------------------------------------------------

async fn validate_key_remote(provider: &str, api_key: &str) -> (bool, String) {
    let client = match reqwest::Client::builder().timeout(std::time::Duration::from_secs(20)).build() {
        Ok(c) => c,
        Err(_) => return (false, "Could not create network client.".into()),
    };
    let resp = match provider {
        "gemini" => client
            .get("https://generativelanguage.googleapis.com/v1beta/models?pageSize=5")
            .header("x-goog-api-key", api_key)
            .send()
            .await,
        "openrouter" => client
            .get("https://openrouter.ai/api/v1/auth/key")
            .bearer_auth(api_key)
            .send()
            .await,
        "groq" => client
            .get("https://api.groq.com/openai/v1/models")
            .bearer_auth(api_key)
            .send()
            .await,
        _ => return (false, format!("Unsupported provider: {}", provider)),
    };
    match resp {
        Ok(r) if r.status().is_success() => (true, format!("{} API key verified and ready!", provider)),
        Ok(r) if r.status().as_u16() == 401 => (false, "This API key is invalid. Please double-check it.".into()),
        Ok(r) if r.status().as_u16() == 403 => (false, "This API key lacks permission for this service.".into()),
        Ok(r) if r.status().as_u16() == 429 => (false, "Rate limit reached temporarily. Try again shortly.".into()),
        Ok(r) => (false, format!("Provider returned status {}.", r.status().as_u16())),
        Err(_) => (false, "Could not reach the AI provider. Check your internet connection.".into()),
    }
}

#[tauri::command]
pub async fn local_test_unsaved_key(provider: String, api_key: String) -> Result<Value, String> {
    let (ok, message) = validate_key_remote(&provider.to_lowercase(), api_key.trim()).await;
    Ok(json!({ "ok": ok, "message": message }))
}

#[tauri::command]
pub async fn local_test_saved_key(
    state: State<'_, BackendState>,
    user_id: String,
    key_id: String,
) -> Result<Value, String> {
    let (provider, raw_key) = {
        let store = state.data.lock().map_err(|_| "State locked.")?;
        let k = store
            .keys
            .iter()
            .find(|k| k.id == key_id && k.user_id == user_id)
            .ok_or_else(|| "API key not found.".to_string())?;
        (k.provider.clone(), state.decrypt(&k.encrypted_key)?)
    };
    let (ok, message) = validate_key_remote(&provider, &raw_key).await;
    let pub_key = {
        let mut store = state.data.lock().map_err(|_| "State locked.")?;
        let idx = store.keys.iter().position(|k| k.id == key_id && k.user_id == user_id).unwrap();
        {
            let k = &mut store.keys[idx];
            if ok {
                k.status = if k.is_enabled { "active".into() } else { "disabled".into() };
                k.last_error = None;
                k.cooldown_until = None;
            } else {
                k.last_error = Some(message.clone());
                if message.contains("invalid") {
                    k.status = "invalid".into();
                }
            }
        }
        let pk = to_public_key(&store.keys[idx], &store);
        save_store(&state.store_path, &store);
        pk
    };
    Ok(json!({ "ok": ok, "message": message, "key": pub_key }))
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct BubbleInput {
    pub id: String,
    pub text: String,
    pub bbox: Value,
    pub speaker_hint: Option<String>,
}

fn extract_json_object(raw: &str) -> &str {
    let s = raw.trim();
    if let (Some(start), Some(end)) = (s.find('{'), s.rfind('}')) {
        if end > start {
            return &s[start..=end];
        }
    }
    s
}

async fn discover_gemini_flash_models(client: &reqwest::Client, api_key: &str) -> Vec<String> {
    let mut found = Vec::new();
    let resp = client
        .get("https://generativelanguage.googleapis.com/v1beta/models?pageSize=100")
        .header("x-goog-api-key", api_key)
        .send()
        .await;
    if let Ok(r) = resp {
        if r.status().is_success() {
            if let Ok(data) = r.json::<Value>().await {
                if let Some(arr) = data["models"].as_array() {
                    for m in arr {
                        let methods = m["supportedGenerationMethods"].as_array();
                        let can_gen = methods
                            .map(|ms| ms.iter().any(|x| x.as_str() == Some("generateContent")))
                            .unwrap_or(false);
                        if !can_gen {
                            continue;
                        }
                        let raw_name = m["name"].as_str().unwrap_or("");
                        let id = raw_name.strip_prefix("models/").unwrap_or(raw_name);
                        let lower = id.to_lowercase();
                        if !lower.starts_with("gemini-") || !lower.contains("flash") {
                            continue;
                        }
                        if lower.contains("tts")
                            || lower.contains("image")
                            || lower.contains("audio")
                            || lower.contains("live")
                            || lower.contains("embedding")
                            || lower.contains("2.0-flash")
                            || lower.contains("1.5-")
                            || lower.contains("1.0-")
                            || lower.contains("thinking")
                        {
                            continue;
                        }
                        found.push(id.to_string());
                    }
                }
            }
        }
    }
    // Sort newest flash models first, preferring stable over preview and non-lite over lite
    found.sort_by(|a, b| {
        let score = |s: &str| -> (i32, i32, i32, String) {
            let l = s.to_lowercase();
            let gen = if l.contains("gemini-4") {
                40
            } else if l.contains("gemini-3.8") {
                38
            } else if l.contains("gemini-3.5") {
                35
            } else if l.contains("gemini-3.") {
                32
            } else if l.contains("gemini-2.5") {
                25
            } else {
                10
            };
            let stable = if l.contains("preview") || l.contains("exp") { 0 } else { 1 };
            let full = if l.contains("lite") { 0 } else { 1 };
            (gen, stable, full, s.to_string())
        };
        score(b).cmp(&score(a))
    });
    found.dedup();
    if found.is_empty() {
        found = vec![
            "gemini-3.5-flash".into(),
            "gemini-3.5-flash-lite".into(),
            "gemini-2.5-flash".into(),
        ];
    }
    found
}

async fn discover_groq_models(client: &reqwest::Client, api_key: &str, vision: bool) -> Vec<String> {
    let mut live_ids = Vec::new();
    let resp = client
        .get("https://api.groq.com/openai/v1/models")
        .bearer_auth(api_key)
        .send()
        .await;
    if let Ok(r) = resp {
        if r.status().is_success() {
            if let Ok(data) = r.json::<Value>().await {
                if let Some(arr) = data["data"].as_array() {
                    for m in arr {
                        let active = m["active"].as_bool().unwrap_or(true);
                        if !active {
                            continue;
                        }
                        if let Some(id) = m["id"].as_str() {
                            live_ids.push(id.to_string());
                        }
                    }
                }
            }
        }
    }
    let mut ordered = Vec::new();
    if vision {
        let preferred = [
            "qwen/qwen3.8-27b",
            "meta-llama/llama-4-maverick-17b-128e-instruct",
            "meta-llama/llama-4-scout-17b-16e-instruct",
            "meta-models/muse-spark-open",
        ];
        for p in preferred {
            if live_ids.iter().any(|x| x == p) {
                ordered.push(p.to_string());
            }
        }
        for id in &live_ids {
            let l = id.to_lowercase();
            if !ordered.contains(id)
                && (l.contains("vision")
                    || l.contains("-vl")
                    || l.contains("maverick")
                    || l.contains("scout")
                    || l.contains("qwen3.8")
                    || l.contains("muse-spark"))
            {
                ordered.push(id.clone());
            }
        }
        // Only fall back to hardcoded defaults if /models call failed completely
        if live_ids.is_empty() {
            ordered = vec![
                "qwen/qwen3.8-27b".into(),
                "meta-llama/llama-4-maverick-17b-128e-instruct".into(),
            ];
        }
    } else {
        let preferred = [
            "llama-3.3-70b-versatile",
            "openai/gpt-oss-120b",
            "qwen/qwen3.8-27b",
            "llama-3.1-8b-instant",
        ];
        for p in preferred {
            if live_ids.iter().any(|x| x == p) {
                ordered.push(p.to_string());
            }
        }
        for id in &live_ids {
            let l = id.to_lowercase();
            if !ordered.contains(id)
                && !l.contains("whisper")
                && !l.contains("tts")
                && !l.contains("guard")
                && !l.contains("prompt-guard")
                && !l.contains("orpheus")
            {
                ordered.push(id.clone());
            }
        }
        if ordered.is_empty() {
            ordered = vec!["llama-3.3-70b-versatile".into(), "llama-3.1-8b-instant".into()];
        }
    }
    ordered
}

async fn call_provider_translate(
    provider: &str,
    api_key: &str,
    model: &str,
    bubbles: &[BubbleInput],
    source_language: &str,
    target_language: &str,
    glossary: &[Value],
) -> Result<(Vec<Value>, i64, i64, String), (Option<u16>, String)> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(30))
        .build()
        .map_err(|_| (None, "Could not create HTTP client.".to_string()))?;

    let sys = format!(
        "You are a senior comic/manga localization translator. Translate all dialogue bubbles from {} into natural, expressive {}. Preserve tone, personality, humor, and honorifics. Keep every bubble id identical. Return ONLY valid JSON: {{\"translations\":[{{\"id\":\"bubble_1\",\"original\":\"...\",\"translated\":\"...\",\"character\":\"...\",\"tone\":\"...\"}}]}}",
        source_language, target_language
    );
    let user_payload = json!({
        "bubbles": bubbles.iter().map(|b| json!({"id": b.id, "text": b.text, "speaker_hint": b.speaker_hint})).collect::<Vec<_>>(),
        "glossary": glossary
    });
    let user_prompt = format!("Localize every speech bubble below:\n{}", user_payload);

    let (raw_text, in_tok, out_tok, used_model) = match provider {
        "gemini" => {
            let mut candidates = Vec::new();
            let wants_custom = !model.is_empty() && model != "auto" && model != "gemini-2.0-flash";
            if wants_custom {
                candidates.push(model.to_string());
            }
            for m in discover_gemini_flash_models(&client, api_key).await {
                if !candidates.contains(&m) {
                    candidates.push(m);
                }
            }
            candidates.truncate(3);

            let mut last_err = (Some(404), "No available Google Gemini Flash model found for this key.".to_string());
            let mut ok_res = None;
            for m in candidates {
                let url = format!("https://generativelanguage.googleapis.com/v1beta/models/{}:generateContent", m);
                let resp = client
                    .post(&url)
                    .header("x-goog-api-key", api_key)
                    .json(&json!({
                        "systemInstruction": { "parts": [{ "text": sys }] },
                        "contents": [{ "role": "user", "parts": [{ "text": user_prompt }] }],
                        "generationConfig": { "temperature": 0.35, "responseMimeType": "application/json" }
                    }))
                    .send()
                    .await;
                let resp = match resp {
                    Ok(r) => r,
                    Err(_) => {
                        last_err = (None, "Could not reach Google Gemini.".to_string());
                        break;
                    }
                };
                let status = resp.status().as_u16();
                if !resp.status().is_success() {
                    let body = resp.text().await.unwrap_or_default();
                    last_err = (Some(status), friendly_provider_status(provider, status, &body));
                    if status == 404 {
                        continue;
                    }
                    return Err(last_err);
                }
                let data: Value = resp.json().await.map_err(|_| (Some(status), "Invalid Gemini response.".into()))?;
                let text = data["candidates"][0]["content"]["parts"][0]["text"]
                    .as_str()
                    .unwrap_or("")
                    .to_string();
                let it = data["usageMetadata"]["promptTokenCount"].as_i64().unwrap_or(0);
                let ot = data["usageMetadata"]["candidatesTokenCount"].as_i64().unwrap_or(0);
                ok_res = Some((text, it, ot, m));
                break;
            }
            ok_res.ok_or(last_err)?
        }
        "openrouter" | "groq" => {
            let url = if provider == "openrouter" {
                "https://openrouter.ai/api/v1/chat/completions"
            } else {
                "https://api.groq.com/openai/v1/chat/completions"
            };
            let mut candidates = Vec::new();
            if provider == "openrouter" {
                if !model.is_empty() && model != "auto" && model != "google/gemini-2.0-flash-exp:free" {
                    candidates.push(model.to_string());
                }
                for fallback in ["openrouter/free", "nvidia/nemotron-3.5-super-vl:free"] {
                    if !candidates.iter().any(|x| x == fallback) {
                        candidates.push(fallback.to_string());
                    }
                }
            } else {
                if !model.is_empty() && model != "auto" {
                    candidates.push(model.to_string());
                }
                for m in discover_groq_models(&client, api_key, false).await {
                    if !candidates.contains(&m) {
                        candidates.push(m);
                    }
                }
            }
            candidates.truncate(3);

            let mut last_err = (Some(404), format!("No available {} model found.", provider));
            let mut ok_res = None;
            for m in candidates {
                let resp = client
                    .post(url)
                    .bearer_auth(api_key)
                    .json(&json!({
                        "model": m,
                        "temperature": 0.35,
                        "response_format": { "type": "json_object" },
                        "messages": [
                            { "role": "system", "content": sys },
                            { "role": "user", "content": user_prompt }
                        ]
                    }))
                    .send()
                    .await;
                let resp = match resp {
                    Ok(r) => r,
                    Err(_) => {
                        last_err = (None, format!("Could not reach {}.", provider));
                        break;
                    }
                };
                let status = resp.status().as_u16();
                if !resp.status().is_success() {
                    let body = resp.text().await.unwrap_or_default();
                    last_err = (Some(status), friendly_provider_status(provider, status, &body));
                    if status == 404 || status == 400 {
                        continue;
                    }
                    return Err(last_err);
                }
                let data: Value = resp.json().await.map_err(|_| (Some(status), "Invalid provider response.".into()))?;
                let text = data["choices"][0]["message"]["content"]
                    .as_str()
                    .unwrap_or("")
                    .to_string();
                let it = data["usage"]["prompt_tokens"].as_i64().unwrap_or(0);
                let ot = data["usage"]["completion_tokens"].as_i64().unwrap_or(0);
                ok_res = Some((text, it, ot, m));
                break;
            }
            ok_res.ok_or(last_err)?
        }
        _ => return Err((Some(400), format!("Unsupported provider: {}", provider))),
    };

    let parsed: Value = serde_json::from_str(extract_json_object(&raw_text))
        .map_err(|_| (Some(500), "The AI returned an incomplete response format. Please retry.".into()))?;
    let list = parsed["translations"]
        .as_array()
        .cloned()
        .ok_or_else(|| (Some(500), "Missing translations list in AI response.".into()))?;
    let mut merged = Vec::new();
    for b in bubbles {
        if let Some(hit) = list.iter().find(|it| it["id"].as_str() == Some(b.id.as_str())) {
            let tr = hit["translated"].as_str().unwrap_or("").trim();
            if !tr.is_empty() {
                merged.push(json!({
                    "id": b.id,
                    "original": hit["original"].as_str().unwrap_or(&b.text),
                    "translated": tr,
                    "character": hit["character"].as_str().unwrap_or(b.speaker_hint.as_deref().unwrap_or("Unknown")),
                    "tone": hit["tone"].as_str().unwrap_or("neutral"),
                    "bbox": b.bbox
                }));
            }
        }
    }
    if merged.len() != bubbles.len() {
        return Err((Some(500), "AI translation was incomplete. Please retry.".into()));
    }
    Ok((merged, in_tok, out_tok, used_model))
}

fn lang_display_name(code: &str) -> &str {
    match code.trim().to_lowercase().as_str() {
        "auto" | "" => "the detected language",
        "en" => "English",
        "hi" => "Hindi",
        "as" => "Assamese",
        "bn" => "Bengali",
        "ja" => "Japanese",
        "ko" => "Korean",
        "zh" | "zh-cn" | "zh-hans" => "Simplified Chinese",
        "zh-tw" | "zh-hk" | "zh-hant" => "Traditional Chinese",
        "es" => "Spanish",
        "fr" => "French",
        "de" => "German",
        "pt" => "Portuguese",
        "pt-br" => "Brazilian Portuguese",
        "ru" => "Russian",
        "id" => "Indonesian",
        "th" => "Thai",
        "vi" => "Vietnamese",
        "ar" => "Arabic",
        "it" => "Italian",
        _ => code,
    }
}

fn friendly_provider_status(provider: &str, status: u16, body: &str) -> String {
    let lower = body.to_lowercase();
    let pname = match provider {
        "gemini" => "Google Gemini",
        "openrouter" => "OpenRouter",
        "groq" => "Groq",
        _ => provider,
    };
    match status {
        401 => format!("Your {} API key is invalid. Please update it in AI & Keys.", pname),
        403 => format!("Your {} API key lacks permission for this model or request.", pname),
        429 => format!("{} temporarily reached its rate limit. Trying another eligible key or wait a moment.", pname),
        404 => format!("The selected {} model is unavailable right now. Switch to auto or another model.", pname),
        400 if lower.contains("image") || lower.contains("vision") || lower.contains("multimodal") => {
            format!("The selected {} model does not support reading comic page images. Try Google Gemini Flash or a vision model.", pname)
        }
        _ => format!("{} returned status {}. Please retry shortly.", pname, status),
    }
}

async fn fetch_image_bytes(url: &str) -> Result<(String, String), String> {
    if !is_allowed_mangadex_image_url(url) {
        return Err("Unsupported image host.".into());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(25))
        .user_agent("KawaiiToon/1.0 (+https://github.com/Rajdeep-Mudiar/WebToon-App)")
        .build()
        .map_err(|e| format!("Network client error: {}", e))?;
    let resp = client
        .get(url)
        .header("Referer", "https://mangadex.org/")
        .send()
        .await
        .map_err(|e| format!("Image load failed: {}", e))?;
    if !resp.status().is_success() {
        return Err(format!("Image server returned HTTP {}.", resp.status().as_u16()));
    }
    let content_type = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("image/jpeg")
        .split(';')
        .next()
        .unwrap_or("image/jpeg")
        .to_string();
    let bytes = resp.bytes().await.map_err(|e| format!("Read failed: {}", e))?;
    Ok((content_type, B64.encode(bytes)))
}

async fn call_provider_vision_translate(
    provider: &str,
    api_key: &str,
    model: &str,
    image_mime: &str,
    image_b64: &str,
    source_language: &str,
    target_language: &str,
    glossary: &[Value],
) -> Result<(Vec<Value>, i64, i64, String, String), (Option<u16>, String)> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(60))
        .build()
        .map_err(|_| (None, "Could not create HTTP client.".to_string()))?;

    let target_name = lang_display_name(target_language);
    let source_name = lang_display_name(source_language);
    let glossary_note = if glossary.is_empty() {
        String::new()
    } else {
        format!("\nRespect this glossary:\n{}", json!(glossary))
    };

    let sys = format!(
        "You are a senior comic/webtoon OCR and localization translator. Carefully read EVERY speech bubble, thought bubble, narration box, and important caption visible in the image, in natural reading order. Translate each one from {} into natural, expressive {}. Preserve character personalities, emotions, humor, sarcasm, and honorifics where appropriate. Ignore watermarks, page numbers, and pure tiny SFX unless they carry dialogue meaning. For each bubble, provide its tight bounding box on a 0-1000 normalized scale as box_2d: [ymin, xmin, ymax, xmax] where 0 is top/left and 1000 is bottom/right. If there is no dialogue text on the page, return an empty translations array. Return ONLY valid JSON with this exact schema: {{\"source_language_detected\":\"en/pt/ja/ko/zh/etc\",\"translations\":[{{\"id\":\"bubble_1\",\"original\":\"exact text\",\"translated\":\"natural localization\",\"character\":\"speaker guess\",\"tone\":\"neutral/excited/angry/shocked/etc\",\"box_2d\":[100,200,260,480]}}]}}{}",
        source_name, target_name, glossary_note
    );

    let (raw_text, in_tok, out_tok, used_model) = match provider {
        "gemini" => {
            let mut candidates = Vec::new();
            let wants_custom = !model.is_empty() && model != "auto" && model != "gemini-2.0-flash";
            if wants_custom {
                candidates.push(model.to_string());
            }
            for m in discover_gemini_flash_models(&client, api_key).await {
                if !candidates.contains(&m) {
                    candidates.push(m);
                }
            }
            candidates.truncate(3);

            let mut last_err = (Some(404), "No available Google Gemini Flash model found for this key.".to_string());
            let mut ok_res = None;
            for m in candidates {
                let url = format!(
                    "https://generativelanguage.googleapis.com/v1beta/models/{}:generateContent",
                    m
                );
                let resp = client
                    .post(&url)
                    .header("x-goog-api-key", api_key)
                    .json(&json!({
                        "systemInstruction": { "parts": [{ "text": sys }] },
                        "contents": [{
                            "role": "user",
                            "parts": [
                                { "text": format!("Detect every speech bubble on this comic page and translate it into {}. Return only the JSON object.", target_name) },
                                { "inline_data": { "mime_type": image_mime, "data": image_b64 } }
                            ]
                        }],
                        "generationConfig": { "temperature": 0.25, "responseMimeType": "application/json" }
                    }))
                    .send()
                    .await;
                let resp = match resp {
                    Ok(r) => r,
                    Err(_) => {
                        last_err = (None, "Could not reach Google Gemini.".to_string());
                        break;
                    }
                };
                let status = resp.status().as_u16();
                if !resp.status().is_success() {
                    let err_body = resp.text().await.unwrap_or_default();
                    last_err = (Some(status), friendly_provider_status(provider, status, &err_body));
                    if status == 404 {
                        continue;
                    }
                    return Err(last_err);
                }
                let data: Value = resp
                    .json()
                    .await
                    .map_err(|_| (Some(status), "Invalid Gemini response.".into()))?;
                let text = data["candidates"][0]["content"]["parts"][0]["text"]
                    .as_str()
                    .unwrap_or("")
                    .to_string();
                let it = data["usageMetadata"]["promptTokenCount"].as_i64().unwrap_or(0);
                let ot = data["usageMetadata"]["candidatesTokenCount"].as_i64().unwrap_or(0);
                ok_res = Some((text, it, ot, m));
                break;
            }
            ok_res.ok_or(last_err)?
        }
        "openrouter" | "groq" => {
            let url = if provider == "openrouter" {
                "https://openrouter.ai/api/v1/chat/completions"
            } else {
                "https://api.groq.com/openai/v1/chat/completions"
            };
            let mut candidates = Vec::new();
            if provider == "openrouter" {
                if !model.is_empty()
                    && model != "auto"
                    && model != "google/gemini-2.0-flash-exp:free"
                    && !model.contains("llama-3.3-70b-instruct")
                {
                    candidates.push(model.to_string());
                }
                for fallback in ["openrouter/free", "nvidia/nemotron-3.5-super-vl:free"] {
                    if !candidates.iter().any(|x| x == fallback) {
                        candidates.push(fallback.to_string());
                    }
                }
            } else {
                let lower_m = model.to_lowercase();
                if !model.is_empty()
                    && model != "auto"
                    && (lower_m.contains("vision")
                        || lower_m.contains("-vl")
                        || lower_m.contains("maverick")
                        || lower_m.contains("scout")
                        || lower_m.contains("qwen3.8")
                        || lower_m.contains("muse-spark"))
                {
                    candidates.push(model.to_string());
                }
                for m in discover_groq_models(&client, api_key, true).await {
                    if !candidates.contains(&m) {
                        candidates.push(m);
                    }
                }
                if candidates.is_empty() {
                    return Err((
                        Some(400),
                        "No image-reading model is currently available on your Groq account. Add a free Google Gemini or OpenRouter key in AI & Keys to translate online comic pages.".into(),
                    ));
                }
            }
            candidates.truncate(3);

            let data_url = format!("data:{};base64,{}", image_mime, image_b64);
            let mut last_err = (Some(404), format!("No available {} vision model found.", provider));
            let mut ok_res = None;
            for m in candidates {
                for use_json_format in [true, false] {
                    let mut payload = json!({
                        "model": m,
                        "temperature": 0.25,
                        "messages": [
                            { "role": "system", "content": sys },
                            {
                                "role": "user",
                                "content": [
                                    { "type": "text", "text": format!("Detect every speech bubble on this comic page and translate it into {}. Return only the JSON object.", target_name) },
                                    { "type": "image_url", "image_url": { "url": data_url } }
                                ]
                            }
                        ]
                    });
                    if use_json_format {
                        payload["response_format"] = json!({ "type": "json_object" });
                    }
                    let resp = client.post(url).bearer_auth(api_key).json(&payload).send().await;
                    let resp = match resp {
                        Ok(r) => r,
                        Err(_) => {
                            last_err = (None, format!("Could not reach {}.", provider));
                            break;
                        }
                    };
                    let status = resp.status().as_u16();
                    if !resp.status().is_success() {
                        let err_body = resp.text().await.unwrap_or_default();
                        let lower_err = err_body.to_lowercase();
                        last_err = (Some(status), friendly_provider_status(provider, status, &err_body));
                        if status == 400
                            && use_json_format
                            && (lower_err.contains("response_format") || lower_err.contains("json_object"))
                        {
                            continue;
                        }
                        if status == 404 || status == 400 {
                            break;
                        }
                        return Err(last_err);
                    }
                    let data: Value = resp
                        .json()
                        .await
                        .map_err(|_| (Some(status), "Invalid provider response.".into()))?;
                    let text = data["choices"][0]["message"]["content"]
                        .as_str()
                        .unwrap_or("")
                        .to_string();
                    let it = data["usage"]["prompt_tokens"].as_i64().unwrap_or(0);
                    let ot = data["usage"]["completion_tokens"].as_i64().unwrap_or(0);
                    ok_res = Some((text, it, ot, m.clone()));
                    break;
                }
                if ok_res.is_some() {
                    break;
                }
            }
            ok_res.ok_or(last_err)?
        }
        _ => return Err((Some(400), format!("Unsupported provider: {}", provider))),
    };

    let parsed: Value = serde_json::from_str(extract_json_object(&raw_text))
        .map_err(|_| (Some(500), "The AI returned an incomplete response format. Please retry.".into()))?;
    let detected = parsed["source_language_detected"]
        .as_str()
        .unwrap_or(source_language)
        .to_string();
    let list = parsed["translations"]
        .as_array()
        .cloned()
        .ok_or_else(|| (Some(500), "Missing translations list in AI response.".into()))?;

    let mut merged = Vec::new();
    for (idx, it) in list.iter().enumerate() {
        let tr = it["translated"].as_str().unwrap_or("").trim();
        if tr.is_empty() {
            continue;
        }
        let orig = it["original"].as_str().unwrap_or("").trim();
        let coords = it["box_2d"].as_array();
        let (x, y, w, h) = if let Some(arr) = coords {
            if arr.len() == 4 {
                let ymin = arr[0].as_f64().unwrap_or(0.0).clamp(0.0, 990.0);
                let xmin = arr[1].as_f64().unwrap_or(0.0).clamp(0.0, 990.0);
                let ymax = arr[2].as_f64().unwrap_or(ymin + 80.0).clamp(ymin + 25.0, 1000.0);
                let xmax = arr[3].as_f64().unwrap_or(xmin + 140.0).clamp(xmin + 40.0, 1000.0);
                (xmin.round() as i64, ymin.round() as i64, (xmax - xmin).round() as i64, (ymax - ymin).round() as i64)
            } else {
                (100, (80 + idx * 140).min(820) as i64, 340, 110)
            }
        } else {
            (100, (80 + idx * 140).min(820) as i64, 340, 110)
        };
        let id = it["id"]
            .as_str()
            .filter(|s| !s.trim().is_empty())
            .map(|s| s.to_string())
            .unwrap_or_else(|| format!("bubble_{}", idx + 1));
        merged.push(json!({
            "id": id,
            "original": if orig.is_empty() { tr } else { orig },
            "translated": tr,
            "character": it["character"].as_str().unwrap_or("Speaker"),
            "tone": it["tone"].as_str().unwrap_or("neutral"),
            "bbox": { "x": x, "y": y, "w": w, "h": h }
        }));
    }
    Ok((merged, in_tok, out_tok, used_model, detected))
}

#[tauri::command]
pub async fn local_translate_page(
    state: State<'_, BackendState>,
    user_id: String,
    comic_id: String,
    chapter_id: String,
    page_id: String,
    image_url: String,
    source_language: String,
    target_language: String,
    bubbles: Vec<BubbleInput>,
    glossary: Vec<Value>,
    glossary_version: i32,
    force_refresh: bool,
    mode: Option<String>,
) -> Result<Value, String> {
    let pref_snapshot = {
        let store = state.data.lock().map_err(|_| "State locked.")?;
        store.prefs.get(&user_id).cloned().unwrap_or_default()
    };
    let effective_mode = mode
        .as_deref()
        .filter(|m| !m.trim().is_empty())
        .unwrap_or(&pref_snapshot.translation_mode)
        .to_lowercase();

    // Honest Free Local mode boundary check (no fake offline translation!)
    if effective_mode == "local" {
        let probe = probe_local_env();
        let ocr_ok = probe["ocr_ready"].as_bool().unwrap_or(false);
        let tr_ok = probe["translation_ready"].as_bool().unwrap_or(false);
        return Ok(json!({
            "success": false,
            "page_id": page_id,
            "comic_id": comic_id,
            "chapter_id": chapter_id,
            "source_language": source_language,
            "target_language": target_language,
            "cache_hit": false,
            "cache_scope": "private",
            "bubbles": [],
            "original_image_url": image_url,
            "error_message": if ocr_ok && tr_ok {
                "Local packages were detected on your computer, but running them requires Custom Server mode. Switch to Custom Server in Settings, or use Automatic / My API Keys mode."
            } else {
                "Free Local mode needs offline OCR and translation packs running on a connected Custom Server. Switch to Automatic / My API Keys mode, or check Local Models for setup details."
            }
        }));
    }

    let is_vision = bubbles.is_empty() && is_allowed_mangadex_image_url(&image_url);
    let cache_key = if is_vision {
        format!("{}|{}|{}|{}|vision-v1", page_id, source_language, target_language, glossary_version)
    } else {
        format!("{}|{}|{}|{}", page_id, source_language, target_language, glossary_version)
    };
    if !force_refresh {
        let mut store = state.data.lock().map_err(|_| "State locked.")?;
        if let Some(cached) = store.cache.get(&cache_key).cloned() {
            store.usage.push(UsageEntry {
                user_id,
                provider: cached["provider"].as_str().unwrap_or("cache").to_string(),
                input_tokens: 0,
                output_tokens: 0,
                translated_pages: 1,
                cache_hit: true,
                success: true,
                day: Utc::now().format("%m/%d").to_string(),
            });
            save_store(&state.store_path, &store);
            let mut out = cached;
            out["cache_hit"] = json!(true);
            return Ok(out);
        }
    }

    // Build ordered candidate key list respecting preferences & quota groups
    let (candidates, respect_groups, rotation_enabled, allow_local_fallback) = {
        let store = state.data.lock().map_err(|_| "State locked.")?;
        let pref = store.prefs.get(&user_id).cloned().unwrap_or_default();
        let mut order = vec![pref.preferred_provider.clone()];
        for p in pref.provider_order {
            if !order.contains(&p) {
                order.push(p);
            }
        }
        let mut list = Vec::new();
        for p in order {
            let mut ks: Vec<StoredKey> = store
                .keys
                .iter()
                .filter(|k| k.user_id == user_id && k.provider == p && k.is_enabled)
                .cloned()
                .collect();
            ks.sort_by_key(|k| k.priority);
            for k in ks {
                if k.status == "invalid" || k.status == "forbidden" {
                    continue;
                }
                if is_cooldown_active(&k.cooldown_until) {
                    continue;
                }
                let fp = group_fp(&k.user_id, &k.provider, &k.project_group_label, &k.id);
                if pref.respect_quota_groups && is_cooldown_active(&store.quota_cooldowns.get(&fp).cloned()) {
                    continue;
                }
                if let Ok(raw) = state.decrypt(&k.encrypted_key) {
                    list.push((k, raw, fp));
                }
            }
        }
        (list, pref.respect_quota_groups, pref.rotation_enabled, pref.allow_local_fallback)
    };

    if candidates.is_empty() {
        let local_note = if effective_mode == "auto" && allow_local_fallback {
            " Local offline fallback is unavailable in Built-in mode because no Custom Server with offline packs is connected."
        } else {
            ""
        };
        return Ok(json!({
            "success": false,
            "page_id": page_id,
            "comic_id": comic_id,
            "chapter_id": chapter_id,
            "source_language": source_language,
            "target_language": target_language,
            "cache_hit": false,
            "cache_scope": "private",
            "bubbles": [],
            "original_image_url": image_url,
            "error_message": format!("No eligible API key is enabled right now. Add or enable a Google Gemini, OpenRouter, or Groq key in AI & Keys.{}", local_note)
        }));
    }

    let vision_img = if is_vision {
        match fetch_image_bytes(&image_url).await {
            Ok(pair) => Some(pair),
            Err(e) => {
                return Ok(json!({
                    "success": false,
                    "page_id": page_id,
                    "comic_id": comic_id,
                    "chapter_id": chapter_id,
                    "source_language": source_language,
                    "target_language": target_language,
                    "cache_hit": false,
                    "cache_scope": "private",
                    "bubbles": [],
                    "original_image_url": image_url,
                    "error_message": format!("Could not load the comic page image for translation. {}", e)
                }));
            }
        }
    } else {
        None
    };

    let mut exhausted_groups = HashSet::new();
    let mut last_err = "All configured providers are currently unavailable.".to_string();

    for (key_meta, raw_key, fp) in candidates {
        if respect_groups && exhausted_groups.contains(&fp) {
            continue;
        }
        let model = key_meta.preferred_model.clone().unwrap_or_else(|| "auto".into());
        let outcome = if let Some((ref mime, ref b64)) = vision_img {
            call_provider_vision_translate(
                &key_meta.provider,
                &raw_key,
                &model,
                mime,
                b64,
                &source_language,
                &target_language,
                &glossary,
            )
            .await
        } else {
            call_provider_translate(
                &key_meta.provider,
                &raw_key,
                &model,
                &bubbles,
                &source_language,
                &target_language,
                &glossary,
            )
            .await
            .map(|(tb, it, ot, um)| (tb, it, ot, um, source_language.clone()))
        };
        match outcome {
            Ok((translated_bubbles, in_tok, out_tok, used_model, detected_lang)) => {
                let mut result = json!({
                    "success": true,
                    "page_id": page_id,
                    "comic_id": comic_id,
                    "chapter_id": chapter_id,
                    "source_language": detected_lang,
                    "target_language": target_language,
                    "cache_hit": false,
                    "cache_scope": "private",
                    "provider": key_meta.provider,
                    "model": used_model,
                    "ocr_engine": if is_vision { "ai-vision-ocr" } else { "bundled-bubble-index" },
                    "bubbles": translated_bubbles,
                    "original_image_url": image_url,
                    "translated_image_url": null
                });
                if is_vision {
                    result["coord_space"] = json!("norm1000");
                }
                let mut store = state.data.lock().map_err(|_| "State locked.")?;
                if let Some(k) = store.keys.iter_mut().find(|k| k.id == key_meta.id) {
                    k.requests_count += 1;
                    k.success_count += 1;
                    k.status = "active".into();
                    k.last_used_at = Some(Utc::now().to_rfc3339());
                    k.last_error = None;
                    k.cooldown_until = None;
                }
                store.quota_cooldowns.remove(&fp);
                store.cache.insert(cache_key, result.clone());
                store.usage.push(UsageEntry {
                    user_id,
                    provider: key_meta.provider,
                    input_tokens: in_tok,
                    output_tokens: out_tok,
                    translated_pages: 1,
                    cache_hit: false,
                    success: true,
                    day: Utc::now().format("%m/%d").to_string(),
                });
                save_store(&state.store_path, &store);
                return Ok(result);
            }
            Err((code, msg)) => {
                last_err = msg.clone();
                let mut store = state.data.lock().map_err(|_| "State locked.")?;
                if let Some(k) = store.keys.iter_mut().find(|k| k.id == key_meta.id) {
                    k.requests_count += 1;
                    k.failure_count += 1;
                    k.last_error = Some(msg.clone());
                    match code {
                        Some(401) => k.status = "invalid".into(),
                        Some(403) => k.status = "forbidden".into(),
                        Some(429) => {
                            k.status = "rate_limited".into();
                            let until = (Utc::now() + Duration::seconds(60)).to_rfc3339();
                            k.cooldown_until = Some(until.clone());
                            store.quota_cooldowns.insert(fp.clone(), until);
                            exhausted_groups.insert(fp.clone());
                        }
                        _ => {}
                    }
                }
                store.usage.push(UsageEntry {
                    user_id: user_id.clone(),
                    provider: key_meta.provider,
                    input_tokens: 0,
                    output_tokens: 0,
                    translated_pages: 0,
                    cache_hit: false,
                    success: false,
                    day: Utc::now().format("%m/%d").to_string(),
                });
                save_store(&state.store_path, &store);
                if (code == Some(400) && !is_vision) || !rotation_enabled {
                    break;
                }
            }
        }
    }

    Ok(json!({
        "success": false,
        "page_id": page_id,
        "comic_id": comic_id,
        "chapter_id": chapter_id,
        "source_language": source_language,
        "target_language": target_language,
        "cache_hit": false,
        "cache_scope": "private",
        "bubbles": [],
        "original_image_url": image_url,
        "error_message": if effective_mode == "auto" && allow_local_fallback {
            format!("{} Local offline fallback is not ready (no Custom Server with offline packs detected).", last_err)
        } else {
            last_err
        }
    }))
}

fn is_local_host_url(url: &str) -> bool {
    let rest = if let Some(r) = url.strip_prefix("http://") {
        r
    } else if let Some(r) = url.strip_prefix("https://") {
        r
    } else {
        return false;
    };
    let host_port = rest.split('/').next().unwrap_or("");
    let host = host_port.split(':').next().unwrap_or("").to_lowercase();
    host == "localhost" || host == "127.0.0.1" || host == "10.0.2.2" || host == "::1"
}

fn probe_local_env() -> Value {
    use std::process::Command;
    let script = "import importlib.util, json; print(json.dumps({'paddleocr': bool(importlib.util.find_spec('paddleocr')), 'argostranslate': bool(importlib.util.find_spec('argostranslate')), 'opus_mt': bool(importlib.util.find_spec('transformers') and importlib.util.find_spec('sentencepiece'))}))";
    let mut python_ok = false;
    let mut has_paddle = false;
    let mut has_argos = false;
    let mut has_opus = false;
    for bin in ["python", "python3"] {
        if let Ok(out) = Command::new(bin).args(["-c", script]).output() {
            if out.status.success() {
                python_ok = true;
                if let Ok(v) = serde_json::from_slice::<Value>(&out.stdout) {
                    has_paddle = v["paddleocr"].as_bool().unwrap_or(false);
                    has_argos = v["argostranslate"].as_bool().unwrap_or(false);
                    has_opus = v["opus_mt"].as_bool().unwrap_or(false);
                }
                break;
            }
        }
    }
    let st = |flag: bool| if flag { "installed" } else { "not_installed" };
    let models = vec![
        json!({ "id": "paddleocr-multilingual", "name": "PaddleOCR (JP/KR/ZH/EN)", "model_type": "ocr", "engine": "paddleocr", "source_language": "auto", "target_language": "text", "size_mb": 190, "required_storage_mb": 420, "description": "High-accuracy comic text detection & OCR for optional server mode.", "install_command": "pip install paddleocr paddlepaddle", "status": st(has_paddle), "progress": if has_paddle { 100 } else { 0 } }),
        json!({ "id": "argos-ja-en", "name": "Argos Translate: JA → EN", "model_type": "translation", "engine": "argostranslate", "source_language": "ja", "target_language": "en", "size_mb": 115, "required_storage_mb": 240, "description": "Offline Japanese to English neural translation for optional server mode.", "install_command": "pip install argostranslate", "status": st(has_argos), "progress": if has_argos { 100 } else { 0 } }),
        json!({ "id": "argos-ko-en", "name": "Argos Translate: KO → EN", "model_type": "translation", "engine": "argostranslate", "source_language": "ko", "target_language": "en", "size_mb": 110, "required_storage_mb": 230, "description": "Offline Korean to English translation for manhwa dialogue.", "install_command": "pip install argostranslate", "status": st(has_argos), "progress": if has_argos { 100 } else { 0 } }),
        json!({ "id": "argos-zh-en", "name": "Argos Translate: ZH → EN", "model_type": "translation", "engine": "argostranslate", "source_language": "zh", "target_language": "en", "size_mb": 108, "required_storage_mb": 225, "description": "Offline Chinese to English translation for manhua dialogue.", "install_command": "pip install argostranslate", "status": st(has_argos), "progress": if has_argos { 100 } else { 0 } }),
        json!({ "id": "opus-mt-en-hi", "name": "OPUS-MT: EN → HI (Hindi)", "model_type": "translation", "engine": "opus_mt", "source_language": "en", "target_language": "hi", "size_mb": 295, "required_storage_mb": 650, "description": "Helsinki-NLP offline English to Hindi model for optional server mode.", "install_command": "pip install transformers sentencepiece torch", "status": st(has_opus), "progress": if has_opus { 100 } else { 0 } }),
    ];
    let installed_count = models.iter().filter(|m| m["status"] == "installed").count();
    let total_count = models.len();
    json!({
        "models": models,
        "installed_count": installed_count,
        "total_count": total_count,
        "sidecar_connected": false,
        "python_detected": python_ok,
        "ocr_ready": has_paddle,
        "translation_ready": has_argos || has_opus,
        "environment_label": if python_ok {
            "Built-in mode (local Python detected, no server attached)"
        } else {
            "Built-in mode (no local translation server attached)"
        },
        "checked_at": Utc::now().to_rfc3339()
    })
}

#[tauri::command]
pub async fn local_probe_local_models() -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(probe_local_env)
        .await
        .map_err(|_| "Could not inspect local environment.".to_string())
}

#[tauri::command]
pub async fn local_check_server_health(
    url: String,
    allow_insecure_http: bool,
    kind: Option<String>,
) -> Result<Value, String> {
    let cleaned = url.trim().trim_end_matches('/').to_string();
    let checked_at = Utc::now().to_rfc3339();
    if !(cleaned.starts_with("https://") || cleaned.starts_with("http://")) {
        return Ok(json!({
            "ok": false,
            "latency_ms": 0,
            "message": "Server URL must start with https:// or http://.",
            "url": cleaned,
            "checked_at": checked_at
        }));
    }
    if cleaned.starts_with("http://") && !is_local_host_url(&cleaned) && !allow_insecure_http {
        return Ok(json!({
            "ok": false,
            "latency_ms": 0,
            "message": "Plain HTTP to a remote server is blocked for safety. Use HTTPS or enable local HTTP override.",
            "url": cleaned,
            "checked_at": checked_at
        }));
    }
    let is_sd = kind.as_deref() == Some("image");
    let probe_url = if is_sd {
        format!("{}/sdapi/v1/sd-models", cleaned)
    } else {
        format!("{}/api/v1/translate/languages", cleaned)
    };
    let start = std::time::Instant::now();
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(6))
        .build()
        .map_err(|_| "Could not create network client.".to_string())?;
    match client.get(&probe_url).send().await {
        Ok(r) => {
            let ms = start.elapsed().as_millis() as i64;
            let code = r.status().as_u16();
            if r.status().is_success() {
                Ok(json!({
                    "ok": true,
                    "status_code": code,
                    "latency_ms": ms,
                    "message": if is_sd {
                        format!("Image server connected ({} ms).", ms)
                    } else {
                        format!("Custom Server connected ({} ms).", ms)
                    },
                    "url": cleaned,
                    "checked_at": checked_at
                }))
            } else {
                Ok(json!({
                    "ok": false,
                    "status_code": code,
                    "latency_ms": ms,
                    "message": format!("Server responded with HTTP {}.", code),
                    "url": cleaned,
                    "checked_at": checked_at
                }))
            }
        }
        Err(_) => Ok(json!({
            "ok": false,
            "latency_ms": start.elapsed().as_millis() as i64,
            "message": if is_sd {
                "Could not reach an SDXL-compatible Image Server at this URL."
            } else {
                "Could not reach the Custom Server at this URL. Check that it is running."
            },
            "url": cleaned,
            "checked_at": checked_at
        })),
    }
}

#[tauri::command]
pub async fn local_enhance_prompt(
    state: State<'_, BackendState>,
    user_id: String,
    prompt: String,
    negative_prompt: String,
    style_preset: String,
    manga_color: bool,
) -> Result<Value, String> {
    let cleaned_prompt = prompt.trim();
    if cleaned_prompt.is_empty() {
        return Ok(json!({
            "ok": false,
            "enhanced_prompt": "",
            "negative_prompt": negative_prompt,
            "style_tags": [],
            "composition_note": "",
            "error_message": "Enter a rough comic scene idea first."
        }));
    }

    let (candidates, respect_groups, rotation_enabled) = {
        let store = state.data.lock().map_err(|_| "State locked.")?;
        let pref = store.prefs.get(&user_id).cloned().unwrap_or_default();
        let mut order = vec![pref.preferred_provider.clone()];
        for p in pref.provider_order {
            if !order.contains(&p) {
                order.push(p);
            }
        }
        let mut list = Vec::new();
        for p in order {
            let mut ks: Vec<StoredKey> = store
                .keys
                .iter()
                .filter(|k| k.user_id == user_id && k.provider == p && k.is_enabled)
                .cloned()
                .collect();
            ks.sort_by_key(|k| k.priority);
            for k in ks {
                if k.status == "invalid" || k.status == "forbidden" || is_cooldown_active(&k.cooldown_until) {
                    continue;
                }
                let fp = group_fp(&k.user_id, &k.provider, &k.project_group_label, &k.id);
                if pref.respect_quota_groups && is_cooldown_active(&store.quota_cooldowns.get(&fp).cloned()) {
                    continue;
                }
                if let Ok(raw) = state.decrypt(&k.encrypted_key) {
                    list.push((k, raw, fp));
                }
            }
        }
        (list, pref.respect_quota_groups, pref.rotation_enabled)
    };

    if candidates.is_empty() {
        return Ok(json!({
            "ok": false,
            "enhanced_prompt": "",
            "negative_prompt": negative_prompt,
            "style_tags": [],
            "composition_note": "",
            "error_message": "Add a Google Gemini, OpenRouter, or Groq API key in AI & Keys to use Prompt Enhancer."
        }));
    }

    let sys = format!(
        "You are an expert anime/webtoon illustration prompt engineer. Rewrite the user's rough scene idea into a rich, vivid image generation prompt optimized for '{}'{}. Return ONLY valid JSON: {{\"enhanced_prompt\":\"...\",\"negative_prompt\":\"...\",\"style_tags\":[\"...\"],\"composition_note\":\"...\"}}",
        style_preset,
        if manga_color { " in crisp manga color style" } else { "" }
    );
    let user_msg = format!(
        "Scene idea: {}\nCurrent negative prompt: {}",
        cleaned_prompt,
        negative_prompt.trim()
    );
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(30))
        .build()
        .map_err(|_| "Could not create HTTP client.".to_string())?;
    let mut exhausted_groups = HashSet::new();
    let mut last_err = "Could not enhance prompt right now.".to_string();

    for (key_meta, raw_key, fp) in candidates {
        if respect_groups && exhausted_groups.contains(&fp) {
            continue;
        }
        let model = key_meta.preferred_model.clone().unwrap_or_else(|| "auto".into());
        let resp_res: Result<(String, String), (Option<u16>, String)> = match key_meta.provider.as_str() {
            "gemini" => {
                let mut ms = Vec::new();
                if !model.is_empty() && model != "auto" && model != "gemini-2.0-flash" {
                    ms.push(model);
                }
                for d in discover_gemini_flash_models(&client, &raw_key).await {
                    if !ms.contains(&d) { ms.push(d); }
                }
                ms.truncate(2);
                let mut out = Err((Some(404), "No available Gemini model found.".into()));
                for m in ms {
                    let url = format!("https://generativelanguage.googleapis.com/v1beta/models/{}:generateContent", m);
                    if let Ok(r) = client
                        .post(&url)
                        .header("x-goog-api-key", &raw_key)
                        .json(&json!({
                            "systemInstruction": { "parts": [{ "text": sys }] },
                            "contents": [{ "role": "user", "parts": [{ "text": user_msg }] }],
                            "generationConfig": { "temperature": 0.6, "responseMimeType": "application/json" }
                        }))
                        .send()
                        .await
                    {
                        let st = r.status().as_u16();
                        if r.status().is_success() {
                            if let Ok(data) = r.json::<Value>().await {
                                let t = data["candidates"][0]["content"]["parts"][0]["text"].as_str().unwrap_or("").to_string();
                                out = Ok((t, m));
                                break;
                            }
                        } else {
                            let b = r.text().await.unwrap_or_default();
                            out = Err((Some(st), friendly_provider_status("gemini", st, &b)));
                            if st != 404 { break; }
                        }
                    }
                }
                out
            }
            "openrouter" | "groq" => {
                let url = if key_meta.provider == "openrouter" {
                    "https://openrouter.ai/api/v1/chat/completions"
                } else {
                    "https://api.groq.com/openai/v1/chat/completions"
                };
                let mut ms = Vec::new();
                if key_meta.provider == "openrouter" {
                    if !model.is_empty() && model != "auto" { ms.push(model); }
                    ms.push("openrouter/free".into());
                } else {
                    if !model.is_empty() && model != "auto" { ms.push(model); }
                    for d in discover_groq_models(&client, &raw_key, false).await {
                        if !ms.contains(&d) { ms.push(d); }
                    }
                }
                ms.truncate(2);
                let mut out = Err((Some(404), format!("No available {} model found.", key_meta.provider)));
                for m in ms {
                    if let Ok(r) = client
                        .post(url)
                        .bearer_auth(&raw_key)
                        .json(&json!({
                            "model": m,
                            "temperature": 0.6,
                            "response_format": { "type": "json_object" },
                            "messages": [
                                { "role": "system", "content": sys },
                                { "role": "user", "content": user_msg }
                            ]
                        }))
                        .send()
                        .await
                    {
                        let st = r.status().as_u16();
                        if r.status().is_success() {
                            if let Ok(data) = r.json::<Value>().await {
                                let t = data["choices"][0]["message"]["content"].as_str().unwrap_or("").to_string();
                                out = Ok((t, m));
                                break;
                            }
                        } else {
                            let b = r.text().await.unwrap_or_default();
                            out = Err((Some(st), friendly_provider_status(&key_meta.provider, st, &b)));
                            if st != 404 && st != 400 { break; }
                        }
                    }
                }
                out
            }
            _ => Err((Some(400), "Unsupported provider.".into())),
        };

        match resp_res {
            Ok((raw_text, used_model)) => {
                if let Ok(parsed) = serde_json::from_str::<Value>(extract_json_object(&raw_text)) {
                    let enhanced = parsed["enhanced_prompt"].as_str().unwrap_or("").trim().to_string();
                    if !enhanced.is_empty() {
                        let mut store = state.data.lock().map_err(|_| "State locked.")?;
                        if let Some(k) = store.keys.iter_mut().find(|k| k.id == key_meta.id) {
                            k.requests_count += 1;
                            k.success_count += 1;
                            k.last_used_at = Some(Utc::now().to_rfc3339());
                            k.last_error = None;
                        }
                        save_store(&state.store_path, &store);
                        return Ok(json!({
                            "ok": true,
                            "enhanced_prompt": enhanced,
                            "negative_prompt": parsed["negative_prompt"].as_str().unwrap_or(negative_prompt.trim()),
                            "style_tags": parsed["style_tags"].as_array().cloned().unwrap_or_default(),
                            "composition_note": parsed["composition_note"].as_str().unwrap_or(""),
                            "provider": key_meta.provider,
                            "model": used_model
                        }));
                    }
                }
                last_err = "AI returned an incomplete format. Please retry.".into();
            }
            Err((code, msg)) => {
                last_err = msg;
                if code == Some(429) {
                    exhausted_groups.insert(fp.clone());
                }
                if !rotation_enabled {
                    break;
                }
            }
        }
    }

    Ok(json!({
        "ok": false,
        "enhanced_prompt": "",
        "negative_prompt": negative_prompt,
        "style_tags": [],
        "composition_note": "",
        "error_message": last_err
    }))
}

#[tauri::command]
pub async fn local_sd_request(
    url: String,
    endpoint: String,
    body: Value,
    allow_insecure_http: bool,
) -> Result<Value, String> {
    let base = url.trim().trim_end_matches('/');
    if !(base.starts_with("https://") || base.starts_with("http://")) {
        return Err("Image server URL must start with https:// or http://.".into());
    }
    if base.starts_with("http://") && !is_local_host_url(base) && !allow_insecure_http {
        return Err("Plain HTTP to a remote image server is blocked. Use HTTPS or allow local HTTP.".into());
    }
    if !matches!(endpoint.as_str(), "/sdapi/v1/txt2img" | "/sdapi/v1/img2img" | "/sdapi/v1/extra-single-image") {
        return Err("Unsupported image server endpoint.".into());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(120))
        .build()
        .map_err(|_| "Could not create network client.".to_string())?;
    let resp = client
        .post(format!("{}{}", base, endpoint))
        .json(&body)
        .send()
        .await
        .map_err(|_| "Could not reach the Image Server. Make sure it is running with API mode enabled.".to_string())?;
    let status = resp.status();
    if !status.is_success() {
        return Err(format!("Image server returned HTTP {}.", status.as_u16()));
    }
    resp.json::<Value>()
        .await
        .map_err(|_| "Invalid response from Image Server.".to_string())
}

fn is_allowed_mangadex_image_url(url: &str) -> bool {
    if !url.starts_with("https://") {
        return false;
    }
    let without_scheme = &url["https://".len()..];
    let host = without_scheme.split('/').next().unwrap_or("").to_lowercase();
    host == "uploads.mangadex.org"
        || host.ends_with(".mangadex.network")
        || host.ends_with(".mangadex.org")
}

#[tauri::command]
pub async fn online_fetch_image(url: String) -> Result<String, String> {
    let (content_type, b64) = fetch_image_bytes(&url).await?;
    Ok(format!("data:{};base64,{}", content_type, b64))
}

#[tauri::command]
pub async fn online_fetch_json(url: String) -> Result<Value, String> {
    let allowed = url.starts_with("https://api.mangadex.org/")
        || url.starts_with("https://kitsu.io/api/");
    if !allowed {
        return Err("Unsupported online catalog endpoint.".into());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(20))
        .user_agent("KawaiiToon/1.0 (+https://github.com/Rajdeep-Mudiar/WebToon-App)")
        .build()
        .map_err(|e| format!("Could not initialize network client: {}", e))?;
    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("Could not reach online catalog: {}", e))?;
    let status = resp.status();
    if !status.is_success() {
        return Err(format!("Online catalog returned HTTP {}.", status.as_u16()));
    }
    resp.json::<Value>()
        .await
        .map_err(|e| format!("Invalid response from online catalog: {}", e))
}

fn derive_key_health_status(k: &StoredKey) -> String {
    if !k.is_enabled {
        return "disabled".into();
    }
    if matches!(k.status.as_str(), "invalid" | "forbidden" | "rate_limited") {
        return k.status.clone();
    }
    if k.requests_count > 0 && k.success_count == 0 && k.failure_count > 0 {
        return "error".into();
    }
    if k.failure_count > 0 && k.last_error.is_some() {
        return "degraded".into();
    }
    "active".into()
}

#[tauri::command]
pub fn local_get_dashboard(state: State<'_, BackendState>, user_id: String) -> Result<Value, String> {
    let store = state.data.lock().map_err(|_| "State locked.")?;
    let rows: Vec<&UsageEntry> = store.usage.iter().filter(|u| u.user_id == user_id).collect();
    let total_req = rows.len() as i64;
    let ok_req = rows.iter().filter(|r| r.success && !r.cache_hit).count() as i64;
    let fail_req = rows.iter().filter(|r| !r.success).count() as i64;
    let cache_hits = rows.iter().filter(|r| r.cache_hit).count() as i64;
    let pages: i64 = rows.iter().map(|r| r.translated_pages).sum();
    let local_pages: i64 = rows
        .iter()
        .filter(|r| r.provider == "local" && r.success)
        .map(|r| r.translated_pages)
        .sum();
    let in_tok: i64 = rows.iter().map(|r| r.input_tokens).sum();
    let out_tok: i64 = rows.iter().map(|r| r.output_tokens).sum();
    let rate = if total_req > 0 { ((cache_hits as f64 / total_req as f64) * 1000.0).round() / 10.0 } else { 0.0 };

    // Build rolling 7-day time-series (pages, cache_hits, failed, tokens)
    let mut day_map: HashMap<String, (i64, i64, i64, i64)> = HashMap::new();
    for r in &rows {
        let e = day_map.entry(r.day.clone()).or_insert((0, 0, 0, 0));
        e.0 += r.translated_pages;
        if r.cache_hit { e.1 += 1; }
        if !r.success { e.2 += 1; }
        e.3 += r.input_tokens + r.output_tokens;
    }
    let today = Utc::now();
    let trend: Vec<Value> = (0..7)
        .rev()
        .map(|offset| {
            let day = (today - Duration::days(offset)).format("%m/%d").to_string();
            let (p, c, f, t) = day_map.get(&day).copied().unwrap_or((0, 0, 0, 0));
            json!({ "day": day, "pages": p, "cache_hits": c, "failed": f, "tokens": t })
        })
        .collect();

    let providers: Vec<Value> = ["gemini", "openrouter", "groq", "local"]
        .into_iter()
        .map(|pid| {
            let pr: Vec<&&UsageEntry> = rows.iter().filter(|r| r.provider == pid).collect();
            let display_name = match pid {
                "gemini" => "Google Gemini",
                "openrouter" => "OpenRouter",
                "groq" => "Groq",
                _ => "Local Offline",
            };
            let last_error = store
                .keys
                .iter()
                .filter(|k| k.user_id == user_id && k.provider == pid)
                .find_map(|k| k.last_error.clone());
            json!({
                "provider": pid,
                "display_name": display_name,
                "requests": pr.len(),
                "successful": pr.iter().filter(|r| r.success).count(),
                "failed": pr.iter().filter(|r| !r.success).count(),
                "input_tokens": pr.iter().map(|r| r.input_tokens).sum::<i64>(),
                "output_tokens": pr.iter().map(|r| r.output_tokens).sum::<i64>(),
                "translated_pages": pr.iter().map(|r| r.translated_pages).sum::<i64>(),
                "last_error": last_error,
                "quota_note": if pid == "local" { "No cloud quota used" } else { "Observed locally" }
            })
        })
        .collect();

    let keys: Vec<Value> = store
        .keys
        .iter()
        .filter(|k| k.user_id == user_id)
        .map(|k| {
            let health_status = derive_key_health_status(k);
            json!({
                "id": k.id,
                "provider": k.provider,
                "key_name": k.key_name,
                "masked_key": k.masked_key,
                "status": health_status,
                "priority": k.priority,
                "requests_made": k.requests_count,
                "successful_requests": k.success_count,
                "failed_requests": k.failure_count,
                "last_used_at": k.last_used_at,
                "last_error": k.last_error,
                "cooldown_active": is_cooldown_active(&k.cooldown_until),
                "quota_note": if k.cooldown_until.as_ref().map(|_| is_cooldown_active(&k.cooldown_until)).unwrap_or(false) { "Cooling down" } else { "Observed locally" }
            })
        })
        .collect();

    Ok(json!({
        "summary": {
            "total_translated_pages": pages,
            "total_requests": total_req,
            "successful_requests": ok_req,
            "failed_requests": fail_req,
            "cache_hits": cache_hits,
            "cache_misses": (total_req - cache_hits).max(0),
            "cache_hit_rate": rate,
            "estimated_input_tokens": in_tok,
            "estimated_output_tokens": out_tok,
            "estimated_total_tokens": in_tok + out_tok,
            "local_translations_completed": local_pages,
            "shared_cache_entries": store.cache.len()
        },
        "quota_transparency": {
            "has_official_quota": false,
            "label": "Locally observed usage",
            "message": "Quota information unavailable from provider APIs. Showing your locally observed usage."
        },
        "providers": providers,
        "keys": keys,
        "daily_trend": trend
    }))
}
