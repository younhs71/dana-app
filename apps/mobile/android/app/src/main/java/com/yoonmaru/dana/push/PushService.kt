package com.yoonmaru.dana.push

import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import com.yoonmaru.dana.db.DanaDb
import com.yoonmaru.dana.dose.AlarmScheduler
import com.yoonmaru.dana.dose.AlarmState
import com.yoonmaru.dana.net.NativeHttp
import com.yoonmaru.dana.sync.SyncEngine

/** '소식 있음' → 받아 와서(동기화) 새 소식을 이 폰에서 알림으로 만든다 */
class PushService : FirebaseMessagingService() {
    override fun onNewToken(token: String) {
        Push.send(applicationContext, token)
    }

    override fun onMessageReceived(message: RemoteMessage) {
        // 더보기 › 알림 › '알림 시험 보내기': 받아 오지 않고 바로 한 줄
        if (message.data["t"] == "test") return NewsNotifier.test(applicationContext)
        // 도움·문의: 운영팀이 답함 — 정해진 한 줄만(문의 내용은 알림에 없음, FR-COM-005)
        if (message.data["t"] == "support") return NewsNotifier.support(applicationContext)
        // 중요 공지(관리자 웹 ⑬, A6): 정해진 한 줄만 — 글은 앱을 열면 다나 소식 방(C12) · 더보기 › 공지에서
        if (message.data["t"] == "notice") return NewsNotifier.notice(applicationContext)
        // 같은 병 모임(COM-6): 종류와 번호만 온다
        if (message.data["t"] == "club") {
            return ClubNotifier.show(applicationContext, message.data["k"], message.data["id"])
        }
        if (message.data["t"] != "sync") return
        val app = applicationContext
        val db = DanaDb.get(app)
        runCatching { SyncEngine(db, NativeHttp(app)).runOnce() }
        runCatching { AlarmScheduler.reschedule(app) }
        runCatching { AlarmState.report(app) }
        runCatching { NewsNotifier.showNew(app, db) }
    }
}
