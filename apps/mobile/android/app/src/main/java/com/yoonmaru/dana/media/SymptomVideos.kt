package com.yoonmaru.dana.media

import android.content.Context
import android.net.Uri
import com.yoonmaru.dana.db.DanaDb
import java.io.File
import org.json.JSONObject

/**
 * 아픈 곳 동영상(FR-SYE-006, 희성님 12/25): 서버에 올리지 않고 이 폰의 '다나' 앨범에만 둔다.
 * 어느 기록의 영상인지는 폰 DB local_meta에만(`media.v.<기록 id>`). 갤러리에서 지워졌으면 here = false.
 */
object SymptomVideos {
    const val PREFIX = "media.v."

    /** 고르는 중(아직 기록하지 않은) 영상 한 개 */
    fun draft(context: Context) = File(context.cacheDir, "symptom_video.mp4")

    fun raw(context: Context) = File(context.cacheDir, "symptom_video_raw.mp4")

    fun dropDraft(context: Context) {
        draft(context).delete()
        raw(context).delete()
    }

    /** 기록하기를 누르면 앨범으로 옮긴다 */
    fun keep(context: Context, db: DanaDb, recordId: String) {
        val file = draft(context)
        check(file.length() > 0) { "영상이 없어요" }
        val ms = VideoShrinker.info(file)?.ms ?: 0L
        val uri = Album.put(context, Album.VIDEOS, "video/mp4") { out -> file.inputStream().use { it.copyTo(out) } }
        val row = JSONObject().put("uri", uri.toString()).put("ms", ms).put("bytes", file.length())
        db.metaPut(PREFIX + recordId, row.toString())
        dropDraft(context)
    }

    fun uriOf(db: DanaDb, recordId: String): Uri? =
        db.metaGet(PREFIX + recordId)?.let { Uri.parse(JSONObject(it).getString("uri")) }

    fun list(context: Context, db: DanaDb): List<JSONObject> = db.metaKeys(PREFIX).mapNotNull { key ->
        val row = db.metaGet(key)?.let { JSONObject(it) } ?: return@mapNotNull null
        JSONObject()
            .put("recordId", key.removePrefix(PREFIX))
            .put("ms", row.optLong("ms"))
            .put("bytes", row.optLong("bytes"))
            .put("here", Album.here(context, Uri.parse(row.getString("uri"))))
    }

    /** 영상만 지운다(기록은 남음) */
    fun delete(context: Context, db: DanaDb, recordId: String) {
        Album.delete(context, uriOf(db, recordId) ?: return)
        db.metaDelete(PREFIX + recordId)
    }
}
