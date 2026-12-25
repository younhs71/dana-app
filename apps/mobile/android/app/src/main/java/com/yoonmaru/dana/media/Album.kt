package com.yoonmaru.dana.media

import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.Environment
import android.provider.MediaStore
import java.io.OutputStream

/**
 * 이 폰 갤러리의 '다나' 앨범(FR-SYE-006, 희성님 12/25): 아픈 곳 사진 · 동영상은 서버에 올리지 않고 여기에만 둔다.
 * 앱이 넣은 것만 읽고 지우므로 사진첩 권한을 받지 않는다.
 */
object Album {
    val IMAGES: Uri = MediaStore.Images.Media.EXTERNAL_CONTENT_URI
    val VIDEOS: Uri = MediaStore.Video.Media.EXTERNAL_CONTENT_URI

    /** 사진과 동영상이 한 앨범으로 보이게 같은 폴더 */
    private val FOLDER = "${Environment.DIRECTORY_DCIM}/다나"

    /** 다 쓴 뒤에만 갤러리에 보인다. 쓰다 실패하면 남기지 않는다 */
    fun put(context: Context, where: Uri, mime: String, write: (OutputStream) -> Unit): Uri {
        val cr = context.contentResolver
        val ext = if (where == IMAGES) "jpg" else "mp4"
        val values = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, "dana_${System.currentTimeMillis()}.$ext")
            put(MediaStore.MediaColumns.MIME_TYPE, mime)
            put(MediaStore.MediaColumns.RELATIVE_PATH, FOLDER)
            put(MediaStore.MediaColumns.IS_PENDING, 1)
        }
        val uri = checkNotNull(cr.insert(where, values)) { "갤러리에 넣지 못했어요" }
        try {
            checkNotNull(cr.openOutputStream(uri)).use(write)
            cr.update(uri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
        } catch (e: Exception) {
            cr.delete(uri, null, null)
            throw e
        }
        return uri
    }

    /** 갤러리에서 지웠거나 휴지통에 있으면 false */
    fun here(context: Context, uri: Uri): Boolean = runCatching {
        context.contentResolver.query(uri, arrayOf(MediaStore.MediaColumns._ID), null, null, null)
            ?.use { it.moveToFirst() } == true
    }.getOrDefault(false)

    fun delete(context: Context, uri: Uri) {
        if (here(context, uri)) check(context.contentResolver.delete(uri, null, null) > 0) { "지우지 못했어요" }
    }

    /** 앱이 앨범에 넣은 것(기록과 이어지지 않은 것도): 주소와 크기 */
    fun all(context: Context, where: Uri): List<Pair<Uri, Long>> {
        val columns = arrayOf(MediaStore.MediaColumns._ID, MediaStore.MediaColumns.SIZE)
        val mine = "${MediaStore.MediaColumns.RELATIVE_PATH} = ? AND ${MediaStore.MediaColumns.OWNER_PACKAGE_NAME} = ?"
        val out = ArrayList<Pair<Uri, Long>>()
        context.contentResolver.query(where, columns, mine, arrayOf("$FOLDER/", context.packageName), null)?.use {
            while (it.moveToNext()) out += ContentUris.withAppendedId(where, it.getLong(0)) to it.getLong(1)
        }
        return out
    }
}
