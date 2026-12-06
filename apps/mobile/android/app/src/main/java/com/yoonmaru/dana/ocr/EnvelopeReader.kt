package com.yoonmaru.dana.ocr

import android.content.Context
import android.net.Uri
import com.google.android.gms.common.moduleinstall.ModuleInstall
import com.google.android.gms.common.moduleinstall.ModuleInstallRequest
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.common.MlKitException
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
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
 * 돌려주는 것: 줄마다 글과 자리(x·y·h). 줄 묶기·약 이름 고르기는 화면 쪽(envelope.ts)이 한다.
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
    fun read(context: Context, uri: Uri, keepPhoto: Boolean = false, checkModule: Boolean = true): JSONArray {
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
            val text = try {
                Tasks.await(recognizer.process(image), 30, TimeUnit.SECONDS)
            } catch (e: java.util.concurrent.ExecutionException) {
                val cause = e.cause
                if (cause is MlKitException && cause.errorCode == MlKitException.UNAVAILABLE) throw ModelNotReady()
                throw e
            }
            val out = JSONArray()
            for (block in text.textBlocks) {
                for (line in block.lines) {
                    val box = line.boundingBox ?: continue
                    out.put(
                        JSONObject()
                            .put("text", line.text)
                            .put("x", box.left)
                            .put("y", box.top)
                            .put("h", box.height())
                    )
                }
            }
            return out
        } finally {
            recognizer.close()
            if (!keepPhoto) photoFile(context).delete()
        }
    }
}
