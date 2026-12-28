// 路径：记下来的都是乘过当前变换的点（canvas 的规矩：先画路径再改变换，路径不跟着动）。
// 填色时才把曲线切成短线；描边另算两边的轮廓

using System;

namespace Badie.Draw
{
    public sealed partial class Canvas
    {
        enum Verb : byte { Move, Line, Quad, Cubic, Arc, Close }

        /// <summary>曲线切成直线，最多离真的曲线多远（像素）</summary>
        const double Flat = 0.01;

        Verb[] verb = new Verb[64];
        double[] number = new double[512];
        int verbs, numbers;
        // 当前点、这一段的起点（用户坐标，乘变换之前）
        bool open;
        double startX, startY;

        void Add(Verb v)
        {
            if (verbs == verb.Length) Array.Resize(ref verb, verbs * 2);
            verb[verbs++] = v;
        }

        void Add(double x, double y)
        {
            if (numbers + 2 > number.Length) Array.Resize(ref number, number.Length * 2);
            number[numbers++] = now.A * x + now.C * y + now.E;
            number[numbers++] = now.B * x + now.D * y + now.F;
        }

        /// <summary>方向：只转、只放大，不平移</summary>
        void AddWay(double x, double y)
        {
            if (numbers + 2 > number.Length) Array.Resize(ref number, number.Length * 2);
            number[numbers++] = now.A * x + now.C * y;
            number[numbers++] = now.B * x + now.D * y;
        }

        public void BeginPath()
        {
            verbs = numbers = 0;
            open = false;
        }

        public void MoveTo(double x, double y)
        {
            Add(Verb.Move);
            Add(x, y);
            startX = x;
            startY = y;
            open = true;
        }

        public void LineTo(double x, double y)
        {
            if (!open)
            {
                MoveTo(x, y);
                return;
            }
            Add(Verb.Line);
            Add(x, y);
        }

        public void QuadraticCurveTo(double cx, double cy, double x, double y)
        {
            if (!open) MoveTo(cx, cy);
            Add(Verb.Quad);
            Add(cx, cy);
            Add(x, y);
        }

        public void BezierCurveTo(double ax, double ay, double bx, double by, double x, double y)
        {
            if (!open) MoveTo(ax, ay);
            Add(Verb.Cubic);
            Add(ax, ay);
            Add(bx, by);
            Add(x, y);
        }

        public void ClosePath()
        {
            if (!open) return;
            Add(Verb.Close);
            // 关上以后，下一笔从这一段的起点接着
        }

        public void Arc(double x, double y, double r, double from, double to) => Ellipse(x, y, r, r, 0, from, to);

        /// <summary>顺时针（y 朝下）。转满一圈就是整圈：网页里写的 0 到 7 都是这个意思</summary>
        public void Ellipse(double x, double y, double rx, double ry, double turn, double from, double to)
        {
            var sweep = to - from;
            const double full = Math.PI * 2;
            if (sweep >= full) sweep = full;
            else if (sweep < 0) sweep = sweep % full + full;
            double c = Math.Cos(turn), s = Math.Sin(turn);
            double ax = rx * c, ay = rx * s, bx = -ry * s, by = ry * c;
            LineTo(x + ax * Math.Cos(from) + bx * Math.Sin(from), y + ay * Math.Cos(from) + by * Math.Sin(from));
            Add(Verb.Arc);
            Add(x, y);
            AddWay(ax, ay);
            AddWay(bx, by);
            if (numbers + 2 > number.Length) Array.Resize(ref number, number.Length * 2);
            number[numbers++] = from;
            number[numbers++] = sweep;
        }

        public void Rect(double x, double y, double w, double h)
        {
            MoveTo(x, y);
            LineTo(x + w, y);
            LineTo(x + w, y + h);
            LineTo(x, y + h);
            ClosePath();
        }

        public void RoundRect(double x, double y, double w, double h, double r) => RoundRect(x, y, w, h, r, r, r, r);

        /// <summary>四个角：左上、右上、右下、左下</summary>
        public void RoundRect(double x, double y, double w, double h, double a, double b, double c, double d)
        {
            var k = Math.Min(1, Math.Min(Math.Min(w / Math.Max(1e-9, a + b), w / Math.Max(1e-9, c + d)), Math.Min(h / Math.Max(1e-9, a + d), h / Math.Max(1e-9, b + c))));
            a *= k;
            b *= k;
            c *= k;
            d *= k;
            const double q = Math.PI / 2;
            MoveTo(x + a, y);
            LineTo(x + w - b, y);
            if (b > 0) Arc(x + w - b, y + b, b, -q, 0);
            LineTo(x + w, y + h - c);
            if (c > 0) Arc(x + w - c, y + h - c, c, 0, q);
            LineTo(x + d, y + h);
            if (d > 0) Arc(x + d, y + h - d, d, q, q * 2);
            LineTo(x, y + a);
            if (a > 0) Arc(x + a, y + a, a, q * 2, q * 3);
            ClosePath();
        }

        static int Pieces(double bend, double most) => bend <= 0 ? 1 : Math.Min(256, (int)Math.Sqrt(bend / (8 * most)) + 1);
        static double Length(double x, double y) => Math.Sqrt(x * x + y * y);

        /// <summary>给填色用：每一段都当成关上的</summary>
        void Outline()
        {
            double x = 0, y = 0, sx = 0, sy = 0;
            var n = 0;
            for (var i = 0; i < verbs; i++)
            {
                switch (verb[i])
                {
                    case Verb.Move:
                        Edge(x, y, sx, sy);
                        sx = x = number[n++];
                        sy = y = number[n++];
                        break;
                    case Verb.Line:
                    {
                        double x1 = number[n++], y1 = number[n++];
                        Edge(x, y, x1, y1);
                        x = x1;
                        y = y1;
                        break;
                    }
                    case Verb.Quad:
                    {
                        double cx = number[n], cy = number[n + 1], x1 = number[n + 2], y1 = number[n + 3];
                        n += 4;
                        double ax = x - 2 * cx + x1, ay = y - 2 * cy + y1, bx = 2 * (cx - x), by = 2 * (cy - y);
                        var m = Pieces(2 * Length(ax, ay), Flat);
                        double px = x, py = y;
                        for (var j = 1; j < m; j++)
                        {
                            var t = j / (double)m;
                            double qx = (ax * t + bx) * t + x, qy = (ay * t + by) * t + y;
                            Edge(px, py, qx, qy);
                            px = qx;
                            py = qy;
                        }
                        Edge(px, py, x1, y1);
                        x = x1;
                        y = y1;
                        break;
                    }
                    case Verb.Cubic:
                    {
                        double c0 = number[n], d0 = number[n + 1], c1 = number[n + 2], d1 = number[n + 3], x1 = number[n + 4], y1 = number[n + 5];
                        n += 6;
                        double cx = 3 * (c0 - x), cy = 3 * (d0 - y), bx = 3 * (c1 - c0) - cx, by = 3 * (d1 - d0) - cy, ax = x1 - x - cx - bx, ay = y1 - y - cy - by;
                        var m = Pieces(6 * Math.Max(Length(x - 2 * c0 + c1, y - 2 * d0 + d1), Length(c0 - 2 * c1 + x1, d0 - 2 * d1 + y1)), Flat);
                        double px = x, py = y;
                        for (var j = 1; j < m; j++)
                        {
                            var t = j / (double)m;
                            double qx = ((ax * t + bx) * t + cx) * t + x, qy = ((ay * t + by) * t + cy) * t + y;
                            Edge(px, py, qx, qy);
                            px = qx;
                            py = qy;
                        }
                        Edge(px, py, x1, y1);
                        x = x1;
                        y = y1;
                        break;
                    }
                    case Verb.Arc:
                    {
                        double cx = number[n], cy = number[n + 1], ax = number[n + 2], ay = number[n + 3], bx = number[n + 4], by = number[n + 5], from = number[n + 6], sweep = number[n + 7];
                        n += 8;
                        var m = Pieces(Math.Max(Length(ax, ay), Length(bx, by)) * sweep * sweep, Flat);
                        for (var j = 1; j <= m; j++)
                        {
                            var t = from + sweep * j / m;
                            double c = Math.Cos(t), s = Math.Sin(t);
                            double qx = cx + ax * c + bx * s, qy = cy + ay * c + by * s;
                            Edge(x, y, qx, qy);
                            x = qx;
                            y = qy;
                        }
                        break;
                    }
                    default:
                        Edge(x, y, sx, sy);
                        x = sx;
                        y = sy;
                        break;
                }
            }
            Edge(x, y, sx, sy);
        }
    }
}
