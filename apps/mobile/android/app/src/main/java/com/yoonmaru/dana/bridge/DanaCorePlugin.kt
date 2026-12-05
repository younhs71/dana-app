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
import androidx.activity.result.ActivityResult
import androidx.core.app.ActivityCompat
import androidx.core.content.FileProvider
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import com.yoonmaru.dana.BuildConfig
import com.yoonmaru.dana.DeepLink
import com.yoonmaru.dana.db.DanaDb
import com.yoonmaru.dana.dose.AlarmScheduler
import com.yoonmaru.dana.dose.DoseActions
import com.yoonmaru.dana.dose.DoseRepo
import com.yoonmaru.dana.net.NativeHttp
import com.yoonmaru.dana.ocr.EnvelopeReader
import com.yoonmaru.dana.sync.Convert
import com.yoonmaru.dana.sync.LocalStore
import com.yoonmaru.dana.sync.SyncEngine
import com.yoonmaru.dana.update.WebUpdater
import java.time.LocalDate
import java.util.Locale
import java.util.concurrent.Executors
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
        )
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
        val can = context.getSystemService(BiometricManager::class.java)?.canAuthenticate(auth)
        if (can != BiometricManager.BIOMETRIC_SUCCESS) {
            call.resolve(JSObject().put("ok", false).put("reason", "none"))
            return
        }
        val prompt = BiometricPrompt.Builder(act)
            .setTitle("다나 잠금 풀기")
            .setSubtitle("지문 또는 폰 화면 잠금(패턴·PIN)")
            .setAllowedAuthenticators(auth)
            .build()
        act.runOnUiThread {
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

    /** L4: 약봉투 사진 → 글 줄(폰 안에서만). source: camera(기본) · gallery. 취소하면 cancelled */
    @PluginMethod
    fun readPhoto(call: PluginCall) {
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
        val uri = result.data?.data
            ?: FileProvider.getUriForFile(
                context,
                context.packageName + ".fileprovider",
                EnvelopeReader.photoFile(context)
            )
        background(call) {
            val lines = EnvelopeReader.read(context, uri)
            JSObject().put("cancelled", false).put("lines", JSArray(lines.toString()))
        }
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
