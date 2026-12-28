package com.yoonmaru.dana.push

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import androidx.core.app.NotificationCompat
import com.yoonmaru.dana.MainActivity
import com.yoonmaru.dana.R
import com.yoonmaru.dana.db.DanaDb
import com.yoonmaru.dana.dose.DoseRepo
import com.yoonmaru.dana.net.NativeHttp
import com.yoonmaru.dana.sync.LocalStore
import com.yoonmaru.dana.sync.MoveRules
import com.yoonmaru.dana.sync.ReleaseRules
import java.time.LocalTime

/**
 * 보호자 폰의 소식 알림(S7 기록이 아직 없어요 · S5n 많이 아파요 · N3 먹었대요).
 * 문구는 서버가 방에 남긴 그대로(이름 + 때, 약·아픈 곳 이름 없음). 잠금 화면에는 '다나'만.
 * 서버 문구는 두 줄(와이어프레임 B4 v4.5): 첫 줄은 알림 제목, 둘째 줄(시각 · 어디서)은 본문. 옛 한 줄 소식은 제목만.
 * 이 폰 사람 자신의 방 소식은 알리지 않는다(아이 폰이 자기 소식을 받지 않게). 가족 초대(N3i)만 예외다:
 * 받은 초대 · 내가 보낸 초대의 수락은 자기 방에 온다. 가족이 보낸 응원은 showCheers가 따로 알린다. 그새 끝난 초대는 서버에 물어 알리지 않는다.
 */
object NewsNotifier {
    private const val CH = "news"
    private const val META_LAST = "news_notified_at"
    private const val META_CHEER_FROM = "cheer_notified_from"
    private const val META_CHEERS = "cheer_notified_ids"
    private const val MAX_AT_ONCE = 5

    /** 폰이 꺼져 있다 켜져도 이틀 안의 응원은 알린다 */
    private const val CHEER_DAYS_MS = 2 * 24 * 3_600_000L

    /** D-1226-12: 이 사람과 가족으로 이어진 서버 시각을 적어 두는 자리(SyncEngine이 새로 이어질 때 씀) */
    fun linkedKey(person: String) = "news_from:$person"

    fun showNew(context: Context, d: DanaDb) {
        val me = d.metaGet(LocalStore.META_ME) ?: return
        showNews(context, d, me)
        showCheers(context, d, me)
    }

    private fun showNews(context: Context, d: DanaDb, me: String) {
        val last = d.metaGet(META_LAST)?.toLongOrNull() ?: (System.currentTimeMillis() - 6 * 3_600_000L)
        val child = DoseRepo(d).via(me) == "child_phone"
        val linked = HashMap<String, Long?>()
        val items = mutableListOf<News>()
        var seen = last
        d.db.query(
            "SELECT body, created_at, person_id, subject_key FROM chat_message WHERE kind = 'news' " +
                "AND (person_id != ? OR subject_key LIKE 'invite:%') " +
                "AND created_at > ? AND deleted_at IS NULL ORDER BY created_at",
            arrayOf<Any?>(me, last)
        ).use { c ->
            while (items.size < MAX_AT_ONCE && c.moveToNext()) {
                val key = c.getString(3)
                val n = News(c.getString(0), c.getLong(1), c.getString(2), InviteNews.idOf(key))
                seen = n.at // 알리지 않는 줄도 본 것으로 친다(다음에 또 걸리지 않게)
                val from = linked.getOrPut(n.person) { d.metaGet(linkedKey(n.person))?.toLongOrNull() }
                val mine = NewsRules.forMe(key, me) && NewsRules.afterLink(n.at, from)
                if (mine && !(child && n.person == me)) items += n
            }
        }
        val alive = if (items.any { it.invite != null }) liveInvites(context) else null
        channel(context)
        val nm = context.getSystemService(NotificationManager::class.java)
        for (n in items) {
            if (n.invite != null && alive != null && n.invite !in alive) continue
            val id = (n.body + n.at).hashCode()
            nm.notify(id, build(context, id, n.body, OpenTarget.room(n.person), n.at))
        }
        if (seen > last) d.metaPut(META_LAST, seen.toString())
    }

    /**
     * D-1226-10: 가족이 보낸 응원을 앱을 닫아 둔 그 사람(어른 · 아이) 폰에 알린다. 이미 대화방에서 읽은 것은 빼고, 조용한 시간에는 소리 없이.
     * 보낸 때는 보낸 폰의 시계라 순서가 뒤바뀔 수 있다 → 마지막 시각이 아니라 알린 줄 id로 한 번만 알린다.
     */
    private fun showCheers(context: Context, d: DanaDb, me: String) {
        val now = System.currentTimeMillis()
        val since = d.metaGet(META_CHEER_FROM)?.toLongOrNull()
            ?: (now - 6 * 3_600_000L).also { d.metaPut(META_CHEER_FROM, it.toString()) } // 새 판 첫 실행에 옛 응원이 쏟아지지 않게
        val done = d.metaGet(META_CHEERS).orEmpty().split(',').filter { it.isNotEmpty() }
        val readAt = OpenTarget.seenAt(context, d, OpenTarget.MY_ROOM)
        val window = maxOf(since, now - CHEER_DAYS_MS)
        val rows = d.db.query(
            "SELECT m.id, m.created_at, (SELECT l.guardian_name FROM care_link l WHERE l.person_id = m.person_id " +
                "AND l.guardian_id = m.sender_id AND l.deleted_at IS NULL) FROM chat_message m " +
                "WHERE m.kind = 'cheer' AND m.sender_kind = 'guardian' AND m.person_id = ? AND m.sender_id != ? " +
                "AND m.created_at > ? AND m.deleted_at IS NULL ORDER BY m.created_at",
            arrayOf<Any?>(me, me, window)
        ).use { c ->
            generateSequence {
                if (c.moveToNext()) Cheer(c.getString(0), c.getLong(1), c.getString(2)) else null
            }.toList()
        }
        val fresh = rows.filter { it.id !in done }
        if (fresh.isEmpty()) return
        channel(context)
        val nm = context.getSystemService(NotificationManager::class.java)
        val quiet = quietNow(d)
        for (m in fresh.filter { !OpenTarget.isRead(it.at, readAt) }.takeLast(MAX_AT_ONCE)) {
            val id = m.id.hashCode()
            nm.notify(id, build(context, id, NewsRules.cheerTitle(m.from), OpenTarget.MY_ROOM, m.at, quiet))
        }
        d.metaPut(META_CHEERS, rows.joinToString(",") { it.id })
    }

    /** 이 폰의 조용한 시간(device_setting, 기본 22:00~07:00) */
    private fun quietNow(d: DanaDb): Boolean =
        d.db.query("SELECT quiet_start, quiet_end FROM device_setting LIMIT 1").use {
            val row = it.moveToFirst()
            val start = LocalTime.parse(if (row) it.getString(0) ?: "22:00" else "22:00")
            val end = LocalTime.parse(if (row) it.getString(1) ?: "07:00" else "07:00")
            NewsRules.quietAt(LocalTime.now(), start, end)
        }

    private data class News(val body: String, val at: Long, val person: String, val invite: String?)

    private data class Cheer(val id: String, val at: Long, val from: String?)

    /** 아직 할 일이 남은 초대(받아서 답할 것 · 수락돼서 확인할 것). 못 물어봤으면 null → 거르지 않고 알린다 */
    private fun liveInvites(context: Context): Set<String>? = runCatching {
        val r = NativeHttp(context).authed("POST", "/v1/invites/inbox", "{}")
        if (r.status == 200) InviteNews.live(r.body) else null
    }.getOrNull()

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
    private const val RELEASED_ID = 7_013
    private const val MOVE_ID = 7_014
    private const val META_MOVE_ASK = "move_ask_told"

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

    /** N5i 이 폰의 약 알람이 꺼졌음(다른 폰으로 옮김 · 탈퇴 · 운영팀). 누르면 앱이 까닭 화면(O00r · O00e)으로 연다 */
    fun released(context: Context, reason: String?) {
        channel(context)
        val (title, body) = ReleaseRules.notice(reason)
        context.getSystemService(NotificationManager::class.java)
            .notify(RELEASED_ID, build(context, RELEASED_ID, "$title\n$body"))
    }

    /** N5j 새 폰으로 옮길지 묻는 알림. 약 이름 · 가족 이름은 넣지 않는다. 물음이 끝났으면 거둔다 */
    fun moveAsk(context: Context, d: DanaDb, ask: String?) {
        val nm = context.getSystemService(NotificationManager::class.java)
        if (ask == null) return nm.cancel(MOVE_ID)
        if (!MoveRules.askNew(ask, d.metaGet(META_MOVE_ASK), MainActivity.front)) return
        channel(context)
        nm.notify(MOVE_ID, build(context, MOVE_ID, "새 폰으로 옮길까요?\n눌러서 확인해 주세요.", OpenTarget.MOVE))
        d.metaPut(META_MOVE_ASK, ask)
    }

    fun clearReleased(context: Context) {
        context.getSystemService(NotificationManager::class.java).cancel(RELEASED_ID)
    }

    private fun build(
        context: Context,
        id: Int,
        body: String,
        target: String? = null,
        at: Long = System.currentTimeMillis(),
        silent: Boolean = false
    ): Notification {
        val b = NotificationCompat.Builder(context, CH)
            .setSmallIcon(R.drawable.ic_stat_dana)
            .setContentTitle(body.substringBefore('\n'))
            .setContentText(body.substringAfter('\n', "").ifBlank { null })
            .setContentIntent(OpenTarget.open(context, id, target ?: OpenTarget.MY_ROOM))
            .setAutoCancel(true)
            .setSilent(silent)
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
