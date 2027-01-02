#if canImport(Vision)
import XCTest
@testable import DanaKit

/// 진짜 Apple Vision으로 읽기(IOS-OCR-01, D-0102-03). 그림은 지어낸 약 이름으로 그린 것이다: 옆으로 눕고 비스듬한 봉투.
/// 시뮬레이터 · 맥의 Vision은 실제 아이폰과 조금 다를 수 있다 → 실제 아이폰 확인은 따로 한다
final class EnvelopeReaderTests: XCTestCase {
    func test_옆으로_찍은_영수증_표의_숫자를_빠뜨리지_않는다() throws {
        let file = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("Samples/envelope_side.jpg")
        let lines = try EnvelopeReader.read(Data(contentsOf: file)).map {
            ReadLine($0["text"] as! String, x: Double($0["x"] as! Int), y: Double($0["y"] as! Int), w: Double($0["w"] as! Int), h: Double($0["h"] as! Int))
        }
        let names = lines.filter { l in ["가나다정 100", "라마바정", "사아자정 10", "차카타정", "파하가캡", "나다라마시"].contains { l.text.hasPrefix($0) } }
        let rows = names.map { n in
            lines.filter { EnvelopeNumbers.number($0.text) != nil && $0.x > n.x && $0.x < n.x + 500 && abs($0.y + $0.h / 2 - n.y - n.h / 2) < 12 }
                .sorted { $0.x < $1.x }.map(\.text).joined(separator: " ")
        }.filter { !$0.isEmpty }
        XCTAssertEqual(rows.sorted(), ["0.5 3 3", "1 2 3", "1 3 3", "1 3 3", "1 3 3", "1 3 3"], "\(lines.map(\.text))")
    }
}
#endif
