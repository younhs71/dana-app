package com.yoonmaru.dana

import android.content.Context
import com.yoonmaru.dana.db.DanaDb
import org.json.JSONArray
import org.json.JSONObject

/**
 * 운영자가 바꾸는 설정값 가운데 폰(Kotlin)이 쓰는 것(데이터 사전 v4.27 '설정 키 레지스트리' S4).
 * 앱을 열 때 판 확인(/v1/app/version) 응답의 settings를 폰 DB에 적어 두고, 알람을 걸 때 읽는다.
 * 받은 적이 없거나 범위 밖이면 기본값 — 잘못된 값이 약 알람을 막지 않게 서버와 같은 범위를 폰에서도 한 번 더 본다
 * (서버 knobs.py와 같은지는 서버 시험 test_settings_s0이 본다).
 */
data class Knobs(
    val lateWindowMin: Int,
    val laterMinutes: Int,
    val preMins: List<Int>,
    val againMins: List<Int>,
    val eveningHour: Int,
    val careHorizonDays: Int,
    val medEndDaysBefore: Int,
    val phoneKeepDays: Int,
    val riskFrom: Int = 4,
    val elderAskMins: List<Int> = listOf(30, 60),
    val handoverRetryDays: Int = 7
) {
    private data class Num(val key: String, val default: Int, val range: IntRange) {
        fun of(o: JSONObject): Int = (o.opt(key) as? Int)?.takeIf { it in range } ?: default
    }

    private data class Choice(val key: String, val default: List<Int>, val range: IntRange, val count: IntRange) {
        fun of(o: JSONObject): List<Int> {
            val raw = o.opt(key) as? JSONArray ?: return default
            val got = (0 until raw.length()).mapNotNull { raw.opt(it) as? Int }
            val ok = got.size == raw.length() && got.size in count && got.all { it in range }
            return if (ok && got.toSet().size == got.size) got.sorted() else default
        }
    }

    companion object {
        private const val META = "knobs"
        private val LATE_WINDOW = Num("late_window_min", 30, 30..120)
        private val LATER = Num("later_minutes", 10, 5..30)
        private val PRE = Choice("pre_mins_choices", listOf(5, 10, 15, 30), 5..60, 2..6)
        private val AGAIN = Choice("again_mins_choices", listOf(15, 30, 60), 10..120, 2..4)
        private val EVENING = Num("evening_hour", 20, 18..21)
        private val HORIZON = Num("care_horizon_days", 8, 8..14)
        private val MED_END = Num("med_end_days_before", 3, 2..7)
        private val KEEP = Num("phone_keep_days", 90, 90..365)

        private val RISK = Num("risk_adult_from", 4, 3..5)
        private val HANDOVER = Num("handover_retry_days", 7, 1..30)
        private val ELDER_ASK = Choice("elder_recheck_choices", listOf(30, 60), 10..180, 1..2)

        fun parse(settings: String?): Knobs {
            val o = runCatching { JSONObject(settings.orEmpty()) }.getOrDefault(JSONObject())
            return Knobs(
                LATE_WINDOW.of(o),
                LATER.of(o),
                PRE.of(o),
                AGAIN.of(o),
                EVENING.of(o),
                HORIZON.of(o),
                MED_END.of(o),
                KEEP.of(o),
                RISK.of(o),
                ELDER_ASK.of(o),
                HANDOVER.of(o)
            )
        }

        fun load(d: DanaDb): Knobs = parse(runCatching { d.metaGet(META) }.getOrNull())

        fun load(context: Context): Knobs = runCatching { load(DanaDb.get(context)) }.getOrDefault(parse(null))

        /** 판 확인 응답(200)의 settings를 적어 둔다. 값이 달라졌으면 true(부른 쪽이 알람을 다시 건다) */
        fun note(context: Context, status: Int, body: String): Boolean {
            if (status != 200) return false
            val got = runCatching { JSONObject(body).optJSONObject("settings") }.getOrNull() ?: return false
            val d = DanaDb.get(context)
            val before = load(d)
            d.metaPut(META, got.toString())
            return load(d) != before
        }

        /** 고른 분이 선택지에서 빠졌으면 가장 가까운 것(같으면 작은 것). 고른 적이 없으면 기본값에서 가장 가까운 것 */
        fun pick(saved: Int?, choices: List<Int>, default: Int): Int {
            val want = saved?.takeIf { it > 0 } ?: default
            return choices.minWith(compareBy({ kotlin.math.abs(it - want) }, { it }))
        }
    }
}
