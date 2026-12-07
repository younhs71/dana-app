package com.yoonmaru.dana.ocreval

import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.widget.ScrollView
import android.widget.TextView
import androidx.activity.result.IntentSenderRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import com.google.mlkit.genai.common.DownloadStatus
import com.google.mlkit.genai.common.FeatureStatus
import com.google.mlkit.genai.prompt.Generation
import com.google.mlkit.genai.prompt.GenerativeModel
import com.google.mlkit.vision.documentscanner.GmsDocumentScannerOptions
import com.google.mlkit.vision.documentscanner.GmsDocumentScanning
import com.google.mlkit.vision.documentscanner.GmsDocumentScanningResult
import com.yoonmaru.dana.ocr.EnvelopeReader
import com.yoonmaru.dana.ocr.NanoReader
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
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

    // 스캔 모드(--ez scan true): 문서 스캐너로 찍은 사진을 dana-ocr/scan 에 차례로 저장(취소하면 끝)
    private var scanned = 0
    private val scanLauncher = registerForActivityResult(
        ActivityResultContracts.StartIntentSenderForResult()
    ) { r ->
        val uri = r.data?.let { GmsDocumentScanningResult.fromActivityResultIntent(it) }
            ?.pages?.firstOrNull()?.imageUri
        if (r.resultCode != RESULT_OK || uri == null) {
            File(File(filesDir, "dana-ocr"), "scan/_done.json")
                .writeText(JSONObject().put("photos", scanned).toString())
            say("스캔 끝: ${scanned}장 저장. 노트북 창에서 Enter를 눌러 주세요")
            return@registerForActivityResult
        }
        val dir = File(File(filesDir, "dana-ocr"), "scan").apply { mkdirs() }
        scanned++
        val name = "SCAN_%02d_%s.jpg".format(scanned, SimpleDateFormat("HHmmss", Locale.US).format(Date()))
        contentResolver.openInputStream(uri)!!.use { i -> File(dir, name).outputStream().use { i.copyTo(it) } }
        say("$scanned. $name 저장")
        startScan()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        log = TextView(this).apply { setPadding(32, 32, 32, 32) }
        setContentView(ScrollView(this).apply { addView(log) })
        if (intent.getBooleanExtra("scan", false)) {
            File(File(filesDir, "dana-ocr"), "scan").deleteRecursively()
            say("문서 스캐너로 약봉투·처방전을 한 장씩 찍어 주세요. 다 찍으면 스캐너에서 뒤로 가기(취소)")
            startScan()
            return
        }
        Thread { runAll() }.start()
    }

    private fun startScan() {
        GmsDocumentScanning.getClient(
            GmsDocumentScannerOptions.Builder()
                .setScannerMode(GmsDocumentScannerOptions.SCANNER_MODE_FULL)
                .setGalleryImportAllowed(false)
                .setPageLimit(1)
                .setResultFormats(GmsDocumentScannerOptions.RESULT_FORMAT_JPEG)
                .build()
        ).getStartScanIntent(this)
            .addOnSuccessListener { scanLauncher.launch(IntentSenderRequest.Builder(it).build()) }
            .addOnFailureListener { say("스캐너를 열지 못했어요: ${it.message}") }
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

    /** 줄 결과와 사진을 Nano에 주고 약 표를 받아 result.nano(글 그대로)에 둔다(앱과 같은 NanoReader) */
    private fun askNano(f: File, result: JSONObject) {
        val model = nano ?: return
        val started = System.currentTimeMillis()
        val text = NanoReader.ask(model, f, result.optJSONArray("lines") ?: JSONArray())
        if (text != null) {
            result.put("nano", text).put("nanoMs", System.currentTimeMillis() - started)
        } else {
            result.put("nanoError", "Nano 답 없음")
        }
    }

    private companion object {
        const val DONE = "_done.json"
        const val MODEL_WAIT_TRIES = 30
        val EXT = setOf("jpg", "jpeg", "png", "webp", "heic")
    }
}
