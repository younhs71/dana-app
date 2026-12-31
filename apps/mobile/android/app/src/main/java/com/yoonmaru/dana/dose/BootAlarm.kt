package com.yoonmaru.dana.dose

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.os.UserManager
import com.yoonmaru.dana.LocalPrefs

/**
 * 재부팅한 뒤 잠금을 한 번도 안 푼 폰의 약 알람(D-1226-92, 명세 v4.119 N2b).
 * 화면 잠금이 있는 폰은 처음 풀기 전까지 폰 DB와 그 열쇠를 못 읽는다 → 약 알람을 걸 때마다 울릴 시각만
 * 풀기 전에도 읽히는 자리(기기 보호 저장소)에 적어 두고, 켜지자마자 그것으로 건다.
 * 이 자리는 잠금을 풀지 않아도 읽히므로 시각 · 조용히 여부 · 울리는 방식 · 아이 폰인지만 둔다(약 이름 · 사람 · 회차 번호 없음)
 */
object BootAlarm {
    const val EXTRA_QUIET = "quiet"
    private const val FILE = "boot_alarm"
    private const val TIMES = "times"
    private const val RANG = "rang"
    private const val RING = "ring"
    private const val CHILD = "child"
    private const val LATE = "late_ms"
    private const val ARMED = "armed"

    private fun prefs(context: Context): SharedPreferences =
        context.createDeviceProtectedStorageContext().getSharedPreferences(FILE, Context.MODE_PRIVATE)

    /** 켠 뒤 잠금을 한 번이라도 풀었는가(풀었으면 보통 알람이 맡는다) */
    fun unlocked(context: Context): Boolean = context.getSystemService(UserManager::class.java).isUserUnlocked

    /** 약 알람을 다시 걸 때마다 그 시각들을 옮겨 적는다 */
    @Synchronized
    fun save(context: Context, times: List<BootRules.Ring>, child: Boolean, lateMs: Long) {
        prefs(context).edit()
            .putString(TIMES, BootRules.encode(BootRules.merge(times)))
            .putString(RING, LocalPrefs.ring(context))
            .putBoolean(CHILD, child)
            .putLong(LATE, lateMs)
            .commit()
    }

    /** 방금 울린 시각은 뺀다: 울린 뒤 곧 재부팅해도 또 울리지 않게 */
    @Synchronized
    fun drop(context: Context, at: Long) {
        val p = prefs(context)
        val left = BootRules.decode(p.getString(TIMES, null)).filter { it.at != at }
        p.edit().putString(TIMES, BootRules.encode(left)).commit()
    }

    /** 이 폰의 사람이 없어졌다(탈퇴 · 옮기기): 적어 둔 것까지 비운다 */
    @Synchronized
    fun clear(context: Context) {
        disarm(context)
        DoseNotifier.cancelLocked(context)
        prefs(context).edit().clear().commit()
    }

    /** 폰이 켜지고 아직 잠겨 있을 때: 적어 둔 시각으로 건다 */
    @Synchronized
    fun arm(context: Context) {
        val p = prefs(context)
        val now = System.currentTimeMillis()
        val am = context.getSystemService(AlarmManager::class.java)
        val exact = am.canScheduleExactAlarms()
        p.edit().putBoolean(ARMED, true).commit()
        BootRules.pick(BootRules.decode(p.getString(TIMES, null)), now, late(context)).forEachIndexed { i, ring ->
            val pi = PendingIntent.getBroadcast(
                context,
                i,
                Intent(context, BootAlarmReceiver::class.java)
                    .putExtra(AlarmScheduler.EXTRA_AT, ring.at)
                    .putExtra(EXTRA_QUIET, ring.quiet),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            val fire = AlarmRules.fireAt(ring.at, now)
            if (exact) {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, fire, pi)
            } else {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, fire, pi)
            }
        }
    }

    /** 잠금을 풀어 보통 알람을 다 걸었다: 켜지자마자 건 것을 거둔다 */
    @Synchronized
    fun disarm(context: Context) {
        val p = prefs(context)
        if (!p.getBoolean(ARMED, false)) return
        val am = context.getSystemService(AlarmManager::class.java)
        for (i in 0 until BootRules.MAX) {
            val pi = PendingIntent.getBroadcast(
                context,
                i,
                Intent(context, BootAlarmReceiver::class.java),
                PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE
            ) ?: continue
            am.cancel(pi)
            pi.cancel()
        }
        p.edit().putBoolean(ARMED, false).commit()
    }

    fun late(context: Context): Long = prefs(context).getLong(LATE, 30 * 60_000L)

    /** 잠긴 채 울린 시각들. 풀고 나서 같은 약을 또 울리지 않게 본다 */
    fun rang(context: Context): Set<Long> = BootRules.decode(prefs(context).getString(RANG, null))
        .map { it.at }
        .toSet()

    @Synchronized
    fun forgetRang(context: Context, seen: Set<Long>) {
        if (seen.isEmpty()) return
        val p = prefs(context)
        val left = BootRules.decode(p.getString(RANG, null)).filter { it.at !in seen }
        p.edit().putString(RANG, BootRules.encode(left)).commit()
        DoseNotifier.cancelLocked(context)
    }

    /** 잠긴 채 약 시각이 됐다 */
    @Synchronized
    fun ring(context: Context, at: Long, quiet: Boolean) {
        val p = prefs(context)
        val rang = BootRules.decode(p.getString(RANG, null)) + BootRules.Ring(at, quiet)
        p.edit().putString(RANG, BootRules.encode(rang.takeLast(BootRules.MAX))).commit()
        drop(context, at)
        DoseNotifier.showLocked(context, p.getString(RING, null) ?: "sv", p.getBoolean(CHILD, false), quiet)
    }
}

/** 풀기 전 알람의 판단(순수, JVM 시험 대상) */
object BootRules {
    /** 잠긴 동안 걸어 두는 수. 풀면 바로 거두고 보통 알람(400개)으로 바꾸므로 폰의 한도(500개) 안에 든다 */
    const val MAX = 60

    /** 울릴 시각 하나 */
    data class Ring(val at: Long, val quiet: Boolean)

    /** 같은 시각의 약은 하나로. 하나라도 소리로 울릴 약이면 소리로 */
    fun merge(all: List<Ring>): List<Ring> = all.groupBy { it.at }
        .map { (at, same) -> Ring(at, same.all { it.quiet }) }
        .sortedBy { it.at }

    fun encode(all: List<Ring>): String = all.joinToString(",") { "${it.at}${if (it.quiet) "q" else ""}" }

    fun decode(text: String?): List<Ring> = text.orEmpty().split(',').mapNotNull { one ->
        one.removeSuffix("q").toLongOrNull()?.let { Ring(it, one.endsWith("q")) }
    }

    /** 켜졌을 때 걸 것: 늦은 알람 시간 안에 놓친 것과 앞으로 올 것, 가까운 때부터 */
    fun pick(all: List<Ring>, now: Long, lateMs: Long): List<Ring> =
        all.filter { AlarmRules.scheduleMain(it.at, now, lateMs) }.sortedBy { it.at }.take(MAX)
}
