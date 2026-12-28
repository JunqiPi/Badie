// 光栅器：把一圈圈直线变成每个像素盖住了几分。
//
// 一行一行走。一行里碰到线头、交叉就再切成更薄的几条，每一条里线的左右次序不变，
// 从“外面”到“里面”的那几根线算梯形面积，记成差值，最后从左往右加起来就是盖住的面积

using System;

namespace Badie.Draw
{
    public sealed partial class Canvas
    {
        struct Side
        {
            public double X0, Y0, X1, Y1, Slope;
            public int Way, Next;
        }

        Side[] side = new Side[1024];
        int sides;
        /// <summary>每一行从哪根线开始（下标加一，0 是没有）</summary>
        readonly int[] first;
        // 这一次画的范围；线碰到的行和列
        Box area;
        int top, bottom;
        double minX, maxX;

        int[] live = new int[64];
        double[] headX = new double[64], tailX = new double[64], cuts = new double[128];
        int[] way = new int[64];

        /// <summary>一行里盖住面积的差值，和哪几格不是零</summary>
        readonly float[] sum;
        readonly ulong[] touched;
        readonly byte[] cover;

        bool Start(in Box box)
        {
            area = box;
            sides = 0;
            top = Height;
            bottom = 0;
            minX = double.MaxValue;
            maxX = double.MinValue;
            return !box.Empty;
        }

        void Edge(double x0, double y0, double x1, double y1)
        {
            if (y0 == y1) return;
            var down = 1;
            if (y0 > y1)
            {
                down = -1;
                (x0, y0, x1, y1) = (x1, y1, x0, y0);
            }
            minX = Math.Min(minX, Math.Min(x0, x1));
            maxX = Math.Max(maxX, Math.Max(x0, x1));
            if (!(y1 > area.Y0) || !(y0 < area.Y1)) return;
            if (sides == side.Length) Array.Resize(ref side, sides * 2);
            ref var s = ref side[sides++];
            s.X0 = x0;
            s.Y0 = y0;
            s.X1 = x1;
            s.Y1 = y1;
            s.Slope = (x1 - x0) / (y1 - y0);
            s.Way = down;
            var from = y0 <= area.Y0 ? area.Y0 : (int)y0;
            s.Next = first[from];
            first[from] = sides;
            if (from < top) top = from;
            var to = y1 >= area.Y1 ? area.Y1 : (int)Math.Ceiling(y1);
            if (to > bottom) bottom = to;
        }

        static double At(in Side s, double y) => y <= s.Y0 ? s.X0 : y >= s.Y1 ? s.X1 : s.X0 + (y - s.Y0) * s.Slope;

        void Sweep()
        {
            if (sides == 0)
            {
                area = default;
                return;
            }
            var limit = area;
            area = new Box((int)Math.Floor(Math.Max(minX, limit.X0)), top, (int)Math.Ceiling(Math.Min(maxX, limit.X1)), bottom);
            if (area.Empty)
            {
                Array.Clear(first, top, bottom - top);
                return;
            }
            if (masking)
            {
                var to = masks[now.Clip + 1];
                for (var y = area.Y0; y < area.Y1; y++) Array.Clear(to, y * Width + area.X0, area.Width);
            }
            else
            {
                painted = painted.Or(area);
                dirty = dirty.Or(area);
            }
            var n = 0;
            for (var y = top; y < bottom; y++)
            {
                for (var e = first[y]; e != 0; e = side[e - 1].Next)
                {
                    if (n == live.Length)
                    {
                        Array.Resize(ref live, n * 2);
                        Array.Resize(ref headX, n * 2);
                        Array.Resize(ref tailX, n * 2);
                        Array.Resize(ref way, n * 2);
                        Array.Resize(ref cuts, n * 4);
                    }
                    live[n++] = e - 1;
                }
                first[y] = 0;
                if (n == 0) continue;
                Slice(y, n);
                Flush(y);
                var k = 0;
                for (var i = 0; i < n; i++)
                    if (side[live[i]].Y1 > y + 1) live[k++] = live[i];
                n = k;
            }
        }

        void Slice(int y, int n)
        {
            double a = y, b = y + 1;
            var whole = true;
            for (var i = 0; i < n; i++)
            {
                ref var s = ref side[live[i]];
                if (s.Y0 <= a && s.Y1 >= b) continue;
                whole = false;
                break;
            }
            if (whole)
            {
                // 多数行走这里。次序留在 live 里，下一行差不多是排好的
                for (var i = 0; i < n; i++)
                {
                    var e = live[i];
                    ref var s = ref side[e];
                    double x0 = At(s, a), x1 = At(s, b);
                    var j = i;
                    for (; j > 0 && (headX[j - 1] > x0 || headX[j - 1] == x0 && tailX[j - 1] > x1); j--)
                    {
                        headX[j] = headX[j - 1];
                        tailX[j] = tailX[j - 1];
                        way[j] = way[j - 1];
                        live[j] = live[j - 1];
                    }
                    headX[j] = x0;
                    tailX[j] = x1;
                    way[j] = s.Way;
                    live[j] = e;
                }
                Strip(1, n);
                return;
            }
            var c = 0;
            cuts[c++] = a;
            cuts[c++] = b;
            for (var i = 0; i < n; i++)
            {
                ref var s = ref side[live[i]];
                if (s.Y0 > a && s.Y0 < b) c = Cut(c, s.Y0);
                if (s.Y1 > a && s.Y1 < b) c = Cut(c, s.Y1);
            }
            for (var k = 1; k < c; k++)
            {
                double from = cuts[k - 1], to = cuts[k];
                if (to - from < 1e-10) continue;
                var m = 0;
                for (var i = 0; i < n; i++)
                {
                    ref var s = ref side[live[i]];
                    if (s.Y0 > from || s.Y1 < to) continue;
                    double x0 = At(s, from), x1 = At(s, to);
                    var j = m++;
                    for (; j > 0 && (headX[j - 1] > x0 || headX[j - 1] == x0 && tailX[j - 1] > x1); j--)
                    {
                        headX[j] = headX[j - 1];
                        tailX[j] = tailX[j - 1];
                        way[j] = way[j - 1];
                    }
                    headX[j] = x0;
                    tailX[j] = x1;
                    way[j] = s.Way;
                }
                Strip(to - from, m);
            }
        }

        int Cut(int c, double y)
        {
            var j = c;
            for (; cuts[j - 1] >= y; j--)
                if (cuts[j - 1] == y) return c;
            Array.Copy(cuts, j, cuts, j + 1, c - j);
            cuts[j] = y;
            return c + 1;
        }

        /// <summary>一条薄片：里面没有线头。有交叉就在最早的交叉那里再切一刀</summary>
        void Strip(double tall, int n)
        {
            for (var guard = 0; guard < 200; guard++)
            {
                var cross = 1.0;
                var where = -1;
                for (var i = 1; i < n; i++)
                {
                    var over = tailX[i - 1] - tailX[i];
                    if (over <= 1e-4) continue;
                    var gap = headX[i] - headX[i - 1];
                    var t = gap / (gap + over);
                    if (t >= cross) continue;
                    cross = t;
                    where = i;
                }
                if (where < 0) break;
                if (cross > 1e-7)
                {
                    Emit(tall * cross, n, cross);
                    for (var i = 0; i < n; i++) headX[i] += (tailX[i] - headX[i]) * cross;
                    tall *= 1 - cross;
                }
                // 过了交叉点，这两根换个位置
                (headX[where - 1], headX[where]) = (headX[where], headX[where - 1]);
                (tailX[where - 1], tailX[where]) = (tailX[where], tailX[where - 1]);
                (way[where - 1], way[where]) = (way[where], way[where - 1]);
            }
            Emit(tall, n, 1);
        }

        void Emit(double tall, int n, double part)
        {
            var wind = 0;
            for (var i = 0; i < n; i++)
            {
                var before = wind;
                wind += way[i];
                if (before != 0 && wind != 0) continue;
                var x = headX[i];
                Slab(x, part == 1 ? tailX[i] : x + (tailX[i] - x) * part, before == 0 ? tall : -tall);
            }
        }

        /// <summary>一根线右边那一大片，高 d：每格盖住多少，记成和左边一格的差</summary>
        void Slab(double a, double b, double d)
        {
            if (a > b) (a, b) = (b, a);
            if (a >= Width) return;
            if (a < 0)
            {
                if (b <= 0)
                {
                    sum[0] += (float)d;
                    touched[0] |= 1;
                    return;
                }
                var f = -a / (b - a);
                sum[0] += (float)(d * f);
                touched[0] |= 1;
                d *= 1 - f;
                a = 0;
            }
            if (b > Width)
            {
                d *= (Width - a) / (b - a);
                b = Width;
            }
            int i = (int)a, j = (int)b;
            if (b <= i + 1)
            {
                var m = (float)((a + b) / 2 - i);
                var f = (float)d;
                sum[i] += f * (1 - m);
                sum[i + 1] += f * m;
                touched[i >> 6] |= 1UL << (i & 63);
                i++;
                touched[i >> 6] |= 1UL << (i & 63);
                return;
            }
            var per = d / (b - a);
            var head = i + 1 - a;
            var last = per * head * head / 2;
            sum[i] += (float)last;
            var next = i + 1;
            if (next < j)
            {
                var c = per * (head + 0.5);
                sum[next] += (float)(c - last);
                last = c;
                for (next++; next < j; next++)
                {
                    sum[next] += (float)per;
                    last += per;
                }
            }
            // next == j：线的右头落在这一格
            var tail = b - j;
            var end = d - per * tail * tail / 2;
            // 右头正好在格子边上，这一格整个在线的右边
            sum[j] += (float)(end - last);
            sum[j + 1] += (float)(d - end);
            for (var k = i; k <= j + 1; k++) touched[k >> 6] |= 1UL << (k & 63);
        }

        static readonly byte[] Bits = Lowest();
        static byte[] Lowest()
        {
            var t = new byte[64];
            for (var i = 0; i < 64; i++) t[(0x03f79d71b4cb0a89UL << i) >> 58] = (byte)i;
            return t;
        }

        /// <summary>最低的那个 1 在第几位</summary>
        static int Low(ulong v) => Bits[((v & (~v + 1)) * 0x03f79d71b4cb0a89UL) >> 58];

        /// <summary>把差值加起来，一段一段交给上色</summary>
        void Flush(int y)
        {
            var total = 0f;
            var at = 0;
            var level = 0;
            for (var w = 0; w < touched.Length; w++)
            {
                var bits = touched[w];
                if (bits == 0) continue;
                touched[w] = 0;
                while (bits != 0)
                {
                    var from = Low(bits);
                    var rest = ~(bits >> from);
                    var to = rest == 0 ? 64 : from + Low(rest);
                    if (to > 64) to = 64;
                    bits = to >= 64 ? 0 : bits & (ulong.MaxValue << to);
                    from += w << 6;
                    to += w << 6;
                    if (level > 0 && from > at) Even(y, at, Math.Min(from, Width), level);
                    for (var x = from; x < to; x++)
                    {
                        total += sum[x];
                        sum[x] = 0;
                        var v = (int)(total * 255 + 0.5f);
                        level = v < 0 ? 0 : v > 255 ? 255 : v;
                        cover[x] = (byte)level;
                    }
                    Mixed(y, from, Math.Min(to, Width));
                    at = to;
                }
            }
            if (level > 0 && at < Width) Even(y, at, Width, level);
        }
    }
}
