package com.yoonmaru.dana.push

import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Bundle
import androidx.core.app.NotificationCompat
import com.yoonmaru.dana.LocalPrefs
import com.yoonmaru.dana.MainActivity
import com.yoonmaru.dana.db.DanaDb
import com.yoonmaru.dana.dose.DoseNotifier
import com.yoonmaru.dana.dose.NightClose
import com.yoonmaru.dana.sync.LocalStore

/**
 * D-1225-03 알림이 가리키는 곳(명세 '알림을 눌러 열면 그 대화방').
 * - 누르면: MainActivity가 화면(window.__danaOpen)에 갈 곳을 건넨다
 * - 앱에서 이미 읽었으면: 앱을 나갈 때 그 알림을 거둔다(폰 아이콘 숫자 = 남은 알림 수)
 * 갈 곳: room:{사람 id} · room:me(이 폰 사람) · night(밤 정리 S8, D-1226-23) · news(다나 소식) · help(도움·문의)
 * · club:{알림 번호}(같은 병 모임, COM-6) · move(새 폰으로 옮길까요, WDR-2)
 */
object OpenTarget {
    const val EXTRA = "dana.open"
    private const val EXTRA_AT = "dana.at"
    const val MY_ROOM = "room:me"
    const val NEWS = "news"
    const val HELP = "help"
    const val NIGHT = "night"

    /** 새 폰으로 옮길까요(O00q) */
    const val MOVE = "move"
    private val SHAPE = Regex("^(room:[A-Za-z0-9-]{2,64}|club:[0-9a-f-]{36}|night|news|help|move)$")

    fun room(person: String) = "room:$person"

    fun valid(target: String?): String? = target?.takeIf { SHAPE.matches(it) }

    /** 알림을 눌렀을 때 앱을 여는 인텐트 */
    fun open(context: Context, id: Int, target: String): PendingIntent = PendingIntent.getActivity(
        context,
        id,
        Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP).putExtra(EXTRA, target),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    /** 읽으면 거둘 알림에 표시를 단다. at = 그 일이 생긴 때(epoch ms) */
    fun mark(b: NotificationCompat.Builder, target: String, at: Long): NotificationCompat.Builder = b.addExtras(
        Bundle().apply {
            putString(EXTRA, target)
            putLong(EXTRA_AT, at)
        }
    )

    /** 그 일이 생긴 뒤에 그 자리를 본 적이 있으면 읽은 알림 */
    fun isRead(at: Long, seenAt: Long?): Boolean = seenAt != null && at > 0 && seenAt >= at

    /** 앱에서 이미 본 알림 거두기. 표시 없는 알림(답할 약 알림 등)은 그대로 둔다 */
    fun clearRead(context: Context) {
        val nm = context.getSystemService(NotificationManager::class.java)
        val marked = nm.activeNotifications.filter { it.notification.extras.getString(EXTRA) != null }
        if (marked.isEmpty()) return
        val d = DanaDb.get(context)
        val seen = HashMap<String, Long?>()
        for (n in marked) {
            val target = n.notification.extras.getString(EXTRA) ?: continue
            val at = n.notification.extras.getLong(EXTRA_AT)
            val read = isRead(at, seen.getOrPut(target) { seenAt(context, d, target) })
            if (read || (n.id == DoseNotifier.NIGHT_ID && nightDone(d, at))) nm.cancel(n.tag, n.id)
        }
    }

    /** 밤 정리 알림이 온 날의 기록을 그새 다 적었거나, 이 폰이 더는 정리할 사람이 없으면 거둔다 */
    private fun nightDone(d: DanaDb, at: Long): Boolean {
        val night = NightClose(d)
        val who = night.subject() ?: return true
        return !night.left(who, at).due
    }

    fun seenAt(context: Context, d: DanaDb, target: String): Long? {
        if (target == NEWS) return LocalPrefs.get(context, "seen_news")?.toLongOrNull()
        if (target == HELP) return LocalPrefs.get(context, "seen_help")?.toLongOrNull()
        if (target.startsWith("club:")) return LocalPrefs.get(context, "seen_club")?.toLongOrNull()
        val me = d.metaGet(LocalStore.META_ME) ?: return null
        val person = if (target == MY_ROOM) me else target.removePrefix("room:")
        return d.db.query(
            "SELECT max(r.read_at) FROM room_read r JOIN chat_room c ON c.id = r.room_id " +
                "WHERE c.person_id = ? AND c.kind = 'yeonami' AND r.reader_id = ? AND r.deleted_at IS NULL",
            arrayOf<Any?>(person, me)
        ).use { if (it.moveToFirst() && !it.isNull(0)) it.getLong(0) else null }
    }
}
