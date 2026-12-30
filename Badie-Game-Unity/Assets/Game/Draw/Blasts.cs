// 杀球特效的形状：手画的轮廓，存成“离边多远”。着色器照它勾墨线、分三层颜色，从里往外烂掉的时候墨线跟着边走。
// 红、绿、蓝：外形、中间一层、最里一层各离边多远（0.5 正好在边上，往里大往外小）；透明度：烂掉的先后，小的先没。
// 做法和时间见 docs/smash-effects.md

using System;

namespace Badie.Draw
{
    /// <summary>朝右画的（跟着球的方向转）：Crash Slash Sliver Zig Petal Shard Drop Comma；Blaze、Tongue 朝上；别的不分方向</summary>
    public enum Blast { Crash, Slash, Sliver, Crater, Blaze, Tongue, Thunder, Zig, Blossom, Petal, Crystal, Shard, Splat, Drop, Nova, Star, Comma, Corona }

    public static class Blasts
    {
        public const int Size = 192, Count = 18;
        const int Fine = Size * 2;
        /// <summary>离边多远能分得清：图宽的八分之一。着色器里也是这个数</summary>
        const float Reach = 0.125f;

        /// <summary>全部画好。慢，放在后台线程里跑</summary>
        public static byte[][] All()
        {
            var all = new byte[Count][];
            for (var i = 0; i < Count; i++) all[i] = Make((Blast)i);
            return all;
        }

        public static byte[] Make(Blast kind)
        {
            var to = new byte[Size * Size * 4];
            var c = new Canvas(Fine, Fine, true) { FillStyle = "#ffffff", StrokeStyle = "#ffffff", LineJoin = Join.Round, LineCap = Cap.Round };
            c.Translate(Fine / 2.0, Fine / 2.0);
            // 画的时候一张图宽 256，四周留一圈给光晕
            c.Scale(Fine / 256.0 * 0.88, Fine / 256.0 * 0.88);
            for (var zone = 0; zone < 3; zone++)
            {
                c.Clear();
                Paint(c, kind, zone);
                Away(c.Pixels, to, zone);
            }
            Order(kind, to);
            return to;
        }

        // ———— 离边多远

        static void Away(byte[] ink, byte[] to, int zone)
        {
            const int N = Fine;
            float[] inside = new float[N * N], outside = new float[N * N];
            for (var i = 0; i < N * N; i++)
            {
                var on = ink[i * 4 + 3] > 127;
                inside[i] = on ? 1e9f : 0;
                outside[i] = on ? 0 : 1e9f;
            }
            Spread(inside);
            Spread(outside);
            for (var y = 0; y < Size; y++) for (var x = 0; x < Size; x++)
            {
                float sum = 0;
                for (var k = 0; k < 4; k++)
                {
                    var i = (y * 2 + k / 2) * N + x * 2 + k % 2;
                    sum += (float)(Math.Sqrt(inside[i]) - Math.Sqrt(outside[i]));
                }
                to[(y * Size + x) * 4 + zone] = (byte)Math.Max(0, Math.Min(255, 127.5f + sum / 4 / N / Reach * 127.5f + 0.5f));
            }
        }

        /// <summary>每一格到最近的 0 有多远（平方）：先竖后横各扫一遍抛物线的下包络</summary>
        static void Spread(float[] f)
        {
            const int N = Fine;
            var (line, far, at, edge) = (new float[N], new float[N], new int[N], new float[N + 1]);
            for (var pass = 0; pass < 2; pass++)
                for (var row = 0; row < N; row++)
                {
                    var (from, step) = pass == 0 ? (row, N) : (row * N, 1);
                    for (var q = 0; q < N; q++) line[q] = f[from + q * step];
                    var k = 0;
                    at[0] = 0;
                    edge[0] = float.NegativeInfinity;
                    edge[1] = float.PositiveInfinity;
                    for (var q = 1; q < N; q++)
                    {
                        float s;
                        while (true)
                        {
                            var p = at[k];
                            s = (line[q] + (float)q * q - line[p] - (float)p * p) / (2 * q - 2 * p);
                            if (s > edge[k] || k == 0) break;
                            k--;
                        }
                        if (s <= edge[k]) s = edge[k];
                        k++;
                        at[k] = q;
                        edge[k] = s;
                        edge[k + 1] = float.PositiveInfinity;
                    }
                    k = 0;
                    for (var q = 0; q < N; q++)
                    {
                        while (edge[k + 1] < q) k++;
                        var d = q - at[k];
                        far[q] = d * d + line[at[k]];
                    }
                    for (var q = 0; q < N; q++) f[from + q * step] = far[q];
                }
        }

        // ———— 烂掉的先后：大形状从中间空出来（球和场地先露出来），带尖的从尾巴收上去，边上咬得不齐

        static void Order(Blast kind, byte[] to)
        {
            var seed = (int)kind * 37 + 5;
            for (var y = 0; y < Size; y++) for (var x = 0; x < Size; x++)
            {
                double u = (x + 0.5) / Size * 2 - 1, v = (y + 0.5) / Size * 2 - 1;
                var way = kind switch
                {
                    Blast.Sliver or Blast.Zig or Blast.Drop or Blast.Comma or Blast.Shard or Blast.Slash => u * 0.5 + 0.5,
                    Blast.Tongue => v * 0.5 + 0.5,
                    Blast.Blaze => Math.Sqrt(u * u + (v + 0.3) * (v + 0.3)) * 0.8,
                    _ => Math.Sqrt(u * u + v * v)
                };
                var rough = Rough(u * 3.2, v * 3.2, seed) * 0.65 + Rough(u * 7.5, v * 7.5, seed + 9) * 0.35;
                to[(y * Size + x) * 4 + 3] = (byte)(255 * Math.Max(0.02, Math.Min(1, way * 0.72 + rough * 0.28)));
            }
        }
        static double Rough(double x, double y, int seed)
        {
            int ix = (int)Math.Floor(x), iy = (int)Math.Floor(y);
            double fx = x - ix, fy = y - iy;
            fx = fx * fx * (3 - 2 * fx);
            fy = fy * fy * (3 - 2 * fy);
            double At(int a, int b)
            {
                var h = unchecked((uint)(a * 374761393 + b * 668265263 + seed * 1274126177));
                h = (h ^ (h >> 13)) * 1274126177;
                return ((h ^ (h >> 16)) & 0xffff) / 65535.0;
            }
            return (At(ix, iy) * (1 - fx) + At(ix + 1, iy) * fx) * (1 - fy) + (At(ix, iy + 1) * (1 - fx) + At(ix + 1, iy + 1) * fx) * fy;
        }

        // ———— 笔

        static double Rad(double deg) => deg * Math.PI / 180;

        /// <summary>一根尖刺：两边往里凹，像毛笔甩出去的一笔</summary>
        static void Spike(Canvas c, double deg, double from, double to, double wide, double bend = 0)
        {
            double a = Rad(deg), dx = Math.Cos(a), dy = Math.Sin(a), half = wide / 2, mid = from + (to - from) * 0.42;
            c.BeginPath();
            c.MoveTo(dx * from - dy * half, dy * from + dx * half);
            c.QuadraticCurveTo(dx * mid - dy * (half * 0.5 + bend * 0.3), dy * mid + dx * (half * 0.5 + bend * 0.3), dx * to - dy * bend, dy * to + dx * bend);
            c.QuadraticCurveTo(dx * mid - dy * (-half * 0.5 + bend * 0.3), dy * mid + dx * (-half * 0.5 + bend * 0.3), dx * from + dy * half, dy * from - dx * half);
            c.Fill();
        }

        /// <summary>一条火舌：根上鼓、尖上卷</summary>
        static void Lick(Canvas c, double x, double y, double deg, double tall, double wide, double curl)
        {
            double a = Rad(deg), dx = Math.Cos(a), dy = Math.Sin(a);
            (double, double) P(double along, double side) => (x + dx * along - dy * side, y + dy * along + dx * side);
            var h = wide / 2;
            var (x0, y0) = P(0, h);
            c.BeginPath();
            c.MoveTo(x0, y0);
            void B((double x, double y) p, (double x, double y) q, (double x, double y) r) => c.BezierCurveTo(p.x, p.y, q.x, q.y, r.x, r.y);
            B(P(tall * 0.34, h * 1.5), P(tall * 0.55, h * 0.1 - curl * 0.5), P(tall, curl));
            B(P(tall * 0.72, -h * 0.5 - curl * 0.25), P(tall * 0.4, -h * 1.7 - curl * 0.2), P(0, -h));
            c.Fill();
        }

        static void Dot(Canvas c, double x, double y, double r)
        {
            c.BeginPath();
            c.Arc(x, y, r, 0, 7);
            c.Fill();
        }

        /// <summary>一弯月牙：两头尖、中间厚</summary>
        static void Moon(Canvas c, double x, double y, double r, double fat, double from, double to)
        {
            const int N = 16;
            c.BeginPath();
            for (var i = 0; i <= N; i++)
            {
                var a = Rad(from + (to - from) * i / N);
                if (i == 0) c.MoveTo(x + Math.Cos(a) * r, y + Math.Sin(a) * r);
                else c.LineTo(x + Math.Cos(a) * r, y + Math.Sin(a) * r);
            }
            for (var i = N; i >= 0; i--)
            {
                double a = Rad(from + (to - from) * i / N), thin = r - fat * Math.Sin(Math.PI * i / N);
                c.LineTo(x + Math.Cos(a) * thin, y + Math.Sin(a) * thin);
            }
            c.Fill();
        }

        /// <summary>挖一个圆洞</summary>
        static void Hole(Canvas c, double r)
        {
            c.CompositeOperation = Blend.Clear;
            Dot(c, 0, 0, r);
            c.CompositeOperation = Blend.SourceOver;
        }

        static void Points(Canvas c, params double[] xy)
        {
            c.BeginPath();
            c.MoveTo(xy[0], xy[1]);
            for (var i = 2; i < xy.Length; i += 2) c.LineTo(xy[i], xy[i + 1]);
            c.Fill();
        }

        /// <summary>五角星。soft：角磨圆多少，墨线才不会断在尖上</summary>
        static void FiveStar(Canvas c, double outer, double inner, double soft, double y = 0)
        {
            c.BeginPath();
            for (var i = 0; i < 10; i++)
            {
                double a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 == 0 ? outer : inner;
                if (i == 0) c.MoveTo(Math.Cos(a) * r, y + Math.Sin(a) * r);
                else c.LineTo(Math.Cos(a) * r, y + Math.Sin(a) * r);
            }
            c.ClosePath();
            c.Fill();
            c.LineWidth = soft;
            c.Stroke();
        }

        /// <summary>一段一段折着走的闪电，越往外越细</summary>
        static void Fork(Canvas c, double deg, double to, double wide, double zig, double grow = 1)
        {
            double a = Rad(deg), dx = Math.Cos(a), dy = Math.Sin(a);
            const int N = 4;
            double Side(int i) => i == 0 || i == N ? 0 : (i % 2 == 0 ? -zig : zig) * (0.7 + 0.3 * i / N);
            for (var i = 0; i < N; i++)
            {
                double r0 = to * i / N, r1 = to * (i + 1) / N, s0 = Side(i), s1 = Side(i + 1), w0 = wide * (1 - 0.8 * i / N) * grow / 2, w1 = i == N - 1 ? 0.5 : wide * (1 - 0.8 * (i + 1) / N) * grow / 2;
                // 拐弯的地方往前多伸一点，才是折的不是弯的
                r1 += i == N - 1 ? 0 : w1 * 0.9;
                Points(c, dx * r0 - dy * (s0 - w0), dy * r0 + dx * (s0 - w0), dx * r1 - dy * (s1 - w1), dy * r1 + dx * (s1 - w1), dx * r1 - dy * (s1 + w1), dy * r1 + dx * (s1 + w1), dx * r0 - dy * (s0 + w0), dy * r0 + dx * (s0 + w0));
            }
        }

        // ———— 十八个形状

        static readonly (double deg, double to, double wide)[] Spikes =
        {
            (0, 124, 34), (17, 96, 26), (-15, 106, 28), (36, 112, 27), (-40, 88, 26), (61, 74, 24), (-64, 97, 26), (90, 66, 24), (-95, 70, 24), (124, 56, 24), (-128, 60, 24), (158, 46, 26), (-163, 52, 26)
        };
        static readonly (double deg, double tall, double wide, double curl)[] Licks =
        {
            (-90, 132, 62, 20), (-56, 112, 48, 26), (-126, 108, 50, -20), (-22, 88, 40, 24), (-160, 84, 40, -22), (14, 54, 30, 14), (168, 50, 30, -12)
        };
        static readonly (double deg, double to, double wide, double zig)[] Forks =
        {
            (-8, 126, 44, 17), (47, 92, 36, -13), (96, 118, 42, 15), (151, 84, 34, 12), (203, 122, 42, -16), (252, 90, 36, 14), (301, 114, 42, -12)
        };
        static readonly (double deg, double r, double head, double neck)[] Arms =
        {
            (4, 104, 12, 15), (-24, 86, 9, 11), (30, 92, 10, 12), (62, 70, 8, 11), (-58, 78, 11, 13), (98, 76, 9, 11), (-96, 66, 8, 11), (138, 66, 8, 12), (-134, 74, 9, 12), (176, 62, 9, 13)
        };

        static void Paint(Canvas c, Blast kind, int zone)
        {
            // 里面两层：短一点、窄一点
            double far = zone == 0 ? 1 : zone == 1 ? 0.62 : 0.36, fat = zone == 0 ? 1 : zone == 1 ? 0.7 : 0.5;
            switch (kind)
            {
                case Blast.Crash:
                    Dot(c, 0, 0, zone == 0 ? 46 : zone == 1 ? 25 : 14);
                    foreach (var s in Spikes) Spike(c, s.deg, 12 * far, s.to * far * (zone == 1 ? 0.84 : 1), s.wide * fat * (zone == 1 ? 1.5 : 1.95));
                    break;

                case Blast.Slash:
                {
                    double l = zone == 0 ? 124 : zone == 1 ? 96 : 50, w = zone == 0 ? 27 : zone == 1 ? 11 : 4;
                    c.BeginPath();
                    c.MoveTo(-l, w * 0.3);
                    c.QuadraticCurveTo(-l * 0.1, -w * 1.1, l, -w * 0.2);
                    c.QuadraticCurveTo(l * 0.05, w * 1.1, -l, w * 0.3);
                    c.Fill();
                    break;
                }

                case Blast.Sliver:
                {
                    double l = zone == 0 ? 118 : zone == 1 ? 84 : 46, w = zone == 0 ? 30 : zone == 1 ? 17 : 8, x = zone == 0 ? 0 : zone == 1 ? 10 : 24;
                    c.BeginPath();
                    c.MoveTo(x - l, 0);
                    c.BezierCurveTo(x - l * 0.2, -w * 0.3, x + l * 0.4, -w, x + l, 0);
                    c.BezierCurveTo(x + l * 0.4, w, x - l * 0.2, w * 0.3, x - l, 0);
                    c.Fill();
                    break;
                }

                case Blast.Crater:
                    // 砸在地上：一圈往外翻的尖，中间是空的
                    if (zone == 2)
                    {
                        Dot(c, 0, 0, 55);
                        Hole(c, 50);
                        break;
                    }
                    Dot(c, 0, 0, zone == 0 ? 72 : 60);
                    for (var i = 0; i < 15; i++)
                    {
                        var tall = i % 3 == 0 ? 124 : i % 3 == 1 ? 94 : 106;
                        Spike(c, i * 24 + (i % 2) * 6, 48, zone == 0 ? tall : 54 + (tall - 54) * 0.45, zone == 0 ? 40 : 21, 9);
                    }
                    Hole(c, 46);
                    break;

                case Blast.Blaze:
                    Dot(c, 0, 44, zone == 0 ? 50 : zone == 1 ? 36 : 21);
                    foreach (var s in Licks) Lick(c, Math.Cos(Rad(s.deg)) * 14, 40 + Math.Sin(Rad(s.deg)) * 14, s.deg, s.tall * (zone == 0 ? 1 : zone == 1 ? 0.68 : 0.4), s.wide * fat, s.curl * far);
                    if (zone > 1) break;
                    // 甩出去的两朵小的
                    Lick(c, 74, -72, -62, zone == 0 ? 34 : 20, zone == 0 ? 17 : 9, 8);
                    Lick(c, -84, -62, -118, zone == 0 ? 30 : 18, zone == 0 ? 15 : 8, -8);
                    break;

                case Blast.Tongue:
                {
                    double k = zone == 0 ? 1 : zone == 1 ? 0.64 : 0.34, y = zone == 0 ? 0 : zone == 1 ? 32 : 58;
                    c.BeginPath();
                    c.MoveTo(0, y + 112 * k);
                    c.BezierCurveTo(-82 * k, y + 112 * k, -78 * k, y + 22 * k, -34 * k, y - 16 * k);
                    c.BezierCurveTo(-12 * k, y - 38 * k, -30 * k, y - 78 * k, 10 * k, y - 122 * k);
                    c.BezierCurveTo(4 * k, y - 74 * k, 34 * k, y - 62 * k, 44 * k, y - 26 * k);
                    c.QuadraticCurveTo(58 * k, y - 34 * k, 58 * k, y - 56 * k);
                    c.BezierCurveTo(92 * k, y + 6 * k, 84 * k, y + 112 * k, 0, y + 112 * k);
                    c.Fill();
                    break;
                }

                case Blast.Thunder:
                {
                    var g = zone == 0 ? 1 : zone == 1 ? 0.6 : 0.26;
                    foreach (var f in Forks) Fork(c, f.deg, f.to * (zone == 0 ? 1 : zone == 1 ? 0.94 : 0.8), f.wide, f.zig, g);
                    for (var i = 0; i < 9; i++) Spike(c, i * 40 + 12, 8, zone == 0 ? 46 : zone == 1 ? 34 : 19, 26 * g + 4);
                    break;
                }

                case Blast.Zig:
                {
                    var k = zone == 0 ? 1 : zone == 1 ? 0.7 : 0.36;
                    double[] p = { -120, 8, -8, -44, -18, -8, 52, -30, 34, 2, 120, -8, 2, 46, 16, 12, -52, 32, -34, 2 };
                    for (var i = 0; i < p.Length; i++) p[i] *= i % 2 == 0 ? (zone == 0 ? 1 : zone == 1 ? 0.8 : 0.5) : k;
                    Points(c, p);
                    break;
                }

                case Blast.Blossom:
                    for (var i = 0; i < 5; i++)
                    {
                        c.Save();
                        c.Rotate(Rad(-90 + i * 72));
                        if (zone < 2)
                        {
                            double k = zone == 0 ? 1 : 0.74, w = zone == 0 ? 1 : 0.62, x = zone == 0 ? 0 : 7;
                            c.BeginPath();
                            c.MoveTo(x + 6 * k, 0);
                            c.BezierCurveTo(x + 28 * k, -34 * w, x + 66 * k, -62 * w, x + 104 * k, -36 * w);
                            c.QuadraticCurveTo(x + 122 * k, -22 * w, x + 122 * k, -12 * w);
                            c.LineTo(x + 98 * k, 0);
                            c.LineTo(x + 122 * k, 12 * w);
                            c.QuadraticCurveTo(x + 122 * k, 22 * w, x + 104 * k, 36 * w);
                            c.BezierCurveTo(x + 66 * k, 62 * w, x + 28 * k, 34 * w, x + 6 * k, 0);
                            c.Fill();
                        }
                        else
                        {
                            Points(c, 4, -2.5, 46, -2, 46, 2, 4, 2.5);
                            Dot(c, 50, 0, 6);
                        }
                        c.Restore();
                    }
                    if (zone == 2) Dot(c, 0, 0, 11);
                    break;

                case Blast.Petal:
                    if (zone == 2)
                    {
                        Spike(c, 0, -70, 44, 13);
                        break;
                    }
                    else
                    {
                        double k = zone == 0 ? 1 : 0.68, x = zone == 0 ? 0 : 4;
                        c.BeginPath();
                        c.MoveTo(x - 118 * k, 0);
                        c.BezierCurveTo(x - 58 * k, -84 * k, x + 44 * k, -92 * k, x + 98 * k, -44 * k);
                        c.QuadraticCurveTo(x + 116 * k, -26 * k, x + 118 * k, -14 * k);
                        c.LineTo(x + 80 * k, 0);
                        c.LineTo(x + 118 * k, 16 * k);
                        c.QuadraticCurveTo(x + 112 * k, 40 * k, x + 88 * k, 52 * k);
                        c.BezierCurveTo(x + 30 * k, 86 * k, x - 62 * k, 66 * k, x - 118 * k, 0);
                        c.Fill();
                    }
                    break;

                case Blast.Crystal:
                    for (var i = 0; i < 6; i++)
                    {
                        c.Save();
                        c.Rotate(Rad(-90 + i * 60));
                        double l = i % 2 == 0 ? 124 : 104, s = l / 124;
                        if (zone == 0)
                        {
                            Points(c, 0, -15, 62 * s, -19, l, 0, 62 * s, 19, 0, 15);
                            Points(c, 42 * s, 0, 66 * s, -48, 82 * s, -40, 74 * s, 0);
                            Points(c, 74 * s, 0, 82 * s, 40, 66 * s, 48, 42 * s, 0);
                        }
                        // 只亮一半的面，才像切出来的
                        else if (zone == 1)
                        {
                            Points(c, 6, 0, 10, -11, 62 * s, -14, l * 0.92, 0);
                            Points(c, 64 * s, 4, 76 * s, 34, 68 * s, 40, 54 * s, 8);
                        }
                        else Points(c, 20, -3, 60 * s, -9, 84 * s, -3, 60 * s, -3);
                        c.Restore();
                    }
                    if (zone == 0) Dot(c, 0, 0, 27);
                    break;

                case Blast.Shard:
                    if (zone == 0) Points(c, -122, 4, -36, -42, 58, -33, 122, 0, 40, 38, -52, 30);
                    else if (zone == 1) Points(c, -100, 1, -32, -34, 54, -26, 104, -2, 16, -3);
                    else Points(c, -34, -26, 44, -20, 26, -13, -40, -17);
                    break;

                case Blast.Splat:
                    if (zone == 0)
                    {
                        Dot(c, 0, 0, 46);
                        Dot(c, 22, -18, 32);
                        Dot(c, 20, 20, 32);
                        Dot(c, -26, 12, 32);
                        Dot(c, -18, -24, 30);
                        foreach (var a in Arms)
                        {
                            double r = Rad(a.deg), dx = Math.Cos(r), dy = Math.Sin(r), n = a.neck / 2;
                            c.BeginPath();
                            c.MoveTo(dx * 30 - dy * n * 2.4, dy * 30 + dx * n * 2.4);
                            c.QuadraticCurveTo(dx * a.r * 0.7 - dy * n * 0.5, dy * a.r * 0.7 + dx * n * 0.5, dx * a.r - dy * a.head * 0.8, dy * a.r + dx * a.head * 0.8);
                            c.LineTo(dx * a.r + dy * a.head * 0.8, dy * a.r - dx * a.head * 0.8);
                            c.QuadraticCurveTo(dx * a.r * 0.7 + dy * n * 0.5, dy * a.r * 0.7 - dx * n * 0.5, dx * 30 + dy * n * 2.4, dy * 30 - dx * n * 2.4);
                            c.Fill();
                            Dot(c, dx * a.r, dy * a.r, a.head);
                        }
                        Dot(c, 112, -40, 7);
                        Dot(c, 106, 62, 9);
                        Dot(c, -4, 112, 7);
                        Dot(c, -92, -84, 6);
                        Dot(c, 34, -110, 8);
                    }
                    else if (zone == 1)
                    {
                        // 墨面上的反光：弯的，靠左上
                        Moon(c, 0, 0, 47, 12, 168, 296);
                        Moon(c, 26, 22, 22, 6, -20, 80);
                        Moon(c, 104, 7, 8, 3, 170, 300);
                        Moon(c, 80, 46, 7, 3, 170, 300);
                    }
                    else
                    {
                        Dot(c, 30, -30, 7);
                        Dot(c, 43, -20, 4);
                        Dot(c, 104, 3, 4);
                    }
                    break;

                case Blast.Drop:
                    if (zone == 0)
                    {
                        c.BeginPath();
                        c.MoveTo(-120, 0);
                        c.BezierCurveTo(-46, -8, 0, -52, 58, -54);
                        c.Arc(62, 0, 54, -Math.PI / 2, Math.PI / 2);
                        c.BezierCurveTo(0, 52, -46, 8, -120, 0);
                        c.Fill();
                    }
                    else if (zone == 1) Moon(c, 60, 0, 38, 11, -60, 75);
                    else Moon(c, 58, 0, 36, 8, 200, 262);
                    break;

                case Blast.Nova:
                {
                    var k = zone == 0 ? 1 : zone == 1 ? 0.66 : 0.32;
                    FiveStar(c, 92 * k, 46 * k, zone == 0 ? 10 : 6);
                    if (zone > 1) break;
                    // 星星外面一圈短线，漫画里“啪”的那种
                    for (var i = 0; i < 5; i++) Spike(c, -54 + i * 72, zone == 0 ? 122 : 114, zone == 0 ? 62 : 80, zone == 0 ? 25 : 11);
                    break;
                }

                case Blast.Star:
                    if (zone < 2) FiveStar(c, zone == 0 ? 112 : 70, zone == 0 ? 58 : 36, zone == 0 ? 10 : 6, 4);
                    else
                    {
                        Dot(c, -22, -16, 9);
                        Dot(c, -8, -38, 6);
                    }
                    break;

                case Blast.Comma:
                {
                    var k = zone == 0 ? 1 : zone == 1 ? 0.6 : 0.28;
                    c.BeginPath();
                    c.MoveTo(-118 * (0.4 + 0.6 * k), 34 * k);
                    c.QuadraticCurveTo(-6, -46 * k - 6, 92, -30 * k);
                    c.QuadraticCurveTo(128, -14 * k, 96, 12 * k);
                    c.QuadraticCurveTo(-2, 4 * k - 6, -118 * (0.4 + 0.6 * k), 34 * k);
                    c.Fill();
                    break;
                }

                case Blast.Corona:
                    if (zone == 2)
                    {
                        Dot(c, 0, 0, 57);
                        Hole(c, 50);
                        break;
                    }
                    Dot(c, 0, 0, zone == 0 ? 66 : 59);
                    for (var i = 0; i < 11; i++)
                    {
                        double deg = i * 360 / 11.0, r = Rad(deg), tall = i % 2 == 0 ? 66 : 48;
                        Lick(c, Math.Cos(r) * 52, Math.Sin(r) * 52, deg, tall * (zone == 0 ? 1 : 0.58), zone == 0 ? 34 : 20, zone == 0 ? 26 : 13);
                    }
                    Hole(c, 46);
                    break;
            }
        }
    }
}
