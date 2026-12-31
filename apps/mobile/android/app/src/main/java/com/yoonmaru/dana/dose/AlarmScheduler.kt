package com.yoonmaru.dana.dose

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.database.sqlite.SQLiteDatabase
import android.util.Log
import com.yoonmaru.dana.Knobs
import com.yoonmaru.dana.LocalPrefs
import com.yoonmaru.dana.db.DanaDb
import com.yoonmaru.dana.sync.MoveState
import java.time.LocalDate
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * 앞으로 7일치 약 알람을 건다(서버·네트워크가 없어도 울리게, 테스트계획 1.1-1).
 * K-01(알림 비교검토 v4.0): 2일치만 걸면 앱을 안 여는 사람의 알람이 끊겨서 7일치로 늘리고,
 * 밤 정리와 상관없이 하루 한 번(새벽) 다시 거는 알람을 둔다. 앱 업데이트 뒤에도 다시 건다(매니페스트).
 * 이미 먹었어요·안 먹어요로 끝난 회차는 걸지 않는다. 미룬 회차는 미룬 시각에 건다.
 * 일정·생활 시간이 바뀌거나 받기(pull)가 끝나면, 부팅·시간대 변경 때 다시 부른다.
 */
object AlarmScheduler {
    const val EXTRA_OCCURRENCE = "occurrence"

    const val EXTRA_KIND = "kind"
    const val NIGHT = "night_close"
    const val RECHECK = "recheck"
    const val ELDER = "elder"
    const val EXTRA_RECORD = "record"
    const val EXTRA_K = "k"
    const val PRE = "pre"
    const val AGAIN = "again"
    const val KEEP = "keep"
    const val CARE = "care"
    const val EXTRA_TITLE = "title"
    const val EXTRA_TEXT = "text"
    const val EXTRA_AT = "at"
    private const val META_RANG = "alarm.rang"

    /** 본 알람이 울린 회차 · 시각(폰 DB local_meta, 사본을 비워도 남음) */
    fun rang(d: DanaDb): List<String> = runCatching { d.metaGet(META_RANG) }.getOrNull()
        ?.split('\n')
        ?.filter { it.isNotBlank() }
        ?: emptyList()

    private val rangLock = Any()

    /**
     * 울리는 알람이 맨 먼저 부른다. 7일치 다시 걸기(reschedule)와 같은 자물쇠를 쓰면 그것이 끝날 때까지 울리지 못한다 —
     * 약을 저장하는 동안에는 다시 걸기가 줄지어 있다(D-1226-87). 그래서 자물쇠를 따로 둔다
     */
    fun markRang(d: DanaDb, occurrenceId: String, at: Long) = synchronized(rangLock) {
        val next = AlarmRules.addRang(rang(d), AlarmRules.rangKey(occurrenceId, at))
        runCatching { d.metaPut(META_RANG, next.joinToString("\n")) }
        Unit
    }

    /** 다시 걸기를 뒤에서 하는 줄. 부른 쪽(약 저장 · 알람 화면의 읽기)이 기다리지 않게 */
    private val arm = Executors.newSingleThreadExecutor()
    private val armWaiting = AtomicBoolean(false)

    /** 뒤에서 다시 건다. 아직 시작하지 않은 것이 있으면 그것이 이번 바뀜까지 읽으므로 또 넣지 않는다 */
    fun rescheduleSoon(context: Context) {
        val app = context.applicationContext
        if (!armWaiting.compareAndSet(false, true)) return
        arm.execute {
            armWaiting.set(false)
            runCatching { reschedule(app) }
        }
    }

    /** lateOk=false: 하루 한 번 다시 걸 때는 방금 울린 회차를 늦은 알람으로 또 울리지 않는다 */
    @Synchronized
    fun reschedule(context: Context, lateOk: Boolean = true) {
        val d = DanaDb.get(context)
        val repo = DoseRepo(d)
        val am = context.getSystemService(AlarmManager::class.java)
        // 이 폰의 사람이 없다(지워졌음): 걸어 둔 알람만 거두고 끝
        val me = repo.me ?: return clearAll(context, d, am)
        // WDR-2: 옮기는 중인 새 폰. 마칠 때까지 약 알람은 이전 폰에서만 울린다
        // 새벽 다시 걸기만 남긴다: 앱을 안 열어도 기한이 지났는지 서버에 물어 비우게
        if (MoveState.quiet(d)) {
            stopAll(context)
            return scheduleKeep(context, am, repo.zone(me))
        }
        // 아래에서 실패해도 내일 새벽에 다시 시도하게 '다시 걸기'부터 건다
        scheduleKeep(context, am, repo.zone(me))
        // 먼저 모두 거두지 않는다: 다시 거는 도중에 앱이 꺼지면 약 알람이 사라진 채 남는다(D-1226-87)
        kept.clear()
        val now = System.currentTimeMillis()
        val today = LocalDate.now(repo.zone(me))
        val knobs = Knobs.load(d)
        val lateMs = knobs.lateWindowMin * 60_000L
        val prefs = repo.alarmPrefs()
        // FR-NTF-015: 미리 알림 몇 분 전 · 다시 묻기 몇 분 뒤(이 폰 설정, 기본 10 · 15)
        val preMs = LocalPrefs.preMinutes(context, knobs) * 60_000L
        val againMs = LocalPrefs.againMinutes(context, knobs) * 60_000L
        val made = repo.madeAt(me)
        val rung = rang(d).toSet()
        // 재부팅 뒤 잠긴 채 울린 시각: 풀고 나서 소리로 또 울리지 않고, 답할 수 있는 알림으로 바꾼다(D-1226-92)
        val lockedRang = BootAlarm.rang(context)
        val early = mutableListOf<Triple<String, String?, Long>>()
        val states = repo.states(me, today.minusDays(1))
        val exact = am.canScheduleExactAlarms()
        // 걸 것을 모두 정한 뒤에 손댄다. 정하다가 끊기거나 실패하면 앞서 걸어 둔 알람은 그대로 남는다
        val wanted = mutableListOf<Arm>()
        val planned = runCatching {
            for (day in AlarmRules.days(today)) {
                for (o in repo.plan(me, day)) {
                    val st = states[o.id]
                    if (!AlarmRules.isOpen(st?.first)) continue
                    // D-634-02 · I-030: 약을 등록하기 전 시각의 회차는 오늘 목록에 없으니 알람도 걸지 않는다
                    if (st == null && DosePlanner.beforeMade(o, made)) continue
                    val due = st?.second ?: o.plannedAtMillis
                    // X5: 정각을 끄면 미리 알림 시각이 본 알람(미룬 회차는 미룬 시각 그대로)
                    val at = AlarmRules.mainAt(due, st?.second, prefs.onTime, preMs)
                    // 다시 거는 동안 막 울린 것도 또 울리지 않게, 지난 때는 지금 적힌 것을 한 번 더 본다
                    val mark = AlarmRules.rangKey(o.id, at)
                    val rangLocked = at in lockedRang
                    if (rangLocked && mark !in rung) early += Triple(o.id, o.slot, at)
                    val wasRung = rangLocked || mark in rung || (at <= System.currentTimeMillis() && mark in rang(d))
                    val ring = AlarmRules.scheduleMain(at, now, lateMs) && (lateOk || at > now)
                    if (ring && AlarmRules.lateRing(at, now, wasRung)) {
                        val code = (o.id.hashCode() and 0x7fffffff)
                        wanted += Arm(at, row(o.id, me, at, "dose", o.quiet, code)) {
                            set(context, am, AlarmRules.fireAt(at, now), o.id, code, o.quiet, at, exact)
                        }
                    }
                    // X5 미리 알림(정각도 켰을 때만 따로, 조용히)
                    if (AlarmRules.scheduleExtraPre(prefs.pre, prefs.onTime, st?.second, due, preMs, now)) {
                        val key = "pre:${o.id}"
                        val code = (key.hashCode() and 0x7fffffff)
                        wanted += Arm(due - preMs, row(key, me, due - preMs, "pre", true, code)) {
                            extra(context, am, due - preMs, PRE, o.id, code, exact)
                        }
                    }
                    // X5 답이 없으면 정한 분 뒤 한 번 더(울릴 때 이미 답했으면 조용히)
                    if (AlarmRules.scheduleAgain(prefs.again, due, againMs, now)) {
                        val key = "again:${o.id}"
                        val code = (key.hashCode() and 0x7fffffff)
                        wanted += Arm(due + againMs, row(key, me, due + againMs, "again", o.quiet, code)) {
                            extra(context, am, due + againMs, AGAIN, o.id, code, exact)
                        }
                    }
                }
            }
        }.onFailure { warn("약 알람", it) }.isSuccess
        if (planned) {
            side("dose") {
                // 폰이 받아 주는 알람 수에 한도가 있다 → 가까운 때부터 그 안에서만. 먼 날은 날마다 다시 걸 때 들어온다
                val near = AlarmRules.nearest(wanted) { it.at }
                // 적고, 안 쓰는 것을 거둬 자리를 내고, 가까운 때부터 건다
                save(d, near.map { it.row })
                dropStale(context, d, am, now, DOSE_KINDS)
                near.forEach { it.go() }
            }
            side("boot") {
                val child = repo.via(me) == "child_phone"
                early.forEach { (id, slot, at) ->
                    markRang(d, id, at)
                    DoseNotifier.show(context, id, slot, quiet = true, child = child)
                }
                BootAlarm.forgetRang(context, lockedRang)
                BootAlarm.save(context, wanted.mapNotNull { it.boot() }, child, lateMs)
                BootAlarm.disarm(context)
            }
        }
        // 곁 알림(밤 정리 · 진료 · 아픈 곳 다시 묻기) 하나가 실패해도 약 알람은 걸리게 따로 감싼다
        side("night") { scheduleNight(context, d, am, repo.zone(me)) }
        // K-03 진료 · 약 끝나기 전(아이 폰은 보호자 폰이 챙긴다)
        if (repo.via(me) != "child_phone") side("care") { scheduleCare(context, d, am, repo, me, today, now, knobs) }
        if (repo.via(me) == "child_phone") side("recheck") { scheduleRechecks(context, d, am, repo, me, now, lateMs) }
        if (repo.via(me) != "child_phone" && LocalPrefs.elder(context)) {
            side("elder") { scheduleElderAsks(context, d, am, repo, me, now, knobs, lateOk) }
        }
        if (planned) dropStale(context, d, am, now)
    }

    /** 걸 약 알람 하나: 울릴 때 · 적을 줄 · 거는 일 */
    private class Arm(val at: Long, val row: ContentValues, val go: () -> Unit) {
        /** 재부팅 뒤 풀기 전에도 울릴 것(본 알람 · 다시 묻기). 미리 알림은 뺀다 */
        fun boot(): BootRules.Ring? =
            if (row.getAsString("kind") == "pre") null else BootRules.Ring(at, row.getAsInteger("quiet") == 1)
    }

    private val DOSE_KINDS = setOf("dose", "pre", "again")

    private fun side(what: String, block: () -> Unit) {
        runCatching(block).onFailure { warn(what, it) }
    }

    private fun warn(what: String, e: Throwable) {
        Log.w("DanaAlarm", "$what 예약 실패: ${e.javaClass.simpleName}")
    }

    /** 이번 다시 걸기에서 건 알람들(reschedule의 자물쇠 안에서만 쓴다) */
    private val kept = HashSet<Int>()

    private fun row(key: String, me: String, at: Long, kind: String, quiet: Boolean, code: Int) =
        ContentValues().apply {
            put("occurrence_id", key)
            put("person_id", me)
            put("fire_at", at)
            put("kind", kind)
            put("quiet", if (quiet) 1 else 0)
            put("os_request_code", code)
        }

    /** 한 번에 적는다. 줄마다 따로 적으면 약이 많은 폰에서 다시 걸기가 1분을 넘긴다 */
    private fun save(d: DanaDb, rows: List<ContentValues>) {
        if (rows.isEmpty()) return
        rows.forEach { kept += it.getAsInteger("os_request_code") }
        d.db.beginTransaction()
        try {
            rows.forEach { d.db.insert("alarm_slot", SQLiteDatabase.CONFLICT_REPLACE, it) }
            d.db.setTransactionSuccessful()
        } finally {
            d.db.endTransaction()
        }
    }

    /** 이번에 걸지 않은 지난번 알람(답함 · 그만 먹음 · 시각 바뀜)을 거둔다. [kinds] 그 종류만(없으면 모두) */
    private fun dropStale(context: Context, d: DanaDb, am: AlarmManager, now: Long, kinds: Set<String>? = null) {
        val old = d.db.query("SELECT os_request_code, fire_at, kind FROM alarm_slot").use { c ->
            generateSequence { if (c.moveToNext()) c else null }
                .filter { kinds == null || it.getString(2) in kinds }
                .map { it.getInt(0) to it.getLong(1) }
                .toList()
        }
        val stale = AlarmRules.stale(old, kept, now)
        stale.cancel.forEach { cancel(context, am, it) }
        d.db.beginTransaction()
        try {
            stale.forget.forEach { d.db.delete("alarm_slot", "os_request_code = ?", arrayOf(it)) }
            d.db.setTransactionSuccessful()
        } finally {
            d.db.endTransaction()
        }
    }

    private fun extra(
        context: Context,
        am: AlarmManager,
        at: Long,
        kind: String,
        occurrenceId: String,
        code: Int,
        exact: Boolean
    ) {
        val pi = PendingIntent.getBroadcast(
            context,
            code,
            Intent(context, AlarmReceiver::class.java)
                .putExtra(EXTRA_KIND, kind)
                .putExtra(EXTRA_OCCURRENCE, occurrenceId)
                .putExtra(EXTRA_AT, at),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        if (exact) {
            am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
        } else {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
        }
    }

    /** 아이 아픈 곳 다시 묻기(K7 뒤). 울릴 때 이미 답했으면 조용히 지나간다 */
    private fun scheduleRechecks(
        context: Context,
        d: DanaDb,
        am: AlarmManager,
        repo: DoseRepo,
        me: String,
        now: Long,
        lateMs: Long
    ) {
        for ((record, k, at) in repo.rechecks(me, now)) {
            if (at < now - lateMs) continue
            val key = "$record:$k"
            val code = (("r$key").hashCode() and 0x7fffffff)
            val pi = PendingIntent.getBroadcast(
                context,
                code,
                Intent(context, AlarmReceiver::class.java)
                    .putExtra(EXTRA_KIND, RECHECK)
                    .putExtra(EXTRA_RECORD, record)
                    .putExtra(EXTRA_K, k),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            val fire = maxOf(at, now + 1_000)
            if (am.canScheduleExactAlarms()) {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, fire, pi)
            } else {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, fire, pi)
            }
            save(d, listOf(row(key, me, at, "recheck", false, code)))
        }
    }

    /**
     * 어르신 화면의 다시 여쭤보기(E2rL). 폰이 꺼져 있어 놓친 것만 늦은 알람 시간 안에서 한 번 울린다.
     * 두 번째 때가 이미 지났으면 첫 번째는 울리지 않는다
     */
    private fun scheduleElderAsks(
        context: Context,
        d: DanaDb,
        am: AlarmManager,
        repo: DoseRepo,
        me: String,
        now: Long,
        knobs: Knobs,
        lateOk: Boolean
    ) {
        val rung = rang(d).toSet()
        val asks = repo.elderAsks(me, knobs.riskFrom, knobs.elderAskMins)
        for (a in asks) {
            val key = "$RECHECK:${a.record}:${a.k}"
            if (!AlarmRules.scheduleMain(a.at, now, knobs.lateWindowMin * 60_000L) || (a.at <= now && !lateOk)) continue
            if (!AlarmRules.lateRing(a.at, now, AlarmRules.rangKey(key, a.at) in rung)) continue
            if (asks.any { it.record == a.record && it.k > a.k && it.at <= now }) continue
            val code = (key.hashCode() and 0x7fffffff)
            val pi = PendingIntent.getBroadcast(
                context,
                code,
                Intent(context, AlarmReceiver::class.java)
                    .putExtra(EXTRA_KIND, ELDER)
                    .putExtra(EXTRA_RECORD, a.record)
                    .putExtra(EXTRA_K, a.k)
                    .putExtra(EXTRA_AT, a.at),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            val fire = AlarmRules.fireAt(a.at, now)
            if (am.canScheduleExactAlarms()) {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, fire, pi)
            } else {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, fire, pi)
            }
            save(d, listOf(row(key, me, a.at, "recheck", false, code)))
        }
    }

    /** 밤 정리(S8a): 폰 설정 시각(기본 22:00). 울릴 때 다 적은 날이면 조용히 지나간다 */
    private fun scheduleNight(context: Context, d: DanaDb, am: AlarmManager, zone: java.time.ZoneId) {
        val (on, at) = d.db.query("SELECT night_close_on, night_close_time FROM device_setting LIMIT 1").use {
            if (it.moveToFirst()) (it.getLong(0) != 0L) to (it.getString(1) ?: "22:00") else true to "22:00"
        }
        // 껐거나 이 폰이 울릴 사람이 없으면(아이 폰 · 보기만 하는 보호자) 걸어 둔 것도 거둔다
        if (!on || NightClose(d).subject() == null) return cancel(context, am, NIGHT_CODE)
        val time = java.time.LocalTime.parse(at)
        var day = LocalDate.now(zone)
        if (!java.time.LocalTime.now(zone).isBefore(time)) day = day.plusDays(1)
        val fire = day.atTime(time).atZone(zone).toInstant().toEpochMilli()
        val pi = PendingIntent.getBroadcast(
            context,
            NIGHT_CODE,
            Intent(context, AlarmReceiver::class.java).putExtra(EXTRA_KIND, NIGHT),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        if (am.canScheduleExactAlarms()) {
            am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, fire, pi)
        } else {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, fire, pi)
        }
    }

    fun set(
        context: Context,
        am: AlarmManager,
        at: Long,
        occurrenceId: String,
        code: Int,
        quiet: Boolean,
        due: Long = at,
        exact: Boolean = am.canScheduleExactAlarms()
    ) {
        val pi = PendingIntent.getBroadcast(
            context,
            code,
            Intent(context, AlarmReceiver::class.java)
                .putExtra(EXTRA_OCCURRENCE, occurrenceId)
                .putExtra("quiet", quiet)
                .putExtra(EXTRA_AT, due),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        if (exact) {
            am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
        } else {
            // 정확한 알람 권한이 없으면 몇 분 늦을 수 있다. 화면에서 권한 안내(SC12)
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
        }
    }

    private fun clearAll(context: Context, d: DanaDb, am: AlarmManager) {
        d.db.query("SELECT occurrence_id, os_request_code FROM alarm_slot").use { c ->
            while (c.moveToNext()) {
                cancel(context, am, c.getInt(1))
            }
        }
        // SQLCipher는 whereArgs가 null이면 실패한다(Attempt to get length of null array) → 빈 배열
        d.db.delete("alarm_slot", "1 = 1", emptyArray())
        BootAlarm.clear(context)
    }

    /** 이전 폰 비우기(WDR-1): 걸어 둔 약 알람 · 곁 알림 · 밤 정리를 모두 거둔다 */
    @Synchronized
    fun stopAll(context: Context) {
        val am = context.getSystemService(AlarmManager::class.java)
        cancel(context, am, NIGHT_CODE)
        cancel(context, am, KEEP_CODE)
        clearAll(context, DanaDb.get(context), am)
    }

    private fun cancel(context: Context, am: AlarmManager, code: Int) {
        val pi = pending(context, code) ?: return
        am.cancel(pi)
        // 지워야 isSet이 '걸려 있음'으로 읽지 않는다
        pi.cancel()
    }

    private fun pending(context: Context, code: Int): PendingIntent? = PendingIntent.getBroadcast(
        context,
        code,
        Intent(context, AlarmReceiver::class.java),
        PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE
    )

    /** 그 알람이 폰에 실제로 걸려 있는가 */
    fun isSet(context: Context, code: Int): Boolean = pending(context, code) != null

    /** 앞으로 7일 안에 울릴 첫 약의 때(걸기 전에도 안다: O03v의 '다음 약 알림') */
    fun nextPlanned(context: Context, now: Long): Long? {
        val d = DanaDb.get(context)
        val repo = DoseRepo(d)
        val me = repo.me ?: return null
        val prefs = repo.alarmPrefs()
        val preMs = LocalPrefs.preMinutes(context, Knobs.load(d)) * 60_000L
        val today = LocalDate.now(repo.zone(me))
        return AlarmRules.days(today).drop(1).firstNotNullOfOrNull { day ->
            repo.plan(me, day).mapNotNull { o ->
                val st = repo.state(o.id)
                AlarmRules.mainAt(st?.second ?: o.plannedAtMillis, st?.second, prefs.onTime, preMs)
                    .takeIf { it > now && AlarmRules.isOpen(st?.first) }
            }.minOrNull()
        }
    }

    /**
     * WDR-2 [옮기기 마치기]: 이 폰에 알람을 건다. 이전 폰에서 방금 울린 회차를 늦은 알람으로 또 울리지 않게 울린 것으로 적는다
     */
    fun takeOver(context: Context) {
        val d = DanaDb.get(context)
        val repo = DoseRepo(d)
        val me = repo.me ?: return
        val now = System.currentTimeMillis()
        val prefs = repo.alarmPrefs()
        val preMs = LocalPrefs.preMinutes(context, Knobs.load(d)) * 60_000L
        val today = LocalDate.now(repo.zone(me))
        for (o in listOf(today.minusDays(1), today).flatMap { repo.plan(me, it) }) {
            val moved = repo.state(o.id)?.second
            val at = AlarmRules.mainAt(moved ?: o.plannedAtMillis, moved, prefs.onTime, preMs)
            if (at <= now) markRang(d, o.id, at)
        }
        MoveState.arm(d, true)
        reschedule(context, lateOk = false)
    }

    private const val NIGHT_CODE = 7_002
    private const val KEEP_CODE = 7_004

    /** 다음 '다시 걸기'만 건다. 폰 DB를 못 열어도 되게 DB를 쓰지 않는다(폰 시간대) */
    fun armKeep(context: Context) =
        scheduleKeep(context, context.getSystemService(AlarmManager::class.java), java.time.ZoneId.systemDefault())

    /** K-01 하루 한 번 03:10에 7일치를 다시 건다(밤 정리를 꺼도, 앱을 안 열어도) */
    private fun scheduleKeep(context: Context, am: AlarmManager, zone: java.time.ZoneId) {
        val fire = AlarmRules.nextKeepAt(System.currentTimeMillis(), zone)
        val pi = PendingIntent.getBroadcast(
            context,
            KEEP_CODE,
            Intent(context, AlarmReceiver::class.java).putExtra(EXTRA_KIND, KEEP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        // 몇 분 늦어도 되는 일이라 정확한 알람이 아니어도 된다
        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, fire, pi)
    }

    /** K-03 진료 일주일 전 · 전날 · 당일 아침, 약 끝나기 며칠 전 · 전날 · 당일 폰 알림(CareRules) */
    private fun scheduleCare(
        context: Context,
        d: DanaDb,
        am: AlarmManager,
        repo: DoseRepo,
        me: String,
        today: LocalDate,
        now: Long,
        knobs: Knobs
    ) {
        for (n in CareRules.plan(repo.visits(me, now), repo.endings(me, today), repo.zone(me), now, knobs)) {
            val code = (("c" + n.key).hashCode() and 0x7fffffff)
            val pi = PendingIntent.getBroadcast(
                context,
                code,
                Intent(context, AlarmReceiver::class.java)
                    .putExtra(EXTRA_KIND, CARE)
                    .putExtra(EXTRA_OCCURRENCE, n.key)
                    .putExtra(EXTRA_TITLE, n.title)
                    .putExtra(EXTRA_TEXT, n.text),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, n.at, pi)
            save(d, listOf(row(n.key, me, n.at, "care", false, code)))
        }
    }
}
