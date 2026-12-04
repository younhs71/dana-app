package com.yoonmaru.dana.db

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * 폰 DB(SQLCipher) 비밀 문구. 32바이트 난수를 Keystore의 내보낼 수 없는 AES 키로 감싸 앱 전용 설정에 둔다(보안설계서 8장).
 * 문구는 이 클래스와 DanaDb 밖으로 나가지 않는다.
 */
class DbKey(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences("dana_db", Context.MODE_PRIVATE)

    @Synchronized
    fun passphrase(): ByteArray {
        prefs.getString(KEY, null)?.let { enc ->
            val raw = Base64.decode(enc, Base64.NO_WRAP)
            val c = Cipher.getInstance(TRANSFORM)
            c.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, raw.copyOfRange(0, 12)))
            return c.doFinal(raw, 12, raw.size - 12)
        }
        val fresh = ByteArray(32).also { SecureRandom().nextBytes(it) }
        val c = Cipher.getInstance(TRANSFORM)
        c.init(Cipher.ENCRYPT_MODE, key())
        prefs.edit().putString(KEY, Base64.encodeToString(c.iv + c.doFinal(fresh), Base64.NO_WRAP)).commit()
        return fresh
    }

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
        const val KEY = "db_passphrase"
        const val ALIAS = "dana_db_key"
        const val TRANSFORM = "AES/GCM/NoPadding"
    }
}
