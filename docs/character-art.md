# 人物重新设计：方向和做法（2026-12-28 起）

还没动手。顺序：先出新人物的目标图，用户点头，再动模型；真人捕捉的动作不换，套到新身材上。

## 现在差在哪

| | 现在 | 要变成 |
|---|---|---|
| 比例 | 真人比例，头、手、脚都小 | 头大、手大、鞋大，远看靠剪影认人 |
| 脸 | 写实小眼 | 眼睛占脸一大块，睫毛是整块黑，瞳孔里有图案 |
| 头发 | 碎片贴头皮 | 几大块带尖角的形状 |
| 衣服 | T 恤加短裤，没厚度 | 有厚度、有配件（护腕、发带、耳机、宽裤脚） |
| 线 | 一样粗 | 外轮廓粗、里面细，脸上几乎没有 |
| 影子 | 只是变暗 | 换颜色（紫、品红） |

## 别人怎么做的（只记读到原文或摘要的）

- **剪影先于细节，头大是为了看得清**：Splatoon 的主创说，头大才看得出角色有没有沾上墨。[任天堂访谈](https://nintendoeverything.com/splatoon-staff-talk-about-the-inkling-design-more-on-the-squid-sisters-and-other-topics)
- **线宽按部位存在顶点上**：0.5 是标准，0 没有线，1 约两倍；头发和小零件细，体块粗；眼皮、睫毛去掉线；线宽跟镜头距离和视角走，特写才不会糊成一团。[Arc System Works 的线条讲义](https://docswell.com/s/ASW_Academy/5LVY67-GG-Toonline-Eng)
- **每个角色有自己的光**，不吃场地的影子，脸一直干净；不用法线贴图，明暗分界手工控制。[Game Watch 记的 GDC 2015 演讲](https://game.watch.impress.co.jp/docs/news/20150307_691725.html)
- **先画一张 2D 主视觉，再让 3D 去对它**；一开始就不要写实；习惯做写实的人会忍不住加渐变和脏迹，要拦住。[Hi-Fi Rush 口述史](https://news.xbox.com/en-us/2023/10/04/hi-fi-rush-exclusive-oral-history/)
- **脸上的影子用一张手画的渐变图**，不靠法线算。[做法](https://erichu33.github.io/ASPDocs/en/articles/face-shadow-map-creation-and-baking-workflow.html)

没读到的：Guilty Gear Xrd 的讲义 PDF 连不上；绝区零、Bomb Rush Cyberfunk 没找到讲建模步骤的原文。

## 验收

1. 比赛画面里人只有一百多像素高，涂成纯黑也分得出是谁。
2. 特写时脸能当海报看。
3. 换了比例以后脚不滑、拍子打得到球、手不穿头。
4. 网页和 iPhone 一个样，手机帧数不掉。
5. 不挡场地和球；不照抄参考图里的角色和字样。
