// 衣服上的褶：像动画师那样一笔一笔画，不靠灯。一张小画布，三个颜色通道是三组褶：
//   红 = 一直都有的，绿 = 转身时肚子和背上的斜褶，蓝 = 举手、抬腿时拉出来的长褶
// 每一笔中间高、两头和两边低；着色时按“用了几分”去切，动作越大，褶越长越宽
//
// 对应网页版的 scene/folds.ts。所有人共用，开场画一次

using System;
using Badie.Rules;

namespace Badie.Draw
{
    public static class Folds
    {
        const int Size = 1024;
        /// <summary>一笔叠几层</summary>
        const int Levels = 24;
        const int Along = 14;

        // 一行一笔：起点 x y、终点 x y、弯多少、多宽
        // 上衣：x 是绕身体的角度（0 胸口，90 左侧，180 后背），y 是离地多高
        static readonly double[,] TorsoRed = Join(Both(new[,]
        {
            { 68, 1.262, 34, 1.232, 0.10, 1 }, { 66, 1.236, 42, 1.176, 0.14, 0.85 }, { 74, 1.215, 64, 1.120, 0.10, 0.7 },
            { 112, 1.268, 142, 1.236, -0.10, 0.95 }, { 114, 1.240, 134, 1.168, -0.14, 0.8 },
            { 86, 1.030, 44, 0.992, 0.12, 1 }, { 84, 0.992, 54, 0.948, 0.12, 0.85 }, { 98, 1.016, 134, 0.978, -0.12, 1 }, { 96, 0.972, 126, 0.936, -0.12, 0.8 },
            { 33, 0.868, 27, 0.948, 0.08, 0.75 }, { 64, 0.868, 69, 0.922, -0.08, 0.6 }, { 148, 0.868, 154, 0.956, -0.08, 0.8 },
        }), new[,] { { 8, 0.868, 3, 0.918, 0.1, 0.55 }, { 172, 1.33, 168, 1.19, 0.06, 0.6 }, { -174, 1.08, -170, 0.985, -0.06, 0.6 } });
        // 往自己左边转：褶从右肩下拉到左胯；往右转时左右反过来取
        static readonly double[,] TorsoGreen =
        {
            { -52, 1.215, 34, 1.045, -0.06, 1.15 }, { -62, 1.145, 18, 0.965, -0.07, 1.2 }, { -20, 1.225, 58, 1.090, -0.05, 0.9 }, { -74, 1.060, -8, 0.905, -0.08, 1 }, { 10, 1.02, 66, 0.93, -0.06, 0.8 },
            { 128, 1.225, 198, 1.060, 0.06, 1.1 }, { 118, 1.130, 186, 0.965, 0.07, 1.15 }, { 160, 1.215, 226, 1.10, 0.05, 0.85 }, { 112, 1.03, 166, 0.905, 0.07, 0.9 },
        };
        // 举手：同侧从腋下一直拉到腰
        static readonly double[,] TorsoBlue = Both(new[,]
        {
            { 60, 1.290, 40, 1.040, 0.10, 1.1 }, { 72, 1.280, 62, 0.985, 0.06, 1.2 }, { 86, 1.270, 88, 1.010, 0.03, 1 }, { 104, 1.280, 116, 0.990, -0.06, 1.2 }, { 118, 1.290, 138, 1.060, -0.10, 1 }, { 50, 1.315, 16, 1.170, 0.10, 0.8 },
        });
        // 短裤：x 是左右（米），正反两面各一张
        static readonly double[,] FrontRed = Both(new[,]
        {
            { 0.012, 0.848, 0.100, 0.800, 0.12, 1 }, { 0.014, 0.820, 0.078, 0.728, 0.14, 0.9 }, { 0.158, 0.955, 0.085, 0.905, -0.12, 0.8 }, { 0.106, 0.618, 0.112, 0.715, 0.06, 0.75 }, { 0.160, 0.625, 0.150, 0.742, 0.06, 0.8 }, { 0.062, 0.612, 0.070, 0.678, 0.06, 0.55 },
        });
        static readonly double[,] FrontBlue = Both(new[,]
        {
            { 0.030, 0.905, 0.172, 0.872, 0.12, 1.2 }, { 0.024, 0.880, 0.176, 0.812, 0.12, 1.25 }, { 0.022, 0.852, 0.160, 0.745, 0.12, 1.1 }, { 0.060, 0.935, 0.178, 0.925, 0.08, 0.9 },
        });
        static readonly double[,] BackRed = Both(new[,]
        {
            { 0.012, 0.850, 0.092, 0.818, -0.14, 1 }, { 0.014, 0.815, 0.070, 0.720, 0.12, 0.8 }, { 0.100, 0.618, 0.104, 0.725, 0.06, 0.8 }, { 0.155, 0.625, 0.146, 0.720, 0.06, 0.6 },
        });
        static readonly double[,] BackBlue = Both(new[,]
        {
            { 0.110, 0.62, 0.088, 0.840, 0.08, 1.1 }, { 0.150, 0.62, 0.142, 0.860, 0.06, 1 }, { 0.060, 0.62, 0.044, 0.800, 0.06, 0.9 },
        });
        // 袖子：x 是绕手臂的角度（0 朝下、朝腋窝），y 是从肩到袖口 0–1
        static readonly double[,] SleeveRed =
        {
            { -20, 0.10, -72, 0.52, 0.12, 1 }, { 18, 0.10, 74, 0.50, -0.12, 1 }, { -46, 0.60, -96, 0.86, 0.10, 0.7 }, { 50, 0.62, 104, 0.90, -0.10, 0.7 },
        };
        static readonly double[,] SleeveBlue =
        {
            { -120, 0.05, -60, 0.60, 0.1, 1.1 }, { 120, 0.05, 60, 0.60, -0.1, 1.1 }, { 170, 0.02, 150, 0.55, 0.1, 1 }, { -168, 0.02, -140, 0.42, 0.1, 0.8 },
        };
        // 锁骨和脖子上的筋：x 是离中线多远，y 是离颈根多高
        static readonly double[,] CollarLines = { { 0.018, 0.0, 0.082, 0.024, -0.1, 1.1 }, { 0.01, 0.012, 0.024, 0.088, 0.06, 0.8 } };

        /// <summary>左右各一笔，紧挨着</summary>
        static double[,] Both(double[,] list)
        {
            var n = list.GetLength(0);
            var to = new double[n * 2, 6];
            for (var i = 0; i < n; i++)
                for (var k = 0; k < 6; k++)
                {
                    to[i * 2, k] = list[i, k];
                    to[i * 2 + 1, k] = k == 0 || k == 2 || k == 4 ? -list[i, k] : list[i, k];
                }
            return to;
        }

        static double[,] Join(double[,] a, double[,] b)
        {
            var to = new double[a.GetLength(0) + b.GetLength(0), 6];
            Array.Copy(a, to, a.Length);
            Array.Copy(b, 0, to, a.Length, b.Length);
            return to;
        }

        delegate void Place(double x, double y, out double px, out double py);

        /// <summary>一笔：一层比一层短、一层比一层窄，叠出中间高的小山脊</summary>
        static void Brush(Canvas c, double[,] list, int row, Place put, double wide)
        {
            put(list[row, 0], list[row, 1], out var ax, out var ay);
            put(list[row, 2], list[row, 3], out var bx, out var by);
            double bend = list[row, 4], w = list[row, 5];
            double dx = bx - ax, dy = by - ay, len = JsMath.Hypot(dx, dy), nx = -dy / len, ny = dx / len;
            double cx = (ax + bx) / 2 + nx * bend * len * 2, cy = (ay + by) / 2 + ny * bend * len * 2;
            double X(double t) => (1 - t) * (1 - t) * ax + 2 * t * (1 - t) * cx + t * t * bx;
            double Y(double t) => (1 - t) * (1 - t) * ay + 2 * t * (1 - t) * cy + t * t * by;
            Span<double> side = stackalloc double[(Along + 1) * 2];
            for (var i = 0; i < Levels; i++)
            {
                var k = i / (double)Levels;
                double t0 = 0.02 + 0.1 * k, t1 = 1 - 0.72 * k;
                c.BeginPath();
                for (var j = 0; j <= Along; j++)
                {
                    double s = j / (double)Along, t = t0 + (t1 - t0) * s;
                    double x = X(t), y = Y(t), after = Math.Min(1, t + 0.01), before = Math.Max(0, t - 0.01);
                    double ex = X(after) - X(before), ey = Y(after) - Y(before);
                    var l = JsMath.Hypot(ex, ey);
                    if (l == 0) l = 1;
                    // 起笔重、收笔尖
                    var half = wide * w * (1 - k) * Math.Min(1, s * 7) * JsMath.Pow(1 - s, 0.8);
                    c.LineTo(x - ey / l * half, y + ex / l * half);
                    side[j * 2] = x + ey / l * half;
                    side[j * 2 + 1] = y - ex / l * half;
                }
                for (var j = Along; j >= 0; j--) c.LineTo(side[j * 2], side[j * 2 + 1]);
                c.ClosePath();
                c.Fill();
            }
        }

        static void All(Canvas c, double[,] list, Rgba ink, Place put, double wide)
        {
            c.FillStyle = ink;
            for (var i = 0; i < list.GetLength(0); i++) Brush(c, list, i, put, wide);
        }

        static Canvas Black(int size, bool upward)
        {
            var c = new Canvas(size, size, upward) { FillStyle = "#000000" };
            c.FillRect(0, 0, size, size);
            c.CompositeOperation = Blend.Lighter;
            return c;
        }

        /// <summary>衣服、裤子、袖子的褶。1024 见方，数值直接用（线性，不是颜色），横着首尾相接</summary>
        public static Canvas Cloth(bool upward = false)
        {
            var c = Black(Size, upward);
            const int k = 255 / Levels;
            Rgba red = new Rgba(k, 0, 0), green = new Rgba(0, k, 0), blue = new Rgba(0, 0, k);
            // 上衣绕一圈：左右各多画一份，接缝两边对得上
            Place Torso(int off) => (double x, double y, out double px, out double py) =>
            {
                px = ((x + 180) / 360 + off) * Size;
                py = (1.5 - y) / 0.65 * 0.5 * Size;
            };
            var around = new[] { Torso(-1), Torso(0), Torso(1) };
            foreach (var (list, ink) in new[] { (TorsoRed, red), (TorsoGreen, green), (TorsoBlue, blue) })
                foreach (var put in around) All(c, list, ink, put, 13);
            Place Pants(double from) => (double x, double y, out double px, out double py) =>
            {
                px = (from + (x + 0.22) / 0.44 * 0.5) * Size;
                py = (0.5 + (1 - y) / 0.4 * 0.3) * Size;
            };
            Place front = Pants(0), back = Pants(0.5);
            All(c, FrontRed, red, front, 15);
            All(c, BackRed, red, back, 15);
            All(c, FrontBlue, blue, front, 15);
            All(c, BackBlue, blue, back, 15);
            Place sleeve = (double x, double y, out double px, out double py) =>
            {
                px = (x + 180) / 360 * Size;
                py = (0.8 + y * 0.2) * Size;
            };
            All(c, SleeveRed, red, sleeve, 17);
            All(c, SleeveBlue, blue, sleeve, 17);
            return c;
        }

        /// <summary>皮肤上的线（锁骨、脖子）。256 见方，数值直接用</summary>
        public static Canvas Collar(bool upward = false)
        {
            var c = Black(256, upward);
            const int k = 255 / Levels;
            All(c, CollarLines, new Rgba(k, k, k), (double x, double y, out double px, out double py) =>
            {
                px = (0.5 + x / 0.24) * 256;
                py = (0.5 - y / 0.24) * 256;
            }, 7);
            return c;
        }
    }
}
