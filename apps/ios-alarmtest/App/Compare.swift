import AlarmKit
import AppIntents
import SwiftUI
import UserNotifications

/// 세 방식 비교: 이틀 동안 차례로 돌아가며 건다. 울린 때는 아이폰이 앱에 알려 주지 않으므로
/// 알람은 단추를 누른 때(실제 울림은 이보다 이르다), 알림은 아이폰이 적은 도착 때를 남긴다.
/// 안 울렸거나 늦은 것은 사람이 '늦었어요 · 안 울렸어요'로 적는다
struct Trial: Codable, Identifiable {
    enum Way: String, Codable, CaseIterable {
        case alarm = "알람만"
        case notice = "5초 앞 알림 + 알람"
        case spare = "알람 + 3분 뒤 예비"
    }

    var id: UUID
    var way: Way
    var at: Date
    var spare: UUID?
    var pressed: Date?
    var spareUsed = false
    var noticeAt: Date?
    var word: String?
}

enum Trials {
    private static let lock = NSLock()
    private static let key = "trials"

    static func all() -> [Trial] {
        lock.withLock { read() }
    }

    static func edit(_ work: (inout [Trial]) -> Void) {
        lock.withLock {
            var list = read()
            work(&list)
            UserDefaults.standard.set(try? JSONEncoder().encode(list), forKey: key)
        }
    }

    private static func read() -> [Trial] {
        UserDefaults.standard.data(forKey: key).flatMap { try? JSONDecoder().decode([Trial].self, from: $0) } ?? []
    }

    /// 아침 8시 ~ 밤 10시의 매 정각, 이틀치. 세 방식이 돌아가며 온다
    static func slots(from now: Date, calendar: Calendar = .current) -> [(Trial.Way, Date)] {
        let first = calendar.nextDate(after: now, matching: DateComponents(minute: 0, second: 0), matchingPolicy: .nextTime) ?? now
        return (0 ..< 48).map { first.addingTimeInterval(Double($0) * 3600) }
            .filter { (8 ... 22).contains(calendar.component(.hour, from: $0)) }
            .enumerated().map { (Trial.Way.allCases[$0.offset % 3], $0.element) }
    }

    static func start(_ slots: [(Trial.Way, Date)]) async throws {
        guard try await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) else {
            throw Refused()
        }
        for (way, at) in slots {
            var trial = Trial(id: UUID(), way: way, at: at)
            try await ring(trial.id, at: at, trial: trial.id)
            if way == .spare {
                let id = UUID()
                try await ring(id, at: at.addingTimeInterval(180), trial: trial.id)
                trial.spare = id
            }
            if way == .notice {
                let content = UNMutableNotificationContent()
                content.title = "약 시간이에요"
                content.sound = .default
                let part = Calendar.current.dateComponents(
                    [.year, .month, .day, .hour, .minute, .second], from: at.addingTimeInterval(-5)
                )
                try await UNUserNotificationCenter.current().add(UNNotificationRequest(
                    identifier: trial.id.uuidString, content: content,
                    trigger: UNCalendarNotificationTrigger(dateMatching: part, repeats: false)
                ))
            }
            edit { $0.append(trial) }
        }
    }

    private static func ring(_ id: UUID, at: Date, trial: UUID) async throws {
        let alert = AlarmPresentation.Alert(
            title: "약 시간이에요",
            secondaryButton: AlarmButton(text: "먹었어요", textColor: .white, systemImageName: "checkmark"),
            secondaryButtonBehavior: .custom
        )
        _ = try await AlarmManager.shared.schedule(id: id, configuration: .alarm(
            schedule: .fixed(at),
            attributes: AlarmAttributes<DoseMetadata>(
                presentation: AlarmPresentation(alert: alert), metadata: DoseMetadata(), tintColor: .orange
            ),
            stopIntent: PressIntent(alarm: id.uuidString, trial: trial.uuidString),
            secondaryIntent: PressIntent(alarm: id.uuidString, trial: trial.uuidString)
        ))
    }

    static func pressed(_ alarm: UUID, _ trial: UUID) {
        try? AlarmManager.shared.stop(id: alarm)
        edit { list in
            guard let i = list.firstIndex(where: { $0.id == trial }), list[i].pressed == nil else { return }
            list[i].pressed = .now
            list[i].spareUsed = list[i].spare == alarm
            if let spare = list[i].spare, spare != alarm { try? AlarmManager.shared.cancel(id: spare) }
        }
    }

    /// 알림 센터에 남은 알림에서 도착 때를 옮겨 적는다
    static func collect() async {
        let came = await UNUserNotificationCenter.current().deliveredNotifications()
        edit { list in
            for note in came {
                if let i = list.firstIndex(where: { $0.id.uuidString == note.request.identifier }) { list[i].noticeAt = note.date }
            }
        }
    }

    static func stop() {
        for trial in all() where trial.at > .now {
            try? AlarmManager.shared.cancel(id: trial.id)
            if let spare = trial.spare { try? AlarmManager.shared.cancel(id: spare) }
            UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [trial.id.uuidString])
        }
        edit { $0.removeAll { $0.at > .now } }
    }

    struct Refused: LocalizedError { var errorDescription: String? { "알림을 허락해 주세요" } }
}

/// 끄기와 먹었어요 모두 누른 때를 적는다
struct PressIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "누른 때 적기"
    static let isDiscoverable = false
    static let authenticationPolicy: IntentAuthenticationPolicy = .alwaysAllowed

    @Parameter(title: "알람") var alarm: String
    @Parameter(title: "시험") var trial: String

    init() {}
    init(alarm: String, trial: String) {
        self.alarm = alarm
        self.trial = trial
    }

    func perform() async throws -> some IntentResult {
        if let alarm = UUID(uuidString: alarm), let trial = UUID(uuidString: trial) { Trials.pressed(alarm, trial) }
        return .result()
    }
}

struct CompareView: View {
    @Environment(\.scenePhase) private var phase
    @State private var list: [Trial] = []
    @State private var line = ""

    var body: some View {
        NavigationStack {
            List {
                Section {
                    Button("이틀 비교 시험 걸기") { start(Trials.slots(from: .now)) }.disabled(list.contains { $0.at > .now })
                    Button("남은 것 거두기", role: .destructive) {
                        Trials.stop()
                        list = Trials.all()
                    }
                    ShareLink("기록 내보내기", item: csv)
                    if !line.isEmpty { Text(line).accessibilityIdentifier("compareLine") }
                } footer: {
                    Text("울리면 되도록 바로 눌러 주세요. 늦게 울렸거나 안 울렸으면 줄을 눌러 적어 주세요.")
                }
                ForEach(list.sorted { $0.at < $1.at }) { trial in
                    Menu {
                        ForEach(["제시간", "늦었어요", "안 울렸어요"], id: \.self) { word in
                            Button(word) {
                                Trials.edit { all in
                                    if let i = all.firstIndex(where: { $0.id == trial.id }) { all[i].word = word }
                                }
                                list = Trials.all()
                            }
                        }
                    } label: { row(trial) }
                }
            }
            .navigationTitle("세 방식 비교")
        }
        .task(id: phase) {
            await Trials.collect()
            list = Trials.all()
        }
    }

    private func row(_ trial: Trial) -> some View {
        VStack(alignment: .leading) {
            Text(trial.at.formatted(date: .numeric, time: .shortened) + " · " + trial.way.rawValue)
            Text(result(trial)).font(.footnote).foregroundStyle(.secondary)
        }
    }

    private func result(_ trial: Trial) -> String {
        [
            trial.pressed.map { "누름 \(late($0, trial.at))" }, trial.spareUsed ? "예비로 끔" : nil,
            trial.noticeAt.map { "알림 \(late($0, trial.at))" }, trial.word
        ].compactMap(\.self).joined(separator: " · ")
    }

    private func late(_ got: Date, _ at: Date) -> String { String(format: "%+.0f초", got.timeIntervalSince(at)) }

    private var csv: String {
        (["예정,방식,누름(초),알림(초),예비로 끔,적은 말"] + list.map { t in
            [
                t.at.ISO8601Format(), t.way.rawValue, t.pressed.map { late($0, t.at) } ?? "",
                t.noticeAt.map { late($0, t.at) } ?? "", t.spareUsed ? "예" : "", t.word ?? ""
            ].joined(separator: ",")
        }).joined(separator: "\n")
    }

    private func start(_ slots: [(Trial.Way, Date)]) {
        Task { @MainActor in
            do {
                guard try await AlarmManager.shared.requestAuthorization() == .authorized else { throw Trials.Refused() }
                try await Trials.start(slots)
                line = "\(slots.count)번 걸었어요"
            } catch { line = "오류: \(error.localizedDescription)" }
            list = Trials.all()
        }
    }
}
