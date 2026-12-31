using System;
using System.Collections.Generic;
using Badie.Rules;
using UnityEngine;

namespace Badie.Scene
{
    /// <summary>
    /// 普通场地的房子：学校体育馆、绿色球馆、社区活动中心、红色训练馆。墙、天花、窗、器材都在这里用方块、圆柱、平面图形搭出来。
    /// 尺寸是米，x 是场地左右，z 是场地前后，玩家在 -z 那头。四面墙只有朝里的一面看得见，镜头可以退到墙外面
    /// </summary>
    public sealed class Room : IDisposable
    {
        public readonly GameObject Root;
        readonly List<UnityEngine.Object> own = new();

        /// <summary>攒三角形的地方。Smooth：法线往角上摊开，给墨线用</summary>
        sealed class Bag
        {
            readonly List<Vector3> at = new(), way = new();
            readonly List<Color32> tint = new();
            readonly List<Vector2> note = new();
            readonly List<int> tri = new();

            public void Face(Vector3 n, Color32 c, Vector2 u, Vector3[] p, Func<Vector3, Vector3> smooth = null, bool soft = false)
            {
                var k = at.Count;
                for (var i = 0; i < p.Length; i++)
                {
                    var v = p[i];
                    at.Add(v);
                    way.Add(smooth?.Invoke(v) ?? n);
                    tint.Add(c);
                    note.Add(soft ? new Vector2(i is 0 or 3 ? -1 : 1, i < 2 ? -1 : 1) : u);
                }
                for (var i = 2; i < p.Length; i++)
                {
                    var front = Vector3.Dot(Vector3.Cross(p[i - 1] - p[0], p[i] - p[0]), n) > 0;
                    tri.AddRange(front ? new[] { k, k + i - 1, k + i } : new[] { k, k + i, k + i - 1 });
                }
            }

            public Mesh Done(string name)
            {
                var m = new Mesh { name = name, indexFormat = UnityEngine.Rendering.IndexFormat.UInt32 };
                m.SetVertices(at);
                m.SetNormals(way);
                m.SetColors(tint);
                m.SetUVs(0, note);
                m.SetTriangles(tri, 0);
                return m;
            }
        }

        readonly Bag solid = new(), lines = new(), shade = new(), beams = new();
        readonly float w, d, h;

        static Color32 Tint(string hex)
        {
            ColorUtility.TryParseHtmlString(hex, out var c);
            return c;
        }

        // ———— 零件

        /// <summary>方块：at 是底面中心。glow 自己发多少光，ink 墨线几个像素粗（0 不勾）</summary>
        void Box(float x, float y, float z, float sx, float sy, float sz, string color, float ink = 0, float glow = 0, float turn = 0)
        {
            var mid = new Vector3(x, y + sy / 2, z);
            var half = new Vector3(sx, sy, sz) / 2;
            var q = Quaternion.Euler(0, turn, 0);
            foreach (var n in new[] { Vector3.up, Vector3.down, Vector3.left, Vector3.right, Vector3.forward, Vector3.back })
            {
                var a = new Vector3(Mathf.Abs(n.y) + Mathf.Abs(n.z), Mathf.Abs(n.x), 0);
                var b = new Vector3(0, Mathf.Abs(n.z), Mathf.Abs(n.x) + Mathf.Abs(n.y));
                Vector3 At(float i, float j) => mid + q * Vector3.Scale(n + a * i + b * j, half);
                var p = new[] { At(-1, -1), At(1, -1), At(1, 1), At(-1, 1) };
                solid.Face(q * n, Tint(color), new Vector2(glow, 0), p);
                if (ink > 0) lines.Face(q * n, Tint(color), new Vector2(0, ink), p, v => (v - mid).normalized);
            }
        }

        /// <summary>圆柱：从 a 到 b，两头半径 r、s</summary>
        void Rod(Vector3 a, Vector3 b, float r, string color, float ink = 0, float glow = 0, float s = -1, int sides = 12)
        {
            if (s < 0) s = r;
            var up = (b - a).normalized;
            var side = Vector3.Cross(up, Mathf.Abs(up.y) > 0.9f ? Vector3.right : Vector3.up).normalized;
            var on = Vector3.Cross(up, side);
            Vector3 Out(int i) => side * Mathf.Cos(i * 2 * Mathf.PI / sides) + on * Mathf.Sin(i * 2 * Mathf.PI / sides);
            Vector3[] top = new Vector3[sides], foot = new Vector3[sides];
            for (var i = 0; i < sides; i++)
            {
                (foot[i], top[i]) = (a + Out(i) * r, b + Out(i) * s);
                var p = new[] { a + Out(i) * r, a + Out(i + 1) * r, b + Out(i + 1) * s, b + Out(i) * s };
                var n = (Out(i) + Out(i + 1)).normalized;
                solid.Face(n, Tint(color), new Vector2(glow, 0), p);
                if (ink > 0) lines.Face(n, Tint(color), new Vector2(0, ink), p, v => (v - (a + b) / 2).normalized);
            }
            solid.Face(up, Tint(color), new Vector2(glow, 0), top);
            solid.Face(-up, Tint(color), new Vector2(glow, 0), foot);
            if (ink > 0)
            {
                lines.Face(up, Tint(color), new Vector2(0, ink), top, v => (v - (a + b) / 2).normalized);
                lines.Face(-up, Tint(color), new Vector2(0, ink), foot, v => (v - (a + b) / 2).normalized);
            }
        }

        /// <summary>墙上的一块平面图形。side：0 对面那头的墙、1 右墙、2 自己这头、3 左墙；u 沿墙往右、v 高度；off 离墙多远</summary>
        void Flat(int side, string color, float off, float glow, bool wall, params (float U, float V)[] shape)
        {
            var (n, p) = (Normal(side), new Vector3[shape.Length]);
            for (var i = 0; i < p.Length; i++) p[i] = On(side, shape[i].U, shape[i].V, off);
            solid.Face(n, Tint(color), new Vector2(glow, wall ? 1 : 0), p);
        }
        static Vector3 Normal(int side) => side switch { 0 => Vector3.back, 1 => Vector3.left, 2 => Vector3.forward, _ => Vector3.right };
        Vector3 On(int side, float u, float v, float off) => side switch
        {
            0 => new Vector3(u, v, d - off), 1 => new Vector3(w - off, v, -u), 2 => new Vector3(-u, v, -d + off), _ => new Vector3(-w + off, v, u),
        };
        float Long(int side) => side % 2 == 0 ? w : d;
        void Panel(int side, float u0, float v0, float u1, float v1, string color, float off = 0, float glow = 0, bool wall = true) => Flat(side, color, off, glow, wall, (u0, v0), (u1, v0), (u1, v1), (u0, v1));
        void Disc(int side, float u, float v, float r, string color, float off, float glow = 0, float squash = 1)
        {
            var p = new (float, float)[28];
            for (var i = 0; i < p.Length; i++) p[i] = (u + Mathf.Cos(i * 2 * Mathf.PI / p.Length) * r, v + Mathf.Sin(i * 2 * Mathf.PI / p.Length) * r * squash);
            Flat(side, color, off, glow, false, p);
        }
        /// <summary>地上的影子：中间最深，往边上化开</summary>
        void Dark(float x, float z, float sx, float sz, float deep = 0.45f) =>
            shade.Face(Vector3.up, new Color(deep, deep, deep), default, new[] { new Vector3(x - sx / 2, 0.006f, z - sz / 2), new Vector3(x + sx / 2, 0.006f, z - sz / 2), new Vector3(x + sx / 2, 0.006f, z + sz / 2), new Vector3(x - sx / 2, 0.006f, z + sz / 2) }, null, true);

        // ———— 家具

        void Walls(string low, string stripe, string high, float cut, string roof)
        {
            for (var s = 0; s < 4; s++)
            {
                var l = Long(s);
                Panel(s, -l, 0, l, cut, low);
                Panel(s, -l, cut, l, cut + 0.14f, stripe);
                Panel(s, -l, cut + 0.14f, l, h, high);
                Panel(s, -l, 0, l, 0.16f, "#17111f", 0.012f);
            }
            solid.Face(Vector3.down, Tint(roof), default, new[] { new Vector3(-w, h, -d), new Vector3(w, h, -d), new Vector3(w, h, d), new Vector3(-w, h, d) });
            // 墙根一圈压暗
            Dark(-w, 0, 1.6f, 2 * d + 1, 0.4f);
            Dark(w, 0, 1.6f, 2 * d + 1, 0.4f);
            Dark(0, d, 2 * w + 1, 1.6f, 0.4f);
            Dark(0, -d, 2 * w + 1, 1.6f, 0.4f);
        }

        /// <summary>高窗：外框、天、云、窗棂</summary>
        void Window(int side, float u, float v, float wide, float tall, int cols, int rows, string frame, string sky, string cloud, float seed)
        {
            Panel(side, u - wide / 2 - 0.16f, v - 0.16f, u + wide / 2 + 0.16f, v + tall + 0.16f, "#17111f", 0.02f, 0, false);
            Panel(side, u - wide / 2 - 0.1f, v - 0.1f, u + wide / 2 + 0.1f, v + tall + 0.1f, frame, 0.03f, 0.95f, false);
            Panel(side, u - wide / 2, v, u + wide / 2, v + tall, sky, 0.04f, 1, false);
            // 云：几个圆叠在一起，不出窗框
            for (var i = 0; i < 4; i++)
            {
                var r = tall * (0.15f + 0.07f * Mathf.Abs(Mathf.Sin(seed + i * 2.1f)));
                Disc(side, u + (i - 1.5f) * wide * 0.17f + Mathf.Sin(seed) * wide * 0.1f, v + tall * (0.3f + 0.12f * Mathf.Sin(seed * 1.7f)) + r * 0.3f, r, cloud, 0.05f, 1, 0.8f);
            }
            for (var i = 1; i < cols; i++) Bar(u - wide / 2 + wide * i / cols - 0.03f, v, u - wide / 2 + wide * i / cols + 0.03f, v + tall);
            for (var i = 1; i < rows; i++) Bar(u - wide / 2, v + tall * i / rows - 0.03f, u + wide / 2, v + tall * i / rows + 0.03f);
            void Bar(float a, float b, float c, float e) => Panel(side, a, b, c, e, frame, 0.06f, 0.95f, false);
        }

        /// <summary>双开门，门上一条玻璃、一根推杠</summary>
        void Door(int side, float u, string color, string glass)
        {
            Panel(side, u - 1.12f, 0, u + 1.12f, 2.42f, "#17111f", 0.02f, 0, false);
            foreach (var s in new[] { -1, 1 })
            {
                Panel(side, u + s * 0.53f - 0.5f, 0.05f, u + s * 0.53f + 0.5f, 2.34f, color, 0.03f, 0, false);
                Panel(side, u + s * 0.4f - 0.13f, 1.2f, u + s * 0.4f + 0.13f, 2.1f, "#17111f", 0.035f, 0, false);
                Panel(side, u + s * 0.4f - 0.1f, 1.23f, u + s * 0.4f + 0.1f, 2.07f, glass, 0.04f, 0.9f, false);
                Panel(side, u + s * 0.53f - 0.42f, 0.98f, u + s * 0.53f + 0.42f, 1.06f, "#e9e4f2", 0.05f, 0, false);
            }
        }

        /// <summary>屋梁和灯：每隔 step 米一道梁，灯吊在场地两边</summary>
        void Lamps(string beam, string lamp, float x, float step, float low, bool round)
        {
            for (var z = -d + step / 2; z < d; z += step)
            {
                Box(0, h - 0.55f, z, 2 * w, 0.16f, 0.16f, beam);
                Box(0, h - 0.14f, z, 2 * w, 0.14f, 0.2f, beam);
                for (var i = -w; i < w; i += 1.2f) Rod(new Vector3(i, h - 0.5f, z), new Vector3(i + 0.6f, h - 0.1f, z), 0.035f, beam, 0, 0, -1, 4);
                foreach (var s in new[] { -1, 1 })
                {
                    if (round)
                    {
                        Rod(new Vector3(s * x, h - 0.5f, z), new Vector3(s * x, low + 0.35f, z), 0.02f, "#17111f", 0, 0, -1, 4);
                        Rod(new Vector3(s * x, low, z), new Vector3(s * x, low + 0.36f, z), 0.42f, "#3a3346", 2.2f, 0, 0.14f, 14);
                        Rod(new Vector3(s * x, low - 0.03f, z), new Vector3(s * x, low, z), 0.36f, lamp, 0, 1.15f, -1, 14);
                    }
                    else
                    {
                        Box(s * x, low + 0.05f, z, 0.34f, 0.1f, step * 0.72f, "#3a3346", 2.2f);
                        Box(s * x, low, z, 0.26f, 0.06f, step * 0.7f, lamp, 0, 1.15f);
                    }
                }
            }
        }

        /// <summary>长凳</summary>
        void Seat(float x, float z, float length, bool across, string top, string leg)
        {
            var (sx, sz) = across ? (length, 0.36f) : (0.36f, length);
            Box(x, 0.42f, z, sx, 0.07f, sz, top, 3);
            foreach (var s in new[] { -0.4f, 0.4f }) Box(x + (across ? s * length : 0), 0, z + (across ? 0 : s * length), across ? 0.08f : 0.3f, 0.42f, across ? 0.3f : 0.08f, leg, 2.4f);
            Dark(x, z, sx + 0.5f, sz + 0.5f);
        }

        /// <summary>球包：两头圆的一条，上面一道拉链、一根提手</summary>
        void Pack(float x, float z, float turn, string color, string trim, float up = 0)
        {
            Box(x, up, z, 0.78f, 0.3f, 0.3f, color, 3, 0, turn);
            Box(x, up + 0.3f, z, 0.7f, 0.05f, 0.2f, color, 0, 0, turn);
            Box(x, up + 0.35f, z, 0.6f, 0.012f, 0.03f, trim, 0, 0, turn);
            Box(x, up + 0.1f, z, 0.8f, 0.07f, 0.32f, trim, 0, 0, turn);
            if (up == 0) Dark(x, z, 1.2f, 0.8f);
        }

        /// <summary>一筐球：框、一堆白的球头朝外</summary>
        void Basket(float x, float z, string color)
        {
            Box(x, 0.5f, z, 0.62f, 0.34f, 0.42f, color, 3);
            foreach (var (a, b) in new[] { (-1, -1), (1, -1), (-1, 1), (1, 1) }) Rod(new Vector3(x + a * 0.26f, 0, z + b * 0.16f), new Vector3(x + a * 0.26f, 0.5f, z + b * 0.16f), 0.022f, "#17111f", 0, 0, -1, 6);
            for (var i = 0; i < 11; i++)
            {
                var p = new Vector3(x - 0.24f + i % 4 * 0.155f + (i / 4 % 2) * 0.05f, 0.82f + 0.03f * (i % 3), z - 0.12f + i / 4 * 0.12f);
                Rod(p, p + new Vector3(0.02f * (i % 3 - 1), 0.1f, 0.02f), 0.035f, "#fdfaf2", 1.4f, 0, 0.055f, 8);
            }
            Dark(x, z, 1.1f, 0.9f);
        }

        /// <summary>篮球架：挂在两头墙上</summary>
        void Hoop(int side, float v)
        {
            var out_ = -Normal(side) * -1.1f;
            Vector3 P(float u, float y, float off) => On(side, u, y, off);
            foreach (var u in new[] { -0.5f, 0.5f }) Rod(P(u, v + 0.3f, 0), P(u * 0.7f, v + 0.4f, 1.1f), 0.045f, "#5b5468", 2);
            var n = Normal(side);
            var mid = P(0, v, 1.12f);
            Box(mid.x, mid.y - 0.05f, mid.z, 1.8f, 1.05f, 0.06f, "#fbf7ff", 3.4f);
            void Mark(float a, float b, float c, float e, string color) => Flat(side, color, 1.16f, 0, false, (a, v + b), (c, v + b), (c, v + e), (a, v + e));
            foreach (var (a, b, c, e) in new[] { (-0.3f, 0.12f, 0.3f, 0.17f), (-0.3f, 0.52f, 0.3f, 0.57f), (-0.3f, 0.12f, -0.25f, 0.57f), (0.25f, 0.12f, 0.3f, 0.57f) }) Mark(a, b, c, e, "#ff4a3d");
            var ring = P(0, v + 0.1f, 1.42f);
            for (var i = 0; i < 16; i++)
            {
                Vector3 R(int k, float r, float y) => ring + new Vector3(Mathf.Cos(k * Mathf.PI / 8) * r, y, Mathf.Sin(k * Mathf.PI / 8) * r);
                Rod(R(i, 0.24f, 0), R(i + 1, 0.24f, 0), 0.022f, "#ff4a3d", 1.8f, 0, -1, 6);
                if (i % 2 == 0)
                {
                    Rod(R(i, 0.23f, 0), R(i + 1, 0.14f, -0.42f), 0.008f, "#ffffff", 0, 0.9f, -1, 4);
                    Rod(R(i + 2, 0.23f, 0), R(i + 1, 0.14f, -0.42f), 0.008f, "#ffffff", 0, 0.9f, -1, 4);
                }
            }
        }

        /// <summary>肋木：一格一格的爬架</summary>
        void Bars(int side, float u, int bays)
        {
            for (var b = 0; b <= bays; b++)
            {
                var p = On(side, u + b * 0.95f, 0, 0.1f);
                Box(p.x, 0, p.z, 0.1f, 2.7f, 0.1f, "#b9743a", 2.4f);
            }
            for (var y = 0.3f; y < 2.65f; y += 0.27f) Rod(On(side, u, y, 0.12f), On(side, u + bays * 0.95f, y, 0.12f), 0.026f, "#e2a35c", 1.6f, 0, -1, 6);
        }

        /// <summary>旁边那片场的网柱和网</summary>
        void Net(float x, string post)
        {
            foreach (var s in new[] { -1, 1 })
            {
                Rod(new Vector3(x + s * 3.08f, 0, 0), new Vector3(x + s * 3.08f, 1.56f, 0), 0.04f, post, 2.4f);
                Box(x + s * 3.3f, 0, 0, 0.6f, 0.14f, 0.36f, "#2b2536", 2.4f);
                Dark(x + s * 3.3f, 0, 1.2f, 0.9f);
            }
            Box(x, 1.47f, 0, 6.1f, 0.075f, 0.02f, "#fdfaf2", 1.6f, 0.95f);
            // 网是一层半透明的暗：一根一根的线这么远看不见
            shade.Face(Vector3.back, new Color(0.62f, 0.62f, 0.62f), default, new[] { new Vector3(x - 3.05f, 0.76f, 0), new Vector3(x + 3.05f, 0.76f, 0), new Vector3(x + 3.05f, 1.47f, 0), new Vector3(x - 3.05f, 1.47f, 0) });
        }

        /// <summary>墙上画的大羽毛球</summary>
        void Shuttle(int side, float u, float v, float k, float tilt, string cork, string feather, string line)
        {
            (float, float) P(float a, float b) => (u + (a * Mathf.Cos(tilt) - b * Mathf.Sin(tilt)) * k, v + (a * Mathf.Sin(tilt) + b * Mathf.Cos(tilt)) * k);
            void Draw(float grow, string cork_, string feather_, float off)
            {
                for (var i = -2; i <= 2; i++)
                {
                    var (a, b) = (i * 0.145f, i * 0.33f);
                    Flat(side, feather_, off, 0, true, P(a - 0.06f - grow, 0.3f), P(a + 0.06f + grow, 0.3f), P(b + 0.17f + grow, 1.35f), P(b, 1.52f + grow * 1.6f - Mathf.Abs(i) * 0.05f), P(b - 0.17f - grow, 1.35f));
                }
                var head = new (float, float)[18];
                for (var i = 0; i < 18; i++)
                {
                    var t = Mathf.PI + i * Mathf.PI / 17;
                    head[i] = P(Mathf.Cos(t) * (0.36f + grow), Mathf.Sin(t) * (0.36f + grow) + 0.12f + (i is 0 or 17 ? 0.16f + grow : 0));
                }
                Flat(side, cork_, off + 0.004f, 0, true, head);
            }
            Draw(0.055f, line, line, 0.02f);
            Draw(0, cork, feather, 0.03f);
            Flat(side, line, 0.045f, 0, true, P(-0.36f, 0.16f), P(0.36f, 0.16f), P(0.36f, 0.22f), P(-0.36f, 0.22f));
        }

        void Star(int side, float u, float v, float r, float turn, string color, float off)
        {
            // 五个尖一个一个画：整颗星不是凸的，扇形铺不对
            var hub = new (float, float)[5];
            (float, float) P(float a, float k) => (u + Mathf.Sin(a) * k, v + Mathf.Cos(a) * k);
            for (var i = 0; i < 5; i++)
            {
                var a = turn + i * Mathf.PI * 0.4f;
                hub[i] = P(a + Mathf.PI * 0.2f, r * 0.46f);
                Flat(side, color, off, 0, true, P(a - Mathf.PI * 0.2f, r * 0.46f), P(a, r), P(a + Mathf.PI * 0.2f, r * 0.46f));
            }
            Flat(side, color, off, 0, true, hub);
        }

        void Bolt(int side, float u, float v, float k, string color, float off)
        {
            (float, float) P(float a, float b) => (u + a * k, v + b * k);
            Flat(side, color, off, 0, true, P(0.12f, 1), P(-0.42f, -0.1f), P(0.05f, -0.02f), P(0.62f, 1));
            Flat(side, color, off, 0, true, P(-0.05f, 0.14f), P(0.46f, 0.14f), P(-0.3f, -1.1f));
        }

        // ———— 四间房

        /// <summary>学校体育馆：木地板、高窗、篮球架、肋木，下午的太阳照进来</summary>
        void School()
        {
            Walls("#3f8f8a", "#ffd23f", "#f3dfb8", 2.9f, "#d9b98c");
            Lamps("#8a5a34", "#fff6d8", 4.6f, 4.4f, 6.6f, true);
            foreach (var s in new[] { 1, 3 })
                for (var i = -2; i <= 2; i++) Window(s, i * 5f, 3.9f, 3.5f, 2.5f, 3, 2, "#fff6e4", "#6fd0f2", "#ffffff", i * 1.9f + s);
            foreach (var s in new[] { 0, 2 })
            {
                // 端墙一道斜的彩条，一颗星，篮球架挂在正中
                Flat(s, "#ff6b4a", 0.01f, 0, true, (-w, 3.4f), (-w + 5.4f, h), (-w + 3f, h), (-w, 5.2f));
                Flat(s, "#3f8f8a", 0.01f, 0, true, (-w + 6.2f, h), (-w + 7.2f, h), (-w, 1.7f + 0.6f), (-w, 2.9f));
                Flat(s, "#ff6b4a", 0.01f, 0, true, (w, 3.4f), (w - 5.4f, h), (w - 3f, h), (w, 5.2f));
                Panel(s, -1.6f, 0, 1.6f, 2.9f, "#2f7772", 0.008f);
                if (s == 0) Hoop(s, 3.35f); // 自己这头的不挂：镜头在墙外，会挡住
                Star(s, -4.9f, 4.6f, 0.95f, -0.2f, "#17111f", 0.02f);
                Star(s, -4.9f, 4.6f, 0.78f, -0.2f, "#ffd23f", 0.03f);
                Star(s, 4.9f, 4.6f, 0.95f, 0.2f, "#17111f", 0.02f);
                Star(s, 4.9f, 4.6f, 0.78f, 0.2f, "#ffd23f", 0.03f);
                Door(s, -6.4f, "#e8533c", "#bfeaf5");
            }
            Bars(3, -8.2f, 5);
            Bars(1, 3.4f, 5);
            // 长凳、跳箱、垫子、篮球
            Seat(-w + 1.1f, 2.6f, 3.4f, false, "#e2a35c", "#6b3f22");
            Seat(w - 1.1f, -3.4f, 3.4f, false, "#e2a35c", "#6b3f22");
            Pack(w - 1.1f, -4.3f, 90, "#ff5a9d", "#ffffff", 0.49f);
            Pack(-w + 1.1f, 3.5f, 90, "#2f6fe0", "#ffd23f", 0.49f);
            for (var i = 0; i < 4; i++) Box(w - 1.7f, i * 0.27f, 5.6f, 1.5f - i * 0.12f, 0.26f, 0.8f - i * 0.07f, i == 3 ? "#8a3f2a" : "#e2a35c", 3);
            Dark(w - 1.7f, 5.6f, 2.2f, 1.5f);
            for (var i = 0; i < 4; i++) Box(-w + 1.5f, i * 0.17f, 8.2f, 2.1f, 0.16f, 1.5f, i % 2 == 0 ? "#2f6fe0" : "#4b8bf4", 3, 0, i * 2.5f - 3);
            Dark(-w + 1.5f, 8.2f, 2.8f, 2.2f);
            // 太阳从左边的高窗照进来，斜着落在地板上
            for (var i = -2; i <= 2; i++)
                for (var k = 0; k < 3; k++)
                {
                    var (z, x) = (-i * -5f - 1.75f + k * 1.2f - 1.6f, -w + 3.4f);
                    beams.Face(Vector3.up, new Color(0.5f, 0.4f, 0.2f), default, new[] { new Vector3(x, 0.008f, z), new Vector3(x, 0.008f, z + 1.05f), new Vector3(x + 2.5f, 0.008f, z + 0.35f), new Vector3(x + 2.5f, 0.008f, z - 0.7f) });
                }
        }

        /// <summary>绿色球馆：一排三片场，深蓝的墙，白灯沿着场边走</summary>
        void Club()
        {
            Walls("#2b6d92", "#c8f24a", "#62acc9", 2.3f, "#2d4f6e");
            Lamps("#203a55", "#f4fbff", 4.1f, 4.4f, 6.4f, false);
            foreach (var x in new[] { -9.2f, 9.2f }) Net(x, "#c8f24a");
            for (var z = -d + 2.2f; z < d; z += 4.4f)
                foreach (var s in new[] { -1, 1 })
                {
                    Box(s * 13.5f, 6.45f, z, 0.34f, 0.1f, 3.2f, "#3a3346", 2);
                    Box(s * 13.5f, 6.4f, z, 0.26f, 0.06f, 3.1f, "#f4fbff", 0, 1.15f);
                }
            foreach (var s in new[] { 0, 2 })
            {
                // 端墙：三片场各一块深色底，球在上面才看得清；中间一只大羽毛球
                foreach (var x in new[] { -9.2f, 0, 9.2f }) Panel(s, x - 3.6f, 2.44f, x + 3.6f, 5.6f, "#2f7da3", 0.008f);
                Shuttle(s, 0.6f, 3.1f, 1.45f, -0.5f, "#ff5a9d", "#fdfaf2", "#17111f");
                foreach (var x in new[] { -9.2f, 9.2f })
                    for (var i = 0; i < 3; i++)
                    {
                        var a = x - 1.9f + i * 1.3f;
                        Flat(s, i == 1 ? "#c8f24a" : "#2f9c62", 0.02f, 0, true, (a, 2.9f), (a + 0.62f, 2.9f), (a + 1.32f, 4), (a + 0.62f, 5.1f), (a, 5.1f), (a + 0.7f, 4));
                    }
                Door(s, 4.5f, "#2f9c62", "#cfe8ff");
                Door(s, -4.5f, "#2f9c62", "#cfe8ff");
            }
            foreach (var s in new[] { 1, 3 })
                for (var i = -3; i <= 3; i++)
                {
                    // 长边一根一根的吸音板
                    Panel(s, i * 3.7f - 1.5f, 2.9f, i * 3.7f + 1.5f, 5.4f, "#17111f", 0.02f);
                    Panel(s, i * 3.7f - 1.43f, 2.97f, i * 3.7f + 1.43f, 5.33f, (i + 9) % 3 == 0 ? "#1f9d66" : "#3c84a8", 0.03f);
                    for (var k = -2; k <= 2; k++) Panel(s, i * 3.7f + k * 0.52f - 0.03f, 2.97f, i * 3.7f + k * 0.52f + 0.03f, 5.33f, "#2b6d92", 0.04f);
                }
            // 两片场中间：长凳、球包、水、一筐球
            foreach (var s in new[] { -1, 1 })
            {
                Seat(s * 4.7f, 4.3f, 1.9f, false, "#fdfaf2", "#2b2536");
                Pack(s * 4.7f, 3.9f, 90, s > 0 ? "#ff5a9d" : "#ffd23f", "#17111f", 0.49f);
                Pack(s * 4.7f, 6.2f, 82, s > 0 ? "#2f6fe0" : "#e8533c", "#ffffff");
                foreach (var k in new[] { 0, 1, 2 }) Rod(new Vector3(s * 4.65f, 0.49f, 4.65f + k * 0.16f), new Vector3(s * 4.65f, 0.7f, 4.65f + k * 0.16f), 0.04f, k == 1 ? "#ff8a3c" : "#5fd3f0", 1.8f);
            }
            Basket(-4.7f, -6.4f, "#ffd23f");
            Basket(13.3f, 5.2f, "#ff5a9d");
        }

        /// <summary>社区活动中心：塑胶地、矮一点的顶、布告栏、贩卖机、叠起来的椅子，傍晚</summary>
        void Community()
        {
            Walls("#c9603f", "#fff0cf", "#f0b173", 1.5f, "#e9cfa6");
            for (var z = -d; z <= d; z += 2.2f) Box(0, h - 0.03f, z, 2 * w, 0.04f, 0.05f, "#c9a878");
            for (var x = -w + 1.1f; x < w; x += 2.2f) Box(x, h - 0.03f, 0, 0.05f, 0.04f, 2 * d, "#c9a878");
            for (var z = -d + 2.2f; z < d; z += 4.4f)
                foreach (var x in new[] { -4.4f, 4.4f })
                {
                    Box(x, h - 0.16f, z, 0.76f, 0.13f, 2.1f, "#8a5a34", 2);
                    Box(x, h - 0.2f, z, 0.62f, 0.05f, 1.96f, "#fff1c8", 0, 1.15f);
                }
            foreach (var s in new[] { 1, 3 })
                for (var i = -2; i <= 2; i++) Window(s, i * 4.8f + (s == 1 ? 0.9f : -0.9f), 2.5f, 2.7f, 1.9f, 2, 2, "#fff0cf", i % 2 == 0 ? "#7a63d8" : "#8a68dc", "#ff9db4", i * 2.3f + s * 2);
            foreach (var s in new[] { 0, 2 })
            {
                Door(s, -6.2f, "#2d7f86", "#ffe6a8");
                // 端墙的画：几道圆弧，像太阳落下去
                foreach (var (r, c) in new[] { (3.5f, "#e8804f"), (2.8f, "#ffd06b"), (2.1f, "#e8533c"), (1.35f, "#fff0cf") })
                {
                    var p = new (float, float)[26];
                    for (var i = 0; i < 26; i++) p[i] = (0.4f + Mathf.Cos(i * Mathf.PI / 25) * r, 1.64f + Mathf.Sin(i * Mathf.PI / 25) * r);
                    Flat(s, c, 0.01f + (4 - r) * 0.006f, 0, true, p);
                }
                // 布告栏和几张纸
                Panel(s, 5.1f, 1.8f, 7.7f, 3.4f, "#17111f", 0.03f, 0, false);
                Panel(s, 5.18f, 1.88f, 7.62f, 3.32f, "#c98d54", 0.04f, 0, false);
                foreach (var (a, b, x, y, c) in new[] { (5.35f, 2.5f, 0.55f, 0.68f, "#ffffff"), (6.05f, 2.65f, 0.5f, 0.5f, "#ffd23f"), (6.75f, 2.4f, 0.62f, 0.8f, "#7fd6d0"), (5.45f, 1.98f, 0.7f, 0.42f, "#ff8fb8"), (6.3f, 2f, 0.4f, 0.5f, "#ffffff") }) Panel(s, a, b, a + x, b + y, c, 0.05f, 0, false);
                // 挂钟
                Disc(s, -3.9f, 4.1f, 0.42f, "#17111f", 0.03f);
                Disc(s, -3.9f, 4.1f, 0.35f, "#fffaf0", 0.04f);
                Flat(s, "#17111f", 0.05f, 0, false, (-3.93f, 4.08f), (-3.87f, 4.08f), (-3.87f, 4.36f), (-3.93f, 4.36f));
                Flat(s, "#17111f", 0.05f, 0, false, (-3.9f, 4.07f), (-3.7f, 4.02f), (-3.69f, 4.07f), (-3.9f, 4.13f));
            }
            // 贩卖机
            foreach (var (x, c, l) in new[] { (-w + 0.62f, "#e8533c", "#fff6dc"), (-w + 0.62f, "#2d7f86", "#dff6ff") })
            {
                var z = c == "#e8533c" ? 5.4f : 6.6f;
                Box(x, 0, z, 0.8f, 1.95f, 1.05f, c, 3.4f);
                Box(x + 0.4f, 0.85f, z, 0.02f, 0.98f, 0.86f, l, 0, 1);
                Box(x + 0.4f, 0.22f, z, 0.03f, 0.22f, 0.62f, "#17111f");
                for (var i = 0; i < 12; i++) Rod(new Vector3(x + 0.43f, 0.92f + i / 4 * 0.31f, z - 0.31f + i % 4 * 0.205f), new Vector3(x + 0.43f, 1.12f + i / 4 * 0.31f, z - 0.31f + i % 4 * 0.205f), 0.06f, new[] { "#ff5a9d", "#2f9c62", "#ffb020", "#2f6fe0", "#e8533c" }[(i * 3 + i / 4) % 5], 0, 0.9f, -1, 8);
                Dark(x, z, 1.5f, 1.6f);
            }
            // 叠起来的椅子、折起来的乒乓球桌
            foreach (var (z, n) in new[] { (-6.2f, 6), (-5.4f, 4) })
            {
                for (var i = 0; i < n; i++)
                {
                    Box(w - 0.9f, 0.42f + i * 0.11f, z, 0.46f, 0.05f, 0.46f, i % 2 == 0 ? "#2d7f86" : "#3a9aa2", 2.2f);
                    Box(w - 0.68f, 0.5f + i * 0.11f, z, 0.05f, 0.42f, 0.44f, i % 2 == 0 ? "#2d7f86" : "#3a9aa2", 2.2f);
                }
                foreach (var (a, b) in new[] { (-1, -1), (1, -1), (-1, 1), (1, 1) }) Rod(new Vector3(w - 0.9f + a * 0.2f, 0, z + b * 0.2f), new Vector3(w - 0.9f + a * 0.2f, 0.42f, z + b * 0.2f), 0.02f, "#e9e4f2", 0, 0, -1, 6);
                Dark(w - 0.9f, z, 1.1f, 1.1f);
            }
            Box(w - 0.75f, 0.25f, 4.4f, 0.09f, 1.45f, 1.55f, "#1f6f94", 3.2f);
            Box(w - 0.6f, 0.25f, 4.4f, 0.09f, 1.45f, 1.55f, "#1f6f94", 3.2f);
            Box(w - 0.807f, 0.25f, 4.4f, 0.012f, 1.45f, 0.04f, "#ffffff");
            foreach (var z in new[] { 3.8f, 5f }) Box(w - 0.68f, 0, z, 0.5f, 0.25f, 0.07f, "#17111f", 1.6f);
            Dark(w - 0.7f, 4.4f, 1.3f, 2.1f);
            Seat(w - 0.8f, -1.2f, 2.6f, false, "#e2a35c", "#6b3f22");
            Pack(w - 0.8f, -0.6f, 90, "#2f6fe0", "#ffd23f", 0.49f);
            Seat(-w + 0.8f, -1.6f, 2.6f, false, "#e2a35c", "#6b3f22");
            Pack(-w + 0.85f, -3.7f, 80, "#ff5a9d", "#ffffff");
            for (var i = 0; i < 5; i++)
            {
                // 傍晚的光，长长地斜进来
                var z = -9.6f + i * 4.8f - 2.2f;
                beams.Face(Vector3.up, new Color(0.42f, 0.2f, 0.06f), default, new[] { new Vector3(-w + 1.8f, 0.008f, z), new Vector3(-w + 1.8f, 0.008f, z + 2.3f), new Vector3(-w + 4.6f, 0.008f, z + 1.1f), new Vector3(-w + 4.6f, 0.008f, z - 1.2f) });
            }
        }

        /// <summary>红色训练馆：深灰的墙、一道红、闪电、镜子、战术板、成排的球筐</summary>
        void Training()
        {
            Walls("#2f2b3a", "#ff3b4e", "#4a4558", 2.1f, "#262231");
            Lamps("#17131f", "#fff8ea", 4.4f, 4.4f, 6.2f, false);
            foreach (var s in new[] { 0, 2 })
            {
                Flat(s, "#ff3b4e", 0.01f, 0, true, (-w, 2.24f), (-w + 3.2f, 2.24f), (-w + 7.2f, h), (-w + 1.4f, h), (-w, 5.6f));
                Flat(s, "#c9243b", 0.012f, 0, true, (-w + 3.6f, 2.24f), (-w + 4.3f, 2.24f), (-w + 8.3f, h), (-w + 7.6f, h));
                Bolt(s, 1.9f, 4.15f, 1.72f, "#17111f", 0.02f);
                Bolt(s, 1.9f, 4.15f, 1.5f, "#ffd23f", 0.03f);
                Door(s, 6.6f, "#ff3b4e", "#ffe9ec");
            }
            // 右边一整面镜子：映出对面的墙，压两道斜的反光
            foreach (var s in new[] { 1, 3 })
            {
                Panel(s, -7.6f, 0.35f, 7.6f, 2.95f, "#17111f", 0.03f, 0, false);
                for (var i = 0; i < 6; i++)
                {
                    var u = -7.5f + i * 2.5f;
                    if (s == 1)
                    {
                        Panel(s, u + 0.04f, 0.43f, u + 2.46f, 2.87f, "#8e9ac4", 0.04f, 0.8f, false);
                        Panel(s, u + 0.04f, 0.43f, u + 2.46f, 1.15f, "#7a4a63", 0.045f, 0.8f, false);
                        Flat(s, "#c3cdec", 0.05f, 0.9f, false, (u + 0.5f, 0.43f), (u + 0.95f, 0.43f), (u + 1.85f, 2.87f), (u + 1.4f, 2.87f));
                        Flat(s, "#c3cdec", 0.05f, 0.9f, false, (u + 1.15f, 0.43f), (u + 1.28f, 0.43f), (u + 2.18f, 2.87f), (u + 2.05f, 2.87f));
                    }
                    else
                    {
                        // 左边是软包：一块深一块浅
                        Panel(s, u + 0.05f, 0.43f, u + 2.45f, 2.87f, i % 2 == 0 ? "#ff3b4e" : "#d92c44", 0.04f, 0, false);
                        Panel(s, u + 0.05f, 1.6f, u + 2.45f, 1.66f, "#8f1a30", 0.05f, 0, false);
                    }
                }
                for (var i = -3; i <= 3; i++) Star(s, i * 3.2f, 4.5f, 0.5f, i * 0.3f, i % 2 == 0 ? "#ff3b4e" : "#6a6480", 0.02f);
            }
            // 战术板：场地图、两个圈、一道箭头
            Box(-w + 1.5f, 0.85f, 5.9f, 0.08f, 1.15f, 1.7f, "#fbfaff", 3.4f, 0, -14);
            foreach (var z in new[] { 5.25f, 6.55f }) Rod(new Vector3(-w + 1.5f, 0, z), new Vector3(-w + 1.5f, 0.9f, z), 0.03f, "#17111f", 1.4f, 0, -1, 6);
            Vector3 Board(float u, float v) => new Vector3(-w + 1.5f, 1.425f + v, 5.9f) + Quaternion.Euler(0, -14, 0) * new Vector3(0.045f, 0, u);
            void Stroke(float a, float b, float c, float e, string color, float r = 0.012f) => Rod(Board(a, b), Board(c, e), r, color, 0, 0.95f, -1, 5);
            foreach (var (a, b, c, e) in new[] { (-0.62f, -0.36f, 0.62f, -0.36f), (-0.62f, 0.36f, 0.62f, 0.36f), (-0.62f, -0.36f, -0.62f, 0.36f), (0.62f, -0.36f, 0.62f, 0.36f), (0, -0.42f, 0, 0.42f), (-0.62f, 0, -0.2f, 0), (0.2f, 0, 0.62f, 0) }) Stroke(a, b, c, e, "#2f6fe0");
            Stroke(-0.4f, -0.2f, 0.36f, 0.2f, "#ff3b4e", 0.018f);
            Stroke(0.36f, 0.2f, 0.2f, 0.2f, "#ff3b4e", 0.018f);
            Stroke(0.36f, 0.2f, 0.3f, 0.06f, "#ff3b4e", 0.018f);
            Dark(-w + 1.5f, 5.9f, 1, 2.2f);
            // 球筐一排、发球机、瑜伽球、敏捷梯
            foreach (var (x, z, c) in new[] { (5.1f, 5.6f, "#ffd23f"), (6f, 5.9f, "#ff5a9d"), (6.9f, 5.6f, "#5fd3f0"), (-5.2f, -5.8f, "#ffd23f") }) Basket(x, z, c);
            Box(-5.3f, 0.9f, 3.2f, 0.5f, 0.62f, 0.5f, "#ff3b4e", 3.2f);
            Rod(new Vector3(-5.05f, 1.35f, 3.1f), new Vector3(-4.62f, 1.55f, 2.9f), 0.09f, "#17111f", 2, 0, 0.12f);
            foreach (var a in new[] { 0, 1, 2 }) Rod(new Vector3(-5.3f, 0.92f, 3.2f), new Vector3(-5.3f + Mathf.Cos(a * 2.1f) * 0.42f, 0, 3.2f + Mathf.Sin(a * 2.1f) * 0.42f), 0.028f, "#e9e4f2", 1.6f, 0, -1, 6);
            Rod(new Vector3(-5.3f, 1.52f, 3.2f), new Vector3(-5.3f, 1.9f, 3.2f), 0.16f, "#fdfaf2", 2.4f, 0, 0.3f);
            Dark(-5.3f, 3.2f, 1.4f, 1.4f);
            for (var i = 0; i < 9; i++) Box(5.5f, 0, -5.2f + i * 0.5f, 0.52f, 0.015f, 0.045f, "#ffd23f");
            foreach (var x in new[] { 5.24f, 5.76f }) Box(x, 0, -3.2f, 0.03f, 0.013f, 4.1f, "#17111f");
            Seat(w - 1f, -7.6f, 2.4f, false, "#fdfaf2", "#17111f");
            Pack(w - 1f, -7.2f, 90, "#ffd23f", "#17111f", 0.49f);
        }

        public Room(CourtLook look)
        {
            (w, d, h) = (look.Wide, look.Deep, look.High);
            Root = new GameObject("room " + look.Id);
            switch (look.Id)
            {
                case "school": School(); break;
                case "club": Club(); break;
                case "community": Community(); break;
                default: Training(); break;
            }
            void Put(string name, Bag bag, string shader, Action<Material> set)
            {
                var m = new Material(Shader.Find(shader)) { hideFlags = HideFlags.DontSave };
                set(m);
                var mesh = bag.Done(name);
                own.Add(m);
                own.Add(mesh);
                var o = new GameObject(name);
                o.transform.SetParent(Root.transform, false);
                o.AddComponent<MeshFilter>().sharedMesh = mesh;
                o.AddComponent<MeshRenderer>().sharedMaterial = m;
            }
            Put("solid", solid, "Badie/Hall", m =>
            {
                m.SetFloat("_Room", 1);
                m.SetFloat("_Cull", 2);
                m.SetShaderPassEnabled("Ink", false);
                m.SetShaderPassEnabled("Cast", false);
            });
            Put("lines", lines, "Badie/Hall", m =>
            {
                m.SetFloat("_Line", 1);
                m.SetShaderPassEnabled("Court", false);
                m.SetShaderPassEnabled("Cast", false);
            });
            Put("shade", shade, "Badie/Shade", m => m.renderQueue = 2460);
            Put("beams", beams, "Badie/Shade", m =>
            {
                m.renderQueue = 2461;
                m.SetFloat("_Dst", 1);
            });
        }

        public void Dispose()
        {
            foreach (var o in own) UnityEngine.Object.DestroyImmediate(o);
            UnityEngine.Object.DestroyImmediate(Root);
        }
    }
}
