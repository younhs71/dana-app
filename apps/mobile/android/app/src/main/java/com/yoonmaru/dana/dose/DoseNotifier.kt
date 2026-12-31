package com.yoonmaru.dana.dose

import android.app.KeyguardManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import com.yoonmaru.dana.Knobs
import com.yoonmaru.dana.LocalPrefs
import com.yoonmaru.dana.MainActivity
import com.yoonmaru.dana.R
import com.yoonmaru.dana.push.OpenTarget

/**
 * 약 알림. 제목은 '아침 약 먹을 시간이에요'처럼 때만, 약 이름은 넣지 않는다(R22).
 * 잠금 화면에는 앱 이름만 보이게(VISIBILITY_PRIVATE, 보안설계서 8장).
 * 버튼: 먹었어요 · 조금 있다가(아이 폰은 '조금 뒤에', FR-NTF-005).
 */
object DoseNotifier {
    /**
     * R-1220-05(12/20 하늘이 폰): 소리+진동으로 골랐는데 폰이 무음·진동 모드면 팝업만 떴다 — 채널 소리가 '알림' 소리라
     * 폰 벨소리 모드를 따름. 약 알람은 '알람' 소리(USAGE_ALARM, 알람 음량)로 울려 무음·진동 모드에서도 울린다.
     * 채널은 만든 뒤 소리 종류를 바꿀 수 없어 새 id로 만들고 옛 채널은 지운다.
     */
    const val CH_SOUND = "dose_alarm_sv"
    const val CH_QUIET = "dose_quiet"

    /** FR-NTF-014 울리는 방식: 채널은 만든 뒤 소리·진동을 바꿀 수 없어 방식마다 채널을 둔다 */
    const val CH_VIBRATE = "dose_alarm_v"
    const val CH_SOUND_ONLY = "dose_alarm_s"

    /**
     * R-1220-05 2차(12/20): 약 알람의 소리 · 진동은 DoseRinger가 직접 울린다. 채널은 소리 · 진동 없이 띄우기만(겹쳐 울리지 않게)
     * D-1226-09: 울릴 소리는 폰 설정에서 고른 ringChannel()의 소리를 DoseRinger가 읽어 쓴다
     */
    const val CH_RING = "dose_ring"

    /** 옛 판 채널(알림 소리). 새 판을 처음 띄울 때 지운다 */
    private val OLD_CHANNELS = listOf("dose_sound", "dose_v", "dose_s")

    /** 진동 모양(쉼 · 울림 반복) */
    private val VIBRATE = longArrayOf(0, 600, 400, 600, 400, 600)

    private fun alarmAudio(): AudioAttributes = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_ALARM)
        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
        .build()

    private fun alarmSound() = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
        ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)

    /** 지금 고른 울리는 방식의 채널(조용한 알림은 늘 CH_QUIET) */
    fun ringChannel(context: Context): String = ringChannel(LocalPrefs.ring(context))

    fun ringChannel(mode: String): String = when (mode) {
        "v" -> CH_VIBRATE
        "s" -> CH_SOUND_ONLY
        else -> CH_SOUND
    }

    fun channels(context: Context) {
        val nm = context.getSystemService(NotificationManager::class.java)
        OLD_CHANNELS.forEach { if (nm.getNotificationChannel(it) != null) nm.deleteNotificationChannel(it) }
        nm.createNotificationChannel(
            NotificationChannel(CH_SOUND, "약 알람(소리+진동)", NotificationManager.IMPORTANCE_HIGH).apply {
                lockscreenVisibility = NotificationCompat.VISIBILITY_PRIVATE
                setSound(alarmSound(), alarmAudio())
                enableVibration(true)
                vibrationPattern = VIBRATE
            }
        )
        nm.createNotificationChannel(
            NotificationChannel(CH_VIBRATE, "약 알람(진동만)", NotificationManager.IMPORTANCE_HIGH).apply {
                lockscreenVisibility = NotificationCompat.VISIBILITY_PRIVATE
                setSound(null, null)
                enableVibration(true)
                vibrationPattern = VIBRATE
            }
        )
        nm.createNotificationChannel(
            NotificationChannel(CH_SOUND_ONLY, "약 알람(소리만)", NotificationManager.IMPORTANCE_HIGH).apply {
                lockscreenVisibility = NotificationCompat.VISIBILITY_PRIVATE
                setSound(alarmSound(), alarmAudio())
                enableVibration(false)
            }
        )
        nm.createNotificationChannel(
            NotificationChannel(CH_RING, "약 알람", NotificationManager.IMPORTANCE_HIGH).apply {
                lockscreenVisibility = NotificationCompat.VISIBILITY_PRIVATE
                setSound(null, null)
                enableVibration(false)
            }
        )
        nm.createNotificationChannel(
            NotificationChannel(CH_QUIET, "약 알림(조용히)", NotificationManager.IMPORTANCE_LOW).apply {
                lockscreenVisibility = NotificationCompat.VISIBILITY_PRIVATE
                setSound(null, null)
                enableVibration(false)
            }
        )
    }

    /** fullScreen: 아이 폰 잠금 화면 알람(K2L)·어른 전체화면 알람(N2) — 잠겨 있으면 앱 화면이 잠금 위로 뜬다 */
    fun show(
        context: Context,
        occurrenceId: String,
        slot: String?,
        quiet: Boolean,
        child: Boolean,
        fullScreen: Boolean = false
    ) {
        channels(context)
        val id = occurrenceId.hashCode()
        val elder = !child && LocalPrefs.elder(context)
        val later = if (elder) AlarmRules.laterText(laterMinutes(context)) else laterLabel(child)
        val open = OpenTarget.open(context, id, OpenTarget.MY_ROOM)
        val ch = if (quiet) CH_QUIET else CH_RING
        val n = NotificationCompat.Builder(context, ch)
            .setSmallIcon(R.drawable.ic_stat_dana)
            .setContentTitle(DosePlanner.title(slot, child))
            .setContentText(body(child))
            .setContentIntent(open)
            .setAutoCancel(true)
            // R-1220-05 재시험(12/20): Android 15+는 CATEGORY_ALARM 알림만 채널의 USAGE_ALARM 소리를 쓴다(그 밖은
            // USAGE_NOTIFICATION으로 낮춰 무음 모드에서 소리 없음 · 방해 금지 '알람 허용'에서 막힘) → 울리는 약 알람은 늘 ALARM
            .setCategory(if (quiet) NotificationCompat.CATEGORY_REMINDER else NotificationCompat.CATEGORY_ALARM)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setPublicVersion(
                NotificationCompat.Builder(context, ch)
                    .setSmallIcon(R.drawable.ic_stat_dana)
                    .setContentTitle("다나")
                    .build()
            )
            .addAction(0, "먹었어요", action(context, occurrenceId, DoseActionReceiver.TAKEN))
            .addAction(0, later, action(context, occurrenceId, DoseActionReceiver.LATER))
            .setDeleteIntent(stopRing(context, id))
        // K-04: 전체 화면 허락이 꺼져 있으면 보통 알림으로(설정 화면에 '허락 필요' 줄이 보인다)
        val nm = context.getSystemService(NotificationManager::class.java)
        val full = fullScreen && nm.canUseFullScreenIntent()
        // 화면이 꺼졌거나 잠겨 있으면 폰이 전체화면 알람으로 앱 화면을 스스로 띄운다(알림을 띄우면 화면이 켜지므로 먼저 본다)
        val screenOn = context.getSystemService(PowerManager::class.java).isInteractive
        val locked = context.getSystemService(KeyguardManager::class.java).isKeyguardLocked
        val opens = full && RingRules.opensItself(screenOn, locked)
        if (full) {
            n.setFullScreenIntent(overLock(context, occurrenceId), true).setCategory(NotificationCompat.CATEGORY_ALARM)
        }
        val built = n.build()
        // 앞 알림이 남은 채 갱신만 하면 전체 화면 알람이 다시 뜨지 않는다 → 지우고 새로 올린다(D-1226-63)
        if (!quiet) nm.cancel(id)
        nm.notify(id, built)
        // 폰이 앱을 다시 띄우지 않고 위쪽 알림만 내는 때가 있다(잠기지 않음 · opens로 봤는데도 안 띄움)
        // → 앞 알람 화면이 떠 있으면 바꾸게 늘 알려 준다. 앱도 띄우면 같은 회차라 한 번만 뜬다(D-1226-84)
        if (full && !quiet) MainActivity.tellRing(occurrenceId)
        // 조용한 알림은 울리지 않는다. 울리는 알림은 앱이 알람 소리 · 진동을 직접(무음 · 진동 모드에서도)
        if (quiet || DoseRinger.start(context, id, built, LocalPrefs.ring(context), opens)) return
        // 폰이 울림 서비스를 막았으면 소리 없는 알림만 남는다 → 소리 · 진동이 있는 채널로 바꿔 알림이라도 울리게(D-1226-87)
        nm.notify(id, n.setChannelId(ringChannel(context)).build())
    }

    /**
     * 재부팅 뒤 잠금을 풀기 전의 약 알림(N2b). 폰 DB를 읽지 않는다. 어느 약인지 모르므로 답하는 버튼이 없다.
     * 누르면 폰이 먼저 잠금을 풀게 하고 앱을 연다. 약 이름이 없어 잠금 화면에 글을 그대로 보인다
     */
    fun showLocked(context: Context, mode: String, child: Boolean, quiet: Boolean) {
        channels(context)
        val n = NotificationCompat.Builder(context, if (quiet) CH_QUIET else CH_RING)
            .setSmallIcon(R.drawable.ic_stat_dana)
            .setContentTitle(if (child) "약 먹을 시간이에요" else "약 드실 시간이에요")
            .setContentText(if (child) "잠금을 풀면 볼 수 있어요" else "잠금을 풀면 약을 볼 수 있어요")
            .setContentIntent(OpenTarget.open(context, LOCKED_ID, OpenTarget.MY_ROOM))
            .setAutoCancel(true)
            .setCategory(if (quiet) NotificationCompat.CATEGORY_REMINDER else NotificationCompat.CATEGORY_ALARM)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setDeleteIntent(stopRing(context, LOCKED_ID))
        val nm = context.getSystemService(NotificationManager::class.java)
        val built = n.build()
        nm.notify(LOCKED_ID, built)
        if (quiet || DoseRinger.start(context, LOCKED_ID, built, mode, opens = false)) return
        nm.notify(LOCKED_ID, n.setChannelId(ringChannel(mode)).build())
    }

    fun cancelLocked(context: Context) {
        val nm = context.getSystemService(NotificationManager::class.java)
        if (nm.activeNotifications.none { it.id == LOCKED_ID }) return
        // 울리는 중이면 울림에 붙은 알림이라 울림부터 멈춘다
        DoseRinger.stop(context, "open", LOCKED_ID)
        nm.cancel(LOCKED_ID)
    }

    /** 잠금 화면 위로 앱을 띄우는 인텐트. [what]은 화면이 lockAlarm()으로 받아 가는 것(회차 id · 'recheck:{기록}:{차례}') */
    private fun overLock(context: Context, what: String): PendingIntent = PendingIntent.getActivity(
        context,
        what.hashCode() xor LOCK_BIT,
        Intent(context, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_NEW_TASK)
            .putExtra(MainActivity.EXTRA_LOCK, true)
            .putExtra(MainActivity.EXTRA_OCC, what),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    /**
     * E2rL 다시 여쭤보기(어르신 화면). 잠금 화면 알림에 곳 이름 없음. 전체 화면 허락이 없으면 보통 알림으로.
     * [key] 'recheck:{기록}:{차례}'. 같은 기록의 두 번째는 첫 번째 알림 자리를 덮는다
     */
    fun elderAsk(context: Context, key: String, fullScreen: Boolean) {
        channels(context)
        val id = elderId(key)
        val n = NotificationCompat.Builder(context, ringChannel(context))
            .setSmallIcon(R.drawable.ic_stat_dana)
            .setContentTitle("지금은 좀 어떠세요?")
            .setContentText("눌러서 알려 주세요")
            .setContentIntent(OpenTarget.open(context, id, OpenTarget.MY_ROOM))
            .setAutoCancel(true)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
        val nm = context.getSystemService(NotificationManager::class.java)
        if (fullScreen && nm.canUseFullScreenIntent()) {
            n.setFullScreenIntent(overLock(context, key), true).setCategory(NotificationCompat.CATEGORY_ALARM)
        }
        OpenTarget.mark(n, OpenTarget.MY_ROOM, System.currentTimeMillis())
        nm.cancel(id) // 첫 번째 물음이 남아 있어도 두 번째가 전체 화면으로 뜨게(D-1226-63)
        nm.notify(id, n.build())
    }

    /** 전체 화면으로 여쭤봤으면 같은 물음의 알림은 거둔다 */
    fun cancelElderAsk(context: Context, key: String) =
        context.getSystemService(NotificationManager::class.java).cancel(elderId(key))

    private fun elderId(key: String): Int = key.substringBeforeLast(':').hashCode()

    /** 알림을 밀어 지우면 울림도 멈춘다 */
    private fun stopRing(context: Context, id: Int): PendingIntent = PendingIntent.getService(
        context,
        id xor STOP_BIT,
        Intent(context, DoseRinger::class.java)
            .setAction(DoseRinger.ACTION_STOP)
            .putExtra(DoseRinger.EXTRA_WHY, "swipe"),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    /** X5 10분 전 미리 알림(조용한 채널, 버튼 없음). 정각 알림이 오면 같은 자리를 덮는다 */
    fun pre(context: Context, occurrenceId: String, slot: String?) {
        channels(context)
        val id = occurrenceId.hashCode()
        val open = OpenTarget.open(context, id, OpenTarget.MY_ROOM)
        val n = NotificationCompat.Builder(context, CH_QUIET)
            .setSmallIcon(R.drawable.ic_stat_dana)
            .setContentTitle(DosePlanner.preTitle(slot))
            .setContentIntent(open)
            .setAutoCancel(true)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .build()
        context.getSystemService(NotificationManager::class.java).notify(id, n)
    }

    /** 아이 아픈 곳 다시 묻기 알림. 잠금 화면에 곳 이름 없음 */
    fun recheck(context: Context, id: Int) {
        channels(context)
        val open = OpenTarget.open(context, id, OpenTarget.MY_ROOM)
        val n = NotificationCompat.Builder(context, ringChannel(context))
            .setSmallIcon(R.drawable.ic_stat_dana)
            .setContentTitle("아픈 곳은 지금 어때요?")
            .setContentText("눌러서 여남이에게 알려 줘요")
            .setContentIntent(open)
            .setAutoCancel(true)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .build()
        context.getSystemService(NotificationManager::class.java).notify(id, n)
    }

    /**
     * S8a 밤 정리 알림: '오늘 정리할 시간이에요' · 기록이 없는 약 N개(약 이름 없음). 누르면 밤 정리(D-1226-23), 그 방을 보면 거둔다.
     * 보호자 폰이면 [cared] = 챙기는 사람, 제목 앞에 그 이름
     */
    fun night(context: Context, openDoses: Int, cared: String?, name: String?) {
        channels(context)
        val open = OpenTarget.open(context, NIGHT_ID, OpenTarget.NIGHT)
        val n = NotificationCompat.Builder(context, ringChannel(context))
            .setSmallIcon(R.drawable.ic_stat_dana)
            .setContentTitle(NightRules.title(name.takeIf { cared != null }))
            .setContentText(NightRules.text(openDoses))
            .setContentIntent(open)
            .setAutoCancel(true)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
        val room = cared?.let { OpenTarget.room(it) } ?: OpenTarget.MY_ROOM
        OpenTarget.mark(n, room, System.currentTimeMillis())
        context.getSystemService(NotificationManager::class.java).notify(NIGHT_ID, n.build())
    }

    /** K-03 진료 · 약 끝나기 전 알림(보통 채널, 버튼 없음, 병원 · 약 이름 없음 R22) */
    fun care(context: Context, id: Int, title: String, text: String) {
        channels(context)
        val open = OpenTarget.open(context, id, OpenTarget.MY_ROOM)
        val n = NotificationCompat.Builder(context, ringChannel(context))
            .setSmallIcon(R.drawable.ic_stat_dana)
            .setContentTitle(title)
            .setContentText(text)
            .setContentIntent(open)
            .setAutoCancel(true)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
        OpenTarget.mark(n, OpenTarget.MY_ROOM, System.currentTimeMillis())
        context.getSystemService(NotificationManager::class.java).notify(id, n.build())
    }

    const val NIGHT_ID = 7_003
    private const val LOCKED_ID = 7_005
    private const val LOCK_BIT = 0x40000000
    private const val STOP_BIT = 0x20000000

    /** 알림의 '나중에'가 미루는 분: 어르신 화면은 화면 단추와 같은 다시 알림 간격, 그 밖은 later_minutes */
    fun laterMinutes(context: Context): Int {
        val knobs = Knobs.load(context)
        return if (LocalPrefs.elder(context)) LocalPrefs.againMinutes(context, knobs) else knobs.laterMinutes
    }

    fun laterLabel(child: Boolean): String = if (child) "조금 뒤에" else "조금 있다가"

    /** I-023: 아이 폰에는 대화방이 없다 — 눌러서 답한다 */
    fun body(child: Boolean): String = if (child) "눌러서 답해요" else "눌러서 대화방에서 확인해요"

    fun cancel(context: Context, occurrenceId: String) {
        DoseRinger.stop(context, "answer", occurrenceId.hashCode())
        context.getSystemService(NotificationManager::class.java).cancel(occurrenceId.hashCode())
    }

    private fun action(context: Context, occurrenceId: String, what: String): PendingIntent {
        val intent = Intent(context, DoseActionReceiver::class.java)
            .setAction(what)
            .putExtra(AlarmScheduler.EXTRA_OCCURRENCE, occurrenceId)
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        return PendingIntent.getBroadcast(context, (occurrenceId + what).hashCode(), intent, flags)
    }
}
