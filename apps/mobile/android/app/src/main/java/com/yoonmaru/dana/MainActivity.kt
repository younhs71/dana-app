package com.yoonmaru.dana

import android.content.Intent
import android.os.Bundle
import com.getcapacitor.BridgeActivity
import com.yoonmaru.dana.bridge.DanaCorePlugin
import com.yoonmaru.dana.db.DanaDb
import com.yoonmaru.dana.dose.AlarmScheduler
import com.yoonmaru.dana.net.NativeHttp
import com.yoonmaru.dana.push.Push
import com.yoonmaru.dana.sync.SyncEngine
import com.yoonmaru.dana.update.WebUpdater
import kotlin.concurrent.thread

class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(DanaCorePlugin::class.java)
        // Capacitor가 화면 경로를 읽기 전에 판 정리(새 APK면 APK 화면부터, 불량 묶음이면 되돌리기)
        WebUpdater.onLaunch(this)
        super.onCreate(savedInstanceState)
        DeepLink.take(intent)
        // 받을 화면 묶음이 있는지 뒤에서 확인(화면 표시를 기다리게 하지 않음). 적용은 다음 실행 때
        val app = applicationContext
        thread(name = "dana-web-check", isDaemon = true) {
            runCatching { NativeHttp(app).getPublic("/v1/app/version") }
                .onSuccess { if (it.status == 200) WebUpdater.check(app, it.body) }
        }
    }

    override fun onResume() {
        super.onResume()
        // 열 때마다 보내기·받기 한 바퀴(뒤에서). 화면은 로컬 DB를 바로 읽으므로 기다리지 않는다
        val app = applicationContext
        thread(name = "dana-sync", isDaemon = true) {
            val ok = runCatching { SyncEngine(DanaDb.get(app), NativeHttp(app)).runOnce() }.getOrDefault(false)
            runCatching { AlarmScheduler.reschedule(app) }
            if (ok) runCatching { Push.register(app) }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        DeepLink.take(intent)
    }
}
