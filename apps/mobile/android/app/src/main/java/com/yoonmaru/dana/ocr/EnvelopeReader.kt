package com.yoonmaru.dana.ocr

import android.content.Context
import android.net.Uri
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.korean.KoreanTextRecognizerOptions
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.TimeUnit

/**
 * 약봉투 사진 글자 읽기(MA2a). 폰 안 모델(ML Kit 한글, 앱에 묶음)만 쓰고 사진·글을 밖으로 보내지 않는다.
 * 찍은 사진은 캐시에 잠깐 두었다가 읽은 뒤 바로 지운다(보안설계서 8장).
 * 돌려주는 것: 줄마다 글과 자리(x·y·h). 줄 묶기·약 이름 고르기는 화면 쪽(envelope.ts)이 한다.
 */
object EnvelopeReader {
    const val FILE = "envelope.jpg"

    fun photoFile(context: Context): File = File(context.cacheDir, FILE)

    fun read(context: Context, uri: Uri): JSONArray {
        val recognizer = TextRecognition.getClient(KoreanTextRecognizerOptions.Builder().build())
        try {
            val image = InputImage.fromFilePath(context, uri)
            val text = Tasks.await(recognizer.process(image), 30, TimeUnit.SECONDS)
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
            photoFile(context).delete()
        }
    }
}
