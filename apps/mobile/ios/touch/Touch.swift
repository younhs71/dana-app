import XCTest

/// capture/driver.mjs의 /touch에 할 일을 물어 그대로 누른다. 'end'를 받으면 끝난다.
final class Touch: XCTestCase {
    private struct Job: Decodable {
        var op: String?
        var x: Double?, y: Double?, toX: Double?, toY: Double?, hold: Double?
        var text: String?
    }

    private let app = XCUIApplication(bundleIdentifier: "com.yoonmaru.dana")

    private func ask() -> Job? {
        var out: Job?
        let done = DispatchSemaphore(value: 0)
        var request = URLRequest(url: URL(string: "http://localhost:8787/touch")!)
        request.timeoutInterval = 60
        URLSession.shared.dataTask(with: request) { data, _, _ in
            out = data.flatMap { try? JSONDecoder().decode(Job.self, from: $0) }
            done.signal()
        }.resume()
        done.wait()
        return out
    }

    private func at(_ x: Double?, _ y: Double?) -> XCUICoordinate {
        app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: x ?? 0, dy: y ?? 0))
    }

    func testFollow() {
        continueAfterFailure = true
        let limit = Date().addingTimeInterval(900)
        while Date() < limit {
            guard let job = ask() else { sleep(1); continue }
            switch job.op {
            case "tap": at(job.x, job.y).tap()
            case "hold": at(job.x, job.y).press(forDuration: job.hold ?? 1)
            case "drag":
                at(job.x, job.y).press(forDuration: job.hold ?? 0.05, thenDragTo: at(job.toX, job.toY))
            case "type": app.typeText(job.text ?? "")
            case "end": return
            default: continue
            }
        }
    }
}
