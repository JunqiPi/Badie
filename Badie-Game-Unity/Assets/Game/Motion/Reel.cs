// 慢镜回放：一直录着最近几秒两个人的骨头和球，赛点打完从低机位再放一遍。放的就是刚才那一球，不是重演。
// 镜头只给数字，摆相机是画面层的事
//
// 对应网页版的 replay.ts

using System;
using Badie.Rules;
using static Badie.Rules.JsMath;
using static Badie.Motion.MoreMath;

namespace Badie.Motion
{
    /// <summary>镜头：站在哪、看着哪、竖着的视角多大（度）、绕视线歪多少（弧度，和 three 的 rotateZ 一样）</summary>
    public struct Lens
    {
        public V3 At, Look;
        public double Fov, Tilt;
    }

    public sealed class Reel
    {
        const int N = Figure.Count;
        /// <summary>每个人一帧：旋转 4 × 骨头数、位置 3 × 骨头数、拍子朝向 4。网页存的是 32 位，这里也一样</summary>
        const int Size = N * 7 + 4;
        /// <summary>留最近几秒</summary>
        const double Keep = 4.5;

        // 一圈一圈地写。每秒 120 帧也只要 540 格；慢动作时比赛走得慢、帧更密，不够了才加
        double[] times = new double[720];
        V3[] balls = new V3[720];
        float[] bodies = new float[720 * Size * 2];
        int first, count;

        struct Contact
        {
            public double T;
            public V3 P;
            public int Side;
        }
        /// <summary>最后一拍：什么时候、在哪、谁打的</summary>
        Contact? shot;
        double at, end;
        bool hit, quick;

        public bool Playing { get; private set; }
        /// <summary>回放里球现在在哪、往哪飞（单位向量）</summary>
        public V3 Ball;
        public V3 Heading = new V3(0, -1, 0);

        int Slot(int i) => (first + i) % times.Length;

        public void Clear()
        {
            first = count = 0;
            shot = null;
            Playing = false;
        }

        public void Struck(double t, in Vec p, int side) => shot = new Contact { T = t, P = V3.From(p), Side = side };

        public void Record(double t, Figure me, Figure foe, in Vec ball)
        {
            // 等发球的时候不录：中间断了一截就从头录。不然一发定胜负时，人会从上一分站的地方滑到发球位
            if (count > 0 && t - times[Slot(count - 1)] > 0.4) first = count = 0;
            if (count > 0 && t - times[first] > Keep)
            {
                first = (first + 1) % times.Length;
                count--;
            }
            if (count == times.Length) Grow();
            var i = Slot(count++);
            times[i] = t;
            balls[i] = V3.From(ball);
            Write(me, i * Size * 2);
            Write(foe, i * Size * 2 + Size);
        }

        void Write(Figure a, int to)
        {
            var d = bodies;
            for (var i = 0; i < N; i++) Put(d, to + i * 4, a.Rot[i]);
            to += N * 4;
            for (var i = 0; i < N; i++, to += 3)
            {
                ref readonly var p = ref a.Pos[i];
                d[to] = (float)p.X;
                d[to + 1] = (float)p.Y;
                d[to + 2] = (float)p.Z;
            }
            Put(d, to, a.RacketRot);
        }
        static void Put(float[] d, int i, in Quat q)
        {
            d[i] = (float)q.X;
            d[i + 1] = (float)q.Y;
            d[i + 2] = (float)q.Z;
            d[i + 3] = (float)q.W;
        }

        void Grow()
        {
            var n = times.Length;
            var t = new double[n * 2];
            var b = new V3[n * 2];
            var d = new float[bodies.Length * 2];
            for (var i = 0; i < n; i++)
            {
                var j = Slot(i);
                t[i] = times[j];
                b[i] = balls[j];
                Array.Copy(bodies, j * Size * 2, d, i * Size * 2, Size * 2);
            }
            times = t;
            balls = b;
            bodies = d;
            first = 0;
        }

        /// <summary>从最后一拍之前一点开始放，放到球落地（until）。录得不够就不放</summary>
        public bool Start(double until, bool brief = false)
        {
            if (!(shot is Contact s) || count == 0 || times[first] > s.T - 0.35) return false;
            if (count < 2 || (brief && (until < s.T || until - s.T > 1.1))) return false;
            quick = brief;
            at = Max(times[first], s.T - (quick ? 0.32 : 0.75));
            end = Min(times[Slot(count - 1)], until + (quick ? 0.08 : 0.25));
            Playing = true;
            hit = false;
            return true;
        }

        public void Stop() => Playing = false;

        /// <summary>打最后一拍的人现在在哪</summary>
        V3 runner;

        /// <summary>往前放 real 秒（真实时间）。返回这一步是不是正好碰到球</summary>
        public bool Play(double real, Figure me, Figure foe)
        {
            var s = shot.Value;
            var x = at - s.T;
            // 出手前后最慢，球飞起来以后快一点
            var speed = x < -0.28 ? 0.5 : x < 0.1 ? 0.2 : 0.42;
            if (quick) speed = x < -0.09 ? 0.78 : x < 0.09 ? 0.4 : 0.94;
            at += real * speed;
            if (at >= end) Playing = false;
            var i = 1;
            while (i < count - 1 && times[Slot(i)] < at) i++;
            int a = Slot(i - 1), b = Slot(i);
            var u = Clamp01((at - times[a]) / Max(1e-4, times[b] - times[a]));
            Read(me, a * Size * 2, b * Size * 2, u, real * speed);
            Read(foe, a * Size * 2 + Size, b * Size * 2 + Size, u, real * speed);
            var man = s.Side == 1 ? me : foe;
            runner = Frame.Compose(man.RootAt, man.RootRot, man.RootScale).Apply(man.Pos[0]);
            var from = Ball;
            Ball = V3.Lerp(balls[a], balls[b], u);
            if (V3.DistanceSq(Ball, from) > 1e-7) Heading = (Ball - from).Normalized;
            var now = !hit && at >= s.T;
            if (now) hit = true;
            return now;
        }

        void Read(Figure man, int a, int b, double u, double dt)
        {
            var d = bodies;
            for (var j = 0; j < N; j++, a += 4, b += 4) man.Rot[j] = Quat.Slerp(Get(d, a), Get(d, b), u);
            for (var j = 0; j < N; j++, a += 3, b += 3) man.Pos[j] = V3.Lerp(new V3(d[a], d[a + 1], d[a + 2]), new V3(d[b], d[b + 1], d[b + 2]), u);
            man.RacketRot = Quat.Slerp(Get(d, a), Get(d, b), u);
            man.Apply();
            man.Sway(dt);
        }
        static Quat Get(float[] d, int i) => new Quat(d[i], d[i + 1], d[i + 2], d[i + 3]);

        /// <summary>低机位，在打球人的侧前方，慢慢绕；出手以后镜头跟着球走。tall = 竖着拿手机</summary>
        public Lens Camera(bool tall)
        {
            var s = shot.Value;
            var x = at - s.T;
            var way = s.P.X >= 0 ? -1 : 1;
            // 网前球从正侧面看，机位留在他这半场，不隔着网
            var net = Clamp01((3.6 - Abs(s.P.Z)) / 1.6);
            var a = 0.95 + net * 1.05 + x * 0.16;
            var far = tall ? 4.6 : 3.7;
            Lens c;
            c.At = new V3(Clamp(s.P.X + way * Sin(a) * far, -4.4, 4.4), 0.72, s.Side * Max(0.7, s.Side * (s.P.Z - s.Side * Cos(a) * far)));
            c.Look = new V3(s.P.X, 1.25 + Max(0, s.P.Y - 2) * 0.5, s.P.Z);
            // 人还没跑到的时候镜头先对着人，跟着他过来
            var late = Clamp01(-x / 0.6);
            c.Look.X += (runner.X - c.Look.X) * late;
            c.Look.Z += (runner.Z - c.Look.Z) * late;
            c.Fov = tall ? 62 : 46;
            c.Tilt = -way * 0.045;
            if (x > 0.16)
            {
                // 换到落点旁边：看着球朝镜头飞过来、落地，后面是扑救的人。
                // 不越过底线后面和边线外的司线员，不然椅子挡在镜头前
                var land = balls[Slot(count - 1)];
                // 竖着拿的手机左右很窄：机位站到落点正后面，球和人才都在画面里
                c.At = new V3(Clamp(land.X + (land.X >= 0 ? 1 : -1) * (tall ? 0.45 : 1.1), -3.2, 3.2), 0.55, Clamp(land.Z + Sign(land.Z != 0 ? land.Z : -s.Side) * 2.3, -8, 8));
                c.Look = V3.Lerp(new V3(land.X * (tall ? 0.88 : 0.6), 0.95, land.Z * 0.25), Ball, 0.35);
                c.Fov = tall ? 70 : 52;
                c.Tilt = 0.04 * way;
            }
            return c;
        }
    }
}
