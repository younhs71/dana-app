package com.yoonmaru.dana.bridge

import android.Manifest
import android.app.Activity
import android.app.PendingIntent
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.provider.MediaStore
import androidx.activity.result.ActivityResult
import androidx.core.content.FileProvider
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import com.yoonmaru.dana.db.DanaDb
import com.yoonmaru.dana.media.Album
import com.yoonmaru.dana.media.AlbumSentReceiver
import com.yoonmaru.dana.media.SymptomPhotos
import com.yoonmaru.dana.media.SymptomVideos
import com.yoonmaru.dana.media.VideoRules
import com.yoonmaru.dana.media.VideoShrinker
import com.yoonmaru.dana.sync.AlbumSent
import java.io.File
import java.util.concurrent.Executors
import org.json.JSONArray
import org.json.JSONObject

/**
 * 아픈 곳 사진 · 동영상(FR-SYE-006, S1). 화면 쪽: apps/mobile/web/src/bridge/media.ts
 * 화면은 이 플러그인이 있는 APK인지 보고 쓴다(브리지 판을 올리지 않는다 — 옛 APK도 화면 묶음을 계속 받는다).
 * 사진도 동영상도 이 폰의 '다나' 앨범에만 두고 폰 밖으로 보내지 않는다(공유 창은 사람이 고른 앱으로만).
 */
@CapacitorPlugin(
    name = "DanaMedia",
    // 앱이 CAMERA를 선언해 두어(약 사진 읽기) 폰 카메라 앱을 부를 때도 허락이 있어야 한다
    permissions = [Permission(alias = "camera", strings = [Manifest.permission.CAMERA])]
)
class DanaMediaPlugin : Plugin() {
    /** 영상 줄이기가 폰 DB 읽기 · 쓰기(DanaCore)를 막지 않게 따로 */
    private val io = Executors.newSingleThreadExecutor()
    private val local by lazy { DanaDb.get(context) }

    private fun shot() = SymptomPhotos.shot(context)

    override fun load() {
        // 지난번에 고르다 만 것은 지운다
        shot().delete()
        SymptomVideos.dropDraft(context)
    }

    /** source: photo(사진 찍기) · video(동영상 찍기, seconds까지) · gallery(사진첩의 사진이나 동영상) */
    @PluginMethod
    fun capture(call: PluginCall) {
        if (call.getString("source") != "gallery" && getPermissionState("camera") != PermissionState.GRANTED) {
            requestPermissionForAlias("camera", call, "cameraAnswer")
        } else {
            open(call)
        }
    }

    @PermissionCallback
    private fun cameraAnswer(call: PluginCall) {
        if (getPermissionState("camera") == PermissionState.GRANTED) {
            open(call)
        } else {
            call.reject("카메라를 쓰도록 허락해 주세요", "NO_CAMERA_PERMISSION")
        }
    }

    private fun open(call: PluginCall) {
        val intent = when (call.getString("source")) {
            "photo" -> Intent(MediaStore.ACTION_IMAGE_CAPTURE).into(shot())
            "video" ->
                Intent(MediaStore.ACTION_VIDEO_CAPTURE)
                    .into(SymptomVideos.raw(context))
                    .putExtra(MediaStore.EXTRA_DURATION_LIMIT, VideoRules.seconds(call.getInt("seconds")))
                    .putExtra(MediaStore.EXTRA_VIDEO_QUALITY, 1)
            "gallery" ->
                Intent(Intent.ACTION_GET_CONTENT)
                    .setType("*/*")
                    .putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("image/*", "video/*"))
                    .addCategory(Intent.CATEGORY_OPENABLE)
            else -> return call.reject("source 필요")
        }
        try {
            startActivityForResult(call, intent, "captured")
        } catch (e: ActivityNotFoundException) {
            call.reject("카메라를 열 수 없어요", "NO_CAMERA")
        }
    }

    /** 폰 카메라가 앱 캐시의 이 파일에 바로 쓰게 */
    private fun Intent.into(file: File): Intent {
        file.delete()
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
        return putExtra(MediaStore.EXTRA_OUTPUT, uri)
            .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }

    @ActivityCallback
    private fun captured(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        val picked = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || (call.getString("source") == "gallery" && picked == null)) {
            shot().delete()
            SymptomVideos.raw(context).delete()
            call.resolve(JSObject().put("cancelled", true))
            return
        }
        background(call) {
            when (call.getString("source")) {
                "photo" -> photo(Uri.fromFile(shot()))
                "video" -> video(call, picked)
                else ->
                    if (context.contentResolver.getType(picked!!)?.startsWith("video/") == true) {
                        video(call, picked)
                    } else {
                        photo(picked)
                    }
            }
        }
    }

    private fun photo(uri: Uri): JSObject = try {
        JSObject().put("kind", "photo").put("jpeg", SymptomPhotos.jpeg(context, uri))
    } finally {
        shot().delete()
    }

    /** 폰 안에서 720p로 줄여 '고르는 중' 자리에. 줄이지 못하는 폰이면 길이가 맞을 때만 원본 그대로 */
    private fun video(call: PluginCall, picked: Uri?): JSObject {
        val raw = SymptomVideos.raw(context)
        val draft = SymptomVideos.draft(context)
        try {
            // 어떤 카메라는 넘긴 자리 대신 갤러리에 넣고 주소를 준다
            if (picked != null && raw.length() == 0L) {
                checkNotNull(context.contentResolver.openInputStream(picked)) { "영상을 열 수 없어요" }
                    .use { i -> raw.outputStream().use { i.copyTo(it) } }
            }
            val info = checkNotNull(VideoShrinker.info(raw)) { "영상을 열 수 없어요" }
            val maxMs = VideoRules.seconds(call.getInt("seconds")) * 1000L
            draft.delete()
            if (!VideoShrinker.shrink(context, raw, draft, info, maxMs)) {
                check(info.ms <= maxMs + SLACK_MS) { "영상을 줄이지 못했어요. 1분 안으로 다시 찍어 주세요" }
                check(raw.renameTo(draft)) { "영상을 저장하지 못했어요" }
            }
            return JSObject()
                .put("kind", "video")
                .put("ms", minOf(info.ms, maxMs))
                .put("bytes", draft.length())
                .put("cut", info.ms > maxMs + SLACK_MS)
        } finally {
            raw.delete()
        }
    }

    /** 기록하기를 누름: 고른 사진을 갤러리 '다나' 앨범으로 */
    @PluginMethod
    fun photoKeep(call: PluginCall) = background(call) {
        SymptomPhotos.keep(context, local, call.id("id"), call.id("recordId"), call.need("jpeg"))
        JSObject().put("ok", true)
    }

    @PluginMethod
    fun photos(call: PluginCall) = background(call) { items(SymptomPhotos.list(context, local)) }

    @PluginMethod
    fun photoGet(call: PluginCall) = background(call) {
        JSObject().put("jpeg", SymptomPhotos.get(context, local, call.id("id")))
    }

    @PluginMethod
    fun photoDelete(call: PluginCall) = background(call) {
        SymptomPhotos.delete(context, local, call.id("id"))
        JSObject().put("ok", true)
    }

    /** 가족에게 보내기: 이 기록의 사진 모두를 폰 공유 창으로 */
    @PluginMethod
    fun photosShare(call: PluginCall) = background(call) {
        val uris = SymptomPhotos.urisOf(context, local, call.id("recordId"))
        if (uris.isEmpty()) return@background JSObject().put("gone", true)
        val intent = Intent(Intent.ACTION_SEND_MULTIPLE)
            .setType("image/jpeg")
            .putParcelableArrayListExtra(Intent.EXTRA_STREAM, ArrayList(uris))
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        activity.startActivity(Intent.createChooser(intent, null))
        JSObject().put("gone", false)
    }

    /** 기록하기를 누름: 고르는 중이던 영상을 갤러리 '다나' 앨범으로 */
    @PluginMethod
    fun videoKeep(call: PluginCall) = background(call) {
        SymptomVideos.keep(context, local, call.id("recordId"))
        JSObject().put("ok", true)
    }

    @PluginMethod
    fun videoDraftDrop(call: PluginCall) = background(call) {
        SymptomVideos.dropDraft(context)
        JSObject().put("ok", true)
    }

    @PluginMethod
    fun videos(call: PluginCall) = background(call) { items(SymptomVideos.list(context, local)) }

    /** 폰의 동영상 앱으로 보기 */
    @PluginMethod
    fun videoOpen(call: PluginCall) = send(call) { uri ->
        Intent(Intent.ACTION_VIEW).setDataAndType(uri, "video/mp4")
    }

    /** 가족에게 보내기: 폰 공유 창(카카오톡 등, 받는 앱 · 사람은 사람이 고름) */
    @PluginMethod
    fun videoShare(call: PluginCall) = send(call) { uri ->
        val intent = Intent(Intent.ACTION_SEND)
            .setType("video/mp4")
            .putExtra(Intent.EXTRA_STREAM, uri)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        Intent.createChooser(intent, null)
    }

    /** gone: 갤러리에서 이미 지워진 영상 */
    private fun send(call: PluginCall, make: (Uri) -> Intent) = background(call) {
        val uri = SymptomVideos.uriOf(local, call.id("recordId"))
        if (uri == null || !Album.here(context, uri)) return@background JSObject().put("gone", true)
        activity.startActivity(make(uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
        JSObject().put("gone", false)
    }

    @PluginMethod
    fun videoDelete(call: PluginCall) = background(call) {
        SymptomVideos.delete(context, local, call.id("recordId"))
        JSObject().put("ok", true)
    }

    /** X7d: '다나' 앨범에 앱이 넣은 사진 · 영상 */
    @PluginMethod
    fun albumStats(call: PluginCall) = background(call) {
        val photos = Album.all(context, Album.IMAGES)
        val videos = Album.all(context, Album.VIDEOS)
        JSObject()
            .put("photos", photos.size)
            .put("videos", videos.size)
            .put("bytes", (photos + videos).sumOf { it.second })
            .put("sent", AlbumSent.get(context))
    }

    /**
     * O00r · O00rs(FR-PLT-032): '다나' 앨범의 사진 · 동영상을 모두 담아 폰 공유 창(퀵 쉐어 등)으로. 서버를 거치지 않는다.
     * 받을 곳을 고르면 AlbumSentReceiver가 적는다(새 폰이 다 받았는지는 알 수 없음)
     */
    @PluginMethod
    fun albumShare(call: PluginCall) = background(call) {
        val uris = (Album.all(context, Album.IMAGES) + Album.all(context, Album.VIDEOS)).map { it.first }
        if (uris.isEmpty()) return@background JSObject().put("gone", true)
        val intent = Intent(Intent.ACTION_SEND_MULTIPLE)
            .setType("*/*")
            .putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("image/*", "video/*"))
            .putParcelableArrayListExtra(Intent.EXTRA_STREAM, ArrayList(uris))
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        val chosen = PendingIntent.getBroadcast(
            context,
            0,
            Intent(context, AlbumSentReceiver::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        activity.startActivity(Intent.createChooser(intent, null, chosen.intentSender))
        JSObject().put("gone", false)
    }

    @PluginMethod
    fun albumDeleteAll(call: PluginCall) = background(call) {
        (Album.all(context, Album.IMAGES) + Album.all(context, Album.VIDEOS)).forEach {
            Album.delete(context, it.first)
        }
        (local.metaKeys(SymptomPhotos.PREFIX) + local.metaKeys(SymptomVideos.PREFIX)).forEach { local.metaDelete(it) }
        JSObject().put("ok", true)
    }

    private fun items(rows: List<JSONObject>) = JSObject().put("items", JSArray(JSONArray(rows).toString()))

    private fun PluginCall.need(key: String): String = requireNotNull(getString(key)) { "$key 필요" }

    /** 열쇠 이름에 들어가는 값은 UUID만 */
    private fun PluginCall.id(key: String): String = java.util.UUID.fromString(need(key)).toString()

    private fun background(call: PluginCall, work: () -> JSObject) {
        io.execute {
            runCatching(work).onSuccess { call.resolve(it) }.onFailure { call.reject(it.message ?: "실패") }
        }
    }

    private companion object {
        /** 카메라가 1분을 조금 넘겨 멈추는 만큼 */
        const val SLACK_MS = 1500L
    }
}
