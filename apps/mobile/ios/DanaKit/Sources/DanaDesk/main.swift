import DanaKit
import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

// 폰 한 대를 흉내 내지 않고 진짜 DanaKit을 돌린다. 한 줄에 하나씩 {"id","name","args"}를 받아 {"id","out"} 또는 {"id","fail"}로 답한다.
// 쓰는 법: DanaDesk <폰 폴더> <서버 주소> <표 정의 폴더>. 시험 서버에만 쓴다(열쇠를 파일에 둔다)

final class FileVault: Vault {
    let dir: URL
    init(_ dir: URL) { self.dir = dir }
    private func at(_ slot: String) -> URL { dir.appendingPathComponent("key-\(slot)") }
    func read(_ slot: String) throws -> Data? { try? Data(contentsOf: at(slot)) }
    func write(_ slot: String, _ value: Data) throws { try value.write(to: at(slot)) }
    func remove(_ slot: String) throws { try? FileManager.default.removeItem(at: at(slot)) }
}

final class Link: Transport {
    let base: String
    init(_ base: String) { self.base = base }
    func send(_ method: String, _ path: String, headers: [String: String], body: Data?, limit: Int) throws -> Reply {
        var request = URLRequest(url: URL(string: base + path)!)
        request.httpMethod = method
        request.allHTTPHeaderFields = headers.merging(["User-Agent": "Dana/1 (iPhone18,3; iOS 26.1)"]) { $1 }
        request.httpBody = body
        let done = DispatchSemaphore(value: 0)
        nonisolated(unsafe) var got: Result<Reply, Error> = .failure(DanaError("연결 안 됨"))
        URLSession.shared.dataTask(with: request) { data, response, _ in
            if let http = response as? HTTPURLResponse { got = .success(Reply(status: http.statusCode, body: data ?? Data())) }
            done.signal()
        }.resume()
        done.wait()
        return try got.get()
    }
}

func granted(_ kind: String) -> Bool { FileManager.default.fileExists(atPath: dir.appendingPathComponent("ok-\(kind)").path) }

let args = CommandLine.arguments
let dir = URL(fileURLWithPath: args[1])
let db = URL(fileURLWithPath: args[3])
try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
let home = Home(dir)
/// 걸린 것을 기억만 한다. 허락은 화면이 물을 때 받은 것으로 친다(껐다 켜도 남게 파일로)
let rings = MemoryRings(alarm: granted("exactAlarm"), notice: granted("notifications"))
let dana = try Dana(
    home: home, vault: FileVault(dir), transport: Link(args[2]),
    assets: .init(
        schema: String(contentsOf: db.appendingPathComponent("schema.sql"), encoding: .utf8),
        columns: String(contentsOf: db.appendingPathComponent("columns.json"), encoding: .utf8)
    ),
    updater: WebUpdater(
        root: dir.appendingPathComponent("web"), home: home,
        publicKey: ProcessInfo.processInfo.environment["DANA_WEB_PUBLIC_KEY"] ?? "" // 넣으면 새 화면 묶음도 받는다
    ), native: 1,
    rings: rings
)
let calls = Calls { dana }
let out = NSLock()

func say(_ line: JSON) {
    out.withLock { FileHandle.standardOutput.write(Data((line.text + "\n").utf8)) }
}

say(["names": .array((Calls.names + ["requestAlarmPermission", "rings"]).map(JSON.string))])
calls.front(first: true) {}
while let line = readLine() {
    guard let job = try? JSON.parse(line), let id = job["id"], let name = job["name"]?.string else { continue }
    if name == "requestAlarmPermission", let kind = job["args"]?["kind"]?.string {
        try? Data().write(to: dir.appendingPathComponent("ok-\(kind)"))
        rings.can = (granted("exactAlarm"), granted("notifications"))
        calls.rearm { say(["id": id, "out": [:]]) }
        continue
    }
    // 시험이 들여다보는 것: 걸린 알람 · 알림
    if name == "rings" {
        calls.rearm {
            let alarms = rings.armed.values.sorted { $0.at < $1.at }.map { a -> JSON in
                ["at": .string(Clock.iso(a.at)), "title": .string(a.title), "doses": .array(a.doses.map(JSON.string))]
            }
            let notes = rings.posted.values.sorted { $0.at < $1.at }.map { n -> JSON in
                ["at": .string(Clock.iso(n.at)), "title": .string(n.title), "sound": JSON(n.sound?.rawValue)]
            }
            say(["id": id, "out": ["alarms": .array(alarms), "notes": .array(notes)]])
        }
        continue
    }
    calls.handle(name, job["args"] ?? [:]) { result in
        switch result {
        case .success(let value): say(["id": id, "out": value])
        case .failure(let error): say(["id": id, "fail": .string(error.localizedDescription)])
        }
    }
}
