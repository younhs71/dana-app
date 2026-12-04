package com.yoonmaru.dana.push

import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import com.yoonmaru.dana.db.DanaDb
import com.yoonmaru.dana.dose.AlarmScheduler
import com.yoonmaru.dana.net.NativeHttp
import com.yoonmaru.dana.sync.SyncEngine

/** '소식 있음' → 받아 와서(동기화) 새 소식을 이 폰에서 알림으로 만든다 */
class PushService : FirebaseMessagingService() {
    override fun onNewToken(token: String) {
        Push.send(applicationContext, token)
    }

    override fun onMessageReceived(message: RemoteMessage) {
        if (message.data["t"] != "sync") return
        val app = applicationContext
        val db = DanaDb.get(app)
        runCatching { SyncEngine(db, NativeHttp(app)).runOnce() }
        runCatching { AlarmScheduler.reschedule(app) }
        runCatching { NewsNotifier.showNew(app, db) }
    }
}
