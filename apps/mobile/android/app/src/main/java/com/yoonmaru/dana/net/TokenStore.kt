package com.yoonmaru.dana.net

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * 기기 토큰 보관. Android Keystore의 AES 키로 암호화해 앱 전용 설정에 둔다.
 * 토큰은 이 클래스와 HttpGateway 밖으로 나가지 않는다(화면에 전달하지 않음).
 */
class TokenStore(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences("dana_device", Context.MODE_PRIVATE)

    fun get(): String? = open(KEY)

    /** 풀리기 전 열쇠(WDR-1): 안 보낸 기록을 마지막으로 올릴 때까지만 둔다. 새 열쇠가 덮어쓰지 않게 자리가 따로다 */
    fun old(): String? = open(OLD)

    fun keepOld() = prefs.edit().putString(OLD, prefs.getString(KEY, null)).apply()

    fun clearOld() = prefs.edit().remove(OLD).apply()

    private fun open(slot: String): String? {
        val enc = prefs.getString(slot, null) ?: return null
        return runCatching {
            val raw = Base64.decode(enc, Base64.NO_WRAP)
            val iv = raw.copyOfRange(0, 12)
            val c = Cipher.getInstance(TRANSFORM)
            c.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, iv))
            String(c.doFinal(raw, 12, raw.size - 12))
        }.getOrNull()
    }

    fun put(token: String) {
        val c = Cipher.getInstance(TRANSFORM)
        c.init(Cipher.ENCRYPT_MODE, key())
        val out = c.iv + c.doFinal(token.toByteArray())
        prefs.edit().putString(KEY, Base64.encodeToString(out, Base64.NO_WRAP)).apply()
    }

    fun clear() = prefs.edit().remove(KEY).apply()

    private fun key(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(ALIAS, null) as? SecretKey)?.let { return it }
        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        gen.init(
            KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .build()
        )
        return gen.generateKey()
    }

    private companion object {
        const val KEY = "device_token"
        const val OLD = "device_token_old"
        const val ALIAS = "dana_device_token_key"
        const val TRANSFORM = "AES/GCM/NoPadding"
    }
}
