package com.kawaiitoon.reader

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.io.BufferedInputStream
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.atomic.AtomicBoolean

class ApkUpdaterModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    private val cancelFlag = AtomicBoolean(false)
    @Volatile private var downloadedApk: File? = null

    override fun getName(): String = "ApkUpdater"

    private fun emit(
        state: String,
        progress: Int? = null,
        downloaded: Long? = null,
        total: Long? = null,
        message: String? = null
    ) {
        if (!reactContext.hasActiveReactInstance()) return
        val map = Arguments.createMap().apply {
            putString("state", state)
            if (progress != null) putInt("progress", progress)
            if (downloaded != null) putDouble("downloaded", downloaded.toDouble())
            if (total != null) putDouble("total", total.toDouble())
            if (message != null) putString("message", message)
        }
        reactContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit("ApkUpdateProgress", map)
    }

    @ReactMethod
    fun addListener(eventName: String) {
        // Required for React Native NativeEventEmitter
    }

    @ReactMethod
    fun removeListeners(count: Int) {
        // Required for React Native NativeEventEmitter
    }

    @ReactMethod
    fun getAppVersion(promise: Promise) {
        try {
            val info = reactContext.packageManager.getPackageInfo(reactContext.packageName, 0)
            promise.resolve(info.versionName ?: "1.0.0")
        } catch (e: Exception) {
            promise.resolve("1.0.0")
        }
    }

    @ReactMethod
    fun openExternal(url: String) {
        try {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url)).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            reactContext.startActivity(intent)
        } catch (_: Exception) {
        }
    }

    @ReactMethod
    fun cancelApkDownload() {
        cancelFlag.set(true)
    }

    @ReactMethod
    fun downloadAndInstallApk(urlStr: String) {
        cancelFlag.set(false)
        Thread {
            var connection: HttpURLConnection? = null
            try {
                val updatesDir = File(reactContext.cacheDir, "updates")
                if (!updatesDir.exists()) updatesDir.mkdirs()
                val targetFile = File(updatesDir, "KawaiiToon-update.apk")
                if (targetFile.exists()) targetFile.delete()

                var currentUrl = urlStr
                var redirects = 0
                while (redirects < 6) {
                    connection = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
                        connectTimeout = 20000
                        readTimeout = 30000
                        instanceFollowRedirects = true
                        setRequestProperty("User-Agent", "KawaiiToon-Android-Updater")
                        connect()
                    }
                    val code = connection.responseCode
                    if (code in 300..399) {
                        val loc = connection.getHeaderField("Location") ?: break
                        connection.disconnect()
                        currentUrl = loc
                        redirects++
                    } else {
                        break
                    }
                }

                val conn = connection ?: throw Exception("Failed to open connection.")
                if (conn.responseCode !in 200..299) {
                    emit("error", message = "Download failed (HTTP ${conn.responseCode}).")
                    return@Thread
                }

                val total = conn.contentLengthLong
                var downloaded = 0L
                var lastEmitTime = 0L
                emit("downloading", progress = if (total > 0) 0 else -1, downloaded = 0, total = total)

                BufferedInputStream(conn.inputStream).use { input ->
                    FileOutputStream(targetFile).use { output ->
                        val buffer = ByteArray(16 * 1024)
                        var count: Int
                        while (input.read(buffer).also { count = it } != -1) {
                            if (cancelFlag.get()) {
                                targetFile.delete()
                                emit("cancelled")
                                return@Thread
                            }
                            output.write(buffer, 0, count)
                            downloaded += count
                            val now = System.currentTimeMillis()
                            if (now - lastEmitTime > 120) {
                                lastEmitTime = now
                                val pct = if (total > 0) ((downloaded * 100) / total).toInt().coerceIn(0, 100) else -1
                                emit("downloading", progress = pct, downloaded = downloaded, total = total)
                            }
                        }
                        output.flush()
                    }
                }

                downloadedApk = targetFile
                emit("ready", progress = 100, downloaded = downloaded, total = total)
                launchInstaller(targetFile)
            } catch (e: Exception) {
                emit("error", message = e.message ?: "Download failed. Please try again.")
            } finally {
                connection?.disconnect()
            }
        }.start()
    }

    @ReactMethod
    fun installDownloadedApk() {
        val file = downloadedApk ?: File(File(reactContext.cacheDir, "updates"), "KawaiiToon-update.apk")
        if (!file.exists()) {
            emit("error", message = "Downloaded update file not found. Please tap Retry.")
            return
        }
        launchInstaller(file)
    }

    private fun launchInstaller(apkFile: File) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
                !reactContext.packageManager.canRequestPackageInstalls()
            ) {
                emit(
                    "permission_required",
                    message = "Allow 'Install unknown apps' for KawaiiToon, then return and tap Install Now."
                )
                val settingsIntent = Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:${reactContext.packageName}")
                ).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                reactContext.startActivity(settingsIntent)
                return
            }

            val uri = FileProvider.getUriForFile(
                reactContext,
                "${reactContext.packageName}.fileprovider",
                apkFile
            )
            val installIntent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            emit("installing", progress = 100)
            reactContext.startActivity(installIntent)
        } catch (e: Exception) {
            emit("error", message = "Could not open Android installer: ${e.message}")
        }
    }
}
