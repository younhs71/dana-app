package com.yoonmaru.dana.media

/** 아픈 곳 동영상 규칙(FR-SYE-006). 안드로이드 부품 없이 계산만(단위 시험) */
object VideoRules {
    /** 줄인 영상의 짧은 변(720p) */
    const val SHORT_SIDE = 720

    /** 설정값(symptom_video_seconds)이 틀리게 와도 1분을 넘지 않는다 */
    const val MAX_SECONDS = 60

    fun seconds(asked: Int?): Int = (asked ?: MAX_SECONDS).coerceIn(1, MAX_SECONDS)

    /** 보이는 크기(돌림 반영) → 줄인 크기. 짧은 변이 720 이하면 null(그대로). 변환기가 받게 짝수로 */
    fun fit(width: Int, height: Int): Pair<Int, Int>? {
        val short = minOf(width, height)
        if (short <= SHORT_SIDE) return null
        val even = { v: Int -> (v.toLong() * SHORT_SIDE / short).toInt() / 2 * 2 }
        return even(width) to even(height)
    }

    /** 돌려 찍은 영상(90 · 270도)은 가로세로를 바꿔 본다 */
    fun shown(width: Int, height: Int, rotation: Int): Pair<Int, Int> =
        if (rotation % 180 == 0) width to height else height to width
}
