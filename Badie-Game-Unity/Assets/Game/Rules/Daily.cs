// 每日任务、七天奖励、奖励路、抽奖券的账。规则写在 docs/daily-season-draw.md。
// 登录了以后服务器说了算（迁移 20270117000000_game_daily.sql，两边算法一样，Tools/DailyCheck 会比对数字）；
// 没登录、国内单机版在手机上照这里算
//
// 点数、抽奖券、东西分两步给：该得的先记进“待领”（Settle），按了领取才到手（Claim）。
// 换日、换季的时候没领的不会丢，还在待领里

using System;
using System.Collections.Generic;

namespace Badie.Rules
{
    /// <summary>任务数的是什么</summary>
    public enum Stat { Win, Play, Smash, Net, Rally, Points, Drill, Online }

    /// <summary>一个小任务：数什么、要多少</summary>
    public readonly struct Quest
    {
        public readonly Stat Kind;
        public readonly int Goal;
        public Quest(Stat kind, int goal) => (Kind, Goal) = (kind, goal);
        /// <summary>和服务器说话时的写法：smash:3</summary>
        public string Id => Kind.ToString().ToLowerInvariant() + ":" + Goal;
        public static Quest Of(string id)
        {
            var at = (id ?? "").IndexOf(':');
            return at > 0 && Enum.TryParse<Stat>(id.Substring(0, at), true, out var kind) && int.TryParse(id.Substring(at + 1), out var goal) && goal > 0 ? new Quest(kind, goal) : new Quest(Stat.Play, 1);
        }
        /// <summary>界面上的话</summary>
        public string Line => Kind switch
        {
            Stat.Win => Goal == 1 ? "Win a match" : "Win {n} matches",
            Stat.Play => "Play {n} matches",
            Stat.Smash => "Win {n} points with smashes",
            Stat.Net => "Win {n} points at the net",
            Stat.Rally => "Play a {n}-shot rally",
            Stat.Points => "Score {n} points",
            Stat.Drill => "Finish a drill",
            _ => "Play an online match",
        };
    }

    /// <summary>打完一场要数的几样</summary>
    public struct MatchStats
    {
        public bool Won, Online;
        public int Mine, Theirs, Target, Smashes, Nets, Rally;
    }

    /// <summary>领到手的</summary>
    public sealed class Haul
    {
        public int Points, Tickets;
        public readonly List<string> Items = new List<string>();
        public bool Any => Points > 0 || Tickets > 0 || Items.Count > 0;
    }

    /// <summary>一个人的账。字段都能直接存</summary>
    [Serializable]
    public sealed class DailyBook
    {
        /// <summary>哪一天的（DailyRules.Day）、哪一季的</summary>
        public int day = -1, season;
        public string[] quests = { };
        public int[] have = new int[3];
        /// <summary>做完了、已经记进待领的</summary>
        public bool[] taken = new bool[3];
        public bool full, played, stamped;
        /// <summary>七天奖励走到第几格了：0–6</summary>
        public int week;
        /// <summary>赛季分；今天打比赛已经得了多少；奖励路记到第几格了</summary>
        public int xp, today, road;
        /// <summary>升级奖励给到第几级了</summary>
        public int level = 1;
        /// <summary>待领</summary>
        public int points, coupons;
        public string[] gifts = { };
        /// <summary>手里的抽奖券</summary>
        public int tickets;
        /// <summary>一共抽过几次；离上一次史诗、传说抽了几次</summary>
        public int draws, epic, legend;

        public DailyBook Copy()
        {
            var b = (DailyBook)MemberwiseClone();
            (b.quests, b.have, b.taken, b.gifts) = ((string[])quests.Clone(), (int[])have.Clone(), (bool[])taken.Clone(), (string[])gifts.Clone());
            return b;
        }
    }

    public static class DailyRules
    {
        /// <summary>第 0 天，也是第一季第一天。星期一</summary>
        public static readonly DateTime Epoch = new DateTime(2026, 12, 28);
        /// <summary>一个任务多少点、多少赛季分；三个都做完给几张券</summary>
        public const int QuestPoints = 30, QuestXp = 30, FullTickets = 1;
        /// <summary>打一场：打完就有、赢了再加。11 分一局的数，5 分的一半，21 分的两倍</summary>
        public const int PlayXp = 12, WinXp = 8;
        /// <summary>打比赛一天最多给多少赛季分（翻倍以前）</summary>
        public const int DayXp = 100;
        /// <summary>七天奖励：点数、券。打了比赛或者练了一项的那天走一格，断了不清零</summary>
        public static readonly (int Points, int Tickets)[] Week = { (30, 0), (30, 0), (0, 1), (40, 0), (40, 0), (50, 0), (0, 2) };

        // 三个任务各从一组里轮：先是打比赛，再是怎么得分，再是别的
        static readonly string[][] pools =
        {
            new[] { "win:1", "play:2", "win:2", "play:3" },
            new[] { "smash:3", "rally:12", "net:3", "points:15", "smash:5" },
            new[] { "drill:1", "online:1" },
        };
        /// <summary>这一天的三个任务。大家都一样。online：能不能联机（没登录、国内版不能）</summary>
        public static string[] Quests(int day, bool online)
        {
            var all = new string[3];
            for (var i = 0; i < 3; i++) all[i] = pools[i][(day % pools[i].Length + pools[i].Length) % pools[i].Length];
            if (!online && all[2] == "online:1") all[2] = "drill:1";
            return all;
        }

        public static int Day(DateTime date) => (int)Math.Floor((date.Date - Epoch).TotalDays);
        /// <summary>周末双倍赛季分：世界时星期五中午到星期一中午，哪个时区的周六周日都在里面</summary>
        public static bool Weekend(DateTime utc)
        {
            var shifted = utc.AddHours(-12).DayOfWeek;
            return shifted is DayOfWeek.Friday or DayOfWeek.Saturday or DayOfWeek.Sunday;
        }

        /// <summary>翻到今天：没领的进待领，换三个新任务；换季了奖励路重来。钟往回拨的不理</summary>
        public static void Roll(DailyBook b, int day, bool online, int level)
        {
            if (b.day >= day) return;
            if (b.day >= 0) Settle(b, level);
            (b.day, b.quests, b.have, b.taken) = (day, Quests(day, online), new int[3], new bool[3]);
            (b.full, b.played, b.stamped, b.today) = (false, false, false, 0);
            var season = SeasonRules.Of(day);
            if (b.season == season) return;
            (b.season, b.xp, b.road) = (season, 0, 0);
        }

        static void Count(DailyBook b, Stat kind, int n, int twice)
        {
            for (var i = 0; i < b.quests.Length; i++)
            {
                var q = Quest.Of(b.quests[i]);
                if (q.Kind != kind || b.have[i] >= q.Goal) continue;
                b.have[i] = Math.Min(q.Goal, kind == Stat.Rally ? Math.Max(b.have[i], n) : b.have[i] + n);
                if (b.have[i] >= q.Goal) b.xp += QuestXp * twice;
            }
        }
        /// <summary>打完一场</summary>
        public static void Played(DailyBook b, in MatchStats m, bool weekend)
        {
            var twice = weekend ? 2 : 1;
            b.played = true;
            Count(b, Stat.Play, 1, twice);
            if (m.Won) Count(b, Stat.Win, 1, twice);
            if (m.Online) Count(b, Stat.Online, 1, twice);
            var mine = Math.Max(0, Math.Min(30, m.Mine));
            var smashes = Math.Max(0, Math.Min(mine, m.Smashes));
            Count(b, Stat.Points, mine, twice);
            Count(b, Stat.Smash, smashes, twice);
            Count(b, Stat.Net, Math.Max(0, Math.Min(mine - smashes, m.Nets)), twice);
            Count(b, Stat.Rally, Math.Max(0, m.Rally), twice);
            var got = Math.Min(DayXp - b.today, (PlayXp + (m.Won ? WinXp : 0)) * (m.Target <= 5 ? 1 : m.Target <= 11 ? 2 : 4) / 2);
            b.today += got;
            b.xp += got * twice;
        }
        /// <summary>练完一项</summary>
        public static void Drilled(DailyBook b, bool weekend)
        {
            b.played = true;
            Count(b, Stat.Drill, 1, weekend ? 2 : 1);
        }

        /// <summary>该得的都记进待领</summary>
        public static void Settle(DailyBook b, int level)
        {
            var all = b.quests.Length == 3;
            for (var i = 0; i < b.quests.Length; i++)
            {
                var done = b.have[i] >= Quest.Of(b.quests[i]).Goal;
                all &= done;
                if (!done || b.taken[i]) continue;
                b.taken[i] = true;
                b.points += QuestPoints;
            }
            if (all && !b.full)
            {
                b.full = true;
                b.coupons += FullTickets;
            }
            if (b.played && !b.stamped)
            {
                b.stamped = true;
                b.points += Week[b.week].Points;
                b.coupons += Week[b.week].Tickets;
                b.week = (b.week + 1) % Week.Length;
            }
            for (var to = SeasonRules.Tier(b.xp); b.road < to;)
            {
                var r = SeasonRules.At(b.season, ++b.road);
                b.points += r.Points;
                b.coupons += r.Tickets;
                if (r.Item == "") continue;
                Array.Resize(ref b.gifts, b.gifts.Length + 1);
                b.gifts[b.gifts.Length - 1] = r.Item;
            }
            if (level > b.level)
            {
                b.coupons += Math.Min(9, level) - b.level;
                b.level = Math.Min(9, level);
            }
        }
        /// <summary>按了领取会得到什么。不动账</summary>
        public static Haul Due(DailyBook b, int level, Func<string, bool> has, bool guest = false) => Claim(b.Copy(), level, has, guest);
        /// <summary>领取：待领的都到手。已经有的东西折成一半价钱的点数。guest：没登录的人先不给东西，留着登录了再领</summary>
        public static Haul Claim(DailyBook b, int level, Func<string, bool> has, bool guest = false)
        {
            Settle(b, level);
            var h = new Haul { Points = b.points, Tickets = b.coupons };
            var kept = guest ? b.gifts : new string[0];
            if (!guest) foreach (var g in b.gifts)
            {
                if (has(g) || h.Items.Contains(g)) h.Points += SeasonRules.Half(g);
                else h.Items.Add(g);
            }
            b.tickets += h.Tickets;
            (b.points, b.coupons, b.gifts) = (0, 0, kept);
            return h;
        }
    }
}
