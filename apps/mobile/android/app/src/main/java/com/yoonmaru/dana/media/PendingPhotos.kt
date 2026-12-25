package com.yoonmaru.dana.media

import android.content.Context
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.net.Uri
import android.util.Base64
import com.yoonmaru.dana.db.DanaDb
import java.io.ByteArrayOutputStream
import org.json.JSONObject

/**
 * 아픈 곳 사진(FR-SYE-006) 가운데 아직 서버에 올리지 않은 것(인터넷 없음 · 새 동의 문구 전).
 * 암호화된 폰 DB local_meta에 두고, 화면이 올린 뒤 지운다. 갤러리에는 넣지 않는다.
 */
object PendingPhotos {
    private const val INFO = "media.p."
    private const val DATA = "media.d."
    private const val LONG_SIDE = 1600

    /** 폰 DB 한 칸을 한 번에 읽을 수 있는 크기(약 2MB) 안에 base64가 들어가게 */
    private const val MAX_BYTES = 1024 * 1024
    private val QUALITY = listOf(82, 70, 55, 40)

    /** 돌림을 바로잡고 긴 변 1600 JPEG로. 다시 그리므로 찍은 곳 같은 사진 속 정보는 남지 않는다 */
    fun jpeg(context: Context, uri: Uri): String {
        val source = ImageDecoder.createSource(context.contentResolver, uri)
        val bitmap = ImageDecoder.decodeBitmap(source) { d, info, _ ->
            d.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
            val long = maxOf(info.size.width, info.size.height)
            if (long > LONG_SIDE) {
                d.setTargetSize(
                    maxOf(1, info.size.width * LONG_SIDE / long),
                    maxOf(1, info.size.height * LONG_SIDE / long)
                )
            }
        }
        val out = ByteArrayOutputStream()
        for (q in QUALITY) {
            out.reset()
            bitmap.compress(Bitmap.CompressFormat.JPEG, q, out)
            if (out.size() <= MAX_BYTES) break
        }
        bitmap.recycle()
        check(out.size() in 1..MAX_BYTES) { "사진이 너무 커요" }
        return Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
    }

    fun keep(db: DanaDb, id: String, recordId: String, personId: String, jpeg: String) {
        db.metaPut(DATA + id, jpeg)
        db.metaPut(INFO + id, JSONObject().put("recordId", recordId).put("personId", personId).toString())
    }

    fun list(db: DanaDb): List<JSONObject> = db.metaKeys(INFO).mapNotNull { key ->
        db.metaGet(key)?.let { JSONObject(it).put("id", key.removePrefix(INFO)) }
    }

    fun get(db: DanaDb, id: String): String? = db.metaGet(DATA + id)

    fun drop(db: DanaDb, id: String) {
        db.metaDelete(INFO + id)
        db.metaDelete(DATA + id)
    }
}
