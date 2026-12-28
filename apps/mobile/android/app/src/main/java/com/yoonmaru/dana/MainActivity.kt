package com.yoonmaru.dana

import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.view.WindowManager
import androidx.activity.OnBackPressedCallback
import com.getcapacitor.BridgeActivity
import com.yoonmaru.dana.bridge.DanaCorePlugin
import com.yoonmaru.dana.bridge.DanaMediaPlugin
import com.yoonmaru.dana.db.DanaDb
import com.yoonmaru.dana.dose.AlarmScheduler
import com.yoonmaru.dana.dose.AlarmState
import com.yoonmaru.dana.dose.DoseRinger
import com.yoonmaru.dana.dose.RingRules
import com.yoonmaru.dana.net.NativeHttp
import com.yoonmaru.dana.push.NewsNotifier
import com.yoonmaru.dana.push.OpenTarget
import com.yoonmaru.dana.push.Push
import com.yoonmaru.dana.sync.PhoneWipe
import com.yoonmaru.dana.sync.SyncEngine
import com.yoonmaru.dana.update.UpdateFlag
import com.yoonmaru.dana.update.WebUpdater
import java.lang.ref.WeakReference
import kotlin.concurrent.thread
import org.json.JSONObject

class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(DanaCorePlugin::class.java)
        registerPlugin(DanaMediaPlugin::class.java)
        // Capacitor가 화면 경로를 읽기 전에 판 정리(새 APK면 APK 화면부터, 불량 묶음이면 되돌리기)
        WebUpdater.onLaunch(this)
        // 비우다 꺼진 폰: 인터넷이 없어도 예전 기록을 보이기 전에 마저 비운다
        if (PhoneWipe.wiping(this)) runCatching { PhoneWipe.run(this) }
        super.onCreate(savedInstanceState)
        shown = WeakReference(this)
        // 폰 설정의 글꼴 크기를 화면에 곱하지 않는다(크게 해 둔 폰에서 버튼·글이 넘침). 크기는 앱 더보기 › 글자 크기에서
        bridge?.webView?.settings?.textZoom = 100
        applySecure()
        showOverLock(intent)
        DeepLink.take(intent)
        takeOpen(intent)
        // 폰 뒤로 버튼: 화면(window.__danaBack)이 처리하면 끝, 아니면 앱을 뒤로 보낸다(끄지 않음 — 알람·동기화 유지)
        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    val web = bridge?.webView
                    if (web == null) {
                        moveTaskToBack(true)
                        return
                    }
                    web.evaluateJavascript(BACK_JS) { handled -> if (handled != "true") moveTaskToBack(true) }
                }
            }
        )
        // 받을 화면 묶음이 있는지 뒤에서 확인(화면 표시를 기다리게 하지 않음). 적용은 다음 실행 때
        val app = applicationContext
        thread(name = "dana-web-check", isDaemon = true) {
            runCatching { NativeHttp(app).getPublic("/v1/app/version") }
                .onSuccess {
                    UpdateFlag.fromVersion(it.status, it.body)
                    // 알람 관련 설정값이 바뀌었으면 앞으로의 알람을 다시 건다
                    runCatching { if (Knobs.note(app, it.status, it.body)) AlarmScheduler.reschedule(app) }
                    if (it.status == 200) WebUpdater.check(app, it.body)
                }
        }
    }

    override fun onResume() {
        super.onResume()
        front = true
        // 약 알람이 울리는 중에 사람이 앱을 열면 울림을 멈춘다(알림은 남김). 알람이 스스로 띄운 화면이면 그대로 울린다(D-1226-07).
        // 앱이 뒤에 켜져 있으면 onResume이 알람 인텐트보다 먼저 올 수 있어, 막 울리기 시작했으면 조금 뒤에 정한다
        ringHandler.removeCallbacks(ringCheck)
        val wait = RingRules.settleLeft(DoseRinger.startedAt, SystemClock.elapsedRealtime())
        ringNote("앞에 옴, ${wait}ms 뒤 판단")
        if (wait > 0) ringHandler.postDelayed(ringCheck, wait) else ringCheck.run()
        // 열 때마다 보내기·받기 한 바퀴(뒤에서). 화면은 로컬 DB를 바로 읽으므로 기다리지 않는다
        val app = applicationContext
        NewsNotifier.clearTest(app)
        NewsNotifier.clearReleased(app)
        thread(name = "dana-sync", isDaemon = true) {
            val ok = runCatching { SyncEngine(DanaDb.get(app), NativeHttp(app)).runOnce() }.getOrDefault(false)
            runCatching { AlarmScheduler.reschedule(app) }
            if (ok) runCatching { Push.register(app) }
            if (ok) runCatching { AlarmState.report(app) }
        }
    }

    override fun onPause() {
        super.onPause()
        front = false
        // 앞에서 물러나면 미룬 판단도 거둔다(다시 앞에 오면 onResume이 새로 정한다)
        ringHandler.removeCallbacks(ringCheck)
    }

    private val ringHandler = Handler(Looper.getMainLooper())
    private val ringCheck = Runnable {
        val stop = RingRules.stopOnOpen(DoseRinger.openedAt, SystemClock.elapsedRealtime())
        ringNote("판단: ${if (stop) "사람이 엶, 멈춤" else "알람이 띄움, 계속"}")
        if (stop) DoseRinger.stop(applicationContext, "open")
    }

    /** 울리는 중의 화면 신호 순서를 폰 로그에 남긴다(D-1226-07 조사용, 약 · 사람 정보 없음) */
    private fun ringNote(what: String) {
        val now = SystemClock.elapsedRealtime()
        val since = now - (DoseRinger.startedAt ?: return)
        if (since !in 0..RingRules.MAX_MS) return
        Log.i(DoseRinger.TAG, "$what (울린 지 ${since}ms, 알람이 띄운 지 ${DoseRinger.openedAt?.let { now - it }}ms)")
    }

    override fun onUserLeaveHint() {
        super.onUserLeaveHint()
        // 꺼진 화면이 켜지며 잠깐 물러나는 것도 여기로 온다 → 알람이 막 띄운 때는 사람이 나간 것으로 보지 않는다
        ringNote("물러남")
        DoseRinger.personMoved()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        ringNote("새 인텐트 알람=${intent.getBooleanExtra(EXTRA_LOCK, false)} 표시=${Integer.toHexString(intent.flags)}")
        DoseRinger.personMoved()
        showOverLock(intent)
        DeepLink.take(intent)
        // D-758-08: 앱이 앞에 있는 채 초대 링크를 열면 화면이 모른다 → 알려서 바로 가져가게
        bridge?.triggerWindowJSEvent("danaLink")
        takeOpen(intent)
    }

    // D-1225-03: 누른 알림이 가리키는 곳. 화면이 받을 때까지(처음 켜는 중 · 잠금 풀기 전) 들고 있다가 한 번만 건넨다
    private var openTarget: String? = null

    private fun takeOpen(intent: Intent?) {
        // 최근 앱 목록에서 다시 켜면 옛 알림의 인텐트가 그대로 온다 → 무시
        if (((intent?.flags ?: 0) and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return
        openTarget = OpenTarget.valid(intent?.getStringExtra(OpenTarget.EXTRA)) ?: return
        // 화면을 돌려 다시 만들 때 같은 알림으로 또 열지 않게
        intent?.removeExtra(OpenTarget.EXTRA)
        giveOpen(OPEN_TRIES)
    }

    private fun giveOpen(left: Int) {
        val target = openTarget ?: return
        val web = bridge?.webView ?: return
        web.evaluateJavascript("(window.__danaOpen ? window.__danaOpen('$target') : false) === true") { done ->
            if (done == "true") {
                if (openTarget == target) openTarget = null
            } else if (left > 0) {
                web.postDelayed({ giveOpen(left - 1) }, OPEN_WAIT_MS)
            }
        }
    }

    /** 아이 폰 잠금 화면 알람(K2L): 약 알림의 전체화면 열기로 왔을 때만 잠금 위에 화면을 켠다 */
    private fun showOverLock(intent: Intent?) {
        if (intent?.getBooleanExtra(EXTRA_LOCK, false) != true) return
        // B3 N2: 화면이 lockAlarm()으로 그 회차를 받아 전체화면 알람을 띄운다(한 번만)
        lockOccurrence = intent.getStringExtra(EXTRA_OCC)
        // 최근 앱 목록에서 다시 켜면 옛 알람 인텐트가 그대로 온다 → 사람이 연 것
        if ((intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) == 0) {
            DoseRinger.openedAt = SystemClock.elapsedRealtime()
        }
        setShowWhenLocked(true)
        setTurnScreenOn(true)
        // FR-PLT-004: 잠금 화면 위 약 알람 화면은 설정과 상관없이 늘 캡처를 막는다
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
    }

    /** FR-PLT-004 화면 캡처 막기: 켜면 캡처 · 화면 녹화 · 최근 앱 미리 보기를 가린다(이 폰 설정, 없으면 빌드 기본값) */
    fun applySecure(on: Boolean = LocalPrefs.captureBlock(this)) {
        if (on) {
            window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        } else {
            window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        }
    }

    override fun onStop() {
        super.onStop()
        // 앱에서 이미 본 소식의 알림을 거둔다(아이콘 숫자가 읽은 뒤에도 남지 않게)
        val app = applicationContext
        thread(name = "dana-read", isDaemon = true) { runCatching { OpenTarget.clearRead(app) } }
        // 한 번 답하고 나가면 다시 평소처럼(잠금 위에 뜨지 않음)
        setShowWhenLocked(false)
        setTurnScreenOn(false)
        applySecure()
    }

    companion object {
        // 화면이 뜰 때까지 0.5초마다 1분(콜드 스타트)
        private const val OPEN_TRIES = 120
        private const val OPEN_WAIT_MS = 500L

        const val EXTRA_LOCK = "dana.lock"
        const val EXTRA_OCC = "dana.occurrence"

        /** 사람이 앱을 보고 있는가(까닭 화면이 바로 나오므로 N5i를 띄우지 않는다) */
        @Volatile
        var front = false
            private set

        private var shown = WeakReference<MainActivity>(null)

        /** 열려 있는 화면에 신호를 보낸다(없으면 그만) */
        fun tell(event: String) {
            shown.get()?.bridge?.triggerWindowJSEvent(event)
        }

        /** 약 알람이 앱을 띄우지 않고 울렸다. 앞 알람 화면이 남아 있으면 화면이 이 회차로 바꾼다(D-1226-84) */
        fun tellRing(occurrenceId: String) {
            val data = JSONObject().put("occurrenceId", occurrenceId).toString()
            shown.get()?.bridge?.triggerWindowJSEvent("danaRing", data)
        }

        /** 잠금 화면 위 약 알림으로 열린 회차(화면이 가져가면 비움) */
        @Volatile
        var lockOccurrence: String? = null

        // 옛 화면 묶음엔 __danaBack이 없다 → false → 앱을 뒤로
        private const val BACK_JS = "(window.__danaBack ? window.__danaBack() : false) === true"
    }
}
