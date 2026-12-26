package com.yoonmaru.dana.sync

import com.yoonmaru.dana.Knobs
import com.yoonmaru.dana.db.DanaDb
import java.time.LocalDate

/**
 * 폰 사본은 최근 며칠(설정 phone_keep_days, 기본 90일) + 쓰는 약만(보안설계서 10장). 원본은 서버에 있다.
 * 하루 한 번, 받기가 끝난 뒤. 아직 못 보낸 줄(outbox)은 지우지 않는다.
 * 오래 써도 폰 DB와 화면이 무거워지지 않게 하는 몫도 있다(아키텍처 7장).
 */
object Retention {
    private const val META = "pruned_on"
    private val BY_DATE = listOf("dose_occurrence", "symptom_record", "no_symptom_day", "dose_exception")
    private val BY_TIME = listOf("chat_message", "prn_dose", "med_change")

    fun pruneDaily(d: DanaDb, today: LocalDate = LocalDate.now()) {
        if (d.metaGet(META) == today.toString()) return
        prune(d, today)
        d.metaPut(META, today.toString())
    }

    fun prune(d: DanaDb, today: LocalDate) {
        val cut = today.minusDays(Knobs.load(d).phoneKeepDays.toLong())
        val cutDate = cut.toString()
        val cutMillis = cut.toEpochDay() * 86_400_000L
        val pending = "id NOT IN (SELECT row_id FROM outbox)"
        for (t in BY_DATE) {
            if (d.columns[t]?.containsKey("local_date") != true) continue
            d.db.delete(t, "local_date < ? AND $pending", arrayOf(cutDate))
        }
        for (t in BY_TIME) {
            val col = if (t == "prn_dose") "taken_at" else "created_at"
            if (d.columns[t]?.containsKey(col) != true) continue
            d.db.delete(t, "$col < ? AND $pending", arrayOf(cutMillis))
        }
    }
}
