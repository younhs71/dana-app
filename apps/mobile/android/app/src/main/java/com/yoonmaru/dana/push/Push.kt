package com.yoonmaru.dana.push

import android.content.Context
import android.os.SystemClock
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.messaging.FirebaseMessaging
import com.yoonmaru.dana.BuildConfig
import com.yoonmaru.dana.db.DanaDb
import com.yoonmaru.dana.net.NativeHttp
import com.yoonmaru.dana.net.TokenStore
import com.yoonmaru.dana.sync.LocalStore
import com.yoonmaru.dana.sync.MoveState
import org.json.JSONObject

/**
 * 푸시(FCM). 서버는 '소식 있음' 신호만 보낸다(내용 없음, 아키텍처 나-7).
 * Firebase 설정값은 빌드 때 환경 변수로 넣는다(google-services.json을 저장소에 두지 않음). 없으면 푸시 없이 동작.
 */
object Push {
    fun enabled(): Boolean = BuildConfig.FCM_APP_ID.isNotEmpty() && BuildConfig.FCM_PROJECT_ID.isNotEmpty()

    fun init(context: Context): Boolean {
        if (!enabled()) return false
        if (FirebaseApp.getApps(context).isEmpty()) {
            val options = FirebaseOptions.Builder()
                .setApplicationId(BuildConfig.FCM_APP_ID)
                .setProjectId(BuildConfig.FCM_PROJECT_ID)
                .setApiKey(BuildConfig.FCM_API_KEY)
                .setGcmSenderId(BuildConfig.FCM_SENDER_ID)
                .build()
            FirebaseApp.initializeApp(context, options)
        }
        return true
    }

    /** 사람이 정해진 뒤(동기화가 된 뒤) 부른다. 토큰은 서버가 사람 키로 암호화해 둔다 */
    fun register(context: Context) {
        if (!init(context)) return
        val app = context.applicationContext
        FirebaseMessaging.getInstance().token.addOnSuccessListener { token ->
            Thread { send(app, token) }.start()
        }
    }

    /**
     * 화면이 부른 동기화가 끝난 뒤(D-1226-17). 초대 수락 · 가입 · 불러오기로 이 폰의 사람이나 기기 열쇠가 막 정해졌으면
     * 앱을 다시 열 때까지 기다리지 않고 바로 등록한다. 서버는 토큰을 사람 키로 암호화해 두므로 사람이 바뀌어도 다시 보낸다
     */
    fun registerIfChanged(context: Context, me: String?) {
        val who = who(context, me)
        val now = SystemClock.elapsedRealtime()
        synchronized(this) {
            if (!PushRules.due(sentFor, who, triedAt, now)) return
            triedAt = now
        }
        register(context)
    }

    fun send(context: Context, token: String) {
        runCatching {
            // 옮기는 중인 새 폰은 아직 이 사람의 폰이 아니다. 마친 뒤 동기화가 다시 부른다
            if (MoveState.moving(DanaDb.get(context))) return
            val who = who(context, DanaDb.get(context).metaGet(LocalStore.META_ME))
            val r = NativeHttp(context).authed("POST", "/v1/devices/push", JSONObject().put("token", token).toString())
            // 보내는 사이 사람이 바뀌었으면 앞사람 이름으로 남아 다음 동기화 때 다시 보낸다
            if (r.status in 200..299) sentFor = who
        }
    }

    /** 누구의 어느 기기로 등록했나(앱이 켜져 있는 동안만 기억, 열쇠 자체는 들고 있지 않음) */
    @Volatile
    private var sentFor: String? = null
    private var triedAt: Long? = null

    private fun who(context: Context, me: String?): String? = me?.let { "$it|${TokenStore(context).get()?.hashCode()}" }
}

/** 푸시 등록 판단(순수, JVM 시험 대상) */
object PushRules {
    /** 등록이 안 됐을 때 다시 해 보는 사이(동기화마다 두드리지 않게) */
    const val RETRY_MS = 30_000L

    /** [who] 이 폰의 사람 · 기기(없으면 아직 등록할 수 없음), [sentFor] 마지막으로 등록된 값, [triedAt] 마지막 시도 */
    fun due(sentFor: String?, who: String?, triedAt: Long?, now: Long): Boolean =
        who != null && who != sentFor && (triedAt == null || now - triedAt !in 0 until RETRY_MS)
}
