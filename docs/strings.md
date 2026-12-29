# 球线和磅数：查到的和我们怎么做的（2026-12-28）

用户要的手感：30 磅打准了很重、打不准特别没力；26 磅两头都差得不多。便宜和好的球拍差得不多，线的影响大。要有穿线机。

## 真实数据

| 问题 | 查到的 | 来源 |
|---|---|---|
| 磅数越高球越快吗 | 机器挥拍、打正甜区：22 磅 56.3 米/秒，28 磅 54.4，30 磅 50.5，只有 30 磅差得明显 | [会议论文](https://ojs.ub.uni-konstanz.de/cpa/article/view/5682) |
| 真人呢 | 新手 16–20 磅最快，一般人 24–28 最快，高手各磅数没有明显差别（每组只有 4 人） | [论文](https://www.worldbadminton.com/reference/research/documents/Perceiving_the_affordance_of_string_tens.pdf) |
| 打偏亏多少 | 65 名国际球员 2386 拍杀球：偏 1、2、3 个标准差，球速最多掉 5%、14%、27% | [论文](https://oars.uos.ac.uk/1325/) |
| 球员的体感 | 高磅更快更脆，但甜区小，打偏了没力，还容易断 | [讨论帖](https://physicsforums.com/threads/the-physics-of-sports-racket-tension.941301) |
| 常穿多少 | 新手 20–23，中级 24–27，职业 28–34 | [穿线师整理](https://masterbadminton.com/badminton-stringing.html) |
| 细线 | 0.62 毫米比 0.70 弹得多 | [论文](https://journal.walisongo.ac.id/index.php/JNSMR/article/view/1639) |

没有找到“磅数 × 打偏”的实测。**打准了高磅更快，是照球员的体感放大的，不是论文结论**；手上没力气的人赚得少（新手只有高手的三分之一），这个方向和真人数据一致。

## 别的游戏

- 网球游戏里的线基本是纯加成，越贵越强（[TopSpin 2K25](https://charlieintel.com/games/best-topspin-2k25-fittings-grips-strings-frames-more-321792)）；真的能选磅数的只找到一个 VR 网球。Badminton 27 没有球线。
- 高尔夫游戏取消了换装备的收费（[PGA Tour 2K25](https://2k.com/games/pgatour-2k/pgatour-2k25/up-your-game/tokens-tools-fittings/)）；调校选项太多会把人吓跑（[Forza 的攻略](https://www.windowscentral.com/forza-horizon-5-tuning-guide)）。

## 我们的做法

- 规则在 `web/src/game/strings.ts`，测试在 `tests/strings.test.ts`。五种线都有得有失；磅数 18–32，换磅数不花点数。
- 24 磅的 House 不改任何东西，电脑对手都按它算，所以以前调好的难度不变。
- 力气 93 的人站着杀：24 磅打正 421、打偏 380；26 磅 433 / 354；30 磅 456 / 302 公里/时。
- 高磅还让“打准”的时间窗口变窄（重杀那一瞬间几乎不再缩），接得到接不到和线没关系。
- 没有稳赢的一副：模拟里点不准的人穿 30 磅少拿七个百分点的分，点得准的人穿 30 磅多拿三个左右。
- 联机、排位照样能用自己的线：它是取舍，不是强度。球拍的加成会被拉平。
- 穿线机的步骤照真的来：六点夹住、竖线从中间往两边、转台转九十度、横线从下往上编。按住拉完约 6 秒，可以跳过。
