package com.yoonmaru.dana.dose

import android.app.Notification
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.media.RingtoneManager
import android.net.Uri
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import android.os.VibrationAttributes
import android.os.VibrationEffect
import android.os.VibratorManager
import android.util.Log

/**
 * R-1220-05 2차 재시험(12/20, 0.1.795 S22 plus): 알림이 category=alarm · 채널 USAGE_ALARM이어도 삼성 무음 모드에서
 * 채널 소리 · 진동이 재생되지 않았다 → 알림 채널에 기대지 않고 앱이 알람 소리(MediaPlayer, USAGE_ALARM = 알람 음량)와
 * 진동(VibrationAttributes USAGE_ALARM)을 직접 한 번 울린다(시계 앱 알람과 같은 길). 무음 · 진동 모드 · 방해 금지 '알람 허용'에서도 울린다.
 * 짧은 포그라운드 서비스(shortService, 3분 한도)로 돌리고, 알림은 약 알림 그 자체(같은 id)를 쓴다 — 알림이 하나 더 생기지 않는다.
 * 멈춤: 소리가 한 번 끝나면 · 30초 · 알림 버튼(먹었어요 · 조금 있다가) · 알림을 밀어 지움 · 사람이 앱을 열면(전체화면 알람이 띄운 화면은 아님).
 */
class DoseRinger : Service() {
    private var player: MediaPlayer? = null
    private val handler = Handler(Looper.getMainLooper())
    private val stopper = Runnable { finish("limit") }

    /** 지금 울림에 붙어 있는 알림 id(포그라운드 서비스 알림은 cancel이 안 먹는다) */
    private var ringing: Int? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            val drop = if (intent.hasExtra(EXTRA_DROP)) intent.getIntExtra(EXTRA_DROP, 0) else null
            finish(intent.getStringExtra(EXTRA_WHY) ?: "stop", drop)
            return START_NOT_STICKY
        }
        val id = intent?.getIntExtra(EXTRA_ID, 0) ?: 0
        val notification = intent?.getParcelableExtra(EXTRA_NOTIFICATION, Notification::class.java)
        if (notification == null) {
            stopSelf()
            return START_NOT_STICKY
        }
        // 같은 시각의 다른 묶음이 울리던 중이면 그 알림은 떼어 남긴다. 그냥 바꾸면 폰이 앞 알림을 지운다
        if (ringing != null && ringing != id) stopForeground(STOP_FOREGROUND_DETACH)
        startForeground(id, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SHORT_SERVICE)
        ringing = id
        stopSound()
        val mode = intent.getStringExtra(EXTRA_MODE) ?: "sv"
        if (RingRules.sound(mode)) playSound(mode)
        if (RingRules.vibrate(mode)) vibrate()
        handler.removeCallbacks(stopper)
        handler.postDelayed(stopper, RingRules.MAX_MS)
        return START_NOT_STICKY
    }

    /** 폰 설정에서 고른 알람 소리로 울린다(D-1226-09). 그 소리를 못 열면 폰 기본 알람 소리로 */
    private fun playSound(mode: String) {
        val fallback = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
            ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
        val channel = getSystemService(NotificationManager::class.java)
            .getNotificationChannel(DoseNotifier.ringChannel(mode))
        RingRules.sounds(channel != null, channel?.sound, fallback).any { play(it) }
    }

    private fun play(uri: Uri): Boolean {
        val p = MediaPlayer()
        return runCatching {
            p.setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build()
            )
            p.setDataSource(this, uri)
            p.isLooping = false
            p.setOnCompletionListener { finish("sound-end") }
            p.prepare()
            p.start()
            player = p
        }.onFailure {
            Log.w(TAG, "알람 소리 재생 실패", it)
            p.release()
        }.isSuccess
    }

    private fun vibrate() {
        runCatching {
            val vm = getSystemService(VibratorManager::class.java)
            vm.defaultVibrator.vibrate(
                VibrationEffect.createWaveform(RingRules.VIBRATE, -1),
                VibrationAttributes.createForUsage(VibrationAttributes.USAGE_ALARM)
            )
        }.onFailure { Log.w(TAG, "알람 진동 실패", it) }
    }

    private fun stopSound() {
        player?.let { p ->
            runCatching { if (p.isPlaying) p.stop() }
            p.release()
        }
        player = null
    }

    /** [why] 멈춘 까닭(폰 로그용): open 앱을 엶 · answer 답함 · swipe 알림 지움 · sound-end 소리 끝 · limit 30초 · timeout */
    private fun finish(why: String, drop: Int? = null) {
        Log.i(TAG, "멈춤 $why (울린 지 ${startedAt?.let { SystemClock.elapsedRealtime() - it }}ms)")
        handler.removeCallbacks(stopper)
        stopSound()
        runCatching { getSystemService(VibratorManager::class.java).defaultVibrator.cancel() }
        // 알림은 남긴다(버튼으로 답할 수 있게). 이미 지운 알림이면 그대로 없음.
        // 단, 울리는 중에 답한 회차의 알림은 여기서 지운다 — 남으면 다시 울릴 때 전체 화면이 안 뜬다(D-1226-63)
        stopForeground(if (drop != null && drop == ringing) STOP_FOREGROUND_REMOVE else STOP_FOREGROUND_DETACH)
        ringing = null
        stopSelf()
    }

    /** shortService 3분 한도에 닿으면 바로 멈춘다(넘기면 앱이 멈춤 처리됨) */
    override fun onTimeout(startId: Int, fgsType: Int) = finish("timeout")

    /** Android 14(API 34)는 이쪽을 부른다 */
    @Deprecated("API 35부터 onTimeout(startId, fgsType)")
    override fun onTimeout(startId: Int) = finish("timeout")

    override fun onDestroy() {
        handler.removeCallbacks(stopper)
        stopSound()
        super.onDestroy()
    }

    companion object {
        const val TAG = "DoseRinger"
        private const val EXTRA_ID = "id"
        private const val EXTRA_NOTIFICATION = "notification"
        private const val EXTRA_MODE = "mode"
        const val EXTRA_WHY = "why"
        private const val EXTRA_DROP = "drop"
        const val ACTION_STOP = "com.yoonmaru.dana.RING_STOP"

        /** 마지막으로 울리기 시작한 때(켠 뒤 흐른 시간). 앱 화면이 멈출지 정할 때 본다 */
        @Volatile
        var startedAt: Long? = null
            private set

        /**
         * 전체화면 알람이 앱 화면을 띄운 때(켠 뒤 흐른 시간). null이면 앱을 여는 것은 사람이다.
         * 화면이 꺼졌거나 잠긴 채 울리면 알림이 곧 화면을 띄우므로 울릴 때 바로 적는다 — 화면 쪽 신호(새 인텐트 · 물러남)는
         * 순서가 뒤섞이고 빠질 수 있어 기대지 않는다(D-1226-07 0.1.1049 재시험)
         */
        @Volatile
        var openedAt: Long? = null

        /** 사람이 아이콘 · 알림을 누르거나 홈으로 나감 → 다음에 앱을 열면 멈춘다. 알람이 막 띄운 때의 신호는 무시한다 */
        fun personMoved() {
            if (RingRules.settleLeft(openedAt, SystemClock.elapsedRealtime()) == 0L) openedAt = null
        }

        /**
         * 약 알림을 띄우면서 울린다([opens] 전체화면 알람이 앱 화면을 스스로 띄우는지).
         * 서비스를 못 띄우면(정확한 알람 허락이 없거나 알람이 온 지 오래돼 뒤에서 시작이 막힘 등) false
         */
        fun start(context: Context, id: Int, notification: Notification, mode: String, opens: Boolean): Boolean {
            val now = SystemClock.elapsedRealtime()
            startedAt = now
            val before = openedAt
            openedAt = RingRules.openedOnStart(opens, before, now)
            Log.i(TAG, "울림 시작 전체화면=$opens 앞 알람이 띄운 지=${before?.let { now - it }}ms")
            return runCatching {
                context.startForegroundService(
                    Intent(context, DoseRinger::class.java)
                        .putExtra(EXTRA_ID, id)
                        .putExtra(EXTRA_NOTIFICATION, notification)
                        .putExtra(EXTRA_MODE, mode)
                )
            }.onFailure { Log.w(TAG, "울림 서비스 시작 실패", it) }.isSuccess
        }

        /** [drop] 이 알림 id가 지금 울림의 것이면 알림까지 지운다 */
        fun stop(context: Context, why: String, drop: Int? = null) {
            val intent = Intent(context, DoseRinger::class.java).setAction(ACTION_STOP).putExtra(EXTRA_WHY, why)
            if (drop != null) intent.putExtra(EXTRA_DROP, drop)
            runCatching { context.startService(intent) }
        }
    }
}

/** 울림 판단(순수, JVM 시험 대상) */
object RingRules {
    /** 한 번 울리는 최대 길이(알람 소리가 길거나 반복되는 파일이어도 여기서 멈춤) */
    const val MAX_MS = 30_000L

    /** 진동 모양(쉼 · 울림 반복) */
    val VIBRATE = longArrayOf(0, 600, 400, 600, 400, 600)

    /**
     * 앱 화면이 앞에 올 때 울림을 멈출지. 전체화면 알람이 스스로 띄운 화면([alarmAt])이면 한 번 울리는 동안은 멈추지 않는다
     * (D-1226-07: 띄우자마자 1초 안에 소리가 꺼졌다). 사람이 연 것(null)이면 멈춘다
     */
    fun stopOnOpen(alarmAt: Long?, now: Long): Boolean = alarmAt == null || now - alarmAt !in 0..MAX_MS

    /**
     * 새로 울리기 시작할 때 적을 '알람이 화면을 띄운 때'. 같은 시각에 약 묶음이 둘이면 앞 알람이 화면을 이미 켜 두어
     * 뒤 알람은 스스로 띄우지 않는다([opens]=false). 이때 비우면 앞 알람이 띄운 화면을 사람이 연 것으로 보고 2초 만에 멈춘다
     * → 앞 알람이 띄운 화면이 아직 그대로면([before], 사람이 나가면 비워짐) 이어 간다
     */
    fun openedOnStart(opens: Boolean, before: Long?, now: Long): Long? =
        if (opens || !stopOnOpen(before, now)) now else null

    /** 전체화면 알람이 앱 화면을 스스로 띄우는 때: 화면이 꺼졌거나 잠김. 쓰는 중이면 위쪽 알림으로만 뜬다 */
    fun opensItself(screenOn: Boolean, locked: Boolean): Boolean = !screenOn || locked

    /** 전체화면 알람이 화면을 켜고 자리 잡는 동안. 이 사이의 화면 신호는 순서가 뒤섞일 수 있다 */
    const val SETTLE_MS = 2_000L

    /** [since]에서 자리 잡기까지 남은 시간(지났거나 없으면 0) */
    fun settleLeft(since: Long?, now: Long): Long {
        val age = now - (since ?: return 0L)
        return if (age in 0 until SETTLE_MS) SETTLE_MS - age else 0L
    }

    /** FR-NTF-014: sv 소리+진동 · v 진동만 · s 소리만 */
    fun sound(mode: String): Boolean = mode != "v"

    fun vibrate(mode: String): Boolean = mode != "s"

    /**
     * 울릴 소리 후보(앞에서부터 열리는 것). 폰 설정에서 고른 소리([picked]) 다음 폰 기본([fallback]).
     * 채널이 있는데 소리가 없으면 사람이 '무음'을 고른 것이라 울리지 않는다(진동은 울리는 방식대로)
     */
    fun <T : Any> sounds(hasChannel: Boolean, picked: T?, fallback: T?): List<T> =
        if (hasChannel && picked == null) emptyList() else listOfNotNull(picked, fallback).distinct()
}
