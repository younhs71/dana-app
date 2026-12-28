package com.yoonmaru.dana.sync

import android.content.ContentValues
import android.database.sqlite.SQLiteDatabase
import com.yoonmaru.dana.db.DanaDb
import com.yoonmaru.dana.net.NativeHttp
import com.yoonmaru.dana.push.NewsNotifier
import com.yoonmaru.dana.update.UpdateFlag
import org.json.JSONArray
import org.json.JSONObject

/**
 * 보내기 → 받기 한 바퀴(아키텍처 6장). 앱이 열릴 때와 기록 직후에 부른다. 알림으로 깨우는 것은 S2에서.
 * - 보내기: outbox를 200줄씩. ok면 지우고, conflict면 서버 줄로 덮고 지우고, forbidden·invalid는 지우고 세어 둔다.
 *   단 '동의 없음'(consent_required · not_on_server)은 보관했다가 동의가 서버에 닿으면 다시 올린다(설계 v4.1 R-08).
 * - 받기: seq 순서로. 아직 못 보낸 줄은 덮지 않는다. 새로 챙기게 된 사람은 처음부터 한 번 받는다.
 */
class SyncEngine(private val d: DanaDb, private val http: NativeHttp) {
    @Synchronized
    fun runOnce(): Boolean {
        // 풀린 폰이면 이 물음에서 까닭이 적힌다. 인터넷이 끊겨도 비우다 만 것은 이어서 비운다
        val me = try {
            http.authed("GET", "/v1/me", null)
        } finally {
            PhoneWipe.run(http.context)
        }
        PhoneWipe.finish(http.context) { handover(it) }
        if (me.status != 200) return false
        val meJson = JSONObject(me.body)
        val serverMe = if (meJson.isNull("person_id")) null else meJson.getString("person_id")
        // IDN-2(C1 · C6): 토큰을 잃어 새 기기가 된 폰은 '새 사람'으로 다루지 않는다(TokenLoss)
        when (TokenLoss.afterMe(serverMe, d.metaGet(LocalStore.META_ME), d.metaGet(LocalStore.META_LOST))) {
            // 아직 사람이 없다(첫 화면 OGN 전)
            TokenLoss.Action.IDLE -> return true
            // 전에 사람이 있었는데 까닭 없이 사람만 없어졌다(까닭을 받은 폰은 위에서 이미 비움): 똑같이 비운다 → 화면은 O00r
            TokenLoss.Action.WIPE -> {
                PhoneWipe.mark(http.context, "")
                PhoneWipe.run(http.context)
                return true
            }
            // 분실 중: 사본 · 안 보낸 기록 · 알람은 그대로 두고 보내기 · 받기를 멈춘다(보내면 '사람 없음'으로 거절돼 지워짐)
            TokenLoss.Action.HOLD -> return false
            // 같은 사람으로 돌아옴(Google로 불러오기 · 옮기기): 분실 표시를 지우고 아래에서 안 보낸 기록을 올린다
            TokenLoss.Action.RESUME -> d.metaDelete(LocalStore.META_LOST)
            // 다른 사람이 됨: 사본은 비우되 예전 사람의 안 보낸 기록은 보관(보내지 않음, 지우지 않음)
            TokenLoss.Action.SWITCH -> d.wipeKeepOutbox()
            TokenLoss.Action.RUN -> Unit
        }
        // WDR-2: 옮기는 중인 새 폰인가. 사람을 적기 전에 적어야 그 사이 알람이 걸리지 않는다
        val moving = meJson.optBoolean("moving")
        MoveState.note(d, moving)
        d.metaPut(LocalStore.META_ME, serverMe!!)
        d.metaPut(LocalStore.META_DEVICE, meJson.getString("device_id"))
        // D-073: 보내기가 실패해도(서버 오류 · 기다리는 줄) 받기는 한다 — 가족 · 권한 바뀜이 늦지 않게
        // 옮기는 중이면 받기만 한다(보내면 서버가 거절한다)
        val pushed = moving || push()
        val pulled = pull()
        // N5j: 가족이 새 폰을 연결하고 있다고 이전 폰에 묻는다
        val ask = if (meJson.isNull("move_ask")) null else meJson.optString("move_ask")
        MoveState.noteAsk(d, ask)
        runCatching { NewsNotifier.moveAsk(http.context, d, ask) }
        val ok = pushed && pulled
        if (ok) runCatching { Retention.pruneDaily(d) }
        return ok
    }

    private fun push(): Boolean {
        while (true) {
            val batch = pending("next_try_at <= ?", System.currentTimeMillis())
            if (batch.isEmpty()) return true
            val body = JSONObject().put("changes", changes(batch)).toString()
            val r = runCatching { http.authed("POST", "/v1/sync/push", body) }.getOrNull()
            if (r?.status == 426) UpdateFlag.required = true // D-107: 화면이 X14a로
            if (r == null || r.status != 200) {
                backoff(batch)
                return false
            }
            val results = JSONObject(r.body).getJSONArray("results")
            var consentOk = false
            d.db.beginTransaction()
            try {
                for (i in 0 until results.length()) {
                    val res = results.getJSONObject(i)
                    apply(batch[i], res)
                    if (batch[i].table == "consent" && res.optString("status") == "ok") consentOk = true
                }
                // 설계 v4.1 R-08: 동의가 서버에 닿으면 '동의 없음'으로 보관해 둔 줄과 서버에 없는 기록을 다시 올린다(같은 바퀴에서)
                if (consentOk) resendHeld()
                d.db.setTransactionSuccessful()
            } finally {
                d.db.endTransaction()
            }
        }
    }

    private fun pending(where: String, value: Long): List<Pending> = d.db.query(
        "SELECT id, table_name, row_id, op, base_version, payload FROM outbox " +
            "WHERE $where ORDER BY created_at LIMIT $BATCH",
        arrayOf<Any>(value)
    ).use { c ->
        generateSequence { if (c.moveToNext()) c else null }.map {
            Pending(
                it.getString(0),
                it.getString(1),
                it.getString(2),
                it.getString(3),
                if (it.isNull(4)) null else it.getInt(4),
                it.getString(5)
            )
        }.toList()
    }

    private fun changes(batch: List<Pending>): JSONArray {
        val out = JSONArray()
        batch.forEach { p ->
            out.put(
                JSONObject()
                    .put("table", p.table)
                    .put("op", p.op)
                    .put("row", JSONObject(p.payload).put("id", p.rowId))
                    .put("base_version", p.base ?: JSONObject.NULL)
            )
        }
        return out
    }

    /**
     * WDR-1 마지막 올리기: 풀리기 전에 못 보낸 기록을 옛 열쇠로. 받기는 없고, 서버가 거절한 줄도 되돌릴 사본이 없어 지운다.
     * 올릴 것이 없어도 한 번 보내 서버에 '남은 기록 없음'을 알린다(관리자 웹 '남은 기록 올림').
     */
    private fun handover(oldToken: String): ReleaseRules.Sent {
        while (true) {
            val batch = pending("next_try_at = ?", DanaDb.HANDOVER)
            val last = d.handoverCount() <= batch.size
            val body = JSONObject().put("changes", changes(batch)).put("done", last).toString()
            val status = runCatching { http.handover(oldToken, body).status }.getOrNull()
            val sent = ReleaseRules.afterSend(status, last)
            if (status == 200) batch.forEach { d.db.delete("outbox", "id = ?", arrayOf(it.id)) }
            if (sent != ReleaseRules.Sent.MORE) return sent
        }
    }

    /** 동의 없음으로 보관한 줄 수(화면 한 줄 알림용) */
    fun heldCount(): Int = d.db.query(
        "SELECT COUNT(*) FROM outbox WHERE next_try_at >= ? AND next_try_at < ?",
        arrayOf<Any>(PARKED, DanaDb.KEPT)
    ).use { if (it.moveToFirst()) it.getInt(0) else 0 }

    /** IDN-2: 다른 사람이 되기 전 사람의 안 보낸 기록으로 보관한 줄 수(지우지 않음) */
    fun keptCount(): Int = d.db.query(
        "SELECT COUNT(*) FROM outbox WHERE next_try_at = ?",
        arrayOf<Any>(DanaDb.KEPT)
    ).use { if (it.moveToFirst()) it.getInt(0) else 0 }

    /** IDN-2: 분실 중인지(잃은 사람 id). 화면이 '쓰던 기록 불러오기'를 띄우는 데 쓴다 */
    fun lostMe(): String? = d.metaGet(LocalStore.META_LOST)

    /**
     * R-08 다시 올리기: ① 보관한 줄을 다시 보낼 줄로 ② 서버에 한 번도 닿지 않은 기록(seq 0)을 보낼 줄에 다시 넣는다 —
     * 옛 앱이 '동의 없음' 거절 줄을 지운 폰(12/19 하늘이 폰)도 폰에 남은 약 · 기록이 올라간다. 순서는 표 순서(묶음 → 약 → 일정 …).
     */
    private fun resendHeld() {
        d.db.execSQL(
            "UPDATE outbox SET next_try_at = 0, tries = 0 WHERE next_try_at >= ? AND next_try_at < ?",
            arrayOf<Any>(PARKED, DanaDb.KEPT)
        )
        val waiting = pendingRowIds()
        val store = LocalStore(d)
        for (table in RESEND_ORDER) {
            if (!d.columns.containsKey(table)) continue
            val ids = d.db.query("SELECT id FROM $table WHERE seq IS NULL OR seq = 0").use { c ->
                generateSequence { if (c.moveToNext()) c.getString(0) else null }.toList()
            }
            ids.filter { it !in waiting }.forEach { store.requeue(table, it) }
        }
    }

    /** 서버 답 한 줄. 보내는 동안 같은 줄을 또 고쳤으면(사람이 그새 답을 바꿈) 그 고침은 남겨 이어서 보낸다 */
    private fun apply(p: Pending, res: JSONObject) {
        var base = p.base
        when (res.optString("status")) {
            "ok" -> if (res.has("version")) {
                val cv = ContentValues().apply { put("version", res.getInt("version")) }
                d.db.update(p.table, SQLiteDatabase.CONFLICT_NONE, cv, "id = ?", arrayOf(p.rowId))
                base = res.getInt("version")
            }
            "conflict" -> res.optJSONObject("row")?.let {
                d.putServerRow(p.table, it) // 먼저 온 서버 줄이 맞다
                // 다른 줄로 합쳐졌으면(생활 시간) 이 줄에 이어 보낼 것이 없다
                if (it.optString("id") != p.rowId) return drop(p)
                base = it.optInt("version")
            }
            else -> {
                d.metaPut(META_REJECTED, ((d.metaGet(META_REJECTED)?.toIntOrNull() ?: 0) + 1).toString())
                // 설계 v4.1 R-08: '동의 없음'(과 그 기록을 고친 '서버에 없음')은 버리지 않고 보관한다 → 동의가 생기면 다시 올림
                if (res.optString("status") == "forbidden" && res.optString("message") in HOLD) {
                    d.db.execSQL("UPDATE outbox SET next_try_at = ? WHERE id = ?", arrayOf<Any>(PARKED, p.id))
                    return
                }
                // D-072 · D-076: 권한이 없어 거절된 줄은 되돌린다(있던 줄은 서버 줄로, 새 줄은 지움)
                if (res.optString("status") == "forbidden") {
                    val row = res.optJSONObject("row")
                    if (row != null) {
                        d.putServerRow(p.table, row)
                    } else if (res.optBoolean("missing") && JSONObject(p.payload).has("person_id")) {
                        // D-112: 새로 만든 줄만 지운다. 일부 칸만 고친 줄(서버에 없던 기록)은 그대로 둔다
                        d.db.delete(p.table, "id = ?", arrayOf(p.rowId))
                    }
                }
                return drop(p)
            }
        }
        val now = queued(p.id) ?: return
        val more = SendRules.later(p.op, p.payload, now.first, now.second) ?: return drop(p)
        keepLater(p, now.first, more, base)
    }

    private fun drop(p: Pending) {
        d.db.delete("outbox", "id = ?", arrayOf(p.id))
    }

    /** 보낼 줄의 지금 모습(op, payload). 다른 쪽이 이미 보내고 지웠으면 null */
    private fun queued(id: String): Pair<String, String>? =
        d.db.query("SELECT op, payload FROM outbox WHERE id = ?", arrayOf(id)).use { c ->
            if (c.moveToFirst()) c.getString(0) to c.getString(1) else null
        }

    /** 그새 고친 칸만 [more], 서버가 방금 알려 준 판([base]) 위에 다시 보낸다. 서버 줄로 덮였으면 폰 줄에도 다시 적는다 */
    private fun keepLater(p: Pending, op: String, more: JSONObject, base: Int?) {
        if (op == "delete") {
            d.db.delete(p.table, "id = ?", arrayOf(p.rowId))
        } else {
            d.rowJson(p.table, p.rowId)?.let { row ->
                more.keys().forEach { row.put(it, more.get(it)) }
                d.putServerRow(p.table, row)
            }
        }
        val cv = ContentValues().apply {
            put("payload", more.toString())
            if (base != null) put("base_version", base) else putNull("base_version")
            put("tries", 0)
            put("next_try_at", 0L)
        }
        d.db.update("outbox", SQLiteDatabase.CONFLICT_NONE, cv, "id = ?", arrayOf(p.id))
    }

    private fun backoff(batch: List<Pending>) {
        batch.forEach {
            d.db.execSQL(
                "UPDATE outbox SET tries = tries + 1, next_try_at = ? + min(600000, 5000 * (1 << min(tries, 7))) " +
                    "WHERE id = ?",
                arrayOf<Any>(System.currentTimeMillis(), it.id)
            )
        }
    }

    private fun pull(): Boolean {
        var since = cursor()
        val newPeople = mutableSetOf<String>()
        val gone = mutableSetOf<String>()
        val me = d.metaGet(LocalStore.META_ME)
        while (true) {
            val page = fetch(since, null) ?: return false
            val known = knownPeople()
            applyPage(page) { table, row ->
                if (table == "care_link" && row.optString("guardian_id") == me) {
                    val pid = row.optString("person_id")
                    if (!row.isNull("deleted_at")) {
                        // 가족에서 빠졌거나 그 사람 기록을 지웠다: 사본을 지운다(다시 이어지면 처음부터 받는다)
                        if (pid != me) gone += pid
                    } else {
                        gone -= pid
                        if (pid !in known) {
                            newPeople += pid
                            // D-1226-12: 이어진 때(서버 시각). 이보다 앞선 소식은 알림으로 띄우지 않는다.
                            // created_at은 다시 이은 가족이면 옛 값이라 updated_at을 쓴다
                            runCatching { Convert.isoToMillis(row.getString("updated_at")) }
                                .onSuccess { d.metaPut(NewsNotifier.linkedKey(pid), it.toString()) }
                        }
                    }
                }
            }
            since = page.getLong("next")
            saveCursor(since)
            if (!page.optBoolean("more")) break
        }
        gone.forEach { d.forgetPerson(it) }
        for (pid in newPeople - gone) {
            var s = 0L
            while (true) {
                val page = fetch(s, pid) ?: return false
                applyPage(page) { _, _ -> }
                s = page.getLong("next")
                if (!page.optBoolean("more")) break
            }
        }
        return true
    }

    private fun fetch(since: Long, person: String?): JSONObject? {
        val q = "/v1/sync/pull?since=$since&limit=$PAGE" + (person?.let { "&person_id=$it" } ?: "")
        val r = runCatching { http.authed("GET", q, null) }.getOrNull() ?: return null
        if (r.status == 426) UpdateFlag.required = true // D-107
        return if (r.status == 200) JSONObject(r.body) else null
    }

    private fun applyPage(page: JSONObject, seen: (String, JSONObject) -> Unit) {
        val changes = page.getJSONArray("changes")
        d.db.beginTransaction()
        try {
            // 쓰기를 막은 뒤에 읽는다: 그 사이 폰에서 적은 줄을 서버의 옛 값으로 덮지 않게
            val pendingIds = pendingRowIds()
            for (i in 0 until changes.length()) {
                val ch = changes.getJSONObject(i)
                val table = ch.getString("table")
                val row = ch.getJSONObject("row")
                seen(table, row)
                if (row.getString("id") !in pendingIds) d.putServerRow(table, row)
            }
            d.db.setTransactionSuccessful()
        } finally {
            d.db.endTransaction()
        }
    }

    private fun pendingRowIds(): Set<String> = d.db.query("SELECT row_id FROM outbox").use { c ->
        generateSequence { if (c.moveToNext()) c.getString(0) else null }.toSet()
    }

    private fun knownPeople(): Set<String> = d.db.query("SELECT id FROM person").use { c ->
        generateSequence { if (c.moveToNext()) c.getString(0) else null }.toSet()
    }

    /** O03v [다시 가져오기]: 개수가 서버와 다르면 처음부터 다시 받는다(받은 줄은 같은 id로 덮는다) */
    fun fromStart() {
        d.db.delete("sync_cursor", null, null)
    }

    private fun cursor(): Long = d.db.query("SELECT last_seq FROM sync_cursor WHERE scope = 'all'").use { c ->
        if (c.moveToFirst()) c.getLong(0) else 0L
    }

    private fun saveCursor(seq: Long) {
        d.db.execSQL(
            "INSERT OR REPLACE INTO sync_cursor (scope, last_seq, synced_at) VALUES ('all', ?, ?)",
            arrayOf<Any>(seq, System.currentTimeMillis())
        )
    }

    private data class Pending(
        val id: String,
        val table: String,
        val rowId: String,
        val op: String,
        val base: Int?,
        val payload: String
    )

    private companion object {
        const val BATCH = 200
        const val PAGE = 500
        const val META_REJECTED = "sync_rejected"

        /** 보관한 줄의 다음 시도 시각(사실상 '다시 올리기 전까지 안 보냄') */
        const val PARKED = Long.MAX_VALUE / 4

        val HOLD = setOf("consent_required", "not_on_server")

        /** 다시 올리는 표 순서(서버 FK 순서: 묶음 → 약 → 일정 → 회차 → 몸 → 대화 · 진료) */
        val RESEND_ORDER =
            listOf(
                "med_bundle",
                "medication",
                "dose_schedule",
                "schedule_item",
                "prn_rule",
                "med_pause",
                "med_pause_time",
                "med_change",
                "dose_occurrence",
                "dose_exception",
                "prn_dose",
                "symptom_place",
                "symptom_record",
                "no_symptom_day",
                "health_log",
                "chat_message",
                "visit",
                "visit_sheet",
                "visit_sheet_record",
                "visit_sheet_question"
            )
    }
}
