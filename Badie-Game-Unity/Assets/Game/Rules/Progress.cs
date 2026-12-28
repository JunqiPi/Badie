// 打到第几级、最好成绩、连着几天。存在哪、怎么读写归外面管，这里只有算法
//
// 对应网页版的 progress.ts（那边还管存浏览器和开关设置，没搬过来）

using System;
using System.Collections.Generic;

namespace Badie.Rules
{
    public sealed class Progress
    {
        /// <summary>一级一级打，打到哪一级了：1–9 是各地球馆的人，10–15 是世界巡回赛。谁都可以直接挑来打，这个只管“下一个”是谁</summary>
        public int Open = 1;
        /// <summary>赢过的对手</summary>
        public List<int> Beaten = new List<int>();
        /// <summary>杀球最快，公里/时</summary>
        public int Smash;
        /// <summary>最长一个回合，拍</summary>
        public int Rally;
        /// <summary>连赢几场</summary>
        public int Wins;
        /// <summary>对同一个对手连输几场：输多了对手会松一点</summary>
        public int Losses;
        /// <summary>连着几天打过，和最近一次是哪天（本地日期）</summary>
        public int Days;
        public string Last = "";

        public Progress Copy()
        {
            var p = (Progress)MemberwiseClone();
            p.Beaten = new List<int>(Beaten);
            return p;
        }
    }

    public static class ProgressRules
    {
        /// <summary>打到几分。21 分是正式比赛，11 分是平时球馆里常打的</summary>
        public static readonly int[] Targets = { 5, 11, 21 };
        /// <summary>最后一个对手</summary>
        public const int Last = 15;

        public static string Day(DateTime d) => d.Year + "-" + d.Month.ToString("00") + "-" + d.Day.ToString("00");

        /// <summary>打完一场，不管输赢：记连胜、连输、连着打了几天</summary>
        public static Progress Finished(Progress p, bool victory, DateTime now)
        {
            var today = Day(now);
            var next = p.Copy();
            next.Wins = victory ? p.Wins + 1 : 0;
            next.Losses = victory ? 0 : p.Losses + 1;
            next.Days = p.Last == today ? Math.Max(1, p.Days) : p.Last == Day(now.AddDays(-1)) ? p.Days + 1 : 1;
            next.Last = today;
            return next;
        }

        /// <summary>连输两场以后，对手失误多一点、反应慢一点，最多松三档。打法不变，赢了就恢复</summary>
        public static Rival Ease(Rival rival, int losses)
        {
            var k = Math.Min(3, Math.Max(0, losses - 1));
            if (k == 0) return rival;
            var s = rival.Skill.Copy();
            s.Touch -= 0.02 * k;
            s.Spread *= 1 + 0.08 * k;
            s.Reaction += 0.012 * k;
            s.Sense *= 1 - 0.1 * k;
            var soft = rival.Copy();
            soft.Skill = s;
            return soft;
        }

        /// <summary>赢了一场：开下一级。赢得很轻松就多开一级，会打球的人不用从头一级一级磨</summary>
        public static Progress Won(Progress p, int level, int mine, int theirs)
        {
            var jump = level < 8 && theirs <= mine * 0.35 ? 2 : 1;
            var next = p.Copy();
            next.Open = Math.Max(p.Open, Math.Min(Last, level + jump));
            if (!next.Beaten.Contains(level)) next.Beaten.Add(level);
            return next;
        }
    }
}
