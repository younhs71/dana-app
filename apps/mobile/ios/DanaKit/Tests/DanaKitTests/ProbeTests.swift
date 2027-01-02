#if canImport(Vision)
import Foundation
@testable import DanaKit
import XCTest

/// 원인 찾기용(병합 전에 지움)
final class ProbeTests: XCTestCase {
    func say(_ s: String) { FileHandle.standardError.write(("PROBE " + s + "\n").data(using: .utf8)!); usleep(3000) }

    func testProbe() throws {
        for name in ["side", "side_persp", "side2", "up", "up_tilt", "tilt5", "soft", "far"] {
            let u = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("Probe/\(name).jpg")
            let t = Date()
            let out = try EnvelopeReader.read(Data(contentsOf: u))
            say("\(name) start \(Date().timeIntervalSince(t))")
            for l in out { say("\(name) " + String(data: try JSONSerialization.data(withJSONObject: l, options: [.sortedKeys, .withoutEscapingSlashes]), encoding: .utf8)!) }
        }
    }
}
#endif
