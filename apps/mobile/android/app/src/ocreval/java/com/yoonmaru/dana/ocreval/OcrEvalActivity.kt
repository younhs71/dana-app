package com.yoonmaru.dana.ocreval

import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import com.yoonmaru.dana.ocr.EnvelopeReader
import java.io.File
import org.json.JSONObject

/**
 * OCR 시험 모드(ocreval 빌드에만, 데스크탑 에뮬레이터용).
 * 앱 내부 저장소(files/dana-ocr/in)의 사진을 이름 순서로 앱과 똑같은 EnvelopeReader로 읽어
 * dana-ocr/out/<사진 이름>.lines.json 에 줄 결과를 쓴다. 다 읽으면 out/_done.json.
 * 해석(parseEnvelope)은 같은 envelope.ts를 데스크탑에서 돌려 맞춘다(scripts/ocr_eval/parse.mts).
 * 읽기 1·2·3(원본·잘라 키우기·대비)을 모두 남겨, 어느 조합이 나은지 parse.mts --passes로 잰다.
 * 이미 결과가 있는 사진은 건너뛰므로 중간에 멈춰도 다시 켜면 이어 읽는다.
 * 사진은 adb run-as(디버그 빌드만 됨)로 앱 권한으로 넣고 뺀다. 안드로이드 11+에서 adb가 Android/data에 넣은 파일은 앱에 안 보인다.
 * 켜기: adb shell am start -n com.yoonmaru.dana/.ocreval.OcrEvalActivity (scripts/ocr_eval/run.*)
 */
class OcrEvalActivity : AppCompatActivity() {
    private lateinit var log: TextView
    private var modelMissing = false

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
        var ok = 0
        var failed = 0
        for ((i, f) in photos.withIndex()) {
            val out = File(outDir, f.name + ".lines.json")
            if (out.exists()) {
                ok++
                continue
            }
            val result = readOne(f)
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
                    passes = setOf(1, 2, 3)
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

    private companion object {
        const val DONE = "_done.json"
        const val MODEL_WAIT_TRIES = 30
        val EXT = setOf("jpg", "jpeg", "png", "webp", "heic")
    }
}
