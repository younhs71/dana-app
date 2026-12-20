package com.yoonmaru.dana.dose

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.RingtoneManager
import androidx.core.app.NotificationCompat
import com.yoonmaru.dana.MainActivity
import com.yoonmaru.dana.R

/**
 * 약 알림. 제목은 '아침 약 먹을 시간이에요'처럼 때만, 약 이름은 넣지 않는다(R22).
 * 잠금 화면에는 앱 이름만 보이게(VISIBILITY_PRIVATE, 보안설계서 8장).
 * 버튼: 먹었어요 · 조금 있다가(아이 폰은 '조금 뒤에', FR-NTF-005).
 */
object DoseNotifier {
    /**
     * R-1220-05(12/20 단이 폰): 소리+진동으로 골랐는데 폰이 무음·진동 모드면 팝업만 떴다 — 채널 소리가 '알림' 소리라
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
    fun ringChannel(context: Context): String = when (com.yoonmaru.dana.LocalPrefs.ring(context)) {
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
        val open = PendingIntent.getActivity(
            context,
            id,
            Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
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
            .addAction(0, laterLabel(child), action(context, occurrenceId, DoseActionReceiver.LATER))
            .setDeleteIntent(stopRing(context, id))
        // K-04: 전체 화면 허락이 꺼져 있으면 보통 알림으로(설정 화면에 '허락 필요' 줄이 보인다)
        val nm = context.getSystemService(NotificationManager::class.java)
        if (fullScreen && nm.canUseFullScreenIntent()) {
            val lock = PendingIntent.getActivity(
                context,
                id xor LOCK_BIT,
                Intent(context, MainActivity::class.java)
                    .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_NEW_TASK)
                    .putExtra(MainActivity.EXTRA_LOCK, true)
                    .putExtra(MainActivity.EXTRA_OCC, occurrenceId),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            n.setFullScreenIntent(lock, true).setCategory(NotificationCompat.CATEGORY_ALARM)
        }
        val built = n.build()
        nm.notify(id, built)
        // 조용한 알림은 울리지 않는다. 울리는 알림은 앱이 알람 소리 · 진동을 직접(무음 · 진동 모드에서도)
        if (!quiet) DoseRinger.start(context, id, built, com.yoonmaru.dana.LocalPrefs.ring(context))
    }

    /** 알림을 밀어 지우면 울림도 멈춘다 */
    private fun stopRing(context: Context, id: Int): PendingIntent = PendingIntent.getService(
        context,
        id xor STOP_BIT,
        Intent(context, DoseRinger::class.java).setAction(DoseRinger.ACTION_STOP),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    /** X5 10분 전 미리 알림(조용한 채널, 버튼 없음). 정각 알림이 오면 같은 자리를 덮는다 */
    fun pre(context: Context, occurrenceId: String, slot: String?) {
        channels(context)
        val id = occurrenceId.hashCode()
        val open = PendingIntent.getActivity(
            context,
            id,
            Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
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
        val open = PendingIntent.getActivity(
            context,
            id,
            Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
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

    /** S8a 밤 정리 알림: '오늘 정리할 시간이에요' · 기록이 없는 약 N개(약 이름 없음) */
    fun night(context: Context, openDoses: Int) {
        channels(context)
        val open = PendingIntent.getActivity(
            context,
            NIGHT_ID,
            Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val text = if (openDoses > 0) "약 기록이 없는 것 ${openDoses}개" else "오늘 몸 상태 아직 없음"
        val n = NotificationCompat.Builder(context, ringChannel(context))
            .setSmallIcon(R.drawable.ic_stat_dana)
            .setContentTitle("오늘 정리할 시간이에요")
            .setContentText(text)
            .setContentIntent(open)
            .setAutoCancel(true)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .build()
        context.getSystemService(NotificationManager::class.java).notify(NIGHT_ID, n)
    }

    /** K-03 진료 · 약 끝나기 전 알림(보통 채널, 버튼 없음, 병원 · 약 이름 없음 R22) */
    fun care(context: Context, id: Int, title: String, text: String) {
        channels(context)
        val open = PendingIntent.getActivity(
            context,
            id,
            Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val n = NotificationCompat.Builder(context, ringChannel(context))
            .setSmallIcon(R.drawable.ic_stat_dana)
            .setContentTitle(title)
            .setContentText(text)
            .setContentIntent(open)
            .setAutoCancel(true)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .build()
        context.getSystemService(NotificationManager::class.java).notify(id, n)
    }

    private const val NIGHT_ID = 7_003
    private const val LOCK_BIT = 0x40000000
    private const val STOP_BIT = 0x20000000

    fun laterLabel(child: Boolean): String = if (child) "조금 뒤에" else "조금 있다가"

    /** I-023: 아이 폰에는 대화방이 없다 — 눌러서 답한다 */
    fun body(child: Boolean): String = if (child) "눌러서 답해요" else "눌러서 대화방에서 확인해요"

    fun cancel(context: Context, occurrenceId: String) {
        DoseRinger.stop(context)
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
