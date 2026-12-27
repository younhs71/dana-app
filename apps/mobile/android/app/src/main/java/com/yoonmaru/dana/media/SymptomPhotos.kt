package com.yoonmaru.dana.media

import android.content.Context
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.net.Uri
import android.util.Base64
import com.yoonmaru.dana.db.DanaDb
import java.io.ByteArrayOutputStream
import java.io.File
import org.json.JSONObject

/**
 * 아픈 곳 사진(FR-SYE-006, 희성님 12/25 21:37): 서버에 올리지 않고 이 폰의 '다나' 앨범에만 둔다.
 * 어느 기록의 사진인지는 폰 DB local_meta에만(`media.p.<사진 id>`).
 */
object SymptomPhotos {
    const val PREFIX = "media.p."
    private const val LONG_SIDE = 1600
    private const val QUALITY = 85

    /** 폰 카메라가 찍어 두는 임시 자리 */
    fun shot(context: Context) = File(context.cacheDir, "symptom_photo.jpg")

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
        bitmap.compress(Bitmap.CompressFormat.JPEG, QUALITY, out)
        bitmap.recycle()
        return Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
    }

    /** 기록하기를 누르면 앨범에 넣는다 */
    fun keep(context: Context, db: DanaDb, id: String, recordId: String, jpeg: String) {
        val bytes = Base64.decode(jpeg, Base64.NO_WRAP)
        val uri = Album.put(context, Album.IMAGES, "image/jpeg") { it.write(bytes) }
        db.metaPut(PREFIX + id, JSONObject().put("recordId", recordId).put("uri", uri.toString()).toString())
    }

    private fun row(db: DanaDb, id: String) = db.metaGet(PREFIX + id)?.let { JSONObject(it) }

    private fun uri(row: JSONObject): Uri = Uri.parse(row.getString("uri"))

    fun list(context: Context, db: DanaDb): List<JSONObject> = db.metaKeys(PREFIX).mapNotNull { key ->
        val row = db.metaGet(key)?.let { JSONObject(it) } ?: return@mapNotNull null
        JSONObject()
            .put("id", key.removePrefix(PREFIX))
            .put("recordId", row.getString("recordId"))
            .put("here", Album.here(context, uri(row)))
    }

    /** 갤러리에서 이미 지웠으면 null */
    fun get(context: Context, db: DanaDb, id: String): String? =
        row(db, id)?.let { uri(it) }?.takeIf { Album.here(context, it) }?.let { jpeg(context, it) }

    /** 이 기록의 사진 가운데 갤러리에 있는 것 */
    fun urisOf(context: Context, db: DanaDb, recordId: String): List<Uri> = db.metaKeys(PREFIX)
        .mapNotNull { key -> db.metaGet(key)?.let { JSONObject(it) } }
        .filter { it.getString("recordId") == recordId }
        .map { uri(it) }
        .filter { Album.here(context, it) }

    /** 사진만 지운다(기록은 남음) */
    fun delete(context: Context, db: DanaDb, id: String) {
        val row = row(db, id) ?: return
        Album.delete(context, uri(row))
        db.metaDelete(PREFIX + id)
    }
}
