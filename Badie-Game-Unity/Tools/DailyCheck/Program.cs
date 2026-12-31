// 每日任务、赛季、抽奖的自检：
//
//   dotnet run -c Release          规则对不对、抽 10 万次的概率和保底、几种玩家 28 天能拿多少券、和数据库迁移里的数字一不一样

using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Runtime.CompilerServices;
using System.Text;
using System.Text.RegularExpressions;
using Badie.Rules;
using Found = System.Text.RegularExpressions.Match;

static class Program
{
    static int bad, good;
    static void Is(bool ok, string what)
    {
        if (ok) good++;
        else
        {
            bad++;
            Console.WriteLine("  不对：" + what);
        }
    }
    static string Here([CallerFilePath] string path = "") => Path.GetDirectoryName(path);

    static int Main()
    {
        Console.OutputEncoding = Encoding.UTF8;
        Rules();
        Wardrobe();
        Odds();
        foreach (var (name, days, games, win) in new[] { ("天天打", 7, 5, 0.55), ("平常", 5, 4, 0.5), ("一周三天", 3, 3, 0.45) }) Month(name, days, games, win);
        Sql();
        Console.WriteLine(bad == 0 ? $"全过，{good} 项" : $"{bad} 项不对，{good} 项对");
        return bad == 0 ? 0 : 1;
    }

    static MatchStats Win(int smashes = 0, int nets = 0, int rally = 5) => new MatchStats { Won = true, Mine = 11, Theirs = 5, Target = 11, Smashes = smashes, Nets = nets, Rally = rally };

    static void Wardrobe()
    {
        var sql = string.Concat(Array.ConvertAll(new[] { "20270118000000_game_wardrobe", "20270122000000_game_legwear" }, n => File.ReadAllText(Path.Combine(Here(), $"../../../supabase/migrations/{n}.sql"))));
        foreach (var (type, n) in new[] { ("top", FeaturesRules.Tops.Length), ("bottom", FeaturesRules.Bottoms.Length), ("legs", FeaturesRules.Legs.Length), ("dye", FeaturesRules.Cloths.Length + 1) })
        {
            var free = 0;
            for (var i = 0; i < n; i++)
            {
                var id = FeaturesRules.Item(type, i);
                var cost = FeaturesRules.Cost(id);
                if (cost == 0) free++;
                Is(cost == 0 ? !sql.Contains($"('{id}', ") : sql.Contains($"('{id}', {cost})"), id);
            }
            Is(free == 2, type + " 初始两种");
        }
        var f = FeaturesRules.Face;
        (f.Top, f.Bottom, f.Lash, f.Shirt, f.Shorts) = (6, 6, 1, 9, 9);
        var code = FeaturesRules.Pack(f);
        var locked = FeaturesRules.Unpack(FeaturesRules.Allowed(code, k => k == "dye:blue"));
        Is((locked.Top, locked.Bottom, locked.Lash, locked.Shirt, locked.Shorts) == (1,1,1,9,9), "共用染料，保留睫毛");
        Is(FeaturesRules.Allowed(code, _ => true) == code, "买过的款式不变");
        (f.Legs, f.Hose) = (6, 9);
        code = FeaturesRules.Pack(f);
        Is(FeaturesRules.Allowed(code, _ => true) == code && FeaturesRules.Unpack(code).Legs == 6, "腿部存得下，买过的不变");
        locked = FeaturesRules.Unpack(FeaturesRules.Allowed(code, k => k == "dye:blue"));
        Is((locked.Legs, locked.Hose) == (0, 9), "没买的腿部换回下装配的那款");
        (f.Legs, f.Hose) = (0, 0);
        var r = new Seeded(27);
        for (int i = 0; i < 100; i++)
        {
            var raw = FeaturesRules.Pack(FeaturesRules.ShuffleWear(f, r.Next));
            Is(FeaturesRules.Allowed(raw, k => k == "dye:blue") == raw, "随机穿搭只能抽到初始款");
        }
    }

    static void Rules()
    {
        Is(DailyRules.Day(new DateTime(2026, 12, 28, 23, 59, 0)) == 0 && DailyRules.Day(new DateTime(2026, 12, 29)) == 1, "日子从 2026-12-28 数");
        Is(DailyRules.Epoch.DayOfWeek == DayOfWeek.Monday, "第一季从星期一开始");
        Is(SeasonRules.Of(0) == 1 && SeasonRules.Of(27) == 1 && SeasonRules.Of(28) == 2 && SeasonRules.Left(27) == 1 && SeasonRules.Left(0) == 28, "四周一季");
        var friday = new DateTime(2027, 1, 1);
        Is(!DailyRules.Weekend(friday.AddHours(11.9)) && DailyRules.Weekend(friday.AddHours(12)) && DailyRules.Weekend(friday.AddHours(83.9)) && !DailyRules.Weekend(friday.AddHours(84)), "周末从星期五中午到星期一中午");
        for (var d = 0; d < 40; d++)
        {
            var q = DailyRules.Quests(d, true);
            Is(q.Length == 3 && q.All(x => Quest.Of(x).Id == x) && q.Select(x => Quest.Of(x).Kind).Distinct().Count() == 3, $"第 {d} 天三个任务不一样");
            Is(!DailyRules.Quests(d, false).Contains("online:1"), "不能联机的人没有联机任务");
        }
        // 三个都做完：第 1 天是 play:2、rally:12、online:1
        var b = new DailyBook();
        DailyRules.Roll(b, 1, true, 1);
        Is(!DailyRules.Due(b, 1, _ => false).Any, "什么都没做，没有可领的");
        var m = Win(rally: 13);
        DailyRules.Played(b, m, false);
        Is(b.xp == 20 + 30, "赢一场 20 分，加一个任务 30 分");
        m.Online = true;
        DailyRules.Played(b, m, false);
        Is(b.xp == 40 + 90, "三个都做完");
        var h = DailyRules.Claim(b, 1, _ => false);
        // 三个任务 90、第一格 30；全清一张、奖励路第一格一张
        Is(h.Points == 120 && h.Tickets == 2 && b.tickets == 2, $"领到 120 点两张券，现在 {h.Points}、{h.Tickets}");
        Is(!DailyRules.Claim(b, 1, _ => false).Any, "领过了就没有了");
        Is(DailyRules.Claim(b, 3, _ => false).Tickets == 2 && !DailyRules.Claim(b, 2, _ => false).Any, "升两级两张券，掉回去再升不重复给");
        // 换日：没领的还在
        DailyRules.Roll(b, 2, true, 3);
        Is(b.have.All(x => x == 0) && b.week == 1 && b.quests[0] == "win:2", "第二天换三个新的");
        DailyRules.Played(b, Win(smashes: 9), false);
        DailyRules.Played(b, Win(nets: 11), false);
        DailyRules.Roll(b, 9, true, 3);
        Is(b.points == 30 + 30 + 30 + 30 && b.week == 2, $"隔了一个星期，那天做完的还能领（{b.points}），七天奖励接着走");
        DailyRules.Roll(b, 4, true, 3);
        Is(b.day == 9, "钟往回拨不理");
        // 一天打再多，比赛的赛季分有上限
        var many = new DailyBook();
        DailyRules.Roll(many, 0, false, 1);
        for (var i = 0; i < 50; i++) DailyRules.Played(many, Win(), true);
        Is(many.xp == 260 && many.today == 100, $"一天打 50 场，周末 {many.xp} 分");
        // 整条路走完
        var all = new DailyBook();
        DailyRules.Roll(all, 0, false, 1);
        all.xp = 99999;
        var end = DailyRules.Claim(all, 1, _ => false);
        Is(all.road == 30 && end.Tickets == 11, $"整条路 {end.Tickets} 张券");
        Console.WriteLine($"整条奖励路：{end.Points} 点、{end.Tickets} 张券、{string.Join("、", end.Items)}");
        var twice = new DailyBook();
        DailyRules.Roll(twice, 0, false, 1);
        twice.xp = 99999;
        var dup = DailyRules.Claim(twice, 1, _ => true);
        Is(dup.Items.Count == 0 && dup.Points == end.Points + end.Items.Sum(SeasonRules.Half), "都有了就折成点数");
        // 换季：上一季没领的还在，路重来
        var turn = new DailyBook();
        DailyRules.Roll(turn, 27, false, 1);
        turn.xp = 250;
        DailyRules.Roll(turn, 28, false, 1);
        Is(turn.season == 2 && turn.xp == 0 && turn.road == 0 && turn.coupons == 1 && turn.points == 30, "换季不丢没领的");
    }

    static void Odds()
    {
        Is(DrawRules.Odds.Sum() == 10000, "概率加起来是 100%");
        for (var g = 0; g < 4; g++) Console.WriteLine($"{DrawRules.Names[g]}：{DrawRules.Pool(g).Count} 样");
        var rng = new Random(20261229);
        var b = new DailyBook();
        const int n = 100000;
        var (got, plain, tried) = (new int[4], new int[4], 0);
        var (dry, dryLegend, worst, worstLegend) = (0, 0, 0, 0);
        for (var i = 0; i < n; i++)
        {
            var free = b.epic < DrawRules.EpicBy - 1 && b.legend < DrawRules.LegendBy - 1;
            var g = DrawRules.Roll(b, rng.NextDouble());
            got[g]++;
            if (free)
            {
                tried++;
                plain[g]++;
            }
            dry = g >= 2 ? 0 : dry + 1;
            dryLegend = g == 3 ? 0 : dryLegend + 1;
            (worst, worstLegend) = (Math.Max(worst, dry), Math.Max(worstLegend, dryLegend));
        }
        for (var g = 0; g < 4; g++)
        {
            var (p, seen) = (DrawRules.Odds[g] / 10000.0, plain[g] / (double)tried);
            Is(Math.Abs(seen - p) < 4 * Math.Sqrt(p * (1 - p) / tried), $"{DrawRules.Names[g]} 该是 {p:P2}，抽出来 {seen:P2}");
            Console.WriteLine($"抽 {n} 次 {DrawRules.Names[g]}：公示 {p:P2}，没碰到保底时 {seen:P2}，连保底一起 {got[g] / (double)n:P2}");
        }
        Console.WriteLine($"最久连着 {worst} 次没有史诗以上，{worstLegend} 次没有传说");
        Is(worst == DrawRules.EpicBy - 1, "10 次以内必出史诗以上");
        Is(worstLegend <= DrawRules.LegendBy - 1, "60 次以内必出传说");
        // 一直抽到什么都有：先出没有的。来两千遍，看平均
        const int times = 2000;
        var (counts, points, honest, fresh) = (new List<int>(), 0L, true, true);
        var total = Enumerable.Range(0, 4).Sum(g => DrawRules.Pool(g).Count);
        for (var i = 0; i < times; i++)
        {
            var mine = new HashSet<string>();
            var (c, count) = (new DailyBook { tickets = 100000 }, 0);
            while (mine.Count < total && count < 90000)
            {
                var d = DrawRules.Draw(c, rng.NextDouble, mine.Contains);
                count++;
                points += d.Points;
                if (d.Item == "") honest &= DrawRules.Pool(d.Grade).All(mine.Contains);
                else fresh &= mine.Add(d.Item);
            }
            counts.Add(count);
        }
        Is(honest, "收齐了才折点数");
        Is(fresh, "不出重复的");
        counts.Sort();
        Console.WriteLine($"{total} 样全收齐：平均抽 {counts.Average():0} 次，一半的人 {counts[times / 2]} 次以内，最多 {counts[^1]} 次；平均折出 {points / times} 点");
    }

    /// <summary>一个星期打几天、一天几场、赢几成：四个星期（跑 400 个人取平均）</summary>
    static void Month(string name, int days, int games, double win)
    {
        var rng = new Random(7);
        var (tickets, xp, points, epics, legends, first) = (0.0, 0.0, 0.0, 0.0, 0.0, 0.0);
        const int people = 400;
        for (var p = 0; p < people; p++)
        {
            var b = new DailyBook();
            var (level, rating, got) = (1, 0, 0);
            for (var d = 0; d < 28; d++)
            {
                DailyRules.Roll(b, d, true, level);
                if (rng.NextDouble() * 7 >= days) continue;
                var weekend = d % 7 is 4 or 5 or 6;
                var drill = rng.NextDouble() < 0.5;
                for (var i = 0; i < games; i++)
                {
                    var won = rng.NextDouble() < win;
                    var mine = won ? 11 : rng.Next(3, 10);
                    DailyRules.Played(b, new MatchStats { Won = won, Online = rng.NextDouble() < 0.25, Mine = mine, Theirs = won ? 6 : 11, Target = 11, Smashes = (int)(mine * 0.3), Nets = (int)(mine * 0.2), Rally = 7 + rng.Next(8) }, weekend);
                    if (won) rating = Math.Min(400, rating + 25);
                }
                if (drill) DailyRules.Drilled(b, weekend);
                level = Math.Min(9, 1 + rating / 100);
                var h = DailyRules.Claim(b, level, _ => false);
                got += h.Tickets;
                points += h.Points;
                if (d < 1) first += h.Tickets;
            }
            tickets += got;
            xp += b.xp;
            for (var i = 0; i < got; i++)
            {
                var g = DrawRules.Roll(b, rng.NextDouble());
                if (g == 2) epics++;
                if (g == 3) legends++;
            }
        }
        Console.WriteLine($"{name}（一周 {days} 天、一天 {games} 场）四周：{tickets / people:0.0} 张券，奖励路走到 {Math.Min(30, xp / people / 100):0.0} 格，任务和奖励路 {points / people:0} 点，抽到史诗 {epics / people:0.0}、传说 {legends / people:0.00}");
        if (name == "平常") Is(tickets / people is > 22 and < 36, "平常的玩家大约一天一张券");
    }

    /// <summary>数据库迁移里的数字和这里的一样</summary>
    static void Sql()
    {
        var folder = Path.Combine(Here(), "../../../supabase/migrations");
        var file = Directory.GetFiles(folder, "*_game_daily.sql").FirstOrDefault();
        if (file == null)
        {
            Is(false, "没找到迁移");
            return;
        }
        var sql = File.ReadAllText(file);
        string Between(string from, string to)
        {
            var a = sql.IndexOf(from, StringComparison.Ordinal);
            var b = a < 0 ? -1 : sql.IndexOf(to, a, StringComparison.Ordinal);
            Is(b > 0, "迁移里没有 " + from);
            return b > 0 ? sql.Substring(a, b - a) : "";
        }
        int[] Numbers(string name)
        {
            var m = Regex.Match(sql, name + @" constant int\[\] := '\{([-\d, ]+)\}'");
            Is(m.Success, "迁移里没有 " + name);
            return m.Success ? m.Groups[1].Value.Split(',').Select(int.Parse).ToArray() : new int[0];
        }
        int Number(string name)
        {
            var m = Regex.Match(sql, @"\b" + name + @" constant int := (\d+)");
            Is(m.Success, "迁移里没有 " + name);
            return m.Success ? int.Parse(m.Groups[1].Value) : -1;
        }
        // 奖池：有哪些、哪一档
        var pool = Regex.Matches(Between("insert into public.game_draw_pool", ";"), @"\('([a-z]+:[a-z-]+)', (\d)\)").Cast<Found>().ToDictionary(x => x.Groups[1].Value, x => int.Parse(x.Groups[2].Value));
        for (var g = 0; g < 4; g++)
        {
            foreach (var x in DrawRules.Pool(g)) Is(pool.TryGetValue(x, out var there) && there == g, $"奖池：{x} 该是 {g} 档");
            Is(pool.Count(x => x.Value == g) == DrawRules.Pool(g).Count, $"奖池第 {g} 档一样多");
        }
        Is(Numbers("odds").SequenceEqual(DrawRules.Odds), "概率一样");
        Is(Numbers("spare").SequenceEqual(DrawRules.Spare), "折的点数一样");
        Is(Number("epic_by") == DrawRules.EpicBy && Number("legend_by") == DrawRules.LegendBy, "保底一样");
        Is(Numbers("week_points").SequenceEqual(DailyRules.Week.Select(x => x.Points)) && Numbers("week_tickets").SequenceEqual(DailyRules.Week.Select(x => x.Tickets)), "七天奖励一样");
        Is(Number("quest_points") == DailyRules.QuestPoints && Number("quest_xp") == DailyRules.QuestXp && Number("full_tickets") == DailyRules.FullTickets, "任务奖励一样");
        Is(Number("play_xp") == DailyRules.PlayXp && Number("win_xp") == DailyRules.WinXp && Number("day_xp") == DailyRules.DayXp, "赛季分一样");
        var road = Numbers("road");
        Is(road.Length == SeasonRules.Tiers, "奖励路一样长");
        for (var i = 0; i < road.Length; i++)
        {
            var r = SeasonRules.At(1, i + 1);
            Is(road[i] == (r.Tickets > 0 ? -r.Tickets : r.Item != "" || r.Points == 1000 ? 0 : r.Points), $"奖励路第 {i + 1} 格一样");
        }
        Is(sql.Contains("date '" + DailyRules.Epoch.ToString("yyyy-MM-dd") + "'"), "第一季同一天开始");
        // 三组任务
        var sets = Regex.Matches(Between("function public.game_day_quests", "$$;"), @"array\[([^\]]+)\]").Cast<Found>().Select(x => x.Groups[1].Value.Split(',').Select(y => y.Trim(' ', '\'')).ToArray()).ToArray();
        Is(sets.Length == 3, "三组任务");
        for (var d = 0; d < 60 && sets.Length == 3; d++) Is(DailyRules.Quests(d, true).SequenceEqual(sets.Select(x => x[d % x.Length])), $"第 {d} 天的任务一样");
    }
}
