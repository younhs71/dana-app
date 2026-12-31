import ActivityKit
import AlarmKit
import AppIntents
import AVFoundation
import BackgroundTasks
import DanaKit
import SwiftUI
import UIKit
import UserNotifications

// IOS-DOS-01 약 알람(AlarmKit) · IOS-DOS-02 알림. 무엇을 언제 걸지는 DanaKit의 Rings가 정하고, 여기는 아이폰에 옮기기만 한다.

struct DoseMetadata: AlarmMetadata {}

/// 알람의 '먹었어요': 앱을 열지 않고 적는다. 폰을 켠 뒤 한 번도 풀지 않았으면 아이폰이 부르지 않는다
struct TookIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "먹었어요"
    static let isDiscoverable = false
    /// 잠긴 채로도 적는다(알림 단추와 같게)
    static let authenticationPolicy: IntentAuthenticationPolicy = .alwaysAllowed

    @Parameter(title: "알람") var alarm: String
    @Parameter(title: "회차") var doses: [String]

    init() {}
    init(alarm: String, doses: [String]) {
        self.alarm = alarm
        self.doses = doses
    }

    func perform() async throws -> some IntentResult {
        PhoneRings.quiet(alarm)
        await PhoneRings.answer(doses, "taken")
        return .result()
    }
}

/// 다른 시각의 약이 겹친 알람: 한 번에 적지 않고 대화방을 연다
struct OpenRoomIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "다나 열기"
    static let isDiscoverable = false
    static let openAppWhenRun = true

    @Parameter(title: "알람") var alarm: String

    init() {}
    init(alarm: String) { self.alarm = alarm }

    func perform() async throws -> some IntentResult {
        PhoneRings.quiet(alarm)
        await DanaPhone.go("room:me")
        return .result()
    }
}

private final class Box<T>: @unchecked Sendable {
    let lock = NSLock()
    var got: Result<T, Error>?
}

final class PhoneRings: NSObject, RingPort, @unchecked Sendable {
    private let center = UNUserNotificationCenter.current()
    private let lock = NSLock()
    /// 거둔 알람. 아이폰의 목록에는 거둔 뒤에도 잠깐 남는다
    private var gone: Set<UUID> = []

    /// 다른 줄에서 끝나는 일을 기다린다. 답이 없으면 실패로 보고 다음에 다시 한다
    private func wait<T>(_ work: @escaping () async throws -> T) throws -> T {
        let box = Box<T>()
        let done = DispatchSemaphore(value: 0)
        Task.detached {
            let got: Result<T, Error>
            do { got = .success(try await work()) } catch { got = .failure(error) }
            box.lock.withLock { box.got = got }
            done.signal()
        }
        guard done.wait(timeout: .now() + 20) == .success, let got = box.lock.withLock({ box.got }) else {
            throw DanaError("아이폰이 답하지 않아요")
        }
        return try got.get()
    }

    func allowed() -> (alarm: Bool, notice: Bool) {
        let notice = (try? wait { await self.center.notificationSettings().authorizationStatus }) == .authorized
        return (AlarmManager.shared.authorizationState == .authorized, notice)
    }

    // MARK: 알람

    func alarms() throws -> Set<UUID> {
        let all = Set(try AlarmManager.shared.alarms.map(\.id))
        return lock.withLock {
            gone.formIntersection(all)
            return all.subtracting(gone)
        }
    }

    func arm(_ alarm: RingRules.Alarm) throws {
        let id = alarm.id
        let answers = !alarm.doses.isEmpty
        // 글은 번역 표를 거치지 않고 그대로 넣는다(표에서 찾는 글은 iOS 업데이트 뒤 빈 채로 뜬 일이 있다)
        let alert = AlarmPresentation.Alert(
            title: LocalizedStringResource(stringLiteral: alarm.title),
            secondaryButton: AlarmButton(
                text: LocalizedStringResource(stringLiteral: answers ? "먹었어요" : "다나 열기"), textColor: .white,
                systemImageName: answers ? "checkmark" : "arrow.up.forward.app"
            ),
            secondaryButtonBehavior: .custom
        )
        let attributes = AlarmAttributes<DoseMetadata>(
            presentation: AlarmPresentation(alert: alert), metadata: DoseMetadata(), tintColor: Color("Launch")
        )
        let sound: AlertConfiguration.AlertSound = alarm.sound.file.map { .named($0) } ?? .default
        let schedule = Alarm.Schedule.fixed(Date(timeIntervalSince1970: Double(alarm.at) / 1000))
        let doses = alarm.doses
        do {
            try wait {
                if answers {
                    _ = try await AlarmManager.shared.schedule(id: id, configuration: .alarm(
                        schedule: schedule, attributes: attributes,
                        secondaryIntent: TookIntent(alarm: id.uuidString, doses: doses), sound: sound
                    ))
                } else {
                    _ = try await AlarmManager.shared.schedule(id: id, configuration: .alarm(
                        schedule: schedule, attributes: attributes,
                        secondaryIntent: OpenRoomIntent(alarm: id.uuidString), sound: sound
                    ))
                }
            }
        } catch AlarmManager.AlarmError.maximumLimitReached {
            throw RingLimit()
        }
        _ = lock.withLock { gone.remove(id) }
    }

    func drop(_ id: UUID) throws {
        let ringing = try AlarmManager.shared.alarms.first { $0.id == id }?.state == .alerting
        if ringing { try AlarmManager.shared.stop(id: id) } else { try AlarmManager.shared.cancel(id: id) }
        _ = lock.withLock { gone.insert(id) }
    }

    /// 울리는 알람을 멈춘다. 보조 단추는 저절로 멈추지 않는다
    static func quiet(_ alarm: String) {
        if let id = UUID(uuidString: alarm) { try? AlarmManager.shared.stop(id: id) }
    }

    // MARK: 알림

    func notes() -> (waiting: Set<String>, shown: Set<String>) {
        let got = try? wait {
            let waiting = await self.center.pendingNotificationRequests().map(\.identifier)
            return (Set(waiting), Set(await self.center.deliveredNotifications().map(\.request.identifier)))
        }
        return got ?? ([], [])
    }

    func post(_ note: RingRules.Note) throws {
        var utc = Calendar(identifier: .gregorian)
        utc.timeZone = .gmt
        var when = utc.dateComponents(
            [.year, .month, .day, .hour, .minute, .second], from: Date(timeIntervalSince1970: Double(note.at) / 1000)
        )
        when.timeZone = .gmt
        try add(note.id, note.title, note.text, note.sound, UNCalendarNotificationTrigger(dateMatching: when, repeats: false)) {
            if !note.doses.isEmpty { $0.categoryIdentifier = Self.dose }
            $0.userInfo = ["doses": note.doses, "open": note.open]
        }
    }

    private func add(
        _ id: String, _ title: String, _ text: String, _ sound: RingSound?, _ trigger: UNNotificationTrigger?,
        _ more: (UNMutableNotificationContent) -> Void
    ) throws {
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = text
        content.sound = sound.map { $0.file.map { UNNotificationSound(named: .init(rawValue: $0)) } ?? .default }
        content.interruptionLevel = sound == nil ? .passive : .active
        more(content)
        let request = UNNotificationRequest(identifier: id, content: content, trigger: trigger)
        try wait { try await self.center.add(request) }
    }

    func remove(notes ids: Set<String>) {
        if ids.isEmpty { return }
        center.removePendingNotificationRequests(withIdentifiers: Array(ids))
        center.removeDeliveredNotifications(withIdentifiers: Array(ids))
    }

    /// 앱을 보고 나갈 때: 본 것으로 치는 알림(밤 정리 · 진료 · 약 끝나기 전 · 서버가 보낸 소식)을 거둔다. 답할 약의 알림은 둔다
    func seen() {
        center.getDeliveredNotifications { [center] all in
            let ids = all.map(\.request).filter {
                $0.trigger is UNPushNotificationTrigger || $0.identifier.hasPrefix("night.") || $0.identifier.hasPrefix("care.")
            }.map(\.identifier)
            center.removeDeliveredNotifications(withIdentifiers: ids)
        }
    }

    /// 알림을 누르면 갈 곳. 서버가 보낸 것은 t로 가른다(push.py). 새 소식은 앱만 연다
    private static func target(_ info: [AnyHashable: Any]) -> String? {
        switch info["t"] as? String {
        case nil: info["open"] as? String ?? "room:me"
        case "club": (info["id"] as? String).map { "club:\($0)" }
        case "notice": "news"
        case "support": "help"
        default: nil
        }
    }

    // MARK: 단추 · 허락

    private static let dose = "dose"

    /// 앱을 켤 때 한 번
    func start() {
        center.delegate = self
        center.setNotificationCategories([
            UNNotificationCategory(
                identifier: Self.dose,
                actions: [
                    UNNotificationAction(identifier: "taken", title: "먹었어요"),
                    UNNotificationAction(identifier: "later", title: "조금 있다가")
                ],
                intentIdentifiers: [], hiddenPreviewsBodyPlaceholder: "다나", options: []
            )
        ])
    }

    /// 단추의 답을 적는다. 서버로는 돌아온 뒤에 이어서 보낸다
    static func answer(_ doses: [String], _ what: String) async {
        let task = await UIApplication.shared.beginBackgroundTask()
        let ok = await withCheckedContinuation { next in
            DanaPhone.shared.calls.ringAnswer(doses, what, written: { next.resume(returning: $0) }) {
                DispatchQueue.main.async { UIApplication.shared.endBackgroundTask(task) }
            }
        }
        if ok { return DanaPhone.tell("danaAnswered") }
        try? DanaPhone.shared.rings.add("dose.fail", "아직 적지 못했어요", "다나를 열어 한 번 더 눌러 주세요", .basic, nil) {
            $0.userInfo = ["open": "room:me"]
        }
    }

    /// 화면의 requestAlarmPermission. [settings] = 전에 거절해 물음이 더 뜨지 않으면 아이폰 설정을 연다
    @MainActor
    func ask(_ kind: String?, settings: Bool) async {
        switch kind {
        case "notifications":
            let before = await center.notificationSettings().authorizationStatus
            _ = try? await center.requestAuthorization(options: [.alert, .sound, .badge])
            if before == .denied && settings { await open(UIApplication.openNotificationSettingsURLString) }
        case "exactAlarm":
            let before = AlarmManager.shared.authorizationState
            if before == .notDetermined { _ = try? await AlarmManager.shared.requestAuthorization() }
            if before == .denied && settings { await open(UIApplication.openSettingsURLString) }
        default:
            return
        }
        await withCheckedContinuation { next in DanaPhone.shared.calls.rearm { next.resume() } }
    }

    @MainActor
    private func open(_ settings: String) async {
        if let url = URL(string: settings) { await UIApplication.shared.open(url) }
    }
}

extension PhoneRings: UNUserNotificationCenterDelegate {
    /// 앱을 보고 있을 때도 띄운다
    func userNotificationCenter(
        _ center: UNUserNotificationCenter, willPresent notification: UNNotification
    ) async -> UNNotificationPresentationOptions { [.banner, .list, .sound] }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
        let info = response.notification.request.content.userInfo
        switch response.actionIdentifier {
        case "taken", "later": await Self.answer(info["doses"] as? [String] ?? [], response.actionIdentifier)
        case UNNotificationDefaultActionIdentifier: if let target = Self.target(info) { await DanaPhone.go(target) }
        default: break
        }
    }
}

/// 앱을 오래 열지 않아도 7일치가 이어지게 아이폰이 가끔 깨워 준다(때는 아이폰이 정한다)
enum Wake {
    private static let id = "com.yoonmaru.dana.refresh"

    static func start() {
        BGTaskScheduler.shared.register(forTaskWithIdentifier: id, using: nil) { task in
            plan()
            let over = Once { task.setTaskCompleted(success: $0) }
            task.expirationHandler = { over(false) }
            DanaPhone.shared.calls.front(first: false) { DanaPhone.shared.calls.rearm { over(true) } }
        }
    }

    static func plan() {
        let next = BGAppRefreshTaskRequest(identifier: id)
        next.earliestBeginDate = .now.addingTimeInterval(6 * 3600)
        try? BGTaskScheduler.shared.submit(next)
    }

    private final class Once: @unchecked Sendable {
        private let lock = NSLock()
        private var work: ((Bool) -> Void)?
        init(_ work: @escaping (Bool) -> Void) { self.work = work }
        func callAsFunction(_ ok: Bool) {
            let once = lock.withLock {
                defer { work = nil }
                return work
            }
            once?(ok)
        }
    }
}

/// X5a에서 소리 들어 보기
@MainActor
enum RingPreview {
    private static var player: AVAudioPlayer?

    static func play(_ sound: String?) {
        player?.stop()
        guard let file = sound.flatMap(RingSound.init)?.file, let url = Bundle.main.url(forResource: file, withExtension: nil)
        else { return }
        // 무음 스위치가 켜져 있어도 사람이 눌렀으니 들려준다
        try? AVAudioSession.sharedInstance().setCategory(.playback, options: .duckOthers)
        player = try? AVAudioPlayer(contentsOf: url)
        player?.play()
        let mine = player
        Task {
            try? await Task.sleep(for: .seconds(6))
            mine?.stop()
        }
    }
}
