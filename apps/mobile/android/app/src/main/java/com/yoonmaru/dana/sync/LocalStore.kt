package com.yoonmaru.dana.sync

import android.content.ContentValues
import android.database.sqlite.SQLiteDatabase
import com.yoonmaru.dana.db.DanaDb
import java.util.UUID
import org.json.JSONObject

/**
 * 폰에서 기록을 쓰는 단 하나의 길: 로컬 표에 바로 쓰고(화면은 서버를 기다리지 않는다), 같은 트랜잭션에서 보낼 줄(outbox)에 넣는다.
 * 같은 줄을 아직 못 보낸 채 또 고치면 보낼 줄 하나로 합친다(처음 base_version 유지 → 서버 409 판단이 맞다).
 */
class LocalStore(private val d: DanaDb) {
    fun write(table: String, row: JSONObject, delete: Boolean = false) {
        require(d.columns.containsKey(table)) { "모르는 표" }
        val id = row.optString("id").ifEmpty { UUID.randomUUID().toString().also { row.put("id", it) } }
        val db = d.db
        db.beginTransaction()
        try {
            val current = d.rowJson(table, id)
            val base = current?.optInt("version")?.takeIf { current.optLong("seq") > 0 }
            if (delete) {
                db.delete(table, "id = ?", arrayOf(id))
            } else {
                val merged = current ?: newRow()
                row.keys().forEach { merged.put(it, row.get(it)) }
                d.putServerRow(table, merged)
            }
            enqueue(table, id, if (delete) "delete" else "upsert", row, base)
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }

    /**
     * R-08 다시 올리기: 폰에만 있는(서버에 닿지 않은) 한 줄을 통째로 보낼 줄에 다시 넣는다. 서버가 채우는 열은 뺀다
     */
    fun requeue(table: String, id: String) {
        val row = d.rowJson(table, id) ?: return
        SERVER_COLUMNS.forEach { row.remove(it) }
        enqueue(table, id, "upsert", row, null)
    }

    private fun newRow(): JSONObject {
        val now = Convert.millisToIso(System.currentTimeMillis())
        return JSONObject()
            .put("version", 1)
            .put("seq", 0)
            .put("created_at", now)
            .put("updated_at", now)
            .put("updated_by", d.metaGet(META_ME) ?: "")
            .put("updated_device", d.metaGet(META_DEVICE) ?: "")
    }

    private fun enqueue(table: String, id: String, op: String, row: JSONObject, base: Int?) {
        val db = d.db
        val pending = db.query(
            "SELECT id, payload FROM outbox WHERE table_name = ? AND row_id = ? ORDER BY created_at LIMIT 1",
            arrayOf(table, id)
        ).use { c -> if (c.moveToFirst()) c.getString(0) to c.getString(1) else null }
        if (pending != null) {
            val merged = JSONObject(pending.second)
            row.keys().forEach { merged.put(it, row.get(it)) }
            val cv = ContentValues().apply {
                put("payload", merged.toString())
                put("op", op)
            }
            db.update("outbox", SQLiteDatabase.CONFLICT_NONE, cv, "id = ?", arrayOf(pending.first))
            return
        }
        val cv = ContentValues().apply {
            put("id", UUID.randomUUID().toString())
            put("table_name", table)
            put("row_id", id)
            put("op", op)
            if (base != null) put("base_version", base) else putNull("base_version")
            put("payload", row.toString())
            put("tries", 0)
            put("next_try_at", 0L)
            put("created_at", System.currentTimeMillis())
        }
        db.insert("outbox", SQLiteDatabase.CONFLICT_ABORT, cv)
    }

    companion object {
        const val META_ME = "me"
        const val META_DEVICE = "device"

        /** IDN-2: 토큰을 잃어 새 기기가 되기 전 이 폰의 사람(분실 표시). 같은 사람으로 돌아오면 지운다 */
        const val META_LOST = "lost_me"

        private val SERVER_COLUMNS =
            listOf(
                "version",
                "seq",
                "created_at",
                "updated_at",
                "updated_by",
                "updated_device"
            )
    }
}
