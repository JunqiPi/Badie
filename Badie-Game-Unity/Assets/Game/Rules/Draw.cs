// 抽奖。一张券抽一次，券只能打出来，不能用点数换，也不卖。
// 概率写死在这里，页面上照着公示；10 次以内必出史诗以上，60 次以内必出传说；
// 同一档先出没有的，这一档都有了才折成点数

using System;
using System.Collections.Generic;

namespace Badie.Rules
{
    /// <summary>抽到的一样。Item 是空的 = 这一档都有了，给的是点数</summary>
    public struct Drop
    {
        public int Grade, Points;
        public string Item;
    }

    public static class DrawRules
    {
        /// <summary>要不要卖抽奖券。默认不卖；打开以前先接好内购，再查一遍各地的规定</summary>
        public static bool Selling = false;

        public static readonly string[] Names = { "Common", "Rare", "Epic", "Legendary" };
        /// <summary>四档的概率，万分之几：普通、稀有、史诗、传说</summary>
        public static readonly int[] Odds = { 6000, 3000, 850, 150 };
        /// <summary>几次以内必出史诗以上、必出传说</summary>
        public const int EpicBy = 10, LegendBy = 60;
        /// <summary>这一档都有了，折成多少点数</summary>
        public static readonly int[] Spare = { 30, 80, 300, 1500 };

        static readonly List<string>[] pools = new List<string>[4];
        /// <summary>这一档里有什么。球拍看 Kit.cs 的 Grade；球衣、球鞋、庆祝按价钱：便宜的球衣是普通，别的是稀有</summary>
        public static List<string> Pool(int grade)
        {
            if (pools[grade] is { } ready) return ready;
            var all = new List<string>();
            foreach (var r in KitRules.Rackets) if (r.Price > 0 && r.Grade == grade) all.Add("racket:" + r.Id);
            foreach (var s in KitRules.Shirts) if (s.Price > 0 && grade == (s.Price <= 150 ? 0 : 1)) all.Add("shirt:" + s.Id);
            if (grade == 1)
            {
                foreach (var s in KitRules.AllShoes) if (s.Price > 0) all.Add("shoes:" + s.Id);
                foreach (var c in KitRules.Cheers) if (c.Price > 0) all.Add("win:" + c.Id);
            }
            return pools[grade] = all;
        }
        public static int Price(string item)
        {
            var id = item.Substring(item.IndexOf(':') + 1);
            return item.StartsWith("racket:", StringComparison.Ordinal) ? KitRules.RacketOf(id).Price : item.StartsWith("shoes:", StringComparison.Ordinal) ? KitRules.ShoesOf(id).Price
                : item.StartsWith("shirt:", StringComparison.Ordinal) ? KitRules.ShirtOf(id).Price : KitRules.CheerOf(id).Price;
        }
        /// <summary>这样东西是哪一档</summary>
        public static int GradeOf(string item)
        {
            for (var g = 3; g > 0; g--) if (Pool(g).Contains(item)) return g;
            return 0;
        }

        /// <summary>这一抽是哪一档：u 是 0 到 1 的随机数。保底的计数一起记</summary>
        public static int Roll(DailyBook b, double u)
        {
            b.draws++;
            b.epic++;
            b.legend++;
            var n = u * 10000;
            int g;
            if (b.legend >= LegendBy) g = 3;
            // 保底那一抽只在史诗和传说里分，比例不变
            else if (b.epic >= EpicBy) g = u * (Odds[2] + Odds[3]) < Odds[3] ? 3 : 2;
            else g = n < Odds[3] ? 3 : n < Odds[3] + Odds[2] ? 2 : n < Odds[3] + Odds[2] + Odds[1] ? 1 : 0;
            if (g >= 2) b.epic = 0;
            if (g == 3) b.legend = 0;
            return g;
        }
        /// <summary>抽一次：花一张券。has：有没有这样东西（抽到的由外面记上）</summary>
        public static Drop Draw(DailyBook b, Func<double> luck, Func<string, bool> has)
        {
            b.tickets--;
            var g = Roll(b, luck());
            var left = Pool(g).FindAll(x => !has(x));
            if (left.Count == 0) return new Drop { Grade = g, Item = "", Points = Spare[g] };
            return new Drop { Grade = g, Item = left[Math.Min(left.Count - 1, (int)(luck() * left.Count))] };
        }
    }
}
