package com.yoonmaru.dana.ocreval

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import com.google.mlkit.genai.common.DownloadStatus
import com.google.mlkit.genai.common.FeatureStatus
import com.google.mlkit.genai.prompt.Generation
import com.google.mlkit.genai.prompt.GenerativeModel
import com.google.mlkit.genai.prompt.ImagePart
import com.google.mlkit.genai.prompt.TextPart
import com.google.mlkit.genai.prompt.generateContentRequest
import com.yoonmaru.dana.ocr.EnvelopeReader
import java.io.File
import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject

/**
 * OCR 시험 모드(ocreval 빌드에만, 데스크탑 에뮬레이터용).
 * 앱 내부 저장소(files/dana-ocr/in)의 사진을 이름 순서로 앱과 똑같은 EnvelopeReader로 읽어
 * dana-ocr/out/<사진 이름>.lines.json 에 줄 결과를 쓴다. 다 읽으면 out/_done.json.
 * 해석(parseEnvelope)은 같은 envelope.ts를 데스크탑에서 돌려 맞춘다(scripts/ocr_eval/parse.mts).
 * 읽기 1~5(원본·잘라 키우기·대비·큰 사진 자르기만·숫자 칸 키우기)를 모두 남겨, 어느 조합이 나은지 parse.mts --passes로 잰다.
 * 이미 결과가 있는 사진은 건너뛰므로 중간에 멈춰도 다시 켜면 이어 읽는다.
 * 사진은 adb run-as(디버그 빌드만 됨)로 앱 권한으로 넣고 뺀다. 안드로이드 11+에서 adb가 Android/data에 넣은 파일은 앱에 안 보인다.
 * Gemini Nano(AICore)가 되는 폰이면 사진마다 줄 결과와 사진을 Nano에 주고 약 표(JSON)를 받아 "nano"에 남긴다
 * (기기 안에서만 처리, 클라우드 아님). 줄 결과만 있고 nano가 없는 사진은 Nano만 다시 돈다.
 * 켜기: adb shell am start -n com.yoonmaru.dana.ocreval/com.yoonmaru.dana.ocreval.OcrEvalActivity (scripts/ocr_eval/run.*)
 */
class OcrEvalActivity : AppCompatActivity() {
    private lateinit var log: TextView
    private var modelMissing = false
    private var nano: GenerativeModel? = null
    private var nanoState = "확인 전"

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        log = TextView(this).apply { setPadding(32, 32, 32, 32) }
        setContentView(ScrollView(this).apply { addView(log) })
        Thread { runAll() }.start()
    }

    private fun say(s: String) = runOnUiThread { log.append(s + "\n") }

    private fun runAll() {
        val root = File(filesDir, "dana-ocr")
        val inDir = File(root, "in").apply { mkdirs() }
        val outDir = File(root, "out").apply { mkdirs() }
        File(outDir, DONE).delete()
        val photos = inDir.listFiles { f -> f.isFile && f.extension.lowercase() in EXT }
            .orEmpty()
            .sortedBy { it.name }
        say("사진 ${photos.size}장")
        prepareNano()
        say("Gemini Nano: $nanoState")
        var ok = 0
        var failed = 0
        for ((i, f) in photos.withIndex()) {
            val out = File(outDir, f.name + ".lines.json")
            val result = if (out.exists()) JSONObject(out.readText()) else readOne(f)
            if (nano != null && !result.has("error") && !result.has("nano")) askNano(f, result)
            out.writeText(result.toString())
            if (result.has("error")) failed++ else ok++
            say("${i + 1}/${photos.size} ${if (result.has("error")) "실패" else "완료"}")
        }
        File(outDir, DONE).writeText(
            JSONObject()
                .put("photos", photos.size)
                .put("ok", ok)
                .put("failed", failed)
                .put("device", Build.MODEL)
                .put("sdk", Build.VERSION.SDK_INT)
                .put("nano", nanoState)
                .toString()
        )
        say("끝: 완료 $ok · 실패 $failed")
    }

    private fun readOne(f: File): JSONObject {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(f.path, bounds)
        val o = JSONObject()
            .put("file", f.name)
            .put("width", bounds.outWidth)
            .put("height", bounds.outHeight)
        val started = System.currentTimeMillis()
        // 모델은 APK에 들어 있어 보통 바로 읽는다. 혹시 준비 중이면 처음 한 번만 10초씩 최대 5분 기다리고,
        // 그래도 안 되면 나머지 사진은 기다리지 않고 실패로 적는다(사진마다 5분씩 멈추지 않게)
        if (modelMissing) return o.put("error", "ModelNotReady")
        repeat(MODEL_WAIT_TRIES) {
            try {
                val lines = EnvelopeReader.read(
                    this,
                    Uri.fromFile(f),
                    keepPhoto = true,
                    checkModule = false,
                    passes = setOf(1, 2, 3, 4, 5)
                )
                return o.put("ms", System.currentTimeMillis() - started).put("lines", lines)
            } catch (e: EnvelopeReader.ModelNotReady) {
                say("글자 모델 받는 중… 10초 뒤 다시")
                Thread.sleep(10_000)
            } catch (e: Exception) {
                return o.put("error", e.javaClass.simpleName + ": " + (e.message ?: ""))
            }
        }
        modelMissing = true
        say("글자 모델이 준비되지 않아 나머지는 건너뜀")
        return o.put("error", "ModelNotReady")
    }

    /** Nano가 되는 기기인지 보고, 받을 수 있으면 받는다(처음 한 번, 몇 분) */
    private fun prepareNano() {
        val model = try {
            Generation.getClient()
        } catch (e: Throwable) {
            nanoState = "없음(" + e.javaClass.simpleName + ")"
            return
        }
        try {
            runBlocking {
                when (model.checkStatus()) {
                    FeatureStatus.AVAILABLE -> nanoState = "사용"
                    FeatureStatus.DOWNLOADABLE, FeatureStatus.DOWNLOADING -> {
                        say("Gemini Nano 받는 중…")
                        model.download().collect { st ->
                            when (st) {
                                is DownloadStatus.DownloadCompleted -> nanoState = "사용(받음)"
                                is DownloadStatus.DownloadFailed -> nanoState = "받기 실패: " + st.e.message
                                else -> Unit
                            }
                        }
                    }
                    else -> nanoState = "이 기기는 지원 안 함"
                }
            }
        } catch (e: Throwable) {
            nanoState = "확인 실패(" + e.javaClass.simpleName + ": " + (e.message ?: "") + ")"
        }
        if (nanoState.startsWith("사용")) nano = model
    }

    /** 줄 결과(읽기 1, 위에서 아래로)와 사진을 Nano에 주고 약 표를 받아 result.nano(글 그대로)에 둔다 */
    private fun askNano(f: File, result: JSONObject) {
        val model = nano ?: return
        val arr = result.optJSONArray("lines") ?: JSONArray()
        val lines = (0 until arr.length()).map { arr.getJSONObject(it) }
            .filter { it.optInt("p", 1) == 1 }
            .sortedWith(compareBy({ it.optDouble("y", 0.0) }, { it.optDouble("x", 0.0) }))
            .map { it.optString("text") }
        var ocr = lines.joinToString("\n")
        if (ocr.length > OCR_MAX) ocr = ocr.take(OCR_MAX)
        val bmp = try {
            smallBitmap(f)
        } catch (e: Exception) {
            null
        }
        val started = System.currentTimeMillis()
        repeat(NANO_TRIES) { n ->
            try {
                val prompt = PROMPT + ocr
                val req = if (bmp != null) {
                    generateContentRequest(ImagePart(bmp), TextPart(prompt)) { temperature = 0.1f }
                } else {
                    generateContentRequest(TextPart(prompt)) { temperature = 0.1f }
                }
                val text = runBlocking { model.generateContent(req) }.candidates.firstOrNull()?.text ?: ""
                result.put("nano", text).put("nanoMs", System.currentTimeMillis() - started)
                if (bmp == null) result.put("nanoNoImage", true)
                return
            } catch (e: Exception) {
                // 앱마다 추론 횟수 한도가 있다: 잠깐 쉬고 다시
                result.put("nanoError", e.javaClass.simpleName + ": " + (e.message ?: ""))
                if (n < NANO_TRIES - 1) Thread.sleep(5_000L * (n + 1))
            }
        }
    }

    /** 긴 변 NANO_SIDE 픽셀로 줄인 사진(돌림 정보 반영) */
    private fun smallBitmap(f: File): Bitmap = ImageDecoder.decodeBitmap(ImageDecoder.createSource(f)) { dec, info, _ ->
        val w = info.size.width
        val h = info.size.height
        val k = NANO_SIDE.toFloat() / maxOf(w, h)
        if (k < 1f) dec.setTargetSize((w * k).toInt(), (h * k).toInt())
        dec.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
    }

    private companion object {
        const val OCR_MAX = 2500
        const val NANO_TRIES = 3
        const val NANO_SIDE = 1024
        const val PROMPT = "이 사진은 한국 약국의 약봉투나 병원 처방전입니다. 아래 글자 인식 결과에는 오타·빠진 숫자가 있을 수 있으니 " +
            "사진을 함께 보고, 처방된 약마다 이름(함량 포함), 1회 투약량, 단위(정·캡슐·mL·g·포), 1일 투여 횟수, 총 투약 일수를 읽으세요. " +
            "사진에서 확인할 수 없는 값은 null로 두고 지어내지 마세요. 조제일자(없으면 교부일)는 YYYY-MM-DD. " +
            "JSON 하나로만 답하세요: {\"received\":\"YYYY-MM-DD 또는 null\",\"meds\":" +
            "[{\"name\":\"\",\"amount\":1,\"unit\":\"정\",\"times\":3,\"days\":5}]}\n" +
            "글자 인식 결과:\n"
        const val DONE = "_done.json"
        const val MODEL_WAIT_TRIES = 30
        val EXT = setOf("jpg", "jpeg", "png", "webp", "heic")
    }
}
