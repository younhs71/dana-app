package com.yoonmaru.dana.push

import android.content.Context
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.messaging.FirebaseMessaging
import com.yoonmaru.dana.BuildConfig
import com.yoonmaru.dana.net.NativeHttp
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

    fun send(context: Context, token: String) {
        runCatching {
            NativeHttp(context).authed("POST", "/v1/devices/push", JSONObject().put("token", token).toString())
        }
    }
}
