import XCTest

/// 真的用手指点一遍：测试包自己点（Drill）走的是程序里的近路，这里走系统的触摸，能查出“点了没反应”“横过来点偏了”。
/// 游戏已经由 simulator.sh 开着，这里只把它叫到前面来，不重开。点在哪按屏幕的几分之几算；点没点到看游戏自己的日志
final class Touch: XCTestCase {
    func testPlay() {
        let game = XCUIApplication(bundleIdentifier: "rsvp.badie.game")
        game.activate()
        func at(_ x: Double, _ y: Double) -> XCUICoordinate { game.coordinate(withNormalizedOffset: CGVector(dx: x, dy: y)) }
        func swipe(_ x: Double, _ from: Double, _ to: Double) {
            at(x, from).press(forDuration: 0.02, thenDragTo: at(x, to), withVelocity: .fast, thenHoldForDuration: 0)
        }
        sleep(2)
        // 首页最下面的大按钮 → 捏人 → 还是最下面那个 → 上场
        at(0.5, 0.925).tap()
        sleep(2)
        at(0.5, 0.94).tap()
        sleep(9)
        // 往上滑是高远，往下滑是往下压：一直挥，总有几拍赶上
        for i in 0..<14 { i % 3 == 2 ? swipe(0.6, 0.42, 0.62) : swipe(0.6, 0.62, 0.42) }
        // 打着的时候横过来，再打几拍
        XCUIDevice.shared.orientation = .landscapeLeft
        sleep(3)
        for _ in 0..<8 { swipe(0.6, 0.7, 0.4) }
        sleep(1)
    }
}
