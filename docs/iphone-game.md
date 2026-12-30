# iPhone 游戏上架

单独的 App：**Badminton Together**，包名 `rsvp.badie.game`，桌面名 Badminton，iPhone 和 iPad，iOS 15 起。代码在 `Badie-Game-Unity/`。

和网页共用账号、存档、点数、对手池，所以**网页和 iPhone 要同一天上**：线上的数据库和网页先是新的，App 才能提交审核。

## 只有人能做的（苹果的接口不给做）

1. 包名注册好以后（下面的 `register`），在 App Store Connect 点“新建 App”：iOS，名字 Badminton Together，主要语言 English (U.S.)，包名选 `rsvp.badie.game`，SKU `badie-game`，完全访问。
2. developer.apple.com → Identifiers → `rsvp.badie.game` → Sign in with Apple 右边的 Edit → 选 “Group with an existing primary App ID” → `com.badie.app`。不归到一组，注销账号时撤不了苹果那边的授权。
3. 付费 App 协议、税务、银行：App Store Connect →“商务”。没签好内购卖不了（Badie App 的打赏如果已经在卖，就是签好了）。
4. App 隐私（网页上填，和 `Assets/Game/Editor/Store/PrivacyInfo.xcprivacy.txt` 一致）：不追踪。都选“和身份关联、用于 App 功能”：Email Address、User ID、Purchase History、Gameplay Content。
5. Supabase → Authentication → Sign In / Providers → Apple → Client IDs。保留首位的 `com.badie.web` 和已有的 `com.badie.app`，缺少 `rsvp.badie.game` 时在末尾追加再保存。已配置管理凭据和项目编号的环境也可以在仓库根目录运行 `node supabase/scripts/apple_clients.mjs --repair`，它只更新原生客户端列表并回读验证。现有 TestFlight 包可直接重试。每月轮换的工作流也要使用新版，避免删掉游戏标识。
6. 提交审核前，把三档点数勾进这个版本（第一次卖内购要跟着版本一起审），再点“提交以供审核”。

## 我能跑的（都会动苹果账号，先问）

标签推上去就跑，日志在 Actions 里：

| 标签 | 做什么 |
|---|---|
| `ios-game-store-register-1` | 注册包名，开苹果登录、关联域名、内购 |
| `ios-game-store-text-1` | 10 种语言的名字、副标题、描述、关键词，分类，年龄分级，免费，除中国大陆外都上 |
| `ios-game-store-points-1` | 三档点数：3,000 / 8,000 / 18,000 点，$1.99 / $4.99 / $9.99 |
| `ios-game-store-shots-1` | 商店截图，10 种语言，iPhone 和 iPad 各 7 张 |
| `ios-game-upload-1` | 编译、签名、上传构建（先导出真机工程：`Ios.Build -sdk device`，传到草稿 release `ios-game-build`） |
| `ios-game-store-attach-1` | 等构建处理完，挂到 1.0.0 上，填审核信息 |

不提交审核，那一下由人点。中国大陆的手机游戏要版号，先不上那个区。

## 文件

- `Store/listing.json`：商店页的字和截图标题。字数上限：名字、副标题 30，关键词 100，推广文字 170。
- `Store/frames.mjs`：给截图配标题。`Store/asc_game.py`：上面那几步。
- `Assets/Game/Editor/Ios.cs`：导出时设名字、图标、开屏、权限、隐私清单，不靠编辑器里点。
- 审核信息里的联系人和演示账号用 Badie App 填过的那份（同一套账号）。
- Google 登录先藏着（`Account.Google = false`）：它的客户端号是绑包名的，要在 Google Cloud 给 `rsvp.badie.game` 新建一个 iOS 客户端号，加进 Supabase，再填进 `Account.Client`。原来用 Google 登录 Badie 的人，可以先用同一个邮箱“忘记密码”设一个密码登录。
