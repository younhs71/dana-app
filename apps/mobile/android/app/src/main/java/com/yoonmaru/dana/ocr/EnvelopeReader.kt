package com.yoonmaru.dana.ocr

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import android.graphics.ImageDecoder
import android.graphics.Paint
import android.net.Uri
import com.google.android.gms.common.moduleinstall.ModuleInstall
import com.google.android.gms.common.moduleinstall.ModuleInstallRequest
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.common.MlKitException
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.Text
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.TextRecognizer
import com.google.mlkit.vision.text.korean.KoreanTextRecognizerOptions
import java.io.File
import java.util.concurrent.TimeUnit
import org.json.JSONArray
import org.json.JSONObject

/**
 * 약봉투 사진 글자 읽기(MA2a). 폰 안 모델(ML Kit 한글)만 쓰고 사진·글을 밖으로 보내지 않는다.
 * 모델은 APK에 넣지 않고 Google Play 서비스가 받아 둔다. 아직 없으면 받기를 걸고 ModelNotReady를 던진다
 * (화면은 '준비 중' 안내 + 직접 적기). 모델을 받을 때도 사진은 보내지 않는다.
 * 찍은 사진은 캐시에 잠깐 두었다가 읽은 뒤 바로 지운다(보안설계서 8장).
 * keepPhoto는 OCR 시험 모드(ocreval 빌드)만 켠다: 표본을 여러 번 읽으므로 캐시 사진을 건드리지 않는다.
 * 돌려주는 것: 줄마다 글과 자리(x·y·w·h), 기운 각도(a), 확신(c), 몇 번째 읽기(p).
 * 줄 묶기·약 이름 고르기·여러 번 읽은 것 합치기는 화면 쪽(envelope.ts)이 한다.
 *
 * passes: 1 = 원본 그대로. 2 = 약 줄이 있는 부분을 잘라 키워 다시 읽기(표 칸의 숫자 한 자를 놓치는 것 보완).
 * 3 = 2와 같은 부분을 회색·대비 높여 다시 읽기. OCR 시험 모드는 1·2·3을 모두 읽어 남기고, 어느 조합이 나은지 잰다.
 */
object EnvelopeReader {
    const val FILE = "envelope.jpg"

    /** 글자 읽기 모델을 아직 받지 못함(처음 한 번) */
    class ModelNotReady : Exception("글자 읽기 준비 중이에요")

    fun photoFile(context: Context): File = File(context.cacheDir, FILE)

    /**
     * checkModule: Play 서비스형 모델이 받아져 있는지 확인하고 없으면 받기를 건다.
     * OCR 시험 모드(ocreval)는 모델을 APK에 넣은 판을 쓰므로 false.
     */
    fun read(
        context: Context,
        uri: Uri,
        keepPhoto: Boolean = false,
        checkModule: Boolean = true,
        passes: Set<Int> = DEFAULT_PASSES
    ): JSONArray {
        val recognizer = TextRecognition.getClient(KoreanTextRecognizerOptions.Builder().build())
        try {
            val modules = ModuleInstall.getClient(context)
            val ready = !checkModule ||
                runCatching {
                    Tasks.await(modules.areModulesAvailable(recognizer), 10, TimeUnit.SECONDS).areModulesAvailable()
                }.getOrDefault(true) // 확인을 못 하면 읽어 보고 실패로 가린다
            if (!ready) {
                modules.installModules(ModuleInstallRequest.newBuilder().addApi(recognizer).build())
                throw ModelNotReady()
            }
            val image = InputImage.fromFilePath(context, uri)
            val first = process(recognizer, image)
            val out = JSONArray()
            addLines(out, first, pass = 1, dx = 0f, dy = 0f, scale = 1f)
            // 잘라 키우기는 작은 사진만(약 줄 범위는 가로 전체라 긴 변 2400px의 1.2배 이상 키울 수 있을 때).
            // 큰 사진은 그림을 다시 열지 않는다
            if (passes.any { it > 1 } && MAX_SIDE / image.width >= 1.2f) {
                val photo = decodeUpright(context, uri)
                try {
                    val crop = tableRegion(first, photo.width, photo.height)
                    val scale = minOf(2f, MAX_SIDE / crop.width().toFloat())
                    if (scale >= 1.2f) {
                        val part = Bitmap.createBitmap(photo, crop.left, crop.top, crop.width(), crop.height())
                        val big = Bitmap.createScaledBitmap(
                            part,
                            (part.width * scale).toInt(),
                            (part.height * scale).toInt(),
                            true
                        )
                        if (2 in passes) {
                            addLines(
                                out,
                                process(recognizer, InputImage.fromBitmap(big, 0)),
                                2,
                                crop.left.toFloat(),
                                crop.top.toFloat(),
                                scale
                            )
                        }
                        if (3 in passes) {
                            val gray = contrast(big)
                            addLines(
                                out,
                                process(recognizer, InputImage.fromBitmap(gray, 0)),
                                3,
                                crop.left.toFloat(),
                                crop.top.toFloat(),
                                scale
                            )
                            gray.recycle()
                        }
                        big.recycle()
                        part.recycle()
                    }
                } finally {
                    photo.recycle()
                }
            }
            return out
        } finally {
            recognizer.close()
            if (!keepPhoto) photoFile(context).delete()
        }
    }

    /**
     * 앱 기본: 원본 + 약 줄 범위 잘라 키워 다시 읽기(OCR 검증 v0.3: 합성 전체 칸 71.5% → 78.0%).
     * 대비(3)는 더 나아지는 것이 작아(78.1%) 시험 모드에서만 읽는다
     */
    val DEFAULT_PASSES = setOf(1, 2)

    /** 다시 읽기는 이 크기(긴 변, 픽셀)까지만 키운다(속도·메모리) */
    private const val MAX_SIDE = 2400f

    private val FORM_END = Regex("(정|캡슐|시럽|현탁액|액|산|과립)(\\s|\\[|\\(|\\d|$)")

    private fun process(recognizer: TextRecognizer, image: InputImage): Text = try {
        Tasks.await(recognizer.process(image), 30, TimeUnit.SECONDS)
    } catch (e: java.util.concurrent.ExecutionException) {
        val cause = e.cause
        if (cause is MlKitException && cause.errorCode == MlKitException.UNAVAILABLE) throw ModelNotReady()
        throw e
    }

    /** 사진 방향(EXIF)을 바로 세운 그림. 첫 읽기(InputImage.fromFilePath)와 같은 좌표가 된다 */
    private fun decodeUpright(context: Context, uri: Uri): Bitmap =
        ImageDecoder.decodeBitmap(ImageDecoder.createSource(context.contentResolver, uri)) { d, _, _ ->
            d.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
            d.isMutableRequired = false
        }

    /** 약 이름처럼 보이는 줄(제형 끝말)이 있는 세로 범위 + 위아래 여유. 없으면 그림 전체 */
    private fun tableRegion(text: Text, w: Int, h: Int): android.graphics.Rect {
        val boxes = text.textBlocks.flatMap {
            it.lines
        }.filter { FORM_END.containsMatchIn(it.text) }.mapNotNull { it.boundingBox }
        if (boxes.isEmpty()) return android.graphics.Rect(0, 0, w, h)
        val lineH = boxes.map { it.height() }.sorted()[boxes.size / 2]
        val top = (boxes.minOf { it.top } - lineH * 3).coerceIn(0, h - 1)
        val bottom = (boxes.maxOf { it.bottom } + lineH * 3).coerceIn(top + 1, h)
        return android.graphics.Rect(0, top, w, bottom)
    }

    /** 회색으로 바꾸고 대비를 1.6배(흐린 숫자를 진하게) */
    private fun contrast(src: Bitmap): Bitmap {
        val out = Bitmap.createBitmap(src.width, src.height, Bitmap.Config.ARGB_8888)
        val gray = ColorMatrix().apply { setSaturation(0f) }
        val k = 1.6f
        val t = (1f - k) * 128f
        gray.postConcat(
            ColorMatrix(floatArrayOf(k, 0f, 0f, 0f, t, 0f, k, 0f, 0f, t, 0f, 0f, k, 0f, t, 0f, 0f, 0f, 1f, 0f))
        )
        Canvas(out).drawBitmap(src, 0f, 0f, Paint().apply { colorFilter = ColorMatrixColorFilter(gray) })
        return out
    }

    /** 다시 읽은 것은 잘라 키운 만큼 되돌려 원본 좌표로 */
    private fun addLines(out: JSONArray, text: Text, pass: Int, dx: Float, dy: Float, scale: Float) {
        for (block in text.textBlocks) {
            for (line in block.lines) {
                val box = line.boundingBox ?: continue
                out.put(
                    JSONObject()
                        .put("text", line.text)
                        .put("x", (dx + box.left / scale).toInt())
                        .put("y", (dy + box.top / scale).toInt())
                        .put("w", (box.width() / scale).toInt())
                        .put("h", (box.height() / scale).toInt())
                        .put("a", line.angle.toDouble())
                        .put("c", line.confidence.toDouble())
                        .put("p", pass)
                )
            }
        }
    }
}
