// 正在演的一拍、换片段时的接缝、手脚的反解。对应网页版 mover.ts 的中段

using System;
using static Badie.Rules.JsMath;
using static Badie.Motion.MoreMath;

namespace Badie.Motion
{
    /// <summary>正在演的一拍。几份轮着用，不要新内存；认是不是同一拍看 Id，不看是不是同一个对象</summary>
    internal sealed class Play
    {
        public int Id;
        public Move Move;
        public Clip Clip;
        /// <summary>片段里的时刻，放多快，从哪开始放的</summary>
        public double Tau, Rate, From;
        /// <summary>片段的场地位置 → 现在的场地位置：开始、击球、回位三处的差</summary>
        public V3 D0, D1, D2;
        public V3 Target, Sweet;
        /// <summary>多挪的那段路到这一刻走完：高球是举好拍等球的时候，别的球是碰球的时候</summary>
        public double Set;
        /// <summary>举好拍等球那一刻，比碰球时少挪多少：等的地方离击球的地方最多 Step0 这么远，不会等完了又跑一大步</summary>
        V3 press;
        /// <summary>球打出去了</summary>
        public bool Hit;
        /// <summary>离得远，一直跑到对手快出手</summary>
        public bool Run;
        /// <summary>发球，或者拿着球等着发</summary>
        public bool Serving;
        /// <summary>打完多久落地：跳起来多出来的那截高度，落地前要还完，不然腿够不着地</summary>
        public double Land;
        /// <summary>玩家自己的动作</summary>
        bool own;

        const int Parts = 24;
        /// <summary>高球：举着拍等的地方，离击球的地方最多这么远（米）</summary>
        internal const double Step0 = 0.25;
        /// <summary>片段里走了多少路，用来分摊误差：走得快的时候多分</summary>
        readonly double[] way = new double[Parts + 1], back = new double[Parts + 1];
        /// <summary>等待、走开、回位临时拼的那一拍</summary>
        readonly Move draft = new Move { Loose = 9 };

        public void Begin(int id, MoveLibrary lib, Move move, double tau)
        {
            Id = id;
            Move = move;
            Clip = lib.Clips[move.S];
            Tau = From = tau;
            Rate = 1;
            D0 = D1 = D2 = Target = Sweet = default;
            Hit = Run = false;
            Serving = move.Kind == "serve";
            own = Clip.Who == 3;
            Land = own ? Landing(move.T1) : 0.3;
            Set = move.Loose < 9 && move.Hold > tau + 0.05 ? move.Hold : move.T1;
            press = default;
            if (Set < move.T1)
            {
                Clip.Walk(Set, out var ax, out var az);
                Clip.Walk(move.T1, out var bx, out var bz);
                var go = Hypot(bx - ax, bz - az);
                press = new V3(bx - ax, 0, bz - az) * Max(0, 1 - Step0 / Max(0.01, go));
            }
            Travel(tau, Set, way);
            Travel(move.T1, move.T2 > 0 ? move.T2 : move.T3, back);
        }

        /// <summary>把一段等待、走动当成“已经打完的一拍”来放</summary>
        public void Begin(int id, MoveLibrary lib, Rest r, double tau)
        {
            var m = draft;
            m.S = r.S;
            m.Group = Group.Rest;
            m.Kind = r.Kind == RestKind.Wait ? "wait" : r.Kind == RestKind.Serve ? "serve" : "after";
            m.T0 = m.T1 = r.From;
            m.T2 = -1;
            m.T3 = r.To;
            m.BackX = r.GoX;
            m.BackZ = r.GoZ;
            m.Dive = false;
            Begin(id, lib, m, tau);
        }

        /// <summary>从 from 那一拍的第 t 秒起，借它的脚步走到 end</summary>
        public void Begin(int id, MoveLibrary lib, Move from, double t, double end, bool hop, double goX, double goZ)
        {
            var m = draft;
            m.S = from.S;
            m.Group = Group.Home;
            m.Kind = from.Kind;
            m.T0 = m.T1 = t;
            m.T2 = hop ? from.T2 : -1;
            m.T3 = hop ? from.T3 : end;
            m.BackX = goX;
            m.BackZ = goZ;
            m.Dive = from.Dive;
            Begin(id, lib, m, t);
        }


        double Landing(double hit)
        {
            double soon = 9;
            foreach (var side in Clip.Plants)
                for (var i = 0; i < side.Length; i += 2)
                {
                    // 碰球时有脚踩着：没跳
                    if (side[i] <= hit && hit <= side[i + 1]) return 0.3;
                    if (side[i] > hit) soon = Min(soon, side[i] - hit);
                }
            return Clamp(soon, 0.08, 0.3);
        }

        public double Until => Move.T2 > 0 ? Move.T2 : Move.T3;

        /// <summary>打完到这一段结束，一只脚平均有多久离着地：多挪的路只能在这时候走</summary>
        public double Free
        {
            get
            {
                double tc = Move.T1, end = Until;
                if (!own) return end - tc;
                double held = 0;
                foreach (var side in Clip.Plants)
                    for (var i = 0; i < side.Length; i += 2) held += Max(0, Min(side[i + 1], end) - Max(side[i], tc));
                return end - tc - held / 2;
            }
        }

        static readonly double[] ease = Eases();
        static double[] Eases()
        {
            // 刚起动和停下来那一点少分
            var list = new double[Parts + 1];
            for (var i = 1; i <= Parts; i++) list[i] = Pow(Sin(Pi * (i - 0.5) / Parts), 0.5);
            return list;
        }

        void Travel(double a, double b, double[] list)
        {
            list[0] = 0;
            Clip.Walk(a, out var px, out var pz);
            for (var i = 1; i <= Parts; i++)
            {
                Clip.Walk(a + (b - a) * i / Parts, out var x, out var z);
                list[i] = list[i - 1] + (Hypot(x - px, z - pz) + 0.012) * ease[i];
                px = x;
                pz = z;
            }
            var all = list[Parts];
            for (var i = 0; i <= Parts; i++) list[i] /= all;
        }

        static double Along(double[] list, double u)
        {
            var x = Clamp01(u) * Parts;
            var i = Math.Min(Parts - 1, (int)Math.Floor(x));
            return list[i] + (list[i + 1] - list[i]) * (x - i);
        }

        /// <summary>这一刻，片段要整体挪多少</summary>
        public V3 Shift(double t)
        {
            var tc = Move.T1;
            if (t <= tc)
            {
                var u = Clamp01((t - From) / Max(0.01, Set - From));
                // 鱼跃：匀着过去。全挤在脚离地的那一小截里，人就像闪过去的
                if (t > Set) return D1 + press * (1 - Smooth((t - Set) / Max(0.01, tc - Set)));
                return V3.Lerp(D0, D1 + press, Move.Dive ? 0.2 * Along(way, u) + 0.8 * u : Along(way, u));
            }
            return V3.Lerp(D1, D2, Along(back, (t - tc) / Max(0.01, Until - tc)));
        }

        /// <summary>踩着地的脚：整段踩地用同一个差值；迈步时从上一个踩点的差值过渡到下一个。返回脚踩着没有</summary>
        public bool Step(int side, double t, out V3 shift)
        {
            var list = Clip.Plants[side];
            var before = -1;
            for (var i = 0; i < list.Length; i += 2)
            {
                double on = list[i], off = list[i + 1];
                if (off < From) continue;
                if (t < on)
                {
                    var b = Held(list, i);
                    var a = before >= 0 ? Held(list, before) : Shift(From);
                    var t0 = before >= 0 ? list[before + 1] : From;
                    var u = Clamp01((t - t0) / Max(0.01, on - t0));
                    b = V3.Lerp(b, a, 1 - Smooth(u));
                    // 腾空时脚跟着身子走，落地前再对准踩点
                    var up = Sin(Pi * u);
                    shift = V3.Lerp(b, Shift(t), up * up * Clamp01((on - t0) / 0.3));
                    return false;
                }
                if (t <= off)
                {
                    shift = Held(list, i);
                    return true;
                }
                before = i;
            }
            shift = Shift(t);
            if (before >= 0) shift = V3.Lerp(shift, Held(list, before), 1 - Smooth((t - list[before + 1]) / 0.3));
            return false;
        }

        /// <summary>脚离踩地有多近：踩着是 1，刚离地、快落地是中间，腾在空中是 0</summary>
        public double Near(int side, double t, double lead)
        {
            var list = Clip.Plants[side];
            double most = 0;
            for (var i = 0; i < list.Length; i += 2)
            {
                if (list[i + 1] < From) continue;
                var gap = Max(list[i] - t, t - list[i + 1]);
                most = Max(most, 1 - Smooth(gap / lead));
            }
            return most;
        }

        /// <summary>从 t 起至少过 least 秒，这只脚下一次落地还有多久（录像里的秒）。正踩着、还要踩一阵：0；后面没有了：-1</summary>
        public double Next(int side, double t, double least)
        {
            var list = Clip.Plants[side];
            for (var i = 0; i < list.Length; i += 2)
            {
                if (list[i + 1] < t + least + 0.05) continue;
                return Max(0, list[i] - t);
            }
            return -1;
        }

        /// <summary>这次踩地按哪一刻的差值算。击球前就踩住的，击球后（回位的落点这时才定）也不许变，不然脚会一帧跳开</summary>
        V3 Held(double[] list, int i)
        {
            double on = list[i], at = (Max(on, From) + list[i + 1]) / 2, tc = Move.T1;
            if (own)
            {
                if (on <= tc) at = Min(at, tc);
                // 跳完落地：脚落在身子底下，不去够身子还没到的地方
                else if (on < tc + Land + 0.02) at = on + (at - on) * 0.4;
            }
            return Shift(at);
        }
    }

    /// <summary>接缝：旧姿势和新姿势的差，带着原来的速度，在 T 秒里平滑归零</summary>
    internal struct Seam
    {
        // 差多少、差得多快，都写成“绕哪根轴转多少弧度”的一根向量：三个方向的速度都接得上
        V3 x0, v0;
        double T;

        /// <summary>接的时候最多多猛，弧度/秒²</summary>
        const double Hard = 80;

        public static Seam New => new Seam { T = 0.01 };

        public static V3 Turned(in Quat q)
        {
            var s = Hypot(q.X, q.Y, q.Z);
            var k = s > 1e-9 ? 2 * Atan2(s, Abs(q.W)) / s * (q.W < 0 ? -1 : 1) : 2;
            return new V3(q.X * k, q.Y * k, q.Z * k);
        }

        public void Set(in Quat offset, in Quat before, double dt, double time, double most)
        {
            x0 = Turned(offset);
            v0 = dt > 0 ? ((x0 - Turned(before)) * (1 / dt)).ClampLength(0, 14) : default;
            // 差得多、转得快就多用一点时间，最多 most：真人的骨头一下子转不了那么猛
            T = Min(most, Max(time, Max(Math.Sqrt(5.8 * x0.Length / Hard), 4.5 * v0.Length / Hard)));
        }

        public void Clear() => x0 = v0 = default;

        public Quat At(double t)
        {
            if (t >= T) return Quat.Identity;
            var v = new V3(Quintic(x0.X, v0.X, T, t), Quintic(x0.Y, v0.Y, T, t), Quintic(x0.Z, v0.Z, T, t));
            var a = v.Length;
            return a > 1e-9 ? Quat.Around(v * (1 / a), a) : Quat.Identity;
        }

        /// <summary>从 x0、速度 v0 出发，T 秒时位置、速度、加速度都到 0</summary>
        public static double Quintic(double x0, double v0, double T, double t)
        {
            if (t >= T) return 0;
            if (x0 < 0) return -Quintic(-x0, -v0, T, t);
            var a0 = Max(0, (-8 * v0 * T - 20 * x0) / (T * T));
            var t2 = T * T;
            var t3 = t2 * T;
            var a = -(a0 * t2 + 6 * v0 * T + 12 * x0) / (2 * t3 * t2);
            var b = (3 * a0 * t2 + 16 * v0 * T + 30 * x0) / (2 * t2 * t2);
            var c = -(3 * a0 * t2 + 12 * v0 * T + 20 * x0) / (2 * t3);
            return ((((a * t + b) * t + c) * t + a0 / 2) * t + v0) * t + x0;
        }
    }

    /// <summary>临时让开的那一点角度：追着目标走，起步和停下都不猛</summary>
    internal struct Ease
    {
        V3 x, v;

        public Quat To(in Quat goal, double dt, double quick, bool jump, double part = 1)
        {
            var to = Seam.Turned(goal);
            if (jump) (x, v) = (to, default);
            else
            {
                var d = x - to;
                var t = (v + d * quick) * dt;
                var e = Exp(-quick * dt);
                x = to + (d + t) * e;
                v = (v - t * quick) * e;
            }
            var a = x.Length;
            return a > 1e-9 ? Quat.Around(x * (1 / a), a * part) : Quat.Identity;
        }
    }

    internal static class Limb
    {
        /// <summary>两段反解：让末端到 goal，弯的方向照原来的。快伸直时弯向不稳，掺一点 prefer（膝盖朝脚尖），不会左右跳</summary>
        /// ahead：膝盖只能往前弯，最多往两边偏六十度（V3.Zero = 不管）。脚的目标离录像里很远时，照原来的弯向会弯到背后去
        public static void Reach(Figure a, int i0, int i1, int i2, in V3 goal, in V3 prefer, in V3 ahead = default)
        {
            V3 p0 = a.Pos[i0], p1 = a.Pos[i1], p2 = a.Pos[i2];
            var l1 = V3.Distance(p0, p1);
            var l2 = V3.Distance(p1, p2);
            var line = goal - p0;
            var full = line.Length;
            var d = Clamp(full, Abs(l1 - l2) + 0.02, (l1 + l2) * 0.9985);
            line /= full == 0 ? 1 : full;
            // 膝盖、手肘朝哪边：取原来的弯向，去掉沿线的分量
            var was = (p2 - p0).Normalized;
            var bend = p1 - p0 + prefer * 0.05;
            bend += was * -V3.Dot(bend, was);
            bend = bend.Turn(Quat.Between(was, line)).Normalized;
            if (ahead.LengthSq > 0)
            {
                var front = (ahead - line * V3.Dot(ahead, line)).Normalized;
                var c = V3.Dot(bend, front);
                if (c < 0.5) bend = (bend + front * (2 * (0.5 - c))).Normalized;
            }
            var x = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
            var h = Math.Sqrt(Max(0, l1 * l1 - x * x));
            var mid = p0 + line * x + bend * h;
            a.Rot[i0] = Quat.Between((p1 - p0).Normalized, (mid - p0).Normalized) * a.Rot[i0];
            var end = p0 + line * d;
            a.Rot[i1] = Quat.Between((p2 - p1).Normalized, (end - mid).Normalized) * a.Rot[i1];
            a.Pos[i1] = mid;
            a.Pos[i2] = end;
        }
    }
}
