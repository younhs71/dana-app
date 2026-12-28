package com.yoonmaru.dana.sync

import android.app.NotificationManager
import android.content.Context
import android.util.Log
import com.yoonmaru.dana.Knobs
import com.yoonmaru.dana.MainActivity
import com.yoonmaru.dana.account.GoogleAccount
import com.yoonmaru.dana.account.KakaoAccount
import com.yoonmaru.dana.db.DanaDb
import com.yoonmaru.dana.dose.AlarmScheduler
import com.yoonmaru.dana.dose.DoseRinger
import com.yoonmaru.dana.media.SymptomPhotos
import com.yoonmaru.dana.media.SymptomVideos
import com.yoonmaru.dana.net.TokenStore
import com.yoonmaru.dana.ocr.EnvelopeReader
import com.yoonmaru.dana.push.NewsNotifier
import java.io.File
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject

/**
 * 이전 폰 비우기(WDR-1, FR-PLT-027 · D-1226-58, 명세 v4.106 '이전 폰에서 지우는 것').
 *
 * 1) 적기(mark): 서버가 이 폰을 풀었다고 하면(DEV0003) 까닭과 '비우는 중'을 먼저 적는다. 꺼졌다 켜져도 여기서 이어진다.
 * 2) 비우기(run): 약 알람 · 떠 있는 알림부터 끄고 폰 사본을 지운다. 인터넷이 없어도 된다. 안 보낸 기록만 남겨 둔다.
 * 3) 마지막 올리기(finish): 남겨 둔 기록을 옛 기기 열쇠로 올린다. 못 올리면 며칠(handover_retry_days) 다시 해 보고 지운다.
 *
 * 상태는 폰 DB가 아니라 따로 둔다(비우는 대상이 폰 DB라서). 기록 내용 · 이름은 적지 않는다.
 */
object PhoneWipe {
    private const val PREFS = "dana_release"
    private const val STATE = "state"
    private const val DAY_MS = 86_400_000L
    private const val WIPE = "wipe"
    private const val UPLOAD = "upload"
    private const val DONE = "done"
    private const val ACCOUNT_WAIT_MS = 5_000L

    private fun prefs(context: Context) = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    private fun read(context: Context): JSONObject? =
        prefs(context).getString(STATE, null)?.let { runCatching { JSONObject(it) }.getOrNull() }

    /** 도중에 꺼져도 남도록 바로 디스크에 */
    private fun write(context: Context, state: JSONObject?) {
        prefs(context).edit().putString(STATE, state?.toString()).commit()
    }

    private fun phase(context: Context) = read(context)?.optString("phase")

    /** 비우다 만 폰: 끝날 때까지 예전 기록을 보이지 않는다 */
    fun wiping(context: Context): Boolean = phase(context) == WIPE

    /** 아직 못 올린 기록이 남아 새벽마다 다시 해 볼 폰 */
    fun uploading(context: Context): Boolean = phase(context) == UPLOAD

    /**
     * 새 기기를 받기 직전(NativeHttp의 잠금 안). [body] = 서버의 DEV0003 답.
     * 이 폰에 사람이 있었을 때만 적는다. 열쇠를 잃은 폰(분실 표시)의 사본은 이 열쇠의 사람 것이 아니라 건드리지 않는다.
     * 옛 열쇠는 올릴 것이 있는 동안만 따로 둔다.
     */
    @Synchronized
    fun mark(context: Context, body: String) {
        if (wiping(context)) return
        val d = DanaDb.get(context)
        if (d.metaGet(LocalStore.META_ME) == null || d.metaGet(LocalStore.META_LOST) != null) return
        val upload = ReleaseRules.mayUpload(body)
        val tokens = TokenStore(context)
        if (upload) tokens.keepOld() else tokens.clearOld()
        write(
            context,
            JSONObject()
                .put("phase", WIPE)
                .put("why", ReleaseRules.why(body))
                .put("upload", upload)
                .put("until", System.currentTimeMillis() + Knobs.load(d).handoverRetryDays * DAY_MS)
                .put("accounts", true)
        )
    }

    /** 비우기. 여러 번 불러도 같다. 약 알람부터 끈다 — 뒤가 실패해도 이 폰에서 약 알람이 울리지 않게 */
    @Synchronized
    fun run(context: Context) {
        val state = read(context)?.takeIf { it.optString("phase") == WIPE } ?: return
        val app = context.applicationContext
        val d = DanaDb.get(app)
        val upload = state.optBoolean("upload")
        AlarmScheduler.stopAll(app)
        runCatching { DoseRinger.stop(app, "released") }
        app.getSystemService(NotificationManager::class.java).cancelAll()
        // 사람 표시가 없으면 앞서 비운 것(남겨 둔 기록을 다시 건드리지 않는다)
        if (d.metaGet(LocalStore.META_ME) != null) d.release(upload)
        runCatching { dropFiles(app) }
        if (upload) AlarmScheduler.armKeep(app)
        write(app, state.put("phase", if (upload) UPLOAD else DONE))
        val reason = state.optJSONObject("why")?.optString("reason")
        if (!MainActivity.front && !ReleaseRules.neverRang(reason)) NewsNotifier.released(app, reason)
        // 앱을 보고 있으면 화면이 바로 가리게(1분마다 받기를 기다리지 않음)
        MainActivity.tell("danaReleased")
        Log.i("DanaRelease", "이 폰을 비움(올릴 기록 ${if (upload) d.handoverCount() else 0}줄)")
    }

    /**
     * 사람이 누른 기록을 적는 동안 비우기가 끼어들지 않게 한다. 비우기 전에 적힌 것은 안 보낸 기록으로 남아 마지막으로 올라간다.
     * 새 폰으로 옮겨 이미 비운 폰이면 적지 않고 실패로 돌려준다 — 말없이 버리거나 빈 폰에 앞 사람의 기록을 남기지 않는다.
     */
    @Synchronized
    fun whileOurs(context: Context, work: () -> Unit) {
        val gone = DanaDb.get(context).metaGet(LocalStore.META_ME) == null
        check(!ReleaseRules.tooLate(gone, why(context)?.optString("reason"))) { "released" }
        work()
    }

    /** 공유 · 사진 읽기에 쓰던 임시 파일. 갤러리의 다나 앨범은 사람이 까닭 화면에서 고른다 */
    private fun dropFiles(app: Context) {
        File(app.cacheDir, "share").deleteRecursively()
        SymptomPhotos.shot(app).delete()
        SymptomVideos.dropDraft(app)
        EnvelopeReader.photoFile(app).delete()
    }

    /** 비우기에 이어 계정 로그아웃 · 마지막 올리기(뒤 스레드에서만). [send] = 옛 열쇠로 남겨 둔 기록 올리기 */
    fun finish(context: Context, send: (String) -> ReleaseRules.Sent) {
        run(context)
        signOut(context)
        val state = read(context)?.takeIf { it.optString("phase") == UPLOAD } ?: return
        val old = TokenStore(context).old()
        val sent = if (old == null || System.currentTimeMillis() >= state.optLong("until")) {
            ReleaseRules.Sent.REFUSED
        } else {
            send(old)
        }
        if (sent == ReleaseRules.Sent.RETRY) return
        DanaDb.get(context).dropHandover()
        TokenStore(context).clearOld()
        close(context) { it.put("phase", DONE) }
    }

    /**
     * 이 폰의 카카오 · Google 로그인 상태만 지운다. 연결은 끊지 않는다 — 끊으면 새 폰의 가입까지 끊긴다.
     * 이 폰에서 스스로 탈퇴한 때는 화면이 먼저 카카오 연결을 끊으므로, 앱을 보고 있으면 다음 번에 한다.
     */
    private fun signOut(context: Context) {
        val state = read(context) ?: return
        val erased = state.optJSONObject("why")?.optString("reason") == "erase"
        if (!state.optBoolean("accounts") || (erased && MainActivity.front)) return
        // 먼저 적는다: 답하지 않는 계정 앱 때문에 매번 다시 하지 않게
        close(context) { it.put("accounts", false) }
        runBlocking {
            withTimeoutOrNull(ACCOUNT_WAIT_MS) { runCatching { KakaoAccount.logout(context) } }
            withTimeoutOrNull(ACCOUNT_WAIT_MS) { runCatching { GoogleAccount.forget(context) } }
        }
    }

    /** 화면에 넘길 까닭(O00r). 사람이 [확인]을 누를 때까지. 이 폰을 이미 다시 쓰기 시작했으면 지난 일이라 넘기지 않는다 */
    fun why(context: Context): JSONObject? {
        val state = read(context)?.takeIf { !it.optBoolean("seen") } ?: return null
        val inUse = !wiping(context) && DanaDb.get(context).metaGet(LocalStore.META_ME) != null
        return if (inUse) null else state.optJSONObject("why")
    }

    /** 까닭 화면에서 [확인]을 누름 */
    fun seen(context: Context) {
        close(context) { it.put("seen", true) }
        AlbumSent.clear(context)
    }

    /** 고쳐 적고, 까닭도 봤고 남은 일도 없으면 표시를 지운다 */
    @Synchronized
    private fun close(context: Context, change: (JSONObject) -> JSONObject) {
        val next = change(read(context) ?: return)
        val left = next.optString("phase") != DONE || next.optBoolean("accounts") || !next.optBoolean("seen")
        write(context, if (left) next else null)
    }
}

/** 다나 앨범을 공유 창에서 어디로든 보낸 적이 있는가(O00rs를 띄울지). 받는 쪽이 다 받았는지는 알 수 없다 */
object AlbumSent {
    private const val PREFS = "dana_album"
    private const val SENT = "sent"

    private fun prefs(context: Context) = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun get(context: Context): Boolean = prefs(context).getBoolean(SENT, false)

    fun put(context: Context) = prefs(context).edit().putBoolean(SENT, true).apply()

    fun clear(context: Context) = prefs(context).edit().clear().apply()
}
