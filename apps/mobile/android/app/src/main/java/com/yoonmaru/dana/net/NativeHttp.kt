package com.yoonmaru.dana.net

import android.content.Context
import com.yoonmaru.dana.BuildConfig
import com.yoonmaru.dana.bridge.Bridge
import com.yoonmaru.dana.db.DanaDb
import com.yoonmaru.dana.sync.LocalStore
import com.yoonmaru.dana.sync.PhoneWipe
import com.yoonmaru.dana.sync.TokenLoss
import com.yoonmaru.dana.update.WebUpdater
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import org.json.JSONObject

/**
 * 네이티브가 직접 서버를 부르는 경우는 셋뿐이다(12/5 결정: 화면의 API 호출은 React fetch가 한다).
 * 1) 기기 등록·토큰 받기(401이면 /v1/me로 까닭을 한 번 확인) 2) 화면 묶음 확인(/v1/app/version) 3) 앱이 닫혀 있을 때의 동기화(/v1/sync, 뒤에 더함).
 * 여기에 풀린 폰의 마지막 올리기(/v1/devices/handover, WDR-1)가 하나 더 있다. 이들은 경로가 고정이라 API가 늘어나도 이 파일은 바뀌지 않는다.
 */
class NativeHttp(val context: Context) {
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
        // IDN-2(C1): 401을 받은 토큰이면 왜 거절됐는지 먼저 본다. 아직 쓸 수 있으면(엇갈린 401) 그대로 쓰고,
        // 서버가 이 폰을 풀었으면(DEV0003) 까닭과 옛 열쇠를 따로 적어 두고(PhoneWipe) 새로 시작한다. 그 밖(토큰 없음 · 모르는 기기)은 '분실'
        var revoked = false
        if (now != null) {
            // 통신이 안 되면(probe 실패) 토큰을 버리지 않는다 — 여기서 예외가 나가 다음에 다시 본다
            val probe = send("GET", "/v1/me", null, now)
            if (probe.status != 401) return now
            revoked = probe.body.contains(REVOKED)
            if (revoked) PhoneWipe.mark(context, probe.body)
        }
        val r = send("POST", "/v1/devices", null, null)
        if (r.status != 201) throw IOException("기기 등록 실패 HTTP ${r.status}")
        val fresh = JSONObject(r.body).getString("token")
        // 새 토큰을 두기 전에 분실을 적는다(같은 잠금 안이라 받기는 새 토큰을 쓰기 전에 이 표시를 본다)
        markLost(revoked)
        tokens.put(fresh)
        return fresh
    }

    /**
     * IDN-2(C1): 새 기기를 받기 직전, 이 폰에 사람이 있었으면 그 사람을 '분실'로 적어 둔다(TokenLoss).
     * 그러면 받기가 사본 · 안 보낸 기록을 지우지 않고 멈추고, 화면은 첫 화면 대신 '쓰던 기록 불러오기'로 간다.
     * 폰 DB를 못 열면(처음 설치 등) 적을 사람도 없으므로 넘어간다.
     */
    private fun markLost(revoked: Boolean) {
        runCatching {
            val d = DanaDb.get(context)
            val lost = TokenLoss.markLost(
                d.metaGet(LocalStore.META_ME),
                revoked,
                d.metaGet(LocalStore.META_LOST)
            )
            if (lost != null) d.metaPut(LocalStore.META_LOST, lost)
        }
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

    /** 풀린 폰의 마지막 올리기: 새 열쇠가 아니라 옛 열쇠로. 401이어도 새 기기를 받지 않는다 */
    fun handover(oldToken: String, body: String): Result = send("POST", "/v1/devices/handover", body, oldToken)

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

        /** 서버가 푼 폰(새 폰으로 옮김 · 운영자 해제 · 모두 지우기) */
        const val REVOKED = "DEV0003"
    }
}
