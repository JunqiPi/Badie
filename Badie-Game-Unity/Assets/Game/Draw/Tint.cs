// 颜色。Rgba 是画布上用的（sRGB，0–255，透明度 0–1）；Tint 是网页那边 three 的 Color：
// 存的是线性值，读写 #rrggbb 时在 sRGB 和线性之间换。影子色、眉毛色都是在线性里乘出来的，换算差一点颜色就偏

using Badie.Rules;

namespace Badie.Draw
{
    /// <summary>CSS 里写的那种颜色</summary>
    public struct Rgba
    {
        public byte R, G, B;
        public double A;

        public Rgba(int r, int g, int b, double a = 1)
        {
            R = (byte)r;
            G = (byte)g;
            B = (byte)b;
            A = a;
        }

        /// <summary>#rrggbb</summary>
        public static Rgba Hex(string s)
        {
            var n = Tint.Number(s);
            return new Rgba(n >> 16, (n >> 8) & 255, n & 255);
        }

        public static implicit operator Rgba(string hex) => Hex(hex);

        /// <summary>预乘好的一个像素：R 在最低字节</summary>
        internal uint Packed(double alpha)
        {
            var a = A * alpha;
            a = a < 0 ? 0 : a > 1 ? 1 : a;
            return (uint)(R * a + 0.5) | (uint)(G * a + 0.5) << 8 | (uint)(B * a + 0.5) << 16 | (uint)(a * 255 + 0.5) << 24;
        }
    }

    public struct Tint
    {
        public double R, G, B;

        public Tint(double r, double g, double b)
        {
            R = r;
            G = g;
            B = b;
        }

        /// <summary>画脸时每次都要换颜色，不走 Parse，不产生垃圾</summary>
        internal static int Number(string s)
        {
            var n = 0;
            for (var i = 1; i < s.Length; i++)
            {
                var c = s[i];
                n = n * 16 + (c <= '9' ? c - '0' : (c | 32) - 'a' + 10);
            }
            return n;
        }

        public static Tint Hex(string s)
        {
            var n = Number(s);
            return new Tint(ToLinear((n >> 16) / 255.0), ToLinear(((n >> 8) & 255) / 255.0), ToLinear((n & 255) / 255.0));
        }

        public static double ToLinear(double c) => c < 0.04045 ? c * 0.0773993808 : JsMath.Pow(c * 0.9478672986 + 0.0521327014, 2.4);
        public static double ToSrgb(double c) => c < 0.0031308 ? c * 12.92 : 1.055 * JsMath.Pow(c, 0.41666) - 0.055;

        static int Byte(double linear)
        {
            var v = ToSrgb(linear) * 255;
            return (int)((v < 0 ? 0 : v > 255 ? 255 : v) + 0.5);
        }

        /// <summary>回到 sRGB，四舍五入到 0–255，和 getHexString 一样</summary>
        public Rgba Css() => new Rgba(Byte(R), Byte(G), Byte(B));

        public Tint Times(double k) => new Tint(R * k, G * k, B * k);
        public Tint Times(double r, double g, double b) => new Tint(R * r, G * g, B * b);

        /// <summary>色相、饱和度、明度，都按线性值算（three 就是这样）</summary>
        public void ToHsl(out double h, out double s, out double l)
        {
            var max = JsMath.Max(JsMath.Max(R, G), B);
            var min = JsMath.Min(JsMath.Min(R, G), B);
            l = (min + max) / 2;
            h = s = 0;
            if (min == max) return;
            var d = max - min;
            s = l <= 0.5 ? d / (max + min) : d / (2 - max - min);
            if (max == R) h = (G - B) / d + (G < B ? 6 : 0);
            else if (max == G) h = (B - R) / d + 2;
            else h = (R - G) / d + 4;
            h /= 6;
        }

        public static Tint Hsl(double h, double s, double l)
        {
            h -= JsMath.Floor(h);
            s = JsMath.Clamp(s, 0, 1);
            l = JsMath.Clamp(l, 0, 1);
            if (s == 0) return new Tint(l, l, l);
            var p = l <= 0.5 ? l * (1 + s) : l + s - l * s;
            var q = 2 * l - p;
            return new Tint(Hue(q, p, h + 1.0 / 3), Hue(q, p, h), Hue(q, p, h - 1.0 / 3));
        }

        static double Hue(double p, double q, double t)
        {
            if (t < 0) t += 1;
            if (t > 1) t -= 1;
            if (t < 1.0 / 6) return p + (q - p) * 6 * t;
            if (t < 1.0 / 2) return q;
            if (t < 2.0 / 3) return p + (q - p) * 6 * (2.0 / 3 - t);
            return p;
        }
    }
}
