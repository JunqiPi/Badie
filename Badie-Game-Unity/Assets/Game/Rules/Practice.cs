// 训练：教练一个接一个地喂球，打进亮着的那一块。八项，练哪项涨哪项；每项三档，过了一档才开下一档。
// 照网页版 drills.ts 搬：这里只管喂什么、打到哪算数、差在哪

using System;
using System.Collections.Generic;
using static Badie.Rules.BodyRules;
using static Badie.Rules.JsMath;
using static Badie.Rules.PhysicsRules;

namespace Badie.Rules
{
    public enum DrillId { Smash, Net, Drop, Block, Corners, Rally, Hold, Leap }

    /// <summary>没进：差在哪</summary>
    public enum Fault { None, Miss, Net, Out, Side, Line, Short, Deep, Jump, Hold, Smash }

    /// <summary>对面场上的一块地（对方的坐标）</summary>
    public struct Zone : IEquatable<Zone>
    {
        public double R0, R1, D0, D1;
        public Zone(double r0, double r1, double d0, double d1) => (R0, R1, D0, D1) = (r0, r1, d0, d1);
        public bool Has(in Spot p) => p.R >= R0 && p.R <= R1 && p.D >= D0 && p.D <= D1;
        public bool Equals(Zone o) => R0 == o.R0 && R1 == o.R1 && D0 == o.D0 && D1 == o.D1;
    }

    /// <summary>这一下打得怎么样</summary>
    public struct Mark
    {
        public Fault Fault;
        public Vec? At;
        public bool Good => Fault == Fault.None;
    }

    public static class DrillRules
    {
        /// <summary>菜单里的顺序</summary>
        public static readonly DrillId[] All = { DrillId.Smash, DrillId.Net, DrillId.Drop, DrillId.Block, DrillId.Corners, DrillId.Rally, DrillId.Hold, DrillId.Leap };
        /// <summary>练的是第几项能力（Ratings 的顺序）</summary>
        public static int TrainsOf(DrillId id) => id switch { DrillId.Smash => 0, DrillId.Corners => 1, DrillId.Rally => 2, DrillId.Net or DrillId.Drop => 3, DrillId.Block => 4, DrillId.Hold => 5, _ => 6 };
        public static string Key(DrillId id) => id.ToString().ToLowerInvariant();

        /// <summary>一次十个，进七个开下一档</summary>
        public const int Reps = 10, Pass = 7, Top = 3;
        public static int StarsOf(int hits) => hits >= 9 ? 3 : hits >= Pass ? 2 : hits >= 5 ? 1 : 0;
        /// <summary>练这一次顶多少点数，直接记到那项能力上。数据库里的 game_drill 用同一条式子</summary>
        public static int GainOf(int level, int hits) => (int)Round(hits * (1 + 0.5 * (level - 1)));
        /// <summary>每一档的最好成绩 → 打得到第几档</summary>
        public static int OpenTo(IReadOnlyList<int> best) => best[0] < Pass ? 1 : best[1] < Pass ? 2 : Top;

        /// <summary>教练：黑衣服，荧光绿的边</summary>
        public static Rival Coach()
        {
            var r = Feeder(RivalsRules.Rivals[5]);
            r.Name = "Coach";
            r.City = "";
            var look = r.Look.Copy();
            look.Who = "coach";
            (look.Shirt, look.Trim, look.Shorts, look.Print, look.Dye) = ("#17140f", "#d4f33f", "#17140f", null, null);
            r.Look = look;
            return r;
        }

        /// <summary>教练：多拍的时候哪儿都接得到</summary>
        public static Rival Feeder(Rival rival)
        {
            var r = rival.Copy();
            var s = r.Skill = rival.Skill.Copy();
            (s.Agility, s.Reaction, s.Stamina, s.Spread, s.Touch, s.Defence, s.Eager) = (1.5, 0.14, 6, 0.3, 1, 1, 0.9);
            (s.Sense, s.Reads, s.Hold, s.Jump, s.Strength, s.Smash) = (0, 0, 0, 0, 1.05, 62);
            return r;
        }

        /// <summary>练的人就是自己，能力不借；只有跳杀那一项，还不会跳的先借给他跳</summary>
        public static Skill Trainee(Skill skill, DrillId id)
        {
            if (id != DrillId.Leap) return skill;
            var s = skill.Copy();
            s.Jump = Max(s.Jump, (RatingsRules.JumpFrom - 45) / 54 * 0.55 + 0.02);
            return s;
        }
    }

    public sealed class Practice : ICoach
    {
        public bool Counts => false;
        sealed class Rep
        {
            public Zone? Zone;
            /// <summary>停住以后亮的换成这一块</summary>
            public Zone? Flip;
            public Toss Toss;
        }

        public readonly DrillId Id;
        public readonly int Level;
        public int Serves => -1;
        public Spot Stand { get; }
        public double Rest { get; }
        /// <summary>多拍是一个球来回打，别的都是多球</summary>
        public bool Multi => Id != DrillId.Rally;
        public readonly List<Mark> Marks = new List<Mark>(24);
        /// <summary>连着进了几个</summary>
        public int Streak;
        readonly Match match;
        readonly Func<double> random;
        int given;
        /// <summary>教练手里的下一个；已经打过来的那个</summary>
        Rep rep, hand;
        /// <summary>打出去了、还没落地的</summary>
        readonly Queue<(Rep Rep, Fault Fault)> flying = new Queue<(Rep, Fault)>();
        Zone? lit;
        bool flipped;
        readonly List<int> order = new List<int>(6);
        int last;

        public Practice(Match match, DrillId id, int level, Func<double> random = null)
        {
            this.match = match;
            this.random = random ?? new Seeded((uint)Environment.TickCount).Next;
            Id = id;
            Level = level;
            Stand = new Spot(0, id == DrillId.Block ? 4 : id == DrillId.Net || id == DrillId.Hold ? 2.5 : 2.9);
            Rest = id == DrillId.Rally ? 0 : id == DrillId.Leap ? 0.6 : 0.4;
        }

        /// <summary>打了几个算数的：多拍两拍算一个</summary>
        public int Hits
        {
            get
            {
                var good = 0;
                foreach (var m in Marks) if (m.Good) good++;
                return Id == DrillId.Rally ? good / 2 : good;
            }
        }
        public int Total => Id == DrillId.Rally ? DrillRules.Reps * 2 : DrillRules.Reps;
        public bool Done => Marks.Count >= Total;

        /// <summary>现在该打哪一块；整个场都算的不亮。每帧问一次：停住了，亮的就换地方</summary>
        public Zone? Lit()
        {
            if (Done) return null;
            if (hand?.Flip != null && !flipped && match.Me.Held)
            {
                flipped = true;
                lit = hand.Zone = hand.Flip;
            }
            return lit;
        }

        // ———— 喂球

        double At(double a, double b, double c) => Level == 1 ? a : Level == 2 ? b : c;
        int Coin() => random() < 0.5 ? -1 : 1;
        /// <summary>左右换着来，偶尔连着两次同一边</summary>
        int Other()
        {
            last = last != 0 && random() < 0.72 ? -last : Coin();
            return last;
        }

        /// <summary>边线里面 w 米宽的一条</summary>
        static Zone Lane(int s, double w) => s > 0 ? new Zone(Court.HalfSingles - w, Court.HalfSingles, 2.4, Court.HalfLength) : new Zone(-Court.HalfSingles, w - Court.HalfSingles, 2.4, Court.HalfLength);
        /// <summary>s = 0 是整条，±1 是一边；edge = 离中线多远才算那一边</summary>
        static Zone Strip(double s, double d0, double d1, double edge = 0) => new Zone(s > 0 ? edge : -Court.HalfSingles, s < 0 ? -edge : Court.HalfSingles, d0, d1);

        public Toss? Toss()
        {
            if (given >= DrillRules.Reps) return null;
            given++;
            rep = Make();
            // 第一个还没喂出来就先亮着
            if (given == 1) lit = rep.Zone;
            return rep.Toss;
        }

        Rep Make()
        {
            var s = Other();
            var c = Coin();
            var jitter = (random() - 0.5) * 0.4;
            Toss Give(Intent intent, double r, double d, double gap, double flat = 0, double speed = 60) => new Toss { Intent = intent, Target = new Spot(r, d), Gap = gap, Flat = flat, Speed = speed };
            switch (Id)
            {
                case DrillId.Smash:
                    return new Rep { Zone = Lane(s, At(1.5, 1.05, 0.72)), Toss = Give(Intent.Deep, c * At(0.4, 0.9, 1.5) + jitter, At(4.2, 4.8, 5.4), At(1.05, 0.9, 0.75), At(0, 0.3, 0.55)) };
                case DrillId.Leap:
                    return new Rep { Zone = Lane(s, At(1.5, 1.05, 0.72)), Toss = Give(Intent.Deep, c * At(0.3, 0.7, 1.2) + jitter, At(4.4, 4.8, 5.3), At(1.2, 1.05, 0.9), At(0, 0, 0.2)) };
                case DrillId.Net:
                    return new Rep { Zone = Strip(At(0, s, s), 0, At(1.6, 1.4, 1.1), At(0, 0, 1)), Toss = Give(Intent.Soft, c * At(0.6, 1.2, 1.8) + jitter, At(1.5, 1.25, 1), At(1, 0.8, 0.6)) };
                case DrillId.Drop:
                {
                    var front = random() < 0.5;
                    return new Rep
                    {
                        Zone = front ? Strip(At(0, s, s), 0, At(2.9, 2.7, 2.4), At(0, 0, 1.3)) : Strip(At(0, s, s), At(4.8, 5.1, 5.5), Court.HalfLength, At(0, 0, 1.3)),
                        Toss = Give(Intent.Deep, c * At(0.7, 1.3, 1.9) + jitter, At(5.2, 5.7, 6.1), At(1, 0.85, 0.7), At(0, 0.3, 0.5)),
                    };
                }
                case DrillId.Block:
                    return new Rep { Zone = Strip(At(0, s, s), 0, At(2.8, 2.6, 2.1), At(0, 0, 0.5)), Toss = Give(Intent.Attack, c * At(0.4, 0.8, 1.4) + jitter, At(4.6, 4.5, 4.4), At(1.3, 1.1, 0.95), 0, At(36, 48, 62)) };
                case DrillId.Hold:
                {
                    var deep = Strip(s, At(4.4, 4.7, 5), Court.HalfLength);
                    var flip = Level == 1 ? (Zone?)null : Level == 3 && random() < 0.34 ? Strip(0, 0, 2.7) : Strip(-s, deep.D0, Court.HalfLength);
                    return new Rep { Zone = deep, Flip = flip, Toss = Give(Intent.Deep, c * At(0.4, 0.9, 1.4) + jitter, At(4.2, 4.6, 5), At(1.15, 1, 0.85)) };
                }
                default:
                {
                    // 六个角：都跑过一遍再重来
                    if (order.Count == 0) Shuffle();
                    var k = order[order.Count - 1];
                    order.RemoveAt(order.Count - 1);
                    var side = k % 2 != 0 ? 1 : -1;
                    var gap = At(1.3, 1.05, 0.85);
                    if (k < 2) return new Rep { Toss = Give(Intent.Soft, side * 1.8, 1, gap) };
                    if (k < 4) return new Rep { Toss = Give(Intent.Attack, side * At(1.7, 1.9, 2.1), 4.4, gap, 0, At(20, 23, 26)) };
                    return new Rep { Toss = Give(Intent.Deep, side * 1.8, At(5.6, 5.9, 6.1), gap, At(0, 0.35, 0.6)) };
                }
            }
        }

        void Shuffle()
        {
            var keys = new double[6];
            for (var i = 0; i < 6; i++) keys[i] = random();
            for (var k = 0; k < 6; k++)
            {
                var i = order.Count;
                while (i > 0 && keys[order[i - 1]] > keys[k]) i--;
                order.Insert(i, k);
            }
        }

        /// <summary>多拍：一个球来回打，前后左右调动</summary>
        public Feed? Feed(Vec? at)
        {
            if (Done) return null;
            var s = Other();
            var wide = At(0.45, 0.75, 1);
            if (!(at is Vec p)) return new Feed { Intent = Intent.Deep, Target = new Spot(0.4 * s, 4.8), Deep = -1 };
            if (Level > 1 && p.Y > 2.1 && random() < At(0, 0.2, 0.35)) return new Feed { Intent = Intent.Attack, Aim = s * wide * 0.7 };
            return new Feed { Intent = random() < At(0.35, 0.45, 0.5) ? Intent.Soft : Intent.Deep, Aim = s * wide };
        }

        // ———— 打得怎么样

        /// <summary>场上出了什么事。这一下有了结果就返回</summary>
        public Mark? Take(in GameEvent e)
        {
            if (e.Kind == EventKind.Hit && e.Side == -1)
            {
                // 我一出手教练就拿起了下一个：他打出来了，才轮到这一个
                hand = rep;
                lit = hand?.Zone;
                flipped = false;
                return null;
            }
            if (Done) return null;
            if (Id == DrillId.Rally)
            {
                // 来回打的不等落地：打过去是界内的就算
                if (e.Kind == EventKind.Hit && e.Side == 1)
                {
                    var f = e.Shot.Flight;
                    return Note((f.Clearance ?? -1) < 0.012 && !e.Shot.Cord ? Fault.Net : Inside(f.Land, -1) ? Fault.None : Fault.Out, null);
                }
                return e.Kind == EventKind.Bounce && e.Side == -1 && e.In ? Note(Fault.Miss, e.P) : (Mark?)null;
            }
            if (e.Kind == EventKind.Hit)
            {
                flying.Enqueue((hand, Wrong(e.Shot, e.Held)));
                return null;
            }
            if (e.Kind != EventKind.Bounce) return null;
            if (e.Side == -1) return Note(Fault.Miss, e.P);
            if (flying.Count == 0) return null;
            var (rep1, fault) = flying.Dequeue();
            if (!e.In) return Note(e.P.Z > 0 ? Fault.Net : Fault.Out, e.P);
            var p = ToLocal(-1, e.P);
            if (fault != Fault.None || !(rep1.Zone is Zone zone) || zone.Has(p)) return Note(fault, e.P);
            var mid = zone.R0 + zone.R1;
            return Note(p.R < zone.R0 || p.R > zone.R1 ? (mid != 0 && Sign(p.R) != Sign(mid) ? Fault.Side : Fault.Line) : p.D > zone.D1 ? Fault.Short : Fault.Deep, e.P);
        }

        Fault Wrong(in Shot shot, bool held)
        {
            if (Id == DrillId.Leap && shot.Stroke != Stroke.JumpSmash) return shot.Intent == Intent.Attack ? Fault.Jump : Fault.Smash;
            if (Id == DrillId.Smash && shot.Intent != Intent.Attack) return Fault.Smash;
            if (Id == DrillId.Hold && !held) return Fault.Hold;
            return Fault.None;
        }

        Mark Note(Fault fault, Vec? at)
        {
            var m = new Mark { Fault = fault, At = at };
            Marks.Add(m);
            Streak = m.Good ? Streak + 1 : 0;
            return m;
        }
    }
}
