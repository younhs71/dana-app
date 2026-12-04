package com.yoonmaru.dana

import com.yoonmaru.dana.bridge.Bridge
import com.yoonmaru.dana.net.PathGuard
import com.yoonmaru.dana.update.BundleVerifier
import java.io.ByteArrayOutputStream
import java.io.File
import java.nio.file.Files
import java.security.KeyPairGenerator
import java.security.Signature
import java.util.Base64
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

class PureLogicTest {
    @Test
    fun pathGuard_allowsOnlyV1RelativePaths() {
        assertTrue(PathGuard.allowed("/v1/me"))
        assertTrue(PathGuard.allowed("/v1/sync/pull?cursor=12&limit=50"))
        val rejected = listOf(
            "https://evil.example/v1/me",
            "//evil/v1",
            "/internal/app/policy",
            "/v1/../internal",
            "/v1/%2e%2e/x",
            "/v1//me",
            "/v2/me",
        )
        for (p in rejected) {
            assertFalse(p, PathGuard.allowed(p))
        }
        assertFalse(PathGuard.allowedMethod("TRACE"))
    }

    @Test
    fun header_format() {
        assertEquals("n7.w3.b${Bridge.LEVEL}", Bridge.header(7, 3))
    }

    private fun zipOf(vararg entries: Pair<String, String>): ByteArray {
        val bos = ByteArrayOutputStream()
        ZipOutputStream(bos).use { z ->
            for ((name, text) in entries) {
                z.putNextEntry(ZipEntry(name))
                z.write(text.toByteArray())
                z.closeEntry()
            }
        }
        return bos.toByteArray()
    }

    @Test
    fun verify_acceptsGoodSignature_rejectsTampering() {
        val kp = KeyPairGenerator.getInstance("Ed25519").generateKeyPair()
        val zip = zipOf("index.html" to "<html></html>")
        val sha = BundleVerifier.sha256Hex(zip)
        val sig = Signature.getInstance("Ed25519").run {
            initSign(kp.private)
            update(BundleVerifier.message(4, sha, 1))
            Base64.getEncoder().encodeToString(sign())
        }
        val pub = BundleVerifier.publicKey(Base64.getEncoder().encodeToString(kp.public.encoded))!!
        assertTrue(BundleVerifier.verify(zip, 4, sha, 1, sig, pub))
        assertFalse(BundleVerifier.verify(zip, 5, sha, 1, sig, pub)) // 판 바꿔치기
        assertFalse(BundleVerifier.verify(zip, 4, sha, 0, sig, pub)) // 필요 브리지 판 낮추기
        assertFalse(BundleVerifier.verify(zip + 1, 4, sha, 1, sig, pub)) // 내용 변조
    }

    @Test
    fun unzip_rejectsPathEscape_andRequiresIndex() {
        val dir = Files.createTempDirectory("dana").toFile()
        try {
            BundleVerifier.unzip(zipOf("../evil.txt" to "x", "index.html" to "i"), File(dir, "a"))
            fail("path escape not rejected")
        } catch (e: java.io.IOException) {
            // 기대함
        }
        try {
            BundleVerifier.unzip(zipOf("app.js" to "x"), File(dir, "b"))
            fail("missing index not rejected")
        } catch (e: java.io.IOException) {
            // 기대함
        }
        BundleVerifier.unzip(zipOf("index.html" to "i", "assets/app.js" to "x"), File(dir, "c"))
        assertTrue(File(dir, "c/assets/app.js").isFile)
        dir.deleteRecursively()
    }
}
