package com.yoonmaru.dana.db

import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import androidx.sqlite.db.SupportSQLiteDatabase
import androidx.sqlite.db.SupportSQLiteOpenHelper
import com.yoonmaru.dana.sync.Convert
import net.zetetic.database.sqlcipher.SupportOpenHelperFactory
import org.json.JSONObject

/**
 * 폰 DB: SQLite + SQLCipher(파일 전체 암호화). 표는 assets/db/schema.sql(서버 spec에서 만든 것).
 * 스키마 해시가 바뀌면 모양이 달라진 사본 표만 비우고 모두 처음부터 다시 받는다. 폰 전용 표(outbox 등)는 남긴다.
 */
class DanaDb private constructor(context: Context) {
    private val app = context.applicationContext
    private val schemaSql = app.assets.open("db/schema.sql").bufferedReader().use { it.readText() }

    /** 표 → 열 → 서버 형식(columns.json) */
    val columns: Map<String, Map<String, String>> = loadColumns(app)

    val db: SupportSQLiteDatabase by lazy { open() }

    private fun open(): SupportSQLiteDatabase {
        System.loadLibrary("sqlcipher")
        val factory = SupportOpenHelperFactory(DbKey(app).passphrase())
        val config = SupportSQLiteOpenHelper.Configuration.builder(app)
            .name(FILE)
            .callback(object : SupportSQLiteOpenHelper.Callback(1) {
                override fun onCreate(db: SupportSQLiteDatabase) = Unit
                override fun onUpgrade(db: SupportSQLiteDatabase, oldVersion: Int, newVersion: Int) = Unit
            })
            .build()
        return factory.create(config).writableDatabase.also { ensureSchema(it) }
    }

    private fun ensureSchema(db: SupportSQLiteDatabase) {
        val want = Convert.schemaHash(schemaSql)
        db.execSQL("CREATE TABLE IF NOT EXISTS local_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
        val have = metaGet(db, META_SCHEMA)
        if (have == want) return
        val made = "SELECT name, sql FROM sqlite_master WHERE type IN ('table', 'index') AND sql IS NOT NULL"
        val stored = db.query(made)
            .use { c -> generateSequence { if (c.moveToNext()) c.getString(0) to c.getString(1) else null }.toMap() }
        db.beginTransaction()
        try {
            // 새 표나 새 칸만 더해졌으면 사본을 비우지 않는다: 동의 전이라 이 폰에만 있는 기록이 화면에서 사라지지 않게.
            // 받기 위치만 되돌려, 옛 앱이 건너뛴 새 표의 줄 · 새 칸의 값을 처음부터 다시 받는다
            val adds = Convert.additions(stored, Convert.statements(schemaSql), columns.keys)
            if (adds == null) {
                // 서버 사본만 비운다. 보낼 줄(outbox)은 남겨 다시 보낸다
                columns.keys.forEach { db.execSQL("DROP TABLE IF EXISTS $it") }
            }
            adds?.forEach { db.execSQL(it) }
            Convert.statements(schemaSql).forEach { db.execSQL(it) }
            db.execSQL("DELETE FROM sync_cursor")
            metaPut(db, META_SCHEMA, want)
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }

    /** 서버 JSON 한 줄 → 로컬에 덮어쓰기. 지운 줄(deleted_at)은 로컬에서 지운다(사본이라 남길 필요 없음) */
    fun putServerRow(table: String, row: JSONObject) {
        val cols = columns[table] ?: return
        if (!row.isNull("deleted_at")) {
            db.delete(table, "id = ?", arrayOf(row.getString("id")))
            return
        }
        val cv = ContentValues()
        for ((name, pg) in cols) {
            if (!row.has(name)) continue
            val v = if (row.isNull(name)) null else row.get(name)
            putValue(cv, name, Convert.toLocal(pg, if (pg == "jsonb" && v != null) v.toString() else v))
        }
        db.insert(table, android.database.sqlite.SQLiteDatabase.CONFLICT_REPLACE, cv)
    }

    /** 로컬 한 줄 → 서버로 보낼 JSON(서버 형식) */
    fun rowJson(table: String, id: String): JSONObject? {
        val cols = columns[table] ?: return null
        db.query("SELECT * FROM $table WHERE id = ?", arrayOf(id)).use { c ->
            return if (c.moveToFirst()) toJson(c, cols) else null
        }
    }

    private fun toJson(c: Cursor, cols: Map<String, String>): JSONObject {
        val out = JSONObject()
        for ((name, pg) in cols) {
            val i = c.getColumnIndex(name)
            if (i < 0) continue
            val raw = read(c, i) ?: continue
            val v = Convert.toServer(pg, raw)
            out.put(name, if (pg == "jsonb") org.json.JSONTokener(v.toString()).nextValue() else v)
        }
        return out
    }

    /**
     * 화면이 읽는 길(브리지 dbSelect). 표·열 이름은 columns.json에 있는 것만, 값은 바인딩으로(SQL을 받지 않는다).
     * where: 열 → 값(같음), orderBy: "열" 또는 "열 desc"
     */
    fun select(table: String, where: Map<String, Any?>, orderBy: String?, limit: Int): List<JSONObject> {
        val cols = columns[table] ?: throw IllegalArgumentException("모르는 표")
        require(where.keys.all { it in cols }) { "모르는 열" }
        val order = orderBy?.trim()?.split(" ")?.let { parts ->
            require(parts[0] in cols && (parts.size == 1 || parts[1].lowercase() in setOf("asc", "desc"))) { "정렬" }
            " ORDER BY ${parts.joinToString(" ")}"
        } ?: ""
        val args = mutableListOf<Any?>()
        val cond = where.entries.joinToString(" AND ") { (k, v) ->
            if (v == null) {
                "$k IS NULL"
            } else {
                args += Convert.toLocal(cols.getValue(k), v)
                "$k = ?"
            }
        }
        // 한 번에 읽는다(줄마다 다시 읽지 않음: 오래 써서 줄이 많아도 왕복 1번)
        val sql = "SELECT * FROM $table" + (if (cond.isEmpty()) "" else " WHERE $cond") + order +
            " LIMIT ${limit.coerceIn(1, 1000)}"
        return db.query(sql, args.toTypedArray()).use { c ->
            val out = ArrayList<JSONObject>(c.count)
            while (c.moveToNext()) out += toJson(c, cols)
            out
        }
    }

    /**
     * 한 사람의 사본을 지운다(가족에서 빠졌거나 기록을 모두 지운 사람). 그 사람에게 보낼 줄도 버린다
     * (서버가 이제 받지 않으므로). 알람 칸은 이 폰 사람 것만이라 건드리지 않는다.
     */
    fun forgetPerson(personId: String) {
        val ids = arrayOf(personId)
        val drop = db.query("SELECT id, payload FROM outbox").use { c ->
            generateSequence { if (c.moveToNext()) c.getString(0) to c.getString(1) else null }
                .filter { runCatching { JSONObject(it.second).optString("person_id") == personId }.getOrDefault(false) }
                .map { it.first }
                .toList()
        }
        db.beginTransaction()
        try {
            for ((table, cols) in columns) {
                when {
                    table == "person" -> db.delete(table, "id = ?", ids)
                    cols.containsKey("person_id") -> db.delete(table, "person_id = ?", ids)
                }
            }
            drop.forEach { db.delete("outbox", "id = ?", arrayOf(it)) }
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }

    /**
     * 이전 폰 비우기(WDR-1): 서버 사본 · 보낼 줄 · 받기 위치 · 이 폰 설정을 모두 비운다.
     * [keep]이면 아직 못 보낸 기록만 남겨 옛 열쇠로 올릴 줄(HANDOVER)로 묶는다. 더 앞 사람 것으로 보관하던 줄은
     * 이 열쇠로 올릴 수 없어 함께 지운다. 끝나면 지운 줄이 파일에도 남지 않게 다시 쓴다(VACUUM).
     */
    fun release(keep: Boolean) {
        db.beginTransaction()
        try {
            // SQLCipher는 whereArgs가 null이면 실패한다 → 빈 배열
            columns.keys.forEach { db.delete(it, "1 = 1", emptyArray()) }
            if (keep) {
                db.delete("outbox", "next_try_at >= ?", arrayOf(KEPT))
            } else {
                db.delete("outbox", "1 = 1", emptyArray())
            }
            db.execSQL("UPDATE outbox SET next_try_at = ?", arrayOf<Any>(HANDOVER))
            db.delete("sync_cursor", "1 = 1", emptyArray())
            db.delete("local_meta", "key <> ?", arrayOf(META_SCHEMA))
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
        runCatching { db.execSQL("VACUUM") }
    }

    fun handoverCount(): Int =
        db.query("SELECT COUNT(*) FROM outbox WHERE next_try_at = ?", arrayOf<Any>(HANDOVER)).use {
            if (it.moveToFirst()) it.getInt(0) else 0
        }

    fun dropHandover() {
        db.delete("outbox", "next_try_at = ?", arrayOf(HANDOVER))
    }

    /**
     * IDN-2(C6): 이 폰이 다른 사람이 됐을 때. 서버 사본 · 받기 위치는 비우되 안 보낸 기록(outbox)은 지우지 않고
     * 보관 값(KEPT)으로 묶어 둔다 — 그 사람의 기기 토큰이 아니라 보내면 거절(지움)되므로 보내지 않는다.
     * 분실 표시 · 이 폰 사람 표시도 지운다(다음 받기가 새 사람으로 채움).
     */
    fun wipeKeepOutbox() {
        db.beginTransaction()
        try {
            columns.keys.forEach { db.delete(it, "1 = 1", emptyArray()) }
            db.execSQL("UPDATE outbox SET next_try_at = ? WHERE next_try_at <> ?", arrayOf<Any>(KEPT, HANDOVER))
            db.delete("sync_cursor", "1 = 1", emptyArray())
            // 이 폰 갤러리의 아픈 곳 사진 · 동영상이 어느 기록 것인지는 이 폰에만 있어 안 보낸 기록처럼 남긴다
            db.delete("local_meta", "key <> ? AND substr(key, 1, 6) <> 'media.'", arrayOf(META_SCHEMA))
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }

    fun metaDelete(key: String) {
        db.delete("local_meta", "key = ?", arrayOf(key))
    }

    /** 앞 글자가 같은 열쇠들(아픈 곳 사진 · 동영상 `media.`) */
    fun metaKeys(prefix: String): List<String> =
        db.query("SELECT key FROM local_meta WHERE substr(key, 1, ?) = ?", arrayOf<Any>(prefix.length, prefix)).use {
            generateSequence { if (it.moveToNext()) it.getString(0) else null }.toList()
        }

    fun metaGet(key: String): String? = metaGet(db, key)

    fun metaPut(key: String, value: String) = metaPut(db, key, value)

    companion object {
        const val FILE = "dana.db"

        /** IDN-2: 다른 사람이 되기 전 사람의 안 보낸 기록(보내지 않고 지우지 않음). PARKED보다 커서 다시 올리기에 섞이지 않는다 */
        const val KEPT = Long.MAX_VALUE / 2

        /** WDR-1: 풀린 폰이 옛 열쇠로 마지막으로 올릴 줄(평소 보내기에 섞이지 않는다) */
        const val HANDOVER = KEPT + 1
        private const val META_SCHEMA = "schema_hash"

        @Volatile private var instance: DanaDb? = null

        fun get(context: Context): DanaDb = instance ?: synchronized(this) {
            instance ?: DanaDb(context).also { instance = it }
        }

        private fun loadColumns(context: Context): Map<String, Map<String, String>> {
            val json = JSONObject(context.assets.open("db/columns.json").bufferedReader().use { it.readText() })
            return json.keys().asSequence().associateWith { t ->
                val cols = json.getJSONObject(t)
                cols.keys().asSequence().associateWith { cols.getString(it) }
            }
        }

        private fun metaGet(db: SupportSQLiteDatabase, key: String): String? =
            db.query("SELECT value FROM local_meta WHERE key = ?", arrayOf(key)).use { c ->
                if (c.moveToFirst()) c.getString(0) else null
            }

        private fun metaPut(db: SupportSQLiteDatabase, key: String, value: String) {
            db.execSQL("INSERT OR REPLACE INTO local_meta (key, value) VALUES (?, ?)", arrayOf(key, value))
        }

        private fun putValue(cv: ContentValues, name: String, v: Any?) {
            when (v) {
                null -> cv.putNull(name)
                is Long -> cv.put(name, v)
                is Double -> cv.put(name, v)
                else -> cv.put(name, v.toString())
            }
        }

        private fun read(c: Cursor, i: Int): Any? = when (c.getType(i)) {
            Cursor.FIELD_TYPE_NULL -> null
            Cursor.FIELD_TYPE_INTEGER -> c.getLong(i)
            Cursor.FIELD_TYPE_FLOAT -> c.getDouble(i)
            else -> c.getString(i)
        }
    }
}
