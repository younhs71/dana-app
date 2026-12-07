package com.yoonmaru.dana.bridge

import android.Manifest
import android.app.Activity
import android.app.AlarmManager
import android.app.NotificationManager
import android.content.ActivityNotFoundException
import android.content.Intent
import android.hardware.biometrics.BiometricManager
import android.hardware.biometrics.BiometricPrompt
import android.os.CancellationSignal
import android.os.PowerManager
import android.provider.MediaStore
import android.provider.Settings
import android.speech.tts.TextToSpeech
import android.net.Uri
import androidx.activity.result.ActivityResult
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.IntentSenderRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.app.ActivityCompat
import androidx.core.content.FileProvider
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.android.gms.common.moduleinstall.ModuleInstall
import com.google.mlkit.vision.documentscanner.GmsDocumentScanner
import com.google.mlkit.vision.documentscanner.GmsDocumentScannerOptions
import com.google.mlkit.vision.documentscanner.GmsDocumentScanning
import com.google.mlkit.vision.documentscanner.GmsDocumentScanningResult
import com.yoonmaru.dana.BuildConfig
import com.yoonmaru.dana.DeepLink
import com.yoonmaru.dana.LocalPrefs
import com.yoonmaru.dana.MainActivity
import com.yoonmaru.dana.db.DanaDb
import com.yoonmaru.dana.dose.AlarmScheduler
import com.yoonmaru.dana.dose.DoseActions
import com.yoonmaru.dana.dose.DoseNotifier
import com.yoonmaru.dana.dose.DoseRepo
import com.yoonmaru.dana.net.NativeHttp
import com.yoonmaru.dana.ocr.EnvelopeReader
import com.yoonmaru.dana.ocr.NanoReader
import com.yoonmaru.dana.sync.Convert
import com.yoonmaru.dana.sync.LocalStore
import com.yoonmaru.dana.sync.SyncEngine
import com.yoonmaru.dana.update.UpdateFlag
import com.yoonmaru.dana.update.WebUpdater
import java.time.LocalDate
import java.util.Locale
import java.util.concurrent.Executors
import org.json.JSONArray
import org.json.JSONObject

/**
 * 폰 기능 플러그인. 화면 쪽: apps/mobile/web/src/bridge/core.ts
 * 1판: 판 정보, 기기 토큰, 화면 확정
 * 2판: 폰 DB 읽기·쓰기(dbSelect·dbWrite), 동기화, 오늘 회차·복용 결과, 알림·정확한 알람 권한
 */
@CapacitorPlugin(name = "DanaCore")
class DanaCorePlugin : Plugin() {
    private val io = Executors.newSingleThreadExecutor()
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
                .put("update", true)
                .put("updateState", true)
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

    /** FR-PLT-009 앱 추천하기: 정해진 글을 폰 공유 창으로(받는 앱은 사람이 고름) */
    @PluginMethod
    fun shareText(call: PluginCall) {
        val text = call.getString("text")?.take(1_000) ?: return call.reject("text 필요")
        val send = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_TEXT, text)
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
    fun checkUpdate(call: PluginCall) = background(call) {
        val r = http.getPublic("/v1/app/version")
        UpdateFlag.fromVersion(r.status, r.body)
        // D-107: 426은 연결 문제가 아니라 업데이트가 필요하다는 뜻 — 화면이 X14a로
        if (r.status == 426) return@background JSObject().put("updateRequired", true)
        require(r.status == 200) { "연결 안 됨" }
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

    /** 폰 DB 읽기. 표·열은 정해진 것만, SQL은 받지 않는다 */
    @PluginMethod
    fun dbSelect(call: PluginCall) = background(call) {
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
    fun dbWrite(call: PluginCall) = background(call) {
        val table = call.getString("table") ?: error("table")
        val row = JSONObject((call.getObject("row") ?: error("row")).toString())
        // 폰 설정은 이 폰 것만: 화면은 폰 번호를 모르므로 여기서 채운다
        if (table == "device_setting" && !row.has("device_id")) {
            row.put("device_id", local.metaGet(LocalStore.META_DEVICE) ?: error("device"))
        }
        LocalStore(local).write(table, row, call.getBoolean("delete", false) ?: false)
        // 쓰기는 이미 끝났다. 알람 다시 걸기가 실패해도 쓰기를 실패로 돌려주지 않는다(다음 실행 때 다시 건다)
        if (table in ALARM_TABLES) runCatching { AlarmScheduler.reschedule(context) }
        io.execute { runCatching { SyncEngine(local, http).runOnce() } }
        JSObject().put("id", row.optString("id"))
    }

    /** 보내기·받기 한 바퀴. 받은 것에 일정이 있으면 알람도 다시 */
    @PluginMethod
    fun syncNow(call: PluginCall) = background(call) {
        val ok = SyncEngine(local, http).runOnce()
        runCatching { AlarmScheduler.reschedule(context) }
        JSObject().put("ok", ok)
    }

    /** 그날 회차(계산값)와 기록 상태. date 없으면 오늘 */
    @PluginMethod
    fun doses(call: PluginCall) = background(call) {
        val repo = DoseRepo(local)
        val me = repo.me ?: return@background JSObject().put("doses", JSArray())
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
    fun doseAnswer(call: PluginCall) = background(call) {
        val occ = call.getString("occurrenceId") ?: error("occurrenceId")
        val person = call.getString("personId")
        when (call.getString("answer")) {
            "taken" -> DoseActions.taken(
                context,
                occ,
                call.getString("takenAt")?.let(Convert::isoToMillis) ?: System.currentTimeMillis(),
                person
            )
            "not_taken" -> DoseActions.notTaken(context, occ, person)
            "later" -> DoseActions.postpone(context, occ, (call.getInt("minutes", 10) ?: 10).toLong(), person)
            else -> error("answer")
        }
        io.execute { runCatching { SyncEngine(local, http).runOnce() } }
        JSObject().put("ok", true)
    }

    /** L3: 초대 링크로 열렸으면 그 토큰(한 번만) */
    @PluginMethod
    fun pendingLink(call: PluginCall) {
        call.resolve(JSObject().put("token", DeepLink.consume()))
    }

    // 문서 스캐너(Google Play 서비스, 기기 안): 종이 테두리를 찾아 자르고 펴서 돌려준다. 카메라 권한 필요 없음
    private var scanLauncher: ActivityResultLauncher<IntentSenderRequest>? = null
    private var scanCall: PluginCall? = null

    // 마지막으로 읽은 사진의 줄 결과: 약 이름을 못 찾으면 화면이 askNano로 한 번 더 읽게 한다
    private var lastLines: JSONArray? = null

    override fun load() {
        // 스캐너 결과 받기는 화면이 뜨기 전(onCreate 중)에만 등록할 수 있다
        // (늦게 불리면 등록이 실패한다 → 스캐너 없이 예전 카메라로. 앱이 멈추지 않게)
        scanLauncher = runCatching {
            activity.registerForActivityResult(ActivityResultContracts.StartIntentSenderForResult()) { scanDone(it) }
        }.getOrNull()
        // 지난번에 남은 사진이 있으면 지운다(사진은 읽고 판단이 끝날 때까지만 앱 안 캐시에 둔다)
        EnvelopeReader.photoFile(context).delete()
        // 스캐너 모듈을 미리 받아 둔다(와이파이·쉬는 때 Play 서비스가 백그라운드로). 처음 찍을 때 기다리지 않게
        runCatching { ModuleInstall.getClient(context).deferredInstall(scanner()) }
    }

    private fun scanner(): GmsDocumentScanner = GmsDocumentScanning.getClient(
        GmsDocumentScannerOptions.Builder()
            .setScannerMode(GmsDocumentScannerOptions.SCANNER_MODE_FULL)
            .setGalleryImportAllowed(false)
            .setPageLimit(1)
            .setResultFormats(GmsDocumentScannerOptions.RESULT_FORMAT_JPEG)
            .build()
    )

    /**
     * L4: 약봉투 사진 → 글 줄(폰 안에서만). source: camera(기본) · gallery. 취소하면 cancelled.
     * camera는 문서 스캐너로 찍는다(scanner:false면 예전 카메라). 스캐너를 못 열면 예전 카메라로.
     * 사진은 화면이 dropPhoto·askNano를 부를 때까지 앱 안 캐시에 둔다(다음 readPhoto·앱 켤 때도 지움)
     */
    @PluginMethod
    fun readPhoto(call: PluginCall) {
        EnvelopeReader.photoFile(context).delete()
        lastLines = null
        val launcher = scanLauncher
        if (call.getString("source") != "gallery" && call.getBoolean("scanner", true) == true && launcher != null) {
            scanner().getStartScanIntent(activity)
                .addOnSuccessListener { sender ->
                    scanCall = call
                    launcher.launch(IntentSenderRequest.Builder(sender).build())
                }
                .addOnFailureListener { camera(call) }
            return
        }
        camera(call)
    }

    private fun scanDone(result: ActivityResult) {
        val call = scanCall ?: return
        scanCall = null
        val uri = result.data?.let { GmsDocumentScanningResult.fromActivityResultIntent(it) }
            ?.pages?.firstOrNull()?.imageUri
        if (result.resultCode != Activity.RESULT_OK || uri == null) {
            call.resolve(JSObject().put("cancelled", true).put("lines", JSArray()))
            return
        }
        readKept(call, uri, scanned = true)
    }

    /** 고른·찍은 사진을 앱 안 캐시로 옮겨 읽는다(Nano로 한 번 더 읽을 때까지 남겨 둠) */
    private fun readKept(call: PluginCall, uri: Uri, scanned: Boolean) = background(call) {
        val file = EnvelopeReader.photoFile(context)
        if (uri.path != file.path) {
            context.contentResolver.openInputStream(uri)!!.use { i -> file.outputStream().use { i.copyTo(it) } }
        }
        val lines = EnvelopeReader.read(context, Uri.fromFile(file), keepPhoto = true)
        lastLines = lines
        JSObject().put("cancelled", false).put("scanned", scanned).put("lines", JSArray(lines.toString()))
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
        readKept(call, uri, scanned = false)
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
        )
    }

    /** 권한 요청: notifications(시스템 물음) / exactAlarm(설정 화면 열기, SC12) */
    @PluginMethod
    fun requestAlarmPermission(call: PluginCall) {
        when (call.getString("kind")) {
            "notifications" -> ActivityCompat.requestPermissions(
                activity,
                arrayOf(Manifest.permission.POST_NOTIFICATIONS),
                REQ_NOTIFICATIONS
            )
            "exactAlarm" -> activity.startActivity(Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM))
            // 배터리 제한 목록 화면을 연다(사용자가 다나를 '제한 없음'으로). 바로 빼 달라는 권한은 쓰지 않는다
            "battery" -> activity.startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
        }
        call.resolve()
    }

    private fun background(call: PluginCall, work: () -> JSObject) {
        io.execute {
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
        val ALARM_TABLES = setOf(
            "dose_schedule",
            "schedule_item",
            "med_bundle",
            "life_time",
            "busy_window",
            "person",
            "device_setting",
            "person_setting",
            "symptom_record"
        )
        const val REQ_NOTIFICATIONS = 7001
    }
}
