package com.yoonmaru.dana

import android.content.Context
import com.yoonmaru.dana.db.DanaDb

/**
 * 이 폰에만 두는 설정(서버로 보내지 않음). 폰 DB(SQLCipher)의 local_meta에 'local.' 열쇠로.
 * - capture_block: 화면 캡처 막기(FR-PLT-004). 없으면 빌드 설정 CAPTURE_BLOCK_DEFAULT
 * - ring: 울리는 방식 sv(소리+진동) · v(진동만) · s(소리만) (FR-NTF-014)
 * - pre_min · again_min: 미리 알림 몇 분 전 · 다시 묻기 몇 분 뒤 (FR-NTF-015)
 * - seen_news · seen_help: 다나 소식 · 도움·문의를 마지막으로 본 때(epoch ms) — 읽은 알림 거두기(OpenTarget)
 * - seen_club: 모임 대화방 · 경험 나눔을 마지막으로 본 때
 * - family_phones: 급할 때 걸 가족 번호 3명까지(JSON, FR-SHR-011)
 * - elder: 이 폰이 어르신 화면인지 1 · 0(화면이 적음) — 약 알림 버튼과 다시 여쭤보기 알람만 읽는다
 */
object LocalPrefs {
    val KEYS =
        setOf(
            "capture_block",
            "ring",
            "pre_min",
            "again_min",
            "family_phones",
            "seen_news",
            "seen_help",
            "seen_club",
            "elder"
        )
    val ALARM_KEYS = setOf("ring", "pre_min", "again_min", "elder")
    val RINGS = setOf("sv", "v", "s")

    fun get(context: Context, key: String): String? =
        runCatching { DanaDb.get(context).metaGet("local.$key") }.getOrNull()

    fun put(context: Context, key: String, value: String) {
        require(key in KEYS) { "모르는 열쇠" }
        DanaDb.get(context).metaPut("local.$key", value)
    }

    fun captureBlock(context: Context): Boolean =
        get(context, "capture_block")?.let { it == "1" } ?: BuildConfig.CAPTURE_BLOCK_DEFAULT

    fun ring(context: Context): String = get(context, "ring")?.takeIf { it in RINGS } ?: "sv"

    fun elder(context: Context): Boolean = get(context, "elder") == "1"

    /** 미리 · 다시 알림에서 고를 수 있는 분은 운영 설정값(Knobs) */
    fun preMinutes(context: Context, knobs: Knobs): Int =
        Knobs.pick(get(context, "pre_min")?.toIntOrNull(), knobs.preMins, 10)

    fun againMinutes(context: Context, knobs: Knobs): Int =
        Knobs.pick(get(context, "again_min")?.toIntOrNull(), knobs.againMins, 15)
}
