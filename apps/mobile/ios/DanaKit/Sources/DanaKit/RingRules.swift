import Foundation

/// 약 알람 규칙(순수 계산). 판단은 안드로이드 dose/AlarmRules.kt와 같은 시험 표를 쓴다.
/// 아이폰은 울리는 순간 앱이 돌지 않아 '이미 답했나'를 그때 볼 수 없다 → 답에 따라 미리 걸고, 답하면 거둔다.
public enum RingRules {
    /// 알람 하나. 아무도 끄지 않으면 계속 울린다
    public struct Alarm: Equatable, Sendable {
        /// 내용(때 · 회차 · 글 · 소리)에서 만든 번호. 내용이 같으면 번호도 같아, 바뀐 것만 다시 건다
        public let id: UUID
        public let at: Int64
        public let title: String
        /// '먹었어요'를 누르면 적을 회차. 비면 단추는 '다나 열기'
        public let doses: [String]
        public let sound: RingSound
    }

    /// 보통 알림 하나
    public struct Note: Equatable, Sendable {
        public let id: String
        public let at: Int64
        public let title: String
        public let text: String
        /// 단추(먹었어요 · 조금 있다가)로 적을 회차. 비면 단추 없음
        public let doses: [String]
        /// nil = 소리 없이
        public let sound: RingSound?
        /// 누르면 열 곳(화면 app/openTarget.ts)
        public let open: String
    }

    public struct Plan: Equatable, Sendable {
        /// 지났지만 아직 답이 없는 것도 든다: 울리는 중인 것을 끄지 않고, 답하면 빠져서 멈춘다
        public var alarms: [Alarm] = []
        public var notes: [Note] = []
        /// 회차 → 본 알람이나 본 알림의 번호. '이 약이 걸렸나'를 답할 때
        var main: [String: String] = [:]
    }

    struct Prefs {
        var pre = false
        var onTime = true
        var again = true
        var preMin = 10
        var againMin = 15
        /// 알람으로 울릴까(아니면 소리 있는 보통 알림)
        var alarm = true
        var sound = RingSound.basic
    }

    /// 아직 끝나지 않은 회차. due = 울릴 때(미뤘으면 미룬 때)
    struct Dose {
        var id: String
        var slot: String?
        var planned: Int64
        var postponed: Int64?
        var quiet: Bool
    }

    /// 더 답할 것이 없는 회차 상태
    static let final: Set<String> = ["taken", "not_taken", "no_record"]

    static func isOpen(_ status: String?) -> Bool { status.map { !final.contains($0) } ?? true }

    /// 알림 단추는 답이 없거나 미룬 회차에만 적는다
    static func buttonMayAnswer(_ status: String?) -> Bool { status == nil || status == "postponed" }

    /// 본 알람 시각. 정각을 끄면 미리 알림 시각이 본 알람(미룬 회차는 미룬 시각 그대로)
    static func mainAt(_ d: Dose, _ p: Prefs) -> Int64 {
        d.postponed ?? (p.onTime ? d.planned : d.planned - Int64(p.preMin) * 60_000)
    }

    /// 알람을 걸 날들. 밤늦은 약의 '한 번 더'는 자정을 넘겨 울린다 → 어제 회차도 본다
    static func days(_ today: LocalDate) -> [LocalDate] { (-1...7).map(today.plus) }

    /// 알림 제목. 때만 쓰고 약 이름은 넣지 않는다(R22)
    static func when(_ slot: String?) -> String {
        switch slot {
        case "before_breakfast": "아침 식전 약"
        case "morning": "아침 약"
        case "lunch": "점심 약"
        case "dinner": "저녁 약"
        case "bedtime": "자기 전 약"
        default: "약"
        }
    }

    private enum Kind { case main, again, pre }

    static func plan(_ doses: [Dose], _ p: Prefs) -> Plan {
        var items: [(at: Int64, kind: Kind, dose: Dose)] = []
        for d in doses {
            items.append((mainAt(d, p), .main, d))
            // 미룬 회차에는 미리 알림도 '한 번 더'도 없다
            if d.postponed != nil { continue }
            if p.again { items.append((d.planned + Int64(p.againMin) * 60_000, .again, d)) }
            if p.pre && p.onTime { items.append((d.planned - Int64(p.preMin) * 60_000, .pre, d)) }
        }
        var out = Plan()
        // 미리 알림과 조용한 회차는 소리가 없어 울리는 것과 따로 묶는다
        for g in groups(items.filter { $0.kind == .pre }) {
            let name = common(g.map { when($0.dose.slot) }) ?? "약"
            out.notes.append(note("pre", g[0].at, "\(p.preMin)분 뒤 \(name) 시간이에요", "", g.map(\.dose.id), [], nil))
        }
        for quiet in [false, true] {
            for g in groups(items.filter { $0.kind != .pre && $0.dose.quiet == quiet }) {
                let at = g[0].at
                var seen: Set<String> = []
                let ids = g.map(\.dose.id).filter { seen.insert($0).inserted }
                let name = common(g.map { when($0.dose.slot) }) ?? "약"
                // 약 시각이 다른 것이 섞이면 한 번 눌러 함께 적지 않는다(먹지 않은 약을 먹었다고 적게 된다)
                let answers = common(g.map(\.dose.planned)) != nil ? ids : []
                let loud = !quiet && p.alarm
                if loud {
                    let title = "\(name) 시간이에요"
                    let key = ["alarm", String(at), title, p.sound.rawValue, ids.joined(separator: ","), String(answers.count)]
                    out.alarms.append(Alarm(id: number(key), at: at, title: title, doses: answers, sound: p.sound))
                }
                let hasMain = g.contains { $0.kind == .main }
                // 알람이 울린 자리에는 소리 없는 알림이 남아, 끄기만 한 뒤에도 적을 수 있다. '한 번 더'에는 또 남기지 않는다
                if !loud || hasMain {
                    let n = note(
                        "dose", at, "여남이: \(name) 시간이에요", "눌러서 대화방에서 확인해요", ids, answers,
                        quiet || loud ? nil : p.sound
                    )
                    out.notes.append(n)
                }
                for i in g where i.kind == .main {
                    out.main[i.dose.id] = loud ? out.alarms.last?.id.uuidString : out.notes.last?.id
                }
            }
        }
        return out
    }

    /// 1분 안에 울릴 것은 하나로: 아이폰은 같은 때 알람이 둘이면 소리가 안 날 수 있다
    private static func groups(_ items: [(at: Int64, kind: Kind, dose: Dose)]) -> [[(at: Int64, kind: Kind, dose: Dose)]] {
        var out: [[(at: Int64, kind: Kind, dose: Dose)]] = []
        for i in items.sorted(by: { ($0.at, $0.dose.id) < ($1.at, $1.dose.id) }) {
            if let first = out.last?.first, i.at - first.at < 60_000 {
                out[out.count - 1].append(i)
            } else {
                out.append([i])
            }
        }
        return out
    }

    private static func common<T: Equatable>(_ all: [T]) -> T? { all.allSatisfy { $0 == all.first } ? all.first : nil }

    static func note(
        _ kind: String, _ at: Int64, _ title: String, _ text: String, _ ids: [String], _ doses: [String],
        _ sound: RingSound?, open: String = "room:me"
    ) -> Note {
        let key = [kind, String(at), title, sound?.rawValue ?? "-", ids.joined(separator: ","), String(doses.count)]
        return Note(
            id: "\(kind).\(number(key).uuidString)", at: at, title: title, text: text, doses: doses, sound: sound, open: open
        )
    }

    private static let space = UUID(uuidString: "3d0f6a52-91c4-5b7e-8a16-c2e94d7b5f03")!
    private static func number(_ key: [String]) -> UUID { UUID(uuidString: Convert.uuid5(space, key.joined(separator: "|")))! }
}

/// 울릴 소리(X5a). 파일은 앱 묶음 안의 dana-<이름>.wav
public enum RingSound: String, CaseIterable, Sendable {
    /// 아이폰 기본 소리
    case basic
    case bell
    case soft

    public var file: String? { self == .basic ? nil : "dana-\(rawValue).wav" }
}

/// 진료 · 약 끝나기 전 폰 알림(dose/CareRules.kt). 병원 · 약 이름은 넣지 않는다(R22)
enum CareRules {
    struct Visit {
        var id: String
        var startsAt: Int64
        var remind: [String]
    }

    struct Ending {
        var bundleId: String
        var endsOn: LocalDate
    }

    struct Note: Equatable {
        var key: String
        var at: Int64
        var title: String
        var text: String
    }

    private static let morning = LocalTime(8, 0)
    /// 아침 약 알람과 겹치지 않게 9시
    private static let endAt = LocalTime(9, 0)

    static func plan(_ visits: [Visit], _ endings: [Ending], zone: TimeZone, now: Int64, knobs: Knobs) -> [Note] {
        let evening = LocalTime(knobs.eveningHour, 0)
        let until = now + Int64(knobs.careHorizonDays) * Clock.dayMs
        var out: [Note] = []
        func add(_ key: String, _ day: LocalDate, _ time: LocalTime, _ title: String, _ text: String) {
            let at = day.millis(at: time, zone: zone)
            if at > now && at <= until { out.append(Note(key: key, at: at, title: title, text: text)) }
        }
        let visitText = "눌러서 보여 줄 한 장을 준비해요"
        for v in visits {
            let day = LocalDate(millis: v.startsAt, zone: zone)
            // X8 알림 고르기: 비면 일주일 전만(전날에도 한 번)
            let remind = v.remind.isEmpty ? ["week"] : v.remind
            if remind.contains("week") { add("visit:\(v.id):week", day.plus(-7), evening, "진료가 일주일 남았어요", visitText) }
            if remind.contains("day") || remind.contains("week") {
                add("visit:\(v.id):day", day.plus(-1), evening, "내일 진료가 있어요", visitText)
            }
            if remind.contains("morning"), day.millis(at: morning, zone: zone) < v.startsAt {
                add("visit:\(v.id):am", day, morning, "오늘 진료가 있어요", visitText)
            }
        }
        let before = knobs.medEndDaysBefore
        for e in endings {
            for (d, title) in [(before, "약이 \(before)일 뒤 떨어져요"), (1, "약이 내일 떨어져요"), (0, "약이 오늘 떨어져요")] {
                add("end:\(e.bundleId):\(e.endsOn):\(d)", e.endsOn.plus(-d), endAt, title, "약을 더 받을지 확인해요")
            }
        }
        return out
    }
}

/// 밤 정리(S8a)를 누구 기록으로 울릴지(dose/NightClose.kt NightRules · 명세 v4.133)
enum NightRules {
    struct Subject: Equatable {
        var person: String
        var guardian: Bool
    }

    /// 챙기는 사람이 있으면 보호자 폰 = 그 사람 기록, 없으면 본인 기록. 보기만 하는 보호자 · 아이 폰 ·
    /// 챙기던 가족이 없어진 보호자 폰은 울리지 않는다(nil). manage = 대신 적기가 켜져 있음
    static func subject(_ me: String, child: Bool, cared: [(person: String, manage: Bool)], wasGuardian: Bool) -> Subject? {
        if child { return nil }
        if !cared.isEmpty { return cared.first(where: \.manage).map { Subject(person: $0.person, guardian: true) } }
        return wasGuardian ? nil : Subject(person: me, guardian: false)
    }

    /// 보호자 폰은 누구 이야기인지 이름을 앞에(약 · 병 이름은 넣지 않는다 R22)
    static func title(_ name: String?) -> String {
        "\(name ?? "") 오늘 정리할 시간이에요".trimmingCharacters(in: .whitespaces)
    }

    /// 먹었어요 · 안 먹었어요로 적지 않은 회차
    static func blank(_ status: String?) -> Bool { status != "taken" && status != "not_taken" }

    /// 보호자 폰이 셀 약인가. [now]에 아직 안 온 시각과 등록 전 시각은 빠진 것이 아니다
    static func missing(_ status: String?, at: Int64, beforeMade: Bool, now: Int64) -> Bool {
        blank(status) && at <= now && !(status == nil && beforeMade)
    }
}
