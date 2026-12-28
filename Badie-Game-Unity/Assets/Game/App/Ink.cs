using System;
using System.Collections.Generic;
using System.Globalization;
using UnityEngine;
using UnityEngine.UIElements;

namespace Badie.App
{
    /// <summary>把 SVG 的路径画到界面上：图标、小图都和网页版用同一份</summary>
    public static class Ink
    {
        /// <summary>一步：M 移、L 直线、C 三次曲线、Z 收口。全换成绝对坐标</summary>
        struct Step { public char Do; public Vector2 A, B, C; }
        static readonly Dictionary<string, Step[]> read = new();

        /// <summary>path 里的坐标 × scale + at。line 宽度是 0 就只填色</summary>
        public static void Draw(Painter2D p, string path, Vector2 at, float scale, Color? fill, Color? line = null, float width = 0, bool even = false)
        {
            if (!read.TryGetValue(path, out var steps)) read[path] = steps = Read(path);
            Vector2 To(Vector2 v) => at + v * scale;
            p.BeginPath();
            foreach (var s in steps)
            {
                if (s.Do == 'M') p.MoveTo(To(s.C));
                else if (s.Do == 'L') p.LineTo(To(s.C));
                else if (s.Do == 'C') p.BezierCurveTo(To(s.A), To(s.B), To(s.C));
                else p.ClosePath();
            }
            if (fill is { } f)
            {
                p.fillColor = f;
                p.Fill(even ? FillRule.OddEven : FillRule.NonZero);
            }
            if (width <= 0 || line is not { } l) return;
            p.strokeColor = l;
            p.lineWidth = width * scale;
            p.lineJoin = LineJoin.Round;
            p.lineCap = LineCap.Round;
            p.Stroke();
        }

        static Step[] Read(string s)
        {
            var out_ = new List<Step>();
            var i = 0;
            Vector2 now = default, first = default, last = default;
            var was = ' ';
            bool More()
            {
                while (i < s.Length && (s[i] == ' ' || s[i] == ',')) i++;
                return i < s.Length && (char.IsDigit(s[i]) || s[i] == '-' || s[i] == '.' || s[i] == '+');
            }
            float N()
            {
                More();
                var from = i;
                var dot = false;
                if (s[i] == '-' || s[i] == '+') i++;
                for (; i < s.Length; i++)
                {
                    if (s[i] == '.' && !dot) dot = true;
                    else if (!char.IsDigit(s[i])) break;
                }
                return float.Parse(s.Substring(from, i - from), CultureInfo.InvariantCulture);
            }
            // 圆弧的两个开关只占一个字，后面可以不隔开
            bool Flag()
            {
                More();
                return s[i++] == '1';
            }
            void Curve(Vector2 a, Vector2 b, Vector2 c)
            {
                out_.Add(new Step { Do = 'C', A = a, B = b, C = c });
                last = b;
                now = c;
            }
            void Line(Vector2 c)
            {
                out_.Add(new Step { Do = 'L', C = c });
                now = c;
            }
            while (true)
            {
                More();
                if (i >= s.Length) break;
                var c = s[i++];
                var rel = char.IsLower(c);
                var o = char.ToUpperInvariant(c);
                if (o == 'Z')
                {
                    out_.Add(new Step { Do = 'Z' });
                    now = first;
                    was = o;
                    continue;
                }
                var start = true;
                while (More())
                {
                    var b = rel ? now : Vector2.zero;
                    Vector2 P() => b + new Vector2(N(), N());
                    if (o == 'M' && start)
                    {
                        now = first = P();
                        out_.Add(new Step { Do = 'M', C = now });
                    }
                    else if (o == 'M' || o == 'L') Line(P());
                    else if (o == 'H') Line(new Vector2(b.x + N(), now.y));
                    else if (o == 'V') Line(new Vector2(now.x, b.y + N()));
                    else if (o == 'C')
                    {
                        var (p1, p2) = (P(), P());
                        Curve(p1, p2, P());
                    }
                    else if (o == 'S')
                    {
                        var p1 = was is 'C' or 'S' ? now * 2 - last : now;
                        var p2 = P();
                        Curve(p1, p2, P());
                    }
                    else if (o == 'Q')
                    {
                        var (from, q) = (now, P());
                        var to = P();
                        Curve(from + (q - from) * 2 / 3, to + (q - to) * 2 / 3, to);
                    }
                    else if (o == 'A')
                    {
                        var (rx, ry, turn) = (N(), N(), N());
                        var (big, way) = (Flag(), Flag());
                        Arc(rx, ry, turn, big, way, P(), now, Curve);
                    }
                    else throw new Exception("路径里有不认识的：" + c);
                    was = o;
                    start = false;
                }
            }
            return out_.ToArray();
        }

        /// <summary>SVG 的圆弧拆成几段三次曲线（规范附录里的算法）</summary>
        static void Arc(float rx, float ry, float turn, bool big, bool way, Vector2 to, Vector2 from, Action<Vector2, Vector2, Vector2> curve)
        {
            if (rx == 0 || ry == 0 || from == to)
            {
                curve(from, to, to);
                return;
            }
            var f = turn * Mathf.Deg2Rad;
            var (cos, sin) = (Mathf.Cos(f), Mathf.Sin(f));
            var h = (from - to) / 2;
            var p = new Vector2(cos * h.x + sin * h.y, -sin * h.x + cos * h.y);
            var over = p.x * p.x / (rx * rx) + p.y * p.y / (ry * ry);
            if (over > 1) (rx, ry) = (rx * Mathf.Sqrt(over), ry * Mathf.Sqrt(over));
            var down = rx * rx * p.y * p.y + ry * ry * p.x * p.x;
            var k = Mathf.Sqrt(Mathf.Max(0, (rx * rx * ry * ry - down) / down)) * (big == way ? -1 : 1);
            var c = new Vector2(k * rx * p.y / ry, -k * ry * p.x / rx);
            var mid = new Vector2(cos * c.x - sin * c.y, sin * c.x + cos * c.y) + (from + to) / 2;
            var a = Mathf.Atan2((p.y - c.y) / ry, (p.x - c.x) / rx);
            var sweep = Mathf.Atan2((-p.y - c.y) / ry, (-p.x - c.x) / rx) - a;
            if (way && sweep < 0) sweep += Mathf.PI * 2;
            if (!way && sweep > 0) sweep -= Mathf.PI * 2;
            var n = Mathf.CeilToInt(Mathf.Abs(sweep) / (Mathf.PI / 2) - 0.001f);
            var d = sweep / n;
            var t = 4f / 3 * Mathf.Tan(d / 4);
            Vector2 At(float x, float y) => mid + new Vector2(cos * rx * x - sin * ry * y, sin * rx * x + cos * ry * y);
            for (var i = 0; i < n; i++, a += d)
            {
                var (c0, s0, c1, s1) = (Mathf.Cos(a), Mathf.Sin(a), Mathf.Cos(a + d), Mathf.Sin(a + d));
                curve(At(c0 - t * s0, s0 + t * c0), At(c1 + t * s1, s1 - t * c1), i == n - 1 ? to : At(c1, s1));
            }
        }
    }
}
