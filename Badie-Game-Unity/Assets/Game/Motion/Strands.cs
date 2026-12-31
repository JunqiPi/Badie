// 长头发的骨头链：马尾、辫子、披下来的长发。
//
// 四条规矩：
//   一、想回到的样子按头的朝向算，不按上一节的弯曲算。不然上面弯一点，下面会越卷越厉害。
//   二、固定步长。画面快慢不同，头发甩出来一样；两步之间按“离头差多少”补，头跑得再快发根也不脱开。
//   三、相邻两节最多折四十来度，马尾碰到背才不会折成之字。
//   四、被身体顶出来的那一下不算速度，不然头发碰到背会弹、会抖。碰没碰、弹不弹都按“比身体快多少”算：
//      人跑着的时候头发跟着一起往前，不能因为贴着背就在半空里刹住。
//
// 对应网页版的 strands.ts，逐位相同

using System;
using static Badie.Rules.JsMath;

namespace Badie.Motion
{
    /// <summary>一条链子：静止的样子，和现在甩到哪</summary>
    public sealed class Strand
    {
        /// <summary>一步多长，秒</summary>
        public const double Step = 1.0 / 120;
        const double G = 9.8;
        /// <summary>一帧太长（切到别的程序再回来）就只补这么多步</summary>
        const int Most = 12;
        /// <summary>挡着头发的身体：每个是一根胶囊，两头加半径，七个数</summary>
        public const int Capsule = 7;
        /// <summary>相邻两节最多折多少：余弦</summary>
        static readonly double bend = Cos(0.7);

        /// <summary>静止时发根到发梢每一节的位置，和 frame 是同一个坐标系（米）；每个点那里发束多粗</summary>
        public readonly V3[] At;
        public readonly double[] Radius;
        /// <summary>回弹多快（弧度/秒）；阻尼比，0.5 左右晃一两下就停；空气的阻力，跑起来往后飘多少</summary>
        readonly double speed, damp, air;
        /// <summary>从静止的样子重新来</summary>
        public bool Fresh = true;

        /// <summary>
        /// 潮玩人物：头大身子粗，发根常常已经埋在肩膀那根胶囊里。硬顶出去，第一节会整个翻起来。
        /// 开着就按发根现在离身体多远算起，越往发梢越要在身体外面
        /// </summary>
        internal bool Soft;

        /// <summary>
        /// 同一片头发里挨着的那条链（没有就是空）。披着的头发是连成一片的：各甩各的，一弯腰就往两边滑开，
        /// 中间被绷直，从背里穿过去。牵着就不会离得比静止时远太多。那一条要先走
        /// </summary>
        internal Strand By;
        /// <summary>最多拉开到静止时的几倍</summary>
        const double Give = 1.2;
        double[] room = new double[0];

        /// <summary>现在的位置（世界坐标）和速度；上一步、这一步离“跟着头走”差多少；上一步的“跟着头走”在哪</summary>
        readonly V3[] p, v, before, after, rigid;
        Frame last;
        double clock;

        public Strand(int count, double speed, double damp, double air)
        {
            At = new V3[count];
            Radius = new double[count];
            p = new V3[count];
            v = new V3[count];
            before = new V3[count];
            after = new V3[count];
            rigid = new V3[count];
            (this.speed, this.damp, this.air) = (speed, damp, air);
        }

        /// <summary>每节的长短不变：q 拉回到离上一个点 far 远。r 是这一节静止时的方向</summary>
        static void Fit(ref V3 q, in V3 from, double far, in V3 r)
        {
            var d = q - from;
            var l = d.Length;
            q = l < 1e-9 ? from + r : from + d * (far / l);
        }

        /// <summary>上一节歪了多少，这一节就从歪过的方向算起，折得太厉害就拉回来。w 是上一节静止时的方向，带长短</summary>
        static void Unkink(ref V3 q, in V3 b, in V3 c, double far, in V3 r, in V3 w, double was)
        {
            var e = new V3(r.X / far + (b.X - c.X - w.X) / was, r.Y / far + (b.Y - c.Y - w.Y) / was, r.Z / far + (b.Z - c.Z - w.Z) / was);
            var l = e.Length;
            if (l < 0.2) return;
            e = new V3(e.X / l, e.Y / l, e.Z / l);
            var d = new V3((q.X - b.X) / far, (q.Y - b.Y) / far, (q.Z - b.Z) / far);
            var same = V3.Dot(d, e);
            if (same >= bend) return;
            // 垂直于 e 的那一份缩到刚好够
            var s = d - e * same;
            var side = s.Length;
            if (side < 1e-6) return;
            s *= Math.Sqrt(1 - bend * bend) / side;
            q = b + (e * bend + s) * far;
        }

        /// <summary>点 at 陷进这根胶囊多深，朝外的方向放进 hit。没碰到返回 0</summary>
        static double Inside(double[] caps, int c, in V3 at, double radius, ref V3 hit)
        {
            double ax = caps[c], ay = caps[c + 1], az = caps[c + 2];
            double bx = caps[c + 3] - ax, by = caps[c + 4] - ay, bz = caps[c + 5] - az;
            var l = bx * bx + by * by + bz * bz;
            var u = l > 1e-12 ? ((at.X - ax) * bx + (at.Y - ay) * by + (at.Z - az) * bz) / l : 0;
            u = u < 0 ? 0 : u > 1 ? 1 : u;
            double dx = at.X - ax - bx * u, dy = at.Y - ay - by * u, dz = at.Z - az - bz * u;
            var d = Math.Sqrt(dx * dx + dy * dy + dz * dz);
            var deep = caps[c + 6] + radius - d;
            if (deep <= 0 || d < 1e-9) return 0;
            hit = new V3(dx / d, dy / d, dz / d);
            return deep;
        }

        /// <summary>点 at 离这根胶囊的中轴多远</summary>
        static double Away(double[] caps, int c, in V3 at)
        {
            var a = new V3(caps[c], caps[c + 1], caps[c + 2]);
            var l = new V3(caps[c + 3], caps[c + 4], caps[c + 5]) - a;
            var u = Min(1, Max(0, V3.Dot(at - a, l) / Max(1e-12, l.LengthSq)));
            return V3.Distance(at, a + l * u);
        }

        /// <summary>往前走 dt 秒。frame：头现在在哪，带身高的缩放和左右镜像；caps：身体的胶囊，世界坐标，count 根</summary>
        internal void Swing(in Frame frame, double[] caps, int count, double dt)
        {
            var n = At.Length;
            var size = frame.Tall;
            if (Fresh || V3.DistanceSq(frame.Spot, last.Spot) > 0.36)
            {
                // 一下子换了地方（换人、换镜头）：从静止的样子重新来
                for (var i = 0; i < n; i++)
                {
                    p[i] = rigid[i] = frame.Apply(At[i]);
                    v[i] = before[i] = after[i] = default;
                }
                last = frame;
                clock = 0;
                Fresh = false;
                // 人要是正弯着腰，静止的样子会插在背里：先原地停稳，不让下一帧弹出来
                if (count > 0) for (var i = 0; i < 6; i++) Swing(frame, caps, count, Most * Step);
                return;
            }
            if (!(dt > 0)) return;
            var left = clock;
            if (dt + left > Most * Step)
            {
                // 补不过来的那一段：头发跟着头整个挪过去，不当成甩
                left = Most * Step - dt;
                for (var i = 0; i < n; i++)
                {
                    var from = last.Apply(At[i]);
                    var to = from + (frame.Apply(At[i]) - from) * (-left / dt);
                    p[i] += to - rigid[i];
                    rigid[i] = to;
                }
            }
            var steps = (int)Math.Floor((dt + left) / Step + 1e-9);
            V3 w = default, hit = default;
            double was = 1, way = 0, pull = speed * speed, drag = 2 * damp * speed;
            for (var j = 1; j <= steps; j++)
            {
                // 这一步的头在哪：上一帧和这一帧之间按时间插
                var now = Frame.Lerp(last, frame, Min(1, Max(0, (j * Step - left) / dt)));
                // 胶囊给的是这一帧末尾的位置，这一步身体还没走到那：差多少，头也差多少
                var ahead = frame.Spot - now.Spot;
                for (var i = 0; i < n; i++)
                {
                    var t = now.Apply(At[i]);
                    var pace = t - rigid[i];
                    pace = new V3(pace.X / Step, pace.Y / Step, pace.Z / Step);
                    rigid[i] = t;
                    before[i] = after[i];
                    if (i == 0)
                    {
                        p[0] = t;
                        way = 0;
                        if (Soft)
                        {
                            if (room.Length < count) room = new double[count];
                            for (var c = 0; c < count; c++) room[c] = Away(caps, c * Capsule, t + ahead);
                        }
                        continue;
                    }
                    var b = p[i - 1];
                    var thick = Radius[i] * size;
                    // 这一节想朝哪：头的朝向转出来，从上一个点接着
                    var r = now.ApplyFlat(At[i] - At[i - 1]);
                    var far = r.Length;
                    way += far;
                    // 站直时的样子已经算进了重力，只加头歪了以后多出来的那部分。上一节这一步已经走了，自己还没走：先把头带着走的那段算上
                    var g = now.Up * (G / size);
                    g.Y -= G;
                    var all = 1 / (1 + Step * (drag + air));
                    var move = new V3(
                        (v[i].X + Step * (pull * (b.X + r.X - p[i].X - Step * pace.X) + g.X + drag * pace.X)) * all,
                        (v[i].Y + Step * (pull * (b.Y + r.Y - p[i].Y - Step * pace.Y) + g.Y + drag * pace.Y)) * all,
                        (v[i].Z + Step * (pull * (b.Z + r.Z - p[i].Z - Step * pace.Z) + g.Z + drag * pace.Z)) * all);
                    var q = p[i] + move * Step;
                    Fit(ref q, b, far, r);
                    if (i > 1) Unkink(ref q, b, p[i - 2], far, r, w, was);
                    if (By != null && i < By.At.Length)
                    {
                        // 和身体一样，旁边那条给的是这一帧末尾的位置
                        var gap = q + ahead - By.p[i];
                        double most = V3.Distance(At[i], By.At[i]) * size * Give, now_ = gap.Length;
                        if (now_ > most)
                        {
                            q -= gap * (1 - most / now_);
                            Fit(ref q, b, far, r);
                        }
                    }
                    w = r;
                    was = far;
                    move = new V3((q.X - p[i].X) / Step, (q.Y - p[i].Y) / Step, (q.Z - p[i].Z) / Step);
                    for (var round = 0; round < (Soft ? 4 : 2); round++)
                    {
                        var touched = false;
                        for (var c = 0; c < count * Capsule; c += Capsule)
                        {
                            // 这一节的末尾和中间各查一次
                            for (var half = 1.0; half >= 0.5; half -= 0.5)
                            {
                                var deep = Inside(caps, c, b + (q - b) * half + ahead, thick, ref hit);
                                if (Soft && deep > 0) deep = Max(0, deep - Max(0, caps[c + 6] + thick - room[c / Capsule] - (way - far * (1 - half)) * 0.75));
                                // 搭在肩膀、袖子上的头发往前后滑下去，不被顶得朝天翘
                                if (Soft && deep > 0 && hit.Y > 0.3)
                                {
                                    var flat = Hypot(hit.X, hit.Z);
                                    if (flat > 0.02)
                                    {
                                        var slide = new V3(hit.X * 0.954 / flat, 0.3, hit.Z * 0.954 / flat);
                                        deep /= Max(0.45, V3.Dot(slide, hit));
                                        hit = slide;
                                    }
                                }
                                if (deep == 0) continue;
                                touched = true;
                                q = new V3(q.X + hit.X * deep / half, q.Y + hit.Y * deep / half, q.Z + hit.Z * deep / half);
                                var into = V3.Dot(move - pace, hit);
                                if (into < 0) move -= hit * into;
                            }
                        }
                        if (!touched) break;
                        Fit(ref q, b, far, r);
                    }
                    v[i] = move;
                    p[i] = q;
                    after[i] = q - t;
                }
            }
            clock = Max(0, dt + left - steps * Step);
            last = frame;
        }

        /// <summary>画的时候用：第 i 个点现在在哪，世界坐标</summary>
        public V3 Where(int i)
        {
            var u = clock / Step;
            var at = last.Apply(At[i]);
            return new V3(at.X + before[i].X + (after[i].X - before[i].X) * u, at.Y + before[i].Y + (after[i].Y - before[i].Y) * u, at.Z + before[i].Z + (after[i].Z - before[i].Z) * u);
        }
    }
}
