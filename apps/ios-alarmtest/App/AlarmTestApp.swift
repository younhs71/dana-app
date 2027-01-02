import AlarmKit
import AppIntents
import SwiftUI

/// 알람 시험 앱(IOS-ALM-01): 걸기 · 세기 · 지우기와, 실제 아이폰에서 이틀 동안 세 방식을 견주는 비교 시험(Compare.swift, 계획서 9장).
@main
struct AlarmTestApp: App {
    var body: some Scene {
        WindowGroup {
            TabView {
                AlarmTestView().tabItem { Label("걸기", systemImage: "alarm") }
                CompareView().tabItem { Label("비교", systemImage: "list.bullet") }
            }
        }
    }
}

struct DoseMetadata: AlarmMetadata {}

/// 알람 화면의 '먹었어요'. 보조 단추는 저절로 멈추지 않아 여기서 멈춘다(다나 앱의 TookIntent와 같게)
struct TookIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "먹었어요"
    static let isDiscoverable = false
    static let authenticationPolicy: IntentAuthenticationPolicy = .alwaysAllowed

    @Parameter(title: "알람") var alarm: String

    init() {}
    init(alarm: String) { self.alarm = alarm }

    func perform() async throws -> some IntentResult {
        if let id = UUID(uuidString: alarm) { try AlarmManager.shared.stop(id: id) }
        return .result()
    }
}

enum Alarms {
    static let manager = AlarmManager.shared

    static func add(at date: Date) async throws {
        let alert = AlarmPresentation.Alert(
            title: "점심 약 드실 시간이에요",
            secondaryButton: AlarmButton(text: "먹었어요", textColor: .white, systemImageName: "checkmark"),
            secondaryButtonBehavior: .custom
        )
        let attributes = AlarmAttributes<DoseMetadata>(
            presentation: AlarmPresentation(alert: alert), metadata: DoseMetadata(), tintColor: .orange
        )
        let id = UUID()
        _ = try await manager.schedule(
            id: id,
            configuration: .alarm(
                schedule: .fixed(date), attributes: attributes, secondaryIntent: TookIntent(alarm: id.uuidString)
            )
        )
    }
}

struct AlarmTestView: View {
    @State private var line = "아직 걸지 않았어요"
    /// 지운 바로 뒤에 읽은 개수. 한 번은 지운 뒤에도 28개로 남아(12/31 두 번째 실행) 따로 남긴다
    @State private var rightAfter = ""

    var body: some View {
        VStack(spacing: 20) {
            Text("다나 알람 시험").font(.title.bold())
            Text(line).accessibilityIdentifier("line")
            Text(rightAfter).font(.footnote).accessibilityIdentifier("rightAfter")
            Button("허락 받기") {
                run { "허락 \(try await Alarms.manager.requestAuthorization() == .authorized ? "받음" : "못 받음")" }
            }
            // 7일 × 하루 4번. 다나가 걸어 둘 만큼
            Button("7일치 걸기") {
                run {
                    for n in 1 ... 28 { try await Alarms.add(at: .now.addingTimeInterval(Double(n) * 6 * 3600)) }
                    return try count()
                }
            }
            Button("1분 뒤 걸기") {
                run {
                    try await Alarms.add(at: .now.addingTimeInterval(60))
                    return try count()
                }
            }
            Button("모두 지우기") {
                run {
                    // 울리는 중인 알람은 멈추기로. 시뮬레이터에서는 확인하지 못했다(실제 아이폰에서 볼 것)
                    for alarm in try Alarms.manager.alarms {
                        if alarm.state == .alerting { try Alarms.manager.stop(id: alarm.id) } else { try Alarms.manager.cancel(id: alarm.id) }
                    }
                    let from = Date()
                    rightAfter = "지운 바로 뒤 목록 \(try Alarms.manager.alarms.count)개"
                    while try !Alarms.manager.alarms.isEmpty, Date().timeIntervalSince(from) < 20 {
                        try await Task.sleep(for: .milliseconds(200))
                    }
                    rightAfter += String(format: " · %.1f초 뒤 빔", Date().timeIntervalSince(from))
                    return try count()
                }
            }
        }
        .buttonStyle(.borderedProminent)
        .tint(.orange)
        .padding()
    }

    private func count() throws -> String { "걸린 알람 \(try Alarms.manager.alarms.count)개" }

    private func run(_ work: @escaping () async throws -> String) {
        Task { @MainActor in
            do { line = try await work() } catch { line = "오류: \(error)" }
        }
    }
}
