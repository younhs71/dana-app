package com.yoonmaru.dana.bridge

import android.Manifest

/** 순수 규칙(JVM 시험 대상): 알림 허락 */
object PermissionRules {
    const val NOTIFY = Manifest.permission.POST_NOTIFICATIONS

    /**
     * 허락 창이 뜨지 않고 닫혔나. 안드로이드는 두 번 거절한 뒤로는 창을 띄우지 않고 바로 거절로 답한다.
     * before · after = 부르기 전과 뒤의 shouldShowRequestPermissionRationale. 처음 거절은 false → true,
     * 두 번째 거절은 true → false라 방금 거절한 사람을 설정 화면으로 또 보내지 않는다.
     */
    fun blocked(on: Boolean, before: Boolean, after: Boolean): Boolean = !on && !before && !after
}
