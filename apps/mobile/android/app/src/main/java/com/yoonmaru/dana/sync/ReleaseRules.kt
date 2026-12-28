package com.yoonmaru.dana.sync

import org.json.JSONObject

/**
 * 풀린 폰의 규칙(WDR-1, 명세 v4.106 '이전 폰이 서버에 닿을 때' · D-1226-58). 순수 함수라 JVM 단위 시험으로 확인한다.
 * 서버는 풀린 폰의 요청에 DEV0003과 함께 까닭(reason) · 때(revoked_at) · 새 폰(new_phone) · 올려도 되는지(upload)를 준다.
 */
object ReleaseRules {
    /** 같은 사람이 새 폰으로 옮김(번호 · QR로 / 계정으로) */
    private val MOVED = setOf("transfer", "account")

    fun moved(reason: String?): Boolean = reason in MOVED

    /** 화면에 남은 옛 버튼을 이제야 눌렀나: 새 폰으로 옮겨 비웠고([gone]) 아직 까닭 화면에서 [확인]을 누르지 않은 폰 */
    fun tooLate(gone: Boolean, reason: String?): Boolean = gone && moved(reason)

    /** 화면에 넘길 까닭. 옛 서버의 답이거나 읽지 못하면 까닭을 모르는 것으로 */
    fun why(body: String): JSONObject {
        val o = runCatching { JSONObject(body) }.getOrDefault(JSONObject())
        val out = JSONObject().put("reason", text(o, "reason") ?: "unknown")
        for (key in listOf("revoked_at", "new_phone")) text(o, key)?.let { out.put(key, it) }
        return out
    }

    /** 안 보낸 기록을 올려도 되는가: 서버가 된다고 했고 까닭이 '옮김'일 때만. 지워진 사람의 기록은 올리지 않는다 */
    fun mayUpload(body: String): Boolean {
        val o = runCatching { JSONObject(body) }.getOrNull() ?: return false
        return o.optBoolean("upload") && moved(text(o, "reason"))
    }

    /** 옮기기를 마치지 않아 접은 새 폰(기한이 지남 · 이전 폰에서 멈춤). 여기서 울린 적이 없으니 N5i도 띄우지 않는다 */
    fun neverRang(reason: String?): Boolean = reason == "expired" || reason == "refused"

    /** N5i 알림 글(제목 · 본문). 약 이름 · 가족 이름은 넣지 않는다 */
    fun notice(reason: String?): Pair<String, String> = if (moved(reason)) {
        "새 폰으로 옮겼어요" to "이 폰에서는 더 이상 알람이 오지 않아요."
    } else {
        "이 폰의 약 알람이 꺼졌어요" to "눌러서 까닭 보기"
    }

    enum class Sent {
        /** 남은 줄이 있다: 이어서 */
        MORE,

        /** 다 올렸다 */
        DONE,

        /** 못 닿았거나 서버가 잠시 멈춤: 다음에 다시 */
        RETRY,

        /** 서버가 이 폰의 기록을 더 받지 않는다 */
        REFUSED
    }

    /** 마지막 올리기의 답. 답이 없으면 status = null */
    fun afterSend(status: Int?, last: Boolean): Sent = when (status) {
        200 -> if (last) Sent.DONE else Sent.MORE
        401 -> Sent.REFUSED
        else -> Sent.RETRY
    }

    private fun text(o: JSONObject, key: String): String? = (o.opt(key) as? String)?.ifBlank { null }
}
