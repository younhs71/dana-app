package com.yoonmaru.dana.push

import org.json.JSONArray
import org.json.JSONObject

/** N3i 초대 소식(서버 invites_account.py가 방에 남긴 줄)의 열쇠 읽기 · 살아 있는 초대 고르기. 순수 함수(JVM 단위 시험 대상) */
object InviteNews {
    private val KEY = Regex("^invite:(in|ack):([0-9a-f-]{36})$")

    fun idOf(subjectKey: String?): String? = subjectKey?.let { KEY.find(it) }?.groupValues?.get(2)

    /** /v1/invites/inbox 답에서: 받아서 아직 답하지 않은 초대 + 내가 보냈고 확인만 남은 초대 */
    fun live(inbox: String): Set<String> {
        val o = JSONObject(inbox)
        val got = ids(o.optJSONArray("incoming")) { true }
        return got + ids(o.optJSONArray("sent")) { it.optString("state") == "confirm" }
    }

    private fun ids(list: JSONArray?, keep: (JSONObject) -> Boolean): Set<String> {
        if (list == null) return emptySet()
        return (0 until list.length())
            .map { list.getJSONObject(it) }
            .filter(keep)
            .map { it.getString("invite_id") }
            .toSet()
    }
}
