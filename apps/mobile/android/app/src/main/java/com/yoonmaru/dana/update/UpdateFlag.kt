package com.yoonmaru.dana.update

/**
 * D-107 · FR-PLT-005: 서버가 426(최소 앱 판 미만)을 주거나 판 정보가 update_native이면 켜 둔다.
 * 화면은 updateState()로 읽어 어느 화면에서든 X14a로 바꾼다. 앱을 다시 켜야(새 앱을 깔아야) 풀린다.
 */
object UpdateFlag {
    @Volatile
    var required = false

    /** 판 정보 응답(200 본문)에서 update_native를 본다 */
    fun fromVersion(status: Int, body: String) {
        if (status == 426) required = true
        if (status == 200) {
            runCatching { if (org.json.JSONObject(body).optBoolean("update_native")) required = true }
        }
    }
}
