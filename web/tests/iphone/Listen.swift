// 一个只有网页的小 App：在 iPhone 模拟器里打开小游戏，替人点开打，每两秒报一次声音。
// iPhone 上的 Chrome 也是这样装着苹果的网页内核。evaluateJavaScript 里点的，内核当作手指点的
import SwiftUI
import WebKit

func say(_ s: String) {
    print("LISTEN \(s)")
    fflush(stdout)
}

struct Page: UIViewRepresentable {
    func makeUIView(context: Context) -> WKWebView {
        let c = WKWebViewConfiguration()
        c.allowsInlineMediaPlayback = true
        c.mediaTypesRequiringUserActionForPlayback = .all
        let js = try! String(contentsOf: Bundle.main.url(forResource: "listen", withExtension: "js")!, encoding: .utf8)
        c.userContentController.addUserScript(WKUserScript(source: js, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        let web = WKWebView(frame: .zero, configuration: c)
        let site = ProcessInfo.processInfo.environment["SITE"] ?? "https://badie.rsvp"
        web.load(URLRequest(url: URL(string: site + "/arena/")!))
        Task { @MainActor in await drive(web) }
        return web
    }

    func updateUIView(_ view: WKWebView, context: Context) {}

    @MainActor func ask(_ web: WKWebView, _ js: String) async -> String {
        await withCheckedContinuation { done in
            web.evaluateJavaScript(js) { value, error in
                done.resume(returning: (value as? String) ?? "error \(error.map { "\($0)" } ?? "nil")")
            }
        }
    }

    @MainActor func press(_ web: WKWebView, _ text: String) async {
        for _ in 0..<90 {
            if await ask(web, "window.press ? press('\(text)') : 'no'") == "yes" { return say("pressed \(text)") }
            try? await Task.sleep(nanoseconds: 1_000_000_000)
        }
        say("no button \(text): " + (await ask(web, "document.body.innerText.slice(0, 300)")))
    }

    @MainActor func drive(_ web: WKWebView) async {
        try? await Task.sleep(nanoseconds: 4_000_000_000)
        for name in ["plain", "auto", "playback", "interactive", "late"] {
            say(await ask(web, "trial('\(name)')"))
            try? await Task.sleep(nanoseconds: 1_500_000_000)
            say(await ask(web, "told()"))
        }
        say(await ask(web, "poke('late')"))
        try? await Task.sleep(nanoseconds: 1_500_000_000)
        say(await ask(web, "told()"))
        _ = await ask(web, "Object.values(trials).forEach((c) => c.close()); 'closed'")
        await press(web, "Play the game")
        say(await ask(web, "hear('after play')"))
        await press(web, "Play Aino")
        say(await ask(web, "hear('after Aino')"))
        for i in 0..<30 {
            try? await Task.sleep(nanoseconds: 2_000_000_000)
            _ = await ask(web, "key('ArrowUp')")
            say(await ask(web, "hear('\(i)')"))
        }
        say("done")
    }
}

@main struct ListenApp: App {
    var body: some Scene { WindowGroup { Page().ignoresSafeArea() } }
}
