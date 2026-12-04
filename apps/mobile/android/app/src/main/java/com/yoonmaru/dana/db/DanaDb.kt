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
 * 서버 사본 표는 스키마 해시가 바뀌면 비우고 다시 받는다. 폰 전용 표(outbox 등)는 남긴다.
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
        db.beginTransaction()
        try {
            // 서버 사본만 비운다. 보낼 줄(outbox)은 남겨 다시 보낸다
            columns.keys.forEach { db.execSQL("DROP TABLE IF EXISTS $it") }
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

    fun metaGet(key: String): String? = metaGet(db, key)

    fun metaPut(key: String, value: String) = metaPut(db, key, value)

    companion object {
        const val FILE = "dana.db"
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
