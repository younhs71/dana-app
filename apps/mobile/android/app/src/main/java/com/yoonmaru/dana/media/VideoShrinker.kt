package com.yoonmaru.dana.media

import android.content.Context
import android.media.MediaMetadataRetriever
import android.os.Handler
import android.os.Looper
import androidx.annotation.OptIn
import androidx.media3.common.Effect
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.Presentation
import androidx.media3.transformer.Composition
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.EditedMediaItemSequence
import androidx.media3.transformer.Effects
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.Transformer
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** 동영상 정보(보이는 크기 · 길이) */
data class VideoInfo(val width: Int, val height: Int, val ms: Long)

/**
 * 아픈 곳 동영상 줄이기: 폰 안에서만(Media3 Transformer) 짧은 변 720 · H.264, 정한 길이까지만.
 * 서버로 보내지 않는다. 부르는 쪽은 뒤 스레드(변환이 끝날 때까지 기다린다).
 */
object VideoShrinker {
    private const val WAIT_MINUTES = 3L

    fun info(file: File): VideoInfo? = runCatching {
        MediaMetadataRetriever().use { r ->
            r.setDataSource(file.path)
            val n = { key: Int -> r.extractMetadata(key)?.toLongOrNull() ?: 0L }
            val (w, h) = VideoRules.shown(
                n(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH).toInt(),
                n(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT).toInt(),
                n(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION).toInt()
            )
            VideoInfo(w, h, n(MediaMetadataRetriever.METADATA_KEY_DURATION))
        }
    }.getOrNull()?.takeIf { it.width > 0 && it.height > 0 && it.ms > 0 }

    /** 성공하면 true(out에 줄인 영상). 실패하면 out을 지우고 false */
    @OptIn(UnstableApi::class)
    fun shrink(context: Context, source: File, out: File, info: VideoInfo, maxMs: Long): Boolean {
        val done = CountDownLatch(1)
        var ok = false
        var running: Transformer? = null
        val main = Handler(Looper.getMainLooper())
        // Transformer는 만든 스레드(Looper)에서만 부른다
        main.post {
            runCatching {
                val item = MediaItem.Builder()
                    .setUri(android.net.Uri.fromFile(source))
                    .setClippingConfiguration(
                        MediaItem.ClippingConfiguration.Builder().setEndPositionMs(minOf(info.ms, maxMs)).build()
                    )
                    .build()
                val size = VideoRules.fit(info.width, info.height)
                val resize: List<Effect> = if (size == null) {
                    emptyList()
                } else {
                    listOf(
                        Presentation.createForWidthAndHeight(
                            size.first,
                            size.second,
                            Presentation.LAYOUT_SCALE_TO_FIT
                        )
                    )
                }
                val edited = EditedMediaItem.Builder(item).setEffects(Effects(emptyList(), resize)).build()
                val composition = Composition.Builder(EditedMediaItemSequence.Builder(edited).build())
                    // 밝기를 넓게 찍은(HDR) 영상도 카톡 · 다른 폰에서 색이 맞게 보통 색으로
                    .setHdrMode(Composition.HDR_MODE_TONE_MAP_HDR_TO_SDR_USING_OPEN_GL)
                    .build()
                running = Transformer.Builder(context)
                    .setVideoMimeType(MimeTypes.VIDEO_H264)
                    .setAudioMimeType(MimeTypes.AUDIO_AAC)
                    .addListener(
                        object : Transformer.Listener {
                            override fun onCompleted(composition: Composition, exportResult: ExportResult) {
                                ok = true
                                done.countDown()
                            }

                            override fun onError(
                                composition: Composition,
                                exportResult: ExportResult,
                                exportException: ExportException
                            ) = done.countDown()
                        }
                    )
                    .build()
                    .also { it.start(composition, out.path) }
            }.onFailure { done.countDown() }
        }
        if (!done.await(WAIT_MINUTES, TimeUnit.MINUTES)) main.post { running?.cancel() }
        if (!ok || out.length() == 0L) {
            out.delete()
            return false
        }
        return true
    }
}
