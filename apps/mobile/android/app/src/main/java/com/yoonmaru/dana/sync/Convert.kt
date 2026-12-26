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

    /**
     * 새 APK에서 스키마가 바뀌었을 때 비우고 다시 만들 사본 표: 지금 폰에 있는 표의 모양(CREATE 문)이 새 스키마와 다른 것만.
     * 모양이 그대로인 표는 남긴다 — 동의 전이라 이 폰에만 있는 기록이나 아직 못 올린 기록이 화면에서 사라지지 않게(실사용 데이터 보호).
     * have: sqlite_master의 표 이름 → CREATE 문(SQLite는 'IF NOT EXISTS'를 빼고 저장한다)
     */
    fun tablesToRebuild(tables: Collection<String>, statements: List<String>, have: Map<String, String>): List<String> {
        fun shape(sql: String) = sql.replace("IF NOT EXISTS ", "").replace(Regex("\\s+"), " ").trim()
        return tables.filter { t ->
            val now = have[t] ?: return@filter false
            val want = statements.firstOrNull { it.startsWith("CREATE TABLE IF NOT EXISTS $t (") }
            want == null || shape(want) != shape(now)
        }
    }

    /** schema.sql 첫 줄의 해시. 바뀌면 사본을 처음부터 다시 받는다 */
    fun schemaHash(sql: String): String = sql.lineSequence().first().substringAfter("schema-hash:").trim()
}
