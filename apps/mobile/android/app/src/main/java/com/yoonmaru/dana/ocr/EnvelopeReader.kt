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
import kotlin.math.abs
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
 * 4 = 큰 사진(폰 카메라, 긴 변 2000px 넘음)에서 2와 같은 범위를 키우지 않고 잘라서만 다시 읽기
 *     (2·3은 키울 수 있는 작은 사진만 읽어 폰으로 찍은 사진에서는 돌지 않았다).
 * 5 = 처방전 표의 숫자 칸(1회 투약량·투여 횟수·투약 일수 머리말 아래)만 잘라 크게 키워 다시 읽기
 *     (글자 인식이 표 칸의 숫자를 아예 못 읽는 것 보완). 머리말을 못 찾거나 옆으로 찍힌 사진이면 건너뜀.
 * 실기기 측정(OCR 검증 v0.11, S22+): 5는 실물 그대로·촬영 묶음 73.4% → 75.4%라 앱 기본에 넣고,
 * 4는 실물이 79.5% → 76.8%로 내려가 OCR 시험 모드에서만 읽는다.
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
            // 더 읽기는 덤: 큰 사진을 다시 여는 데 실패해도(메모리 등) 원본 읽기 결과는 그대로 돌려준다
            if (4 in passes || 5 in passes) {
                runCatching { readCrops(context, uri, recognizer, first, image, passes, out) }
            }
            // 잘라 키우기는 작은 사진만(약 줄 범위는 가로 전체라 긴 변 2400px의 1.2배 이상 키울 수 있을 때).
            // 큰 사진은 그림을 다시 열지 않는다
            if ((2 in passes || 3 in passes) && MAX_SIDE / image.width >= 1.2f) {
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
     * 앱 기본: 원본 + 약 줄 범위 잘라 키워 다시 읽기(OCR 검증 v0.3: 합성 전체 칸 71.5% → 78.0%)
     * + 처방전 숫자 칸 키워 다시 읽기(v0.11: 실기기 촬영 묶음 73.4% → 75.4%, 머리말이 있는 처방전에서만 돎).
     * 대비(3)는 더 나아지는 것이 작아(78.1%) 시험 모드에서만 읽는다
     */
    val DEFAULT_PASSES = setOf(1, 2, 5)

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

    /** 처방전 표 머리말(1회 투약량·1일 투여 횟수·총 투약 일수) */
    private val NUM_HEAD = Regex("(투약량|투여량|횟수|일\\s*수)")

    /** 읽기 4·5: 사진을 한 번만 열어 범위를 잘라 읽는다 */
    private fun readCrops(
        context: Context,
        uri: Uri,
        recognizer: TextRecognizer,
        first: Text,
        image: InputImage,
        passes: Set<Int>,
        out: JSONArray
    ) {
        val big4 = 4 in passes && MAX_SIDE / image.width < 1.2f
        val cols = if (5 in passes) numberColumns(first, image.width, image.height) else null
        if (!big4 && cols == null) return
        val photo = decodeUpright(context, uri)
        try {
            if (big4) {
                val crop = tableRegion(first, photo.width, photo.height)
                // 사진 거의 전체면 1과 같으니 건너뜀
                if (crop.height() < photo.height * 0.8f) readPart(recognizer, photo, crop, 1f, 4, out)
            }
            if (cols != null) {
                val scale = minOf(3f, MAX_SIDE / maxOf(cols.width(), cols.height()).toFloat()).coerceAtLeast(1f)
                readPart(recognizer, photo, cols, scale, 5, out)
            }
        } finally {
            photo.recycle()
        }
    }

    private fun readPart(
        recognizer: TextRecognizer,
        photo: Bitmap,
        crop: android.graphics.Rect,
        scale: Float,
        pass: Int,
        out: JSONArray
    ) {
        val r = android.graphics.Rect(crop)
        if (!r.intersect(0, 0, photo.width, photo.height) || r.width() < 8 || r.height() < 8) return
        val part = Bitmap.createBitmap(photo, r.left, r.top, r.width(), r.height())
        val img = if (scale > 1f) {
            Bitmap.createScaledBitmap(part, (part.width * scale).toInt(), (part.height * scale).toInt(), true)
        } else {
            part
        }
        try {
            addLines(
                out,
                process(recognizer, InputImage.fromBitmap(img, 0)),
                pass,
                r.left.toFloat(),
                r.top.toFloat(),
                scale
            )
        } finally {
            if (img !== part) img.recycle()
            part.recycle()
        }
    }

    /**
     * 숫자 칸 범위: 머리말(투약량·횟수·일수) 조각들의 가로 범위(+여유) × 머리말 아래부터 약 줄 끝까지.
     * 머리말이 없거나 글줄이 옆으로 누운 사진(각도 45° 넘음)이면 null
     */
    private fun numberColumns(text: Text, w: Int, h: Int): android.graphics.Rect? {
        val lines = text.textBlocks.flatMap { it.lines }
        val angles = lines.filter { it.text.length >= 3 }.map { abs(it.angle) }.sorted()
        if (angles.isNotEmpty() && angles[angles.size / 2] > 45f) return null
        val all = lines.filter { NUM_HEAD.containsMatchIn(it.text) }.mapNotNull { it.boundingBox }
        if (all.isEmpty()) return null
        // 맨 위 머리말 둘레만(아래쪽 '조제량(조제일수)' 같은 글은 빼기)
        val top0 = all.minBy { it.top }
        val lineH = maxOf(1, top0.height())
        val heads = all.filter { it.top <= top0.bottom + lineH * 2 }
        val meds = lines.filter { FORM_END.containsMatchIn(it.text) }.mapNotNull { it.boundingBox }
        val headBottom = heads.maxOf { it.bottom }
        val below = meds.filter { it.top >= headBottom - lineH }
        if (below.isEmpty()) return null
        val left = (heads.minOf { it.left } - lineH * 2).coerceIn(0, w - 1)
        val right = (heads.maxOf { it.right } + lineH * 2).coerceIn(left + 1, w)
        val top = (headBottom - lineH / 2).coerceIn(0, h - 1)
        val bottom = (below.maxOf { it.bottom } + lineH * 3).coerceIn(top + 1, h)
        return android.graphics.Rect(left, top, right, bottom)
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
