// 三角、指数、对数、乘方的最后一位没有统一规定：.NET、IL2CPP、各家浏览器各算各的，常常差一点。
// 这里照 Node 22 里 V8 的算法（fdlibm）自己写，和它逐位一样。只用加减乘除、开方和位运算，这些 IEEE 754 规定了结果，换台机器也一样。
//
// 量过这点差别要不要紧（240 场、28370 拍）：换成 .NET 自带的，或者放到新版 Edge 里打，每一拍的球种、比分都没变，击球点最多差 1e-10；
// 故意把每个结果都弄偏万亿分之一（1e-12）也没变，偏到 1e-10 才有一场打成别的样子。
// 所以两边联机不靠末位一样。自己写是为了对照测试能一位一位比：哪怕只抄错一个很小的数也藏不住。
//
// 规则里一律用这里的，不要直接用 System.Math 的三角、指数、对数、乘方

using System;
using System.Runtime.CompilerServices;

namespace Badie.Rules
{
    public static class JsMath
    {
        static int High(double x) => (int)(BitConverter.DoubleToInt64Bits(x) >> 32);
        static uint Low(double x) => (uint)BitConverter.DoubleToInt64Bits(x);
        static double Words(int high, uint low) => BitConverter.Int64BitsToDouble(((long)high << 32) | low);
        static double WithHigh(double x, int high) => Words(high, Low(x));
        static double CutLow(double x) => BitConverter.Int64BitsToDouble(BitConverter.DoubleToInt64Bits(x) & unchecked((long)0xFFFFFFFF00000000UL));

        // ———— 取大取小、取整：照 JS 的规矩（有一个是 NaN 就是 NaN，+0 比 −0 大）

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static double Max(double a, double b) => a > b ? a : b > a ? b : a == b ? (a == 0 ? a + b : a) : double.NaN;
        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static double Min(double a, double b) => a < b ? a : b < a ? b : a == b ? (a == 0 ? -(-a - b) : a) : double.NaN;

        public static double Clamp(double n, double a, double b) => Max(a, Min(b, n));
        // 这四个 IEEE 754 规定了结果，直接用系统的
        public static double Abs(double x) => Math.Abs(x);
        public static double Sqrt(double x) => Math.Sqrt(x);
        public static double Floor(double x) => Math.Floor(x);
        public static double Ceil(double x) => Math.Ceiling(x);

        public static double Sign(double x) => x > 0 ? 1 : x < 0 ? -1 : x;

        /// <summary>.5 一律往上进，和 C# 默认的不一样</summary>
        public static double Round(double x)
        {
            var up = Math.Ceiling(x);
            return up - 0.5 > x ? up - 1 : up;
        }

        // ———— 勾股：先除以最大的那个再平方，加的时候补回丢掉的零头

        public static double Hypot(double x, double y)
        {
            x = Math.Abs(x);
            y = Math.Abs(y);
            if (double.IsInfinity(x) || double.IsInfinity(y)) return double.PositiveInfinity;
            if (double.IsNaN(x) || double.IsNaN(y)) return double.NaN;
            var max = x > y ? x : y;
            if (max == 0) return 0;
            double sum = 0, lost = 0;
            AddSquare(x / max, ref sum, ref lost);
            AddSquare(y / max, ref sum, ref lost);
            return Math.Sqrt(sum) * max;
        }

        public static double Hypot(double x, double y, double z)
        {
            x = Math.Abs(x);
            y = Math.Abs(y);
            z = Math.Abs(z);
            if (double.IsInfinity(x) || double.IsInfinity(y) || double.IsInfinity(z)) return double.PositiveInfinity;
            if (double.IsNaN(x) || double.IsNaN(y) || double.IsNaN(z)) return double.NaN;
            var max = x > y ? x : y;
            if (z > max) max = z;
            if (max == 0) return 0;
            double sum = 0, lost = 0;
            AddSquare(x / max, ref sum, ref lost);
            AddSquare(y / max, ref sum, ref lost);
            AddSquare(z / max, ref sum, ref lost);
            return Math.Sqrt(sum) * max;
        }

        static void AddSquare(double n, ref double sum, ref double lost)
        {
            var term = n * n - lost;
            var next = sum + term;
            lost = next - sum - term;
            sum = next;
        }

        // ———— 正弦、余弦

        const double S1 = -1.66666666666666324348e-01, S2 = 8.33333333332248946124e-03, S3 = -1.98412698298579493134e-04;
        const double S4 = 2.75573137070700676789e-06, S5 = -2.50507602534068634195e-08, S6 = 1.58969099521155010221e-10;
        const double C1 = 4.16666666666666019037e-02, C2 = -1.38888888888741095749e-03, C3 = 2.48015872894767294178e-05;
        const double C4 = -2.75573143513906633035e-07, C5 = 2.08757232129817482790e-09, C6 = -1.13596475577881948265e-11;
        const double TwoOverPi = 6.36619772367581382433e-01;
        /// <summary>π/2 切成几截，每截 33 位，后面跟着的 T 是剩下的零头</summary>
        const double Half1 = 1.57079632673412561417e+00, Half1T = 6.07710050650619224932e-11, Half2 = 6.07710050630396597660e-11, Half2T = 2.02226624879595063154e-21;
        const double Half3 = 2.02226624871116645580e-21, Half3T = 8.47842766036889956997e-32;

        /// <summary>x + y 的正弦，|x| 不过 π/4，y 是 x 后面的零头</summary>
        static double SinPart(double x, double y, bool tail)
        {
            if ((High(x) & 0x7FFFFFFF) < 0x3E400000) return x;
            var z = x * x;
            var v = z * x;
            var r = S2 + z * (S3 + z * (S4 + z * (S5 + z * S6)));
            return tail ? x - (z * (0.5 * y - v * r) - y - v * S1) : x + v * (S1 + z * r);
        }

        static double CosPart(double x, double y)
        {
            var ix = High(x) & 0x7FFFFFFF;
            if (ix < 0x3E400000) return 1;
            var z = x * x;
            var r = z * (C1 + z * (C2 + z * (C3 + z * (C4 + z * (C5 + z * C6)))));
            if (ix < 0x3FD33333) return 1 - (0.5 * z - (z * r - x * y));
            var q = ix > 0x3FE90000 ? 0.28125 : Words(ix - 0x00200000, 0);
            var iz = 0.5 * z - q;
            var a = 1 - q;
            return a - (iz - (z * r - x * y));
        }

        static int Exponent(double x) => (High(x) >> 20) & 0x7FF;

        /// <summary>减掉整数个 π/2，剩下的分成高低两截。返回减了几个</summary>
        static int Reduce(double x, out double a, out double b)
        {
            var hx = High(x);
            var ix = hx & 0x7FFFFFFF;
            double r, w;
            int n;
            if (ix < 0x4002D97C)
            {
                var s = hx > 0 ? 1 : -1;
                var z = x - s * Half1;
                if (ix != 0x3FF921FB) w = s * Half1T;
                else
                {
                    z -= s * Half2;
                    w = s * Half2T;
                }
                a = z - w;
                b = z - a - w;
                return s;
            }
            var t = Math.Abs(x);
            n = (int)(t * TwoOverPi + 0.5);
            double fn = n;
            r = t - fn * Half1;
            w = fn * Half1T;
            a = r - w;
            // 离 π/2 的整数倍很近：剩下的位数不够，再减两截
            if (n >= 32 || ix == High(fn * (Pi / 2)))
            {
                var e = ix >> 20;
                if (e - Exponent(a) > 16)
                {
                    t = r;
                    w = fn * Half2;
                    r = t - w;
                    w = fn * Half2T - (t - r - w);
                    a = r - w;
                    if (e - Exponent(a) > 49)
                    {
                        t = r;
                        w = fn * Half3;
                        r = t - w;
                        w = fn * Half3T - (t - r - w);
                        a = r - w;
                    }
                }
            }
            b = r - a - w;
            if (hx >= 0) return n;
            a = -a;
            b = -b;
            return -n;
        }

        /// <summary>只管 |x| 小于八十万的，规则里用不到更大的角度</summary>
        public static double Sin(double x)
        {
            var ix = High(x) & 0x7FFFFFFF;
            if (ix <= 0x3FE921FB) return SinPart(x, 0, false);
            if (ix > 0x413921FB) return double.NaN;
            var n = Reduce(x, out var a, out var b) & 3;
            return n == 0 ? SinPart(a, b, true) : n == 1 ? CosPart(a, b) : n == 2 ? -SinPart(a, b, true) : -CosPart(a, b);
        }

        public static double Cos(double x)
        {
            var ix = High(x) & 0x7FFFFFFF;
            if (ix <= 0x3FE921FB) return CosPart(x, 0);
            if (ix > 0x413921FB) return double.NaN;
            var n = Reduce(x, out var a, out var b) & 3;
            return n == 0 ? CosPart(a, b) : n == 1 ? -SinPart(a, b, true) : n == 2 ? -CosPart(a, b) : SinPart(a, b, true);
        }

        // ———— 指数、对数

        const double Ln2High = 6.93147180369123816490e-01, Ln2Low = 1.90821492927058770002e-10, InvLn2 = 1.44269504088896338700e+00;
        const double P1 = 1.66666666666666019037e-01, P2 = -2.77777777770155933842e-03, P3 = 6.61375632143793436117e-05, P4 = -1.65339022054652515390e-06, P5 = 4.13813679705723846039e-08;

        public static double Exp(double x)
        {
            var hx = High(x);
            var minus = hx < 0;
            hx &= 0x7FFFFFFF;
            if (double.IsNaN(x)) return x;
            if (x > 7.09782712893383973096e+02) return double.PositiveInfinity;
            if (x < -7.45133219101941108420e+02) return 0;
            double hi = 0, lo = 0;
            var k = 0;
            if (hx > 0x3FD62E42)
            {
                if (hx < 0x3FF0A2B2)
                {
                    if (x == 1) return 2.718281828459045;
                    hi = minus ? x + Ln2High : x - Ln2High;
                    lo = minus ? -Ln2Low : Ln2Low;
                    k = minus ? -1 : 1;
                }
                else
                {
                    k = (int)(InvLn2 * x + (minus ? -0.5 : 0.5));
                    hi = x - k * Ln2High;
                    lo = k * Ln2Low;
                }
                x = hi - lo;
            }
            else if (hx < 0x3E300000) return 1 + x;
            var t = x * x;
            var c = x - t * (P1 + t * (P2 + t * (P3 + t * (P4 + t * P5))));
            if (k == 0) return 1 - (x * c / (c - 2) - x);
            var y = 1 - (lo - x * c / (2 - c) - hi);
            if (k == 1024) return y * 2 * 8.98846567431158e307;
            if (k >= -1021) return y * Words(0x3FF00000 + (k << 20), 0);
            return y * Words(0x3FF00000 + ((k + 1000) << 20), 0) * 9.33263618503218878990e-302;
        }

        const double Lg1 = 6.666666666666735130e-01, Lg2 = 3.999999999940941908e-01, Lg3 = 2.857142874366239149e-01, Lg4 = 2.222219843214978396e-01;
        const double Lg5 = 1.818357216161805012e-01, Lg6 = 1.531383769920937332e-01, Lg7 = 1.479819860511658591e-01;

        public static double Log(double x)
        {
            var hx = High(x);
            var k = 0;
            if (hx < 0x00100000)
            {
                if (x == 0) return double.NegativeInfinity;
                if (hx < 0) return double.NaN;
                k -= 54;
                x *= 18014398509481984.0;
                hx = High(x);
            }
            if (hx >= 0x7FF00000) return x + x;
            k += (hx >> 20) - 1023;
            hx &= 0x000FFFFF;
            var i = (hx + 0x95F64) & 0x100000;
            x = WithHigh(x, hx | (i ^ 0x3FF00000));
            k += i >> 20;
            var f = x - 1;
            double dk = k;
            if ((0x000FFFFF & (2 + hx)) < 3)
            {
                if (f == 0) return k == 0 ? 0 : dk * Ln2High + dk * Ln2Low;
                var small = f * f * (0.5 - 0.33333333333333333 * f);
                return k == 0 ? f - small : dk * Ln2High - (small - dk * Ln2Low - f);
            }
            var s = f / (2 + f);
            var z = s * s;
            var w = z * z;
            var t1 = w * (Lg2 + w * (Lg4 + w * Lg6));
            var t2 = z * (Lg1 + w * (Lg3 + w * (Lg5 + w * Lg7)));
            var r = t2 + t1;
            if (((hx - 0x6147A) | (0x6B851 - hx)) > 0)
            {
                var hfsq = 0.5 * f * f;
                return k == 0 ? f - (hfsq - s * (hfsq + r)) : dk * Ln2High - (hfsq - (s * (hfsq + r) + dk * Ln2Low) - f);
            }
            return k == 0 ? f - s * (f - r) : dk * Ln2High - (s * (f - r) - dk * Ln2Low - f);
        }

        // ———— 反正切

        static readonly double[] AtanHigh = { 4.63647609000806093515e-01, 7.85398163397448278999e-01, 9.82793723247329054082e-01, 1.57079632679489655800e+00 };
        static readonly double[] AtanLow = { 2.26987774529616870924e-17, 3.06161699786838301793e-17, 1.39033110312309984516e-17, 6.12323399573676603587e-17 };
        const double A0 = 3.33333333333329318027e-01, A1 = -1.99999999998764832476e-01, A2 = 1.42857142725034663711e-01, A3 = -1.11111104054623557880e-01;
        const double A4 = 9.09088713343650656196e-02, A5 = -7.69187620504482999495e-02, A6 = 6.66107313738753120669e-02, A7 = -5.83357013379057348645e-02;
        const double A8 = 4.97687799461593236017e-02, A9 = -3.65315727442169155270e-02, A10 = 1.62858201153657823623e-02;

        static double Atan(double x)
        {
            var hx = High(x);
            var ix = hx & 0x7FFFFFFF;
            if (double.IsNaN(x)) return x;
            if (ix >= 0x44100000) return hx > 0 ? AtanHigh[3] + AtanLow[3] : -AtanHigh[3] - AtanLow[3];
            var id = -1;
            if (ix < 0x3FDC0000)
            {
                if (ix < 0x3E400000) return x;
            }
            else
            {
                x = Math.Abs(x);
                if (ix < 0x3FF30000)
                {
                    if (ix < 0x3FE60000)
                    {
                        id = 0;
                        x = (2 * x - 1) / (2 + x);
                    }
                    else
                    {
                        id = 1;
                        x = (x - 1) / (x + 1);
                    }
                }
                else if (ix < 0x40038000)
                {
                    id = 2;
                    x = (x - 1.5) / (1 + 1.5 * x);
                }
                else
                {
                    id = 3;
                    x = -1 / x;
                }
            }
            var z = x * x;
            var w = z * z;
            var s1 = z * (A0 + w * (A2 + w * (A4 + w * (A6 + w * (A8 + w * A10)))));
            var s2 = w * (A1 + w * (A3 + w * (A5 + w * (A7 + w * A9))));
            if (id < 0) return x - x * (s1 + s2);
            z = AtanHigh[id] - (x * (s1 + s2) - AtanLow[id] - x);
            return hx < 0 ? -z : z;
        }

        public const double Pi = Math.PI;
        const double PiLow = 1.2246467991473531772E-16, Tiny = 1e-300;

        /// <summary>两个都是无穷大的情况没写，规则里没有</summary>
        public static double Atan2(double y, double x)
        {
            if (double.IsNaN(x) || double.IsNaN(y)) return double.NaN;
            int hx = High(x), hy = High(y);
            int ix = hx & 0x7FFFFFFF, iy = hy & 0x7FFFFFFF;
            if (x == 1) return Atan(y);
            var m = ((hy >> 31) & 1) | ((hx >> 30) & 2);
            if (y == 0) return m < 2 ? y : m == 2 ? Pi + Tiny : -Pi - Tiny;
            if (x == 0) return hy < 0 ? -Pi / 2 - Tiny : Pi / 2 + Tiny;
            var k = (iy - ix) >> 20;
            double z;
            if (k > 60)
            {
                z = Pi / 2 + 0.5 * PiLow;
                m &= 1;
            }
            else if (hx < 0 && k < -60) z = 0;
            else z = Atan(Math.Abs(y / x));
            return m == 0 ? z : m == 1 ? -z : m == 2 ? Pi - (z - PiLow) : z - PiLow - Pi;
        }

        // ———— 乘方

        const double L1 = 5.99999999999994648725e-01, L2 = 4.28571428578550184252e-01, L3 = 3.33333329818377432918e-01;
        const double L4 = 2.72728123808534006489e-01, L5 = 2.30660745775561754067e-01, L6 = 2.06975017800338417784e-01;
        const double Lg2All = 6.93147180559945286227e-01, Lg2High = 6.93147182464599609375e-01, Lg2Low = -1.90465429995776804525e-09;
        const double Cp = 9.61796693925975554329e-01, CpHigh = 9.61796700954437255859e-01, CpLow = -7.02846165095275826516e-09;
        const double IvLn2 = 1.44269504088896338700e+00, IvLn2High = 1.44269502162933349609e+00, IvLn2Low = 1.92596299112661746887e-08;
        const double DpHigh = 5.84962487220764160156e-01, DpLow = 1.35003920212974897128e-08, Ovt = 8.0085662595372944372e-17;

        /// <summary>底数不能是负的（规则里没有）</summary>
        public static double Pow(double x, double y)
        {
            if (y == 0) return 1;
            if (double.IsNaN(x) || double.IsNaN(y) || x < 0) return double.NaN;
            if (y == 1) return x;
            if (y == 2) return x * x;
            if (y == 0.5) return Math.Sqrt(x);
            if (y == -1) return 1 / x;
            if (x == 1) return double.IsInfinity(y) ? double.NaN : 1;
            if (x == 0) return y > 0 ? 0 : double.PositiveInfinity;
            if (double.IsInfinity(x)) return y > 0 ? x : 0;
            if (double.IsInfinity(y)) return x > 1 == y > 0 ? double.PositiveInfinity : 0;
            var ax = x;
            var ix = High(x);
            var iy = High(y) & 0x7FFFFFFF;
            double t1, t2, r, s, t, u, v, w, z;
            if (iy > 0x41E00000)
            {
                // |y| 大过 2³¹：不是 0 就是无穷大，只有底数很接近 1 才要算
                if (iy > 0x43F00000) return ix <= 0x3FEFFFFF ? (y < 0 ? double.PositiveInfinity : 0) : y > 0 ? double.PositiveInfinity : 0;
                if (ix < 0x3FEFFFFF) return y < 0 ? double.PositiveInfinity : 0;
                if (ix > 0x3FF00000) return y > 0 ? double.PositiveInfinity : 0;
                t = ax - 1;
                w = t * t * (0.5 - t * (0.3333333333333333333333 - t * 0.25));
                u = IvLn2High * t;
                v = t * IvLn2Low - w * IvLn2;
                t1 = CutLow(u + v);
                t2 = v - (t1 - u);
            }
            else
            {
                var n = 0;
                if (ix < 0x00100000)
                {
                    ax *= 9007199254740992.0;
                    n -= 53;
                    ix = High(ax);
                }
                n += (ix >> 20) - 0x3FF;
                var part = ix & 0x000FFFFF;
                ix = part | 0x3FF00000;
                var k = 0;
                if (part > 0x3988E)
                {
                    if (part < 0xBB67A) k = 1;
                    else
                    {
                        n += 1;
                        ix -= 0x00100000;
                    }
                }
                ax = WithHigh(ax, ix);
                var bp = k == 0 ? 1.0 : 1.5;
                u = ax - bp;
                v = 1 / (ax + bp);
                var ss = u * v;
                var sh = CutLow(ss);
                var th = Words(((ix >> 1) | 0x20000000) + 0x00080000 + (k << 18), 0);
                var tl = ax - (th - bp);
                var sl = v * (u - sh * th - sh * tl);
                var s2 = ss * ss;
                r = s2 * s2 * (L1 + s2 * (L2 + s2 * (L3 + s2 * (L4 + s2 * (L5 + s2 * L6)))));
                r += sl * (sh + ss);
                s2 = sh * sh;
                th = CutLow(3 + s2 + r);
                tl = r - (th - 3 - s2);
                u = sh * th;
                v = sl * th + tl * ss;
                var ph = CutLow(u + v);
                var pl = v - (ph - u);
                var zh = CpHigh * ph;
                var zl = CpLow * ph + pl * Cp + (k == 0 ? 0 : DpLow);
                t = n;
                var dp = k == 0 ? 0 : DpHigh;
                t1 = CutLow(zh + zl + dp + t);
                t2 = zl - (t1 - t - dp - zh);
            }
            var y1 = CutLow(y);
            var pLow = (y - y1) * t1 + y * t2;
            var pHigh = y1 * t1;
            z = pLow + pHigh;
            var j = High(z);
            var low = Low(z);
            if (j >= 0x40900000)
            {
                if (((j - 0x40900000) | (int)low) != 0 || pLow + Ovt > z - pHigh) return double.PositiveInfinity;
            }
            else if ((j & 0x7FFFFFFF) >= 0x4090CC00)
            {
                if (((j - unchecked((int)0xC090CC00)) | (int)low) != 0 || pLow <= z - pHigh) return 0;
            }
            var i = j & 0x7FFFFFFF;
            var e = (i >> 20) - 0x3FF;
            var m = 0;
            if (i > 0x3FE00000)
            {
                m = j + (0x00100000 >> (e + 1));
                e = ((m & 0x7FFFFFFF) >> 20) - 0x3FF;
                t = Words(m & ~(0x000FFFFF >> e), 0);
                m = ((m & 0x000FFFFF) | 0x00100000) >> (20 - e);
                if (j < 0) m = -m;
                pHigh -= t;
            }
            t = CutLow(pLow + pHigh);
            u = t * Lg2High;
            v = (pLow - (t - pHigh)) * Lg2All + t * Lg2Low;
            z = u + v;
            w = v - (z - u);
            t = z * z;
            t1 = z - t * (P1 + t * (P2 + t * (P3 + t * (P4 + t * P5))));
            // V8 这里的括号和 fdlibm 原文不一样（除数把后面那一项也括进去了），末位因此常差一点。照它的来
            r = z * t1 / (t1 - 2 - (w + z * w));
            z = 1 - (r - z);
            j = High(z) + (m << 20);
            if (j >> 20 > 0) return WithHigh(z, j);
            // 结果小到要用非规格化数：规则里碰不到，照样缩回去
            s = Words(0x3FF00000 + ((m + 1000) << 20), 0);
            return z * s * 9.33263618503218878990e-302;
        }
    }
}
