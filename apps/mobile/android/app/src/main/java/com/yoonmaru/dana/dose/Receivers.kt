package com.yoonmaru.dana.dose

import android.app.AlarmManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.SystemClock
import android.util.Log
import com.yoonmaru.dana.Knobs
import com.yoonmaru.dana.LocalPrefs
import com.yoonmaru.dana.db.DanaDb
import com.yoonmaru.dana.net.NativeHttp
import com.yoonmaru.dana.sync.PhoneWipe
import com.yoonmaru.dana.sync.SyncEngine
import kotlin.concurrent.thread

/** 알람이 울리면: 아직 기록이 없을 때만 알림을 띄운다(대신 적기·다른 폰 기록으로 이미 끝났으면 조용히, R18). */
class AlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.getStringExtra(AlarmScheduler.EXTRA_KIND) == AlarmScheduler.NIGHT) return night(context, intent)
        if (intent.getStringExtra(AlarmScheduler.EXTRA_KIND) == AlarmScheduler.RECHECK) return recheck(context, intent)
        if (intent.getStringExtra(AlarmScheduler.EXTRA_KIND) == AlarmScheduler.ELDER) return elderAsk(context, intent)
        if (intent.getStringExtra(AlarmScheduler.EXTRA_KIND) == AlarmScheduler.PRE) return pre(context, intent)
        if (intent.getStringExtra(AlarmScheduler.EXTRA_KIND) == AlarmScheduler.KEEP) return keep(context, intent)
        if (intent.getStringExtra(AlarmScheduler.EXTRA_KIND) == AlarmScheduler.CARE) return care(context, intent)
        val occ = intent.getStringExtra(AlarmScheduler.EXTRA_OCCURRENCE) ?: return
        // X5 다시 묻기: 일정의 조용한/소리 설정을 그대로 쓴다
        val again = intent.getStringExtra(AlarmScheduler.EXTRA_KIND) == AlarmScheduler.AGAIN
        val quiet = intent.getBooleanExtra("quiet", false)
        val done = goAsync()
        val came = SystemClock.elapsedRealtime()
        thread(name = "dana-alarm") {
            try {
                val d = DanaDb.get(context)
                // 본 알람이 울렸다는 기록: 앱을 열 때 · 저장할 때 · 아래 받기 뒤 다시 걸어도 같은 회차 · 시각을 또 울리지 않게
                val due = intent.getLongExtra(AlarmScheduler.EXTRA_AT, 0L)
                if (tooLate(context, d, due)) return@thread
                if (due > 0L) runCatching { BootAlarm.drop(context, due) }
                if (!again && due > 0L) AlarmScheduler.markRang(d, occ, due)
                // 울리기 직전에 서버 기록을 한 번 받아 본다(네트워크 없으면 그냥 지나감)
                val marked = SystemClock.elapsedRealtime()
                syncBriefly(context, d)
                val synced = SystemClock.elapsedRealtime()
                val repo = DoseRepo(d)
                val me = repo.me ?: return@thread
                val st = repo.state(occ)?.first
                // 다시 묻기는 답이 아예 없을 때만(미뤘으면 미룬 시각 알람이 따로 있다)
                if (AlarmRules.shouldRing(st, again)) {
                    val found = DoseActions.find(repo, me, occ)
                    val slot = found?.slot
                    val q = if (again) found?.quiet ?: quiet else quiet
                    val child = repo.via(me) == "child_phone"
                    // 잠금 화면 위로 띄우기: 아이 폰은 보호자가 켠 잠금 화면 알람(K2L), 어른은 X5 전체화면 알람(N2)
                    val full = !q && if (child) repo.childLockAlarm(me) else repo.fullscreenAlarm()
                    // 늦게 울리면 어디서 기다렸는지 폰 로그로 가린다(약 · 사람 정보 없음)
                    val read = SystemClock.elapsedRealtime()
                    Log.i(
                        DoseRinger.TAG,
                        "알람 옴: 적기 ${marked - came}ms · 받기 ${synced - marked}ms · 읽기 ${read - synced}ms"
                    )
                    DoseNotifier.show(context, occ, slot, q, child, full)
                }
            } finally {
                done.finish()
            }
        }
    }
}

/** 폰 시각이 크게 바뀌어 밀려 온 알람(D-1226-98). 서버에 묻기 전에 가려야 수십 개가 한꺼번에 와도 앱이 멈추지 않는다 */
private fun tooLate(context: Context, d: DanaDb, at: Long): Boolean {
    val exact = context.getSystemService(AlarmManager::class.java).canScheduleExactAlarms()
    val late = AlarmRules.tooLate(at, System.currentTimeMillis(), Knobs.load(d).lateWindowMin * 60_000L, exact)
    if (late) Log.i(DoseRinger.TAG, "너무 늦게 온 알람, 울리지 않음")
    return late
}

/**
 * 알림을 띄우기 직전의 받기. 서버에 못 붙으면 시간 초과까지 수십 초가 걸려 약 알람이 그만큼 늦게 울리고,
 * 폰은 알람이 온 뒤 10초쯤까지만 뒤에서 울림 서비스를 띄우게 해 주어 소리가 아예 안 난다(D-1226-87)
 * → [ALARM_SYNC_MS]만 기다리고 폰 기록으로 정한다(받기는 뒤에서 마저 한다). 앱이 켜지는 시간까지 10초 안이어야 한다
 */
private fun syncBriefly(context: Context, d: DanaDb, waitMs: Long = ALARM_SYNC_MS) {
    val app = context.applicationContext
    thread(name = "dana-alarm-sync", isDaemon = true) {
        runCatching { SyncEngine(d, NativeHttp(app)).runOnce() }
    }.join(waitMs)
}

private const val ALARM_SYNC_MS = 3_000L

/** 보호자 폰 밤 정리: 소리 서비스를 띄우지 않으니 잠든 서버가 깨어날 때까지 기다려도 된다 */
private const val NIGHT_SYNC_MS = 30_000L

/**
 * 오래 걸릴 수 있는 뒤 일. 폰이 정한 시간(앞쪽 신호 10초 · 뒤쪽 신호 60초)을 넘기면 폰이 앱을 강제로 끈다 →
 * 그 전에 신호만 먼저 끝냈다고 알리고 일은 이어서 한다. 도중에 얼면 깨어날 때 마저 한다
 */
private fun BroadcastReceiver.longWork(intent: Intent, name: String, work: () -> Unit) {
    val done = goAsync()
    val limit = if (intent.flags and Intent.FLAG_RECEIVER_FOREGROUND != 0) 8_000L else 45_000L
    val worker = thread(name = name, block = work)
    thread(name = "$name-wait", isDaemon = true) {
        worker.join(limit)
        done.finish()
    }
}

/**
 * K-01 하루 한 번 7일치 다시 걸기(방금 울린 회차를 늦은 알람으로 또 울리지 않게).
 * 앱을 며칠 안 여는 폰도 아직 이 사람의 폰인지 여기서 서버에 한 번 묻는다(D-1226-58). 사람도 올릴 기록도 없으면 그만 건다
 */
private fun AlarmReceiver.keep(context: Context, intent: Intent) {
    longWork(intent, "dana-keep") {
        // 폰 DB를 못 여는 등으로 이번이 실패해도 내일 다시 시도하게 다음 것부터 건다
        runCatching { AlarmScheduler.armKeep(context) }
        runCatching { AlarmScheduler.reschedule(context, lateOk = false) }
        val d = DanaDb.get(context)
        if (runCatching { SyncEngine(d, NativeHttp(context)).runOnce() }.getOrDefault(false)) {
            runCatching { AlarmScheduler.reschedule(context, lateOk = false) }
        }
        if (DoseRepo(d).me == null && !PhoneWipe.uploading(context)) AlarmScheduler.stopAll(context)
    }
}

/** K-03 진료 · 약 끝나기 전 알림(병원 · 약 이름 없음). 지워진 진료 · 그만 먹는 약이면 다시 걸 때 빠진다 */
private fun AlarmReceiver.care(context: Context, intent: Intent) {
    val key = intent.getStringExtra(AlarmScheduler.EXTRA_OCCURRENCE) ?: return
    val title = intent.getStringExtra(AlarmScheduler.EXTRA_TITLE) ?: return
    DoseNotifier.care(context, key.hashCode(), title, intent.getStringExtra(AlarmScheduler.EXTRA_TEXT).orEmpty())
}

/** X5 10분 전 미리 알림: 아직 답이 없을 때만 조용히 한 줄(약 이름 없음) */
private fun AlarmReceiver.pre(context: Context, intent: Intent) {
    val occ = intent.getStringExtra(AlarmScheduler.EXTRA_OCCURRENCE) ?: return
    val done = goAsync()
    thread(name = "dana-pre") {
        try {
            val d = DanaDb.get(context)
            if (tooLate(context, d, intent.getLongExtra(AlarmScheduler.EXTRA_AT, 0L))) return@thread
            val repo = DoseRepo(d)
            val me = repo.me ?: return@thread
            if (repo.state(occ) == null) {
                val slot = DoseActions.find(repo, me, occ)?.slot
                DoseNotifier.pre(context, occ, slot)
            }
        } finally {
            done.finish()
        }
    }
}

/** 아이 아픈 곳 다시 묻기: 아직 답이 없을 때만 '아픈 곳은 지금 어때요?'(곳 이름은 알림에 넣지 않음) */
private fun AlarmReceiver.recheck(context: Context, intent: Intent) {
    val record = intent.getStringExtra(AlarmScheduler.EXTRA_RECORD) ?: return
    val k = intent.getIntExtra(AlarmScheduler.EXTRA_K, 1)
    val done = goAsync()
    thread(name = "dana-recheck") {
        try {
            val d = DanaDb.get(context)
            syncBriefly(context, d)
            val repo = DoseRepo(d)
            val me = repo.me ?: return@thread
            if (repo.recheckOpen(me, record, k)) DoseNotifier.recheck(context, record.hashCode())
        } finally {
            done.finish()
        }
    }
}

/** 어르신 화면의 다시 여쭤보기: 그새 나아졌다고 했거나 세기를 낮춰 고쳤으면 조용히 지나간다 */
private fun AlarmReceiver.elderAsk(context: Context, intent: Intent) {
    val record = intent.getStringExtra(AlarmScheduler.EXTRA_RECORD) ?: return
    val k = intent.getIntExtra(AlarmScheduler.EXTRA_K, 1)
    val done = goAsync()
    thread(name = "dana-elder") {
        try {
            val d = DanaDb.get(context)
            if (tooLate(context, d, intent.getLongExtra(AlarmScheduler.EXTRA_AT, 0L))) return@thread
            val key = "${AlarmScheduler.RECHECK}:$record:$k"
            AlarmScheduler.markRang(d, key, intent.getLongExtra(AlarmScheduler.EXTRA_AT, 0L))
            syncBriefly(context, d)
            val repo = DoseRepo(d)
            val me = repo.me ?: return@thread
            val knobs = Knobs.load(d)
            val open = repo.elderAsks(me, knobs.riskFrom, knobs.elderAskMins).any { it.record == record && it.k == k }
            if (open && LocalPrefs.elder(context)) DoseNotifier.elderAsk(context, key, repo.fullscreenAlarm())
        } finally {
            done.finish()
        }
    }
}

/**
 * 밤 정리: 오늘 기록 없는 약이 있거나 몸 기록이 없을 때만 알린다(다 적은 날은 울리지 않음). 다음 날 것을 다시 건다.
 * 보호자 폰은 챙기는 사람의 기록을 본다. 그 기록은 다른 폰에서 적혀 오므로 받기를 더 기다린다
 */
private fun AlarmReceiver.night(context: Context, intent: Intent) {
    longWork(intent, "dana-night") {
        val d = DanaDb.get(context)
        val night = NightClose(d)
        // 받는 동안 자정을 넘겨도 울린 날의 기록을 보게 먼저 적어 둔다
        val now = System.currentTimeMillis()
        val guardian = night.subject()?.guardian == true
        syncBriefly(context, d, if (guardian) NIGHT_SYNC_MS else ALARM_SYNC_MS)
        // 받는 사이 연결이나 권한이 바뀌었을 수 있어 다시 고른다
        val who = night.subject()
        val left = who?.let { night.left(it, now) }
        if (who != null && left != null && left.due) {
            DoseNotifier.night(context, left.openDoses, who.person.takeIf { who.guardian }, night.name(who.person))
        }
        AlarmScheduler.reschedule(context)
    }
}

/** 알림 버튼: 앱을 열지 않고 기록한다(로컬 → outbox → 보내기). */
class DoseActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val occ = intent.getStringExtra(AlarmScheduler.EXTRA_OCCURRENCE) ?: return
        val what = intent.action ?: return
        val done = goAsync()
        thread(name = "dana-dose-action") {
            try {
                DoseNotifier.cancel(context, occ)
                // D-617-02: 이미 답한 회차(앱에서 '안 먹어요' 등)는 지난 알림 버튼으로 바꾸지 않는다
                val st = DoseRepo(DanaDb.get(context)).state(occ)?.first
                if (!AlarmRules.buttonMayAnswer(st)) return@thread
                when (what) {
                    TAKEN -> DoseActions.taken(context, occ, System.currentTimeMillis())
                    LATER -> DoseActions.postpone(context, occ, DoseNotifier.laterMinutes(context).toLong())
                }
                runCatching { SyncEngine(DanaDb.get(context), NativeHttp(context)).runOnce() }
            } finally {
                done.finish()
            }
        }
    }

    companion object {
        const val TAKEN = "com.yoonmaru.dana.DOSE_TAKEN"
        const val LATER = "com.yoonmaru.dana.DOSE_LATER"
    }
}

/** 부팅·시각·시간대가 바뀌면 알람을 다시 건다. */
class RescheduleReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        longWork(intent, "dana-reschedule") {
            // 비우다 꺼진 폰이면 다시 걸기 전에 이어서 비운다
            runCatching { PhoneWipe.run(context) }
            runCatching { AlarmScheduler.reschedule(context) }
            if (PhoneWipe.uploading(context)) AlarmScheduler.armKeep(context)
        }
    }
}

/** 폰이 켜졌고 아직 잠금을 안 풀었다: 적어 둔 시각으로 약 알람을 건다(D-1226-92). 풀면 RescheduleReceiver가 이어받는다 */
class LockedBootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_LOCKED_BOOT_COMPLETED || BootAlarm.unlocked(context)) return
        BootAlarm.arm(context)
    }
}

/** 풀기 전에 건 약 알람. 폰 DB를 못 읽으니 답했는지 모른 채 울린다(이 폰에서는 아직 답할 수 없다) */
class BootAlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        // 막 풀었는데 보통 알람을 아직 못 걸었으면 지금 건다(놓친 약은 늦은 알람으로 울린다)
        if (BootAlarm.unlocked(context)) {
            return longWork(intent, "dana-boot") { runCatching { AlarmScheduler.reschedule(context) } }
        }
        val at = intent.getLongExtra(AlarmScheduler.EXTRA_AT, 0L)
        val exact = context.getSystemService(AlarmManager::class.java).canScheduleExactAlarms()
        if (AlarmRules.tooLate(at, System.currentTimeMillis(), BootAlarm.late(context), exact)) return
        BootAlarm.ring(context, at, intent.getBooleanExtra(BootAlarm.EXTRA_QUIET, false))
    }
}
