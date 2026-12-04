package com.yoonmaru.dana.dose

import com.yoonmaru.dana.db.DanaDb
import com.yoonmaru.dana.sync.LocalStore
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId

/** 폰 DB에서 회차 계산에 필요한 것을 읽는다(이 폰의 사람 기준). */
class DoseRepo(private val d: DanaDb) {
    val me: String? get() = d.metaGet(LocalStore.META_ME)

    fun zone(person: String): ZoneId = d.db.query("SELECT time_zone FROM person WHERE id = ?", arrayOf(person)).use {
        if (it.moveToFirst()) runCatching { ZoneId.of(it.getString(0)) }.getOrNull() ?: SEOUL else SEOUL
    }

    /** 아이 폰이면 child_phone, 아니면 self(기록의 entered_via) */
    fun via(person: String): String = d.db.query("SELECT phone_kind FROM person WHERE id = ?", arrayOf(person)).use {
        if (it.moveToFirst() && it.getString(0) == "child") "child_phone" else "self"
    }

    fun schedules(person: String): List<DosePlanner.Schedule> = d.db.query(
        "SELECT s.id, s.bundle_id, s.slot, s.fixed_time, s.alert_mode, s.starts_on, s.ends_on FROM dose_schedule s " +
            "JOIN med_bundle b ON b.id = s.bundle_id " +
            "WHERE s.person_id = ? AND s.deleted_at IS NULL AND b.deleted_at IS NULL AND b.status = 'active'",
        arrayOf(person)
    ).use { c ->
        generateSequence { if (c.moveToNext()) c else null }.map {
            DosePlanner.Schedule(
                id = it.getString(0),
                bundleId = it.getString(1),
                slot = it.getString(2),
                fixedTime = it.getString(3)?.let(LocalTime::parse),
                alertMode = it.getString(4) ?: "sound",
                startsOn = LocalDate.parse(it.getString(5)),
                endsOn = it.getString(6)?.let(LocalDate::parse)
            )
        }.toList()
    }

    fun lifeTime(person: String): Map<String, LocalTime> = d.db.query(
        "SELECT slot, at_time FROM life_time WHERE person_id = ? AND deleted_at IS NULL",
        arrayOf(person)
    ).use { c ->
        generateSequence { if (c.moveToNext()) c.getString(0) to LocalTime.parse(c.getString(1)) else null }.toMap()
    }

    fun busy(person: String): List<DosePlanner.Busy> = d.db.query(
        "SELECT weekdays, start_time, end_time FROM busy_window WHERE person_id = ? AND deleted_at IS NULL",
        arrayOf(person)
    ).use { c ->
        generateSequence {
            if (c.moveToNext()) {
                DosePlanner.Busy(c.getInt(0), LocalTime.parse(c.getString(1)), LocalTime.parse(c.getString(2)))
            } else {
                null
            }
        }.toList()
    }

    /** 회차의 상태와 미룬 시각(없으면 null) */
    fun state(occurrenceId: String): Pair<String, Long?>? = d.db.query(
        "SELECT status, moved_at FROM dose_occurrence WHERE id = ?",
        arrayOf(occurrenceId)
    ).use { if (it.moveToFirst()) it.getString(0) to (if (it.isNull(1)) null else it.getLong(1)) else null }

    fun plan(person: String, date: LocalDate): List<DosePlanner.Occurrence> =
        DosePlanner.plan(date, zone(person), schedules(person), lifeTime(person), busy(person))

    companion object {
        val SEOUL: ZoneId = ZoneId.of("Asia/Seoul")
    }
}
