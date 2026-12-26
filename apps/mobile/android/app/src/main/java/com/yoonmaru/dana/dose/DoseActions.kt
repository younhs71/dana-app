package com.yoonmaru.dana.dose

import android.app.AlarmManager
import android.content.Context
import com.yoonmaru.dana.db.DanaDb
import com.yoonmaru.dana.sync.Convert
import com.yoonmaru.dana.sync.LocalStore
import java.time.LocalDate
import org.json.JSONObject

/** 복용 결과 쓰기. 화면(브리지)과 알림 버튼이 같은 함수를 쓴다. 결과는 4가지뿐(R8). */
object DoseActions {
    fun find(repo: DoseRepo, person: String, occurrenceId: String): DosePlanner.Occurrence? {
        val today = LocalDate.now(repo.zone(person))
        return (-1L..1L).asSequence()
            .flatMap { repo.plan(person, today.plusDays(it)).asSequence() }
            .firstOrNull { it.id == occurrenceId }
    }

    /**
     * D-617-02: 알림 버튼(먹었어요 · 조금 있다가)은 아직 답이 없거나 미룬 회차에만 쓴다.
     * 이미 '먹었어요'·'안 먹어요'로 적힌 회차는 지난 알림 버튼이 덮어쓰지 않는다(바꾸려면 대화방에서 고치기).
     */
    fun notificationMayAnswer(status: String?): Boolean = AlarmRules.buttonMayAnswer(status)

    fun taken(context: Context, occurrenceId: String, takenAt: Long, person: String? = null) {
        write(context, occurrenceId, person) { it.put("status", "taken").put("taken_at", Convert.millisToIso(takenAt)) }
    }

    fun notTaken(context: Context, occurrenceId: String, person: String? = null) {
        write(context, occurrenceId, person) { it.put("status", "not_taken").put("taken_at", JSONObject.NULL) }
    }

    fun postpone(context: Context, occurrenceId: String, minutes: Long, person: String? = null) {
        val at = System.currentTimeMillis() + minutes * 60_000
        write(context, occurrenceId, person) { it.put("status", "postponed").put("moved_at", Convert.millisToIso(at)) }
        if (person != null && person != DoseRepo(DanaDb.get(context)).me) return // 남의 회차는 이 폰에서 울리지 않는다
        // D-1226-22: 미리 알림 · 다시 묻기 알람도 바로 미룬 시각에 맞춘다(방금 울린 다른 회차를 또 울리지 않게 lateOk=false)
        runCatching { AlarmScheduler.reschedule(context, lateOk = false) }
        // 자정을 넘긴 어제 회차는 다시 걸기 범위(오늘부터) 밖이라 이 회차의 본 알람은 늘 직접 건다
        val am = context.getSystemService(AlarmManager::class.java)
        val repo = DoseRepo(DanaDb.get(context))
        val quiet = repo.me?.let { find(repo, it, occurrenceId)?.quiet } ?: false
        val due = repo.state(occurrenceId)?.second ?: at
        AlarmScheduler.set(context, am, at, occurrenceId, occurrenceId.hashCode() and 0x7fffffff, quiet, due)
    }

    /** person이 이 폰의 사람이 아니면 보호자가 대신 적는 것(entered_via=guardian, '엄마가 대신') */
    private fun write(context: Context, occurrenceId: String, person: String?, fill: (JSONObject) -> Unit) {
        val d = DanaDb.get(context)
        val repo = DoseRepo(d)
        val me = repo.me ?: return
        val who = person ?: me
        val o = find(repo, who, occurrenceId) ?: return
        val row = JSONObject()
            .put("id", o.id)
            .put("person_id", who)
            .put("schedule_id", o.scheduleId)
            .put("bundle_id", o.bundleId)
            .put("local_date", o.localDate.toString())
            .put("planned_at", Convert.millisToIso(o.plannedAtMillis))
            .put("entered_by", me)
            .put("entered_via", if (who == me) repo.via(me) else "guardian")
            .put("quiet_forced", o.quietForced)
            .put("late_entry", false)
        fill(row)
        LocalStore(d).write("dose_occurrence", row)
        // D-617-02: 답한 회차의 알림은 서랍에서 지운다(미뤘으면 미룬 시각에 다시 울린다)
        if (who == me) runCatching { DoseNotifier.cancel(context, occurrenceId) }
    }
}
