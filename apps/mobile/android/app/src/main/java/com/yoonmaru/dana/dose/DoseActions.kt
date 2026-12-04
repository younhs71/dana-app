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

    fun taken(context: Context, occurrenceId: String, takenAt: Long) = write(context, occurrenceId) {
        it.put("status", "taken").put("taken_at", Convert.millisToIso(takenAt))
    }

    fun notTaken(context: Context, occurrenceId: String) = write(context, occurrenceId) {
        it.put("status", "not_taken").put("taken_at", JSONObject.NULL)
    }

    fun postpone(context: Context, occurrenceId: String, minutes: Long) {
        val at = System.currentTimeMillis() + minutes * 60_000
        write(context, occurrenceId) { it.put("status", "postponed").put("moved_at", Convert.millisToIso(at)) }
        val am = context.getSystemService(AlarmManager::class.java)
        val repo = DoseRepo(DanaDb.get(context))
        val quiet = repo.me?.let { find(repo, it, occurrenceId)?.quiet } ?: false
        AlarmScheduler.set(context, am, at, occurrenceId, occurrenceId.hashCode() and 0x7fffffff, quiet)
    }

    private fun write(context: Context, occurrenceId: String, fill: (JSONObject) -> Unit) {
        val d = DanaDb.get(context)
        val repo = DoseRepo(d)
        val me = repo.me ?: return
        val o = find(repo, me, occurrenceId) ?: return
        val row = JSONObject()
            .put("id", o.id)
            .put("person_id", me)
            .put("schedule_id", o.scheduleId)
            .put("bundle_id", o.bundleId)
            .put("local_date", o.localDate.toString())
            .put("planned_at", Convert.millisToIso(o.plannedAtMillis))
            .put("entered_by", me)
            .put("entered_via", repo.via(me))
            .put("quiet_forced", o.quietForced)
            .put("late_entry", false)
        fill(row)
        LocalStore(d).write("dose_occurrence", row)
    }
}
