package com.yoonmaru.dana.net

import android.content.Context
import com.yoonmaru.dana.BuildConfig
import com.yoonmaru.dana.bridge.Bridge
import com.yoonmaru.dana.update.WebUpdater
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import org.json.JSONObject

/**
 * 네이티브가 직접 서버를 부르는 경우는 셋뿐이다(12/5 결정: 화면의 API 호출은 React fetch가 한다).
 * 1) 기기 등록·토큰 받기 2) 화면 묶음 확인(/v1/app/version) 3) 앱이 닫혀 있을 때의 동기화(/v1/sync, 뒤에 더함).
 * 이 셋은 경로가 고정이라 API가 늘어나도 이 파일은 바뀌지 않는다.
 */
class NativeHttp(private val context: Context) {
    data class Result(val status: Int, val body: String)

    private val tokens = TokenStore(context)

    /**
     * 저장된 토큰. 없거나 refresh면 기기 등록으로 새로 받는다.
     * D-695-02: 잠금은 앱 전체에 하나 — 첫 실행 때 화면(플러그인) · 열 때 받기(onResume) · 푸시가 각자 NativeHttp를 만들어
     * 동시에 '토큰 없음'을 보고 기기를 두 번 등록했다. 화면이 받은 토큰(A)으로 초대를 받아들이고 폰은 나중 토큰(B)으로
     * 받기를 해 방 · 약이 오지 않고, 다시 켜면 사람이 없는 기기(B)라 첫 화면이 됐다.
     * stale: 401을 받은 토큰. 그새 다른 쪽이 새 토큰을 받아 두었으면 또 등록하지 않고 그 토큰을 쓴다.
     */
    fun token(refresh: Boolean, stale: String? = null): String = synchronized(LOCK) {
        val now = tokens.get()
        if (now != null && (!refresh || (stale != null && now != stale))) return now
        tokens.clear()
        val r = send("POST", "/v1/devices", null, null)
        if (r.status != 201) throw IOException("기기 등록 실패 HTTP ${r.status}")
        return JSONObject(r.body).getString("token").also { tokens.put(it) }
    }

    /** 토큰 없이 부르는 공개 경로(판 확인) */
    fun getPublic(path: String): Result {
        require(PathGuard.allowed(path))
        return send("GET", path, null, null)
    }

    /** 토큰을 붙여 부른다(백그라운드 동기화용). 401이면 토큰을 새로 받아 한 번 더 */
    fun authed(method: String, path: String, body: String?): Result {
        require(PathGuard.allowedMethod(method) && PathGuard.allowed(path))
        val used = token(false)
        val first = send(method, path, body, used)
        return if (first.status == 401) send(method, path, body, token(true, used)) else first
    }

    private fun send(method: String, path: String, body: String?, token: String?): Result {
        val c = (URL(BuildConfig.SERVER_URL.trimEnd('/') + path).openConnection() as HttpURLConnection).apply {
            requestMethod = method
            connectTimeout = 10_000
            readTimeout = 20_000
            instanceFollowRedirects = false
            setRequestProperty("Accept", "application/json")
            setRequestProperty("X-Dana-App", Bridge.header(BuildConfig.VERSION_CODE, WebUpdater.webVersion(context)))
            if (token != null) setRequestProperty("Authorization", "Bearer $token")
            if (body != null) {
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
            }
        }
        try {
            if (body != null) c.outputStream.use { it.write(body.toByteArray()) }
            val status = c.responseCode
            val stream = if (status >= 400) c.errorStream else c.inputStream
            return Result(status, stream?.bufferedReader()?.use { it.readText() } ?: "")
        } finally {
            c.disconnect()
        }
    }

    private companion object {
        /** 기기 등록은 앱 전체에서 한 번에 하나(D-695-02) */
        val LOCK = Any()
    }
}
