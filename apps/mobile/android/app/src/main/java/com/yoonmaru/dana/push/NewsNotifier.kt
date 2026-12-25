package com.yoonmaru.dana.push

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import androidx.core.app.NotificationCompat
import com.yoonmaru.dana.R
import com.yoonmaru.dana.db.DanaDb
import com.yoonmaru.dana.sync.LocalStore

/**
 * 보호자 폰의 소식 알림(S7 기록이 아직 없어요 · S5n 많이 아파요 · N3 먹었대요).
 * 문구는 서버가 방에 남긴 그대로(이름 + 때, 약·아픈 곳 이름 없음). 잠금 화면에는 '다나'만.
 * 서버 문구는 두 줄(와이어프레임 B4 v4.5): 첫 줄은 알림 제목, 둘째 줄(시각 · 어디서)은 본문. 옛 한 줄 소식은 제목만.
 * 이 폰 사람 자신의 방 소식은 알리지 않는다(아이 폰이 자기 소식을 받지 않게).
 */
object NewsNotifier {
    private const val CH = "news"
    private const val META_LAST = "news_notified_at"

    fun showNew(context: Context, d: DanaDb) {
        val me = d.metaGet(LocalStore.META_ME) ?: return
        val last = d.metaGet(META_LAST)?.toLongOrNull() ?: (System.currentTimeMillis() - 6 * 3_600_000L)
        val items = mutableListOf<Triple<String, Long, String>>()
        d.db.query(
            "SELECT body, created_at, person_id FROM chat_message WHERE kind = 'news' AND person_id != ? " +
                "AND created_at > ? AND deleted_at IS NULL ORDER BY created_at LIMIT 5",
            arrayOf<Any?>(me, last)
        ).use { c ->
            while (c.moveToNext()) items += Triple(c.getString(0), c.getLong(1), c.getString(2))
        }
        if (items.isEmpty()) return
        channel(context)
        val nm = context.getSystemService(NotificationManager::class.java)
        for ((body, at, person) in items) {
            val id = (body + at).hashCode()
            nm.notify(id, build(context, id, body, OpenTarget.room(person), at))
        }
        d.metaPut(META_LAST, items.maxOf { it.second }.toString())
    }

    fun test(context: Context) {
        channel(context)
        context.getSystemService(NotificationManager::class.java)
            .notify(TEST_ID, build(context, TEST_ID, "알림 시험이에요. 이 알림이 보이면 가족 소식이 이 폰에 와요"))
    }

    /** 앱으로 돌아오면 시험 알림은 할 일을 다 했다(아이콘 숫자가 남지 않게) */
    fun clearTest(context: Context) {
        context.getSystemService(NotificationManager::class.java).cancel(TEST_ID)
    }

    private const val TEST_ID = 7_010
    private const val SUPPORT_ID = 7_011
    private const val NOTICE_ID = 7_012

    /** 중요 공지가 올라왔어요(관리자 웹 ⑬) — 잠금 화면에는 앱 이름만, 공지 글은 알림에 넣지 않는다 */
    fun notice(context: Context) {
        channel(context)
        context.getSystemService(NotificationManager::class.java)
            .notify(
                NOTICE_ID,
                build(context, NOTICE_ID, "다나 공지가 올라왔어요. 다나 소식 방에서 볼 수 있어요", OpenTarget.NEWS)
            )
    }

    /** '문의에 답이 왔어요' — 잠금 화면에는 앱 이름만(공개판), 본문에도 문의 내용은 없다 */
    fun support(context: Context) {
        channel(context)
        context.getSystemService(NotificationManager::class.java)
            .notify(
                SUPPORT_ID,
                build(context, SUPPORT_ID, "문의에 답이 왔어요. 더보기 › 도움·문의에서 볼 수 있어요", OpenTarget.HELP)
            )
    }

    private fun build(
        context: Context,
        id: Int,
        body: String,
        target: String? = null,
        at: Long = System.currentTimeMillis()
    ): Notification {
        val b = NotificationCompat.Builder(context, CH)
            .setSmallIcon(R.drawable.ic_stat_dana)
            .setContentTitle(body.substringBefore('\n'))
            .setContentText(body.substringAfter('\n', "").ifBlank { null })
            .setContentIntent(OpenTarget.open(context, id, target ?: OpenTarget.MY_ROOM))
            .setAutoCancel(true)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setPublicVersion(
                NotificationCompat.Builder(context, CH)
                    .setSmallIcon(R.drawable.ic_stat_dana)
                    .setContentTitle("다나")
                    .build()
            )
        if (target != null) OpenTarget.mark(b, target, at)
        return b.build()
    }

    private fun channel(context: Context) {
        context.getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel(CH, "가족 소식", NotificationManager.IMPORTANCE_HIGH).apply {
                lockscreenVisibility = NotificationCompat.VISIBILITY_PRIVATE
            }
        )
    }
}
