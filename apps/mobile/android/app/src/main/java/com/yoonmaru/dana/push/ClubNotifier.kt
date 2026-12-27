package com.yoonmaru.dana.push

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import androidx.core.app.NotificationCompat
import com.yoonmaru.dana.R

/**
 * 같은 병 모임 알림(COM-6, 명세 '모임 알림'). 서버가 보내는 것은 종류와 알림 번호뿐이고 글은 여기 정해진 한 줄이다.
 * 병 이름 · 모임 이름 · 말 · 사람 이름은 넣지 않는다. 약 알람과 다른 채널이고 화면을 덮지 않는다(IMPORTANCE_DEFAULT).
 */
object ClubNotifier {
    private const val CH = "club"

    fun show(context: Context, kind: String?, push: String?) {
        val line = ClubRules.line(kind) ?: return
        val target = OpenTarget.valid("club:$push") ?: return
        val nm = context.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CH, "모임 소식", NotificationManager.IMPORTANCE_DEFAULT))
        val id = ClubRules.id(kind, target)
        val b = NotificationCompat.Builder(context, CH)
            .setSmallIcon(R.drawable.ic_stat_dana)
            .setContentTitle(line)
            .setContentIntent(OpenTarget.open(context, id, target))
            .setAutoCancel(true)
            .setCategory(NotificationCompat.CATEGORY_SOCIAL)
        // 앱에서 이미 본 이야기의 알림은 거둔다. 처분 · 부탁 · 보호자 소식은 눌러 볼 때까지 남긴다
        if (ClubRules.isChatter(kind)) OpenTarget.mark(b, target, System.currentTimeMillis())
        nm.notify(id, b.build())
    }
}

/** 모임 알림의 글과 번호(순수, JVM 시험 대상) */
object ClubRules {
    private val LINES = mapOf(
        "talk" to "모임에 새 이야기가 왔어요",
        "reply" to "모임에 답글이 왔어요",
        "comment" to "내 글에 댓글이 달렸어요",
        "open" to "기다리던 모임이 열렸어요",
        "seat" to "대화방 자리가 났어요",
        "held" to "모임에서 확인할 것이 있어요",
        "lived" to "모임에서 겪은 이야기를 여쭤요",
        "peer" to "다나에서 알려 드릴 것이 있어요"
    )
    private val CHATTER = listOf("talk", "reply", "comment")
    private const val FIRST_ID = 7_020

    /** 모르는 종류면 null → 알리지 않는다 */
    fun line(kind: String?): String? = LINES[kind]

    fun isChatter(kind: String?): Boolean = kind in CHATTER

    /** 새 이야기 · 답글 · 댓글은 종류마다 하나만 남기고(새것이 덮음) 나머지는 저마다 하나 */
    fun id(kind: String?, target: String): Int =
        if (isChatter(kind)) FIRST_ID + CHATTER.indexOf(kind) else target.hashCode()
}
