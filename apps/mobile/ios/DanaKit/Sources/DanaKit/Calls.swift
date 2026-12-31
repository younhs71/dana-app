import Foundation

/// 화면이 다리(DanaCore)로 부르는 말 가운데 폰 DB · 서버만 쓰는 것. 이름 · 넣는 값 · 돌려주는 모양은 안드로이드 DanaCorePlugin.kt와 같다.
/// 카메라 · 공유 창처럼 아이폰 화면이 필요한 것은 앱의 DanaCorePlugin.swift가 맡는다.
public final class Calls: @unchecked Sendable {
    public typealias Answer = (Result<JSON, Error>) -> Void

    /// 폰 DB 읽기 · 쓰기. 서버를 기다리는 일은 여기 넣지 않는다
    private let io = DispatchQueue(label: "dana.io", qos: .userInitiated)
    /// 약 알람 화면(first)이 부른 읽기 · 답. 뒤 화면이 한꺼번에 부른 읽기 뒤에 서지 않게
    private let alarm = DispatchQueue(label: "dana.alarm", qos: .userInitiated)
    /// 서버와 주고받기. 하나씩
    private let net = DispatchQueue(label: "dana.net", qos: .utility)
    /// 토큰은 따로: 동기화가 오래 걸려도 화면의 서버 요청이 줄 서지 않게
    private let auth = DispatchQueue(label: "dana.auth", qos: .userInitiated)

    /// 폰 DB를 못 열었으면(폰이 아직 잠김 등) 던진다. 다음에 부를 때 다시 연다
    private let open: () throws -> Dana

    public init(_ open: @escaping () throws -> Dana) { self.open = open }

    /// 맡는 말. 앱은 이 이름을 모두 다리에 올린다
    public static let names: [String] = table.keys.sorted()

    public func handle(_ name: String, _ args: JSON, _ answer: @escaping Answer) {
        guard let entry = Self.table[name] else { return answer(.failure(DanaError("없는 기능"))) }
        lane(entry.lane, args).async {
            answer(Result {
                let dana = try self.open()
                // 이 폰의 사람을 아직 모르면(가입 · 옮기기 직후) 걸어 둔 받기가 끝난 뒤에 한다
                if entry.lane == .phone, try dana.store.me == nil { self.net.sync {} }
                return try entry.work(dana, args)
            })
            if entry.syncs { self.net.async { _ = try? self.open().exchange() } }
            // 화면의 요청에서 풀린 것을 알았으면 다음 받기를 기다리지 않고 바로 비운다
            if name == "getToken" { self.io.async { try? self.finishWipe() } }
        }
    }

    /// 앱이 앞으로 왔을 때(안드로이드 onResume). [first] = 막 켰음: 판도 확인한다
    public func front(first: Bool, done: @escaping () -> Void) {
        net.async {
            if let dana = try? self.open() {
                if first { _ = try? dana.checkUpdate() }
                dana.exchange()
            }
            done()
        }
    }

    /// 아이폰이 푸시 토큰을 주었다
    public func push(token: String) {
        net.async {
            guard let dana = try? self.open() else { return }
            dana.pushToken = token
            dana.exchange()
        }
    }

    /// 앱이 뒤로 갔을 때: 걸어 둔 보내기가 끝나면 알려 준다
    public func settle(_ done: @escaping () -> Void) {
        net.async {
            try? self.open().rings.now()
            done()
        }
    }

    /// 알람 · 알림의 단추(먹었어요 · 조금 있다가). 적고 알람을 고치면 written, 서버까지 갔거나 못 갔으면 done
    public func ringAnswer(
        _ occurrences: [String], _ what: String, written: @escaping (Bool) -> Void, done: @escaping () -> Void
    ) {
        alarm.async {
            let ok = (try? self.open().answerRing(occurrences, what)) != nil
            written(ok)
            self.net.async {
                if ok { _ = try? self.open().exchange() }
                done()
            }
        }
    }

    /// 허락을 받은 뒤 · 뒤에서 깨어났을 때: 알람을 다시 맞춘다
    public func rearm(_ done: @escaping () -> Void = {}) {
        io.async {
            try? self.open().rings.now()
            done()
        }
    }

    /// 비우다 꺼진 폰이면 마저 비운다. 예전 기록을 보이기 전에 부른다
    public func finishWipe() throws {
        let wipe = try open().wipe
        if wipe.wiping { try wipe.run() }
    }

    private enum Lane { case phone, io, net, auth }

    private struct Entry {
        let lane: Lane
        var syncs = false
        let work: (Dana, JSON) throws -> JSON
    }

    private func lane(_ lane: Lane, _ args: JSON) -> DispatchQueue {
        switch lane {
        case .phone: args["first"]?.bool == true ? alarm : io
        case .io: io
        case .net: net
        case .auth: auth
        }
    }

    private static func need(_ args: JSON, _ key: String) throws -> String {
        guard let v = args[key]?.string else { throw DanaError("\(key) 필요") }
        return v
    }

    private static let table: [String: Entry] = [
        "localGet": Entry(lane: .io) { dana, args in
            let key = try need(args, "key")
            // 아이폰은 앱이 화면 캡처를 막을 수 없어 늘 꺼짐
            return ["value": key == "capture_block" ? "0" : JSON(try dana.local(key))]
        },
        "localSet": Entry(lane: .io) { dana, args in
            try dana.setLocal(try need(args, "key"), args["value"]?.string ?? "")
            return ["ok": true]
        },
        "checkUpdate": Entry(lane: .net) { dana, _ in try dana.checkUpdate() },
        "updateState": Entry(lane: .auth) { dana, _ in ["required": .bool(dana.flag.required)] },
        "getToken": Entry(lane: .auth) { dana, args in
            ["token": JSON(try? dana.http.token(refresh: args["refresh"]?.bool ?? false, stale: args["stale"]?.string))]
        },
        "released": Entry(lane: .auth) { dana, _ in ["why": dana.wipe.why ?? .null] },
        "releasedSeen": Entry(lane: .io) { dana, _ in
            try dana.wipe.seen()
            return ["ok": true]
        },
        "dbSelect": Entry(lane: .phone) { dana, args in
            ["rows": .array(try dana.store.select(
                try need(args, "table"), where: args["where"]?.object ?? [:], orderBy: args["orderBy"]?.string,
                limit: args["limit"]?.int ?? 500
            ))]
        },
        "dbWrite": Entry(lane: .phone, syncs: true) { dana, args in
            guard let row = args["row"], row.object != nil else { throw DanaError("row 필요") }
            return ["id": .string(try dana.write(try need(args, "table"), row, delete: args["delete"]?.bool ?? false))]
        },
        "syncNow": Entry(lane: .net) { dana, args in dana.sync(full: args["full"]?.bool ?? false) },
        "doses": Entry(lane: .phone) { dana, args in
            try dana.doses.list(person: args["personId"]?.string, date: args["date"]?.string)
        },
        "doseAnswer": Entry(lane: .phone, syncs: true) { dana, args in
            try dana.answer(args, try need(args, "occurrenceId"))
            return ["ok": true]
        },
        "alarmStatus": Entry(lane: .auth) { dana, _ in dana.rings.status() },
        "nextAlarm": Entry(lane: .io) { dana, _ in try dana.nextAlarm() },
        "moveArm": Entry(lane: .io) { dana, args in
            try dana.moveArm(args["step"]?.string)
            return try dana.nextAlarm()
        }
    ]
}
