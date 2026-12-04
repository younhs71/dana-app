package com.yoonmaru.dana

import android.content.Intent

/** 초대 링크 https://dana.yoonmaru.com/i/{토큰} 으로 열렸을 때 토큰을 잠시 들고 있다가 화면이 가져간다(한 번만) */
object DeepLink {
    private val TOKEN = Regex("^[A-Za-z0-9_-]{16,128}$")

    @Volatile
    private var pending: String? = null

    fun take(intent: Intent?) {
        val uri = intent?.takeIf { it.action == Intent.ACTION_VIEW }?.data ?: return
        if (uri.scheme != "https" || uri.host != "dana.yoonmaru.com") return
        val seg = uri.pathSegments
        if (seg.size == 2 && seg[0] == "i" && TOKEN.matches(seg[1])) pending = seg[1]
    }

    fun consume(): String? = pending.also { pending = null }
}
