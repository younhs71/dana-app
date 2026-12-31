import XCTest

/// 시뮬레이터에서 알람을 걸고 지울 수 있는지까지만. 울림이 늦는지는 판정하지 않는다(실제 기기 몫).
final class AlarmTests: XCTestCase {
    private let app = XCUIApplication()
    private let home = XCUIApplication(bundleIdentifier: "com.apple.springboard")

    private func shoot(_ name: String) {
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    private func expect(_ text: String, _ seconds: TimeInterval = 30) {
        let line = app.staticTexts["line"]
        let ok = XCTNSPredicateExpectation(predicate: NSPredicate(format: "label == %@", text), object: line)
        XCTAssertEqual(XCTWaiter().wait(for: [ok], timeout: seconds), .completed, "지금 글: \(line.label) / \(app.staticTexts["rightAfter"].label)")
    }

    func testScheduleAndCancel() {
        continueAfterFailure = false
        app.launch()
        app.buttons["허락 받기"].tap()
        let allow = home.buttons.matching(NSPredicate(format: "label IN %@", ["허용", "Allow"])).firstMatch
        XCTAssertTrue(allow.waitForExistence(timeout: 20), home.debugDescription)
        shoot("1_허락_묻기")
        allow.tap()
        expect("허락 받음")
        app.buttons["7일치 걸기"].tap()
        expect("걸린 알람 28개", 60)
        shoot("2_7일치_걸림")
        app.buttons["모두 지우기"].tap()
        expect("걸린 알람 0개")
        print("지우기:", app.staticTexts["rightAfter"].label)
        // 알람 화면이 어떤 모양인지 그림으로만 남긴다. 안 떠도 실패로 치지 않는다
        app.buttons["1분 뒤 걸기"].tap()
        expect("걸린 알람 1개")
        let took = home.buttons["먹었어요"].firstMatch
        if took.waitForExistence(timeout: 120) { shoot("3_알람_폰_쓰는_중") } else { shoot("3_알람_안_보임") }
        // 울리는 알람은 앱에서 지우지 못했다(12/31 세 번) → 사람처럼 알람 위의 '먹었어요'를 눌러 끈다
        if took.exists { took.tap() }
        XCTAssertTrue(took.waitForNonExistence(timeout: 20), "눌러도 알람이 안 꺼짐")
        shoot("4_먹었어요_누른_뒤")
        app.activate()
        app.buttons["모두 지우기"].tap()
        expect("걸린 알람 0개")
        app.buttons["1분 뒤 걸기"].tap()
        expect("걸린 알람 1개")
        // 화면을 잠근 채. 공개된 방법이 없어 시험에서만 쓰는 이름으로 잠근다
        XCUIDevice.shared.perform(NSSelectorFromString("pressLockButton"))
        sleep(75)
        shoot("5_알람_잠금_화면")
    }
}
