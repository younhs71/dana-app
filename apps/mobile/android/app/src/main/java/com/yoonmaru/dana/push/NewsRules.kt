package com.yoonmaru.dana.push

import java.time.LocalTime

/** 어떤 소식을 이 폰 알림으로 띄울지(순수 함수, JVM 단위 시험 대상) */
object NewsRules {
    private val ID = Regex("[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}")

    /** 보호자 알림 줄(alert:종류:…:{받을 보호자 id})은 끝이 이 폰 사람일 때만. 보호자가 둘이면 줄도 둘이라 두 번 뜨던 것 */
    fun forMe(subjectKey: String?, me: String): Boolean {
        if (subjectKey == null || !subjectKey.startsWith("alert:")) return true
        val to = subjectKey.substringAfterLast(':')
        return !ID.matches(to) || to == me
    }

    /** D-1226-12: 가족으로 이어지기([linkedAt], 서버 시각) 전 소식은 알리지 않는다. 대화방에는 그대로 보인다 */
    fun afterLink(at: Long, linkedAt: Long?): Boolean = linkedAt == null || at >= linkedAt

    /** 조용한 시간 안인가. 22:00~07:00처럼 밤 12시를 넘는 때도 센다. 시작과 끝이 같으면 조용한 시간 없음 */
    fun quietAt(now: LocalTime, start: LocalTime, end: LocalTime): Boolean = when {
        start == end -> false
        start < end -> now >= start && now < end
        else -> now >= start || now < end
    }

    /** D-1226-10 응원 알림 글. 응원은 사람이 직접 쓴 말이라 약 이름이 있을 수 있어 내용은 넣지 않는다(R22) */
    fun cheerTitle(guardian: String?): String = "${guardian?.trim().orEmpty().ifEmpty { "가족" }}의 응원이 왔어요"
}
