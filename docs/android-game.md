# 安卓游戏上架（先上 TapTap）

2026-12-29 定的：安卓先上 TapTap，国内版和国际版同时上；Google Play 往后。同一个 Unity 工程（`Badie-Game-Unity/`）打两个包。

| | 国际版（taptap.io） | 国内版（taptap.cn） |
|---|---|---|
| 包名 | `rsvp.badie.game` | `rsvp.badie.game.cn` |
| 内容 | 和 iPhone 一样：登录、联机、排行榜 | 单机：和电脑打、训练、锦标赛、更衣室；存在本机，包里没有上网权限 |
| 点数 | 先不卖；以后走 TapTap 自己的付款（TapPayments，开发者拿 88%，要商家账号，个人能不能开没写清） | 只能打球赚。没有版号不能有内购 |
| 广告 | 先不放。只在 TapTap 上架的 App，AdMob 会限量 | 不放 |
| 上架方式 | 正常上架，只收 APK，要有英文介绍 | “正式上线 试玩版”，不要版号 |

两边的账号、应用互不相通，要各注册、各建一个应用。

国内版不做联机的原因：没有版号的联网游戏备案要 TapTap 的“测试游戏核准辅助证明”，签了以后只能在 TapTap 测试，不能发别的安卓渠道，会和国际版冲突。

## 打包

```
Unity -batchmode -quit -projectPath Badie-Game-Unity -buildTarget Android \
  -executeMethod Badie.Editor.Android.Build -to 文件.apk -flavor global|cn -code 第几版
```

一个约两分钟，三十多 MB。`-code` 每次上传都要比上次大。打完会改 `ProjectSettings.asset`，放回原样再提交。国内版的开关是 `BADIE_CN`，单机的实现在 `App/Alone.cs`，实名认证的位置留在 `RealName.Check`。

## 上架前还要做的

- 正式签名：现在是调试签名，TapTap 不收。密钥只放用户自己手里和 GitHub Secrets，不进仓库；丢了就再也更新不了。
- 正式签名定了以后，国际版点链接打开 App 要在网站上放 `assetlinks.json`。
- 国内版：接不接 TapTap 的实名和防沉迷、要不要备案，等客服答复。隐私政策要有中文页面，主体名称和开发者一致。
- 国内版挡板上还有两句英文（find your court、put your name down），名字“一起打羽毛球”是暂定的。
- 真机：两个包都没在安卓手机上装过。

## 素材（国内版的尺寸更全，两边都按它做）

图标 512×512，不自己切圆角；截图至少 3 张，横竖一致；宣传图 1920×1080，只能写游戏名；实机录屏 15 秒以上，前 5 秒就要看到打球，不加片头和字幕。国际版另要 1920×1080 的封面，视频不超过 1 分钟。文案里不写联系方式、外链、真人姓名。
