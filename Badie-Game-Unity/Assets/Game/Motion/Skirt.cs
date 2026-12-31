// 裙子：一张真的布网，一圈 16 条，每条四节，不是一圈各甩各的硬杆。
//
// 布的规矩：
//   一、腰上钉在骨盆上，越往下越松：上面跟着胯走，裙边慢半拍才到，停下来再荡一两下。
//   二、垂下来是往地上垂，不是往骨盆的下面。人往前俯，裙子还是直着往下掉。
//   三、竖着拉不长；横着拉得开（褶子打开）、也挤得拢（褶子合上）。旁边的布会被带着走。
//   四、挨着腿的地方，点上、两点中间都要查，最后一步一定查。站着时本来就贴着的地方按站着时的算。
//   五、大腿往哪边抬，那边的布就搭在腿上跟着起来；对面的照样垂着，中间的斜着连过去。
//   六、往里陷、往外飞都有个限度，扑在地上也不会翻过去。
// 点和点中间的褶子还会往里凹，所以画的时候每个顶点再对着两条腿查一次（Legs，Pop.shader）。
//
// 对应网页版的 skirt.ts

using System;
using Badie.Rules;
using static Badie.Rules.JsMath;

namespace Badie.Motion
{
    public sealed class Skirt
    {
        /// <summary>一步最长多久，秒；一帧最多补几步；每步来回解几遍</summary>
        const double Step = 1.0 / 100;
        const int Most = 10, Rounds = 4;

        // 下面每一行一个数，从腰到裙边
        /// <summary>想回到垂着的样子，多急（弧度/秒）。裙边这一档差不多就是这么长的布自己荡的快慢</summary>
        static readonly double[] speed = { 0, 24, 13.5, 9.5, 7.4 };
        /// <summary>垂的方向：0 跟骨盆，1 朝地</summary>
        static readonly double[] plumb = { 0, 0.30, 0.55, 0.75, 0.85 };
        /// <summary>褶子全打开，一圈能到站着时的几倍</summary>
        static readonly double[] open = { 1, 1.03, 1.14, 1.27, 1.38 };
        /// <summary>离垂着的样子最多往里多少、一共多少，米</summary>
        static readonly double[] deep = { 0, 0.010, 0.026, 0.042, 0.056 }, far = { 0, 0.045, 0.105, 0.160, 0.215 };
        /// <summary>晃的时候收得多快；空气拖住多少；身体一下子加速，布马上跟上几成（横着、竖着）</summary>
        const double Damp = 0.34, Air = 0.9, Flat = 0.30, Rise = 0.45;
        /// <summary>挤到最窄剩几成；一圈抹匀、上下抹匀各用多大的劲</summary>
        const double Tight = 0.45, Round = 0.10, Fall = 0.15;

        /// <summary>两条大腿、两条小腿的粗细（标准身材，连里面的裤子）：上头、下头。大腿从胯往下一点算起</summary>
        const double ThighTop = 0.074, ThighLow = 0.072, ShinTop = 0.062, ShinLow = 0.058, Start = 0.22;
        /// <summary>臀和胯：骨盆上两个球</summary>
        const double Seat = 0.084;
        /// <summary>胯底那一道，只在画的时候查</summary>
        const double Low = 0.095;
        /// <summary>布离腿多远：褶子往里凹，要留出来</summary>
        const double Gap = 0.012;
        const int Balls = 6;

        readonly Figure man;
        readonly Skeleton bones;
        readonly int many, links, rows;
        /// <summary>站着时每个点相对骨盆在哪；现在在哪（人自己的坐标）；走多快；上一步跟着骨盆走有多快</summary>
        readonly V3[] at, p, v, drift;
        readonly V3[] goal, was;
        /// <summary>站着时每个点朝外的方向（平的）；大腿根相对骨盆在哪、大腿朝哪</summary>
        readonly V3[] face;
        readonly V3[] hinge = new V3[2], shaft = new V3[2];
        /// <summary>站着时上下、左右两点离多远</summary>
        readonly double[] tall, wide;
        /// <summary>每一处站着时离六个球（胶囊）多远：点自己、往下一半、往旁边一半、往斜下一半</summary>
        readonly double[] rest;
        const int Spots = 4;
        readonly V3[] from = new V3[Balls], to = new V3[Balls], from0 = new V3[Balls], to0 = new V3[Balls];
        readonly double[] thin = new double[Balls], thick = new double[Balls];
        Frame last;
        V3 lastRight;
        bool fresh = true;

        /// <summary>裙骨现在在哪、朝哪（人自己的坐标），次序和模型文件里一样；站姿时在哪</summary>
        public readonly V3[] Pos, Rest;
        public readonly Quat[] Rot;
        readonly V3[] way, across;
        /// <summary>画的时候挡着裙子的两条腿：大腿左右、小腿左右，每条上头、下头（人自己的坐标）和粗细</summary>
        public readonly V3[] Legs = new V3[12];
        public readonly double[] Thick = new double[12];
        /// <summary>穿着会晃的下装</summary>
        public bool On { get; private set; }

        internal Skirt(Figure man)
        {
            this.man = man;
            bones = man.Skeleton;
            many = bones.Hem.Length;
            links = bones.HemLinks;
            rows = links + 1;
            int n = many * rows, m = many * links;
            (at, p, v, drift, goal, was) = (new V3[n], new V3[n], new V3[n], new V3[n], new V3[n], new V3[n]);
            (tall, wide, face) = (new double[n], new double[n], new V3[n]);
            rest = new double[n * Spots * Balls];
            (Pos, Rest, way, across, Rot) = (new V3[m], new V3[m], new V3[m], new V3[m], new Quat[m]);
            Array.Fill(Rot, Quat.Identity);
        }

        internal void Wear(string bottom)
        {
            var on = bottom is "skirt" or "swing" or "bubble";
            if (on && !On) fresh = true;
            On = on;
        }

        /// <summary>第 k 条第 j 个点。条子绕一圈接回来</summary>
        int N(int k, int j) => (k + many) % many * rows + j;

        /// <summary>身材变了：裙子套到新的胯上，腿重新量一遍</summary>
        internal void Fit()
        {
            var hem = man.Form.Hem;
            var hips = man.Rest[Bone.Hips];
            for (var i = 0; i < at.Length; i++) at[i] = hem[i] - hips;
            for (var k = 0; k < many; k++)
            {
                for (var j = 0; j < rows; j++)
                {
                    wide[N(k, j)] = V3.Distance(at[N(k, j)], at[N(k + 1, j)]);
                    var beside = at[N(k + 1, j)] - at[N(k - 1, j)];
                    face[N(k, j)] = new V3(-beside.Z, 0, beside.X).Normalized;
                    if (j == links) continue;
                    tall[N(k, j)] = V3.Distance(at[N(k, j)], at[N(k, j + 1)]);
                    var b = k * links + j;
                    Rest[b] = hem[N(k, j)];
                    way[b] = (at[N(k, j + 1)] - at[N(k, j)]).Normalized;
                    across[b] = at[N(k + 1, j)] - at[N(k - 1, j)] + at[N(k + 1, j + 1)] - at[N(k - 1, j + 1)];
                }
            }
            for (var side = 0; side < 2; side++)
            {
                int leg = side == 0 ? Bone.LeftLeg : Bone.RightLeg;
                (hinge[side], shaft[side]) = (man.Rest[leg] - hips, (man.Rest[leg + 1] - man.Rest[leg]).Normalized);
            }
            Blocks(man.Rest, Frame.Compose(hips, Quat.Identity, new V3(1, 1, 1)));
            for (var i = 0; i < Balls; i++) (from0[i], to0[i]) = (from[i], to[i]);
            for (var k = 0; k < many; k++)
                for (var j = 1; j < rows; j++)
                    for (var s = 0; s < Spots; s++)
                    {
                        var (a, b) = Pair(k, j, s);
                        var q = (at[a] + at[b]) * 0.5 + hips;
                        for (var i = 0; i < Balls; i++) rest[(N(k, j) * Spots + s) * Balls + i] = Away(q, i, out _, out _);
                    }
            fresh = true;
        }

        /// <summary>第 s 处夹在哪两个点中间：自己；上面一格；旁边；斜上</summary>
        (int, int) Pair(int k, int j, int s) => (N(k, j), s == 0 ? N(k, j) : s == 1 ? N(k, j - 1) : s == 2 ? N(k + 1, j) : N(k + 1, j - 1));

        /// <summary>两条腿和胯现在在哪</summary>
        void Blocks(V3[] pose, in Frame hips)
        {
            var big = man.Form.Thigh / 0.070;
            for (var side = 0; side < 2; side++)
            {
                int leg = side == 0 ? Bone.LeftLeg : Bone.RightLeg;
                (from[side], to[side]) = (V3.Lerp(pose[leg], pose[leg + 1], Start), pose[leg + 1]);
                (thick[side], thin[side]) = (ThighTop * big, ThighLow * big);
                (from[2 + side], to[2 + side]) = (pose[leg + 1], pose[leg + 2]);
                (thick[2 + side], thin[2 + side]) = (ShinTop * big, ShinLow * big);
                from[4 + side] = to[4 + side] = hips.Apply(new V3(side == 0 ? 0.042 : -0.042, 0.848 - bones.Own[Bone.Hips].Y, -0.066 - bones.Own[Bone.Hips].Z) * big);
                thick[4 + side] = thin[4 + side] = Seat * big;
            }
        }

        /// <summary>点 q 离第 i 根中轴多远；最近的那一处粗细多少；朝外的方向</summary>
        double Away(in V3 q, int i, out double size, out V3 out_)
        {
            var l = to[i] - from[i];
            var s = l.LengthSq;
            var u = s > 1e-12 ? Math.Min(1, Math.Max(0, V3.Dot(q - from[i], l) / s)) : 0;
            size = thick[i] + (thin[i] - thick[i]) * u;
            var d = q - from[i] - l * u;
            var far_ = d.Length;
            out_ = far_ > 1e-9 ? d / far_ : new V3(0, 0, 1);
            return far_;
        }

        /// <summary>布不能在腿里。离得太近的推出来，夹在两点中间的，两点一起推</summary>
        void Clear()
        {
            for (var k = 0; k < many; k++)
                for (var j = 1; j < rows; j++)
                    for (var s = 0; s < Spots; s++)
                    {
                        var (a, b) = Pair(k, j, s);
                        var one = s == 0 || j == 1 && s != 2;   // 上面那一点钉在腰上，只有下面这点能动
                        for (var i = 0; i < Balls; i++)
                        {
                            var q = (p[a] + p[b]) * 0.5;
                            var d = Away(q, i, out var size, out var way_);
                            var need = Math.Min(size + Gap, rest[(N(k, j) * Spots + s) * Balls + i]) - d;
                            if (need <= 0) continue;
                            var push = way_ * (one && s != 0 ? need * 2 : need);
                            p[a] += push;
                            if (!one) p[b] += push;
                        }
                    }
        }

        /// <summary>两点之间最近 low、最远 high。a 分到几成 share</summary>
        void Keep(int a, int b, double low, double high, double share)
        {
            var e = p[b] - p[a];
            var l = e.Length;
            if (l < 1e-9 || l >= low && l <= high) return;
            e *= (l - (l < low ? low : high)) / l;
            p[a] += e * share;
            p[b] -= e * (1 - share);
        }

        static double Knee(double x, double most) => x <= most * 0.6 ? x : most * (0.6 + 0.4 * (1 - 1 / (1 + (x - most * 0.6) / (most * 0.4))));

        /// <summary>大腿现在比站着时（跟着骨盆）转了多少；way：平着看往哪边抬，抬得越多越长，最长 1</summary>
        Quat Raised(int side, in Frame hips, out V3 way_)
        {
            V3 then = hips.ApplyFlat(shaft[side]).Normalized, now = (to[side] - from[side]).Normalized;
            way_ = new V3(now.X - then.X, 0, now.Z - then.Z);
            way_ /= way_.Length + 0.10;
            return Quat.Between(then, now);
        }

        /// <summary>这一处的布跟着这条腿走几成：朝着腿抬的方向几分，在这条腿这边多少（x 往外是正的）</summary>
        static double Share(double toward, double x)
        {
            double a = Math.Min(1, Math.Max(0, (toward + 0.45) / 1.25)), b = Math.Min(1, Math.Max(0, (x + 0.085) / 0.15));
            return a * a * (3 - 2 * a) * b * b * (3 - 2 * b);
        }

        /// <summary>走一小步。hips：骨盆在哪；right：骨盆的右边朝哪；moving：骨盆有没有在动（没动就是在等它垂好）</summary>
        void Move(in Frame hips, in V3 right, double h, bool moving)
        {
            // 只留下朝哪边，不要前俯和侧歪
            var l = Math.Sqrt(right.X * right.X + right.Z * right.Z);
            double c = l > 0.05 ? right.X / l : 1, s = l > 0.05 ? -right.Z / l : 0;
            V3 Upright(in V3 q) => new V3(c * q.X + s * q.Z, q.Y, c * q.Z - s * q.X);
            // 两条大腿各转了多少，往哪边抬
            Quat turnL = Raised(0, hips, out var wayL), turnR = Raised(1, hips, out var wayR);
            for (var k = 0; k < many; k++)
            {
                var top = hips.Apply(at[N(k, 0)]);
                p[N(k, 0)] = top;
                for (var j = 1; j < rows; j++)
                {
                    var n = N(k, j);
                    var hang = at[n] - at[N(k, 0)];
                    var with = hips.ApplyFlat(hang);
                    var hung = top + with + (Upright(hang) - with) * plumb[j];
                    // 大腿抬起来，搭在它上面的布跟着它转：朝着腿抬的那一面全跟，旁边的跟一部分，另一条腿那边不跟
                    var out_ = Upright(face[n]);
                    double l0 = Share(V3.Dot(out_, wayL), at[n].X), r0 = Share(V3.Dot(out_, wayR), -at[n].X), sum = Math.Max(1, l0 + r0);
                    var onL = hips.Apply(hinge[0]) + hips.ApplyFlat(at[n] - hinge[0]).Turn(turnL) - hung;
                    var onR = hips.Apply(hinge[1]) + hips.ApplyFlat(at[n] - hinge[1]).Turn(turnR) - hung;
                    goal[n] = hung + onL * (l0 / sum) + onR * (r0 / sum);
                    var rigid = hips.Apply(at[n]);
                    var go = moving ? (rigid - was[n]) / h : default;
                    was[n] = rigid;
                    var jolt = go - drift[n];
                    drift[n] = go;
                    var u = v[n] + new V3(jolt.X * Flat, jolt.Y * Rise, jolt.Z * Flat);
                    double w = speed[j], b = 2 * Damp * w;
                    u = (u + ((goal[n] - p[n]) * (w * w) + go * b) * h) / (1 + h * (b + Air + w * w * h));
                    v[n] = p[n];
                    p[n] += u * h;
                }
            }
            for (var r = 0; r < Rounds; r++)
            {
                for (var j = 1; j < rows; j++)
                {
                    // 隔一条解一条，左右才不偏
                    for (var odd = 0; odd < 2; odd++)
                        for (var k = odd; k < many; k += 2) Keep(N(k, j), N(k + 1, j), wide[N(k, j)] * Tight, wide[N(k, j)] * open[j], 0.5);
                    for (var odd = 0; odd < 2; odd++)
                        for (var k = odd; k < many; k += 2)
                        {
                            int n = N(k, j), a = N(k - 1, j), b = N(k + 1, j);
                            p[n] += ((p[a] + p[b] - goal[a] - goal[b]) * 0.5 + goal[n] - p[n]) * Round;
                            if (j == links) continue;
                            int up = N(k, j - 1), down = N(k, j + 1);
                            p[n] += ((p[up] + p[down] - goal[down] - (j == 1 ? p[up] : goal[up])) * 0.5 + goal[n] - p[n]) * Fall;
                        }
                }
                for (var j = 1; j < rows; j++)
                    for (var k = 0; k < many; k++) Keep(N(k, j - 1), N(k, j), tall[N(k, j - 1)] * 0.86, tall[N(k, j - 1)], j == 1 ? 0 : 0.35);
                for (var j = 1; j < rows; j++)
                    for (var k = 0; k < many; k++)
                    {
                        var n = N(k, j);
                        var side = goal[N(k + 1, j)] - goal[N(k - 1, j)];
                        var out_ = new V3(-side.Z, 0, side.X);
                        out_ = out_.LengthSq > 1e-9 ? out_.Normalized : default;
                        var off = p[n] - goal[n];
                        var under = -V3.Dot(off, out_);
                        if (under > deep[j]) off += out_ * (under - deep[j]);
                        var size = off.Length;
                        p[n] = size > far[j] * 0.6 ? goal[n] + off * (Knee(size, far[j]) / size) : goal[n] + off;
                    }
                Clear();
            }
            Clear();
            for (var i = 0; i < p.Length; i++)
                if (i % rows != 0) v[i] = (p[i] - v[i]) / h;
        }

        /// <summary>从站着的样子重新来，原地等它垂好</summary>
        void Settle(in Frame hips, in V3 right, int steps)
        {
            for (var i = 0; i < p.Length; i++)
            {
                p[i] = was[i] = hips.Apply(at[i]);
                v[i] = drift[i] = default;
            }
            for (var i = 0; i < steps; i++) Move(hips, right, 1.0 / 60, false);
            for (var i = 0; i < p.Length; i++) v[i] = default;
            fresh = false;
        }

        /// <summary>站着不动会垂成什么样，直接摆好：拍照用</summary>
        public void Hang()
        {
            if (!On) return;
            var hips = Frame.Compose(man.Pos[Bone.Hips], man.Rot[Bone.Hips], new V3(1, 1, 1));
            var right = new V3(1, 0, 0).Turn(man.Rot[Bone.Hips]);
            Blocks(man.Pos, hips);
            Settle(hips, right, 50);
            (last, lastRight) = (hips, right);
            fresh = true;
            Place();
        }

        /// <summary>往前走 dt 秒。人的姿势和位置都定好以后调</summary>
        internal void Sway(double dt)
        {
            if (!On) return;
            var hips = Frame.Compose(man.Pos[Bone.Hips], man.Rot[Bone.Hips], new V3(1, 1, 1));
            var right = new V3(1, 0, 0).Turn(man.Rot[Bone.Hips]);
            // 腿的位置：每一小步按中间算，抬得再快也不会一步就穿过去
            for (var i = 0; i < Balls; i++) (from0[i], to0[i]) = (from[i], to[i]);
            Blocks(man.Pos, hips);
            if (fresh || V3.DistanceSq(hips.Spot, last.Spot) > 0.36) Settle(hips, right, 24);
            else if (dt > 1e-6)
            {
                var n = (int)Math.Min(Most, Math.Max(1, Math.Ceiling(dt / Step - 1e-6)));
                var h = Math.Min(dt, Most * Step) / n;
                for (var i = 0; i < Balls; i++) (goalFrom[i], goalTo[i]) = (from[i], to[i]);
                for (var s = 1; s <= n; s++)
                {
                    var t = (double)s / n;
                    for (var i = 0; i < Balls; i++) (from[i], to[i]) = (V3.Lerp(from0[i], goalFrom[i], t), V3.Lerp(to0[i], goalTo[i], t));
                    Move(Frame.Lerp(last, hips, t), V3.Lerp(lastRight, right, t), h, true);
                }
            }
            (last, lastRight) = (hips, right);
            Place();
        }
        readonly V3[] goalFrom = new V3[Balls], goalTo = new V3[Balls];

        /// <summary>点定好了，每一节骨头朝哪：先对准上下，再绕着自己转到和旁边的布对齐</summary>
        void Place()
        {
            for (var k = 0; k < many; k++)
                for (var j = 0; j < links; j++)
                {
                    var b = k * links + j;
                    Pos[b] = p[N(k, j)];
                    var to_ = (p[N(k, j + 1)] - p[N(k, j)]).Normalized;
                    var turn = Quat.Between(way[b], to_);
                    var now = p[N(k + 1, j)] - p[N(k - 1, j)] + p[N(k + 1, j + 1)] - p[N(k - 1, j + 1)];
                    var then = across[b].Turn(turn);
                    now -= to_ * V3.Dot(now, to_);
                    then -= to_ * V3.Dot(then, to_);
                    var angle = Atan2(to_.X * (then.Y * now.Z - then.Z * now.Y) + to_.Y * (then.Z * now.X - then.X * now.Z) + to_.Z * (then.X * now.Y - then.Y * now.X), V3.Dot(then, now));
                    Rot[b] = (Quat.Around(to_, angle) * turn).Normalized;
                }
            for (var i = 0; i < 4; i++)
            {
                (Legs[i * 2], Legs[i * 2 + 1]) = (from[i], to[i]);
                (Thick[i * 2], Thick[i * 2 + 1]) = (thick[i] - Slim, thin[i] - Slim);
            }
            // 再加两根横着的：后面从左臀到右臀，前面胯底，免得正中透出里面的裤子
            (Legs[8], Legs[9], Thick[8], Thick[9]) = (from[4], from[5], thick[4] + Slim * 2, thick[5] + Slim * 2);
            var hip = Frame.Compose(man.Pos[Bone.Hips], man.Rot[Bone.Hips], new V3(1, 1, 1));
            var big = man.Form.Thigh / 0.070;
            for (var side = 0; side < 2; side++)
            {
                Legs[10 + side] = hip.Apply(new V3(side == 0 ? 0.050 : -0.050, 0.800 - bones.Own[Bone.Hips].Y, -0.046 - bones.Own[Bone.Hips].Z) * big);
                Thick[10 + side] = Low * big;
            }
        }
        /// <summary>画的时候只查真的腿有多粗（连里面的裤子），不要布的余量</summary>
        const double Slim = 0.001;
    }
}
