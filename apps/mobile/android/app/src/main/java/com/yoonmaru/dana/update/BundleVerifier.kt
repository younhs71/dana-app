package com.yoonmaru.dana.update

import java.io.File
import java.io.IOException
import java.security.KeyFactory
import java.security.MessageDigest
import java.security.PublicKey
import java.security.Signature
import java.security.spec.X509EncodedKeySpec
import java.util.Base64
import java.util.zip.ZipInputStream

/**
 * 화면 묶음 확인과 풀기(안드로이드에 기대지 않는 부분, JVM 단위 시험 대상).
 * 서명 내용은 서버(dana/bundles.py message)·CI(scripts/web_bundle.py)와 같다.
 */
object BundleVerifier {
    const val MAX_BYTES = 10_000_000
    private const val MAX_FILES = 600
    private const val MAX_UNZIPPED = 40_000_000L

    fun message(version: Int, sha256: String, minBridge: Int): ByteArray =
        "dana-web:$version:$sha256:$minBridge".toByteArray()

    fun publicKey(b64: String): PublicKey? = runCatching {
        KeyFactory.getInstance("Ed25519").generatePublic(X509EncodedKeySpec(Base64.getDecoder().decode(b64)))
    }.getOrNull()

    fun sha256Hex(data: ByteArray): String =
        MessageDigest.getInstance("SHA-256").digest(data).joinToString("") { "%02x".format(it) }

    /** SHA-256 일치 + Ed25519 서명 확인. 둘 다 맞아야 쓴다 */
    fun verify(
        zip: ByteArray,
        version: Int,
        sha256: String,
        minBridge: Int,
        signatureB64: String,
        key: PublicKey,
    ): Boolean {
        if (sha256Hex(zip) != sha256) return false
        return runCatching {
            Signature.getInstance("Ed25519").run {
                initVerify(key)
                update(message(version, sha256, minBridge))
                verify(Base64.getDecoder().decode(signatureB64))
            }
        }.getOrDefault(false)
    }

    /** 경로 탈출(../)·너무 많은 파일·너무 큰 내용을 거부하며 푼다. index.html이 없으면 실패 */
    fun unzip(zip: ByteArray, dir: File) {
        dir.deleteRecursively()
        dir.mkdirs()
        val base = dir.canonicalPath + File.separator
        var files = 0
        var total = 0L
        ZipInputStream(zip.inputStream()).use { z ->
            while (true) {
                val e = z.nextEntry ?: break
                val out = File(dir, e.name)
                if (!out.canonicalPath.startsWith(base)) throw IOException("bad path")
                if (e.isDirectory) {
                    out.mkdirs()
                    continue
                }
                if (++files > MAX_FILES) throw IOException("too many files")
                out.parentFile?.mkdirs()
                out.outputStream().use { o ->
                    val buf = ByteArray(64 * 1024)
                    while (true) {
                        val n = z.read(buf)
                        if (n < 0) break
                        total += n
                        if (total > MAX_UNZIPPED) throw IOException("too big")
                        o.write(buf, 0, n)
                    }
                }
            }
        }
        if (!File(dir, "index.html").isFile) throw IOException("no index.html")
    }
}
