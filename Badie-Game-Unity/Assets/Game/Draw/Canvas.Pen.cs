// 描边：先把中线切成带方向的点，再往两边各推出半个线宽，连同接头和两头，围成一圈轮廓去填。
// 自己和自己叠在一起的地方只算一次（非零环绕），半透明的线不会越叠越深

using System;

namespace Badie.Draw
{
    public sealed partial class Canvas
    {
        /// <summary>中线上的一个点：进来的方向、出去的方向（单位长）</summary>
        struct Joint
        {
            public double X, Y, InX, InY, OutX, OutY;
        }

        Joint[] joint = new Joint[256];
        int joints;
        double[] left = new double[1024], right = new double[1024];
        int lefts, rights;
        // 变换横竖不一样大时，在没变换的坐标里描，出来再变回去
        bool squash;
        double half, most;

        void Dot(double x, double y, double tx, double ty)
        {
            if (joints == joint.Length) Array.Resize(ref joint, joints * 2);
            ref var j = ref joint[joints++];
            j.X = x;
            j.Y = y;
            j.InX = j.OutX = tx;
            j.InY = j.OutY = ty;
        }

        /// <summary>到下一个点：方向（长度随便）</summary>
        void Next(double x, double y, double outX, double outY, double inX, double inY)
        {
            var l = Length(outX, outY);
            ref var last = ref joint[joints - 1];
            last.OutX = outX / l;
            last.OutY = outY / l;
            l = Length(inX, inY);
            Dot(x, y, inX / l, inY / l);
        }

        /// <summary>把用户坐标的线宽换到路径所在的坐标</summary>
        void Pen()
        {
            double a = now.A, b = now.B, c = now.C, d = now.D;
            var size = Math.Sqrt(Math.Abs(a * d - b * c));
            if (!(size > 0)) return;
            squash = Math.Abs(a * c + b * d) > 1e-9 * size * size || Math.Abs(a * a + b * b - c * c - d * d) > 1e-9 * size * size;
            half = now.LineWidth / 2 * (squash ? 1 : size);
            most = Math.Sqrt(8 * Flat / (half * (squash ? size : 1)));
            if (most > 0.5) most = 0.5;
            var fine = squash ? Flat / size : Flat;
            double x = 0, y = 0, sx = 0, sy = 0;
            var n = 0;
            joints = 0;
            for (var i = 0; i < verbs; i++)
            {
                switch (verb[i])
                {
                    case Verb.Move:
                        Trace(false);
                        Point(ref n, out x, out y);
                        sx = x;
                        sy = y;
                        Dot(x, y, 0, 0);
                        break;
                    case Verb.Line:
                    {
                        Point(ref n, out var x1, out var y1);
                        if (joints == 0) Dot(x, y, 0, 0);
                        // 圆角接直线时会多出一小截误差那么长的线，方向是乱的，不要
                        if (Math.Abs(x1 - x) + Math.Abs(y1 - y) > 1e-6) Next(x1, y1, x1 - x, y1 - y, x1 - x, y1 - y);
                        x = x1;
                        y = y1;
                        break;
                    }
                    case Verb.Quad:
                    {
                        Point(ref n, out var cx, out var cy);
                        Point(ref n, out var x1, out var y1);
                        if (joints == 0) Dot(x, y, 0, 0);
                        // 二次的改写成三次，少一套代码
                        Curve(x, y, x + (cx - x) * 2 / 3, y + (cy - y) * 2 / 3, x1 + (cx - x1) * 2 / 3, y1 + (cy - y1) * 2 / 3, x1, y1, fine);
                        x = x1;
                        y = y1;
                        break;
                    }
                    case Verb.Cubic:
                    {
                        Point(ref n, out var c0, out var d0);
                        Point(ref n, out var c1, out var d1);
                        Point(ref n, out var x1, out var y1);
                        if (joints == 0) Dot(x, y, 0, 0);
                        Curve(x, y, c0, d0, c1, d1, x1, y1, fine);
                        x = x1;
                        y = y1;
                        break;
                    }
                    case Verb.Arc:
                    {
                        Point(ref n, out var cx, out var cy);
                        Way(ref n, out var ax, out var ay);
                        Way(ref n, out var bx, out var by);
                        double from = number[n++], sweep = number[n++];
                        if (joints == 0) Dot(x, y, 0, 0);
                        double big = Math.Max(Length(ax, ay), Length(bx, by)), slim = Math.Min(Length(ax, ay), Length(bx, by));
                        // 扁的那头拐得最急：方向一步最多转 most
                        var m = Math.Max(Pieces(big * sweep * sweep, fine), (int)(sweep * big / Math.Max(slim, big * 0.05) / most) + 1);
                        double px = -ax * Math.Sin(from) + bx * Math.Cos(from), py = -ay * Math.Sin(from) + by * Math.Cos(from);
                        for (var j = 1; j <= m; j++)
                        {
                            var t = from + sweep * j / m;
                            double c2 = Math.Cos(t), s2 = Math.Sin(t);
                            double tx = -ax * s2 + bx * c2, ty = -ay * s2 + by * c2;
                            x = cx + ax * c2 + bx * s2;
                            y = cy + ay * c2 + by * s2;
                            Next(x, y, px, py, tx, ty);
                            px = tx;
                            py = ty;
                        }
                        break;
                    }
                    default:
                        if (joints == 0) break;
                        if (Math.Abs(x - sx) + Math.Abs(y - sy) > 1e-9) Next(sx, sy, sx - x, sy - y, sx - x, sy - y);
                        Trace(true);
                        x = sx;
                        y = sy;
                        break;
                }
            }
            Trace(false);
        }

        void Point(ref int n, out double x, out double y)
        {
            x = number[n++];
            y = number[n++];
            if (squash) Undo(x, y, out x, out y);
        }

        void Way(ref int n, out double x, out double y)
        {
            x = number[n++];
            y = number[n++];
            if (squash) Undo(x + now.E, y + now.F, out x, out y);
        }

        void Undo(double x, double y, out double u, out double v)
        {
            var k = 1 / (now.A * now.D - now.B * now.C);
            x -= now.E;
            y -= now.F;
            u = (now.D * x - now.C * y) * k;
            v = (now.A * y - now.B * x) * k;
        }

        void Curve(double x0, double y0, double c0, double d0, double c1, double d1, double x1, double y1, double fine)
        {
            double cx = 3 * (c0 - x0), cy = 3 * (d0 - y0), bx = 3 * (c1 - c0) - cx, by = 3 * (d1 - d0) - cy, ax = x1 - x0 - cx - bx, ay = y1 - y0 - cy - by;
            if (cx == 0 && cy == 0 && bx == 0 && by == 0 && ax == 0 && ay == 0) return;
            var m = Pieces(6 * Math.Max(Length(x0 - 2 * c0 + c1, y0 - 2 * d0 + d1), Length(c0 - 2 * c1 + x1, d0 - 2 * d1 + y1)), fine);
            // 拐得急的地方要切得更细，不然推出去的那一边会有棱角
            double turn = 0, ox = cx, oy = cy;
            for (var j = 1; j <= 4; j++)
            {
                var t = j / 4.0;
                double tx = (3 * ax * t + 2 * bx) * t + cx, ty = (3 * ay * t + 2 * by) * t + cy;
                turn = Math.Max(turn, Math.Abs(Math.Atan2(ox * ty - oy * tx, ox * tx + oy * ty)));
                ox = tx;
                oy = ty;
            }
            m = Math.Min(256, Math.Max(m, (int)(turn * 6 / most) + 1));
            double px = cx, py = cy;
            if (px == 0 && py == 0)
            {
                px = c1 - x0;
                py = d1 - y0;
            }
            for (var j = 1; j <= m; j++)
            {
                var t = j / (double)m;
                double x = j == m ? x1 : ((ax * t + bx) * t + cx) * t + x0, y = j == m ? y1 : ((ay * t + by) * t + cy) * t + y0;
                double tx = (3 * ax * t + 2 * bx) * t + cx, ty = (3 * ay * t + 2 * by) * t + cy;
                if (tx * tx + ty * ty < 1e-18)
                {
                    tx = x1 - c0;
                    ty = y1 - d0;
                }
                Next(x, y, px, py, tx, ty);
                px = tx;
                py = ty;
            }
        }

        void Left(double x, double y)
        {
            if (lefts + 2 > left.Length) Array.Resize(ref left, left.Length * 2);
            left[lefts++] = x;
            left[lefts++] = y;
        }

        void Right(double x, double y)
        {
            if (rights + 2 > right.Length) Array.Resize(ref right, right.Length * 2);
            right[rights++] = x;
            right[rights++] = y;
        }

        /// <summary>绕着一个点从一个方向转到另一个方向，两头不加</summary>
        void Fan(bool onLeft, double x, double y, double vx, double vy, double angle)
        {
            var n = (int)Math.Ceiling(Math.Abs(angle) / most);
            double c = Math.Cos(angle / n), s = Math.Sin(angle / n);
            for (var i = 1; i < n; i++)
            {
                var t = vx * c - vy * s;
                vy = vx * s + vy * c;
                vx = t;
                if (onLeft) Left(x + vx, y + vy);
                else Right(x + vx, y + vy);
            }
        }

        /// <summary>拐角：里侧收回到中线上，外侧按接头的样子补</summary>
        void Corner(in Joint j)
        {
            double ax = -j.InY * half, ay = j.InX * half, bx = -j.OutY * half, by = j.OutX * half;
            double cross = j.InX * j.OutY - j.InY * j.OutX, dot = j.InX * j.OutX + j.InY * j.OutY;
            if (Math.Abs(cross) < 1e-9 && dot > 0)
            {
                Left(j.X + bx, j.Y + by);
                Right(j.X - bx, j.Y - by);
                return;
            }
            var inner = cross > 0;
            if (inner)
            {
                Left(j.X + ax, j.Y + ay);
                Left(j.X, j.Y);
                Left(j.X + bx, j.Y + by);
            }
            else
            {
                Right(j.X - ax, j.Y - ay);
                Right(j.X, j.Y);
                Right(j.X - bx, j.Y - by);
            }
            var side = inner ? -1 : 1;
            void Put(double x, double y)
            {
                if (inner) Right(x, y);
                else Left(x, y);
            }
            Put(j.X + ax * side, j.Y + ay * side);
            if (now.Join == Join.Round) Fan(!inner, j.X, j.Y, ax * side, ay * side, Math.Atan2(cross, dot));
            else if (now.Join == Join.Miter && 2 / (1 + dot) <= now.MiterLimit * now.MiterLimit)
            {
                var k = side / (1 + dot);
                Put(j.X + (ax + bx) * k, j.Y + (ay + by) * k);
            }
            Put(j.X + bx * side, j.Y + by * side);
        }

        void Trace(bool closed)
        {
            var n = joints;
            joints = 0;
            if (n < 2) return;
            lefts = rights = 0;
            ref var a = ref joint[0];
            ref var z = ref joint[n - 1];
            if (closed)
            {
                a.InX = z.InX;
                a.InY = z.InY;
                for (var i = 0; i < n - 1; i++) Corner(joint[i]);
                Loop(left, lefts, false);
                Loop(right, rights, true);
                return;
            }
            a.InX = a.OutX;
            a.InY = a.OutY;
            z.OutX = z.InX;
            z.OutY = z.InY;
            for (var i = 0; i < n; i++) Corner(joint[i]);
            // 左边走到头，绕过来，右边倒着走回去
            End(z.X, z.Y, z.InX, z.InY);
            for (var i = rights - 2; i >= 0; i -= 2) Left(right[i], right[i + 1]);
            End(a.X, a.Y, -a.OutX, -a.OutY);
            Loop(left, lefts, false);
        }

        void End(double x, double y, double tx, double ty)
        {
            double nx = -ty * half, ny = tx * half;
            if (now.Cap == Cap.Round) Fan(true, x, y, nx, ny, -Math.PI);
            else if (now.Cap == Cap.Square)
            {
                Left(x + nx + tx * half, y + ny + ty * half);
                Left(x - nx + tx * half, y - ny + ty * half);
            }
        }

        void Loop(double[] p, int n, bool back)
        {
            if (squash)
                for (var i = 0; i < n; i += 2)
                {
                    double x = p[i], y = p[i + 1];
                    p[i] = now.A * x + now.C * y + now.E;
                    p[i + 1] = now.B * x + now.D * y + now.F;
                }
            double px = p[n - 2], py = p[n - 1];
            for (var i = 0; i < n; i += 2)
            {
                if (back) Edge(p[i], p[i + 1], px, py);
                else Edge(px, py, p[i], p[i + 1]);
                px = p[i];
                py = p[i + 1];
            }
        }
    }
}
