// 苹果内购（StoreKit 2）。C# 那边（App/Shop.cs）叫这里做事，结果放进一个队列，那边每隔一会儿来取一条 JSON：
//   {"k":"products","open":true,"list":[{"id":"…","price":"$1.99"}]}   open=false：这台手机不能买（家长关了、中国大陆的商店）
//   {"k":"bought","id":"2000…","product":"…","jws":"…"}                苹果收了钱。送服务器记上账，再叫 BadieShopFinish
//   {"k":"pending"} {"k":"cancelled"} {"k":"failed"}                   等家长同意、自己取消了、没成
//   {"k":"refund","went":"asked|cancelled|failed"}
// 没叫过 Finish 的交易，苹果每次打开 App 都会再给一遍：断网、App 被关掉都不会丢
import Foundation
import StoreKit
import UIKit

private actor BadieShop {
    static let one = BadieShop()

    private var products: [String: Product] = [:]
    private var unfinished: [UInt64: Transaction] = [:]
    private var listening: Task<Void, Never>?
    private var buying = false

    /// 打开 App 就要开始听：家长同意了、别的手机上买的、上次没收尾的，都从这里来
    func listen() {
        guard listening == nil else { return }
        listening = Task.detached(priority: .background) {
            for await result in Transaction.updates { await BadieShop.one.took(result) }
        }
        Task.detached {
            for await result in Transaction.unfinished { await BadieShop.one.took(result) }
        }
    }

    func load(_ ids: [String]) async {
        // 中国大陆的游戏内购要版号，没有就不卖
        let country = await Storefront.current?.countryCode ?? ""
        guard AppStore.canMakePayments, country != "CHN", let found = try? await Product.products(for: ids), !found.isEmpty else {
            BadieShopQueue.put(["k": "products", "open": false])
            return
        }
        for product in found { products[product.id] = product }
        BadieShopQueue.put(["k": "products", "open": true, "list": found.map { ["id": $0.id, "price": $0.displayPrice] }])
    }

    func buy(_ id: String, for user: String) async {
        guard !buying, let product = products[id], let token = UUID(uuidString: user) else {
            BadieShopQueue.put(["k": "failed"])
            return
        }
        buying = true
        defer { buying = false }
        do {
            switch try await product.purchase(options: [.appAccountToken(token)]) {
            case .success(let result): took(result)
            case .pending: BadieShopQueue.put(["k": "pending"])
            case .userCancelled: BadieShopQueue.put(["k": "cancelled"])
            @unknown default: BadieShopQueue.put(["k": "failed"])
            }
        } catch {
            if case StoreKitError.userCancelled = error { BadieShopQueue.put(["k": "cancelled"]) } else { BadieShopQueue.put(["k": "failed"]) }
        }
    }

    /// 手机上核对没核对过都送服务器：算不算数由那边看签名决定
    private func took(_ result: VerificationResult<Transaction>) {
        let transaction = result.unsafePayloadValue
        unfinished[transaction.id] = transaction
        BadieShopQueue.put(["k": "bought", "id": String(transaction.id), "product": transaction.productID, "jws": result.jwsRepresentation])
    }

    func finish(_ id: UInt64) async {
        guard let transaction = unfinished.removeValue(forKey: id) else { return }
        await transaction.finish()
    }
}

/// 打开苹果的退款单子
@MainActor
private func badieShopRefund(_ id: UInt64) async {
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
    guard let scene = scenes.first(where: { $0.activationState == .foregroundActive }) ?? scenes.first else {
        BadieShopQueue.put(["k": "refund", "went": "failed"])
        return
    }
    do {
        let status = try await Transaction.beginRefundRequest(for: id, in: scene)
        BadieShopQueue.put(["k": "refund", "went": status == .success ? "asked" : "cancelled"])
    } catch {
        BadieShopQueue.put(["k": "refund", "went": "failed"])
    }
}

/// 等着 C# 来取的话
private enum BadieShopQueue {
    private static let lock = NSLock()
    private static var waiting: [String] = []

    static func put(_ event: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: event), let text = String(data: data, encoding: .utf8) else { return }
        lock.lock()
        waiting.append(text)
        lock.unlock()
    }
    static func next() -> String {
        lock.lock()
        defer { lock.unlock() }
        return waiting.isEmpty ? "" : waiting.removeFirst()
    }
}

@_cdecl("BadieShopListen")
public func BadieShopListen() {
    Task { await BadieShop.one.listen() }
}

/// ids：逗号隔开
@_cdecl("BadieShopLoad")
public func BadieShopLoad(_ ids: UnsafePointer<CChar>) {
    let all = String(cString: ids).split(separator: ",").map(String.init)
    Task { await BadieShop.one.load(all) }
}

@_cdecl("BadieShopBuy")
public func BadieShopBuy(_ id: UnsafePointer<CChar>, _ user: UnsafePointer<CChar>) {
    let product = String(cString: id)
    let buyer = String(cString: user)
    Task { await BadieShop.one.buy(product, for: buyer) }
}

@_cdecl("BadieShopFinish")
public func BadieShopFinish(_ id: UnsafePointer<CChar>) {
    guard let number = UInt64(String(cString: id)) else { return }
    Task { await BadieShop.one.finish(number) }
}

@_cdecl("BadieShopRefund")
public func BadieShopRefund(_ id: UnsafePointer<CChar>) {
    guard let number = UInt64(String(cString: id)) else { return }
    Task { await badieShopRefund(number) }
}

/// 取一条；没有就是空的。C# 收到以后会 free，要给 malloc 出来的
@_cdecl("BadieShopNext")
public func BadieShopNext() -> UnsafeMutablePointer<CChar>? {
    strdup(BadieShopQueue.next())
}
