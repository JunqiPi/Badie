// 动作库：一整段一整段的真人单打动作，和从里面挑出来的一拍一拍。只读，两个人共用一份。
//
// 对应网页版 mover.ts 的前半截（loadMoves、loadCheers、sample、cuesOf）

using System;
using System.Collections.Generic;
using static Badie.Rules.JsMath;
using static Badie.Motion.MoreMath;

namespace Badie.Motion
{
    /// <summary>一段动作：姿势隔一会儿存一个，中间插值</summary>
    public sealed class Clip
    {
        public string Id;
        /// <summary>存了几个姿势</summary>
        public int Count;
        /// <summary>从第几秒开始</summary>
        public double T0;
        /// <summary>右脚、左脚各自踩着地的那几截：起、止、起、止……（秒）</summary>
        public double[][] Plants;
        internal ushort[] Times;
        internal short[] Hips;
        /// <summary>一根骨头接一根骨头地存：骨头 × Count + 第几个</summary>
        internal uint[] Q;
        /// <summary>是哪位真实球员的：0 控制型，1 高个子重炮，2 弹跳型重炮，3 玩家自己那个人</summary>
        public int Who;

        const double Hz = 240;

        /// <summary>第 t 秒在第几格（1/240 秒一格），掐头去尾</summary>
        internal double Tick(double t) => Clamp((t - T0) * Hz, 0, Times[Count - 1]);

        /// <summary>第 t 秒的姿势</summary>
        public void Sample(double t, Posture into)
        {
            var k = Tick(t);
            var lo = 0;
            var hi = Count - 1;
            while (hi - lo > 1)
            {
                var m = (lo + hi) >> 1;
                if (Times[m] <= k) lo = m;
                else hi = m;
            }
            var u = Clamp01((k - Times[lo]) / Math.Max(1, Times[hi] - Times[lo]));
            for (var i = 0; i < Figure.Count; i++) into.Q[i] = Quat.Slerp(Unpack(Q[i * Count + lo]), Unpack(Q[i * Count + hi]), u);
            into.Hips = HipsAt(lo, hi, u);
        }

        V3 HipsAt(int lo, int hi, double u)
        {
            var h = Hips;
            var n = Count;
            return new V3(h[lo] + (h[hi] - h[lo]) * u, h[n + lo] + (h[n + hi] - h[n + lo]) * u, h[2 * n + lo] + (h[2 * n + hi] - h[2 * n + lo]) * u) * (1.0 / 2000);
        }

        /// <summary>只要骨盆在地上的位置，不解骨头</summary>
        internal void Walk(double t, out double x, out double z)
        {
            var k = Tick(t);
            // 第一个不早于 k 的，至少是第 1 个
            var lo = 0;
            var i = Count - 1;
            while (i - lo > 1)
            {
                var m = (lo + i) >> 1;
                if (Times[m] < k) lo = m;
                else i = m;
            }
            var u = (k - Times[i - 1]) / Math.Max(1, Times[i] - Times[i - 1]);
            var n = Count * 2;
            x = (Hips[i - 1] + (Hips[i] - Hips[i - 1]) * u) / 2000;
            z = (Hips[n + i - 1] + (Hips[n + i] - Hips[n + i - 1]) * u) / 2000;
        }

        /// <summary>这段时间里两只脚都离地多久</summary>
        internal double Air(double a, double b)
        {
            var n = 0;
            for (var t = a; t < b; t += 0.01) if (!Down(Plants[0], t) && !Down(Plants[1], t)) n++;
            return n / 100.0;
        }
        internal static bool Down(double[] side, double t)
        {
            for (var i = 0; i < side.Length; i += 2) if (t >= side[i] && t <= side[i + 1]) return true;
            return false;
        }

        // 一个朝向压成 32 位：最大的那一格不存（高两位记是哪格），另外三格各十位
        static readonly double[] Level = Levels();
        static double[] Levels()
        {
            // 就是 Math.SQRT1_2
            const double root = 0.7071067811865476;
            var list = new double[1024];
            for (var i = 0; i < 1024; i++) list[i] = (i / 1023.0 - 0.5) * 2 * root;
            return list;
        }

        static Quat Unpack(uint u)
        {
            double a = Level[(u >> 20) & 1023], b = Level[(u >> 10) & 1023], c = Level[u & 1023];
            var d = Math.Sqrt(Max(0, 1 - (a * a + b * b + c * c)));
            switch (u >> 30)
            {
                case 0: return new Quat(d, a, b, c);
                case 1: return new Quat(a, d, b, c);
                case 2: return new Quat(a, b, d, c);
                default: return new Quat(a, b, c, d);
            }
        }
    }

    /// <summary>一个姿势：每根骨头从站姿转了多少，骨盆在哪</summary>
    public sealed class Posture
    {
        public readonly Quat[] Q = new Quat[Figure.Count];
        public V3 Hips;

        public Posture() => Array.Fill(Q, Quat.Identity);

        public void CopyFrom(Posture o)
        {
            Array.Copy(o.Q, Q, Q.Length);
            Hips = o.Hips;
        }
    }

    /// <summary>一拍是哪一类：挑动作时先看这个</summary>
    public enum Group { Over, BackOver, Fore, Back, ForeNet, BackNet, DiveFore, DiveBack, Serve, Rest, Home, Other }

    /// <summary>从动作里挑出来的一拍</summary>
    public sealed class Move
    {
        /// <summary>第几段动作</summary>
        public int S;
        public Group Group;
        /// <summary>什么球，看的时候用</summary>
        public string Kind;
        /// <summary>对手出手、自己击球、对手再出手（−1 = 没有了）、这段能用到哪</summary>
        public double T0, T1, T2, T3;
        /// <summary>击球点离骨盆多远，和它的高度</summary>
        public V3 At;
        public double H;
        /// <summary>跑过去、跑回来各走了多远</summary>
        public double GoX, GoZ, BackX, BackZ, PosX, PosZ;
        public double Jump;
        /// <summary>启动步：对手出手前后、对手再出手前，两脚离地多久（秒）</summary>
        public double Hop, NextHop;
        /// <summary>发球：拿球的手离击球点多远（米）；没有就是 NaN</summary>
        public double Hand = double.NaN;

        internal bool Dive, Flick;
        /// <summary>这一拍自己的回位脚步，在 MoveLibrary 的脚步表里从第几个到第几个</summary>
        internal int CueFrom, CueTo;
        /// <summary>头顶球：人到位、拍子举好、两脚踩稳的那一刻；身子还动得多厉害、手举得够不够（越小越像在等球）</summary>
        internal double Hold, Loose;
        /// <summary>发球：收完拍到下次起跳，拍子举着多久（秒）</summary>
        internal double Wave;
    }

    public enum RestKind { Wait, Serve, After }

    /// <summary>没有球打的时候的真人动作：Wait 等对方发球，Serve 自己准备发球，After 一分结束后走开</summary>
    public sealed class Rest
    {
        public int S;
        public RestKind Kind;
        public double From, To;
        /// <summary>走了多远；开头和结尾面朝哪边（弧度，0 = 对着网）</summary>
        public double GoX, GoZ, Yaw0, Yaw1;
        /// <summary>等待结束后紧接着的那一拍；没有就是 null</summary>
        public Move Next;
    }

    /// <summary>能拿来回位的一小段真人脚步：从这一刻的姿势起，接着放到 End</summary>
    internal struct Cue
    {
        public Move M;
        public double T, End;
        /// <summary>结尾带着启动步</summary>
        public bool Hop;
        /// <summary>往后退、转身的脚步：只在去接球的时候用</summary>
        public bool Away;
        /// <summary>到 End 走了多远</summary>
        public double GoX, GoZ;
        /// <summary>这一段里身子几乎没动的时间占几成</summary>
        public double Still;
        /// <summary>从这里到这一段结束，拍子举着多久（秒）</summary>
        public double Wave;
        /// <summary>姿势：骨盆高、朝向、速度，两只脚踝和握拍手离骨盆多远。网页存的是 32 位，这里也一样</summary>
        public float Hip, Yaw, Vx, Vz;
        /// <summary>从这里到这一段结束，胯最低到哪</summary>
        public float Dip;
        public float RightX, RightY, RightZ, LeftX, LeftY, LeftZ, HandX, HandY, HandZ;
    }

    public sealed class MoveLibrary
    {
        /// <summary>拍子在手里的朝向；击球点离握拍点多远</summary>
        public readonly Quat Racket;
        public readonly double Reach;
        public readonly Clip[] Clips;
        public readonly Move[] Moves;
        public readonly Rest[] Rests;
        internal Cue[] Cues;

        /// <summary>启动步：真人在对手击球前这么久开始起跳，击球那一刻正好在空中，落地就蹬出去</summary>
        internal const double HopTime = 0.3;

        /// <summary>moves.bin，压着的、解开的都行</summary>
        public MoveLibrary(byte[] file)
        {
            var p = new Packed(file);
            Clips = ReadClips(p);
            Racket = p.Head["racket"]["q"].Quat;
            Reach = p.Head["racket"]["reach"].Number;
            var strokes = p.Head["strokes"];
            Moves = new Move[strokes.Count];
            for (var i = 0; i < Moves.Length; i++)
            {
                var o = strokes[i];
                var kind = o["k"].Text;
                var t = o["t"];
                var m = Moves[i] = new Move
                {
                    S = o["s"].Int, Group = GroupOf(o["g"].Text), Kind = kind, T0 = t[0].Number, T1 = t[1].Number, T2 = t[2].Number, T3 = t[3].Number,
                    At = o["at"].V3, H = o["h"].Number, GoX = o["go"][0].Number, GoZ = o["go"][1].Number, BackX = o["back"][0].Number, BackZ = o["back"][1].Number,
                    PosX = o["pos"][0].Number, PosZ = o["pos"][1].Number, Jump = o["jump"].Number, Hand = o["hand"]?.Number ?? double.NaN, Dive = kind == "dive", Flick = kind == "bhdrop",
                };
                var clip = Clips[m.S];
                m.Hop = clip.Air(m.T0 - 0.1, m.T0 + 0.25);
                m.NextHop = m.T2 > 0 ? clip.Air(m.T2 - HopTime, m.T2 + 0.05) : 0;
            }
            var rests = p.Head["rests"];
            Rests = new Rest[rests.Count];
            for (var i = 0; i < Rests.Length; i++)
            {
                var o = rests[i];
                var kind = o["k"].Text;
                var r = Rests[i] = new Rest
                {
                    S = o["s"].Int, Kind = kind == "wait" ? RestKind.Wait : kind == "serve" ? RestKind.Serve : RestKind.After, From = o["t"][0].Number, To = o["t"][1].Number,
                    GoX = o["go"][0].Number, GoZ = o["go"][1].Number, Yaw0 = o["yaw"][0].Number, Yaw1 = o["yaw"][1].Number,
                };
                r.Next = After(r);
            }
        }

        internal static Clip[] ReadClips(Packed p)
        {
            var list = p.Head["streams"];
            var clips = new Clip[list.Count];
            for (var i = 0; i < clips.Length; i++)
            {
                var o = list[i];
                var n = o["n"].Int;
                var at = p.Start + o["at"].Int;
                var c = clips[i] = new Clip { Id = o["id"].Text, Count = n, T0 = o["t0"].Number, Plants = new double[2][], Times = new ushort[n], Hips = new short[n * 3], Q = new uint[n * Figure.Count] };
                for (var side = 0; side < 2; side++)
                {
                    var from = o["plants"][side];
                    var to = c.Plants[side] = new double[from.Count * 2];
                    for (var k = 0; k < from.Count; k++)
                    {
                        to[k * 2] = from[k][0].Number;
                        to[k * 2 + 1] = from[k][1].Number;
                    }
                }
                // 存的都是低位在前，手机和电脑也都是。骨盆每个姿势占四格，只用前三格
                Buffer.BlockCopy(p.Bytes, at, c.Times, 0, n * 2);
                at += (n * 2 + 3) & ~3;
                Buffer.BlockCopy(p.Bytes, at, c.Hips, 0, n * 6);
                at += n * 8;
                Buffer.BlockCopy(p.Bytes, at, c.Q, 0, c.Q.Length * 4);
                c.Who = WhoIs(c.Id);
            }
            return clips;
        }

        static int WhoIs(string id)
        {
            if (id[0] == 'U') return 3;
            if (id[0] == 'W') return 4;
            // 后来补的男子单打：三位男选手都当自己的用
            if (id[0] == 'M') return 5;
            if (id[id.Length - 1] == 'S') return 0;
            var n = 0;
            foreach (var c in id)
            {
                if (c < '0' || c > '9') break;
                n = n * 10 + (c - '0');
            }
            return n > 0 && n < 30 ? 1 : 2;
        }

        static Group GroupOf(string g)
        {
            switch (g)
            {
                case "over": return Group.Over;
                case "back-over": return Group.BackOver;
                case "fore": return Group.Fore;
                case "back": return Group.Back;
                case "fore-net": return Group.ForeNet;
                case "back-net": return Group.BackNet;
                case "dive-fore": return Group.DiveFore;
                case "dive-back": return Group.DiveBack;
                case "serve": return Group.Serve;
                default: return Group.Other;
            }
        }

        Move After(Rest r)
        {
            foreach (var m in Moves)
                if (m.S == r.S && !m.Dive && Math.Abs((m.Group == Group.Serve ? m.T1 : m.T0) - r.To - 0.34) < 0.03 && (m.Group == Group.Serve) == (r.Kind == RestKind.Serve)) return m;
            return null;
        }

        /// <summary>把每一段比赛里“打完到下次起跳”和“往网前跑”的脚步，按 0.05 秒切成起点。整个动作库只算一次</summary>
        internal Cue[] CuesOf(Figure a)
        {
            if (Cues != null) return Cues;
            var list = new List<Cue>();
            var pose = new Posture();
            foreach (var m in Moves)
            {
                m.CueFrom = m.CueTo = list.Count;
                Settle(a, pose, m);
                if (m.Group == Group.Serve && m.T2 > 0)
                {
                    var up = 0;
                    for (var t = m.T1 + 0.2; t < m.T2; t += 0.05) up += Raised(a, pose, Clips[m.S], t);
                    m.Wave = up * 0.05;
                }
                if (m.Dive || m.Group == Group.Serve) continue;
                if (m.T2 > 0) Cut(list, a, pose, m, m.T1 + 0.16, m.T2 - HopTime, true, false);
                m.CueTo = list.Count;
                // 从后场跑回来，和往网前跑是同一种步子：借上网的前半段，拍子还没伸出去
                if (m.H < 1.5) Cut(list, a, pose, m, m.T0 + 0.1, m.T1 - 0.3, false, false);
                else
                {
                    Cut(list, a, pose, m, m.T0 + 0.05, m.T1 - 0.75, false, true);
                    Cut(list, a, pose, m, m.T0 + 0.05, m.T1 - 0.55, false, true);
                }
            }
            return Cues = list.ToArray();
        }

        /// <summary>头顶球在哪一刻等：击球前 0.38 到 0.8 秒里，身子最慢、脚踩得最稳、拍子已经举起来的那一刻</summary>
        void Settle(Figure a, Posture pose, Move m)
        {
            m.Hold = m.T1 - 0.4;
            m.Loose = 9;
            if (m.H < 1.5 || m.Dive || m.Group == Group.Serve) return;
            var s = Clips[m.S];
            s.Walk(m.T1, out var ex, out var ez);
            for (var k = 19; k <= 40; k++)
            {
                var t = m.T1 - k * 0.02;
                if (t < m.T0 + 0.2) break;
                s.Walk(t - 0.04, out var x0, out var z0);
                s.Walk(t + 0.04, out var x1, out var z1);
                s.Sample(t, pose);
                Array.Copy(pose.Q, a.Rot, Figure.Count);
                a.Pos[0] = pose.Hips;
                a.Chain(a.Skeleton.At);
                var loose = Hypot(x1 - x0, z1 - z0) / 0.08 + Max(0, Hypot(ex - (x0 + x1) / 2, ez - (z0 + z1) / 2) - 0.2) * 3 + (Clip.Down(s.Plants[0], t) ? 0 : 0.6) + (Clip.Down(s.Plants[1], t) ? 0 : 0.6) + Max(0, a.Pos[Bone.Chest].Y + 0.05 - a.Pos[Bone.RightHand].Y) * 6;
                if (loose >= m.Loose) continue;
                m.Loose = loose;
                m.Hold = t;
            }
        }

        /// <summary>这一刻拍子是不是举着：握拍的手高过胸口，或者拍头竖到下巴以上。真人打完回位从来不这样</summary>
        int Raised(Figure a, Posture pose, Clip s, double t)
        {
            s.Sample(t, pose);
            Array.Copy(pose.Q, a.Rot, Figure.Count);
            a.Pos[0] = pose.Hips;
            a.Chain(a.Skeleton.At);
            double hand = a.Pos[Bone.RightHand].Y, chest = a.Pos[Bone.Chest].Y;
            return hand > chest || hand + new V3(0, Reach, 0).Turn(a.Rot[Bone.RightHand] * Racket).Y > chest + 0.3 ? 1 : 0;
        }

        void Cut(List<Cue> list, Figure a, Posture pose, Move m, double from, double end, bool hop, bool away)
        {
            var s = Clips[m.S];
            s.Sample(end, pose);
            double ex = pose.Hips.X, ez = pose.Hips.Z;
            // 从后往前数：到这一段结尾，有几成时间慢过每秒 0.45 米
            var slow = new List<int>();
            var hips = new List<float>();
            var high = new List<int>();
            for (var t = from; t < end - 0.02; t += 0.05)
            {
                s.Sample(t + 0.05, pose);
                double x = pose.Hips.X, z = pose.Hips.Z;
                s.Sample(t, pose);
                hips.Add((float)pose.Hips.Y);
                slow.Add(Hypot(x - pose.Hips.X, z - pose.Hips.Z) < 0.0225 ? 1 : 0);
                high.Add(Raised(a, pose, s, t));
            }
            // 启动步那一截也不举
            if (hop)
                for (var k = 0; k < 6; k++) high.Add(Raised(a, pose, s, end + k * 0.05));
            var k0 = 0;
            for (var t = from; t < end - 0.16; t += 0.05, k0++)
            {
                s.Sample(t + 0.02, pose);
                double x1 = pose.Hips.X, z1 = pose.Hips.Z;
                s.Sample(t - 0.02, pose);
                double x0 = pose.Hips.X, z0 = pose.Hips.Z;
                s.Sample(t, pose);
                Array.Copy(pose.Q, a.Rot, Figure.Count);
                a.Pos[0] = pose.Hips;
                // 起点表两个人共用，一律按标准身材算
                a.Chain(a.Skeleton.At);
                var still = 0;
                for (var k = k0; k < slow.Count; k++) still += slow[k];
                var wave = 0;
                for (var k = k0; k < high.Count; k++) wave += high[k];
                var dip = (float)pose.Hips.Y;
                for (var k = k0; k < hips.Count; k++) dip = Math.Min(dip, hips[k]);
                V3 hip = a.Pos[0], right = a.Pos[Bone.RightFoot], left = a.Pos[Bone.LeftFoot], hand = a.Pos[Bone.RightHand];
                list.Add(new Cue
                {
                    M = m, T = t, End = end, Hop = hop, Away = away, Still = still / Max(1, slow.Count - k0), Wave = wave * 0.05, GoX = ex - pose.Hips.X, GoZ = ez - pose.Hips.Z,
                    Hip = (float)pose.Hips.Y, Dip = dip, Yaw = (float)YawOf(pose.Q[0]), Vx = (float)((x1 - x0) / 0.04), Vz = (float)((z1 - z0) / 0.04),
                    RightX = (float)(right.X - hip.X), RightY = (float)right.Y, RightZ = (float)(right.Z - hip.Z),
                    LeftX = (float)(left.X - hip.X), LeftY = (float)left.Y, LeftZ = (float)(left.Z - hip.Z),
                    HandX = (float)(hand.X - hip.X), HandY = (float)hand.Y, HandZ = (float)(hand.Z - hip.Z),
                });
            }
        }

        internal static double YawOf(in Quat q) => Atan2(2 * (q.X * q.Z + q.W * q.Y), 1 - 2 * (q.X * q.X + q.Y * q.Y));
    }

    /// <summary>庆祝、落寞：一圈接得上的真人动作</summary>
    public sealed class Dance
    {
        public string Id;
        public int S;
        /// <summary>一圈几秒、几拍</summary>
        public double Long, Beats;
        /// <summary>输的人用的</summary>
        public bool Lose;
    }

    public sealed class CheerLibrary
    {
        public readonly Clip[] Clips;
        public readonly Dance[] Dances;
        public readonly Clip RallyLift;

        /// <summary>cheers.bin，压着的、解开的都行</summary>
        public CheerLibrary(byte[] file)
        {
            var p = new Packed(file);
            Clips = MoveLibrary.ReadClips(p);
            var list = p.Head["dances"];
            Dances = new Dance[list.Count];
            for (var i = 0; i < Dances.Length; i++)
            {
                var o = list[i];
                if (o["id"].Text == "trophy" && o["long"].Number >= 7.28) RallyLift = Clips[o["s"].Int];
                Dances[i] = new Dance { Id = o["id"].Text, S = o["s"].Int, Long = o["long"].Number, Beats = o["beats"].Number, Lose = o["lose"].Yes };
            }
        }

        /// <summary>赢的人选的那一段；没有这个名字就跳第一段</summary>
        public Dance Win(string id)
        {
            foreach (var d in Dances) if (d.Id == id) return d;
            foreach (var d in Dances) if (!d.Lose) return d;
            return null;
        }
        public Dance Lose
        {
            get
            {
                foreach (var d in Dances) if (d.Lose) return d;
                return null;
            }
        }
    }
}
