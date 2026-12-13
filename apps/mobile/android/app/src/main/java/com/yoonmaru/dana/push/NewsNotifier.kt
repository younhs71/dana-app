package com.yoonmaru.dana.push

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import com.yoonmaru.dana.MainActivity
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
        val items = mutableListOf<Pair<String, Long>>()
        d.db.query(
            "SELECT body, created_at FROM chat_message WHERE kind = 'news' AND person_id != ? " +
                "AND created_at > ? AND deleted_at IS NULL ORDER BY created_at LIMIT 5",
            arrayOf<Any?>(me, last)
        ).use { c ->
            while (c.moveToNext()) items += c.getString(0) to c.getLong(1)
        }
        if (items.isEmpty()) return
        channel(context)
        val nm = context.getSystemService(NotificationManager::class.java)
        for ((body, at) in items) {
            val id = (body + at).hashCode()
            nm.notify(id, build(context, id, body))
        }
        d.metaPut(META_LAST, items.maxOf { it.second }.toString())
    }

    fun test(context: Context) {
        channel(context)
        context.getSystemService(NotificationManager::class.java)
            .notify(TEST_ID, build(context, TEST_ID, "알림 시험이에요. 이 알림이 보이면 가족 소식이 이 폰에 와요"))
    }

    private const val TEST_ID = 7_010
    private const val SUPPORT_ID = 7_011
    private const val NOTICE_ID = 7_012

    /** 중요 공지가 올라왔어요(관리자 웹 ⑬) — 잠금 화면에는 앱 이름만, 공지 글은 알림에 넣지 않는다 */
    fun notice(context: Context) {
        channel(context)
        context.getSystemService(NotificationManager::class.java)
            .notify(NOTICE_ID, build(context, NOTICE_ID, "다나 공지가 올라왔어요. 다나 소식 방에서 볼 수 있어요"))
    }

    /** '문의에 답이 왔어요' — 잠금 화면에는 앱 이름만(공개판), 본문에도 문의 내용은 없다 */
    fun support(context: Context) {
        channel(context)
        context.getSystemService(NotificationManager::class.java)
            .notify(SUPPORT_ID, build(context, SUPPORT_ID, "문의에 답이 왔어요. 더보기 › 도움·문의에서 볼 수 있어요"))
    }

    private fun build(context: Context, id: Int, body: String) = NotificationCompat.Builder(context, CH)
        .setSmallIcon(R.drawable.ic_stat_dana)
        .setContentTitle(body.substringBefore('\n'))
        .setContentText(body.substringAfter('\n', "").ifBlank { null })
        .setContentIntent(
            PendingIntent.getActivity(
                context,
                id,
                Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
        )
        .setAutoCancel(true)
        .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
        .setPublicVersion(
            NotificationCompat.Builder(context, CH)
                .setSmallIcon(R.drawable.ic_stat_dana)
                .setContentTitle("다나")
                .build()
        )
        .build()

    private fun channel(context: Context) {
        context.getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel(CH, "가족 소식", NotificationManager.IMPORTANCE_HIGH).apply {
                lockscreenVisibility = NotificationCompat.VISIBILITY_PRIVATE
            }
        )
    }
}
