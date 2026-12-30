// 四周一季，一条 30 格的奖励路，全部免费。打比赛、做任务得赛季分，100 分一格

using System;
using System.Collections.Generic;

namespace Badie.Rules
{
    /// <summary>奖励路上的一格：点数、抽奖券或者一样东西</summary>
    public readonly struct Prize
    {
        public readonly int Points, Tickets;
        public readonly string Item;
        public Prize(int points, int tickets, string item = "") => (Points, Tickets, Item) = (points, tickets, item);
    }

    public static class SeasonRules
    {
        public const int Days = 28, Tiers = 30, Step = 100;

        public static int Of(int day) => (int)Math.Floor(day / (double)Days) + 1;
        /// <summary>这一季还剩几天，今天算一天</summary>
        public static int Left(int day) => Days - (day % Days + Days) % Days;
        public static int Tier(int xp) => Math.Min(Tiers, Math.Max(0, xp) / Step);

        // 正数是点数，负数是几张券，0 是东西
        static readonly int[] road = { -1, 30, 30, -1, 0, 40, 40, -1, 40, -2, 50, 50, -1, 50, 0, 60, 60, -1, 60, -2, 70, 70, -1, 70, 0, 80, 80, -1, 100, 0 };

        /// <summary>第 tier 格（从 1 数）给什么</summary>
        public static Prize At(int season, int tier)
        {
            var n = road[tier - 1];
            if (n != 0) return n > 0 ? new Prize(n, 0) : new Prize(0, -n);
            var item = Item(season, tier);
            // 那一档还没有东西：给点数
            return item == "" ? new Prize(1000, 0) : new Prize(0, 0, item);
        }
        /// <summary>每季换的四样：第 5 格一件球衣，15 格一段庆祝，25 格一件好球衣，30 格一把史诗球拍。从奖池里按名字排好轮着来</summary>
        public static string Item(int season, int tier)
        {
            var from = Pool(tier == 15 ? "win:" : tier == 30 ? "racket:" : "shirt:", tier switch { 5 => 0, 30 => 2, _ => 1 });
            return from.Count == 0 ? "" : from[(season - 1) % from.Count];
        }
        static List<string> Pool(string kind, int grade)
        {
            var all = DrawRules.Pool(grade).FindAll(x => x.StartsWith(kind, StringComparison.Ordinal));
            all.Sort(string.CompareOrdinal);
            return all;
        }

        /// <summary>已经有了的：折成一半价钱</summary>
        public static int Half(string item) => DrawRules.Price(item) / 2;
    }
}
