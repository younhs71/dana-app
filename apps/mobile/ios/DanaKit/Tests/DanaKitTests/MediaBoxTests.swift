@testable import DanaKit
import XCTest

final class MediaBoxTests: XCTestCase {
    func testKeepListShareDelete() throws {
        let box = MediaBox(scratch())
        let (a, b, record, other) = (Convert.newId(), Convert.newId(), Convert.newId(), Convert.newId())
        XCTAssertEqual(box.photos, ["items": []])
        try box.keepPhoto(id: a, record: record, jpeg: Data([1, 2, 3]))
        try box.keepPhoto(id: b.uppercased(), record: other, jpeg: Data([4]))
        XCTAssertEqual(try box.photo(a), Data([1, 2, 3]))
        XCTAssertNil(try box.photo(record))
        XCTAssertEqual(try box.photos(of: record).count, 1)
        XCTAssertEqual(Set(box.photos["items"]!.array!.map { $0["id"]!.string! }), [a, b])
        XCTAssertThrowsError(try box.keepPhoto(id: "../x", record: record, jpeg: Data()))

        // 같은 기록에 다시 넣으면 바꾼다
        for ms in [9_000, 12_000] {
            let draft = scratch()
            try Data(repeating: 7, count: 10).write(to: draft)
            try box.keepVideo(draft, record: record, ms: ms)
        }
        XCTAssertEqual(box.videos, ["items": [["recordId": .string(record), "ms": 12_000, "bytes": 10, "here": true]]])
        XCTAssertEqual(box.stats(sent: false), ["photos": 2, "videos": 1, "bytes": 14, "sent": false])

        try box.deletePhoto(a)
        try box.deleteVideo(of: record)
        XCTAssertEqual(box.all.count, 1)
        try box.deleteAll()
        XCTAssertEqual(box.all, [])
    }

    func testSeconds() {
        XCTAssertEqual([nil, 0, 30, 600].map(MediaBox.seconds), [60, 1, 30, 60])
    }
}
