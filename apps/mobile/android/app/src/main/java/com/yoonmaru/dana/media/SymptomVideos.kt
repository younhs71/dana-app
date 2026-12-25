package com.yoonmaru.dana.media

import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.Environment
import android.provider.MediaStore
import com.yoonmaru.dana.db.DanaDb
import java.io.File
import org.json.JSONObject

/**
 * 아픈 곳 동영상(FR-SYE-006, 희성님 12/25): 서버에 올리지 않고 이 폰의 갤러리 '다나' 앨범에만 둔다.
 * 어느 기록의 영상인지는 폰 DB local_meta에만(`media.v.<기록 id>`). 갤러리에서 지워졌으면 here = false.
 * 앱이 넣은 것만 읽고 지우므로 사진첩 권한을 받지 않는다.
 */
object SymptomVideos {
    const val PREFIX = "media.v."
    private val ALBUM = "${Environment.DIRECTORY_MOVIES}/다나"
    private val ALL: Uri = MediaStore.Video.Media.EXTERNAL_CONTENT_URI

    /** 고르는 중(아직 기록하지 않은) 영상 한 개 */
    fun draft(context: Context) = File(context.cacheDir, "symptom_video.mp4")

    fun raw(context: Context) = File(context.cacheDir, "symptom_video_raw.mp4")

    fun dropDraft(context: Context) {
        draft(context).delete()
        raw(context).delete()
    }

    /** 기록하기를 누르면 앨범으로 옮긴다 */
    fun keep(context: Context, db: DanaDb, recordId: String): JSONObject {
        val file = draft(context)
        check(file.length() > 0) { "영상이 없어요" }
        val ms = VideoShrinker.info(file)?.ms ?: 0L
        val cr = context.contentResolver
        val values = ContentValues().apply {
            put(MediaStore.Video.Media.DISPLAY_NAME, "dana_${System.currentTimeMillis()}.mp4")
            put(MediaStore.Video.Media.MIME_TYPE, "video/mp4")
            put(MediaStore.Video.Media.RELATIVE_PATH, ALBUM)
            put(MediaStore.Video.Media.IS_PENDING, 1)
        }
        val uri = checkNotNull(cr.insert(ALL, values)) { "갤러리에 넣지 못했어요" }
        try {
            checkNotNull(cr.openOutputStream(uri)).use { out -> file.inputStream().use { it.copyTo(out) } }
            cr.update(uri, ContentValues().apply { put(MediaStore.Video.Media.IS_PENDING, 0) }, null, null)
        } catch (e: Exception) {
            cr.delete(uri, null, null)
            throw e
        }
        val row = JSONObject().put("uri", uri.toString()).put("ms", ms).put("bytes", file.length())
        db.metaPut(PREFIX + recordId, row.toString())
        dropDraft(context)
        return row
    }

    fun uriOf(db: DanaDb, recordId: String): Uri? =
        db.metaGet(PREFIX + recordId)?.let { Uri.parse(JSONObject(it).getString("uri")) }

    /** 갤러리에서 지웠거나 휴지통에 있으면 false */
    fun here(context: Context, uri: Uri): Boolean = runCatching {
        context.contentResolver.query(uri, arrayOf(MediaStore.Video.Media._ID), null, null, null)
            ?.use { it.moveToFirst() } == true
    }.getOrDefault(false)

    fun list(context: Context, db: DanaDb): List<JSONObject> = db.metaKeys(PREFIX).mapNotNull { key ->
        val row = db.metaGet(key)?.let { JSONObject(it) } ?: return@mapNotNull null
        JSONObject()
            .put("recordId", key.removePrefix(PREFIX))
            .put("ms", row.optLong("ms"))
            .put("bytes", row.optLong("bytes"))
            .put("here", here(context, Uri.parse(row.getString("uri"))))
    }

    /** 영상만 지운다(기록은 남음) */
    fun delete(context: Context, db: DanaDb, recordId: String) {
        val uri = uriOf(db, recordId) ?: return
        if (here(context, uri)) check(context.contentResolver.delete(uri, null, null) > 0) { "지우지 못했어요" }
        db.metaDelete(PREFIX + recordId)
    }

    /** '다나' 앨범에 앱이 넣은 영상(기록과 이어지지 않은 것도) */
    private fun album(context: Context): List<Pair<Uri, Long>> {
        val columns = arrayOf(MediaStore.Video.Media._ID, MediaStore.Video.Media.SIZE)
        val where = "${MediaStore.Video.Media.RELATIVE_PATH} = ? AND ${MediaStore.Video.Media.OWNER_PACKAGE_NAME} = ?"
        val out = ArrayList<Pair<Uri, Long>>()
        context.contentResolver.query(ALL, columns, where, arrayOf("$ALBUM/", context.packageName), null)?.use {
            while (it.moveToNext()) out += ContentUris.withAppendedId(ALL, it.getLong(0)) to it.getLong(1)
        }
        return out
    }

    fun stats(context: Context): JSONObject =
        album(context).let { v -> JSONObject().put("count", v.size).put("bytes", v.sumOf { it.second }) }

    fun deleteAll(context: Context, db: DanaDb) {
        album(context).forEach { (uri, _) -> context.contentResolver.delete(uri, null, null) }
        db.metaKeys(PREFIX).forEach { db.metaDelete(it) }
    }
}
