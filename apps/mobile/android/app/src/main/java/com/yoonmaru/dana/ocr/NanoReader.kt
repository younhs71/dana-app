package com.yoonmaru.dana.ocr

import android.graphics.Bitmap
import android.graphics.ImageDecoder
import com.google.mlkit.genai.common.FeatureStatus
import com.google.mlkit.genai.prompt.Generation
import com.google.mlkit.genai.prompt.GenerativeModel
import com.google.mlkit.genai.prompt.ImagePart
import com.google.mlkit.genai.prompt.TextPart
import com.google.mlkit.genai.prompt.generateContentRequest
import java.io.File
import kotlinx.coroutines.runBlocking
import org.json.JSONArray

/**
 * 기기 안 Gemini Nano(AICore)로 약봉투·처방전을 한 번 더 읽는다(클라우드 아님).
 * 앱은 규칙으로 약 이름을 하나도 못 찾았을 때만 부른다(사진당 10초 안팎). Nano가 없는 폰이면 null.
 * 답은 JSON 글 그대로 돌려주고, 해석·사전 맞추기는 화면 쪽(envelope.ts fromNano·mixNano)이 한다.
 */
object NanoReader {
    private const val OCR_MAX = 2500
    private const val SIDE = 1024
    private const val TRIES = 3
    const val PROMPT = "이 사진은 한국 약국의 약봉투나 병원 처방전입니다. 아래 글자 인식 결과에는 오타·빠진 숫자가 있을 수 있으니 " +
        "사진을 함께 보고, 처방된 약마다 이름(함량 포함), 1회 투약량, 단위(정·캡슐·mL·g·포), 1일 투여 횟수, 총 투약 일수를 읽으세요. " +
        "사진에서 확인할 수 없는 값은 null로 두고 지어내지 마세요. 조제일자(없으면 교부일)는 YYYY-MM-DD. " +
        "JSON 하나로만 답하세요: {\"received\":\"YYYY-MM-DD 또는 null\",\"meds\":" +
        "[{\"name\":\"\",\"amount\":1,\"unit\":\"정\",\"times\":3,\"days\":5}]}\n" +
        "글자 인식 결과:\n"

    /**
     * Nano를 바로 쓸 수 있으면 모델, 아니면 null. 모델 받기는 앱이 걸지 않는다
     * (용량이 커서 사용자 모르게 데이터를 쓰지 않도록 — 폰의 AICore가 알아서 받아 둔 경우만 쓴다)
     */
    fun model(): GenerativeModel? {
        val m = runCatching { Generation.getClient() }.getOrNull() ?: return null
        return runCatching {
            runBlocking { if (m.checkStatus() == FeatureStatus.AVAILABLE) m else null }
        }.getOrNull()
    }

    /** 줄 결과(읽기 1, 위에서 아래로)와 사진을 주고 약 표 JSON 글을 받는다. 실패하면 null */
    fun ask(model: GenerativeModel, photo: File?, lines: JSONArray): String? {
        val texts = (0 until lines.length()).map { lines.getJSONObject(it) }
            .filter { it.optInt("p", 1) == 1 }
            .sortedWith(compareBy({ it.optDouble("y", 0.0) }, { it.optDouble("x", 0.0) }))
            .map { it.optString("text") }
        val ocr = texts.joinToString("\n").take(OCR_MAX)
        val bmp = photo?.takeIf { it.exists() }?.let { runCatching { small(it) }.getOrNull() }
        repeat(TRIES) { n ->
            try {
                val req = if (bmp != null) {
                    generateContentRequest(ImagePart(bmp), TextPart(PROMPT + ocr)) { temperature = 0.1f }
                } else {
                    generateContentRequest(TextPart(PROMPT + ocr)) { temperature = 0.1f }
                }
                return runBlocking { model.generateContent(req) }.candidates.firstOrNull()?.text
            } catch (e: Exception) {
                // 앱마다 추론 횟수 한도가 있다: 잠깐 쉬고 다시
                if (n < TRIES - 1) Thread.sleep(3_000L * (n + 1))
            }
        }
        return null
    }

    /** 긴 변 SIDE 픽셀로 줄인 사진(돌림 정보 반영) */
    private fun small(f: File): Bitmap = ImageDecoder.decodeBitmap(ImageDecoder.createSource(f)) { dec, info, _ ->
        val w = info.size.width
        val h = info.size.height
        val k = SIDE.toFloat() / maxOf(w, h)
        if (k < 1f) dec.setTargetSize((w * k).toInt(), (h * k).toInt())
        dec.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
    }
}
