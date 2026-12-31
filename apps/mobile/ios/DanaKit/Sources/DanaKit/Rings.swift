import Foundation

/// 아이폰의 알람 · 알림(앱은 AlarmKit · UNUserNotificationCenter, 시험은 MemoryRings).
/// 모두 Rings의 줄에서만 부른다. 기다려도 되고, 못 하면 던진다
public protocol RingPort: AnyObject, Sendable {
    /// 폰의 허락: 알람 · 알림
    func allowed() -> (alarm: Bool, notice: Bool)
    /// 걸려 있거나 울리는 중인 알람
    func alarms() throws -> Set<UUID>
    func arm(_ alarm: RingRules.Alarm) throws
    /// 걸린 것은 거두고 울리는 중이면 멈춘다
    func drop(_ id: UUID) throws
    /// 기다리는 알림 · 이미 떠 있는 알림
    func notes() -> (waiting: Set<String>, shown: Set<String>)
    func post(_ note: RingRules.Note) throws
    func remove(notes ids: Set<String>)
}

/// 폰이 알람을 더 받지 않음(개수 한도). 가까운 것부터 걸므로 나머지는 다음에 건다
public struct RingLimit: Error { public init() {} }

/// 앞으로 7일치를 걸고, 답하거나 바뀐 것만 고친다(dose/AlarmScheduler.kt).
/// 모두 지우고 다시 걸지 않는다: 도중에 앱이 꺼지면 알람이 사라진 채 남고, 자주 다시 걸수록 늦게 울린다.
public final class Rings: @unchecked Sendable {
    /// 아이폰이 앱마다 받아 두는 보통 알림 수
    static let maxNotes = 64
    /// 바뀌면 다시 걸 표 · 폰 설정
    static let tables: Set<String> = [
        "dose_occurrence", "dose_schedule", "schedule_item", "medication", "med_bundle", "med_pause", "med_pause_time",
        "life_time", "busy_window", "visit", "device_setting", "person", "symptom_record", "no_symptom_day",
        "care_link"
    ]
    static let keys: Set<String> = ["ring", "ring_sound", "pre_min", "again_min"]

    private let store: Store
    private let port: RingPort?
    private let queue = DispatchQueue(label: "dana.rings", qos: .userInitiated)
    private let lock = NSLock()
    private var waiting = false
    private var tries = 0

    init(store: Store, port: RingPort?) {
        self.store = store
        self.port = port
    }

    /// 뒤에서 다시 건다. 아직 시작하지 않은 것이 있으면 그것이 이번 바뀜까지 읽는다
    public func soon(after seconds: Double = 0) {
        guard port != nil else { return }
        if seconds == 0 {
            let queued = lock.withLock {
                defer { waiting = true }
                return waiting
            }
            if queued { return }
        }
        queue.asyncAfter(deadline: .now() + seconds) {
            self.lock.withLock { self.waiting = false }
            self.run()
        }
    }

    /// 지금 걸고 끝날 때까지 기다린다. 자기 줄 안에서는 부르지 않는다
    public func now() { queue.sync { run() } }

    /// 회차의 본 알람(또는 본 알림)이 이 폰에 실제로 걸려 있는가
    func armed(_ occurrence: String) -> Bool {
        guard let port else { return false }
        return queue.sync {
            run()
            guard let id = try? plan(port.allowed().alarm)?.main[occurrence] else { return false }
            if let alarm = UUID(uuidString: id) { return (try? port.alarms().contains(alarm)) ?? false }
            return port.allowed().notice && port.notes().waiting.contains(id)
        }
    }

    /// 화면의 alarmStatus. '보통 알림으로'를 고른 폰은 알람 허락이 없어도 된다
    func status() -> JSON {
        guard let port else { return ["notifications": false, "exactAlarm": false] }
        let can = port.allowed()
        let alarm = (try? store.meta("local.ring")) != "n"
        return ["notifications": .bool(can.notice), "exactAlarm": .bool(alarm ? can.alarm : can.notice)]
    }

    /// 폰 기록에서 걸 것을 정한다. nil = 이 폰에서는 아무것도 울리지 않는다(사람 없음 · 옮기는 중인 새 폰)
    private func plan(_ canAlarm: Bool) throws -> RingRules.Plan? {
        guard let me = try store.me, try !MoveState(store: store).quiet else { return nil }
        return try Doses(store: store).rings(me, now: Clock.now(), canAlarm: canAlarm)
    }

    private func run() {
        guard let port else { return }
        let can = port.allowed()
        // 정하다가 실패하면 걸어 둔 것을 건드리지 않는다
        guard let wanted = try? plan(can.alarm) ?? RingRules.Plan() else { return }
        var ok = true
        if can.alarm { ok = apply(wanted.alarms, port) }
        if can.notice { ok = apply(wanted.notes, port) && ok }
        tries = ok ? 0 : tries + 1
        if !ok && tries <= 3 { soon(after: Double(tries) * 5) }
    }

    private func apply(_ wanted: [RingRules.Alarm], _ port: RingPort) -> Bool {
        guard let had = try? port.alarms() else { return false }
        let now = Clock.now()
        var left = wanted.filter { $0.at > now && !had.contains($0.id) }.sorted { $0.at < $1.at }
        // 새것을 먼저 걸고 옛것을 거둔다. 못 건 것은 자리가 난 뒤 한 번 더
        left = arm(left, port).left
        var ok = true
        for id in had.subtracting(wanted.map(\.id)) {
            do { try port.drop(id) } catch { ok = false }
        }
        let (still, full) = arm(left, port)
        // 폰의 개수 한도: 늦게 적은 가까운 약이 못 울리지 않게, 걸어 둔 것 가운데 가장 먼 것과 자리를 바꾼다
        let on = (try? port.alarms()) ?? []
        var far = wanted.filter { on.contains($0.id) }.sorted { $0.at < $1.at }
        var rest = still
        while full, let near = rest.first, let last = far.popLast(), last.at > near.at {
            do {
                try port.drop(last.id)
                try port.arm(near)
                rest.removeFirst()
            } catch {
                try? port.arm(last)
                break
            }
        }
        return rest.isEmpty && ok
    }

    private func arm(_ all: [RingRules.Alarm], _ port: RingPort) -> (left: [RingRules.Alarm], full: Bool) {
        var failed: [RingRules.Alarm] = []
        for (i, a) in all.enumerated() {
            do {
                try port.arm(a)
            } catch is RingLimit {
                return (failed + all[i...], true)
            } catch {
                failed.append(a)
            }
        }
        return (failed, false)
    }

    private func apply(_ wanted: [RingRules.Note], _ port: RingPort) -> Bool {
        let had = port.notes()
        let now = Clock.now()
        let near = wanted.filter { $0.at > now }.sorted { $0.at < $1.at }.prefix(Self.maxNotes)
        let valid = Set(wanted.map(\.id))
        // 떠 있는 것은 답한 약의 알림만 거둔다. 밤 정리 · 진료는 사람이 볼 때까지 둔다
        let answered = had.shown.filter { $0.hasPrefix("dose.") || $0.hasPrefix("pre.") }.filter { !valid.contains($0) }
        port.remove(notes: had.waiting.subtracting(near.map(\.id)).union(answered))
        var ok = true
        for n in near where !had.waiting.contains(n.id) {
            do { try port.post(n) } catch { ok = false }
        }
        return ok
    }
}

/// 시험용 폰: 걸린 것을 기억만 한다
public final class MemoryRings: RingPort, @unchecked Sendable {
    private let lock = NSLock()
    public var can: (alarm: Bool, notice: Bool)
    public private(set) var armed: [UUID: RingRules.Alarm] = [:]
    public private(set) var posted: [String: RingRules.Note] = [:]
    /// 떠 있는 알림(시험이 넣는다)
    public var shown: Set<String> = []
    public private(set) var log: [String] = []
    public var limit = Int.max
    public var failing = false

    public init(alarm: Bool = true, notice: Bool = true) { can = (alarm, notice) }

    public func allowed() -> (alarm: Bool, notice: Bool) { lock.withLock { can } }
    public func alarms() throws -> Set<UUID> { lock.withLock { Set(armed.keys) } }
    public func arm(_ alarm: RingRules.Alarm) throws {
        try lock.withLock {
            if failing { throw DanaError("못 걺") }
            if armed.count >= limit { throw RingLimit() }
            armed[alarm.id] = alarm
            log.append("arm")
        }
    }

    public func drop(_ id: UUID) throws {
        lock.withLock {
            armed[id] = nil
            log.append("drop")
        }
    }

    public func notes() -> (waiting: Set<String>, shown: Set<String>) { lock.withLock { (Set(posted.keys), shown) } }
    public func post(_ note: RingRules.Note) throws { lock.withLock { posted[note.id] = note } }
    public func remove(notes ids: Set<String>) {
        lock.withLock {
            ids.forEach { posted[$0] = nil }
            shown.subtract(ids)
        }
    }

    public func clearLog() { lock.withLock { log = [] } }
}
