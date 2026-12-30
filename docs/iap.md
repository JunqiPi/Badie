# iPhone 游戏的内购（点数）

iPhone 游戏里买点数走苹果内购，网页走 Stripe（见 `game-points`）。两边是同一种点数、同一张订单表 `game_orders`、同一个存档。

## 产品

都是**消耗型**（Consumable），在 App Store Connect 里建。编号一个字都不能差，建了以后不能改、删了也不能再用。

| 产品编号 | 点数 | 美国价 |
| --- | --- | --- |
| `rsvp.badie.game.points.1000` | 3,000 | $1.99 |
| `rsvp.badie.game.points.3000` | 8,000 | $4.99 |
| `rsvp.badie.game.points.7500` | 18,000 | $9.99 |

编号里的数字只是代号，和给几点不一样。清单在 `supabase/functions/game-apple/products.ts`，手机打开时来问，所以加一档不用更新 App。每档多少点要和网页的（`game-points/prices.ts`）一样，测试会比对。别国的价钱由苹果按美国价换算，App 里显示的是苹果给的写法。

## 一笔怎么走

1. 手机问服务器卖哪几样，再问苹果多少钱。苹果说不能买（家长关了、中国大陆的商店、产品还没好）时，买的入口不出现。
2. 点一包：没登录先登录。用户编号写进交易里（`appAccountToken`）。
3. 苹果收钱，给一张签过名的交易。手机送到 `game-apple`。
4. 服务器核对签名（证书一路核到 Apple Root CA - G3）、包名、环境、产品编号，按交易里写的用户编号加点数。同一笔只加一次。
5. 服务器说好了，手机才跟苹果说“给了”。没说之前断网、关掉 App，下次打开苹果会再给一遍，接着送。
6. 退款：苹果发通知来，点数收回；花掉了的记欠账（`owed`），以后挣到先还。退款撤回了，点数还回去。

苹果买的只能找苹果退：“购买记录”里点“退款”开的是苹果的单子。

## 沙盒

TestFlight 和审核员买的是沙盒，不花钱，点数照样到账：审核员买了看不到点数会被拒。

- 订单编号 `aps_` 开头，`sandbox` 列是真；真钱的是 `ap_`。算收入时加 `where not sandbox`。
- 每个账号 30 天最多 100,000 点，不占一天五次的数。

## 后台设置

函数的 Secrets，都可以不填：

| 名字 | 用处 |
| --- | --- |
| `APPLE_GAME_BUNDLE` | 包名，不填是 `rsvp.badie.game`。换了包名一定要填，不然每一笔都会被当成别的 App 的 |
| `APPLE_PAUSED` | 填 `on` 停卖，App 里买的入口消失。付过的照样到账 |
| `APPLE_SANDBOX` | 填 `off`，沙盒的不给点数。送审期间不要关 |

App Store Connect 的 App Information 页，App Store Server Notifications 的 Production 和 Sandbox 两个地址都填 `https://<项目>.supabase.co/functions/v1/game-apple`，选 Version 2。

## 测试

- 签名、到账、退款：`deno test --allow-env --allow-read supabase/functions/`。证书链是测试自己造的假的。
- 数据库：`supabase/tests/game_apple.test.sql`。
- 界面：`Shell.Drive` 加 `-fake`，三包都是假的，点了一秒多就到账。
- 真的买：只能在 iPhone 上，用 TestFlight 或沙盒账号。送审前要走一遍：买一包、买的时候断网再打开、取消、在“购买记录”里申请退款。

## 相关文件

`Assets/Game/Plugins/iOS/Shop.swift`（StoreKit 2）、`Assets/Game/App/Shop.cs`（流程和两个页面）、`Assets/Game/Editor/IosShop.cs`（Xcode 里的 Swift 设置）、`supabase/functions/game-apple/`、`supabase/migrations/20270114000000_game_apple.sql`。
