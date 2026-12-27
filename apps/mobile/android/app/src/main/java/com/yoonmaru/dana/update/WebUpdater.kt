package com.yoonmaru.dana.update

import android.content.Context
import com.yoonmaru.dana.BuildConfig
import com.yoonmaru.dana.bridge.Bridge
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import org.json.JSONObject

/**
 * 화면 묶음 자동 갱신(구앱 WebUpdater를 옮겨 다나 규칙으로 정리).
 *
 * 1. 앱이 켜질 때 /v1/app/version을 묻는다. 서버는 이 폰의 브리지 판으로 쓸 수 있는 묶음만 알려 준다
 * 2. 받은 묶음은 SHA-256과 Ed25519 서명(APK 안 공개키)을 확인하고 안전하게 푼다
 * 3. Capacitor의 서버 기준 경로에 적어 두면 **다음에 처음부터 켤 때** 그 화면으로 뜬다(실행 중 교체 없음)
 * 4. 새 화면이 webReady()를 부르면 확정. 두 번 켜도 안 부르면 불량으로 표시하고 앞 화면으로 되돌린다
 * 5. 서버 web_mode=BUILTIN(비상 스위치)이면 APK 안 화면으로. 새 APK를 깔면 APK 화면부터 다시 시작
 * 공개키가 없는 빌드는 갱신하지 않는다.
 */
object WebUpdater {
    private const val PREFS = "dana_web_update"
    private const val KEY_WEB = "web_version"
    private const val KEY_PENDING = "pending"
    private const val KEY_ATTEMPTS = "attempts"
    private const val KEY_BAD = "bad"
    private const val KEY_LAST_NATIVE = "last_native"
    private const val MAX_TRIES = 2

    // Capacitor가 시작할 때 읽는 값(com.getcapacitor.plugin.WebView)
    private const val CAP_PREFS = "CapWebViewSettings"
    private const val CAP_PATH = "serverBasePath"

    private fun prefs(c: Context) = c.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    private fun cap(c: Context) = c.applicationContext.getSharedPreferences(CAP_PREFS, Context.MODE_PRIVATE)
    private fun root(c: Context) = File(c.applicationContext.filesDir, "web")

    val enabled: Boolean get() = BuildConfig.WEB_PUBLIC_KEY.isNotEmpty()

    /** 지금 확정된 화면 판. 0 = APK 안 화면 */
    fun webVersion(c: Context): Int = prefs(c).getInt(KEY_WEB, 0)

    /** 받아 두고 아직 적용하지 않은 화면 판(없으면 0) — 업데이트 확인(X14)에서 '다시 열기'를 보일지 */
    fun pendingVersion(c: Context): Int = prefs(c).getInt(KEY_PENDING, 0)

    /** MainActivity.onCreate에서 super.onCreate 전에 부른다(Capacitor가 그때 경로를 읽는다) */
    @Synchronized
    fun onLaunch(c: Context) {
        val p = prefs(c)
        if (p.getInt(KEY_LAST_NATIVE, -1) != BuildConfig.VERSION_CODE) {
            p.edit()
                .putInt(KEY_LAST_NATIVE, BuildConfig.VERSION_CODE)
                .putInt(KEY_WEB, 0)
                .remove(KEY_PENDING)
                .putInt(KEY_ATTEMPTS, 0)
                .apply()
            cap(c).edit().putString(CAP_PATH, "").apply()
            root(c).deleteRecursively()
            return
        }
        val pending = p.getInt(KEY_PENDING, 0)
        if (pending <= 0) return
        val tries = p.getInt(KEY_ATTEMPTS, 0) + 1
        if (tries > MAX_TRIES) rollback(c, pending) else p.edit().putInt(KEY_ATTEMPTS, tries).apply()
    }

    /**
     * 새 화면이 떴다(화면의 webReady). [served] = 지금 화면이 읽고 있는 경로. 받아 둔 묶음에서 뜬 것이 아니면
     * 확정하지 않는다 — 확정하면서 다른 판 폴더를 지우므로, 보고 있는 화면의 그림이 사라진다(D-1226-59)
     */
    @Synchronized
    fun markReady(c: Context, served: String?) {
        val p = prefs(c)
        val pending = p.getInt(KEY_PENDING, 0)
        if (pending <= 0 || served != File(root(c), pending.toString()).absolutePath) return
        p.edit().putInt(KEY_WEB, pending).remove(KEY_PENDING).putInt(KEY_ATTEMPTS, 0).apply()
        root(c).listFiles()?.filter { it.name != pending.toString() }?.forEach { it.deleteRecursively() }
    }

    private fun rollback(c: Context, version: Int) {
        val p = prefs(c)
        val bad = p.getStringSet(KEY_BAD, emptySet()).orEmpty() + version.toString()
        p.edit().putStringSet(KEY_BAD, bad).remove(KEY_PENDING).putInt(KEY_ATTEMPTS, 0).apply()
        val current = webVersion(c)
        val prev = File(root(c), current.toString())
        val back = if (current > 0 && File(prev, "index.html").exists()) prev.absolutePath else ""
        cap(c).edit().putString(CAP_PATH, back).apply()
        File(root(c), version.toString()).deleteRecursively()
    }

    private fun useBuiltin(c: Context) {
        cap(c).edit().putString(CAP_PATH, "").apply()
        prefs(c).edit().putInt(KEY_WEB, 0).remove(KEY_PENDING).putInt(KEY_ATTEMPTS, 0).apply()
        root(c).deleteRecursively()
    }

    /** 뒤에서 부른다(메인 스레드 아님). 실패는 조용히, 다음 실행 때 다시 */
    @Synchronized
    fun check(c: Context, versionJson: String) {
        val info = runCatching { JSONObject(versionJson) }.getOrNull() ?: return
        if (info.optJSONObject("policy")?.optString("web_mode") == "BUILTIN") {
            if (webVersion(c) != 0 || prefs(c).getInt(KEY_PENDING, 0) > 0) useBuiltin(c)
            return
        }
        val w = info.optJSONObject("web") ?: return
        if (!enabled) return
        val key = BundleVerifier.publicKey(BuildConfig.WEB_PUBLIC_KEY) ?: return
        val v = w.optInt("version", 0)
        val sha = w.optString("sha256", "")
        val minBridge = w.optInt("min_bridge", Int.MAX_VALUE)
        val sig = w.optString("signature", "")
        val bad = prefs(c).getStringSet(KEY_BAD, emptySet()).orEmpty()
        val notNewer = v <= webVersion(c) || v <= prefs(c).getInt(KEY_PENDING, 0)
        if (notNewer || v.toString() in bad || minBridge > Bridge.LEVEL) return
        val zip = runCatching { download(v) }.getOrNull() ?: return
        if (!BundleVerifier.verify(zip, v, sha, minBridge, sig, key)) return
        val dir = File(root(c), v.toString())
        if (runCatching { BundleVerifier.unzip(zip, dir) }.isFailure) {
            dir.deleteRecursively()
            return
        }
        cap(c).edit().putString(CAP_PATH, dir.absolutePath).apply()
        prefs(c).edit().putInt(KEY_PENDING, v).putInt(KEY_ATTEMPTS, 0).apply()
    }

    private fun download(version: Int): ByteArray {
        val url = URL("${BuildConfig.SERVER_URL.trimEnd('/')}/v1/app/web-bundles/$version")
        val c = (url.openConnection() as HttpURLConnection).apply {
            connectTimeout = 10_000
            readTimeout = 30_000
        }
        try {
            if (c.responseCode != 200) throw IOException("HTTP ${c.responseCode}")
            if (c.contentLengthLong > BundleVerifier.MAX_BYTES) throw IOException("too big")
            return c.inputStream.use { input ->
                val out = java.io.ByteArrayOutputStream()
                val buf = ByteArray(64 * 1024)
                var total = 0
                while (true) {
                    val n = input.read(buf)
                    if (n < 0) break
                    total += n
                    if (total > BundleVerifier.MAX_BYTES) throw IOException("too big")
                    out.write(buf, 0, n)
                }
                out.toByteArray()
            }
        } finally {
            c.disconnect()
        }
    }
}
