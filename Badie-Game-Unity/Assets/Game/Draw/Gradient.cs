// 渐变。颜色按不预乘的值插（canvas 就是这样），再查表；同一个对象可以反复改，不产生垃圾

using System;

namespace Badie.Draw
{
    public sealed class Gradient
    {
        const int Max = 8;
        internal const int Steps = 1024;
        internal double X0, Y0, X1, Y1, R0, R1;
        internal bool Round;
        readonly double[] at = new double[Max];
        readonly Rgba[] color = new Rgba[Max];
        // 表是照哪几个颜色做的：颜色没变就不重做
        readonly double[] madeAt = new double[Max];
        readonly Rgba[] madeColor = new Rgba[Max];
        int count, madeCount = -1;
        double madeAlpha;
        internal readonly uint[] Table = new uint[Steps];

        /// <summary>从一点到另一点。会清掉原来的颜色</summary>
        public Gradient Linear(double x0, double y0, double x1, double y1)
        {
            X0 = x0;
            Y0 = y0;
            X1 = x1;
            Y1 = y1;
            Round = false;
            count = 0;
            return this;
        }

        /// <summary>一圈一圈往外。网页里用到的都是同一个圆心，只做这一种</summary>
        public Gradient Radial(double x, double y, double r0, double r1)
        {
            X0 = x;
            Y0 = y;
            R0 = r0;
            R1 = r1;
            Round = true;
            count = 0;
            return this;
        }

        public Gradient Stop(double t, Rgba c)
        {
            at[count] = t;
            color[count++] = c;
            return this;
        }

        /// <summary>最外面是全透明的：圈外不用画</summary>
        internal bool Fades => Round && color[count - 1].A == 0;

        internal void Prepare(double alpha)
        {
            var same = count == madeCount && alpha == madeAlpha;
            for (var i = 0; same && i < count; i++)
            {
                ref var a = ref color[i];
                ref var b = ref madeColor[i];
                same = at[i] == madeAt[i] && a.R == b.R && a.G == b.G && a.B == b.B && a.A == b.A;
            }
            if (same) return;
            madeCount = count;
            madeAlpha = alpha;
            Array.Copy(at, madeAt, count);
            Array.Copy(color, madeColor, count);
            var k = 0;
            for (var i = 0; i < Steps; i++)
            {
                var t = i / (double)(Steps - 1);
                while (k < count - 1 && t >= at[k + 1]) k++;
                ref var a = ref color[k];
                ref var b = ref color[k + 1 < count ? k + 1 : k];
                var far = k + 1 < count ? at[k + 1] - at[k] : 0;
                var u = far > 0 ? (t - at[k]) / far : 0;
                u = u < 0 ? 0 : u;
                var o = (a.A + (b.A - a.A) * u) * alpha;
                Table[i] = (uint)((a.R + (b.R - a.R) * u) * o + 0.5) | (uint)((a.G + (b.G - a.G) * u) * o + 0.5) << 8 | (uint)((a.B + (b.B - a.B) * u) * o + 0.5) << 16 | (uint)(o * 255 + 0.5) << 24;
            }
        }
    }

    /// <summary>fillStyle / strokeStyle：一个颜色，或者一个渐变</summary>
    public struct Paint
    {
        public Rgba Color;
        public Gradient Ramp;
        public static implicit operator Paint(Rgba c) => new Paint { Color = c };
        public static implicit operator Paint(Gradient g) => new Paint { Ramp = g };
        public static implicit operator Paint(string hex) => new Paint { Color = Rgba.Hex(hex) };
    }
}
