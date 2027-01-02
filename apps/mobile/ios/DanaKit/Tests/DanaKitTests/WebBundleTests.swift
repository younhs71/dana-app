#if canImport(CryptoKit)
import CryptoKit
#else
import Crypto
#endif
@testable import DanaKit
import XCTest

final class WebBundleTests: XCTestCase {
    /// index.html · assets/app.js(3000자), 눌러 담음
    private let good = Data(base64Encoded:
        "UEsDBBQAAAAIAMpDn10fhxtgCwAAAA0AAAAKAAAAaW5kZXguaHRtbLPJKMnNsbPRB1MAUEsDBBQAAAAIAMpDn13nF+6YFAAAALgL"
        + "AAANAAAAYXNzZXRzL2FwcC5qc+3BMQEAAADCoNqLbw0PoAAAgHcDUEsBAhQDFAAAAAgAykOfXR+HG2ALAAAADQAAAAoAAAAAAAAA"
        + "AAAAAIABAAAAAGluZGV4Lmh0bWxQSwECFAMUAAAACADKQ59d5xfumBQAAAC4CwAADQAAAAAAAAAAAAAAgAEzAAAAYXNzZXRzL2Fw"
        + "cC5qc1BLBQYAAAAAAgACAHMAAAByAAAAAAA=")!
    /// ../evil.txt · index.html
    private let evil = Data(base64Encoded:
        "UEsDBBQAAAAIAMpDn12DFtyMAwAAAAEAAAALAAAALi4vZXZpbC50eHSrAABQSwMEFAAAAAgAykOfXXE2bOYDAAAAAQAAAAoAAABp"
        + "bmRleC5odG1sywQAUEsBAhQDFAAAAAgAykOfXYMW3IwDAAAAAQAAAAsAAAAAAAAAAAAAAIABAAAAAC4uL2V2aWwudHh0UEsBAhQD"
        + "FAAAAAgAykOfXXE2bOYDAAAAAQAAAAoAAAAAAAAAAAAAAIABLAAAAGluZGV4Lmh0bWxQSwUGAAAAAAIAAgBxAAAAVwAAAAAA")!
    /// app.js뿐
    private let noIndex = Data(base64Encoded:
        "UEsDBBQAAAAAAAAAIQCDFtyMAQAAAAEAAAAGAAAAYXBwLmpzeFBLAQIUAxQAAAAAAAAAIQCDFtyMAQAAAAEAAAAGAAAAAAAAAAAA"
        + "AACAAQAAAABhcHAuanNQSwUGAAAAAAEAAQA0AAAAJQAAAAAA")!
    private let signer = Curve25519.Signing.PrivateKey()
    private var spki: String {
        let head: [UInt8] = [0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00]
        return (Data(head) + signer.publicKey.rawRepresentation).base64EncodedString()
    }

    private func sign(_ zip: Data, _ version: Int, _ bridge: Int) throws -> String {
        try signer.signature(for: WebBundle.message(version, WebBundle.sha256Hex(zip), bridge)).base64EncodedString()
    }

    func testVerifyRejectsTampering() throws {
        let sha = WebBundle.sha256Hex(good)
        let sig = try sign(good, 4, 1)
        let key = WebBundle.publicKey(spki)!
        func ok(_ zip: Data, _ v: Int, _ b: Int) -> Bool {
            WebBundle.verify(zip, version: v, sha256: sha, minBridge: b, signature: sig, key: key)
        }
        XCTAssertTrue(ok(good, 4, 1))
        XCTAssertFalse(ok(good, 5, 1)) // 판 바꿔치기
        XCTAssertFalse(ok(good, 4, 0)) // 필요 브리지 판 낮추기
        XCTAssertFalse(ok(good + Data([1]), 4, 1)) // 내용 변조
        XCTAssertNil(WebBundle.publicKey("AAAA"))
    }

    func testUnzip() throws {
        let dir = scratch()
        try WebBundle.unzip(good, to: dir.appendingPathComponent("web/4"))
        let js = try String(contentsOf: dir.appendingPathComponent("web/4/assets/app.js"), encoding: .utf8)
        XCTAssertEqual(js, String(repeating: "x", count: 3000))
        XCTAssertThrowsError(try WebBundle.unzip(evil, to: dir.appendingPathComponent("web/5")))
        XCTAssertFalse(FileManager.default.fileExists(atPath: dir.appendingPathComponent("web/evil.txt").path))
        XCTAssertThrowsError(try WebBundle.unzip(noIndex, to: dir.appendingPathComponent("web/6")))
        // 깨진 묶음은 어디가 깨져도 멈추지 않고 실패로 끝난다
        for n in stride(from: 0, to: good.count, by: 7) {
            XCTAssertThrowsError(try WebBundle.unzip(good.prefix(n), to: dir.appendingPathComponent("web/7")))
        }
    }

    private func info(_ version: Int, bridge: Int = 5, mode: String = "AUTO") throws -> String {
        let web: JSON = [
            "version": .int(Int64(version)), "sha256": .string(WebBundle.sha256Hex(good)), "min_bridge": .int(Int64(bridge)),
            "signature": .string(try sign(good, version, bridge))
        ]
        return JSON.object(["policy": ["web_mode": .string(mode)], "web": web]).text
    }

    func testUpdateConfirmRollback() throws {
        let dir = scratch()
        let home = Home(dir)
        try home.prepare(MemoryVault())
        let root = dir.appendingPathComponent("snap")
        func make() -> WebUpdater { WebUpdater(root: root, home: home, publicKey: spki) }
        var asked: [String] = []
        let give = { (path: String, _: Int) in
            asked.append(path)
            return Reply(status: 200, body: self.good)
        }
        var u = make()
        XCTAssertNil(u.launch(native: 1))
        u.check(try info(8, bridge: 6), download: give) // 이 앱의 다리로는 못 쓰는 묶음
        XCTAssertEqual(asked, [])
        u.check(try info(7), download: give)
        XCTAssertEqual([u.web, u.pending], [0, 7]) // 보고 있는 동안에는 바꾸지 않는다
        XCTAssertEqual(asked, ["/v1/app/web-bundles/7"])
        u.ready(served: "public") // 앱 안 화면이 뜬 신호로는 확정하지 않는다
        XCTAssertEqual(u.pending, 7)
        u = make()
        XCTAssertEqual(u.launch(native: 1)?.lastPathComponent, "7")
        u.ready(served: "7")
        XCTAssertEqual([u.web, u.pending], [7, 0])
        // 다음 묶음이 두 번 켜도 뜨지 않으면 앞 화면으로, 그 묶음은 다시 받지 않는다
        u.check(try info(9), download: give)
        for want in ["9", "9", "7", "7"] {
            u = make()
            XCTAssertEqual(u.launch(native: 1)?.lastPathComponent, want)
        }
        asked = []
        u.check(try info(9), download: give)
        XCTAssertEqual(asked, [])
        // 비상 스위치 → 앱 안 화면, 새 앱 → 앱 안 화면부터
        u.check(try info(10, mode: "BUILTIN"), download: give)
        XCTAssertNil(make().launch(native: 1))
        u = make()
        u.check(try info(10), download: give)
        XCTAssertNil(make().launch(native: 2))
        XCTAssertEqual(make().pending, 0)
        // 서명이 다른 묶음은 받지 않는다
        let forged = try info(11).replacingOccurrences(of: #""version":11"#, with: #""version":12"#)
        u = make()
        u.check(forged, download: give)
        XCTAssertEqual(u.pending, 0)
    }

    /// 내려받는 중에도 판을 읽을 수 있다: 서버에 보내는 머리글이 web을 읽어, 잠근 채로 받으면 앱이 흰 화면에서 영영 멈췄다(실제 아이폰 1/2)
    func testReadsWhileDownloading() throws {
        let home = Home(scratch())
        try home.prepare(MemoryVault())
        let u = WebUpdater(root: home.dir.appendingPathComponent("snap"), home: home, publicKey: spki)
        XCTAssertNil(u.launch(native: 1))
        let body = try info(7)
        let zip = good
        let done = expectation(description: "받기가 끝남")
        DispatchQueue.global().async {
            u.check(body) { _, _ in
                _ = Bridge.header(native: 1, web: u.web)
                u.check(body) { _, _ in
                    XCTFail("겹쳐 받음")
                    return Reply(status: 500, body: Data())
                }
                return Reply(status: 200, body: zip)
            }
            done.fulfill()
        }
        wait(for: [done], timeout: 5)
        XCTAssertEqual([u.web, u.pending], [0, 7])
    }
}
