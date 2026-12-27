package com.yoonmaru.dana.account

import android.app.Activity
import android.content.Context
import android.util.Base64
import android.util.Log
import com.kakao.sdk.auth.model.OAuthToken
import com.kakao.sdk.auth.model.Prompt
import com.kakao.sdk.common.KakaoSdk
import com.kakao.sdk.common.model.AuthError
import com.kakao.sdk.common.model.AuthErrorCause
import com.kakao.sdk.common.model.ClientError
import com.kakao.sdk.common.model.ClientErrorCause
import com.kakao.sdk.user.UserApiClient
import com.yoonmaru.dana.BuildConfig
import kotlin.coroutines.resume
import kotlinx.coroutines.suspendCancellableCoroutine
import org.json.JSONObject

/**
 * 카카오 로그인(요구사항 FR-PLT-020 · 명세 v4.56). 카카오톡이 있으면 카카오톡에서, 없으면 카카오계정 화면에서 확인하고
 * ID 토큰만 화면에 넘긴다. 화면은 그 토큰을 본문으로 서버(/v1/identity/…)에 보내고, 서버가 직접 검증한다.
 * 별명 · 사진 · 이메일 · 친구 목록은 요청하지 않는다(카카오 콘솔의 동의항목도 모두 꺼 둠).
 * 카카오 SDK가 자기 저장소(암호화)에 두는 토큰은 연결을 끊을 때(unlink)만 쓴다.
 *
 * 앱 키는 빌드 때 CI Secret에서 온다. 비어 있으면 'not_ready'이고 화면은 카카오 버튼을 숨긴다.
 */
class KakaoAccount(private val activity: Activity) {
    private val api by lazy {
        KakaoSdk.init(activity.applicationContext, BuildConfig.KAKAO_NATIVE_KEY)
        UserApiClient.instance
    }

    suspend fun signIn(nonce: String?): GoogleAccount.Result {
        if (!ready()) return GoogleAccount.Result(null, GoogleAccount.NOT_READY)
        if (api.isKakaoTalkLoginAvailable(activity)) {
            val (token, error) = ask { api.loginWithKakaoTalk(activity, nonce = nonce, callback = it) }
            note("talk", token, error)
            // 카카오톡에 로그인하지 않은 폰처럼 닫은 것이 아닌 실패는 카카오계정 화면으로 한 번 더
            if (token != null || closed(error)) return result(token, error)
        }
        val (token, error) = ask { api.loginWithKakaoAccount(activity, nonce = nonce, callback = it) }
        note("web", token, error)
        return result(token, error)
    }

    /**
     * 다른 폰의 기록을 이어 쓰기 전에 비밀번호를 다시 확인(FR-PLT-020). 카카오톡 로그인은 다시 묻지 않으므로
     * 늘 카카오계정 창에서, 이미 로그인돼 있어도 로그인 화면을 보이게 한다. 서버가 토큰의 인증한 때(auth_time)를 본다
     */
    suspend fun reauth(nonce: String?): GoogleAccount.Result {
        if (!ready()) return GoogleAccount.Result(null, GoogleAccount.NOT_READY)
        val (token, error) =
            ask {
                api.loginWithKakaoAccount(activity, prompts = listOf(Prompt.LOGIN), nonce = nonce, callback = it)
            }
        note("reauth", token, error)
        token?.idToken?.let { Log.i("DanaKakao", "reauth: 인증한 지 ${ageOf(it)}초") }
        return result(token, error)
    }

    /** 인증한 때부터 지금까지(초). 로그에는 이 숫자만 남긴다(토큰 · 계정 정보 없음) */
    private fun ageOf(idToken: String): Long? = runCatching {
        val body = String(Base64.decode(idToken.split(".")[1], Base64.URL_SAFE))
        System.currentTimeMillis() / 1000 - JSONObject(body).getLong("auth_time")
    }.getOrNull()

    /** 연결 끊기(X7gk): 카카오 쪽 연결도 끊는다. 토큰이 지나 못 끊어도 다나 쪽은 이미 끊겼으므로 그대로 끝낸다 */
    suspend fun unlink() {
        if (!ready()) return
        suspendCancellableCoroutine { c -> api.unlink { if (c.isActive) c.resume(Unit) } }
    }

    private suspend fun ask(open: ((OAuthToken?, Throwable?) -> Unit) -> Unit): Pair<OAuthToken?, Throwable?> =
        suspendCancellableCoroutine { c ->
            open { token, error -> if (c.isActive) c.resume(token to error) }
        }

    private fun result(token: OAuthToken?, error: Throwable?): GoogleAccount.Result {
        val id = token?.idToken
        return when {
            id != null -> GoogleAccount.Result(id, null)
            closed(error) -> GoogleAccount.Result(null, GoogleAccount.CANCEL)
            else -> GoogleAccount.Result(null, GoogleAccount.ERROR)
        }
    }

    /**
     * 왜 안 됐는지 로그에 남긴다(D-1226-16). 토큰 · 계정 정보는 쓰지 않고, 카카오 글에 앱 키가 섞이면 가린다.
     * 예: 키 해시가 카카오 콘솔과 다르면 AuthError Misconfigured, OpenID가 꺼져 있으면 no id token
     */
    private fun note(way: String, token: OAuthToken?, error: Throwable?) {
        val why =
            when {
                error is AuthError -> "AuthError ${error.statusCode} ${error.reason} ${error.response.errorDescription}"
                error is ClientError -> "ClientError ${error.reason}"
                error != null -> error.javaClass.simpleName
                token?.idToken == null -> "no id token"
                else -> return
            }
        Log.w("DanaKakao", "$way: " + why.replace(BuildConfig.KAKAO_NATIVE_KEY, "***"))
    }

    /** 사람이 창을 닫았거나(SDK) 동의 화면에서 취소했다(카카오 서버) */
    private fun closed(error: Throwable?): Boolean =
        (error is ClientError && error.reason == ClientErrorCause.Cancelled) ||
            (error is AuthError && error.reason == AuthErrorCause.AccessDenied)

    companion object {
        fun ready(): Boolean = BuildConfig.KAKAO_NATIVE_KEY.isNotBlank()

        /** 이 폰의 로그인만 지운다(WDR-1). unlink와 달리 카카오 연결은 그대로라 새 폰의 가입이 끊기지 않는다 */
        suspend fun logout(context: Context) {
            if (!ready()) return
            KakaoSdk.init(context.applicationContext, BuildConfig.KAKAO_NATIVE_KEY)
            suspendCancellableCoroutine { c -> UserApiClient.instance.logout { if (c.isActive) c.resume(Unit) } }
        }
    }
}
