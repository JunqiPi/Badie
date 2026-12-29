// 锦标赛：八个人淘汰赛，打三场。自己是没有种子的那个，越往后对手越强。
// 别的场不用真打：按两个人差几级算谁赢、比分多少，同一个种子每次算出来都一样，关掉再回来对阵图不变
//
// 对应网页版的 cup.ts

using System;
using System.Collections.Generic;
using System.Linq;
using static Badie.Rules.JsMath;
using static Badie.Rules.RosterRules;

namespace Badie.Rules
{
    public sealed class Cup
    {
        public string Id, Name;
        /// <summary>从哪几级的人里抽七个：最强的两位一定来</summary>
        public int From, To;
        /// <summary>拿冠军、亚军、进四强另外给的点数，打 11 分的时候</summary>
        public int[] Purse;
    }

    /// <summary>一次报名。Results 里一场三个数不好认，写成 上面那位几分、下面那位几分</summary>
    [Serializable]
    public sealed class Run
    {
        public string Cup = "";
        public uint Seed;
        /// <summary>打到几分，报名时定下来，三场一样</summary>
        public int Target = 11;
        /// <summary>从上到下八个位置坐的是第几级的对手，0 是自己</summary>
        public int[] Draw = new int[0];
        /// <summary>打完的场次，一轮接一轮、从上到下，每场两个数。八强八个数，四强四个，决赛两个</summary>
        public List<int> Scores = new List<int>();

        /// <summary>打完几轮了</summary>
        public int Rounds => Scores.Count >= 14 ? 3 : Scores.Count >= 12 ? 2 : Scores.Count >= 8 ? 1 : 0;
        /// <summary>第几轮第几场：上面几分、下面几分</summary>
        public (int A, int B) Score(int round, int match)
        {
            var at = (round == 0 ? 0 : round == 1 ? 8 : 12) + match * 2;
            return (Scores[at], Scores[at + 1]);
        }
    }

    /// <summary>每一站拿过几次冠军、最好第几</summary>
    [Serializable]
    public sealed class Trophy
    {
        public string Cup = "";
        public int Wins, Best = CupRules.Seats;
    }

    public static class CupRules
    {
        /// <summary>三站，一站比一站难。上一站进过决赛，下一站就开</summary>
        public static readonly Cup[] Cups =
        {
            new Cup { Id = "city", Name = "City Cup", From = 1, To = 8, Purse = new[] { 200, 80, 30 } },
            new Cup { Id = "national", Name = "National Cup", From = 4, To = 12, Purse = new[] { 420, 170, 60 } },
            new Cup { Id = "masters", Name = "Masters Cup", From = 8, To = 15, Purse = new[] { 900, 360, 120 } },
        };
        /// <summary>第几轮：0 八强，1 四强，2 决赛</summary>
        public static readonly string[] RoundName = { "Quarterfinal", "Semifinal", "Final" };
        /// <summary>八强、四强、决赛</summary>
        public const int Rounds = 3, Seats = 8;

        public static Cup CupOf(string id)
        {
            foreach (var c in Cups) if (c.Id == id) return c;
            return Cups[0];
        }

        /// <summary>32 位的随机数，和网页一位不差</summary>
        public static Func<double> Dice(uint seed)
        {
            var s = seed;
            return () =>
            {
                unchecked
                {
                    s += 0x6d2b79f5;
                    var t = (s ^ (s >> 15)) * (s | 1);
                    t = (t + (t ^ (t >> 7)) * (t | 61)) ^ t;
                    return (t ^ (t >> 14)) / 4294967296.0;
                }
            };
        }

        /// <summary>
        /// 抽签。一号种子在另外半区，决赛才碰得到；二号种子在自己这半区，四强碰；
        /// 第一场从剩下的人里挑偏弱的，一上来不会撞上最强的
        /// </summary>
        public static Run Enter(Cup cup, int target, uint seed)
        {
            var roll = Dice(seed);
            var levels = Enumerable.Range(cup.From, cup.To - cup.From + 1).ToList();
            int Take(int at)
            {
                var l = levels[at];
                levels.RemoveAt(at);
                return l;
            }
            var top = Take(levels.Count - 1);
            var second = Take(levels.Count - 1);
            while (levels.Count > Seats - 3) Take((int)Floor(roll() * levels.Count));
            // 剩下五个：最弱的两个里挑一个打第一场
            var first = Take((int)Floor(roll() * 2));
            var shuffled = levels.Select((l) => (Roll: roll(), Level: l)).ToList().OrderBy((x) => x.Roll).Select((x) => x.Level).ToArray();
            int[] Flip(int[] a, int[] b) => roll() < 0.5 ? a.Concat(b).ToArray() : b.Concat(a).ToArray();
            int[] Pair(int a, int b) => Flip(new[] { a }, new[] { b });
            // 先后要和网页一样：里面的先掷
            var one = Pair(0, first);
            var two = Pair(second, shuffled[0]);
            var mine = Flip(one, two);
            var three = Pair(top, shuffled[1]);
            var four = Pair(shuffled[2], shuffled[3]);
            var theirs = Flip(three, four);
            return new Run { Cup = cup.Id, Seed = seed, Target = target, Draw = Flip(mine, theirs) };
        }

        /// <summary>这一轮还剩谁，从上到下：两个两个打</summary>
        public static int[] Field(Run run, int round = -1)
        {
            if (round < 0) round = run.Rounds;
            var now = run.Draw;
            for (var r = 0; r < round; r++)
            {
                var next = new int[now.Length / 2];
                for (var i = 0; i < next.Length; i++)
                {
                    var (a, b) = run.Score(r, i);
                    next[i] = now[i * 2 + (a > b ? 0 : 1)];
                }
                now = next;
            }
            return now;
        }

        /// <summary>出局了，或者拿了冠军</summary>
        public static bool Ended(Run run) => run.Rounds == Rounds || Array.IndexOf(Field(run), 0) < 0;
        /// <summary>拿了第几：1 冠军，2 亚军，4 四强，8 八强；0 = 还没打完</summary>
        public static int Place(Run run)
        {
            if (!Ended(run)) return 0;
            return Array.IndexOf(Field(run), 0) >= 0 ? 1 : 1 << (Rounds - run.Rounds + 1);
        }

        /// <summary>下一场打谁；打完了是空</summary>
        public static Rival Foe(Run run)
        {
            if (Ended(run)) return null;
            var now = Field(run);
            return Opponents[now[Array.IndexOf(now, 0) ^ 1] - 1];
        }

        /// <summary>两个电脑对手打一场：差一级大约六成对四成。强的赢得轻松，差不多的打得紧</summary>
        static (int, int) Sim(int a, int b, int target, Func<double> roll)
        {
            var odds = 1 / (1 + Exp((b - a) * 0.45));
            var wins = roll() < odds;
            var edge = wins ? odds : 1 - odds;
            // 赢的那个越被看好，输的分越少
            var share = 0.92 - edge * 0.45 - roll() * 0.25;
            var less = (int)Max(0, Min(target - 2, Round(target * share)));
            return wins ? (target, less) : (less, target);
        }

        /// <summary>自己这一场打完了：同一轮的另外几场也有了结果</summary>
        public static Run Played(Run run, int mine, int theirs)
        {
            if (Ended(run)) return run;
            var now = Field(run);
            var round = run.Rounds;
            var next = new Run { Cup = run.Cup, Seed = run.Seed, Target = run.Target, Draw = run.Draw, Scores = new List<int>(run.Scores) };
            for (var i = 0; i < now.Length / 2; i++)
            {
                var (a, b) = (now[i * 2], now[i * 2 + 1]);
                var (x, y) = a == 0 ? (mine, theirs) : b == 0 ? (theirs, mine) : Sim(a, b, run.Target, Dice((uint)(run.Seed + round * 101 + i * 7 + 1)));
                next.Scores.Add(x);
                next.Scores.Add(y);
            }
            return next;
        }

        /// <summary>名次能换多少点数：和打一场一样，分数越长给得越多</summary>
        public static int PurseOf(Cup cup, int at, int target) =>
            (int)Round((at == 1 ? cup.Purse[0] : at == 2 ? cup.Purse[1] : at == 4 ? cup.Purse[2] : 0) * Pow(target / 11.0, 0.8));

        /// <summary>存下来的可能是旧的、坏的：对不上就当没报过名</summary>
        public static bool Sound(Run r)
        {
            if (r == null || !Cups.Any((c) => c.Id == r.Cup) || Array.IndexOf(ProgressRules.Targets, r.Target) < 0) return false;
            if (r.Draw == null || r.Draw.Length != Seats || r.Draw.Count((l) => l == 0) != 1 || r.Draw.Distinct().Count() != Seats || r.Draw.Any((l) => l < 0 || l > Opponents.Length)) return false;
            if (r.Scores == null || r.Scores.Count != 0 && r.Scores.Count != 8 && r.Scores.Count != 12 && r.Scores.Count != 14) return false;
            for (var i = 0; i < r.Scores.Count; i += 2) if (r.Scores[i] == r.Scores[i + 1]) return false;
            return true;
        }

        public static Trophy TrophyOf(List<Trophy> shelf, string id) => shelf.Find((x) => x.Cup == id);
        /// <summary>上一站进过决赛，这一站才开</summary>
        public static bool Unlocked(string id, List<Trophy> shelf)
        {
            var at = Array.FindIndex(Cups, (c) => c.Id == id);
            return at <= 0 || (TrophyOf(shelf, Cups[at - 1].Id)?.Best ?? Seats) <= 2;
        }
        /// <summary>打完一站：记名次</summary>
        public static void Shelve(List<Trophy> shelf, Run run)
        {
            var at = Place(run);
            if (at == 0) return;
            var old = TrophyOf(shelf, run.Cup);
            if (old == null) shelf.Add(old = new Trophy { Cup = run.Cup });
            if (at == 1) old.Wins++;
            old.Best = Math.Min(old.Best, at);
        }
    }
}
