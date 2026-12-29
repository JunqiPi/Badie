# 线上对战和排行榜

写于 2026-12-28。代码：`web/src/game/match.ts`（联机那半边）、`web/src/game/line.ts`、`web/src/app/online.ts`、`standings.ts`、`Ladder.tsx`、`Chatter.tsx`；数据库 `supabase/migrations/20270112000000_game_boards.sql`。

## 别的游戏怎么做

- **断线**：Rocket League 掉线会自动重连，过了时间不回来才算弃权、短时间不能排（[官方说明](https://www.epicgames.com/help/rocket-league-c-37599050/gameplay-c-32343914/what-happens-when-i-leave-or-get-disconnected-from-a-competitive-match-in-rocket-league-a22633096)）。
- **藏延迟**：网球 VR 游戏里，自己打出去的球飞得慢一点，把网络的时间藏在飞行里（[玩家讨论](https://steamcommunity.com/app/488310/discussions/0/3004430047192429568)）。隔网对打的运动最适合这样做。
- **榜**：好友榜比全球榜留人，是平台方自己的说法，没有找到独立的实验数据（[Meta 文档](https://developers.facebook.com/documentation/games/retain/leaderboards)）；定期清零的榜让新来的人也有机会（[一位设计师的文章](https://yukaichou.com/gamification-analysis/leaderboard-design-definitive-guide-octalysis/)）。
- **没人的时候**：Real Racing 3 用别人的成绩当对手（[报道](https://www.pocketgamer.com/real-racing-3/real-racing-3s-asynchronous-multiplayer-turns-ghosts-into-ai-competitors)），认识的人才有意思。

## 我们的做法

**手感**
- 每个人只算自己这边的球。挥拍那一刻就把结果算好、先发给对方，不等球碰到拍。
- 自己的球飞过去时，前半段照原速，后面越飞越慢，不急刹也不突然窜一下。
- 延迟看最近十二次来回的中间值：偶尔卡一下不算，真的变慢了几次之内跟上。
- 模拟量过：每百拍里停顿超过 0.12 秒的次数，同城 7 → 2–3，跨州 8 → 4–6，手机网络 28 → 13，很差的网络 50 → 35 左右。

**断线**
- 对方没动静就写“在等谁”，最多等 30 秒，一场加起来最多 75 秒；等了 10 秒可以自己决定不等。
- 刷新网页、关了又开：30 秒内回来，从原来的比分接着打。球还在飞的那一分归没走的人，不然快输的时候刷新一下就能重打。
- 对方的网页还是旧版：照样能打，只是不能刷新接着打、不能说话。

**说话**：六句现成的，不能打字，可以静音。所以不用审核。

**排位和榜**
- 本周榜：这一周涨了多少分，周一（UTC）换新。前三名 600、400、200 点，至少涨 50 分才有；名片上留奖牌。
- 总榜：前 50 名，加上自己前后几位。球友榜：加了球友的人。
- 点名字看名片：战绩、球拍、线和磅数、平时怎么打。可以和这个人的克隆体打着玩，不动排位分。
- 打完两个人都点“再来一局”，换另一个人先发球，新的一场照样算分。
- 关了“在排行榜显示”的人不上榜，名片也打不开。

## 没做的

- 观战：现在人少，以后再说。
- 两台机器直接连：更快，但会让对方看到 IP。
- 打字聊天：要有人审核。
