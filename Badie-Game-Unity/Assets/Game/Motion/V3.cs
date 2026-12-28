// 向量、四元数、矩阵。照 three.js 的算法写，加减乘除的先后也一样，才能和网页版一位一位地比。
//
// 坐标和网页版一样是右手系：x 向右，y 向上，z 朝着看的人。Unity 是左手系，转换由画面层做，这里不管

using System;
using System.Runtime.CompilerServices;
using Badie.Rules;

namespace Badie.Motion
{
    public struct V3
    {
        public double X, Y, Z;

        public static readonly V3 Up = new V3(0, 1, 0), Front = new V3(0, 0, 1), Side = new V3(1, 0, 0);

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public V3(double x, double y, double z)
        {
            X = x;
            Y = y;
            Z = z;
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static V3 operator +(in V3 a, in V3 b) => new V3(a.X + b.X, a.Y + b.Y, a.Z + b.Z);
        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static V3 operator -(in V3 a, in V3 b) => new V3(a.X - b.X, a.Y - b.Y, a.Z - b.Z);
        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static V3 operator *(in V3 a, double s) => new V3(a.X * s, a.Y * s, a.Z * s);
        /// <summary>three 的除法是先求倒数再乘，末位和直接除不一样</summary>
        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static V3 operator /(in V3 a, double s) => a * (1 / s);

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static double Dot(in V3 a, in V3 b) => a.X * b.X + a.Y * b.Y + a.Z * b.Z;
        public double LengthSq => X * X + Y * Y + Z * Z;
        public double Length => Math.Sqrt(X * X + Y * Y + Z * Z);

        /// <summary>长度是 0 的就还是 0</summary>
        public V3 Normalized
        {
            get
            {
                var l = Length;
                return this / (l == 0 ? 1 : l);
            }
        }

        public V3 ClampLength(double min, double max)
        {
            var l = Length;
            return this / (l == 0 ? 1 : l) * JsMath.Clamp(l, min, max);
        }

        /// <summary>落到地面上</summary>
        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public V3 Flat() => new V3(X, 0, Z);

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static V3 Lerp(in V3 a, in V3 b, double t) => new V3(a.X + (b.X - a.X) * t, a.Y + (b.Y - a.Y) * t, a.Z + (b.Z - a.Z) * t);

        public static double Distance(in V3 a, in V3 b) => Math.Sqrt(DistanceSq(a, b));
        public static double DistanceSq(in V3 a, in V3 b)
        {
            double dx = a.X - b.X, dy = a.Y - b.Y, dz = a.Z - b.Z;
            return dx * dx + dy * dy + dz * dz;
        }

        /// <summary>跟着 q 转</summary>
        public V3 Turn(in Quat q)
        {
            var tx = 2 * (q.Y * Z - q.Z * Y);
            var ty = 2 * (q.Z * X - q.X * Z);
            var tz = 2 * (q.X * Y - q.Y * X);
            return new V3(X + q.W * tx + q.Y * tz - q.Z * ty, Y + q.W * ty + q.Z * tx - q.X * tz, Z + q.W * tz + q.X * ty - q.Y * tx);
        }

        public static V3 From(in Vec p) => new V3(p.X, p.Y, p.Z);

        public override string ToString() => $"({X}, {Y}, {Z})";
    }

    /// <summary>旋转。a * b = 先转 b 再转 a</summary>
    public struct Quat
    {
        public double X, Y, Z, W;

        public static readonly Quat Identity = new Quat(0, 0, 0, 1);

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public Quat(double x, double y, double z, double w)
        {
            X = x;
            Y = y;
            Z = z;
            W = w;
        }

        public static Quat operator *(in Quat a, in Quat b) => new Quat(
            a.X * b.W + a.W * b.X + a.Y * b.Z - a.Z * b.Y,
            a.Y * b.W + a.W * b.Y + a.Z * b.X - a.X * b.Z,
            a.Z * b.W + a.W * b.Z + a.X * b.Y - a.Y * b.X,
            a.W * b.W - a.X * b.X - a.Y * b.Y - a.Z * b.Z);

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static double Dot(in Quat a, in Quat b) => a.X * b.X + a.Y * b.Y + a.Z * b.Z + a.W * b.W;

        /// <summary>反着转</summary>
        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public Quat Inverse() => new Quat(-X, -Y, -Z, W);

        public Quat Normalized
        {
            get
            {
                var l = Math.Sqrt(X * X + Y * Y + Z * Z + W * W);
                if (l == 0) return Identity;
                l = 1 / l;
                return new Quat(X * l, Y * l, Z * l, W * l);
            }
        }

        /// <summary>走近的那一边转过去</summary>
        public static Quat Slerp(in Quat a, in Quat b, double t)
        {
            double x = b.X, y = b.Y, z = b.Z, w = b.W;
            var dot = Dot(a, b);
            if (dot < 0)
            {
                x = -x;
                y = -y;
                z = -z;
                w = -w;
                dot = -dot;
            }
            var s = 1 - t;
            // 差得很小时直接插值再归一，和 three 一样
            if (!(dot < 0.9995)) return new Quat(a.X * s + x * t, a.Y * s + y * t, a.Z * s + z * t, a.W * s + w * t).Normalized;
            var theta = MoreMath.Acos(dot);
            var sin = JsMath.Sin(theta);
            s = JsMath.Sin(s * theta) / sin;
            t = JsMath.Sin(t * theta) / sin;
            return new Quat(a.X * s + x * t, a.Y * s + y * t, a.Z * s + z * t, a.W * s + w * t);
        }

        public static Quat Around(in V3 axis, double angle)
        {
            var half = angle / 2;
            var s = JsMath.Sin(half);
            return new Quat(axis.X * s, axis.Y * s, axis.Z * s, JsMath.Cos(half));
        }

        /// <summary>只绕竖直的轴转</summary>
        public static Quat Yaw(double angle) => new Quat(0, JsMath.Sin(angle / 2), 0, JsMath.Cos(angle / 2));

        /// <summary>把 from 转到 to 的最短一转。两个都得是单位向量</summary>
        public static Quat Between(in V3 from, in V3 to)
        {
            var r = V3.Dot(from, to) + 1;
            // 正好相反：随便找一根垂直的轴转半圈
            if (r < 1e-8) return (Math.Abs(from.X) > Math.Abs(from.Z) ? new Quat(-from.Y, from.X, 0, 0) : new Quat(0, -from.Z, from.Y, 0)).Normalized;
            return new Quat(from.Y * to.Z - from.Z * to.Y, from.Z * to.X - from.X * to.Z, from.X * to.Y - from.Y * to.X, r).Normalized;
        }

        public override string ToString() => $"({X}, {Y}, {Z}, {W})";
    }

    /// <summary>三乘四的矩阵：位置、朝向、缩放合在一起。只有整个人的那一层用</summary>
    internal struct Frame
    {
        double a, b, c, d, e, f, g, h, i, x, y, z;

        public static Frame Compose(in V3 at, in Quat q, in V3 scale)
        {
            double x2 = q.X + q.X, y2 = q.Y + q.Y, z2 = q.Z + q.Z;
            double xx = q.X * x2, xy = q.X * y2, xz = q.X * z2, yy = q.Y * y2, yz = q.Y * z2, zz = q.Z * z2, wx = q.W * x2, wy = q.W * y2, wz = q.W * z2;
            Frame m;
            m.a = (1 - (yy + zz)) * scale.X;
            m.b = (xy + wz) * scale.X;
            m.c = (xz - wy) * scale.X;
            m.d = (xy - wz) * scale.Y;
            m.e = (1 - (xx + zz)) * scale.Y;
            m.f = (yz + wx) * scale.Y;
            m.g = (xz + wy) * scale.Z;
            m.h = (yz - wx) * scale.Z;
            m.i = (1 - (xx + yy)) * scale.Z;
            m.x = at.X;
            m.y = at.Y;
            m.z = at.Z;
            return m;
        }

        public V3 Apply(in V3 v) => new V3(a * v.X + d * v.Y + g * v.Z + x, b * v.X + e * v.Y + h * v.Z + y, c * v.X + f * v.Y + i * v.Z + z);
        /// <summary>只转、只缩放，不挪</summary>
        public V3 ApplyFlat(in V3 v) => new V3(a * v.X + d * v.Y + g * v.Z, b * v.X + e * v.Y + h * v.Z, c * v.X + f * v.Y + i * v.Z);

        /// <summary>搁在哪；头顶朝哪（带缩放）；放大了多少</summary>
        public V3 Spot => new V3(x, y, z);
        public V3 Up => new V3(d, e, f);
        public double Tall => Math.Sqrt(d * d + e * e + f * f);

        /// <summary>先 b 后 a，一起算成一个</summary>
        public static Frame operator *(in Frame a, in Frame b)
        {
            V3 p = a.ApplyFlat(new V3(b.a, b.b, b.c)), q = a.ApplyFlat(b.Up), r = a.ApplyFlat(new V3(b.g, b.h, b.i)), s = a.Apply(b.Spot);
            return new Frame { a = p.X, b = p.Y, c = p.Z, d = q.X, e = q.Y, f = q.Z, g = r.X, h = r.Y, i = r.Z, x = s.X, y = s.Y, z = s.Z };
        }

        /// <summary>十二个数各自插值：头发一步很短，不用管转动</summary>
        public static Frame Lerp(in Frame a, in Frame b, double t) => new Frame
        {
            a = a.a + (b.a - a.a) * t, b = a.b + (b.b - a.b) * t, c = a.c + (b.c - a.c) * t, d = a.d + (b.d - a.d) * t, e = a.e + (b.e - a.e) * t, f = a.f + (b.f - a.f) * t,
            g = a.g + (b.g - a.g) * t, h = a.h + (b.h - a.h) * t, i = a.i + (b.i - a.i) * t, x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t, z = a.z + (b.z - a.z) * t,
        };

        /// <summary>整个反过来，连位置。three 的四乘四矩阵求逆，先乘哪个后乘哪个都照它的。
        /// w：右下角那个数的倒数，差不多是 1；three 挪一个点最后还要乘它，末位才对得上</summary>
        public Frame Undo(out double w)
        {
            // 四乘四里最后一行是 0 0 0 1，和它相乘的几项省掉
            double t1 = a * e - b * d, t2 = a * f - c * d, t4 = b * f - c * e;
            double t7 = g * y - h * x, t8 = g * z - i * x, t10 = h * z - i * y;
            var det = t1 * i - t2 * h + t4 * g;
            w = 1;
            if (det == 0) return default;
            var k = 1 / det;
            Frame m;
            m.a = (e * i - f * h) * k;
            m.b = (c * h - b * i) * k;
            m.c = t4 * k;
            m.d = (f * g - d * i) * k;
            m.e = (a * i - c * g) * k;
            m.f = -t2 * k;
            m.g = (d * h - e * g) * k;
            m.h = (b * g - a * h) * k;
            m.i = t1 * k;
            m.x = (e * t8 - d * t10 - f * t7) * k;
            m.y = (a * t10 - b * t8 + c * t7) * k;
            m.z = (y * t2 - x * t4 - z * t1) * k;
            w = 1 / ((g * t4 - h * t2 + i * t1) * k);
            return m;
        }

        /// <summary>转和缩放的那一块反过来</summary>
        public Frame Inverse()
        {
            double t11 = i * e - f * h, t12 = f * g - i * d, t13 = h * d - e * g;
            var det = a * t11 + b * t12 + c * t13;
            if (det == 0) return default;
            var k = 1 / det;
            Frame m;
            m.a = t11 * k;
            m.b = (c * h - i * b) * k;
            m.c = (f * b - c * e) * k;
            m.d = t12 * k;
            m.e = (i * a - c * g) * k;
            m.f = (c * d - f * a) * k;
            m.g = t13 * k;
            m.h = (b * g - h * a) * k;
            m.i = (e * a - b * d) * k;
            m.x = m.y = m.z = 0;
            return m;
        }
    }

    /// <summary>规则层的 JsMath 里没有、动作要用的</summary>
    internal static class MoreMath
    {
        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static double Clamp01(double n) => JsMath.Max(0, JsMath.Min(1, n));

        public static double Smooth(double x)
        {
            var t = Clamp01(x);
            return t * t * (3 - 2 * t);
        }

        const double Half = 1.57079632679489655800e+00, HalfLow = 6.12323399573676603587e-17;
        const double P0 = 1.66666666666666657415e-01, P1 = -3.25565818622400915405e-01, P2 = 2.01212532134862925881e-01, P3 = -4.00555345006794114027e-02, P4 = 7.91534994289814532176e-04, P5 = 3.47933107596021167570e-05;
        const double Q1 = -2.40339491173441421878e+00, Q2 = 2.02094576023350569471e+00, Q3 = -6.88283971605453293030e-01, Q4 = 7.70381505559019352791e-02;

        static double Ratio(double z) => z * (P0 + z * (P1 + z * (P2 + z * (P3 + z * (P4 + z * P5))))) / (1 + z * (Q1 + z * (Q2 + z * (Q3 + z * Q4))));

        /// <summary>反余弦。和 JsMath 里别的函数一样，照 V8 的算法写，逐位相同</summary>
        public static double Acos(double x)
        {
            var size = Math.Abs(x);
            if (!(size < 1)) return x == 1 ? 0 : x == -1 ? Math.PI : double.NaN;
            if (size < 0.5) return size < 6.9e-18 ? Half + HalfLow : Half - (x - (HalfLow - x * Ratio(x * x)));
            if (x < 0)
            {
                var y = (1 + x) * 0.5;
                var r = Math.Sqrt(y);
                return Math.PI - 2 * (r + (Ratio(y) * r - HalfLow));
            }
            var z = (1 - x) * 0.5;
            var s = Math.Sqrt(z);
            var cut = BitConverter.Int64BitsToDouble(BitConverter.DoubleToInt64Bits(s) & unchecked((long)0xFFFFFFFF00000000UL));
            var c = (z - cut * cut) / (s + cut);
            return 2 * (cut + (Ratio(z) * s + c));
        }
    }
}
