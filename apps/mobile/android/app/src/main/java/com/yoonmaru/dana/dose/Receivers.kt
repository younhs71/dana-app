package com.yoonmaru.dana.dose

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.yoonmaru.dana.db.DanaDb
import com.yoonmaru.dana.net.NativeHttp
import com.yoonmaru.dana.sync.SyncEngine
import kotlin.concurrent.thread

/** 알람이 울리면: 아직 기록이 없을 때만 알림을 띄운다(대신 적기·다른 폰 기록으로 이미 끝났으면 조용히, R18). */
class AlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val occ = intent.getStringExtra(AlarmScheduler.EXTRA_OCCURRENCE) ?: return
        val quiet = intent.getBooleanExtra("quiet", false)
        val done = goAsync()
        thread(name = "dana-alarm") {
            try {
                val d = DanaDb.get(context)
                // 울리기 직전에 서버 기록을 한 번 받아 본다(네트워크 없으면 그냥 지나감)
                runCatching { SyncEngine(d, NativeHttp(context)).runOnce() }
                val repo = DoseRepo(d)
                val me = repo.me ?: return@thread
                val st = repo.state(occ)?.first
                if (st == null || st == "postponed") {
                    val slot = DoseActions.find(repo, me, occ)?.slot
                    DoseNotifier.show(context, occ, slot, quiet, repo.via(me) == "child_phone")
                }
            } finally {
                done.finish()
            }
        }
    }
}

/** 알림 버튼: 앱을 열지 않고 기록한다(로컬 → outbox → 보내기). */
class DoseActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val occ = intent.getStringExtra(AlarmScheduler.EXTRA_OCCURRENCE) ?: return
        val what = intent.action ?: return
        val done = goAsync()
        thread(name = "dana-dose-action") {
            try {
                DoseNotifier.cancel(context, occ)
                when (what) {
                    TAKEN -> DoseActions.taken(context, occ, System.currentTimeMillis())
                    LATER -> DoseActions.postpone(context, occ, LATER_MINUTES)
                }
                runCatching { SyncEngine(DanaDb.get(context), NativeHttp(context)).runOnce() }
            } finally {
                done.finish()
            }
        }
    }

    companion object {
        const val TAKEN = "com.yoonmaru.dana.DOSE_TAKEN"
        const val LATER = "com.yoonmaru.dana.DOSE_LATER"
        const val LATER_MINUTES = 10L
    }
}

/** 부팅·시각·시간대가 바뀌면 알람을 다시 건다. */
class RescheduleReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val done = goAsync()
        thread(name = "dana-reschedule") {
            try {
                runCatching { AlarmScheduler.reschedule(context) }
            } finally {
                done.finish()
            }
        }
    }
}
