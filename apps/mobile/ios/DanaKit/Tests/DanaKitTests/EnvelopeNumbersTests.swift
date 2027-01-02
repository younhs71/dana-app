import XCTest
@testable import DanaKit

/// 표의 숫자 채우기(IOS-OCR-01, D-0102-02). 글과 숫자는 지어낸 것
final class EnvelopeNumbersTests: XCTestCase {
    private func row(_ y: Double, _ words: String...) -> [ReadLine] {
        zip(words, [540.0, 585, 616]).map { ReadLine($0, x: $1, y: y, w: 10, h: 16) }
    }

    func test_자리는_누운_만큼_돌렸다가_그대로_돌아온다() {
        let l = ReadLine("가나다정", x: 300, y: 1020, w: 140, h: 22)
        for q in 0 ... 3 {
            let (w, h) = (1800.0, 2400.0)
            let side = q % 2 == 1
            let photo = EnvelopeNumbers.back(l, quarter: q, width: side ? h : w, height: side ? w : h)
            var again = EnvelopeNumbers.back(photo, quarter: (4 - q) % 4, width: w, height: h)
            again.a = 0
            XCTAssertEqual(again, l, "\(q)")
        }
        // 안드로이드가 옆으로 찍은 봉투에서 준 자리와 같은 모양(글이 위에서 아래로)
        let side = EnvelopeNumbers.back(l, quarter: 1, width: 1800, height: 2400)
        XCTAssertEqual([side.x, side.y, side.w, side.h, side.a], [758, 300, 22, 140, 90])
    }

    func test_각도로_누운_방향을_안다() {
        func q(_ a: Double) -> Int { EnvelopeNumbers.quarter([ReadLine("글자들", x: 0, y: 0, w: 1, h: 1, a: a)]) }
        XCTAssertEqual([q(3), q(88), q(-91), q(179), q(-179)], [0, 1, 3, 2, 2])
        XCTAssertEqual(EnvelopeNumbers.quarter([]), 0)
    }

    func test_나란한_숫자_둘_이상만_칸으로_본다() {
        func cells(_ s: String) -> [String] {
            EnvelopeNumbers.cells(s.split(separator: " ").map { ReadLine(String($0), x: 0, y: 0, w: 1, h: 1) }).map(\.text)
        }
        XCTAssertEqual(cells("1 3 3"), ["1", "3", "3"])
        XCTAssertEqual(cells("AFO IOmg O.5 l 3"), ["0.5", "1", "3"])
        XCTAssertEqual(cells("3"), [])
        XCTAssertEqual(cells("05 3 3"), ["3", "3"])
        XCTAssertEqual(cells("2026-02-02 5,200"), [])
    }

    func test_두_번_다르게_읽은_칸은_비운다() {
        let got = EnvelopeNumbers.agreed([row(100, "1", "3", "3"), row(130, "5", "2")], [row(101, "1", "8", "3")])
        XCTAssertEqual(got.map { $0.map(\.text) }, [["1", "3"]])
    }

    func test_빠진_숫자를_채우고_이름은_그대로_둔다() {
        let name = ReadLine("가나다정 100mg", x: 296, y: 98, w: 143, h: 22)
        let tall = ReadLine("1그그", x: 540, y: 95, w: 14, h: 70, c: 0.3)
        let three = ReadLine("3", x: 586, y: 99, w: 14, h: 18)
        let got = EnvelopeNumbers.fill([name, tall, three], rows: [row(100, "1", "3", "3"), row(128, "1", "2", "3")])
        XCTAssertEqual(got.map(\.text), ["가나다정 100mg", "1", "3", "3", "1", "2", "3"])
    }

    func test_서로_다르게_읽은_숫자는_어느_쪽도_쓰지_않는다() {
        let got = EnvelopeNumbers.fill([ReadLine("2", x: 540, y: 99, w: 12, h: 18)], rows: [row(100, "1", "3", "3")])
        XCTAssertEqual(got.map(\.text), ["3", "3"])
    }

    func test_반_알의_점을_놓치지_않는다() {
        let got = EnvelopeNumbers.fill([ReadLine("0.5", x: 530, y: 99, w: 30, h: 18)], rows: [row(100, "5", "3", "3")])
        XCTAssertEqual(got.map(\.text), ["0.5", "3", "3"])
    }

    func test_한글을_숫자로_잘못_본_줄은_버린다() {
        let text = ReadLine("흰색 정제 (실온보관)", x: 500, y: 98, w: 220, h: 20)
        XCTAssertEqual(EnvelopeNumbers.fill([text], rows: [row(100, "1", "3", "3")]), [text])
    }
}
