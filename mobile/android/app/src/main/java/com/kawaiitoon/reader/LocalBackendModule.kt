package com.kawaiitoon.reader

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.File
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.security.KeyStore
import java.security.MessageDigest
import java.security.SecureRandom
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

class LocalBackendModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    private val lock = Any()
    private val storeFile = File(reactContext.filesDir, "kawaiitoon_store.json")
    private val keyAlias = "kawaiitoon_ai_vault_key_v1"

    override fun getName(): String = "LocalBackend"

    init {
        synchronized(lock) {
            val s = loadStore()
            var hasDemo = false
            val users = s.optJSONArray("users") ?: JSONArray()
            for (i in 0 until users.length()) {
                if (users.getJSONObject(i).optString("email") == "demo@kawaiitoon.app") {
                    hasDemo = true
                    break
                }
            }
            if (!hasDemo) {
                val (salt, hash) = hashPassword("kawaii1234", null)
                users.put(JSONObject().apply {
                    put("id", UUID.randomUUID().toString())
                    put("email", "demo@kawaiitoon.app")
                    put("username", "miku_reader")
                    put("display_name", "Miku")
                    put("avatar_key", "avatar_lavender_girl.png")
                    put("role", "creator")
                    put("password_salt", salt)
                    put("password_hash", hash)
                })
                s.put("users", users)
                saveStore(s)
            }
        }
    }

    private fun getOrCreateKey(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val existing = ks.getEntry(keyAlias, null) as? KeyStore.SecretKeyEntry
        if (existing != null) return existing.secretKey

        val keyGen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        val spec = KeyGenParameterSpec.Builder(
            keyAlias,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build()
        keyGen.init(spec)
        return keyGen.generateKey()
    }

    private fun encrypt(plaintext: String): String {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey())
        val iv = cipher.iv
        val ct = cipher.doFinal(plaintext.toByteArray(Charsets.UTF_8))
        val combined = ByteArray(1 + iv.size + ct.size)
        combined[0] = iv.size.toByte()
        System.arraycopy(iv, 0, combined, 1, iv.size)
        System.arraycopy(ct, 0, combined, 1 + iv.size, ct.size)
        return Base64.encodeToString(combined, Base64.NO_WRAP)
    }

    private fun decrypt(encoded: String): String {
        val combined = Base64.decode(encoded, Base64.NO_WRAP)
        val ivLen = combined[0].toInt() and 0xFF
        val iv = combined.copyOfRange(1, 1 + ivLen)
        val ct = combined.copyOfRange(1 + ivLen, combined.size)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), GCMParameterSpec(128, iv))
        return String(cipher.doFinal(ct), Charsets.UTF_8)
    }

    private fun hashPassword(password: String, existingSalt: String?): Pair<String, String> {
        val salt = existingSalt ?: run {
            val b = ByteArray(16)
            SecureRandom().nextBytes(b)
            b.joinToString("") { "%02x".format(it) }
        }
        val md = MessageDigest.getInstance("SHA-256")
        val digest = md.digest("$salt:$password".toByteArray(Charsets.UTF_8))
        return salt to digest.joinToString("") { "%02x".format(it) }
    }

    private fun maskKey(raw: String): String {
        val s = raw.trim()
        if (s.length <= 8) return "********"
        val pre = if (s.length >= 16) 6 else 3
        val suf = if (s.length >= 12) 3 else 2
        val stars = "*".repeat((s.length - pre - suf).coerceIn(6, 15))
        return s.substring(0, pre) + stars + s.substring(s.length - suf)
    }

    private fun loadStore(): JSONObject {
        if (!storeFile.exists()) return JSONObject()
        return try {
            JSONObject(storeFile.readText(Charsets.UTF_8))
        } catch (_: Exception) {
            JSONObject()
        }
    }

    private fun saveStore(obj: JSONObject) {
        storeFile.writeText(obj.toString(), Charsets.UTF_8)
    }

    private fun publicUser(u: JSONObject): JSONObject = JSONObject().apply {
        put("id", u.optString("id"))
        put("email", u.optString("email"))
        put("username", u.optString("username"))
        put("display_name", u.optString("display_name"))
        put("avatar_key", u.optString("avatar_key", "avatar_lavender_girl.png"))
        put("role", u.optString("role", "reader"))
    }

    private fun todayLabel(): String {
        val sdf = SimpleDateFormat("MM/dd", Locale.US)
        return sdf.format(Date())
    }

    private fun groupFp(userId: String, provider: String, label: String?, keyId: String): String {
        val l = label?.trim().orEmpty()
        return if (l.isNotEmpty()) "$userId:$provider:grp:${l.lowercase(Locale.US)}"
        else "$userId:$provider:key:$keyId"
    }

    private fun isCooldownActive(store: JSONObject, fp: String, keyCooldown: Long): Boolean {
        val now = System.currentTimeMillis()
        if (keyCooldown > now) return true
        val cds = store.optJSONObject("quota_cooldowns") ?: return false
        return cds.optLong(fp, 0L) > now
    }

    private fun publicKey(k: JSONObject, store: JSONObject): JSONObject {
        val fp = groupFp(
            k.optString("user_id"),
            k.optString("provider"),
            k.optString("project_group_label"),
            k.optString("id")
        )
        val qStatus = if (isCooldownActive(store, fp, 0L)) "rate_limited" else "available"
        return JSONObject().apply {
            put("id", k.optString("id"))
            put("provider", k.optString("provider"))
            put("provider_id", k.optString("provider"))
            put("key_name", k.optString("key_name"))
            put("masked_key", k.optString("masked_key"))
            if (k.has("preferred_model") && !k.isNull("preferred_model")) {
                put("preferred_model", k.optString("preferred_model"))
            }
            if (k.has("project_group_label") && !k.isNull("project_group_label")) {
                put("project_group_label", k.optString("project_group_label"))
            }
            put("quota_group_status", qStatus)
            put("priority", k.optInt("priority", 1))
            put("is_enabled", k.optBoolean("is_enabled", true))
            put("status", k.optString("status", "active"))
            if (k.has("last_used_at") && !k.isNull("last_used_at")) {
                put("last_used_at", k.optString("last_used_at"))
            }
            if (k.has("last_error") && !k.isNull("last_error")) {
                put("last_error", k.optString("last_error"))
            }
            put("requests_count", k.optInt("requests_count", 0))
            put("success_count", k.optInt("success_count", 0))
            put("failure_count", k.optInt("failure_count", 0))
        }
    }

    private fun defaultPrefs(): JSONObject = JSONObject().apply {
        put("preferred_provider", "gemini")
        put("provider_order", JSONArray(listOf("gemini", "openrouter", "groq")))
        put("translation_mode", "auto")
        put("source_language", "auto")
        put("target_language", "en")
        put("display_mode", "bubble_overlay")
        put("ocr_engine", "auto")
        put("auto_translate_next", true)
        put("rotation_enabled", true)
        put("respect_quota_groups", true)
        put("allow_local_fallback", true)
    }

    private fun isoNow(): String {
        val sdf = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US)
        sdf.timeZone = TimeZone.getTimeZone("UTC")
        return sdf.format(Date())
    }

    // -----------------------------------------------------------------------
    // Auth
    // -----------------------------------------------------------------------

    @ReactMethod
    fun register(email: String, username: String, displayName: String, password: String, promise: Promise) {
        try {
            val e = email.trim().lowercase(Locale.US)
            val u = username.trim().lowercase(Locale.US)
            if (e.length < 5 || !e.contains("@")) return promise.reject("VALIDATION", "Please enter a valid email address.")
            if (password.length < 6) return promise.reject("VALIDATION", "Password must be at least 6 characters.")
            synchronized(lock) {
                val s = loadStore()
                val users = s.optJSONArray("users") ?: JSONArray()
                for (i in 0 until users.length()) {
                    val existing = users.getJSONObject(i)
                    if (existing.optString("email") == e) return promise.reject("EXISTS", "An account with this email already exists.")
                    if (existing.optString("username") == u) return promise.reject("EXISTS", "This username is already taken.")
                }
                val (salt, hash) = hashPassword(password, null)
                val userObj = JSONObject().apply {
                    put("id", UUID.randomUUID().toString())
                    put("email", e)
                    put("username", u)
                    put("display_name", displayName.trim().ifEmpty { u })
                    put("avatar_key", "avatar_lavender_girl.png")
                    put("role", "reader")
                    put("password_salt", salt)
                    put("password_hash", hash)
                }
                users.put(userObj)
                s.put("users", users)
                saveStore(s)
                val res = JSONObject().apply {
                    put("access_token", "local:${userObj.getString("id")}")
                    put("user", publicUser(userObj))
                }
                promise.resolve(res.toString())
            }
        } catch (ex: Exception) {
            promise.reject("ERROR", ex.message ?: "Registration failed.")
        }
    }

    @ReactMethod
    fun login(email: String, password: String, promise: Promise) {
        try {
            val e = email.trim().lowercase(Locale.US)
            synchronized(lock) {
                val s = loadStore()
                val users = s.optJSONArray("users") ?: JSONArray()
                for (i in 0 until users.length()) {
                    val u = users.getJSONObject(i)
                    if (u.optString("email") == e) {
                        val (_, check) = hashPassword(password, u.optString("password_salt"))
                        if (check != u.optString("password_hash")) {
                            return promise.reject("AUTH", "Invalid email or password.")
                        }
                        val res = JSONObject().apply {
                            put("access_token", "local:${u.getString("id")}")
                            put("user", publicUser(u))
                        }
                        return promise.resolve(res.toString())
                    }
                }
                promise.reject("AUTH", "Invalid email or password.")
            }
        } catch (ex: Exception) {
            promise.reject("ERROR", ex.message ?: "Login failed.")
        }
    }

    @ReactMethod
    fun me(userId: String, promise: Promise) {
        synchronized(lock) {
            val s = loadStore()
            val users = s.optJSONArray("users") ?: JSONArray()
            for (i in 0 until users.length()) {
                val u = users.getJSONObject(i)
                if (u.optString("id") == userId) {
                    return promise.resolve(JSONObject().put("user", publicUser(u)).toString())
                }
            }
            promise.reject("AUTH", "Session expired. Please sign in again.")
        }
    }

    @ReactMethod
    fun updateProfile(userId: String, displayName: String?, avatarKey: String?, promise: Promise) {
        synchronized(lock) {
            val s = loadStore()
            val users = s.optJSONArray("users") ?: JSONArray()
            for (i in 0 until users.length()) {
                val u = users.getJSONObject(i)
                if (u.optString("id") == userId) {
                    if (!displayName.isNullOrBlank()) u.put("display_name", displayName.trim())
                    if (!avatarKey.isNullOrBlank()) u.put("avatar_key", avatarKey)
                    saveStore(s)
                    return promise.resolve(JSONObject().put("user", publicUser(u)).toString())
                }
            }
            promise.reject("NOT_FOUND", "Account not found.")
        }
    }

    // -----------------------------------------------------------------------
    // Providers, Keys & Preferences
    // -----------------------------------------------------------------------

    @ReactMethod
    fun listProviders(userId: String, promise: Promise) {
        synchronized(lock) {
            val s = loadStore()
            val keys = s.optJSONArray("keys") ?: JSONArray()
            val defs = listOf(
                arrayOf("gemini", "Google Gemini", "Primary AI translation engine using Gemini Flash models.", "https://ai.google.dev/gemini-api/docs/models", "AIza..."),
                arrayOf("openrouter", "OpenRouter", "Multi-model gateway with free and paid model options.", "https://openrouter.ai/docs", "sk-or-v1-..."),
                arrayOf("groq", "Groq", "Fast inference provider for low-latency text translation.", "https://console.groq.com/docs/models", "gsk_...")
            )
            val arr = JSONArray()
            defs.forEachIndexed { i, d ->
                var total = 0
                var active = 0
                for (j in 0 until keys.length()) {
                    val k = keys.getJSONObject(j)
                    if (k.optString("user_id") == userId && k.optString("provider") == d[0]) {
                        total++
                        if (k.optBoolean("is_enabled", true) && k.optString("status") == "active") active++
                    }
                }
                arr.put(JSONObject().apply {
                    put("id", d[0])
                    put("config_id", d[0])
                    put("display_name", d[1])
                    put("description", d[2])
                    put("docs_url", d[3])
                    put("key_prefix_hint", d[4])
                    put("preferred_model", "auto")
                    put("auto_select_model", true)
                    put("is_enabled", true)
                    put("priority", i + 1)
                    put("key_count", total)
                    put("active_key_count", active)
                })
            }
            promise.resolve(JSONObject().put("providers", arr).toString())
        }
    }

    @ReactMethod
    fun listProviderModels(provider: String, promise: Promise) {
        val models = JSONArray()
        when (provider.lowercase(Locale.US)) {
            "gemini" -> {
                models.put(JSONObject().put("id", "auto").put("display_name", "Auto (Best Available Flash)").put("description", "Automatically detects the newest Flash model available on your key.").put("free_tier_note", "Always avoids retired model IDs.").put("is_recommended", true).put("is_deprecated", false).put("supports_vision", true).put("supports_json", true))
                models.put(JSONObject().put("id", "gemini-3.5-flash").put("display_name", "Gemini 3.5 Flash").put("description", "Fast multimodal model ideal for comic dialogue.").put("free_tier_note", "Depends on your Google AI Studio tier.").put("is_recommended", false).put("is_deprecated", false).put("supports_vision", true).put("supports_json", true))
                models.put(JSONObject().put("id", "gemini-3.5-flash-lite").put("display_name", "Gemini 3.5 Flash-Lite").put("description", "Lightweight cost-efficient multimodal model.").put("free_tier_note", "Subject to account limits.").put("is_recommended", false).put("is_deprecated", false).put("supports_vision", true).put("supports_json", true))
                models.put(JSONObject().put("id", "gemini-2.5-flash").put("display_name", "Gemini 2.5 Flash").put("description", "Previous Flash model (legacy fallback).").put("free_tier_note", "Availability varies by account age.").put("is_recommended", false).put("is_deprecated", true).put("supports_vision", true).put("supports_json", true))
            }
            "openrouter" -> {
                models.put(JSONObject().put("id", "openrouter/free").put("display_name", "OpenRouter Free Auto-Router").put("description", "Automatically picks an available free model (including vision).").put("free_tier_note", "Recommended — adapts automatically.").put("is_recommended", true).put("is_deprecated", false).put("supports_vision", true).put("supports_json", true))
                models.put(JSONObject().put("id", "nvidia/nemotron-3.5-super-vl:free").put("display_name", "Nemotron 3.5 Super VL (Free)").put("description", "Strong open multimodal vision model via OpenRouter.").put("free_tier_note", "Rate limits apply.").put("is_recommended", false).put("is_deprecated", false).put("supports_vision", true).put("supports_json", true))
            }
            else -> {
                models.put(JSONObject().put("id", "auto").put("display_name", "Auto (Best Live Groq Model)").put("description", "Checks your Groq account live and picks an active vision or text model.").put("free_tier_note", "Automatically skips deprecated models.").put("is_recommended", true).put("is_deprecated", false).put("supports_vision", true).put("supports_json", true))
                models.put(JSONObject().put("id", "qwen/qwen3.8-27b").put("display_name", "Qwen 3.8 27B (Vision)").put("description", "Multimodal model supporting text and comic page images.").put("free_tier_note", "Depends on your Groq tier.").put("is_recommended", false).put("is_deprecated", false).put("supports_vision", true).put("supports_json", true))
                models.put(JSONObject().put("id", "meta-llama/llama-4-maverick-17b-128e-instruct").put("display_name", "Llama 4 Maverick (Vision)").put("description", "Large MoE multimodal vision model on Groq.").put("free_tier_note", "Depends on your Groq tier.").put("is_recommended", false).put("is_deprecated", false).put("supports_vision", true).put("supports_json", true))
                models.put(JSONObject().put("id", "llama-3.3-70b-versatile").put("display_name", "Llama 3.3 70B Versatile (Text)").put("description", "Fast text-only model for bundled sample bubbles.").put("free_tier_note", "Depends on your Groq tier.").put("is_recommended", false).put("is_deprecated", false).put("supports_vision", false).put("supports_json", true))
            }
        }
        promise.resolve(JSONObject().put("provider", provider).put("models", models).toString())
    }

    @ReactMethod
    fun listKeys(userId: String, promise: Promise) {
        synchronized(lock) {
            val s = loadStore()
            val arr = s.optJSONArray("keys") ?: JSONArray()
            val list = mutableListOf<JSONObject>()
            for (i in 0 until arr.length()) {
                val k = arr.getJSONObject(i)
                if (k.optString("user_id") == userId) list.add(publicKey(k, s))
            }
            list.sortWith(compareBy({ it.optString("provider") }, { it.optInt("priority") }))
            promise.resolve(JSONObject().put("keys", JSONArray(list)).toString())
        }
    }

    @ReactMethod
    fun createKey(
        userId: String,
        provider: String,
        keyName: String,
        apiKey: String,
        preferredModel: String?,
        projectGroupLabel: String?,
        isEnabled: Boolean,
        promise: Promise
    ) {
        try {
            val cleaned = apiKey.trim()
            if (cleaned.length < 8) return promise.reject("VALIDATION", "API key appears too short.")
            val enc = encrypt(cleaned)
            synchronized(lock) {
                val s = loadStore()
                val arr = s.optJSONArray("keys") ?: JSONArray()
                val prov = provider.lowercase(Locale.US)
                var count = 0
                for (i in 0 until arr.length()) {
                    val k = arr.getJSONObject(i)
                    if (k.optString("user_id") == userId && k.optString("provider") == prov) count++
                }
                val rec = JSONObject().apply {
                    put("id", UUID.randomUUID().toString())
                    put("user_id", userId)
                    put("provider", prov)
                    put("key_name", keyName.trim())
                    put("encrypted_key", enc)
                    put("masked_key", maskKey(cleaned))
                    if (!preferredModel.isNullOrBlank()) put("preferred_model", preferredModel)
                    if (!projectGroupLabel.isNullOrBlank()) put("project_group_label", projectGroupLabel.trim())
                    put("priority", count + 1)
                    put("is_enabled", isEnabled)
                    put("status", if (isEnabled) "active" else "disabled")
                    put("cooldown_until_ms", 0L)
                    put("requests_count", 0)
                    put("success_count", 0)
                    put("failure_count", 0)
                }
                arr.put(rec)
                s.put("keys", arr)
                saveStore(s)
                promise.resolve(JSONObject().put("key", publicKey(rec, s)).toString())
            }
        } catch (ex: Exception) {
            promise.reject("ERROR", ex.message ?: "Could not save API key.")
        }
    }

    @ReactMethod
    fun updateKey(
        userId: String,
        keyId: String,
        keyName: String?,
        apiKey: String?,
        preferredModel: String?,
        projectGroupLabel: String?,
        hasEnabled: Boolean,
        isEnabled: Boolean,
        promise: Promise
    ) {
        try {
            synchronized(lock) {
                val s = loadStore()
                val arr = s.optJSONArray("keys") ?: JSONArray()
                for (i in 0 until arr.length()) {
                    val k = arr.getJSONObject(i)
                    if (k.optString("id") == keyId && k.optString("user_id") == userId) {
                        if (!keyName.isNullOrBlank()) k.put("key_name", keyName.trim())
                        if (preferredModel != null) {
                            val trimmed = preferredModel.trim()
                            if (trimmed.isEmpty() || trimmed.equals("auto", ignoreCase = true)) {
                                k.remove("preferred_model")
                            } else {
                                k.put("preferred_model", trimmed)
                            }
                        }
                        if (projectGroupLabel != null) {
                            if (projectGroupLabel.isBlank()) k.remove("project_group_label") else k.put("project_group_label", projectGroupLabel.trim())
                        }
                        if (!apiKey.isNullOrBlank()) {
                            val c = apiKey.trim()
                            k.put("encrypted_key", encrypt(c))
                            k.put("masked_key", maskKey(c))
                            k.put("status", "active")
                            k.remove("last_error")
                            k.put("cooldown_until_ms", 0L)
                        }
                        if (hasEnabled) {
                            k.put("is_enabled", isEnabled)
                            if (!isEnabled) k.put("status", "disabled")
                            else if (k.optString("status") == "disabled") k.put("status", "active")
                        }
                        saveStore(s)
                        return promise.resolve(JSONObject().put("key", publicKey(k, s)).toString())
                    }
                }
                promise.reject("NOT_FOUND", "API key not found.")
            }
        } catch (ex: Exception) {
            promise.reject("ERROR", ex.message ?: "Update failed.")
        }
    }

    @ReactMethod
    fun deleteKey(userId: String, keyId: String, promise: Promise) {
        synchronized(lock) {
            val s = loadStore()
            val arr = s.optJSONArray("keys") ?: JSONArray()
            val next = JSONArray()
            var removed = false
            for (i in 0 until arr.length()) {
                val k = arr.getJSONObject(i)
                if (k.optString("id") == keyId && k.optString("user_id") == userId) {
                    removed = true
                } else {
                    next.put(k)
                }
            }
            if (!removed) return promise.reject("NOT_FOUND", "API key not found.")
            s.put("keys", next)
            saveStore(s)
            promise.resolve(JSONObject().put("deleted", true).toString())
        }
    }

    @ReactMethod
    fun reorderKeys(userId: String, orderedIdsJson: String, promise: Promise) {
        synchronized(lock) {
            val ids = JSONArray(orderedIdsJson)
            val s = loadStore()
            val arr = s.optJSONArray("keys") ?: JSONArray()
            val counters = mutableMapOf<String, Int>()
            for (j in 0 until ids.length()) {
                val kid = ids.getString(j)
                for (i in 0 until arr.length()) {
                    val k = arr.getJSONObject(i)
                    if (k.optString("id") == kid && k.optString("user_id") == userId) {
                        val p = k.optString("provider")
                        val nextP = (counters[p] ?: 0) + 1
                        counters[p] = nextP
                        k.put("priority", nextP)
                    }
                }
            }
            saveStore(s)
            val list = mutableListOf<JSONObject>()
            for (i in 0 until arr.length()) {
                val k = arr.getJSONObject(i)
                if (k.optString("user_id") == userId) list.add(publicKey(k, s))
            }
            list.sortWith(compareBy({ it.optString("provider") }, { it.optInt("priority") }))
            promise.resolve(JSONObject().put("keys", JSONArray(list)).toString())
        }
    }

    @ReactMethod
    fun getPreferences(userId: String, promise: Promise) {
        synchronized(lock) {
            val s = loadStore()
            val prefsMap = s.optJSONObject("prefs") ?: JSONObject()
            val pref = prefsMap.optJSONObject(userId) ?: defaultPrefs()
            promise.resolve(JSONObject().put("preferences", pref).put("ocr_engines_available", JSONObject().put("bundled", true)).toString())
        }
    }

    @ReactMethod
    fun updatePreferences(userId: String, patchJson: String, promise: Promise) {
        synchronized(lock) {
            val s = loadStore()
            val prefsMap = s.optJSONObject("prefs") ?: JSONObject()
            val pref = prefsMap.optJSONObject(userId) ?: defaultPrefs()
            val patch = JSONObject(patchJson)
            val keys = patch.keys()
            while (keys.hasNext()) {
                val k = keys.next()
                pref.put(k, patch.get(k))
            }
            prefsMap.put(userId, pref)
            s.put("prefs", prefsMap)
            saveStore(s)
            promise.resolve(JSONObject().put("preferences", pref).toString())
        }
    }

    // -----------------------------------------------------------------------
    // Real HTTPS Key Testing & Comic Translation
    // -----------------------------------------------------------------------

    private fun validateKeyRemote(provider: String, apiKey: String): Pair<Boolean, String> {
        var conn: HttpURLConnection? = null
        return try {
            val url = when (provider) {
                "gemini" -> "https://generativelanguage.googleapis.com/v1beta/models?pageSize=5"
                "openrouter" -> "https://openrouter.ai/api/v1/auth/key"
                "groq" -> "https://api.groq.com/openai/v1/models"
                else -> return false to "Unsupported provider: $provider"
            }
            conn = (URL(url).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 15000
                readTimeout = 20000
                if (provider == "gemini") setRequestProperty("x-goog-api-key", apiKey)
                else setRequestProperty("Authorization", "Bearer $apiKey")
            }
            val code = conn.responseCode
            when {
                code in 200..299 -> true to "$provider API key verified and ready!"
                code == 401 -> false to "This API key is invalid. Please double-check it."
                code == 403 -> false to "This API key lacks permission for this service."
                code == 429 -> false to "Rate limit reached temporarily. Try again shortly."
                else -> false to "Provider returned status $code."
            }
        } catch (_: Exception) {
            false to "Could not reach the AI provider. Check your internet connection."
        } finally {
            conn?.disconnect()
        }
    }

    @ReactMethod
    fun testUnsavedKey(provider: String, apiKey: String, promise: Promise) {
        Thread {
            val (ok, msg) = validateKeyRemote(provider.lowercase(Locale.US), apiKey.trim())
            promise.resolve(JSONObject().put("ok", ok).put("message", msg).toString())
        }.start()
    }

    @ReactMethod
    fun testSavedKey(userId: String, keyId: String, promise: Promise) {
        Thread {
            try {
                val (provider, rawKey) = synchronized(lock) {
                    val s = loadStore()
                    val arr = s.optJSONArray("keys") ?: JSONArray()
                    var found: Pair<String, String>? = null
                    for (i in 0 until arr.length()) {
                        val k = arr.getJSONObject(i)
                        if (k.optString("id") == keyId && k.optString("user_id") == userId) {
                            found = k.optString("provider") to decrypt(k.optString("encrypted_key"))
                            break
                        }
                    }
                    found ?: return@Thread promise.reject("NOT_FOUND", "API key not found.")
                }
                val (ok, msg) = validateKeyRemote(provider, rawKey)
                val outKey = synchronized(lock) {
                    val s = loadStore()
                    val arr = s.optJSONArray("keys") ?: JSONArray()
                    var pk = JSONObject()
                    for (i in 0 until arr.length()) {
                        val k = arr.getJSONObject(i)
                        if (k.optString("id") == keyId && k.optString("user_id") == userId) {
                            if (ok) {
                                k.put("status", if (k.optBoolean("is_enabled", true)) "active" else "disabled")
                                k.remove("last_error")
                                k.put("cooldown_until_ms", 0L)
                            } else {
                                k.put("last_error", msg)
                                if (msg.contains("invalid")) k.put("status", "invalid")
                            }
                            pk = publicKey(k, s)
                            break
                        }
                    }
                    saveStore(s)
                    pk
                }
                promise.resolve(JSONObject().put("ok", ok).put("message", msg).put("key", outKey).toString())
            } catch (ex: Exception) {
                promise.reject("ERROR", ex.message ?: "Test failed.")
            }
        }.start()
    }

    private fun extractJsonObject(raw: String): String {
        val s = raw.trim()
        val start = s.indexOf('{')
        val end = s.lastIndexOf('}')
        return if (start >= 0 && end > start) s.substring(start, end + 1) else s
    }

    private fun discoverGeminiFlashModels(apiKey: String): List<String> {
        val found = mutableListOf<String>()
        var conn: HttpURLConnection? = null
        try {
            conn = (URL("https://generativelanguage.googleapis.com/v1beta/models?pageSize=100").openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 12000
                readTimeout = 15000
                setRequestProperty("x-goog-api-key", apiKey)
            }
            if (conn.responseCode in 200..299) {
                val body = BufferedReader(InputStreamReader(conn.inputStream, Charsets.UTF_8)).readText()
                val arr = JSONObject(body).optJSONArray("models") ?: JSONArray()
                for (i in 0 until arr.length()) {
                    val m = arr.getJSONObject(i)
                    val methods = m.optJSONArray("supportedGenerationMethods") ?: JSONArray()
                    var canGen = false
                    for (j in 0 until methods.length()) {
                        if (methods.optString(j) == "generateContent") {
                            canGen = true
                            break
                        }
                    }
                    if (!canGen) continue
                    val id = m.optString("name").removePrefix("models/")
                    val l = id.lowercase(Locale.US)
                    if (!l.startsWith("gemini-") || !l.contains("flash")) continue
                    if (l.contains("tts") || l.contains("image") || l.contains("audio") || l.contains("live")
                        || l.contains("embedding") || l.contains("2.0-flash") || l.contains("1.5-") || l.contains("1.0-") || l.contains("thinking")
                    ) continue
                    found.add(id)
                }
            }
        } catch (_: Exception) {
        } finally {
            conn?.disconnect()
        }
        val sorted = found.distinct().sortedByDescending { s ->
            val l = s.lowercase(Locale.US)
            val gen = when {
                l.contains("gemini-4") -> 40
                l.contains("gemini-3.8") -> 38
                l.contains("gemini-3.5") -> 35
                l.contains("gemini-3.") -> 32
                l.contains("gemini-2.5") -> 25
                else -> 10
            }
            val stable = if (l.contains("preview") || l.contains("exp")) 0 else 1
            val full = if (l.contains("lite")) 0 else 1
            gen * 100 + stable * 10 + full
        }
        return if (sorted.isEmpty()) listOf("gemini-3.5-flash", "gemini-3.5-flash-lite", "gemini-2.5-flash") else sorted
    }

    private fun discoverGroqModels(apiKey: String, vision: Boolean): List<String> {
        val liveIds = mutableListOf<String>()
        var conn: HttpURLConnection? = null
        try {
            conn = (URL("https://api.groq.com/openai/v1/models").openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 12000
                readTimeout = 15000
                setRequestProperty("Authorization", "Bearer $apiKey")
            }
            if (conn.responseCode in 200..299) {
                val body = BufferedReader(InputStreamReader(conn.inputStream, Charsets.UTF_8)).readText()
                val arr = JSONObject(body).optJSONArray("data") ?: JSONArray()
                for (i in 0 until arr.length()) {
                    val m = arr.getJSONObject(i)
                    if (!m.optBoolean("active", true)) continue
                    val id = m.optString("id")
                    if (id.isNotBlank()) liveIds.add(id)
                }
            }
        } catch (_: Exception) {
        } finally {
            conn?.disconnect()
        }
        val ordered = mutableListOf<String>()
        if (vision) {
            listOf(
                "qwen/qwen3.8-27b",
                "meta-llama/llama-4-maverick-17b-128e-instruct",
                "meta-llama/llama-4-scout-17b-16e-instruct",
                "meta-models/muse-spark-open"
            ).forEach { if (liveIds.contains(it)) ordered.add(it) }
            liveIds.forEach { id ->
                val l = id.lowercase(Locale.US)
                if (!ordered.contains(id) && (l.contains("vision") || l.contains("-vl") || l.contains("maverick") || l.contains("scout") || l.contains("qwen3.8") || l.contains("muse-spark"))) {
                    ordered.add(id)
                }
            }
            if (liveIds.isEmpty()) {
                ordered.add("qwen/qwen3.8-27b")
                ordered.add("meta-llama/llama-4-maverick-17b-128e-instruct")
            }
        } else {
            listOf(
                "llama-3.3-70b-versatile",
                "openai/gpt-oss-120b",
                "qwen/qwen3.8-27b",
                "llama-3.1-8b-instant"
            ).forEach { if (liveIds.contains(it)) ordered.add(it) }
            liveIds.forEach { id ->
                val l = id.lowercase(Locale.US)
                if (!ordered.contains(id) && !l.contains("whisper") && !l.contains("tts") && !l.contains("guard") && !l.contains("orpheus")) {
                    ordered.add(id)
                }
            }
            if (ordered.isEmpty()) {
                ordered.add("llama-3.3-70b-versatile")
                ordered.add("llama-3.1-8b-instant")
            }
        }
        return ordered
    }

    private fun callProviderTranslate(
        provider: String,
        apiKey: String,
        model: String,
        bubbles: JSONArray,
        sourceLang: String,
        targetLang: String,
        glossary: JSONArray
    ): Triple<JSONArray, Int, String> {
        val sys = "You are a senior comic/manga localization translator. Translate all dialogue bubbles from $sourceLang into natural, expressive $targetLang. Preserve tone, personality, humor, and honorifics. Keep every bubble id identical. Return ONLY valid JSON: {\"translations\":[{\"id\":\"bubble_1\",\"original\":\"...\",\"translated\":\"...\",\"character\":\"...\",\"tone\":\"...\"}]}"
        val userText = "Localize every speech bubble below:\n" + JSONObject().apply {
            put("bubbles", bubbles)
            put("glossary", glossary)
        }.toString()

        val candidates = mutableListOf<String>()
        when (provider) {
            "gemini" -> {
                if (model.isNotBlank() && model != "auto" && model != "gemini-2.0-flash") candidates.add(model)
                discoverGeminiFlashModels(apiKey).forEach { if (!candidates.contains(it)) candidates.add(it) }
            }
            "openrouter" -> {
                if (model.isNotBlank() && model != "auto" && model != "google/gemini-2.0-flash-exp:free") candidates.add(model)
                listOf("openrouter/free", "nvidia/nemotron-3.5-super-vl:free").forEach { if (!candidates.contains(it)) candidates.add(it) }
            }
            else -> {
                if (model.isNotBlank() && model != "auto") candidates.add(model)
                discoverGroqModels(apiKey, false).forEach { if (!candidates.contains(it)) candidates.add(it) }
            }
        }
        val tryList = candidates.take(3)
        var lastEx: Exception = ProviderHttpException(404, "No available $provider model found.")

        for (usedModel in tryList) {
            var conn: HttpURLConnection? = null
            try {
                val urlStr = when (provider) {
                    "gemini" -> "https://generativelanguage.googleapis.com/v1beta/models/$usedModel:generateContent"
                    "openrouter" -> "https://openrouter.ai/api/v1/chat/completions"
                    else -> "https://api.groq.com/openai/v1/chat/completions"
                }
                val bodyJson = if (provider == "gemini") {
                    JSONObject().apply {
                        put("systemInstruction", JSONObject().put("parts", JSONArray().put(JSONObject().put("text", sys))))
                        put("contents", JSONArray().put(JSONObject().put("role", "user").put("parts", JSONArray().put(JSONObject().put("text", userText)))))
                        put("generationConfig", JSONObject().put("temperature", 0.35).put("responseMimeType", "application/json"))
                    }
                } else {
                    JSONObject().apply {
                        put("model", usedModel)
                        put("temperature", 0.35)
                        put("response_format", JSONObject().put("type", "json_object"))
                        put("messages", JSONArray().apply {
                            put(JSONObject().put("role", "system").put("content", sys))
                            put(JSONObject().put("role", "user").put("content", userText))
                        })
                    }
                }
                conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    doOutput = true
                    connectTimeout = 20000
                    readTimeout = 30000
                    setRequestProperty("Content-Type", "application/json")
                    if (provider == "gemini") setRequestProperty("x-goog-api-key", apiKey)
                    else setRequestProperty("Authorization", "Bearer $apiKey")
                }
                OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { it.write(bodyJson.toString()) }
                val code = conn.responseCode
                val stream = if (code in 200..299) conn.inputStream else conn.errorStream
                val respText = if (stream != null) BufferedReader(InputStreamReader(stream, Charsets.UTF_8)).readText() else ""
                if (code !in 200..299) {
                    val ex = ProviderHttpException(code, friendlyProviderStatus(provider, code, respText))
                    lastEx = ex
                    if (code == 404 || (provider != "gemini" && code == 400)) continue
                    throw ex
                }

                val data = JSONObject(respText)
                val rawOut: String
                val tokens: Int
                if (provider == "gemini") {
                    rawOut = data.getJSONArray("candidates").getJSONObject(0).getJSONObject("content").getJSONArray("parts").getJSONObject(0).optString("text")
                    val u = data.optJSONObject("usageMetadata")
                    tokens = (u?.optInt("promptTokenCount") ?: 0) + (u?.optInt("candidatesTokenCount") ?: 0)
                } else {
                    rawOut = data.getJSONArray("choices").getJSONObject(0).getJSONObject("message").optString("content")
                    val u = data.optJSONObject("usage")
                    tokens = (u?.optInt("prompt_tokens") ?: 0) + (u?.optInt("completion_tokens") ?: 0)
                }

                val parsed = JSONObject(extractJsonObject(rawOut))
                val trList = parsed.getJSONArray("translations")
                val merged = JSONArray()
                for (i in 0 until bubbles.length()) {
                    val b = bubbles.getJSONObject(i)
                    val bid = b.getString("id")
                    for (j in 0 until trList.length()) {
                        val item = trList.getJSONObject(j)
                        if (item.optString("id") == bid) {
                            val trText = item.optString("translated").trim()
                            if (trText.isNotEmpty()) {
                                merged.put(JSONObject().apply {
                                    put("id", bid)
                                    put("original", item.optString("original", b.optString("text")))
                                    put("translated", trText)
                                    put("character", item.optString("character", b.optString("speaker_hint", "Unknown")))
                                    put("tone", item.optString("tone", "neutral"))
                                    put("bbox", b.getJSONObject("bbox"))
                                })
                            }
                            break
                        }
                    }
                }
                if (merged.length() != bubbles.length()) throw ProviderHttpException(500, "AI translation was incomplete. Please retry.")
                return Triple(merged, tokens, usedModel)
            } finally {
                conn?.disconnect()
            }
        }
        throw lastEx
    }

    private class ProviderHttpException(val code: Int, message: String) : Exception(message)

    private fun isAllowedMangaDexImageUrl(urlStr: String): Boolean {
        if (!urlStr.startsWith("https://")) return false
        return try {
            val host = URL(urlStr).host.lowercase(Locale.US)
            host == "uploads.mangadex.org" || host.endsWith(".mangadex.network") || host.endsWith(".mangadex.org")
        } catch (_: Exception) {
            false
        }
    }

    private fun langDisplayName(code: String): String = when (code.trim().lowercase(Locale.US)) {
        "auto", "" -> "the detected language"
        "en" -> "English"
        "hi" -> "Hindi"
        "as" -> "Assamese"
        "bn" -> "Bengali"
        "ja" -> "Japanese"
        "ko" -> "Korean"
        "zh", "zh-cn", "zh-hans" -> "Simplified Chinese"
        "zh-tw", "zh-hk", "zh-hant" -> "Traditional Chinese"
        "es" -> "Spanish"
        "fr" -> "French"
        "de" -> "German"
        "pt" -> "Portuguese"
        "pt-br" -> "Brazilian Portuguese"
        "ru" -> "Russian"
        "id" -> "Indonesian"
        "th" -> "Thai"
        "vi" -> "Vietnamese"
        "ar" -> "Arabic"
        "it" -> "Italian"
        else -> code
    }

    private fun friendlyProviderStatus(provider: String, status: Int, body: String): String {
        val lower = body.lowercase(Locale.US)
        val pname = when (provider) {
            "gemini" -> "Google Gemini"
            "openrouter" -> "OpenRouter"
            "groq" -> "Groq"
            else -> provider
        }
        return when {
            status == 401 -> "Your $pname API key is invalid. Please update it in AI & Keys."
            status == 403 -> "Your $pname API key lacks permission for this model or request."
            status == 429 -> "$pname temporarily reached its rate limit. Trying another eligible key or wait a moment."
            status == 404 -> "The selected $pname model is unavailable right now. Switch to auto or another model."
            status == 400 && (lower.contains("image") || lower.contains("vision") || lower.contains("multimodal")) ->
                "The selected $pname model does not support reading comic page images. Try Google Gemini Flash or a vision model."
            else -> "$pname returned status $status. Please retry shortly."
        }
    }

    private fun fetchImageBytes(urlStr: String): Pair<String, String> {
        if (!isAllowedMangaDexImageUrl(urlStr)) {
            throw Exception("Unsupported image host.")
        }
        var conn: HttpURLConnection? = null
        try {
            conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 20000
                readTimeout = 25000
                setRequestProperty("User-Agent", "KawaiiToon/1.0 (+https://github.com/Rajdeep-Mudiar/WebToon-App)")
                setRequestProperty("Referer", "https://mangadex.org/")
            }
            val code = conn.responseCode
            if (code !in 200..299) {
                throw Exception("Image server returned HTTP $code.")
            }
            val mime = (conn.contentType ?: "image/jpeg").substringBefore(";").trim().ifEmpty { "image/jpeg" }
            val bytes = conn.inputStream.use { it.readBytes() }
            return mime to Base64.encodeToString(bytes, Base64.NO_WRAP)
        } finally {
            conn?.disconnect()
        }
    }

    private data class VisionResult(
        val bubbles: JSONArray,
        val tokens: Int,
        val usedModel: String,
        val detectedLang: String
    )

    private fun callProviderVisionTranslate(
        provider: String,
        apiKey: String,
        model: String,
        imageMime: String,
        imageB64: String,
        sourceLang: String,
        targetLang: String,
        glossary: JSONArray
    ): VisionResult {
        val targetName = langDisplayName(targetLang)
        val sourceName = langDisplayName(sourceLang)
        val glossaryNote = if (glossary.length() == 0) "" else "\nRespect this glossary:\n$glossary"
        val sys = "You are a senior comic/webtoon OCR and localization translator. Carefully read EVERY speech bubble, thought bubble, narration box, and important caption visible in the image, in natural reading order. Translate each one from $sourceName into natural, expressive $targetName. Preserve character personalities, emotions, humor, sarcasm, and honorifics where appropriate. Ignore watermarks, page numbers, and pure tiny SFX unless they carry dialogue meaning. For each bubble, provide its tight bounding box on a 0-1000 normalized scale as box_2d: [ymin, xmin, ymax, xmax] where 0 is top/left and 1000 is bottom/right. If there is no dialogue text on the page, return an empty translations array. Return ONLY valid JSON with this exact schema: {\"source_language_detected\":\"en/pt/ja/ko/zh/etc\",\"translations\":[{\"id\":\"bubble_1\",\"original\":\"exact text\",\"translated\":\"natural localization\",\"character\":\"speaker guess\",\"tone\":\"neutral/excited/angry/shocked/etc\",\"box_2d\":[100,200,260,480]}]}$glossaryNote"

        val candidates = mutableListOf<String>()
        when (provider) {
            "gemini" -> {
                if (model.isNotBlank() && model != "auto" && model != "gemini-2.0-flash") candidates.add(model)
                discoverGeminiFlashModels(apiKey).forEach { if (!candidates.contains(it)) candidates.add(it) }
            }
            "openrouter" -> {
                if (model.isNotBlank() && model != "auto" && model != "google/gemini-2.0-flash-exp:free" && !model.contains("llama-3.3-70b-instruct")) {
                    candidates.add(model)
                }
                listOf("openrouter/free", "nvidia/nemotron-3.5-super-vl:free").forEach { if (!candidates.contains(it)) candidates.add(it) }
            }
            else -> {
                val lm = model.lowercase(Locale.US)
                if (model.isNotBlank() && model != "auto" && (lm.contains("vision") || lm.contains("-vl") || lm.contains("maverick") || lm.contains("scout") || lm.contains("qwen3.8") || lm.contains("muse-spark"))) {
                    candidates.add(model)
                }
                discoverGroqModels(apiKey, true).forEach { if (!candidates.contains(it)) candidates.add(it) }
                if (candidates.isEmpty()) {
                    throw ProviderHttpException(400, "No image-reading model is currently available on your Groq account. Add a free Google Gemini or OpenRouter key in AI & Keys to translate online comic pages.")
                }
            }
        }
        val tryList = candidates.take(3)
        var lastEx: Exception = ProviderHttpException(404, "No available $provider vision model found.")
        val dataUrl = "data:$imageMime;base64,$imageB64"

        for (usedModel in tryList) {
            val formatAttempts = if (provider == "gemini") listOf(true) else listOf(true, false)
            for (useJsonFormat in formatAttempts) {
                var conn: HttpURLConnection? = null
                try {
                    val urlStr = when (provider) {
                        "gemini" -> "https://generativelanguage.googleapis.com/v1beta/models/$usedModel:generateContent"
                        "openrouter" -> "https://openrouter.ai/api/v1/chat/completions"
                        else -> "https://api.groq.com/openai/v1/chat/completions"
                    }
                    val bodyJson = if (provider == "gemini") {
                        JSONObject().apply {
                            put("systemInstruction", JSONObject().put("parts", JSONArray().put(JSONObject().put("text", sys))))
                            put("contents", JSONArray().put(JSONObject().apply {
                                put("role", "user")
                                put("parts", JSONArray().apply {
                                    put(JSONObject().put("text", "Detect every speech bubble on this comic page and translate it into $targetName. Return only the JSON object."))
                                    put(JSONObject().put("inline_data", JSONObject().put("mime_type", imageMime).put("data", imageB64)))
                                })
                            }))
                            put("generationConfig", JSONObject().put("temperature", 0.25).put("responseMimeType", "application/json"))
                        }
                    } else {
                        JSONObject().apply {
                            put("model", usedModel)
                            put("temperature", 0.25)
                            if (useJsonFormat) put("response_format", JSONObject().put("type", "json_object"))
                            put("messages", JSONArray().apply {
                                put(JSONObject().put("role", "system").put("content", sys))
                                put(JSONObject().apply {
                                    put("role", "user")
                                    put("content", JSONArray().apply {
                                        put(JSONObject().put("type", "text").put("text", "Detect every speech bubble on this comic page and translate it into $targetName. Return only the JSON object."))
                                        put(JSONObject().put("type", "image_url").put("image_url", JSONObject().put("url", dataUrl)))
                                    })
                                })
                            })
                        }
                    }

                    conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                        requestMethod = "POST"
                        doOutput = true
                        connectTimeout = 20000
                        readTimeout = 60000
                        setRequestProperty("Content-Type", "application/json")
                        if (provider == "gemini") setRequestProperty("x-goog-api-key", apiKey)
                        else setRequestProperty("Authorization", "Bearer $apiKey")
                    }
                    OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { it.write(bodyJson.toString()) }
                    val code = conn.responseCode
                    val stream = if (code in 200..299) conn.inputStream else conn.errorStream
                    val respText = if (stream != null) BufferedReader(InputStreamReader(stream, Charsets.UTF_8)).readText() else ""
                    if (code !in 200..299) {
                        val lowerErr = respText.lowercase(Locale.US)
                        val ex = ProviderHttpException(code, friendlyProviderStatus(provider, code, respText))
                        lastEx = ex
                        if (provider != "gemini" && code == 400 && useJsonFormat && (lowerErr.contains("response_format") || lowerErr.contains("json_object"))) {
                            continue
                        }
                        if (code == 404 || (provider != "gemini" && code == 400)) break
                        throw ex
                    }

                    val data = JSONObject(respText)
                    val rawOut: String
                    val tokens: Int
                    if (provider == "gemini") {
                        rawOut = data.getJSONArray("candidates").getJSONObject(0).getJSONObject("content").getJSONArray("parts").getJSONObject(0).optString("text")
                        val u = data.optJSONObject("usageMetadata")
                        tokens = (u?.optInt("promptTokenCount") ?: 0) + (u?.optInt("candidatesTokenCount") ?: 0)
                    } else {
                        rawOut = data.getJSONArray("choices").getJSONObject(0).getJSONObject("message").optString("content")
                        val u = data.optJSONObject("usage")
                        tokens = (u?.optInt("prompt_tokens") ?: 0) + (u?.optInt("completion_tokens") ?: 0)
                    }

                    val parsed = JSONObject(extractJsonObject(rawOut))
                    val detected = parsed.optString("source_language_detected", sourceLang)
                    val trList = parsed.getJSONArray("translations")
                    val merged = JSONArray()
                    for (i in 0 until trList.length()) {
                        val item = trList.getJSONObject(i)
                        val trText = item.optString("translated").trim()
                        if (trText.isEmpty()) continue
                        val origText = item.optString("original").trim()
                        val arr = item.optJSONArray("box_2d")
                        val (x, y, w, h) = if (arr != null && arr.length() == 4) {
                            val ymin = arr.optDouble(0, 0.0).coerceIn(0.0, 990.0)
                            val xmin = arr.optDouble(1, 0.0).coerceIn(0.0, 990.0)
                            val ymax = arr.optDouble(2, ymin + 80.0).coerceIn(ymin + 25.0, 1000.0)
                            val xmax = arr.optDouble(3, xmin + 140.0).coerceIn(xmin + 40.0, 1000.0)
                            intArrayOf(Math.round(xmin).toInt(), Math.round(ymin).toInt(), Math.round(xmax - xmin).toInt(), Math.round(ymax - ymin).toInt())
                        } else {
                            intArrayOf(100, (80 + i * 140).coerceAtMost(820), 340, 110)
                        }
                        val bid = item.optString("id").trim().ifEmpty { "bubble_${i + 1}" }
                        merged.put(JSONObject().apply {
                            put("id", bid)
                            put("original", origText.ifEmpty { trText })
                            put("translated", trText)
                            put("character", item.optString("character", "Speaker"))
                            put("tone", item.optString("tone", "neutral"))
                            put("bbox", JSONObject().put("x", x).put("y", y).put("w", w).put("h", h))
                        })
                    }
                    return VisionResult(merged, tokens, usedModel, detected)
                } finally {
                    conn?.disconnect()
                }
            }
        }
        throw lastEx
    }

    @ReactMethod
    fun translatePage(payloadJson: String, promise: Promise) {
        Thread {
            try {
                val p = JSONObject(payloadJson)
                val userId = p.getString("user_id")
                val comicId = p.optString("comic_id")
                val chapterId = p.optString("chapter_id")
                val pageId = p.getString("page_id")
                val imageUrl = p.optString("image_url")
                val srcLang = p.optString("source_language", "ja")
                val tgtLang = p.optString("target_language", "en")
                val bubbles = p.getJSONArray("bubbles")
                val glossary = p.optJSONArray("glossary") ?: JSONArray()
                val glossaryVer = p.optInt("glossary_version", 1)
                val forceRefresh = p.optBoolean("force_refresh", false)
                val requestedMode = p.optString("mode", "").trim().lowercase(Locale.US)
                val prefSnap = synchronized(lock) {
                    val s = loadStore()
                    val prefsMap = s.optJSONObject("prefs") ?: JSONObject()
                    prefsMap.optJSONObject(userId) ?: defaultPrefs()
                }
                val effectiveMode = if (requestedMode.isNotEmpty()) requestedMode else prefSnap.optString("translation_mode", "auto").lowercase(Locale.US)

                if (effectiveMode == "local") {
                    return@Thread promise.resolve(JSONObject().apply {
                        put("success", false)
                        put("page_id", pageId)
                        put("comic_id", comicId)
                        put("chapter_id", chapterId)
                        put("source_language", srcLang)
                        put("target_language", tgtLang)
                        put("cache_hit", false)
                        put("cache_scope", "private")
                        put("bubbles", JSONArray())
                        put("original_image_url", imageUrl)
                        put("error_message", "Free Local mode needs offline OCR and translation packs running on a connected Custom Server. Switch to Automatic / My API Keys mode, or check Local Models for setup details.")
                    }.toString())
                }

                val isVision = bubbles.length() == 0 && isAllowedMangaDexImageUrl(imageUrl)
                val cacheKey = if (isVision) "$pageId|$srcLang|$tgtLang|$glossaryVer|vision-v1"
                else "$pageId|$srcLang|$tgtLang|$glossaryVer"

                if (!forceRefresh) {
                    synchronized(lock) {
                        val s = loadStore()
                        val cache = s.optJSONObject("cache") ?: JSONObject()
                        if (cache.has(cacheKey)) {
                            val hit = JSONObject(cache.getJSONObject(cacheKey).toString())
                            hit.put("cache_hit", true)
                            val usage = s.optJSONArray("usage") ?: JSONArray()
                            usage.put(JSONObject().apply {
                                put("user_id", userId)
                                put("provider", hit.optString("provider", "cache"))
                                put("tokens", 0)
                                put("pages", 1)
                                put("cache_hit", true)
                                put("success", true)
                                put("day", todayLabel())
                            })
                            s.put("usage", usage)
                            saveStore(s)
                            return@Thread promise.resolve(hit.toString())
                        }
                    }
                }

                data class Candidate(val id: String, val provider: String, val model: String, val rawKey: String, val fp: String)
                val (candidates, respectGroups, rotationEnabled) = synchronized(lock) {
                    val s = loadStore()
                    val prefsMap = s.optJSONObject("prefs") ?: JSONObject()
                    val pref = prefsMap.optJSONObject(userId) ?: defaultPrefs()
                    val order = mutableListOf(pref.optString("preferred_provider", "gemini"))
                    val po = pref.optJSONArray("provider_order") ?: JSONArray(listOf("gemini", "openrouter", "groq"))
                    for (i in 0 until po.length()) {
                        val pv = po.getString(i)
                        if (!order.contains(pv)) order.add(pv)
                    }
                    val respect = pref.optBoolean("respect_quota_groups", true)
                    val rotate = pref.optBoolean("rotation_enabled", true)
                    val allKeys = s.optJSONArray("keys") ?: JSONArray()
                    val list = mutableListOf<Candidate>()
                    for (pv in order) {
                        val match = mutableListOf<JSONObject>()
                        for (i in 0 until allKeys.length()) {
                            val k = allKeys.getJSONObject(i)
                            if (k.optString("user_id") == userId && k.optString("provider") == pv && k.optBoolean("is_enabled", true)) {
                                match.add(k)
                            }
                        }
                        match.sortBy { it.optInt("priority", 1) }
                        for (k in match) {
                            val st = k.optString("status", "active")
                            if (st == "invalid" || st == "forbidden") continue
                            val fp = groupFp(userId, pv, k.optString("project_group_label"), k.getString("id"))
                            if (respect && isCooldownActive(s, fp, k.optLong("cooldown_until_ms", 0L))) continue
                            if (!respect && k.optLong("cooldown_until_ms", 0L) > System.currentTimeMillis()) continue
                            try {
                                list.add(Candidate(k.getString("id"), pv, k.optString("preferred_model", "auto"), decrypt(k.getString("encrypted_key")), fp))
                            } catch (_: Exception) {}
                        }
                    }
                    Triple(list, respect, rotate)
                }

                val candidatesList = candidates
                val allowLocalFallback = prefSnap.optBoolean("allow_local_fallback", true)
                if (candidatesList.isEmpty()) {
                    val localNote = if (effectiveMode == "auto" && allowLocalFallback) {
                        " Local offline fallback is unavailable in Built-in mode because no Custom Server with offline packs is connected."
                    } else ""
                    return@Thread promise.resolve(JSONObject().apply {
                        put("success", false)
                        put("page_id", pageId)
                        put("comic_id", comicId)
                        put("chapter_id", chapterId)
                        put("source_language", srcLang)
                        put("target_language", tgtLang)
                        put("cache_hit", false)
                        put("cache_scope", "private")
                        put("bubbles", JSONArray())
                        put("original_image_url", imageUrl)
                        put("error_message", "No eligible API key is enabled right now. Add or enable a Google Gemini, OpenRouter, or Groq key in Settings → AI & Translation.$localNote")
                    }.toString())
                }

                val visionImg: Pair<String, String>? = if (isVision) {
                    try {
                        fetchImageBytes(imageUrl)
                    } catch (ex: Exception) {
                        return@Thread promise.resolve(JSONObject().apply {
                            put("success", false)
                            put("page_id", pageId)
                            put("comic_id", comicId)
                            put("chapter_id", chapterId)
                            put("source_language", srcLang)
                            put("target_language", tgtLang)
                            put("cache_hit", false)
                            put("cache_scope", "private")
                            put("bubbles", JSONArray())
                            put("original_image_url", imageUrl)
                            put("error_message", "Could not load the comic page image for translation. ${ex.message ?: ""}")
                        }.toString())
                    }
                } else null

                val exhausted = mutableSetOf<String>()
                var lastErr = "All configured providers are currently unavailable."
                for (c in candidates) {
                    if (respectGroups && exhausted.contains(c.fp)) continue
                    try {
                        val vr = if (visionImg != null) {
                            callProviderVisionTranslate(c.provider, c.rawKey, c.model, visionImg.first, visionImg.second, srcLang, tgtLang, glossary)
                        } else {
                            val (m, t, um) = callProviderTranslate(c.provider, c.rawKey, c.model, bubbles, srcLang, tgtLang, glossary)
                            VisionResult(m, t, um, srcLang)
                        }
                        val merged = vr.bubbles
                        val tokens = vr.tokens
                        val usedModel = vr.usedModel
                        val detectedLang = vr.detectedLang
                        val result = JSONObject().apply {
                            put("success", true)
                            put("page_id", pageId)
                            put("comic_id", comicId)
                            put("chapter_id", chapterId)
                            put("source_language", detectedLang)
                            put("target_language", tgtLang)
                            put("cache_hit", false)
                            put("cache_scope", "private")
                            put("provider", c.provider)
                            put("model", usedModel)
                            put("ocr_engine", if (isVision) "ai-vision-ocr" else "bundled-bubble-index")
                            if (isVision) put("coord_space", "norm1000")
                            put("bubbles", merged)
                            put("original_image_url", imageUrl)
                        }
                        synchronized(lock) {
                            val s = loadStore()
                            val arr = s.optJSONArray("keys") ?: JSONArray()
                            for (i in 0 until arr.length()) {
                                val k = arr.getJSONObject(i)
                                if (k.optString("id") == c.id) {
                                    k.put("requests_count", k.optInt("requests_count") + 1)
                                    k.put("success_count", k.optInt("success_count") + 1)
                                    k.put("status", "active")
                                    k.put("last_used_at", isoNow())
                                    k.remove("last_error")
                                    k.put("cooldown_until_ms", 0L)
                                    break
                                }
                            }
                            s.optJSONObject("quota_cooldowns")?.remove(c.fp)
                            val cache = s.optJSONObject("cache") ?: JSONObject()
                            cache.put(cacheKey, result)
                            s.put("cache", cache)
                            val usage = s.optJSONArray("usage") ?: JSONArray()
                            usage.put(JSONObject().apply {
                                put("user_id", userId)
                                put("provider", c.provider)
                                put("tokens", tokens)
                                put("pages", 1)
                                put("cache_hit", false)
                                put("success", true)
                                put("day", todayLabel())
                            })
                            s.put("usage", usage)
                            saveStore(s)
                        }
                        return@Thread promise.resolve(result.toString())
                    } catch (ex: ProviderHttpException) {
                        lastErr = ex.message ?: lastErr
                        synchronized(lock) {
                            val s = loadStore()
                            val arr = s.optJSONArray("keys") ?: JSONArray()
                            for (i in 0 until arr.length()) {
                                val k = arr.getJSONObject(i)
                                if (k.optString("id") == c.id) {
                                    k.put("requests_count", k.optInt("requests_count") + 1)
                                    k.put("failure_count", k.optInt("failure_count") + 1)
                                    k.put("last_error", lastErr)
                                    when (ex.code) {
                                        401 -> k.put("status", "invalid")
                                        403 -> k.put("status", "forbidden")
                                        429 -> {
                                            k.put("status", "rate_limited")
                                            val until = System.currentTimeMillis() + 60_000L
                                            k.put("cooldown_until_ms", until)
                                            val cds = s.optJSONObject("quota_cooldowns") ?: JSONObject()
                                            cds.put(c.fp, until)
                                            s.put("quota_cooldowns", cds)
                                            exhausted.add(c.fp)
                                        }
                                    }
                                    break
                                }
                            }
                            val usage = s.optJSONArray("usage") ?: JSONArray()
                            usage.put(JSONObject().apply {
                                put("user_id", userId)
                                put("provider", c.provider)
                                put("tokens", 0)
                                put("pages", 0)
                                put("cache_hit", false)
                                put("success", false)
                                put("day", todayLabel())
                            })
                            s.put("usage", usage)
                            saveStore(s)
                        }
                        if ((ex.code == 400 && !isVision) || !rotationEnabled) break
                    } catch (ex: Exception) {
                        lastErr = ex.message ?: "Translation request failed."
                        if (!rotationEnabled) break
                    }
                }
                promise.resolve(JSONObject().apply {
                    put("success", false)
                    put("page_id", pageId)
                    put("comic_id", comicId)
                    put("chapter_id", chapterId)
                    put("source_language", srcLang)
                    put("target_language", tgtLang)
                    put("cache_hit", false)
                    put("cache_scope", "private")
                    put("bubbles", JSONArray())
                    put("original_image_url", imageUrl)
                    put("error_message", lastErr)
                }.toString())
            } catch (ex: Exception) {
                promise.reject("ERROR", ex.message ?: "Translation failed.")
            }
        }.start()
    }

    @ReactMethod
    fun enhancePrompt(payloadJson: String, promise: Promise) {
        Thread {
            try {
                val p = JSONObject(payloadJson)
                val userId = p.getString("user_id")
                val scene = p.optString("prompt").trim()
                val neg = p.optString("negative_prompt").trim()
                val stylePreset = p.optString("style_preset", "KawaiiAnime v2.0 (SDXL)")
                val mangaColor = p.optBoolean("manga_color", true)
                if (scene.isEmpty()) {
                    return@Thread promise.resolve(JSONObject().put("ok", false).put("enhanced_prompt", "").put("negative_prompt", neg).put("style_tags", JSONArray()).put("composition_note", "").put("error_message", "Enter a rough comic scene idea first.").toString())
                }
                data class Cand(val id: String, val provider: String, val model: String, val rawKey: String, val fp: String)
                val (cands, rotate, respect) = synchronized(lock) {
                    val s = loadStore()
                    val pref = (s.optJSONObject("prefs") ?: JSONObject()).optJSONObject(userId) ?: defaultPrefs()
                    val order = mutableListOf(pref.optString("preferred_provider", "gemini"))
                    val po = pref.optJSONArray("provider_order") ?: JSONArray(listOf("gemini", "openrouter", "groq"))
                    for (i in 0 until po.length()) { val v = po.getString(i); if (!order.contains(v)) order.add(v) }
                    val allKeys = s.optJSONArray("keys") ?: JSONArray()
                    val list = mutableListOf<Cand>()
                    for (pv in order) {
                        val match = mutableListOf<JSONObject>()
                        for (i in 0 until allKeys.length()) {
                            val k = allKeys.getJSONObject(i)
                            if (k.optString("user_id") == userId && k.optString("provider") == pv && k.optBoolean("is_enabled", true)) match.add(k)
                        }
                        match.sortBy { it.optInt("priority", 1) }
                        for (k in match) {
                            val st = k.optString("status", "active")
                            if (st == "invalid" || st == "forbidden") continue
                            val fp = groupFp(userId, pv, k.optString("project_group_label"), k.getString("id"))
                            if (pref.optBoolean("respect_quota_groups", true) && isCooldownActive(s, fp, k.optLong("cooldown_until_ms", 0L))) continue
                            try { list.add(Cand(k.getString("id"), pv, k.optString("preferred_model", "auto"), decrypt(k.getString("encrypted_key")), fp)) } catch (_: Exception) {}
                        }
                    }
                    Triple(list, pref.optBoolean("rotation_enabled", true), pref.optBoolean("respect_quota_groups", true))
                }
                if (cands.isEmpty()) {
                    return@Thread promise.resolve(JSONObject().put("ok", false).put("enhanced_prompt", "").put("negative_prompt", neg).put("style_tags", JSONArray()).put("composition_note", "").put("error_message", "Add a Google Gemini, OpenRouter, or Groq key in AI & Translation to use Prompt Enhancer.").toString())
                }
                val sys = "You are an expert anime/webtoon illustration prompt engineer. Rewrite the user's rough scene idea into a rich prompt optimized for '$stylePreset'${if (mangaColor) " in crisp manga color style" else ""}. Return ONLY valid JSON: {\"enhanced_prompt\":\"...\",\"negative_prompt\":\"...\",\"style_tags\":[\"...\"],\"composition_note\":\"...\"}"
                val userMsg = "Scene idea: $scene\nCurrent negative prompt: $neg"
                val exhausted = mutableSetOf<String>()
                var lastErr = "Could not enhance prompt right now."
                for (c in cands) {
                    if (respect && exhausted.contains(c.fp)) continue
                    val tryModels = when (c.provider) {
                        "gemini" -> { val m = mutableListOf<String>(); if (c.model.isNotBlank() && c.model != "auto" && c.model != "gemini-2.0-flash") m.add(c.model); discoverGeminiFlashModels(c.rawKey).forEach { if (!m.contains(it)) m.add(it) }; m.take(2) }
                        "openrouter" -> listOfNotNull(c.model.takeIf { it.isNotBlank() && it != "auto" }, "openrouter/free").take(2)
                        else -> { val m = mutableListOf<String>(); if (c.model.isNotBlank() && c.model != "auto") m.add(c.model); discoverGroqModels(c.rawKey, false).forEach { if (!m.contains(it)) m.add(it) }; m.take(2) }
                    }
                    for (um in tryModels) {
                        var conn: HttpURLConnection? = null
                        try {
                            val urlStr = when (c.provider) {
                                "gemini" -> "https://generativelanguage.googleapis.com/v1beta/models/$um:generateContent"
                                "openrouter" -> "https://openrouter.ai/api/v1/chat/completions"
                                else -> "https://api.groq.com/openai/v1/chat/completions"
                            }
                            val body = if (c.provider == "gemini") JSONObject().apply {
                                put("systemInstruction", JSONObject().put("parts", JSONArray().put(JSONObject().put("text", sys))))
                                put("contents", JSONArray().put(JSONObject().put("role", "user").put("parts", JSONArray().put(JSONObject().put("text", userMsg)))))
                                put("generationConfig", JSONObject().put("temperature", 0.6).put("responseMimeType", "application/json"))
                            } else JSONObject().apply {
                                put("model", um)
                                put("temperature", 0.6)
                                put("response_format", JSONObject().put("type", "json_object"))
                                put("messages", JSONArray().apply { put(JSONObject().put("role", "system").put("content", sys)); put(JSONObject().put("role", "user").put("content", userMsg)) })
                            }
                            conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                                requestMethod = "POST"; doOutput = true; connectTimeout = 15000; readTimeout = 30000
                                setRequestProperty("Content-Type", "application/json")
                                if (c.provider == "gemini") setRequestProperty("x-goog-api-key", c.rawKey) else setRequestProperty("Authorization", "Bearer ${c.rawKey}")
                            }
                            OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { it.write(body.toString()) }
                            val code = conn.responseCode
                            val st = if (code in 200..299) conn.inputStream else conn.errorStream
                            val txt = if (st != null) BufferedReader(InputStreamReader(st, Charsets.UTF_8)).readText() else ""
                            if (code !in 200..299) {
                                lastErr = friendlyProviderStatus(c.provider, code, txt)
                                if (code == 429) exhausted.add(c.fp)
                                if (code == 404) continue else break
                            }
                            val data = JSONObject(txt)
                            val rawOut = if (c.provider == "gemini") data.getJSONArray("candidates").getJSONObject(0).getJSONObject("content").getJSONArray("parts").getJSONObject(0).optString("text")
                            else data.getJSONArray("choices").getJSONObject(0).getJSONObject("message").optString("content")
                            val parsed = JSONObject(extractJsonObject(rawOut))
                            val enh = parsed.optString("enhanced_prompt").trim()
                            if (enh.isNotEmpty()) {
                                return@Thread promise.resolve(JSONObject().apply {
                                    put("ok", true)
                                    put("enhanced_prompt", enh)
                                    put("negative_prompt", parsed.optString("negative_prompt", neg))
                                    put("style_tags", parsed.optJSONArray("style_tags") ?: JSONArray())
                                    put("composition_note", parsed.optString("composition_note", ""))
                                    put("provider", c.provider)
                                    put("model", um)
                                }.toString())
                            }
                        } catch (ex: Exception) {
                            lastErr = ex.message ?: lastErr
                        } finally {
                            conn?.disconnect()
                        }
                    }
                    if (!rotate) break
                }
                promise.resolve(JSONObject().put("ok", false).put("enhanced_prompt", "").put("negative_prompt", neg).put("style_tags", JSONArray()).put("composition_note", "").put("error_message", lastErr).toString())
            } catch (ex: Exception) {
                promise.reject("ERROR", ex.message ?: "Enhancer failed.")
            }
        }.start()
    }

    @ReactMethod
    fun onlineFetchJson(urlStr: String, promise: Promise) {
        Thread {
            if (!urlStr.startsWith("https://api.mangadex.org/") && !urlStr.startsWith("https://kitsu.io/api/")) {
                return@Thread promise.reject("FORBIDDEN", "Unsupported online catalog endpoint.")
            }
            var conn: HttpURLConnection? = null
            try {
                conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    connectTimeout = 15000
                    readTimeout = 20000
                    setRequestProperty("User-Agent", "KawaiiToon/1.0 (+https://github.com/Rajdeep-Mudiar/WebToon-App)")
                    setRequestProperty("Accept", "application/json")
                }
                val code = conn.responseCode
                val stream = if (code in 200..299) conn.inputStream else conn.errorStream
                val body = if (stream != null) BufferedReader(InputStreamReader(stream, Charsets.UTF_8)).readText() else ""
                if (code !in 200..299) {
                    return@Thread promise.reject("HTTP", "Online catalog returned HTTP $code.")
                }
                promise.resolve(body)
            } catch (ex: Exception) {
                promise.reject("NETWORK", "Could not reach online catalog: ${ex.message}")
            } finally {
                conn?.disconnect()
            }
        }.start()
    }

    @ReactMethod
    fun getDashboard(userId: String, promise: Promise) {
        synchronized(lock) {
            val s = loadStore()
            val usage = s.optJSONArray("usage") ?: JSONArray()
            var totalReq = 0
            var okReq = 0
            var failReq = 0
            var cacheHits = 0
            var pages = 0
            var localPages = 0
            var tokens = 0
            val dayMap = mutableMapOf<String, IntArray>() // pages, cache_hits, failed, tokens
            val provCounts = mutableMapOf<String, IntArray>() // req, ok, fail, pages, tokens

            for (i in 0 until usage.length()) {
                val r = usage.getJSONObject(i)
                if (r.optString("user_id") != userId) continue
                totalReq++
                val isHit = r.optBoolean("cache_hit")
                val ok = r.optBoolean("success")
                val p = r.optInt("pages")
                val t = r.optInt("tokens")
                val pv = r.optString("provider", "gemini")
                if (isHit) cacheHits++
                if (ok && !isHit) okReq++
                if (!ok) failReq++
                pages += p
                if (pv == "local" && ok) localPages += p
                tokens += t
                val day = r.optString("day", todayLabel())
                val dm = dayMap.getOrPut(day) { IntArray(4) }
                dm[0] += p
                if (isHit) dm[1]++
                if (!ok) dm[2]++
                dm[3] += t
                val pm = provCounts.getOrPut(pv) { IntArray(5) }
                pm[0]++
                if (ok) pm[1]++ else pm[2]++
                pm[3] += p
                pm[4] += t
            }

            val hitRate = if (totalReq > 0) Math.round((cacheHits.toDouble() / totalReq) * 1000.0) / 10.0 else 0.0
            val trend = JSONArray()
            val sdf = SimpleDateFormat("MM/dd", Locale.US)
            val nowMs = System.currentTimeMillis()
            for (offset in 6 downTo 0) {
                val day = sdf.format(Date(nowMs - offset * 86_400_000L))
                val v = dayMap[day] ?: IntArray(4)
                trend.put(JSONObject().put("day", day).put("pages", v[0]).put("cache_hits", v[1]).put("failed", v[2]).put("tokens", v[3]))
            }
            val allKeys = s.optJSONArray("keys") ?: JSONArray()
            val provArr = JSONArray()
            listOf("gemini", "openrouter", "groq", "local").forEach { pv ->
                val v = provCounts[pv] ?: IntArray(5)
                val displayName = when (pv) {
                    "gemini" -> "Google Gemini"
                    "openrouter" -> "OpenRouter"
                    "groq" -> "Groq"
                    else -> "Local Offline"
                }
                var provLastErr: String? = null
                for (i in 0 until allKeys.length()) {
                    val k = allKeys.getJSONObject(i)
                    if (k.optString("user_id") == userId && k.optString("provider") == pv) {
                        val le = k.optString("last_error", "").trim()
                        if (le.isNotEmpty()) { provLastErr = le; break }
                    }
                }
                provArr.put(JSONObject().apply {
                    put("provider", pv)
                    put("display_name", displayName)
                    put("requests", v[0])
                    put("successful", v[1])
                    put("failed", v[2])
                    put("input_tokens", v[4])
                    put("output_tokens", 0)
                    put("translated_pages", v[3])
                    if (provLastErr != null) put("last_error", provLastErr)
                    put("quota_source", "local_observed")
                    put("quota_note", if (pv == "local") "No cloud quota used" else "Observed locally")
                })
            }
            val keyStats = JSONArray()
            for (i in 0 until allKeys.length()) {
                val k = allKeys.getJSONObject(i)
                if (k.optString("user_id") != userId) continue
                val fp = groupFp(userId, k.optString("provider"), k.optString("project_group_label"), k.getString("id"))
                val reqCnt = k.optInt("requests_count")
                val okCnt = k.optInt("success_count")
                val failCnt = k.optInt("failure_count")
                val rawStatus = k.optString("status", "active")
                val lastErr = k.optString("last_error", "").trim()
                val healthStatus = when {
                    !k.optBoolean("is_enabled", true) -> "disabled"
                    rawStatus in listOf("invalid", "forbidden", "rate_limited") -> rawStatus
                    reqCnt > 0 && okCnt == 0 && failCnt > 0 -> "error"
                    failCnt > 0 && lastErr.isNotEmpty() -> "degraded"
                    else -> "active"
                }
                val cdActive = isCooldownActive(s, fp, k.optLong("cooldown_until_ms", 0L))
                keyStats.put(JSONObject().apply {
                    put("id", k.getString("id"))
                    put("provider", k.optString("provider"))
                    put("key_name", k.optString("key_name"))
                    put("masked_key", k.optString("masked_key"))
                    put("status", healthStatus)
                    put("priority", k.optInt("priority", 1))
                    put("requests_made", reqCnt)
                    put("successful_requests", okCnt)
                    put("failed_requests", failCnt)
                    if (k.has("last_used_at") && !k.isNull("last_used_at")) put("last_used_at", k.optString("last_used_at"))
                    if (lastErr.isNotEmpty()) put("last_error", lastErr)
                    put("cooldown_active", cdActive)
                    put("quota_group_status", if (isCooldownActive(s, fp, 0L)) "rate_limited" else "available")
                    put("quota_source", "local_observed")
                    put("quota_note", if (cdActive) "Cooling down" else "Observed locally")
                })
            }

            val res = JSONObject().apply {
                put("summary", JSONObject().apply {
                    put("total_translated_pages", pages)
                    put("total_requests", totalReq)
                    put("successful_requests", okReq)
                    put("failed_requests", failReq)
                    put("cache_hits", cacheHits)
                    put("cache_misses", (totalReq - cacheHits).coerceAtLeast(0))
                    put("cache_hit_rate", hitRate)
                    put("estimated_input_tokens", tokens)
                    put("estimated_output_tokens", 0)
                    put("estimated_total_tokens", tokens)
                    put("local_translations_completed", localPages)
                    put("shared_cache_entries", s.optJSONObject("cache")?.length() ?: 0)
                })
                put("quota_transparency", JSONObject().apply {
                    put("has_official_quota", false)
                    put("label", "Locally observed usage")
                    put("message", "Quota information unavailable from provider APIs. Showing your locally observed usage.")
                })
                put("providers", provArr)
                put("keys", keyStats)
                put("daily_trend", trend)
            }
            promise.resolve(res.toString())
        }
    }
}
