# 羽毛球游戏对标：画风、手机体验、球类手感

查于 2026-12-28。用途：iPhone 版（Unity 6，竖屏为主、横屏也能打）照着做、照着验收。

**每条前面的记号**

- 【官】开发者或厂商自己讲的（会议演讲报道、官方采访、官方文档）
- 【媒】媒体评测、报道　【评】玩家自己写的评价　【拆】第三方拆解
- 【量】从本仓库网页版的文件和代码里量出来的
- 【推】我们自己推算或定的目标，不是别人的数据
- 链接后面带 †：原页打不开或没有打开，只看到搜索结果里的摘录，引用前要再核一次

页面大多用网页摘要工具读的；人物面数、骨骼、描边这几条关键数字另外要了原文句子核对过。

---

## 一、选哪三款

| 角色 | 选谁 | 一句话理由 |
|---|---|---|
| 画风主标杆 | **Hi-Fi RUSH**（2023，Tango Gameworks） | 卡通着色、墨线、硬边影子、荧光配色全对得上，动画拿了 BAFTA，做法开发者讲得最全 |
| 手机体验主标杆 | **Clash Royale 皇室战争**（2016，Supercell） | 竖屏、单手、对手在上我在下，和我们的场子一个摆法；苹果拿它当新手引导的范例 |
| 球类手感主标杆 | **Mario Tennis Aces**（2018，Camelot） | 球拍、球网、蓄力、球路颜色都是同一类问题；震动是拿真球拍量出来的 |

三个副标杆，补主标杆没有的部分：

- **学園アイドルマスター（学マス，2024）**：Unity 做的手机卡通人物，公开了最细的一套数字。人物“细到什么程度”按它比。
- **Lethal League Blaze（2018）**：击球停顿和“越打越快”的爽感。
- **Brawl Stars 荒野乱斗**：横屏双拇指操作；它从竖屏改横屏的经过是我们的前车之鉴（见第五节）。

### 候选逐个看

“像 / 不像”是看画面的判断【推】，依据列单独给来源。

| 游戏 | 像在哪 | 不像在哪 | 依据 |
|---|---|---|---|
| **Hi-Fi RUSH** | 描边、两档硬影、网点和斜线、荧光色、人物比例接近真人 | 美漫味重，场景很满；主机游戏，不用管手机发热 | BAFTA 2024 最佳动画，另有艺术成就等提名 [BAFTA](https://www.bafta.org/games/awards/2024-nominations-winners)†；差评集中在关卡重复 [Rolling Stone](https://www.rollingstone.com/culture/rs-gaming/hifi-rush-video-game-review-1234674732/)† |
| Splatoon 3 | 荧光配色、街头味、发型就是剪影 | 没有墨线，材质偏真实反光，头身比更小 | 1196 万份（截至 2024-03）[Gematsu](https://gematsu.com/2024/05/switch-worldwide-sales-top-141-32-million-princess-peach-showtime-tops-1-22-million)† |
| Bomb Rush Cyberfunk | 硬影、街头、Unity 做的 | 故意做成老主机的低面数，和“更细”相反 | Steam 约 98% 好评 [tech4gamers](https://tech4gamers.com/bomb-rush-cyberfunk-positive-reviews-steam)† |
| Lethal League Blaze | 同一家工作室，球类对打，霓虹硬影 | 侧面 2D 视角 | SteamDB 约 96.9% 好评 [SteamDB](https://steamdb.info/app/553310/charts)† |
| 绝区零 | Unity 做、手机上能跑的高规格卡通人物，都市潮流味 | 人物更“二次元”，渐变和材质多，影子不够硬 | TGA 2024 最佳手游提名、App Store 2024 iPhone 年度游戏提名 [TechNode](https://technode.com/2024/11/29/lilith-games-afk-journey-and-mihoyos-zenless-zone-zero-nominated-for-iphone-game-of-the-year-2024/)† |
| Mario Tennis Fever / Aces | 球拍运动，手感直接可比 | 画风是立体玩具感，没有描边 | Aces 428 万份（截至 2021-12）[Nintendo Life](https://nintendolife.com/guides/best-selling-nintendo-switch-games-every-first-party-title-to-pass-one-million-sales)†；Fever 媒体均分 76（111 家）[Metacritic](https://legacy.prod.metacritic.com/game/nintendo-switch-2/mario-tennis-fever/critic-reviews)†，2026-05 时未到 100 万份 [OpenCritic](https://opencritic.com/news/30890/mario-tennis-fever-hasnt-sold-1-million-copies-yet-and-thats-no-surprise-at-70)† |
| Nintendo Switch Sports | 真有羽毛球；人物头手偏大 | 塑料公仔质感，无墨线 | 1627 万份（截至 2025-03）[Gematsu](https://www.gematsu.com/2025/05/switch-worldwide-sales-top-152-12-million-donkey-kong-country-returns-hd-tops-1-27-million)† |
| Omega Strikers | 球类对打，配色亮，手机 + PC | 俯视小人，看不到人物细节；上线不到一年宣布停更 | 画风“约 75% 动漫、25% 欧美”【官】[DroidGamers](https://www.droidgamers.com/?p=86729)†；[停更](https://tech4gamers.com/what-happened-to-omega-strikers)† |
| Knockout City | 投球对打，造型夸张 | 质感偏塑料黏土，没有描边；已宣布关服 | [Gameranx](https://gameranx.com/updates/id/439805/article/knockout-city-dev-talks-closure-of-game/)† |
| Rocket League Sideswipe | 手机实时球类的操作标准 | 没有人物，横屏 | 媒体均分 86，用户 8.3（只有 14 人评）[Metacritic](https://legacy.prod.metacritic.com/game/ios/rocket-league-sideswipe)† |
| 全明星街球派对 | 手机 3 对 3 篮球，潮流人物 | 描边弱；操作按钮多 | App Store 4.8（4.6 万评），包 3.8 GB [App Store](https://apps.apple.com/us/app/dunk-city-dynasty/id1555216030) |
| 排球少年!! FLY HIGH | 手机卡通球类，扣球有特写 | 抽卡，自动打的成分大 | 玩家夸画面、嫌玩法 [App Store](https://apps.apple.com/app/id6737688139)† |
| Tennis Clash | 竖屏、点着走、滑着打，玩法最接近我们 | 偏写实，没有风格 | 4.6（48 万评）[App Store](https://apps.apple.com/app/id1346179411)；Google Play 5000 万+下载 [GameAnalytics](https://gameanalytics.com/blog/how-tennis-clash-scored-a-golden-set/) |
| Stumble Guys | 手机派对游戏 | 软萌公仔，和我们画风不沾边 | 没往下查 |

手机上专做羽毛球的（Badminton Clash 3D、Badminton League 等）没有一款能当标杆：玩家骂的是广告、花钱变强、滑了没反应、打到一半掉线【评】[App Store](https://apps.apple.com/us/app/id6444045683)†。**这个位置是空的。**

---

## 二、人物到底怎么做的

### 2.1 数字放在一起看

| | 平台 / 年份 | 面数 | 骨骼 | 贴图 | 脸 |
|---|---|---|---|---|---|
| Hi-Fi RUSH【官】 | 主机，2023 | 主角类 **10–15 万（含描边外壳）**；敌人 2–10 万；大 Boss 20–60 万 | 没讲 | 分三层 UV：底色和影色、线、高光；尺寸没讲 | 脸影用阈值贴图；表情数没讲 |
| 学マス【官】 | 手机 Unity，2024 | **约 6 万**：头发 2.3–2.6 万、脸 8,200、身体 2.5–2.6 万 | **321 根**，其中约 200 根是附加骨 | 8 类、约 30 张；尺寸没讲 | 网格五官，**100 多个形变目标**；眼、舌用骨骼 |
| 赛马娘【官】 | 手机 Unity，2021 | 近 2 万 | 约 160 | 约 20 张，6 个材质 | 眉、眼、口三组自由组合，另有漫画眼、三种泪、两档脸红、脸色发青 |
| 罪恶装备 Xrd【官】 | 街机，2014 | 约 4 万 | Sol 约 460，最多约 600 | 全场景 ≤160 MB | 头部约 170 根骨，其中约 70 根做表情 |
| **我们的网页版**【量】 | 网页，2026 | **约 2.7 万**（不含描边） | 47（23 根主骨 + 24 根扭转骨） | 脸是一张 512 画布 | 平面贴图五官，5 种情绪 |

来源：[CGWORLD Hi-Fi RUSH 第 1 篇](https://cgworld.jp/article/202306-hifirush01.html)、[CGWORLD 学マス](https://cgworld.jp/article/202410-cedec-imas.html)、[Famitsu 学マス](https://www.famitsu.com/article/202408/15047)、[Game Watch 赛马娘](https://game.watch.impress.co.jp/docs/kikaku/1366154.html)、[4Gamer Xrd](https://www.4gamer.net/games/216/G021678/20140703095/)、[Famitsu Xrd](https://www.famitsu.com/news/201503/08073525.html)

**照这张表看，我们差在哪【量】**

- 面分错了地方：鞋（鞋面 3,032 + 鞋底 1,324 + 鞋带 4,480）共 8,836 面，占全身三分之一；**整个头只有 2,004 面**，不到学マス一张脸的四分之一。
- 头发、衣摆、短裤、手指**一根骨头都没有**，全是硬的。这是“看着不够细”最大的原因，比贴图重要。
- 描边、两档着色、边缘光、高光已经有了，底子是对的。

### 2.2 描边

- 【官】Hi-Fi RUSH：人物用反向外壳，**顶点色控制每一处的粗细**；衣褶里的线走第二层 UV，移 UV 就能调粗细。[CGWORLD](https://cgworld.jp/article/202306-hifirush01.html)
- 【官】罪恶装备 Xrd 的顶点色分工最清楚，可以直接抄：R = 这里多容易进阴影；G = 随镜头距离变粗的系数；**B = 往后推多少**（头发、鼻子下面不想要的线就埋掉）；A = 线粗，0.5 是标准，1 最粗，0 没有。[4Gamer 第 2 页](https://www.4gamer.net/games/216/G021678/20140703095/index_2.html)
- 【官】内部线（衣缝、肌肉）外壳法画不出来。Xrd 的做法：贴图上只画横平竖直的线，靠摆 UV 变成斜线曲线，放大也没有锯齿；线的粗细由 UV 占多宽决定。Hi-Fi RUSH 也用这套。[同上](https://www.4gamer.net/games/216/G021678/20140703095/index_2.html)
- 【官】赛马娘：**着色用一套法线，描边用另一套**，描边那套存在多出来的 UV 里，影子和线互不打架，尖角也不断线。[Game Watch](https://game.watch.impress.co.jp/docs/kikaku/1366154.html)
- 【官】学マス：描边的颜色、粗细、前后偏移都写在顶点色里，七项数据压进一组 RGBA。[CGWORLD](https://cgworld.jp/article/202410-cedec-imas.html)
- 【官】距离：BLUE PROTOCOL 说“什么距离都一样粗会别扭”，按镜头和画面比例调；它主要用后处理画线，下巴、嘴、耳朵、头发这些地方再补外壳。[GameBusiness](https://www.gamebusiness.jp/article/2021/09/13/19051.html)、[CGWORLD](https://cgworld.jp/feature/202011-cedec2020-bluep.html)
- 【官】Unity 自带的 Toon Shader 有现成的“最近距离给满、最远距离归零”、粗细贴图、往镜头后方偏移。[Unity 文档](https://docs.unity3d.com/Packages/com.unity.toonshader@0.13/manual/Outline.html)
- 【量】网页版已经是外壳法，按屏幕像素算粗细（基准 2.6，随距离乘 0.42–1.7），顶点上有粗细值。缺：往后推的那一项、两套法线、内部线。
- **查不到**：各家线宽到底是几个像素，没有人公开。

### 2.3 影子

- 【官】脸的影子不能靠法线。Hi-Fi RUSH：表情一大，只调法线影子就碎；改成**脸部阈值贴图**——在建模软件里让灯按等角度转一圈，每个角度出一张黑白图，再合成一张。[CGWORLD](https://cgworld.jp/article/202306-hifirush01.html)
- 【媒】用法：算脸朝向和灯的水平夹角，和贴图里的值比大小；灯从另一边来就把贴图左右翻。[机核整理的 GDC 演讲](https://www.gcores.com/articles/181912)
- 【官】身体的影子：手工改法线。衣服、头发从简单形状（比如圆柱）把法线转过来，影子就成块、不碎。[4Gamer](https://www.4gamer.net/games/216/G021678/20140703095/)
- 【官】赛马娘：所有控制贴图里，**影子那张对质量影响最大**，贴图时间大半花在它上面。[Game Watch](https://game.watch.impress.co.jp/docs/kikaku/1366154.html)
- 【官】影子要换色相，不只是压暗：皮肤影子偏红，衣服影子留住饱和度（Xrd）；BLUE PROTOCOL 专门存一份影色。
- 【官】BLUE PROTOCOL 的卡通面**不接**自己投给自己的影子，因为分辨率不够就很脏。Hi-Fi RUSH 主角有一盏专用的投影灯。[GameBusiness](https://www.gamebusiness.jp/article/2021/09/13/19051.html)、[CGWORLD 第 2 篇](https://cgworld.jp/article/202306-hifirush02.html)
- 【官】不用法线贴图：Xrd 不靠它；BLUE PROTOCOL 说压缩噪点会弄脏明暗交界。

### 2.4 高光和边缘光

- 【官】高光是画上去的，不是算准的：Xrd 按手绘习惯摆，领口、头发、脸颊的高光位置几乎固定，粗细随角度变，极端角度消失；金属的才跟着角度跑。[4Gamer 第 2 页](https://www.4gamer.net/games/216/G021678/20140703095/index_2.html)
- 【官】赛马娘：头发和金属的高光用遮罩直接画；边缘光也有遮罩，只留在有用的地方。学マス 的边缘光用模型**原来的**法线，不用改过的那套。
- 【官】BLUE PROTOCOL：边缘光从画面里抠边，保证粗细均匀。

### 2.5 头发、衣服、皮肤的动

- 【官】Hi-Fi RUSH：一串串骨头带物理（JointChainPhysics），头发和衣服分开调强弱，手 K 和物理可以按曲线混。[CGWORLD](https://cgworld.jp/article/202306-hifirush01.html)
- 【官】学マス：连一小缕碎发都给一条骨链；短袖、短裤也有骨头；大腿、小腿、上臂的皮肤会抖，而且是**左右抖**，不是上下抖。[CGWORLD](https://cgworld.jp/article/202410-cedec-imas.html)、[Inside Games](https://www.inside-games.jp/article/2024/08/31/158987.html)
- 【官】赛马娘早期“裙子没有布的软、头发动得硬”，最后和程序一起重定规格重做。早做，别留到最后。
- Hi-Fi RUSH 和学マス 公开讲的都是**骨链**；没看到哪一家说人物用了整块布料模拟。

### 2.6 脸

- 【官】两条路都有顶级作品：Xrd 用骨头（约 70 根）；学マス 用网格 + 100 多个形变，全员共用一套脸的布线。
- 【官】鼻子：正面只画一个黑点，侧面把点收进去、露出真鼻形（学マス）。
- 【官】漫画式的附加件（脸红、发青、汗、泪、转圈眼）用贴花和小物件加，不做进脸里。
- 【推】球场全景里脸只有几十个像素，现在的贴图五官够用；近景（选人、赢球、回放）才需要网格脸。两套按距离换。

### 2.7 动作

- 【官】Switch Sports 做了 650 多个动作，对比 Wii Sports 的约 30 个。[任天堂](https://www.nintendo.com/sg/interview/as8s/03.html)
- 【官】Hi-Fi RUSH：每 15 帧一拍，脚落地和定格姿势都卡在拍上；人物**不加动态模糊**，速度感靠特效。（原文写“15fps 为一拍”，120 拍/分下应是 30 帧制里的 15 帧【推】）
- 【官】罪恶装备逐帧手 K、不插值。我们用真人动捕，不学这条；能借的是**击球后把招牌姿势多留几帧**。

### 2.8 手机上的分档和帧率

- 【官】学マス：近处观众 3,000 面；群众 1,000 或 500 面；超过上限换成贴片。主角远近怎么分档没讲。[Famitsu](https://www.famitsu.com/article/202408/15047)
- 【官】Unity：每帧只用 65% 的时间，剩下的留给散热，60 帧就是**约 11 毫秒**。[Unity 博客](https://unity.com/blog/games/optimize-your-mobile-game-performance-tips-on-profiling-memory-and-code-architecture-from)†
- 【推】按同一比例，120 帧只有约 5.4 毫秒。
- 【官】参照：Xrd 一个画面约 80 万面（两人 25 万、背景 55 万），2014 年街机 720p 60 帧。[4Gamer](https://www.4gamer.net/games/216/G021678/20140703095/)
- **查不到**：学マス、绝区零、荒野乱斗在 iPhone 上的实测帧率和每帧耗时。

---

## 三、击球那一下

### 3.1 各家做了什么

- 【官】**震动用真的录**：Aces 的挥拍模式，把测量仪装在真球拍上、在公司网球场打，震动直接用录到的数据，还专门量了打到拍框的那种。[Nintendo Everything 译 Nintendo Dream](https://nintendoeverything.com/mario-tennis-aces-devs-on-the-games-mechanics-story-mode-how-new-characters-were-decided-name-more/4)
- 【拆】Aces 球路颜色就是打法：上旋红、切球蓝、平击紫、高吊橙、放短白。蓄力满能把对手顶退；还能花能量放慢时间去够球。[Mario Wiki](https://www.mariowiki.com/Mario_Tennis_Aces)
- 【官】Switch Sports：“人挥完了球才飞出去，玩家就觉得不跟手”。认对方向做到九成很快，**最后几个百分点最难**；十次里错一次，人就觉得不听使唤。测试时左、中、右每天各打 200 拍。[任天堂](https://www.nintendo.com/sg/interview/as8s/02.html)
- 【官】停顿的规矩（桜井政博讲大乱斗）：伤害越大停得越久，有上限；被打的人抖，**先大后小**；在地上左右抖、空中上下抖；判定框不跟着抖；抖的幅度按镜头远近调；攻击的人在停顿里也极慢地动一点。[Source Gaming 译](https://sourcegaming.info/2015/11/11/thoughts-on-hitstop-sakurais-famitsu-column-vol-490-1/)、[Nintendo Wire](https://nintendowire.com/news/2022/12/12/this-week-in-sakurai-12-5-12-11-fine-tuning-hit-stop-and-cheating-the-system/)
- 【拆】大乱斗的停顿公式约为“伤害 × 0.65 + 6”帧，15% 的一击停 15 帧，封顶 30 帧。[SmashWiki](https://www.ssbwiki.com/Hitlag)
- 【拆】Lethal League：停顿有专门的读条；蓄满和触击后再打，停顿变短。[社区 wiki](https://wiki.gbl.gg/w/Lethal_League/System)†
- 【媒】Lethal League Blaze 重击时画面闪、颜色反转，“像在现实上打穿了一个洞”。[PC Gamer](https://pcgamer.com/lethal-league-blaze-is-all-about-high-speed-murder-pong-and-absolutely-no-weak-shit)
- 【官】Hi-Fi RUSH：打对了又喊又震又加分，**打错了尽量低调**；敌人出手前一拍先给预兆。[Game Watch](https://game.watch.impress.co.jp/docs/news/1526392.html)
- **查不到**：Mario Tennis、Switch Sports、Tennis Clash 的停顿帧数，没有官方数字，也没找到可信的逐帧测量。

### 3.2 玩家夸什么、骂什么

| | 夸 | 骂 |
|---|---|---|
| Mario Tennis Aces【评】 | “系列里最好的网球手感”、拍子反应快 [Best Buy 买家](https://www.bestbuy.com/site/reviews/mario-tennis-aces-nintendo-switch/6193925?page=77)† | 联机卡、有人中途退；单人内容浅；特殊球太容易 |
| Mario Tennis Fever【评】【媒】 | 花样多，和朋友打热闹 | **慢、飘**：论坛玩家惋惜没了 Aces 的速度 [GameFAQs](https://gamefaqs.gamespot.com/boards/559167-mario-tennis-fever/81108842?page=1)†；评测说物理飘、不够准；特效停留太久盖住球 [ResetEra 汇总](https://www.resetera.com/threads/mario-tennis-fever-review-thread.1431010/) |
| Switch Sports 羽毛球【评】【媒】 | 有评测把它列为六项里的亮点 [TechRadar](https://www.techradar.com/features/nintendo-switch-sports-recaptures-the-spirit-of-wii-sports)† | Reddit 玩家：“没有细腻、没有技术、没有乐趣”；The Verge：“就是抡胳膊然后祈祷”，没告诉人怎么控方向和力量 [SVG](https://svg.com/849507/every-nintendo-switch-sports-game-ranked-worst-to-best) |
| Lethal League Blaze【评】 | “每一下都觉得有分量” [Metacritic 用户](https://legacy.prod.metacritic.com/game/pc/lethal-league-blaze/user-reviews)† | 没找到集中的差评 |
| Tennis Clash【评】 | 好上手、动作像真的 [App Store](https://apps.apple.com/app/id1346179411) | 匹配不公、不花钱上不去；觉得“球被动了手脚”；有人反映滑了不挥拍 |

**对我们的意思**

1. 最伤的一句是“我不知道为什么球飞到那儿”。落点必须看得出是自己选的，打偏了要当场告诉原因（早了 / 晚了 / 够不着）。
2. 慢和飘会被骂。球速照真实，停顿只给重球，平抽不停。
3. 特效不许盖住球。
4. 别卖“更强”。骂声最集中的就是这个。

---

## 四、震动（Core Haptics）

- 【官】苹果三条：**一看就知道是什么引起的；手感、画面、声音像同一件事；真有用才加**。弹球例子：短促、尖锐的单击，强度跟着撞击速度走；故意加一点延迟，“真球的错觉就完全没了”。[WWDC19 810](https://developer.apple.com/videos/play/wwdc2019/810)
- 【官】小球要轻、大球要重；用得太多“很快就会让人受不了”。[WWDC21 10278](https://developer.apple.com/videos/play/wwdc2021/10278)
- 【官】示例代码：速度压到 0–1 再换成强弱，配的声音音量 0.1–0.4。[苹果文档](https://developer.apple.com/documentation/corehaptics/playing-collision-based-haptic-patterns)
- 【官】必须能关；关了也要能好好玩。[HIG 震动](https://developer.apple.com/design/human-interface-guidelines/playing-haptics)
- 【官】好例子：PowerWash Simulator，每种喷头一种震法，2026 苹果设计奖入围词专门提到这点。[苹果设计奖](https://developer.apple.com/design/awards/)
- 【媒】反例：Rocket League Sideswipe 的手柄震动让人分心，有人专门写教程教怎么关。[TouchTapPlay](https://www.touchtapplay.com/how-to-turn-vibration-off-in-rocket-league-sideswipe/)†
- 【官】Unity 里用苹果自己的插件包，含 Core Haptics。[GitHub](https://github.com/apple/unityplugins)†（Unity 6 能不能直接用没查到，要实测）
- 【量】网页版一处震动都没有。

**我们的震动表【推，真机上再调】**

| 什么时候 | 强度 | 尖锐度 | 样子 |
|---|---|---|---|
| 网前轻放 | 0.25 | 0.8 | 一下很轻的点 |
| 高远、平抽 | 0.5 | 0.6 | 一下 |
| 打在甜区 | 0.7 | 0.9 | 一下，干脆 |
| 杀球 | 0.9 | 0.7 | 一下 + 60 毫秒衰减的余震 |
| 完美跳杀 | 1.0 | 0.5 → 0.9 | 起跳时渐强，击球前断掉，击球重一下，再一下轻的 |
| 打到拍框 | 0.6 | 0.2 | 闷的两下 |

对手击球、球落地、菜单滑动不震。以后可以照 Aces 的办法，把测量仪绑在真羽毛球拍上录甜区和拍框。

---

## 五、手机操作

### 5.1 竖屏还是横屏

- 【官】【媒】荒野乱斗起初是**竖屏**、点哪走哪。后来发现玩家明显偏爱摇杆，就只留摇杆，同时改横屏，因为横屏更好使摇杆。[Newsweek 2018](https://www.newsweek.com/brawl-stars-update-landscape-controls-upgrade-system-new-mode-838786)
- 【媒】第三方分析：竖屏视野窄、看不见谁打的，操作别扭。[拆解](https://gamedesigndiaries.wordpress.com/2024/05/22/brawl-stars-deconstruction-2024/) 改版当时老玩家很不满。[TouchArcade](https://toucharcade.com/2018/03/13/brawl-stars-landscape-update-angers-community/)†
- 【媒】皇室战争留在竖屏：常用的东西都在下半屏，一只手够得着。[The Rookies](https://discover.therookies.co/2020/02/24/game-design-ux-best-practices-detailed-breakdown-of-clash-royale/)†
- 【推】结论：**竖屏能成，条件是不放摇杆**。我们的人自己跑位、玩家只管打法和落点，正好合适；羽毛球场是长条，竖屏能把整个场放进去。哪天要加摇杆跑位，那种玩法应该只在横屏开。
- 【官】两个方向都支持的话，菜单也必须两个方向都能用。[HIG 游戏](https://developer.apple.com/design/human-interface-guidelines/designing-for-games)

### 5.2 按钮多大、放哪

- 【官】常用按钮至少 44×44 pt，次要的至少 28×28 pt；常用的放拇指边上，暂停之类放顶上；不压 Home 条和灵动岛；按下去要看得见，手指盖住也要看得见。[HIG 游戏操作](https://developer.apple.com/design/human-interface-guidelines/game-controls)
- 【媒】研究：手指点屏幕中间准（7 毫米够了），**角落不准，要 12 毫米**；75% 的人只用一个拇指点。[UXmatters](https://www.uxmatters.com/mt/archives/2017/03/design-for-fingers-touch-and-people-part-1.php)
- 【推】换算（460 ppi、3 倍屏，1 pt ≈ 0.166 毫米）：中间 ≥ 42 pt，**角落 ≥ 72 pt**。“起跳”在角落，按 72 做，不是 44。
- 【媒】安全区（pt）：iPhone 17 / Pro / Pro Max 竖屏上 62 下 34，横屏左右 62、上下 20；iPhone Air 竖屏上 68，横屏左右 68、下 29。要运行时读，不要写死。[Use Your Loaf](https://useyourloaf.com/blog/iphone-17-screen-sizes/)
- 【官】字最小 11 pt，默认 17 pt。[HIG 游戏](https://developer.apple.com/design/human-interface-guidelines/designing-for-games)

### 5.3 新手引导

- 【官】苹果：开场就能玩，别先放启动画面、菜单、协议；一次教一步；别在引导里求好评、求通知。[苹果 Onboarding for Games](https://developer.apple.com/app-store/onboarding-for-games/)
- 【官】苹果举的范例：皇室战争拆成**五段很短的教学**，越往后提示越少，让玩家自己证明学会了。[同上](https://developer.apple.com/app-store/onboarding-for-games/)
- 【媒】Tennis Clash 只有两个动作：滑着打、点着走；先到 7 分赢。[GameAnalytics](https://gameanalytics.com/blog/how-tennis-clash-scored-a-golden-set/)
- 【媒】荒野乱斗一局多在 2–3 分钟。[拆解](https://gamedesigndiaries.wordpress.com/2024/05/22/brawl-stars-deconstruction-2024/)

---

## 六、更细，但不丢卡通味

### 公认的做法

1. **细在剪影和动，不细在纹理。** 学マス 6 万面里头发占四成；Hi-Fi RUSH 的影子主要靠改法线和顶点色来控制。
2. **细节要有疏有密。** 【官】暴雪角色美术：有细节的地方旁边要留空，“别到处均匀地加细节和噪点”，不然找不到看点、看着累；看点那里更亮、对比更强。[80.lv](https://80.lv/articles/004adk-talking-about-stylized-character-art/)
3. **造型夸张，材质就得一起简化。** 研究：造型决定像不像真人，造型和材质风格差太远会让人不舒服；写实材质也不会让卡通造型更真。[Zell 等，SIGGRAPH Asia 2015](https://pub.uni-bielefeld.de/record/2772349)†
4. **每加一个新人物，定一个新表现。** 【官】罪恶装备 -STRIVE- 的规矩：造型、动作、特效里至少一样是没做过的。[CGWORLD](https://cgworld.jp/special-feature/202508-asw.html)
5. 细节做成真的形状：学マス 把衣缝、里子、鞋底、发梢都建出来，不是画的。

### 常见的错

| 错 | 看着什么样 | 怎么办 |
|---|---|---|
| 描边远近一样粗 | 远处的人糊成黑团 | 按屏幕算粗细并设上下限；远处先关内部线，再减脸上的线 |
| 每缕头发都描边 | 头顶一团黑 | 用顶点上的“往后推”把里面的线埋掉，只留外圈 |
| 描边和着色用同一套法线 | 影子对了线就断，线对了影子就脏 | 两套法线 |
| 脸的影子靠光算 | 一做表情影子就碎 | 脸部阈值贴图 |
| 加法线贴图、毛孔、布纹 | 明暗交界起毛，像塑料，也容易吓人 | 不用；要褶子就建形状或画线 |
| 自己投影给自己 | 锯齿、脏块 | 人物身上只用画好的影子；地面和拍子的投影单独做 |
| 网点、斜线到处铺 | 【官】Hi-Fi RUSH 早期亮处全是网点、暗处全是斜线，玩起来分心，后来只绑在特定光上 | 只给观众席和得分瞬间，不上人脸 |
| 时间性抗锯齿 | 【官】线会“化掉”，约糊掉一个像素 | 用 MSAA；或把线标出来单独处理 |
| 人物加动态模糊 | 墨线糊掉 | 挥拍用画出来的弧光，不用模糊 |
| 人很细，动作很硬 | 越像真人越怪 | 动作用真人动捕，先补手指、头发、衣摆，再加面 |

---

## 七、先做哪几样

【推】按“看得出来的差别 ÷ 花的功夫”排：

1. 头从 2,004 面提到 1.2 万以上（脸 8,000），鞋带从 4,480 减到 1,200。
2. 头发、衣摆、短裤、马尾上骨链；手指分开。
3. 脸部阈值贴图；影色按皮肤、布、头发各给一套。
4. 描边补“往后推”和第二套法线；衣服、球鞋的内部线用摆 UV 的办法做。
5. 震动表接上，和声音、画面同一帧。
6. 近景换网格脸，5 种情绪加到 24 种。

---

## 八、总表

右栏都是我们定的目标【推】。标“真机”的，用能找到的最旧的支持机型和一台 ProMotion 机型各测一次。

| 项目 | 标杆是谁、做到什么程度 | 我们要达到（量得出或看得出） |
|---|---|---|
| 近景人物面数 | 学マス 约 6 万（手机）；Hi-Fi RUSH 10–15 万含外壳（主机） | 不含描边 6.5–7.5 万，含描边 ≤15 万；头和头发占一半以上；鞋 ≤12% |
| 比赛中人物面数 | 没公开 | 近端自己 3–3.5 万，远端对手 1.5–2 万；换档时盯着看也看不出跳变 |
| 骨骼 | 学マス 321；Xrd 400–600 | 近景 ≥200：手指 30、头发 ≥30、衣裤 ≥30、扭转 24 以上、眼和下巴；比赛档 ≤120 |
| 会动的东西 | 学マス 连碎发、短裤、皮肤都动 | 他们有的都有，再加：拍杆弯、拍线抖、羽毛球裙被压、鞋底扭；急停后头发和衣摆在 0.3–0.6 秒内停稳，不穿身体 |
| 手 | 没公开 | 五指分开；握拍缝隙 ≤2 毫米；正手、反手、网前握法看得出不同 |
| 脸 | 学マス 100+ 形变；赛马娘 眉眼口三组组合 | 近景形变 ≥60，叫得出名字的表情 ≥24；静音看 1 秒，10 个人里 8 个说得对情绪 |
| 脸影 | Hi-Fi RUSH 阈值贴图 | 灯绕头一圈，任何角度影子都是一整块，没有碎点；做最大表情时也一样 |
| 明暗 | Hi-Fi RUSH、Xrd 两档硬边 | 交界宽 ≤2 个屏幕像素；影色和亮色的色相差 ≥10°；不许出现灰影 |
| 外描边 | 顶点色控粗细、随距离变 | 3 倍屏上近景 4–6 像素、比赛中近端 3–4、远端不低于 2；同一人最粗处 ≥ 最细处 2 倍 |
| 内部线 | Xrd、Hi-Fi RUSH 摆 UV | 放大到脸占满屏也没锯齿；远端对手关掉脸内线；缩到 120 像素高仍认得出是谁 |
| 高光、边缘光 | Xrd 手摆；赛马娘用遮罩 | 头发一道完整高光带；边缘光只在背光一侧；眼睛高光任何角度都在 |
| 贴图 | 约 20–30 张一人，尺寸没公开 | 近景脸 1024、身体 2048 两张以内；整个人显存 ≤25 MB |
| 剪影 | — | 全涂黑，6 个人物 10 个人里 9 个认得出；击球瞬间看黑影分得出杀、高远、放网、反手 |
| 动作数量 | Switch Sports 650+（六项运动） | 羽毛球一项 ≥150 段真人动捕；同一种球连看 5 拍不重样；脚着地滑动 ≤1 厘米 |
| 观众 | 学マス 500–3,000 面 + 贴片 | 近排 ≤1,000 面，远处贴片，全场绘制 ≤20 次 |
| 跟手 | 任天堂：挥完球才飞就是不跟手 | 手指过线到画面有反应 ≤3 帧（60 帧下 50 毫秒）；声音、震动、火花和击球画面差 ≤1 帧 |
| 认得准 | 任天堂早期 80–90%，90–95% 不难，之后每个百分点都难 | 左、中、右各滑 200 次，方向和打法认对 ≥98% |
| 停顿 | 大乱斗：15% 伤害停 15 帧，封顶 30；网球类没公开 | 现在完美杀球 75 毫秒。改三档：平常 0、甜区 33、完美跳杀 100–117 毫秒（6–7 帧）；停顿中拍子仍慢慢往前；联机时只停画面不停球 |
| 抖动 | 桜井：先大后小、按远近调 | 只转镜头不挪位置；0.35 秒内停；有“减少晃动”开关 |
| 球路 | Aces 一种球一个颜色 | 只看尾巴 10 次认对 9 次打法；尾巴和火花任何时候不盖住球；色弱模式下仍分得清 |
| 失手反馈 | Hi-Fi RUSH 失败低调；Switch Sports 被骂“不知道为什么” | 0.3 秒内告诉早 / 晚 / 够不着；新手打 10 球能说出上一个球为什么丢 |
| 击球声 | Aces 用真球拍 | 甜区、偏、拍框、放网四类一听就分得出，每类 ≥6 条不连着重复 |
| 震动 | 苹果三条；PowerWash 一种喷头一种震法 | 六种震法闭眼分得出 4 种；对手击球不震；可关，也可调强弱 |
| 竖屏布局 | 皇室战争：单手、常用在下半屏 | 整个场和两个人都在画面里；两个拇指放好后，球路和对手不被挡 ≥95% 的时间；单手能打完一局 |
| 横屏布局 | 荒野乱斗：左手方向、右手出手 | 转过来 ≤0.5 秒重排，不断局；左右各让 62–68 pt；操作和竖屏同一套，不用重学 |
| 按钮 | 苹果 44 pt；研究说角落 12 毫米 | 角落 ≥72 pt，其余 ≥44 pt；误按率 ≤1% |
| 新手引导 | 皇室战争五段短教学；苹果：开场就玩 | 装好打开到打第一拍 ≤15 秒，不先登录；3 段共 ≤90 秒；第一局就能赢一分；能跳过、能重看 |
| 一局多长 | 荒野乱斗 2–3 分钟；Tennis Clash 先到 7 分 | 默认一局 2–3 分钟；随时能暂停，切出去再回来不丢分 |
| 帧率 | Unity：60 帧用 11 毫秒以内 | 真机：60 帧档每帧 ≤11 毫秒；ProMotion 开 120 时 ≤5.4；连打 20 分钟掉帧 <1%，屏幕不因发热变暗 |
| 包大小 | 荒野乱斗 2.2 GB；街球派对 3.8 GB | ≤300 MB，不二次下载就能打 |
| 花钱 | 手机网球、羽毛球类被骂得最狠 | 只卖外观；不卖属性；打球中途不放广告 |
| 联机 | Aces 的主要差评 | 对方 100 毫秒延迟时，自己这边击球仍当场有反应；掉线 10 秒内能接回 |
| 整体画风 | Hi-Fi RUSH | 截图和它并排，10 个人里 8 个觉得同一档次，且不会认成是它的角色 |

---

## 九、查不到的

- Mario Tennis、Switch Sports、Tennis Clash 击球停顿的帧数。
- 各家描边的实际像素宽度；人物贴图的尺寸。
- Hi-Fi RUSH 的骨骼数、表情数；GDC 演讲原片没看，只看了别人的整理。
- Splatoon 3、荒野乱斗、绝区零、全明星街球派对人物的官方面数。网上那些模型是玩家自己做的，不能当数据。
- 手机卡通游戏主角的分档标准；学マス 等在 iPhone 上的实测帧率。
- Unity 6 能不能直接用苹果的 Core Haptics 插件。
- Metacritic、GameFAQs、部分社区 wiki 不让自动读取，没有绕过；玩家评价因此偏少，Reddit 只有别人引用的几句。
- Valve 的 Dota 2 角色美术指南页面加载不出正文，值得人工看：<https://help.steampowered.com/en/faqs/view/0688-7692-4D5A-1935>
