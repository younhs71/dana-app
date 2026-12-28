package com.yoonmaru.dana.sync

import java.security.MessageDigest
import java.time.Instant
import java.util.UUID

/**
 * 서버 JSON 값과 폰 SQLite 값 사이의 변환(데이터모델정의서 7.1). 순수 함수라 JVM 시험으로 확인한다.
 * timestamptz ↔ epoch ms, boolean ↔ 0/1, 나머지는 글 그대로.
 */
object Convert {
    /** 복용 회차 id = uuid5(네임스페이스, "일정id:YYYY-MM-DD"). 서버 dana/sync.py와 같은 값(D2) */
    private val DOSE_NAMESPACE: UUID = UUID.fromString("6b1c1f4e-7a8d-5d0e-9c2b-2f3a4b5c6d7e")

    fun occurrenceId(scheduleId: String, localDate: String): String = uuid5(DOSE_NAMESPACE, "$scheduleId:$localDate")

    fun uuid5(namespace: UUID, name: String): String {
        val ns = java.nio.ByteBuffer.allocate(16)
            .putLong(namespace.mostSignificantBits)
            .putLong(namespace.leastSignificantBits)
            .array()
        val hash = MessageDigest.getInstance("SHA-1").digest(ns + name.toByteArray(Charsets.UTF_8))
        hash[6] = ((hash[6].toInt() and 0x0f) or 0x50).toByte()
        hash[8] = ((hash[8].toInt() and 0x3f) or 0x80).toByte()
        val bb = java.nio.ByteBuffer.wrap(hash, 0, 16)
        return UUID(bb.long, bb.long).toString()
    }

    fun isoToMillis(iso: String): Long = Instant.parse(iso).toEpochMilli()

    fun millisToIso(ms: Long): String = Instant.ofEpochMilli(ms).toString()

    /** 서버 형식(pg)에 따라 JSON 값 → SQLite에 넣을 값 */
    fun toLocal(pg: String, value: Any?): Any? = when {
        value == null -> null
        pg == "timestamptz" -> isoToMillis(value.toString())
        pg == "boolean" -> if (value == true) 1L else 0L
        pg == "integer" || pg == "smallint" || pg == "bigint" -> (value as Number).toLong()
        pg.startsWith("numeric") -> (value as Number).toDouble()
        else -> value.toString()
    }

    /** SQLite 값 → 서버로 보낼 JSON 값(jsonb는 글 그대로 두고 부르는 쪽이 JSON으로 푼다) */
    fun toServer(pg: String, value: Any?): Any? = when {
        value == null -> null
        pg == "timestamptz" -> millisToIso((value as Number).toLong())
        pg == "boolean" -> (value as Number).toLong() != 0L
        pg == "integer" || pg == "smallint" || pg == "bigint" -> (value as Number).toLong()
        pg.startsWith("numeric") -> (value as Number).toDouble()
        else -> value.toString()
    }

    /** 주석을 빼고 ;로 나눈다(schema.sql은 문자열 안에 ;가 없다) */
    fun statements(sql: String): List<String> = sql.lineSequence()
        .filterNot { it.trimStart().startsWith("--") }
        .joinToString("\n")
        .split(";")
        .map { it.trim() }
        .filter { it.isNotEmpty() }

    private val CREATED = Regex("""^CREATE (?:UNIQUE )?(TABLE|INDEX) (\w+)(?: ON (\w+))?""")

    /** 만든 글을 견줄 수 있게: SQLite는 IF NOT EXISTS를 떼고 저장한다 */
    private fun plain(sql: String) = sql.replace("IF NOT EXISTS ", "").replace(Regex("""\s+"""), " ")
        .replace(Regex(""" ?([(),]) ?"""), "$1").trim()

    /** 'CREATE TABLE 이름(칸, 칸)'의 칸들. 사본 표의 칸 글에는 쉼표 · 괄호가 없다(gen_phone_schema.py) */
    private fun cols(table: String) = table.substringAfter('(').substringBeforeLast(')').split(',')

    /**
     * 폰에 있는 사본 표(stored: 이름 → 만든 글)를 비우지 않고 새 schema.sql로 맞추는 글(ALTER TABLE).
     * 차이가 '새 표' · '표 끝에 더해진, 비어도 되는 칸'뿐일 때만. 그 밖의 바뀜(칸 · 조건 · 색인)이나 처음이면
     * null — 예전처럼 비우고 다시 받는다.
     */
    fun additions(stored: Map<String, String>, statements: List<String>, copies: Set<String>): List<String>? {
        val had = copies.filter { it in stored }.toSet()
        if (had.isEmpty()) return null
        val out = mutableListOf<String>()
        for (s in statements.map(::plain)) {
            val m = CREATED.find(s) ?: continue
            val name = m.groupValues[2]
            if (m.groupValues[3].ifEmpty { name } !in had) continue
            val old = stored[name]?.let(::plain) ?: return null
            if (old == s) continue
            val (was, now) = cols(old) to cols(s)
            val added = now.drop(was.size)
            if (m.groupValues[1] != "TABLE" || now.take(was.size) != was || added.any { "NOT NULL" in it }) return null
            added.forEach { out += "ALTER TABLE $name ADD COLUMN $it" }
        }
        return out
    }

    /** schema.sql 첫 줄의 해시. 바뀌면 사본 표를 다시 받는다 */
    fun schemaHash(sql: String): String = sql.lineSequence().first().substringAfter("schema-hash:").trim()
}
