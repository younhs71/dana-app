package com.yoonmaru.dana.sync

import org.json.JSONObject

/** 보내기 판단(순수, JVM 시험 대상) */
object SendRules {
    /**
     * 서버로 보내는 동안 폰에서 같은 줄을 또 고쳤으면 그새 바뀐 칸만. 보낸 그대로면 null(보낼 줄을 지운다).
     * 보낸 뒤에 합쳐진 줄을 그냥 지우면 사람이 마지막에 누른 답이 서버에 안 간다
     */
    fun later(sentOp: String, sent: String, nowOp: String, now: String): JSONObject? {
        if (sentOp == nowOp && sent == now) return null
        val before = JSONObject(sent)
        val after = JSONObject(now)
        val more = JSONObject()
        after.keys().forEach { k ->
            val same = before.has(k) && before.get(k).toString() == after.get(k).toString()
            if (!same || k == "id" || k == "person_id") more.put(k, after.get(k))
        }
        val changed = more.keys().asSequence().any { it != "id" && it != "person_id" }
        return if (changed || sentOp != nowOp) more else null
    }
}
