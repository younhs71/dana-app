package com.yoonmaru.dana

import com.yoonmaru.dana.sync.Convert
import org.junit.Assert.assertEquals
import org.junit.Test

class ConvertTest {
    @Test
    fun occurrenceId_matchesServer() {
        // 서버(dana/sync.py occurrence_id)와 같은 값이어야 두 폰이 같은 회차를 같은 id로 적는다
        assertEquals(
            "cf413f0c-2155-5a77-bf89-d067c356d88e",
            Convert.occurrenceId("11111111-2222-4333-8444-555555555555", "2026-12-05")
        )
    }

    @Test
    fun timestampsRoundTrip() {
        val ms = Convert.isoToMillis("2026-12-05T03:30:00Z")
        assertEquals("2026-12-05T03:30:00Z", Convert.millisToIso(ms))
        assertEquals(ms, Convert.toLocal("timestamptz", "2026-12-05T03:30:00Z"))
        assertEquals("2026-12-05T03:30:00Z", Convert.toServer("timestamptz", ms))
    }

    @Test
    fun booleansAndNumbers() {
        assertEquals(1L, Convert.toLocal("boolean", true))
        assertEquals(false, Convert.toServer("boolean", 0L))
        assertEquals(2.5, Convert.toServer("numeric(6,2)", 2.5))
        assertEquals("08:00", Convert.toLocal("time", "08:00"))
    }

    @Test
    fun schemaStatements() {
        val sql = "-- schema-hash: abc\n-- 주석\nCREATE TABLE a (id TEXT);\nCREATE INDEX i ON a (id);\n"
        assertEquals("abc", Convert.schemaHash(sql))
        assertEquals(listOf("CREATE TABLE a (id TEXT)", "CREATE INDEX i ON a (id)"), Convert.statements(sql))
    }
}
