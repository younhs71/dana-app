package com.yoonmaru.dana.dose

import com.yoonmaru.dana.db.DanaDb
import java.time.Instant

/** 밤 정리(S8a) 알림을 누구 기록으로, 언제 울릴지(순수 함수, JVM 단위 시험 대상) */
object NightRules {
    /** 이 폰이 챙기는 사람. manage = 대신 적기가 켜져 있음 */
    data class Cared(val person: String, val manage: Boolean)

    /** 밤 정리를 할 사람. 없으면(null) 이 폰은 밤 정리를 울리지 않는다 */
    data class Subject(val person: String, val guardian: Boolean)

    /**
     * 화면 subjects()와 같은 규칙: 챙기는 사람이 있으면 보호자 폰 = 그 사람 기록(S8g), 없으면 본인 기록(S8).
     * 보기만 하는 보호자(명세 D-1226-28) · 아이 폰 · 챙기던 가족이 없어진 보호자 폰(G5e)은 울리지 않는다
     */
    fun subject(me: String, child: Boolean, cared: List<Cared>, wasGuardian: Boolean): Subject? = when {
        child -> null
        cared.isNotEmpty() -> cared.firstOrNull { it.manage }?.let { Subject(it.person, true) }
        wasGuardian -> null
        else -> Subject(me, false)
    }

    /** 기록 없는 약이 있거나 몸 기록이 없는 날만. 다 적은 날은 울리지 않는다 */
    fun due(openDoses: Int, body: Int): Boolean = openDoses > 0 || body == 0

    /** 보호자 폰은 누구 이야기인지 이름을 앞에(약 · 병 이름은 넣지 않는다 R22) */
    fun title(name: String?): String = "${name?.trim().orEmpty()} 오늘 정리할 시간이에요".trim()

    fun text(openDoses: Int): String = if (openDoses > 0) "약 기록이 없는 것 ${openDoses}개" else "오늘 몸 상태 아직 없음"

    /**
     * 보호자 폰이 셀 약인가. 아직 안 온 시각과 등록 전 시각은 밤 정리 화면에서 적을 수 없으니 빠진 것이 아니다
     * [at] 먹을 때(미뤘으면 미룬 때)
     */
    fun missing(status: String?, at: Long, beforeMade: Boolean, now: Long): Boolean =
        blank(status) && at <= now && !(status == null && beforeMade)

    /** 먹었어요 · 안 먹었어요로 적지 않은 회차(자정 뒤 서버가 닫은 '기록 없음'도 남은 것) */
    fun blank(status: String?): Boolean = status != "taken" && status != "not_taken"
}

/** 밤 정리에 필요한 것을 폰 DB에서 읽는다 */
class NightClose(private val d: DanaDb) {
    private val repo = DoseRepo(d)

    data class Left(val openDoses: Int, val body: Int) {
        val due get() = NightRules.due(openDoses, body)
    }

    fun subject(): NightRules.Subject? {
        val me = repo.me ?: return null
        val cared = d.db.query(
            "SELECT person_id, permission FROM care_link WHERE guardian_id = ? AND person_id != ? " +
                "AND deleted_at IS NULL ORDER BY sort_order, created_at",
            arrayOf(me, me)
        ).use { c ->
            generateSequence { if (c.moveToNext()) c else null }
                .map { NightRules.Cared(it.getString(0), it.getString(1) == "manage") }
                .toList()
        }
        // 끊긴 연결 줄은 폰에 남지 않는다 → 보호자였다는 것을 적어 둔다
        if (cared.isNotEmpty() && d.metaGet(META_GUARDIAN) != me) d.metaPut(META_GUARDIAN, me)
        val was = cared.isEmpty() && d.metaGet(META_GUARDIAN) == me && !patient(me)
        return NightRules.subject(me, repo.via(me) == "child_phone", cared, was)
    }

    /** 자기 기록으로 시작한 환자인가(서버 is_patient와 같은 규칙). 가족을 잠깐 챙겼어도 자기 밤 정리는 울린다 */
    private fun patient(me: String): Boolean = d.db.query(
        "SELECT (SELECT count(*) FROM medication WHERE person_id = ?) + " +
            "(SELECT count(*) FROM consent WHERE person_id = ? AND kind = 'share')",
        arrayOf(me, me)
    ).use { it.moveToFirst() && it.getInt(0) > 0 }

    /** [now]가 든 날에 남은 것 */
    fun left(who: NightRules.Subject, now: Long): Left {
        val person = who.person
        val today = Instant.ofEpochMilli(now).atZone(repo.zone(person)).toLocalDate()
        val made = if (who.guardian) repo.madeAt(person) else emptyMap()
        val open = repo.plan(person, today).count { o ->
            val st = repo.state(o.id)
            if (who.guardian) {
                NightRules.missing(st?.first, st?.second ?: o.plannedAtMillis, DosePlanner.beforeMade(o, made), now)
            } else {
                NightRules.blank(st?.first)
            }
        }
        val body = d.db.query(
            "SELECT (SELECT count(*) FROM symptom_record " +
                "WHERE person_id = ? AND local_date = ? AND deleted_at IS NULL) + " +
                "(SELECT count(*) FROM no_symptom_day WHERE person_id = ? AND local_date = ? AND deleted_at IS NULL)",
            arrayOf(person, today.toString(), person, today.toString())
        ).use { if (it.moveToFirst()) it.getInt(0) else 0 }
        return Left(open, body)
    }

    fun name(person: String): String? =
        d.db.query("SELECT display_name FROM person WHERE id = ?", arrayOf(person)).use {
            if (it.moveToFirst()) it.getString(0) else null
        }

    private companion object {
        const val META_GUARDIAN = "night.guardian"
    }
}
