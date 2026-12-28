// 羽毛球的飞行：重力 + 和速度平方成正比的空气阻力（羽毛球的阻力系数在球场上的速度范围里几乎不变）。
// 只有一个常数：末速度。鹅毛球实测 6.7–6.9 m/s，出手再快，飞 4.6 米速度就只剩三分之一多，所以球路是前快后陡的。
//
// 坐标（米）：网在 z = 0，自己这边是 +z，对面是 −z；x 向右，y 向上。全部是纯函数，不碰画面，测试直接跑
//
// 对应网页版的 physics.ts。改一边就要改另一边，改完跑 Tools/RulesCheck

using static Badie.Rules.JsMath;

namespace Badie.Rules
{
    public struct Vec
    {
        public double X, Y, Z;

        public Vec(double x, double y, double z)
        {
            X = x;
            Y = y;
            Z = z;
        }
    }

    /// <summary>球场（羽联规则，线的外沿）</summary>
    public static class Court
    {
        public const double HalfLength = 6.7, HalfSingles = 2.59, HalfDoubles = 3.05, ShortService = 1.98, LongDoubles = 5.94, NetPost = 1.55, NetCentre = 1.524;
    }

    public struct Sample
    {
        public double T;
        public Vec P, V;
    }

    /// <summary>一条球路。点存在固定的数组里，重算就覆盖，不再要新的内存</summary>
    public sealed class Flight
    {
        /// <summary>最多飞 6 秒，每秒 120 个点</summary>
        public readonly Sample[] Samples = new Sample[724];
        /// <summary>数组里前几个是这条球路的</summary>
        public int Count;
        /// <summary>过网那一刻离网带多高（负的 = 下网）；没过网是 null</summary>
        public double? Clearance;
        /// <summary>过网的时刻</summary>
        public double? Crossing;
        /// <summary>落地（或撞网）的时刻和位置</summary>
        public double End;
        public Vec Land;

        public void CopyFrom(Flight o)
        {
            System.Array.Copy(o.Samples, Samples, o.Count);
            Count = o.Count;
            Clearance = o.Clearance;
            Crossing = o.Crossing;
            End = o.End;
            Land = o.Land;
        }
    }

    public struct Launch
    {
        public Vec V;
        public double Speed, Elevation;
    }

    public static class PhysicsRules
    {
        public const double G = 9.81;
        public const double Terminal = 6.8;
        /// <summary>阻力：a = −K·|v|·v</summary>
        public const double K = G / (Terminal * Terminal);

        /// <summary>网在 x 处的高度：中间比两边低 2.6 厘米</summary>
        public static double NetHeight(double x)
        {
            var u = x / Court.HalfDoubles;
            return Court.NetCentre + (Court.NetPost - Court.NetCentre) * Min(1, u * u);
        }

        public static double Speed(in Vec v) => Hypot(v.X, v.Y, v.Z);
        public static double Dist(in Vec a, in Vec b) => Hypot(a.X - b.X, a.Y - b.Y, a.Z - b.Z);

        /// <summary>往前走一步（中点法，1/120 秒一步时落点误差不到 1 厘米）</summary>
        public static void Step(ref Vec p, ref Vec v, double dt)
        {
            var s = Speed(v);
            var h = dt / 2;
            var mx = v.X - K * s * v.X * h;
            var my = v.Y - (G + K * s * v.Y) * h;
            var mz = v.Z - K * s * v.Z * h;
            var m = Hypot(mx, my, mz);
            p.X += mx * dt;
            p.Y += my * dt;
            p.Z += mz * dt;
            v.X -= K * m * mx * dt;
            v.Y -= (G + K * m * my) * dt;
            v.Z -= K * m * mz * dt;
        }

        const double Dt = 1.0 / 120;

        /// <summary>从击球点飞到落地的整条球路，每 1/120 秒一个点（不管撞网），写进 into</summary>
        public static Flight Fly(Vec p, Vec v, Flight into, double floor = 0)
        {
            var s = into.Samples;
            s[0].T = 0;
            s[0].P = p;
            s[0].V = v;
            var n = 1;
            double? clearance = null;
            double? crossing = null;
            double t = 0;
            while (p.Y > floor && t < 6)
            {
                var before = p;
                Step(ref p, ref v, Dt);
                t += Dt;
                if (clearance == null && before.Z * p.Z <= 0 && before.Z != p.Z)
                {
                    var w = before.Z / (before.Z - p.Z);
                    var x = before.X + (p.X - before.X) * w;
                    clearance = before.Y + (p.Y - before.Y) * w - NetHeight(x);
                    crossing = t - Dt + Dt * w;
                }
                s[n].T = t;
                s[n].P = p;
                s[n].V = v;
                n++;
            }
            ref var last = ref s[n - 1];
            ref var prev = ref s[n > 1 ? n - 2 : n - 1];
            var u = prev.P.Y == last.P.Y ? 0 : (prev.P.Y - floor) / (prev.P.Y - last.P.Y);
            into.Count = n;
            into.Land = new Vec(prev.P.X + (last.P.X - prev.P.X) * u, floor, prev.P.Z + (last.P.Z - prev.P.Z) * u);
            into.Clearance = clearance;
            into.Crossing = crossing;
            into.End = prev.T + (last.T - prev.T) * u;
            return into;
        }

        /// <summary>球路上某一刻的位置和速度（两个点之间直线插值）</summary>
        public static Sample At(Flight flight, double t)
        {
            var s = flight.Samples;
            var i = (int)Max(0, Min(flight.Count - 2, Floor(t / Dt)));
            ref var a = ref s[i];
            ref var b = ref s[i + 1 < flight.Count ? i + 1 : i];
            var u = Max(0, Min(1, (t - a.T) / Dt));
            Sample r;
            r.T = t;
            r.P = Mix(a.P, b.P, u);
            r.V = Mix(a.V, b.V, u);
            return r;
        }

        static Vec Mix(in Vec p, in Vec q, double u) => new Vec(p.X + (q.X - p.X) * u, p.Y + (q.Y - p.Y) * u, p.Z + (q.Z - p.Z) * u);

        /// <summary>竖直平面里试射一次：落地时飞了多远，经过 post 米处有多高（只算两个数，不存点，求解时要跑很多次）</summary>
        static double Range(double height, double v, double elevation, double post, double dt, out double passed)
        {
            double x = 0;
            var y = height;
            var vx = v * Cos(elevation);
            var vy = v * Sin(elevation);
            passed = -1;
            for (var i = 0; i < 400; i++)
            {
                var s = Sqrt(vx * vx + vy * vy);
                var hx = vx - K * s * vx * dt / 2;
                var hy = vy - (G + K * s * vy) * dt / 2;
                var m = Sqrt(hx * hx + hy * hy);
                var ny = y + hy * dt;
                var nx = x + hx * dt;
                if (x < post && nx >= post) passed = y + (ny - y) * (post - x) / (nx - x);
                if (ny <= 0) return x + hx * dt * (y / (y - ny));
                x = nx;
                y = ny;
                vx -= K * m * hx * dt;
                vy -= (G + K * m * hy) * dt;
            }
            return x;
        }

        public const double MaxSpeed = 156;

        /// <summary>出手角度定了，要落到 distance 米外得用多大的速度；怎么用力都到不了返回 null</summary>
        public static double? SpeedFor(double height, double distance, double elevation, double cap = MaxSpeed)
        {
            if (Range(height, cap, elevation, double.PositiveInfinity, Dt, out _) < distance) return null;
            var low = 0.2;
            var high = cap;
            for (var i = 0; i < 20; i++)
            {
                var mid = (low + high) / 2;
                if (Range(height, mid, elevation, double.PositiveInfinity, Dt, out _) < distance) low = mid;
                else high = mid;
            }
            return high;
        }

        /// <summary>从 from 用这个角度打到地面上的 to。到不了返回 false，这时 into 没动过</summary>
        public static bool Lob(in Vec from, in Vec to, double elevation, double cap, Flight into, out Launch shot)
        {
            shot = default;
            var dx = to.X - from.X;
            var dz = to.Z - from.Z;
            var d = Hypot(dx, dz);
            if (!(SpeedFor(from.Y, d, elevation, cap) is double s)) return false;
            var h = s * Cos(elevation) / d;
            shot.V = new Vec(dx * h, s * Sin(elevation), dz * h);
            shot.Speed = s;
            shot.Elevation = elevation;
            Fly(from, shot.V, into);
            return true;
        }

        public const double Deg = Pi / 180;

        /// <summary>
        /// 打到 to 的最平、最快的球：速度不超过 cap、过网至少高 margin，仰角越低越好。
        /// 杀球、平抽、吊球、放网都是它：杀球 cap 大、过网贴，吊球落点近，角度自然就高、速度自然就慢。
        /// 落点定了以后，仰角越高，要的速度越小、过网越高，所以可以对半找
        /// </summary>
        public static bool Flattest(in Vec from, in Vec to, Flight into, out Launch shot, double cap = MaxSpeed, double margin = 0.12, double lowest = -45, double highest = 80)
        {
            shot = default;
            var dx = to.X - from.X;
            var dz = to.Z - from.Z;
            var d = Hypot(dx, dz);
            var u = from.Z * to.Z < 0 ? from.Z / (from.Z - to.Z) : 0;
            var post = d * u;
            var need = NetHeight(from.X + dx * u) + margin;
            // 仰角太高以后又够不到了，所以先从低到高粗找一个行的，再往下细分
            var high = lowest;
            var low = lowest;
            while (high <= highest && !Works(from.Y, d, post, need, cap, high))
            {
                low = high;
                high += 12;
            }
            if (high > highest) return false;
            for (var i = 0; i < 5; i++)
            {
                var mid = (low + high) / 2;
                if (Works(from.Y, d, post, need, cap, mid)) high = mid;
                else low = mid;
            }
            // 上面是粗算，最后这一步算得细：越快的球，两边差的那一点越要命，差了就抬高一点点再试
            for (var e = high; e <= high + 4; e += 0.4)
                if (Lob(from, to, e * Deg, cap * 1.02, into, out shot)) return true;
            return false;
        }

        /// <summary>这个仰角打得到、过得了网吗（flattest 里的粗算）</summary>
        static bool Works(double height, double d, double post, double need, double cap, double deg)
        {
            const double coarse = 1.0 / 60;
            var e = deg * Deg;
            if (Range(height, cap, e, double.PositiveInfinity, coarse, out _) < d) return false;
            var low = 0.2;
            var high = cap;
            for (var i = 0; i < 11; i++)
            {
                var mid = (low + high) / 2;
                if (Range(height, mid, e, double.PositiveInfinity, coarse, out _) < d) low = mid;
                else high = mid;
            }
            Range(height, high, e, post, coarse, out var passed);
            return passed >= need;
        }

        public static bool Inside(in Vec p, int side, double slack = 0.02) =>
            Abs(p.X) <= Court.HalfSingles + slack && p.Z * side >= 0 && p.Z * side <= Court.HalfLength + slack;

        /// <summary>实测的说法都用公里每小时</summary>
        public static int Kmh(double ms) => (int)Round(ms * 3.6);
    }
}
