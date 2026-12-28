package com.yoonmaru.dana.bridge

import android.app.Activity
import android.app.AlarmManager
import android.app.KeyguardManager
import android.app.NotificationManager
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.hardware.biometrics.BiometricManager
import android.hardware.biometrics.BiometricPrompt
import android.net.Uri
import android.os.CancellationSignal
import android.os.PowerManager
import android.provider.MediaStore
import android.provider.Settings
import android.speech.tts.TextToSpeech
import androidx.activity.result.ActivityResult
import androidx.core.content.FileProvider
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import com.google.mlkit.common.MlKitException
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import com.yoonmaru.dana.BuildConfig
import com.yoonmaru.dana.DeepLink
import com.yoonmaru.dana.Knobs
import com.yoonmaru.dana.LocalPrefs
import com.yoonmaru.dana.MainActivity
import com.yoonmaru.dana.account.GoogleAccount
import com.yoonmaru.dana.account.KakaoAccount
import com.yoonmaru.dana.db.DanaDb
import com.yoonmaru.dana.dose.AlarmScheduler
import com.yoonmaru.dana.dose.AlarmState
import com.yoonmaru.dana.dose.DoseActions
import com.yoonmaru.dana.dose.DoseNotifier
import com.yoonmaru.dana.dose.DoseRepo
import com.yoonmaru.dana.net.NativeHttp
import com.yoonmaru.dana.ocr.EnvelopeReader
import com.yoonmaru.dana.ocr.NanoReader
import com.yoonmaru.dana.push.Push
import com.yoonmaru.dana.sync.Convert
import com.yoonmaru.dana.sync.LocalStore
import com.yoonmaru.dana.sync.MoveState
import com.yoonmaru.dana.sync.PhoneWipe
import com.yoonmaru.dana.sync.SyncEngine
import com.yoonmaru.dana.update.UpdateFlag
import com.yoonmaru.dana.update.WebUpdater
import java.time.LocalDate
import java.util.Locale
import java.util.concurrent.Executor
import java.util.concurrent.Executors
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

/**
 * 폰 기능 플러그인. 화면 쪽: apps/mobile/web/src/bridge/core.ts
 * 1판: 판 정보, 기기 토큰, 화면 확정
 * 2판: 폰 DB 읽기·쓰기(dbSelect·dbWrite), 동기화, 오늘 회차·복용 결과, 알림·정확한 알람 권한
 */
@CapacitorPlugin(
    name = "DanaCore",
    // D-695-03: 알림 허락 창의 답을 기다리려고(Capacitor 권한 콜백)
    permissions = [Permission(alias = "notifications", strings = [PermissionRules.NOTIFY])]
)
class DanaCorePlugin : Plugin() {
    /** 폰 DB 읽기 · 쓰기. 서버를 기다리는 일은 여기 넣지 않는다(약 알람 화면이 약을 못 읽고 기다린다) */
    private val io = Executors.newSingleThreadExecutor()

    /** 잠금 화면 위 약 알람이 부른 읽기 · 답(first). 뒤 화면이 앱에 돌아오며 한꺼번에 부른 읽기 뒤에 서지 않게 */
    private val alarm = Executors.newSingleThreadExecutor()

    /** 서버와 주고받기(보내기 · 받기 · 새 판 확인). 하나씩 */
    private val net = Executors.newSingleThreadExecutor()

    /** 토큰은 따로: 동기화 · 사진 읽기가 오래 걸려도 화면의 서버 요청(계정 확인 등)이 줄 서지 않게 */
    private val auth = Executors.newSingleThreadExecutor()

    /** IDN-2: 계정 고르기 창은 화면 스레드에서 연다(Credential Manager) */
    private val ui = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private val http by lazy { NativeHttp(context) }
    private val local by lazy { DanaDb.get(context) }

    @PluginMethod
    fun appInfo(call: PluginCall) {
        call.resolve(
            JSObject()
                .put("native", BuildConfig.VERSION_CODE)
                .put("web", WebUpdater.webVersion(context))
                .put("bridge", Bridge.LEVEL)
                // 이 APK에 있는 덧붙인 기능(브리지 판을 올리지 않고 화면이 확인해 쓴다)
                .put("tts", true)
                // 사람이 지워지면 동기화가 폰 사본을 비운다(1.5 기록 모두 지우기·가족 빼기)
                .put("wipe", true)
                // 어른 전체화면 알람(N2): X5에서 켜면 약 시간에 잠금 화면 위로
                .put("fullscreen", true)
                // 앱 잠금(지문, 실패하면 패턴·PIN): unlock()
                .put("lock", true)
                // 글을 파일로 공유(내 기록 내보내기 X7, 진료 한 장 공유): shareFile()
                .put("share", true)
                // 구앱 설정 반영(Q-45): 화면 캡처 막기 setSecure · 이 폰 설정 localGet/localSet · 알림 채널 설정 열기 ·
                // 글 공유 shareText · 업데이트 확인 checkUpdate
                .put("secure", true)
                .put("local", true)
                .put("ring", true)
                .put("shareText", true)
                .put("pdf", true)
                .put("update", true)
                .put("updateState", true)
                // B2 QR 찍기(OG2 초대 · O03a 옮겨오기): scanQr()
                .put("scanQr", true)
                // B3 MN1c · 사진첩 여러 장: 화면이 찍은(고른) 사진 한 장을 넘겨 폰 안에서 읽기 readImage()
                .put("readImage", true)
                // B3 N2: 잠금 화면 위 약 알림 → 전체화면 알람 lockAlarm()
                .put("lockAlarm", true)
                // IDN-2(브리지 5판): Google 계정 고르기 accountSignIn · accountSilent · accountSignOut.
                // account = 웹 클라이언트 ID가 들어 있어 실제로 쓸 수 있음(빈 APK면 false → 화면은 Google 버튼을 숨김)
                .put("account", GoogleAccount.ready())
                // 카카오 로그인 kakaoSignIn · kakaoUnlink(앱 키가 든 APK만 true → 아니면 화면은 카카오 버튼을 숨김)
                .put("kakao", KakaoAccount.ready())
                // IDN-2(C1 · C6): 토큰을 잃어도 사본 · 안 보낸 기록을 지우지 않고 syncNow가 lost를 알려 줌
                .put("lostGuard", true)
                // WDR-1: 카카오 비밀번호 다시 확인 kakaoReauth · 풀린 까닭 released · releasedSeen · 앨범 보내기 albumShare
                .put("kakaoReauth", KakaoAccount.ready())
                .put("released", true)
                .put("albumShare", true)
                // WDR-2: 두 단계 옮기기(마칠 때까지 받기만) · 걸린 알람 읽기 nextAlarm · 마칠 때 알람 걸기 moveArm
                .put("twoStep", true)
                .put("captureBlockDefault", BuildConfig.CAPTURE_BLOCK_DEFAULT)
                .put("storeUrl", BuildConfig.STORE_URL)
                .put("debug", BuildConfig.DEBUG)
        )
    }

    /** FR-PLT-004 화면 캡처 막기: 이 폰에 저장하고 바로 적용(잠금 위 약 알람 화면은 늘 막음) */
    @PluginMethod
    fun setSecure(call: PluginCall) {
        val on = call.getBoolean("on") ?: return call.reject("on 필요")
        io.execute {
            runCatching { LocalPrefs.put(context, "capture_block", if (on) "1" else "0") }
            activity.runOnUiThread {
                (activity as? MainActivity)?.applySecure(on)
                call.resolve(JSObject().put("on", on))
            }
        }
    }

    /** 이 폰에만 두는 설정 읽기(정해진 열쇠만). 화면 캡처는 기본값을 채워 준다 */
    @PluginMethod
    fun localGet(call: PluginCall) = background(call) {
        val key = call.getString("key").orEmpty()
        require(key in LocalPrefs.KEYS) { "모르는 열쇠" }
        val value = if (key == "capture_block") {
            if (LocalPrefs.captureBlock(context)) "1" else "0"
        } else {
            LocalPrefs.get(context, key)
        }
        JSObject().put("value", value)
    }

    /** 이 폰에만 두는 설정 쓰기. 알람 설정(울리는 방식 · 간격)이면 앞으로의 알람을 다시 건다 */
    @PluginMethod
    fun localSet(call: PluginCall) = background(call) {
        val key = call.getString("key").orEmpty()
        val value = call.getString("value") ?: ""
        require(key in LocalPrefs.KEYS && value.length <= 4_000) { "저장할 수 없어요" }
        LocalPrefs.put(context, key, value)
        if (key in LocalPrefs.ALARM_KEYS) AlarmScheduler.reschedule(context)
        JSObject().put("ok", true)
    }

    /** FR-NTF-014: 지금 고른 울리는 방식 채널의 폰 설정 화면(알람 소리 고르기) */
    @PluginMethod
    fun openChannelSettings(call: PluginCall) {
        DoseNotifier.channels(context)
        val intent = Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
            .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
            .putExtra(Settings.EXTRA_CHANNEL_ID, DoseNotifier.ringChannel(context))
        try {
            activity.startActivity(intent)
            call.resolve()
        } catch (e: ActivityNotFoundException) {
            call.reject("설정을 열 수 없어요")
        }
    }

    /** 정해진 글을 폰 공유 창으로(받는 앱은 사람이 고름). 가족 초대(FR-SHR-022)는 카카오톡을 바로 연다 */
    @PluginMethod
    fun shareText(call: PluginCall) {
        val text = call.getString("text")?.take(1_000) ?: return call.reject("text 필요")
        val send = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_TEXT, text)
        }
        // to=kakaotalk: 카카오톡이 바로 열려 받을 사람을 고른다. 없으면 아래 공유 창으로
        if (call.getString("to") == "kakaotalk") {
            try {
                activity.startActivity(Intent(send).setPackage(KAKAOTALK))
                return call.resolve()
            } catch (e: ActivityNotFoundException) {
                // 카카오톡이 없는 폰
            }
        }
        try {
            activity.startActivity(Intent.createChooser(send, null))
            call.resolve()
        } catch (e: ActivityNotFoundException) {
            call.reject("공유하지 못했어요")
        }
    }

    /**
     * FR-PLT-005 업데이트 확인: 서버 판 정보를 받아 새 화면 묶음이 있으면 받아 둔다(다음에 켤 때 적용).
     * 돌려줌: web(지금 화면 판) · pending(받아 둔 화면 판, 0이면 없음) · latestWeb · minNative · native · updateNative
     */
    @PluginMethod
    fun checkUpdate(call: PluginCall) = background(call, net) {
        val r = http.getPublic("/v1/app/version")
        UpdateFlag.fromVersion(r.status, r.body)
        // D-107: 426은 연결 문제가 아니라 업데이트가 필요하다는 뜻 — 화면이 X14a로
        if (r.status == 426) return@background JSObject().put("updateRequired", true)
        require(r.status == 200) { "연결 안 됨" }
        runCatching { if (Knobs.note(context, r.status, r.body)) AlarmScheduler.reschedule(context) }
        WebUpdater.check(context, r.body)
        val info = JSONObject(r.body)
        val min = info.optJSONObject("policy")?.optInt("min_native", 0) ?: 0
        JSObject()
            .put("web", WebUpdater.webVersion(context))
            .put("pending", WebUpdater.pendingVersion(context))
            .put("latestWeb", info.optJSONObject("web")?.optInt("version", 0) ?: 0)
            .put("minNative", min)
            .put("native", BuildConfig.VERSION_CODE)
            .put("updateNative", BuildConfig.VERSION_CODE < min)
            .put("updateRequired", UpdateFlag.required)
    }

    /** D-107: 서버가 426 · update_native를 준 적이 있는지(앱 켤 때 판 확인 · 동기화 · 업데이트 확인) */
    @PluginMethod
    fun updateState(call: PluginCall) {
        call.resolve(JSObject().put("required", UpdateFlag.required))
    }

    /** 받아 둔 새 화면 묶음으로 다시 열기(업데이트 확인 뒤 '다시 열기') */
    @PluginMethod
    fun restart(call: PluginCall) {
        call.resolve()
        activity.runOnUiThread { activity.recreate() }
    }

    /**
     * 글을 앱 캐시의 파일로 쓰고 폰 공유 창을 연다(내 기록 내보내기 X7 · 진료 한 장). 받는 앱은 사람이 고른다.
     * 파일은 cache/share 아래(다음 공유 때 지움), 다른 앱에는 그 파일 하나만 읽기 허락.
     */
    @PluginMethod
    fun shareFile(call: PluginCall) {
        val text = call.getString("text") ?: return call.reject("text 필요")
        val name = (call.getString("name") ?: "dana.txt").replace(Regex("[^A-Za-z0-9._-]"), "_")
        val mime = call.getString("mime") ?: "text/plain"
        try {
            val dir = java.io.File(context.cacheDir, "share").apply {
                deleteRecursively()
                mkdirs()
            }
            val file = java.io.File(dir, name).apply { writeText(text, Charsets.UTF_8) }
            val uri = androidx.core.content.FileProvider.getUriForFile(
                context,
                "${context.packageName}.fileprovider",
                file
            )
            val send = android.content.Intent(android.content.Intent.ACTION_SEND).apply {
                type = mime
                putExtra(android.content.Intent.EXTRA_STREAM, uri)
                addFlags(android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            val chooser = android.content.Intent.createChooser(send, null).apply {
                addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(chooser)
            call.resolve()
        } catch (e: Exception) {
            call.reject("공유하지 못했어요", e)
        }
    }

    /**
     * 진료 한 장 PDF(화면이 만든 파일 내용, base64). save = 폰 '다운로드'에 저장, share = 파일로 공유 창에.
     * 공유 파일은 글 공유처럼 cache/share 아래(다음 공유 때 지움)
     */
    @PluginMethod
    fun pdfFile(call: PluginCall) {
        val data = call.getString("data") ?: return call.reject("data 필요")
        val name = (call.getString("name") ?: "dana.pdf").replace(Regex("[^A-Za-z0-9가-힣._-]"), "_")
        try {
            val bytes = android.util.Base64.decode(data, android.util.Base64.DEFAULT)
            if (call.getString("action") == "save") saveDownload(name, bytes) else sharePdf(name, bytes)
            call.resolve()
        } catch (e: Exception) {
            call.reject("PDF를 만들지 못했어요", e)
        }
    }

    private fun saveDownload(name: String, bytes: ByteArray) {
        val resolver = context.contentResolver
        val values = android.content.ContentValues().apply {
            put(android.provider.MediaStore.MediaColumns.DISPLAY_NAME, name)
            put(android.provider.MediaStore.MediaColumns.MIME_TYPE, "application/pdf")
            put(android.provider.MediaStore.MediaColumns.IS_PENDING, 1)
        }
        val downloads = android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI
        val uri = resolver.insert(downloads, values) ?: error("다운로드에 만들지 못함")
        try {
            resolver.openOutputStream(uri)!!.use { it.write(bytes) }
        } catch (e: Exception) {
            resolver.delete(uri, null, null)
            throw e
        }
        values.clear()
        values.put(android.provider.MediaStore.MediaColumns.IS_PENDING, 0)
        resolver.update(uri, values, null, null)
    }

    private fun sharePdf(name: String, bytes: ByteArray) {
        val dir = java.io.File(context.cacheDir, "share").apply {
            deleteRecursively()
            mkdirs()
        }
        val file = java.io.File(dir, name).apply { writeBytes(bytes) }
        val uri = androidx.core.content.FileProvider.getUriForFile(
            context,
            "${context.packageName}.fileprovider",
            file
        )
        val send = android.content.Intent(android.content.Intent.ACTION_SEND).apply {
            type = "application/pdf"
            putExtra(android.content.Intent.EXTRA_STREAM, uri)
            clipData = android.content.ClipData.newRawUri(name, uri)
            addFlags(android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        val chooser = android.content.Intent.createChooser(send, null).apply {
            addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(chooser)
    }

    /** 여남이 목소리(♪): 글을 한국어로 읽는다. 폰 안 음성 엔진만, 글은 밖으로 보내지 않는다 */
    @PluginMethod
    fun speak(call: PluginCall) {
        val text = call.getString("text") ?: ""
        val ready = tts
        if (ready != null) {
            ready.speak(text, TextToSpeech.QUEUE_FLUSH, null, "dana")
            call.resolve()
            return
        }
        tts = TextToSpeech(context) { status ->
            if (status == TextToSpeech.SUCCESS) {
                tts?.language = Locale.KOREAN
                tts?.speak(text, TextToSpeech.QUEUE_FLUSH, null, "dana")
                call.resolve()
            } else {
                call.reject("음성 엔진이 없어요", "TTS_UNAVAILABLE")
            }
        }
    }

    private var tts: TextToSpeech? = null

    /**
     * 앱 잠금 풀기: 폰의 지문(약한 생체 포함), 안 되면 화면 잠금(패턴·PIN). 결과 ok·reason(실패 코드)만 돌려준다.
     * 잠금 켜고 끄기와 언제 물을지는 화면이 정한다(기본 꺼짐, 설정에서 켬).
     */
    @PluginMethod
    fun unlock(call: PluginCall) {
        val act = activity ?: return call.resolve(JSObject().put("ok", false).put("reason", "activity"))
        val auth = BiometricManager.Authenticators.BIOMETRIC_WEAK or BiometricManager.Authenticators.DEVICE_CREDENTIAL
        // D-113: 권한 · 기기 문제로 예외가 나도 앱을 끄지 않고 '잠금 없음'으로 돌려준다
        val can = runCatching {
            context.getSystemService(BiometricManager::class.java)?.canAuthenticate(auth)
        }.getOrNull()
        if (can != BiometricManager.BIOMETRIC_SUCCESS) {
            call.resolve(JSObject().put("ok", false).put("reason", "none"))
            return
        }
        val prompt = runCatching {
            BiometricPrompt.Builder(act)
                .setTitle("다나 잠금 풀기")
                .setSubtitle("지문 또는 폰 화면 잠금(패턴·PIN)")
                .setAllowedAuthenticators(auth)
                .build()
        }.getOrElse {
            call.resolve(JSObject().put("ok", false).put("reason", "error"))
            return
        }
        act.runOnUiThread {
            runCatching {
                prompt.authenticate(
                    CancellationSignal(),
                    act.mainExecutor,
                    object : BiometricPrompt.AuthenticationCallback() {
                        override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult?) {
                            call.resolve(JSObject().put("ok", true))
                        }

                        override fun onAuthenticationError(errorCode: Int, errString: CharSequence?) {
                            call.resolve(JSObject().put("ok", false).put("reason", errorCode.toString()))
                        }
                    }
                )
            }.onFailure { call.resolve(JSObject().put("ok", false).put("reason", "error")) }
        }
    }

    /**
     * B2 AND-01 QR 찍기: Play 서비스 코드 스캐너(카메라 권한 없음, 사진 저장 없음). 글만 돌려준다.
     * 취소하면 cancelled, 스캐너를 못 쓰는 폰이면 error(화면은 번호 넣기로 안내).
     */
    @PluginMethod
    fun scanQr(call: PluginCall) {
        val act = activity ?: return call.resolve(JSObject().put("error", "no_activity"))
        val opts = GmsBarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).build()
        GmsBarcodeScanning.getClient(act, opts).startScan()
            .addOnSuccessListener { call.resolve(JSObject().put("text", it.rawValue ?: "")) }
            .addOnCanceledListener { call.resolve(JSObject().put("cancelled", true)) }
            .addOnFailureListener {
                // 뒤로 가기로 닫은 것도 여기로 온다(취소 코드) → 실패 안내를 띄우지 않게 취소로
                val code = (it as? MlKitException)?.errorCode
                val out = JSObject().put("errorCode", code)
                if (code == MlKitException.CODE_SCANNER_CANCELLED) {
                    out.put("cancelled", true)
                } else {
                    out.put("error", it.message ?: "scan")
                }
                call.resolve(out)
            }
    }

    /** 기기 토큰(Keystore 보관). 화면은 메모리에만 두고 fetch에 붙인다 */
    @PluginMethod
    fun getToken(call: PluginCall) {
        val refresh = call.getBoolean("refresh", false) ?: false
        // D-695-02: 화면이 401을 받은 토큰. 그새 다른 쪽이 새로 받았으면 그 토큰을 준다(기기를 또 등록하지 않음)
        val stale = call.getString("stale")
        auth.execute {
            runCatching { http.token(refresh, stale) }
                .onSuccess { call.resolve(JSObject().put("token", it)) }
                .onFailure { call.resolve(JSObject().put("token", null as String?)) }
            // 화면의 요청에서 풀린 것을 알았으면 다음 받기를 기다리지 않고 바로 알람을 끄고 비운다
            if (PhoneWipe.wiping(context)) io.execute { runCatching { PhoneWipe.run(context) } }
        }
    }

    /**
     * WDR-1 풀린 까닭(O00r): 화면을 켜기 전에 뒤에서 비워진 폰도 까닭 · 때 · 새 폰을 보이게.
     * 돌려줌: { why: { reason, revoked_at, new_phone } } 또는 { why: null }
     */
    @PluginMethod
    fun released(call: PluginCall) = call.resolve(JSObject().put("why", PhoneWipe.why(context) ?: JSONObject.NULL))

    /** 까닭 화면에서 [확인]을 누름 */
    @PluginMethod
    fun releasedSeen(call: PluginCall) = background(call) {
        PhoneWipe.seen(context)
        JSObject().put("ok", true)
    }

    /**
     * IDN-2 계정 고르기(AND-IDN-01): 폰의 Google 계정 중 하나를 고르는 창 → Google ID 토큰.
     * 돌려줌: { idToken } 또는 { reason: not_ready · cancel · none · error }. 토큰은 저장하지 않는다
     */
    @PluginMethod
    fun accountSignIn(call: PluginCall) = account(call) { GoogleAccount(it).signIn(call.getString("nonce")) }

    /** IDN-2 허락한 계정 조용히 확인(AND-IDN-02): 전에 허락한 계정이 하나면 묻지 않고 토큰, 없으면 reason none */
    @PluginMethod
    fun accountSilent(call: PluginCall) = account(call) { GoogleAccount(it).silent(call.getString("nonce")) }

    /** IDN-2 연결 끊기(X7g) 뒤: 폰의 자동 선택 상태를 지운다 */
    @PluginMethod
    fun accountSignOut(call: PluginCall) {
        val a = activity ?: return call.resolve()
        ui.launch {
            runCatching { GoogleAccount(a).signOut() }
            call.resolve()
        }
    }

    /** 카카오 로그인(FR-PLT-020). 돌려주는 모양은 accountSignIn과 같다. 조용히 확인하는 길은 없다(늘 사람이 누를 때만) */
    @PluginMethod
    fun kakaoSignIn(call: PluginCall) = account(call) { KakaoAccount(it).signIn(call.getString("nonce")) }

    /** 다른 폰의 기록을 이어 쓰기 전에 카카오계정 창에서 비밀번호를 다시 확인(FR-PLT-020). 모양은 kakaoSignIn과 같다 */
    @PluginMethod
    fun kakaoReauth(call: PluginCall) = account(call) { KakaoAccount(it).reauth(call.getString("nonce")) }

    /** 카카오 연결 끊기(X7gk) 뒤: 카카오 쪽 연결도 끊는다 */
    @PluginMethod
    fun kakaoUnlink(call: PluginCall) {
        val a = activity ?: return call.resolve()
        ui.launch {
            runCatching { KakaoAccount(a).unlink() }
            call.resolve()
        }
    }

    private fun account(call: PluginCall, pick: suspend (Activity) -> GoogleAccount.Result) {
        val a = activity ?: return call.resolve(JSObject().put("reason", GoogleAccount.ERROR))
        ui.launch {
            val r = runCatching { pick(a) }.getOrElse { GoogleAccount.Result(null, GoogleAccount.ERROR) }
            call.resolve(
                JSObject()
                    .put("idToken", r.idToken ?: JSONObject.NULL)
                    .put("reason", r.reason ?: JSONObject.NULL)
            )
        }
    }

    /** 새 화면 묶음이 제대로 떴다는 신호. 안 오면 다음 실행 때 앞 화면으로 되돌린다 */
    @PluginMethod
    fun webReady(call: PluginCall) {
        WebUpdater.markReady(context, bridge.serverBasePath)
        call.resolve()
    }

    /** 폰 DB 읽기. 표·열은 정해진 것만, SQL은 받지 않는다 */
    @PluginMethod
    fun dbSelect(call: PluginCall) = onPhone(call) {
        val where = call.getObject("where", JSObject())!!
        val map = where.keys().asSequence().associateWith { if (where.isNull(it)) null else where.get(it) }
        val rows = local.select(
            call.getString("table") ?: error("table"),
            map,
            call.getString("orderBy"),
            call.getInt("limit", 500) ?: 500
        )
        JSObject().put("rows", JSArray(rows))
    }

    /** 폰 DB 쓰기: 로컬에 바로 쓰고 보낼 줄에 넣는다. 일정에 닿는 표면 알람을 다시 건다 */
    @PluginMethod
    fun dbWrite(call: PluginCall) = onPhone(call) {
        val table = call.getString("table") ?: error("table")
        val row = JSONObject((call.getObject("row") ?: error("row")).toString())
        // 폰 설정은 이 폰 것만: 화면은 폰 번호를 모르므로 여기서 채운다
        if (table == "device_setting" && !row.has("device_id")) {
            row.put("device_id", local.metaGet(LocalStore.META_DEVICE) ?: error("device"))
        }
        PhoneWipe.whileOurs(context) {
            LocalStore(local).write(table, row, call.getBoolean("delete", false) ?: false)
        }
        // 쓰기는 이미 끝났다. 다시 걸기는 뒤에서 — 약 하나를 저장하면 줄마다 와서, 여기서 기다리면 저장도 알람 화면도 늦다
        if (table in ALARM_TABLES) AlarmScheduler.rescheduleSoon(context)
        net.execute { runCatching { SyncEngine(local, http).runOnce() } }
        JSObject().put("id", row.optString("id"))
    }

    /** 보내기·받기 한 바퀴. 받은 것에 일정이 있으면 알람도 다시 */
    @PluginMethod
    fun syncNow(call: PluginCall) = background(call, net) {
        val engine = SyncEngine(local, http)
        if (call.getBoolean("full", false) == true && MoveState.moving(local)) engine.fromStart()
        val ok = engine.runOnce()
        runCatching { AlarmScheduler.reschedule(context) }
        // D-1226-17: 막 연결 · 가입한 폰은 앱을 다시 열기 전에도 소식 신호를 받게
        if (ok) runCatching { Push.registerIfChanged(context, local.metaGet(LocalStore.META_ME)) }
        if (ok) runCatching { AlarmState.report(context) }
        // 설계 v4.1 R-08: 동의 없음으로 보관한 줄 수(화면 한 줄 알림). 옛 화면은 이 칸을 읽지 않는다
        JSObject().put("ok", ok).put("held", runCatching { engine.heldCount() }.getOrDefault(0))
            // WDR-2: 옮기는 중인 새 폰인가(O03v) · 이 이전 폰이 답할 물음(O00q)
            .put("moving", MoveState.moving(local))
            .put("moveAsk", MoveState.ask(local) ?: JSONObject.NULL)
            // D-695-02: 이 기기의 사람(서버 /v1/me). 화면이 폰 DB 사람 줄로 '나'를 짐작하지 않게(보호자 줄도 relation self)
            .put("me", local.metaGet(LocalStore.META_ME))
            // IDN-2(C1): 토큰을 잃어 받기를 멈춘 폰이면 잃은 사람 id(화면은 첫 화면 대신 '쓰던 기록 불러오기')
            .put("lost", engine.lostMe() ?: JSONObject.NULL)
            // IDN-2(C6): 다른 사람이 되기 전 사람의 안 보낸 기록으로 보관한 줄 수(지우지 않음)
            .put("kept", runCatching { engine.keptCount() }.getOrDefault(0))
    }

    /** 그날 회차(계산값)와 기록 상태. date 없으면 오늘 */
    @PluginMethod
    fun doses(call: PluginCall) = onPhone(call) {
        val repo = DoseRepo(local)
        val me = repo.me ?: return@onPhone JSObject().put("doses", JSArray())
        val person = call.getString("personId") ?: me
        val date = call.getString("date")?.let(LocalDate::parse) ?: LocalDate.now(repo.zone(person))
        val out = JSArray()
        repo.plan(person, date).forEach { o ->
            val st = repo.state(o.id)
            out.put(
                JSObject()
                    .put("id", o.id)
                    .put("scheduleId", o.scheduleId)
                    .put("bundleId", o.bundleId)
                    .put("slot", o.slot)
                    .put("plannedAt", Convert.millisToIso(o.plannedAtMillis))
                    .put("quiet", o.quiet)
                    .put("status", st?.first)
                    .put("movedAt", st?.second?.let(Convert::millisToIso))
            )
        }
        JSObject().put("doses", out)
    }

    /** 복용 결과: taken(먹은 시각 takenAt, 없으면 지금) / not_taken / later(minutes) */
    @PluginMethod
    fun doseAnswer(call: PluginCall) = onPhone(call) {
        val occ = call.getString("occurrenceId") ?: error("occurrenceId")
        val person = call.getString("personId")
        PhoneWipe.whileOurs(context) {
            when (call.getString("answer")) {
                "taken" -> DoseActions.taken(
                    context,
                    occ,
                    call.getString("takenAt")?.let(Convert::isoToMillis) ?: System.currentTimeMillis(),
                    person
                )
                "not_taken" -> DoseActions.notTaken(context, occ, person)
                "later" -> {
                    val minutes = call.getInt("minutes") ?: Knobs.load(context).laterMinutes
                    DoseActions.postpone(context, occ, minutes.toLong(), person)
                }
                else -> error("answer")
            }
        }
        net.execute { runCatching { SyncEngine(local, http).runOnce() } }
        JSObject().put("ok", true)
    }

    /** B3 N2: 잠금 화면 위 약 알림으로 열렸으면 그 회차 id, 다시 여쭤보기면 'recheck:{기록}:{차례}'(한 번만) */
    @PluginMethod
    fun lockAlarm(call: PluginCall) {
        val occ = com.yoonmaru.dana.MainActivity.lockOccurrence
        com.yoonmaru.dana.MainActivity.lockOccurrence = null
        if (occ?.startsWith("${AlarmScheduler.RECHECK}:") == true) DoseNotifier.cancelElderAsk(context, occ)
        call.resolve(JSObject().put("occurrenceId", occ))
    }

    /**
     * 잠금 화면 위 알람 화면이 닫혔다(답함 · 끄기): 잠금 위 표시를 거두고, 잠겨 있으면 앱을 뒤로 보낸다.
     * 안 거두면 잠금을 풀지 않은 채 앱 화면이 보인다(D-1226-60)
     */
    @PluginMethod
    fun leaveLock(call: PluginCall) {
        val host = activity
        if (host == null) {
            call.resolve()
            return
        }
        host.runOnUiThread {
            host.setShowWhenLocked(false)
            host.setTurnScreenOn(false)
            val guard = host.getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager
            if (guard.isKeyguardLocked) host.moveTaskToBack(true)
            call.resolve()
        }
    }

    /** L3: 초대 링크로 열렸으면 그 토큰(한 번만) */
    @PluginMethod
    fun pendingLink(call: PluginCall) {
        call.resolve(JSObject().put("token", DeepLink.consume()))
    }

    // 마지막으로 읽은 사진의 줄 결과: 약 이름을 못 찾으면 화면이 askNano로 한 번 더 읽게 한다
    private var lastLines: JSONArray? = null

    override fun load() {
        // 지난번에 남은 사진이 있으면 지운다(사진은 읽고 판단이 끝날 때까지만 앱 안 캐시에 둔다)
        EnvelopeReader.photoFile(context).delete()
    }

    /**
     * L4: 약봉투 사진 → 글 줄(폰 안에서만). source: camera(기본) · gallery. 취소하면 cancelled.
     * 문서 스캐너는 실기기 측정(OCR 검증 v0.13)에서 나아지지 않아 쓰지 않는다(시험 모드에만 남김).
     * 사진은 화면이 dropPhoto·askNano를 부를 때까지 앱 안 캐시에 둔다(다음 readPhoto·앱 켤 때도 지움)
     */
    @PluginMethod
    fun readPhoto(call: PluginCall) {
        EnvelopeReader.photoFile(context).delete()
        lastLines = null
        camera(call)
    }

    /**
     * B3 MN1c(화면 가득 카메라) · 사진첩 여러 장: 화면이 넘긴 JPEG(base64) 한 장을 캐시에 두고 읽는다.
     * 사진은 폰 밖으로 나가지 않고, askNano · dropPhoto를 부를 때까지만 캐시에 둔다(readPhoto와 같음)
     */
    @PluginMethod
    fun readImage(call: PluginCall) {
        val data = call.getString("jpeg")?.substringAfter("base64,")
        if (data.isNullOrEmpty()) return call.reject("사진이 없어요", "OCR_NO_IMAGE")
        lastLines = null
        val file = EnvelopeReader.photoFile(context)
        try {
            file.writeBytes(android.util.Base64.decode(data, android.util.Base64.DEFAULT))
        } catch (e: IllegalArgumentException) {
            return call.reject("사진을 열 수 없어요", "OCR_NO_IMAGE")
        }
        readKept(call, Uri.fromFile(file))
    }

    /** 고른·찍은 사진을 앱 안 캐시로 옮겨 읽는다(Nano로 한 번 더 읽을 때까지 남겨 둠) */
    private fun readKept(call: PluginCall, uri: Uri) = background(call) {
        val file = EnvelopeReader.photoFile(context)
        if (uri.path != file.path) {
            context.contentResolver.openInputStream(uri)!!.use { i -> file.outputStream().use { i.copyTo(it) } }
        }
        val lines = EnvelopeReader.read(context, Uri.fromFile(file), keepPhoto = true)
        lastLines = lines
        JSObject().put("cancelled", false).put("lines", JSArray(lines.toString()))
    }

    /**
     * 약 이름을 못 찾은 사진만: 기기 안 Gemini Nano에 사진과 줄 결과를 주고 약 표(JSON 글)를 받는다.
     * Nano가 없는 폰이면 unavailable. 끝나면 사진을 지운다
     */
    @PluginMethod
    fun askNano(call: PluginCall) = background(call) {
        try {
            val model = NanoReader.model()
            val text = model?.let { NanoReader.ask(it, EnvelopeReader.photoFile(context), lastLines ?: JSONArray()) }
            JSObject().put("unavailable", model == null).put("text", text)
        } finally {
            EnvelopeReader.photoFile(context).delete()
            lastLines = null
        }
    }

    /** 읽기가 끝났으면 사진을 지운다 */
    @PluginMethod
    fun dropPhoto(call: PluginCall) {
        EnvelopeReader.photoFile(context).delete()
        lastLines = null
        call.resolve()
    }

    private fun camera(call: PluginCall) {
        val intent = if (call.getString("source") == "gallery") {
            Intent(Intent.ACTION_GET_CONTENT).setType("image/*").addCategory(Intent.CATEGORY_OPENABLE)
        } else {
            val file = EnvelopeReader.photoFile(context).apply { delete() }
            val uri = FileProvider.getUriForFile(context, context.packageName + ".fileprovider", file)
            Intent(MediaStore.ACTION_IMAGE_CAPTURE)
                .putExtra(MediaStore.EXTRA_OUTPUT, uri)
                .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        try {
            startActivityForResult(call, intent, "photoDone")
        } catch (e: ActivityNotFoundException) {
            call.reject("카메라를 열 수 없어요", "OCR_NO_CAMERA")
        }
    }

    @ActivityCallback
    private fun photoDone(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        if (result.resultCode != Activity.RESULT_OK) {
            EnvelopeReader.photoFile(context).delete()
            call.resolve(JSObject().put("cancelled", true).put("lines", JSArray()))
            return
        }
        // 예전 카메라는 앱 캐시 사진 파일에 바로 쓴다(그대로 읽음), 갤러리는 고른 사진을 캐시로 옮겨 읽는다
        val uri = result.data?.data ?: Uri.fromFile(EnvelopeReader.photoFile(context))
        readKept(call, uri)
    }

    /** 알림·정확한 알람 권한 상태 */
    @PluginMethod
    fun alarmStatus(call: PluginCall) {
        val nm = context.getSystemService(NotificationManager::class.java)
        val am = context.getSystemService(AlarmManager::class.java)
        val pm = context.getSystemService(PowerManager::class.java)
        call.resolve(
            JSObject()
                .put("notifications", nm.areNotificationsEnabled())
                .put("exactAlarm", am.canScheduleExactAlarms())
                // 배터리 제한에서 빠졌는지(빠져야 절전 중에도 제시간에). 이 값이 있으면 화면은 X5 새 항목을 보인다
                .put("battery", pm.isIgnoringBatteryOptimizations(context.packageName))
                // K-04: 전체 화면 알람 권한(안드로이드 14+). 꺼져 있으면 '알람'을 골라도 보통 알림으로만 뜬다
                .put("fullScreen", nm.canUseFullScreenIntent())
        )
    }

    /** O03v '다음 약 알림': 때(at)와 이 폰에 실제로 걸렸는지(scheduled). 울릴 약이 없으면 at = null */
    @PluginMethod
    fun nextAlarm(call: PluginCall) = background(call) { nextAlarm() }

    private fun nextAlarm(): JSObject {
        val next = AlarmState.next(context, local)
        return JSObject()
            .put("at", next?.let { Convert.millisToIso(it.at) } ?: JSONObject.NULL)
            .put("scheduled", next?.scheduled ?: false)
    }

    /**
     * [옮기기 마치기]. step: arm = 이 폰에 알람을 걸고 걸렸는지 돌려줌 / off = 서버가 거절해 거둠 /
     * done = 서버가 마쳤다고 함(뒤따르는 받기가 실패해도 이 폰에서 울리게 바로 적는다)
     */
    @PluginMethod
    fun moveArm(call: PluginCall) = background(call) {
        when (call.getString("step")) {
            "arm" -> AlarmScheduler.takeOver(context)
            "done" -> MoveState.note(local, false)
            else -> {
                MoveState.arm(local, false)
                AlarmScheduler.reschedule(context)
            }
        }
        nextAlarm()
    }

    /**
     * 권한 요청: notifications(시스템 물음) / exactAlarm(설정 화면 열기, SC12) / battery / fullScreen.
     * D-695-03: 답을 기다렸다가 끝낸다 — 전에는 바로 끝내서 화면이 이어서 정확한 시간 설정 화면을 알림 허락 창보다 먼저 열고,
     * 답하기 전의 상태('꺼짐')를 읽었다. 이미 켜져 있으면 창을 열지 않고 바로 끝낸다.
     * settings = true([켜기]를 누른 자리): 두 번 거절해 허락 창이 더는 뜨지 않으면 폰 설정의 다나 알림 화면을 연다(AT-WDR-O03vx-01).
     */
    @PluginMethod
    fun requestAlarmPermission(call: PluginCall) {
        val nm = context.getSystemService(NotificationManager::class.java)
        val am = context.getSystemService(AlarmManager::class.java)
        val intent = when (call.getString("kind")) {
            "notifications" -> {
                if (nm.areNotificationsEnabled()) {
                    call.resolve()
                } else {
                    call.data.put(COULD_ASK, activity.shouldShowRequestPermissionRationale(PermissionRules.NOTIFY))
                    requestPermissionForAlias("notifications", call, "permissionDone")
                }
                return
            }
            "exactAlarm" ->
                if (am.canScheduleExactAlarms()) {
                    null
                } else {
                    // 앱을 적어 주지 않으면 전체 앱 목록이 열린다
                    Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:${context.packageName}"))
                }
            // 배터리 제한 목록 화면을 연다(사용자가 다나를 '제한 없음'으로). 바로 빼 달라는 권한은 쓰지 않는다
            "battery" -> Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
            // K-04: 전체 화면 알람 허락 화면(이 앱 자리로 바로)
            "fullScreen" ->
                Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:${context.packageName}"))
            else -> null
        }
        if (intent == null) return call.resolve()
        openSettings(call, intent)
    }

    private fun openSettings(call: PluginCall, intent: Intent) {
        try {
            // 설정 화면에서 돌아오면 끝낸다(화면이 그 뒤 상태를 읽는다)
            startActivityForResult(call, intent, "settingsDone")
        } catch (e: ActivityNotFoundException) {
            call.resolve()
        }
    }

    @PermissionCallback
    private fun permissionDone(call: PluginCall) {
        val blocked = PermissionRules.blocked(
            on = context.getSystemService(NotificationManager::class.java).areNotificationsEnabled(),
            before = call.data.optBoolean(COULD_ASK),
            after = activity.shouldShowRequestPermissionRationale(PermissionRules.NOTIFY)
        )
        if (!blocked || call.getBoolean("settings") != true) return call.resolve()
        openSettings(
            call,
            Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
        )
    }

    @ActivityCallback
    private fun settingsDone(call: PluginCall?, result: ActivityResult) {
        call?.resolve()
    }

    /**
     * 폰 DB 읽기 · 쓰기. 이 폰의 사람을 아직 모르면(가입 · 옮기기 직후) 걸어 둔 받기가 끝난 뒤에 한다 —
     * 받기 전에는 읽을 것이 없고, 쓰는 줄에 사람 · 폰 번호를 채울 수 없다
     */
    private fun onPhone(call: PluginCall, work: () -> JSObject) = background(call, lane(call)) {
        if (local.metaGet(LocalStore.META_ME) == null) net.submit(Runnable {}).get()
        work()
    }

    private fun lane(call: PluginCall): Executor = if (call.getBoolean("first", false) == true) alarm else io

    private fun background(call: PluginCall, on: Executor = io, work: () -> JSObject) {
        on.execute {
            runCatching(work)
                .onSuccess { call.resolve(it) }
                .onFailure {
                    if (it is EnvelopeReader.ModelNotReady) {
                        call.reject(it.message, "OCR_MODEL_DOWNLOADING")
                    } else {
                        call.reject(it.message ?: "실패")
                    }
                }
        }
    }

    private companion object {
        const val KAKAOTALK = "com.kakao.talk"

        /** 허락 창을 부르기 직전의 '다시 물어도 되는지'(permissionDone이 견준다) */
        const val COULD_ASK = "couldAsk"

        val ALARM_TABLES = setOf(
            "dose_schedule",
            "schedule_item",
            "medication",
            "med_bundle",
            // 알림 쉬기 · 그만 쉬기: 빠지면 앱을 다시 열 때까지 쉬는 약이 울리거나 다시 먹는 약이 안 울린다
            "med_pause",
            "med_pause_time",
            "life_time",
            "busy_window",
            "person",
            "device_setting",
            "person_setting",
            "symptom_record",
            "visit"
        )
    }
}
