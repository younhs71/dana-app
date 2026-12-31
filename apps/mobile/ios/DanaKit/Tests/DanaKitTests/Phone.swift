@testable import DanaKit
import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

private let mobile = URL(fileURLWithPath: #filePath).appendingPathComponent("../../../../..").standardizedFileURL

/// 앱에 넣는 것과 같은 파일(안드로이드 앱과 함께 쓰는 원본 하나)
let assets: Dana.Assets = {
    func read(_ name: String) -> String {
        // swiftlint:disable:next force_try
        try! String(contentsOf: mobile.appendingPathComponent("android/app/src/main/assets/db/\(name)"), encoding: .utf8)
    }
    return .init(schema: read("schema.sql"), columns: read("columns.json"))
}()

func scratch() -> URL {
    FileManager.default.temporaryDirectory.appendingPathComponent("dana-\(UUID().uuidString)")
}

/// 정해 둔 답을 주는 서버. 부른 것을 모두 적는다
final class FakeServer: Transport {
    var calls: [(method: String, path: String, token: String?, body: JSON)] = []
    var answer: (_ method: String, _ path: String, _ token: String?, _ body: JSON) throws -> (Int, JSON) = { _, _, _, _ in (200, [:]) }

    func send(_ method: String, _ path: String, headers: [String: String], body: Data?, limit: Int) throws -> Reply {
        let token = headers["Authorization"].map { String($0.dropFirst("Bearer ".count)) }
        let sent = try body.map { try JSON.parse($0) } ?? [:]
        calls.append((method, path, token, sent))
        let (status, got) = try answer(method, path, token, sent)
        return Reply(status: status, body: Data(got.text.utf8))
    }
}

/// 진짜 서버(시험용). 주소는 DANA_TEST_SERVER
final class LiveServer: Transport {
    let base: String
    init(_ base: String) { self.base = base }

    func send(_ method: String, _ path: String, headers: [String: String], body: Data?, limit: Int) throws -> Reply {
        var r = URLRequest(url: URL(string: base + path)!)
        r.httpMethod = method
        r.allHTTPHeaderFields = headers
        r.httpBody = body
        let done = DispatchSemaphore(value: 0)
        nonisolated(unsafe) var out: Result<Reply, Error> = .failure(DanaError("답 없음"))
        URLSession.shared.dataTask(with: r) { data, res, error in
            if let res = res as? HTTPURLResponse {
                out = .success(Reply(status: res.statusCode, body: data ?? Data()))
            } else if let error {
                out = .failure(error)
            }
            done.signal()
        }.resume()
        done.wait()
        return try out.get()
    }
}

/// 폰 한 대. 같은 폴더 · 보관함으로 다시 만들면 앱을 껐다 켠 것과 같다
struct Phone {
    let dir: URL
    let vault: MemoryVault
    let dana: Dana

    init(
        _ server: Transport, dir: URL = scratch(), vault: MemoryVault = MemoryVault(), hooks: PhoneHooks = PhoneHooks(),
        rings: RingPort? = nil
    ) throws {
        self.dir = dir
        self.vault = vault
        let home = Home(dir)
        dana = try Dana(
            home: home, vault: vault, transport: server, assets: assets,
            updater: WebUpdater(root: dir.appendingPathComponent("web"), home: home, publicKey: ""), native: 1, hooks: hooks,
            rings: rings
        )
    }

    func select(_ table: String, _ cond: [String: JSON] = [:]) throws -> [JSON] {
        try dana.store.select(table, where: cond, orderBy: nil, limit: 500)
    }

    var waiting: Int { get throws { try dana.store.count("1 = 1", []) } }
}
