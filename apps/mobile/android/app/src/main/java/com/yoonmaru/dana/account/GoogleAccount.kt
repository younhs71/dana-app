package com.yoonmaru.dana.account

import android.app.Activity
import android.content.Context
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.NoCredentialException
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.yoonmaru.dana.BuildConfig

/**
 * Google 계정 고르기(IDN-2 AND-IDN-01 · 02, 설계 v4.1 5.4). 안드로이드 Credential Manager로 계정을 고르고
 * Google ID 토큰만 받아 화면에 넘긴다. 화면은 그 토큰을 본문으로 서버(/v1/identity/…)에 보내고, 서버가 직접 검증한다
 * (Firebase Auth 없음). 토큰은 저장하지 않는다.
 *
 * serverClientId = 웹 클라이언트 ID(공개 값, 서버 DANA_GOOGLE_CLIENT_IDS와 같은 값). 비어 있으면 'not_ready'.
 * 안드로이드 클라이언트(패키지 + 서명 SHA-1)는 Google 콘솔에만 있고 코드에는 없다 — 서명이 다르면 'error'.
 */
class GoogleAccount(private val activity: Activity) {
    data class Result(val idToken: String?, val reason: String?)

    private val manager = CredentialManager.create(activity)

    /** '+ Google 계정으로 로그인' 버튼: 폰의 모든 Google 계정 중에서 고르는 창(계정 추가 포함) */
    suspend fun signIn(nonce: String?): Result {
        val id = clientId() ?: return Result(null, NOT_READY)
        val option = GetSignInWithGoogleOption.Builder(id).apply { nonce?.let { setNonce(it) } }.build()
        return get(GetCredentialRequest.Builder().addCredentialOption(option).build())
    }

    /**
     * 전에 이 앱에 허락한 계정만, 하나뿐이면 묻지 않고(자동 선택). 허락한 계정이 없으면 창 없이 'none'.
     * 둘 이상이거나 자동 선택이 꺼져 있으면(로그아웃 직후 등) 아래 시트가 한 번 뜰 수 있다.
     */
    suspend fun silent(nonce: String?): Result {
        val id = clientId() ?: return Result(null, NOT_READY)
        val option = GetGoogleIdOption.Builder()
            .setServerClientId(id)
            .setFilterByAuthorizedAccounts(true)
            .setAutoSelectEnabled(true)
            .apply { nonce?.let { setNonce(it) } }
            .build()
        return get(GetCredentialRequest.Builder().addCredentialOption(option).build())
    }

    /** 연결 끊기(X7g) 뒤: 다음 '조용히 확인'이 저절로 같은 계정을 고르지 않게 */
    suspend fun signOut() = forget(activity)

    private suspend fun get(request: GetCredentialRequest): Result = try {
        val c = manager.getCredential(activity, request).credential
        if (c is CustomCredential && c.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) {
            Result(GoogleIdTokenCredential.createFrom(c.data).idToken, null)
        } else {
            Result(null, ERROR)
        }
    } catch (e: GetCredentialCancellationException) {
        Result(null, CANCEL)
    } catch (e: NoCredentialException) {
        Result(null, NONE)
    } catch (e: GetCredentialException) {
        Result(null, ERROR)
    }

    private fun clientId(): String? = BuildConfig.GOOGLE_CLIENT_ID.takeIf { it.isNotBlank() }

    companion object {
        /** 화면이 고를 수 있는 까닭(문구는 화면이 정한다) */
        const val NOT_READY = "not_ready"
        const val CANCEL = "cancel"
        const val NONE = "none"
        const val ERROR = "error"

        fun ready(): Boolean = BuildConfig.GOOGLE_CLIENT_ID.isNotBlank()

        /** 화면 없이도 부른다(이전 폰 비우기) */
        suspend fun forget(context: Context) {
            CredentialManager.create(context).clearCredentialState(ClearCredentialStateRequest())
        }
    }
}
