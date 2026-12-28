package com.yoonmaru.dana.dose

import android.app.AlarmManager
import android.app.NotificationManager
import android.content.Context
import com.yoonmaru.dana.db.DanaDb
import com.yoonmaru.dana.net.NativeHttp
import com.yoonmaru.dana.sync.LocalStore
import com.yoonmaru.dana.sync.MoveRules
import com.yoonmaru.dana.sync.MoveState
import org.json.JSONObject

/** 이 폰에서 약 알림이 정말 울릴 수 있는 상태인가(O03v 확인 · 관리자 웹). 계산이 아니라 폰에서 읽은 값 */
object AlarmState {
    private const val META_SENT = "alarm_state_sent"
    private const val META_AT = "alarm_state_at"

    fun notifications(context: Context): Boolean =
        context.getSystemService(NotificationManager::class.java).areNotificationsEnabled()

    fun exact(context: Context): Boolean = context.getSystemService(AlarmManager::class.java).canScheduleExactAlarms()

    /** 다음 약 알림의 때와 실제로 걸렸는지. 앞으로 7일 안에 울릴 약이 없으면 null */
    data class Next(val at: Long, val scheduled: Boolean)

    fun next(context: Context, d: DanaDb): Next? {
        val now = System.currentTimeMillis()
        val slot = d.db.query(
            "SELECT fire_at, os_request_code FROM alarm_slot WHERE kind = 'dose' AND fire_at > ? ORDER BY fire_at LIMIT 1",
            arrayOf<Any>(now)
        ).use { if (it.moveToFirst()) it.getLong(0) to it.getInt(1) else null }
        if (slot != null) return Next(slot.first, AlarmScheduler.isSet(context, slot.second))
        return AlarmScheduler.nextPlanned(context, now)?.let { Next(it, false) }
    }

    /** 서버에 알린다(바뀌었을 때 · 하루 한 번). 약 이름도 시각도 보내지 않는다. 옮기는 중에는 화면이 보낸다 */
    fun report(context: Context) {
        val d = DanaDb.get(context)
        if (d.metaGet(LocalStore.META_ME) == null || MoveState.moving(d)) return
        val next = next(context, d)
        val body = JSONObject()
            .put("notify", notifications(context))
            .put("exact", exact(context))
            .put("next", next?.scheduled ?: JSONObject.NULL)
            .toString()
        val now = System.currentTimeMillis()
        if (!MoveRules.reportDue(body, d.metaGet(META_SENT), d.metaGet(META_AT)?.toLongOrNull(), now)) return
        val r = NativeHttp(context).authed("POST", "/v1/devices/alarm", body)
        if (r.status !in 200..299) return
        d.metaPut(META_SENT, body)
        d.metaPut(META_AT, now.toString())
    }
}
