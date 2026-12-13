import SwiftUI

// MARK: - 第一次用到某个功能时的一句提示

/// 每条提示一个名字。看过（点了“知道了”，或者做过那件事、调了 `done()`）就记在这台设备上，不再出现。
/// 网页（tips.tsx）和安卓（Tips.kt）用同样的名字。
enum Tip: String, CaseIterable {
    case discoverSwipe, discoverTime, discoverDay
    case matchSetup, matchWaiting, matchOffer
    case groupsWhat, groupJoin, groupWaitlist, groupShare, nightRun, nightPay
    case tournamentFormat, tournamentQR, tournamentScore

    var key: String { "tip.\(rawValue)" }
    var isDone: Bool { UserDefaults.standard.bool(forKey: key) }
    func done() { UserDefaults.standard.set(true, forKey: key) }
}

/// 一句话的横幅，右边一个“知道了”。
/// 同一页有几条时用 `after:` 排队：前一条在这次打开页面之前就看过了，这一条才出现。所以每次打开最多出一条新的，不会连着弹。
struct TipBanner: View {
    let text: String
    @AppStorage private var done: Bool
    @State private var ready: Bool

    init(_ tip: Tip, _ text: String, after: Tip? = nil) {
        self.text = text
        _done = AppStorage(wrappedValue: false, tip.key)
        _ready = State(initialValue: after?.isDone ?? true)
    }

    var body: some View {
        if ready && !done {
            NoticeBanner(icon: "info.circle.fill", text: text, actionTitle: String(localized: "知道了")) {
                withAnimation(.snappy) { done = true }
            }
            .transition(.opacity)
        }
    }
}
