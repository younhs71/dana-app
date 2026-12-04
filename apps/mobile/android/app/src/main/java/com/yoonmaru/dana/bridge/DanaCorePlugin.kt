package com.yoonmaru.dana.bridge

import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.yoonmaru.dana.BuildConfig
import com.yoonmaru.dana.gateway.NativeHttp
import com.yoonmaru.dana.update.WebUpdater
import java.util.concurrent.Executors

/**
 * 폰 기능 플러그인(브리지 1판: 판 정보, 기기 토큰, 화면 확정).
 * 화면 쪽: apps/mobile/web/src/bridge/core.ts
 * 알람·잠금·암호화 DB·글자 인식은 데이터 모델 정의서 뒤에 더하고, 그때 Bridge.LEVEL을 올린다.
 */
@CapacitorPlugin(name = "DanaCore")
class DanaCorePlugin : Plugin() {
    private val io = Executors.newSingleThreadExecutor()
    private val http by lazy { NativeHttp(context) }

    @PluginMethod
    fun appInfo(call: PluginCall) {
        call.resolve(
            JSObject()
                .put("native", BuildConfig.VERSION_CODE)
                .put("web", WebUpdater.webVersion(context))
                .put("bridge", Bridge.LEVEL),
        )
    }

    /** 기기 토큰(Keystore 보관). 화면은 메모리에만 두고 fetch에 붙인다 */
    @PluginMethod
    fun getToken(call: PluginCall) {
        val refresh = call.getBoolean("refresh", false) ?: false
        io.execute {
            runCatching { http.token(refresh) }
                .onSuccess { call.resolve(JSObject().put("token", it)) }
                .onFailure { call.resolve(JSObject().put("token", null as String?)) }
        }
    }

    /** 새 화면 묶음이 제대로 떴다는 신호. 안 오면 다음 실행 때 앞 화면으로 되돌린다 */
    @PluginMethod
    fun webReady(call: PluginCall) {
        WebUpdater.markReady(context)
        call.resolve()
    }
}
