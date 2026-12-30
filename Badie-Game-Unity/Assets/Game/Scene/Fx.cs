using System;
using System.Collections.Generic;
using Badie.Draw;
using UnityEngine;
using Canvas = Badie.Draw.Canvas;
using UnityEngine.Rendering;

namespace Badie.Scene
{
    /// <summary>球的拖尾、地上的影子、击球的爆花、时机圈、追光、彩纸。每帧重新铺两个网格：会被人和网挡住的，和画在最前面的</summary>
    public sealed partial class Fx : IDisposable
    {
        // 小图在第几张
        public const int Spot = 0, Pool = 1, Pops = 2, Rings = 8, Cross = 13, Stand = 14;
        const float Flat = 16, Arc = 17, Bar = 18, Hoop = 19;

        struct Corner { public Vector3 P; public Vector4 C, U; }

        sealed class Layer
        {
            public readonly Mesh Mesh = new() { indexFormat = IndexFormat.UInt16 };
            public readonly GameObject Holder;
            public readonly Material Material;
            readonly Corner[] list;
            int count, shown = -1;

            public Layer(string name, int quads, int queue, CompareFunction test, Texture2DArray sheet)
            {
                list = new Corner[quads * 4];
                Mesh.SetVertexBufferParams(list.Length, new VertexAttributeDescriptor(VertexAttribute.Position), new VertexAttributeDescriptor(VertexAttribute.Color, VertexAttributeFormat.Float32, 4), new VertexAttributeDescriptor(VertexAttribute.TexCoord0, VertexAttributeFormat.Float32, 4));
                var index = new ushort[quads * 6];
                for (var i = 0; i < quads; i++) for (var k = 0; k < 6; k++) index[i * 6 + k] = (ushort)(i * 4 + (k switch { 0 => 0, 1 => 1, 2 => 2, 3 => 1, 4 => 3, _ => 2 }));
                Mesh.SetIndexBufferParams(index.Length, IndexFormat.UInt16);
                Mesh.SetIndexBufferData(index, 0, 0, index.Length);
                Mesh.subMeshCount = 1;
                Mesh.bounds = new Bounds(Vector3.zero, Vector3.one * 100);
                Material = new Material(Shader.Find("Badie/Fx")) { renderQueue = queue, hideFlags = HideFlags.DontSave };
                Material.SetFloat("_Test", (float)test);
                Material.SetTexture("_Sheet", sheet);
                Holder = new GameObject(name);
                Holder.AddComponent<MeshFilter>().sharedMesh = Mesh;
                Holder.AddComponent<MeshRenderer>().sharedMaterial = Material;
            }

            public int Quads => count / 4;
            public void Quad(in Corner a, in Corner b, in Corner c, in Corner d)
            {
                if (count + 4 > list.Length) return;
                list[count++] = a;
                list[count++] = b;
                list[count++] = c;
                list[count++] = d;
            }

            public void Send()
            {
                const MeshUpdateFlags Quiet = MeshUpdateFlags.DontRecalculateBounds | MeshUpdateFlags.DontValidateIndices | MeshUpdateFlags.DontNotifyMeshUsers;
                if (count > 0) Mesh.SetVertexBufferData(list, 0, 0, count, 0, Quiet);
                if (count != shown)
                {
                    Mesh.SetSubMesh(0, new SubMeshDescriptor(0, count / 4 * 6) { bounds = Mesh.bounds, vertexCount = count }, Quiet);
                    shown = count;
                }
                count = 0;
            }

            public void Dispose()
            {
                UnityEngine.Object.DestroyImmediate(Mesh);
                UnityEngine.Object.DestroyImmediate(Material);
                UnityEngine.Object.DestroyImmediate(Holder);
            }
        }

        readonly Texture2DArray sheet;
        readonly Layer under, over;
        Vector3 eye, right, up;
        float lens;

        public Fx()
        {
            const int S = 256;
            sheet = new Texture2DArray(S, S, 16, TextureFormat.RGBA32, true, true) { wrapMode = TextureWrapMode.Clamp, hideFlags = HideFlags.DontSave };
            void Add(int at, Canvas c)
            {
                sheet.SetPixelData(Fit(c, S), 0, at);
            }
            Add(Spot, Sprites.Spot(true));
            Add(Pool, Sprites.Beam(true));
            for (var i = 0; i < 6; i++) Add(Pops + i, Sprites.Burst((Pop)i, true));
            for (var i = 0; i < 5; i++) Add(Rings + i, Sprites.Ring((RingKind)i, true));
            Add(Cross, Sprites.Marker(true, true));
            Add(Stand, Sprites.Marker(false, true));
            sheet.Apply(true, true);
            under = new Layer("fx under", 1100, 3100, CompareFunction.LessEqual, sheet);
            over = new Layer("fx over", 64, 3200, CompareFunction.Always, sheet);
            if (Rules.Style.Pop) Prepare();
        }

        /// <summary>小图大小不一，都缩放成一样大</summary>
        static byte[] Fit(Canvas c, int s)
        {
            if (c.Width == s) return c.Pixels;
            var to = new byte[s * s * 4];
            var k = c.Width / (float)s;
            var box = Mathf.Max(1, Mathf.RoundToInt(k));
            for (var y = 0; y < s; y++) for (var x = 0; x < s; x++) for (var n = 0; n < 4; n++)
            {
                float sum = 0;
                if (box > 1) { for (var j = 0; j < box; j++) for (var i = 0; i < box; i++) sum += c.Pixels[((y * box + j) * c.Width + x * box + i) * 4 + n]; sum /= box * box; }
                else
                {
                    float fx = Mathf.Clamp((x + 0.5f) * k - 0.5f, 0, c.Width - 1.001f), fy = Mathf.Clamp((y + 0.5f) * k - 0.5f, 0, c.Height - 1.001f);
                    int ix = (int)fx, iy = (int)fy;
                    float At(int px, int py) => c.Pixels[(py * c.Width + px) * 4 + n];
                    sum = Mathf.Lerp(Mathf.Lerp(At(ix, iy), At(ix + 1, iy), fx - ix), Mathf.Lerp(At(ix, iy + 1), At(ix + 1, iy + 1), fx - ix), fy - iy);
                }
                to[(y * s + x) * 4 + n] = (byte)(sum + 0.5f);
            }
            return to;
        }

        static Vector4 Tone(Color c, float a) => new(c.r, c.g, c.b, a);

        void Face(Layer on, Vector3 at, Vector3 x, Vector3 y, Vector4 c, float kind, float extra = 0)
        {
            Corner K(float u, float v) => new() { P = at + x * (u - 0.5f) + y * (v - 0.5f), C = c, U = new Vector4(u, v, kind, extra) };
            on.Quad(K(0, 0), K(1, 0), K(0, 1), K(1, 1));
        }
        void Ground(Layer on, float x, float y, float z, float size, Vector4 c, float kind, float extra = 0) => Face(on, new Vector3(x, y, z), Vector3.right * size, Vector3.forward * size, c, kind, extra);
        void Board(Layer on, Vector3 at, float size, float turn, Vector4 c, float kind, float extra = 0)
        {
            float cos = Mathf.Cos(turn) * size, sin = Mathf.Sin(turn) * size;
            Face(on, at, right * cos + up * sin, up * cos - right * sin, c, kind, extra);
        }

        /// <summary>每帧第一件事：镜头在哪</summary>
        public void Look(Camera c)
        {
            eye = c.transform.position;
            right = c.transform.right;
            up = c.transform.up;
            lens = Mathf.Tan(c.fieldOfView * Mathf.Deg2Rad / 2);
        }

        public void Send()
        {
            under.Send();
            over.Send();
        }

        // ———— 球正下方的影子：判断球有多高、落在哪，全靠它

        public void Shadow(Vector3 p) => Ground(under, p.x, 0.004f, p.z, 0.17f + p.y * 0.05f, new Vector4(1, 1, 1, 0.75f / (1 + p.y * 0.42f)), Spot);

        // ———— 拖尾：一条朝着镜头的带子，头宽尾窄

        public sealed class Trail
        {
            /// <summary>m：从出手到这里飞了多少米</summary>
            internal readonly List<(Vector3 p, float t, float m)> Points = new(64);
            public Color Color = Color.white;
            public float Strength = 0.6f;
            /// <summary>秒：越快的球留得越短，不然满屏都是线</summary>
            public float Life = 0.26f;
            /// <summary>杀球：哪一套特效的带子；-1 是普通球的淡线</summary>
            public int Tone = -1;
            internal float Seed;
            float gone;
            public void Clear()
            {
                Points.Clear();
                gone = 0;
                Seed = UnityEngine.Random.Range(0, 50);
            }
            public void Add(Vector3 p, float now)
            {
                if (Points.Count > 0) gone += Vector3.Distance(p, Points[^1].p);
                Points.Add((p, now, gone));
            }
        }

        public void Tail(Trail t, Vector3 p, float now, bool moving, float width)
        {
            var list = t.Points;
            if (moving) t.Add(p, now);
            while (list.Count > 0 && (now - list[0].t >= t.Life || list.Count > 48)) list.RemoveAt(0);
            if (t.Tone >= 0)
            {
                Ribbon(t, now, width);
                return;
            }
            var n = list.Count;
            Corner a = default, b = default;
            for (var i = 0; i < n; i++)
            {
                var way = Vector3.Cross(list[Mathf.Min(n - 1, i + 1)].p - list[Mathf.Max(0, i - 1)].p, eye - list[i].p);
                way = way.sqrMagnitude < 1e-10f ? Vector3.up : way.normalized;
                var age = 1 - (now - list[i].t) / t.Life;
                way *= width * (0.12f + 0.88f * age);
                var tone = Tone(t.Color, age * age * t.Strength);
                Corner c = new() { P = list[i].p + way, C = tone, U = new Vector4(0, 0, Flat, 0) }, d = new() { P = list[i].p - way, C = tone, U = new Vector4(0, 0, Flat, 0) };
                if (i > 0) under.Quad(a, b, c, d);
                a = c;
                b = d;
            }
        }

        // ———— 挥拍的弧光：拍头扫过的面，只在真的挥快了才有

        public sealed class Swoosh
        {
            internal readonly List<(Vector3 a, Vector3 b, float t, float w)> List = new(32);
            public Color Color = Color.white;
            public void Clear() => List.Clear();
        }

        /// <summary>tip = 拍头顶端，low = 拍头下沿</summary>
        public void Sweep(Swoosh s, Vector3 tip, Vector3 low, float now, float dt, bool shown)
        {
            const float Life = 0.1f;
            var list = s.List;
            if (dt > 0)
            {
                var some = list.Count > 0;
                var v = some ? Vector3.Distance(tip, list[^1].a) / dt : 0;
                if (v > 160) list.Clear();
                list.Add((tip, low, now, some ? Mathf.Clamp01((v - 13) / 16) : 0));
            }
            while (list.Count > 0 && now - list[0].t >= Life) list.RemoveAt(0);
            if (!shown) return;
            var n = list.Count;
            // 每两帧之间补几段，弧线是圆的，不是折线
            Corner a = default, b = default;
            var first = true;
            for (var i = 0; i < n - 1; i++)
                for (var k = 0; k < 6; k++)
                {
                    var u = k / 6f;
                    var (p0, p1, p2, p3) = (list[Mathf.Max(0, i - 1)], list[i], list[i + 1], list[Mathf.Min(n - 1, i + 2)]);
                    var age = Mathf.Max(0, 1 - (now - Mathf.Lerp(p1.t, p2.t, u)) / Life);
                    var tone = Tone(s.Color, age * Mathf.Lerp(p1.w, p2.w, u));
                    Corner c = new() { P = Curve(p0.b, p1.b, p2.b, p3.b, u), C = tone, U = new Vector4(0, 0, Arc, 0) }, d = new() { P = Curve(p0.a, p1.a, p2.a, p3.a, u), C = tone, U = new Vector4(0, 1, Arc, 0) };
                    if (!first) under.Quad(a, b, c, d);
                    first = false;
                    a = c;
                    b = d;
                }
        }
        static Vector3 Curve(Vector3 a, Vector3 b, Vector3 c, Vector3 d, float u)
        {
            float u2 = u * u, u3 = u2 * u;
            return a * (-0.5f * u3 + u2 - 0.5f * u) + b * (1.5f * u3 - 2.5f * u2 + 1) + c * (-1.5f * u3 + 2 * u2 + 0.5f * u) + d * (0.5f * u3 - 0.5f * u2);
        }

        // ———— 击球爆花

        struct Bit { public Pop Kind; public Vector3 P, V; public float T, Life, Size, Grow, Turn, Spin; public bool Flies; }
        readonly List<Bit> bits = new(48);

        /// <summary>旧画风的完美杀球。新画风在 Fx.Smash.cs</summary>
        public void Smash(Vector3 p, Vector3 way, float size)
        {
            Burst(p, Pop.Smash, size, 0.26f);
            Burst(p, Pop.Shock, size * 1.25f, 0.2f, 0.2f);
            way = way.normalized;
            for (var i = 0; i < 6; i++)
                bits.Add(new Bit { Kind = Pop.Feather, P = p, V = new Vector3(way.x * 2.4f + (UnityEngine.Random.value - 0.5f) * 3, 0.6f + UnityEngine.Random.value * 1.6f, way.z * 2.4f + (UnityEngine.Random.value - 0.5f) * 3), Flies = true, Size = 0.13f, Life = 0.75f, Turn = UnityEngine.Random.value * 6, Spin = (UnityEngine.Random.value - 0.5f) * 14 });
        }

        public void Burst(Vector3 p, Pop kind, float size, float life = 0.2f, float grow = 0.55f) => bits.Add(new Bit { Kind = kind, P = p, Size = size, Life = life, Grow = grow, Turn = UnityEngine.Random.value * 6 });

        public void Bursts(float dt)
        {
            Smashes(dt);
            for (var i = bits.Count - 1; i >= 0; i--)
            {
                var b = bits[i];
                b.T += dt;
                var u = b.T / b.Life;
                if (u >= 1)
                {
                    bits.RemoveAt(i);
                    continue;
                }
                if (b.Flies)
                {
                    b.V *= Mathf.Exp(-dt * 3.2f);
                    b.V.y -= dt * 2.2f;
                    b.P += b.V * dt;
                    b.Turn += b.Spin * dt;
                }
                bits[i] = b;
                var rest = 1 - u;
                Board(b.Kind == Pop.Floor ? under : over, b.P, b.Size * (b.Flies ? 1 : b.Grow + (1.2f - b.Grow) * (1 - rest * rest * rest)), b.Turn, new Vector4(1, 1, 1, u < 0.4f ? 1 : 1 - (u - 0.4f) / 0.6f), Pops + (int)b.Kind);
            }
        }

        // ———— 地上炸开的一圈：完美杀球落地

        Vector3 blast;
        float blown = 9;
        static readonly Color Butter = Paint.Of("#ffe36e");
        public void Shock(Vector3 p) => (blast, blown) = (p, 0);
        public void Shocks(float dt)
        {
            blown += dt;
            var u = blown / 0.42f;
            if (u < 1) Ground(under, blast.x, 0.008f, blast.z, 2 * (0.2f + 1.5f * (1 - (1 - u) * (1 - u) * (1 - u))), Tone(Butter, 0.9f * Mathf.Pow(1 - u, 1.2f)), Hoop);
        }

        // ———— 时机圈：外圈往里收，和里面的小圈合上的那一刻挥。球越难接，收得越快、颜色越红

        public float RingStrength = 1;
        /// <summary>现在画着没有：标签跟着它</summary>
        public bool RingOn { get; private set; }
        float lead = 0.7f, last = -1;

        /// <summary>hard：这一拍多难接；clean：差多少秒以内算完美</summary>
        public void Ring(Vector3 p, float? due, float hard, float clean)
        {
            if (due == null || due < -0.14f || RingStrength <= 0)
            {
                RingOn = false;
                last = -1;
                return;
            }
            var left = due.Value;
            // 新的一拍：剩的时间不够，圈就从现在开始收，收得更快。停顿把时间推后了，也重新算
            if (last < 0 || left > last + 0.02f) lead = Mathf.Max(0.12f, Mathf.Min(0.78f - 0.44f * hard, left));
            last = Mathf.Max(0, left);
            RingOn = left <= lead;
            if (!RingOn) return;
            // 屏幕上的大小固定，不受距离影响
            var unit = 2 * Vector3.Distance(eye, p) * lens;
            const float Small = 0.088f;
            Board(over, p, unit * Small, 0, new Vector4(1, 1, 1, RingStrength * 0.85f), Rings + (int)RingKind.Inner);
            var kind = Mathf.Abs(left) <= clean ? RingKind.Now : hard > 0.66f ? RingKind.Hard : hard > 0.36f ? RingKind.Firm : RingKind.Easy;
            Board(over, p, unit * (Small + 0.2f * Mathf.Max(0, left / lead)), 0, new Vector4(1, 1, 1, RingStrength * Mathf.Min(1, 0.35f + (lead - left) / 0.1f)), Rings + (int)kind);
        }

        // ———— 地上的圈：对面的落点、自己等球的位置

        public sealed class Marker
        {
            readonly float size;
            readonly int kind;
            Vector3 want, at;
            bool on;
            float scale = 1, shown = 1, seen;
            Color color = Color.white;
            public Marker(float size, bool cross) => (this.size, kind) = (size, cross ? Cross : Stand);

            /// <summary>scale：圈放大几倍，慢慢变过去</summary>
            public void Set(Vector3? to, Color? tint = null, float scale = 1)
            {
                if (to is { } p)
                {
                    this.scale = scale;
                    want = new Vector3(p.x, 0.006f, p.z);
                    if (!on)
                    {
                        at = want;
                        shown = scale;
                    }
                    color = tint ?? Color.white;
                }
                on = to != null;
            }

            internal void Draw(Fx fx, float dt)
            {
                seen += ((on ? 1 : 0) - seen) * (1 - Mathf.Exp(-dt * 18));
                at = Vector3.Lerp(at, want, 1 - Mathf.Exp(-dt * 30));
                shown += (scale - shown) * (1 - Mathf.Exp(-dt * 14));
                if (seen > 0.03f) fx.Ground(fx.over, at.x, at.y, at.z, size * shown * (1.25f - 0.25f * seen), Tone(color, seen), kind);
            }
        }
        public void Mark(Marker m, float dt) => m.Draw(this, dt);

        // ———— 脚下的体力弧：朝镜头的大半圈，剩多少亮多少；刚花掉的那一截先变白，再慢慢缩回去

        public sealed class Gauge
        {
            float late = 1, hold, now = 1, v = 1, seen;
            internal void Draw(Fx fx, Vector3 at, float legs, Color tone, bool on, float dt, float clock)
            {
                if (legs < now - 0.004f) hold = 0.35f;
                now = legs;
                hold = Mathf.Max(0, hold - dt);
                if (legs > late) late = legs;
                else if (hold <= 0) late += (legs - late) * (1 - Mathf.Exp(-dt * 7));
                v += (legs - v) * (1 - Mathf.Exp(-dt * 16));
                // 快没力的时候一闪一闪
                var full = legs < 0.28f ? 0.72f + 0.28f * Mathf.Sin(clock * 9) : 1;
                seen += ((on ? full : 0) - seen) * (1 - Mathf.Exp(-dt * 14));
                if (seen > 0.02f) fx.Ground(fx.under, at.x, 0.008f, at.z, 1.34f, Tone(tone, seen), Bar, Mathf.Floor(Mathf.Clamp01(v) * 1000) + Mathf.Clamp(Mathf.Max(late, v), 0, 0.999f));
            }
        }
        public void Legs(Gauge g, Vector3 at, float legs, Color tone, bool on, float dt, float clock) => g.Draw(this, at, legs, tone, on, dt, clock);

        // ———— 追光：从屋顶斜着打下来的一束，落在地上一圈亮

        /// <summary>toward：光从哪一侧来（网页的 z 方向）；wide：光圈多大；cone、pool：多亮，1 = 出场时那么亮</summary>
        public void Beam(Vector3 at, float toward, Color tint, float wide, float cone, float pool)
        {
            at.y = 0;
            // 网页是在显示器的亮度上叠的，青色地面叠完还是青的；这里在线性亮度上叠，颜色要补回来，不然地面发灰、夜景变褐
            var floor = Light.Neon ? tint * new Color(0.4f, 1.84f, 2.93f) : tint;
            Ground(under, at.x, 0.006f, at.z, 2.7f * wide, Tone(floor * pool, 1), Pool, 1);
            // 光柱：边上淡、中间亮，越往下越散
            var lean = Quaternion.Euler(-toward * 0.24f * Mathf.Rad2Deg, 0, -0.16f * Mathf.Rad2Deg);
            const int Sides = 40;
            ReadOnlySpan<float> rows = stackalloc float[] { 0, 0.04f, 0.08f, 0.12f, 0.4f, 0.7f, 1 };
            for (var r = 0; r < rows.Length - 1; r++)
            {
                Corner a = default, b = default;
                for (var i = 0; i <= Sides; i++)
                {
                    var turn = i * 2 * Mathf.PI / Sides;
                    var way = new Vector3(Mathf.Cos(turn), 0.127f, Mathf.Sin(turn));
                    Corner Make(float h)
                    {
                        var radius = Mathf.Lerp(1.05f, 0.16f, h) * wide;
                        var p = at + lean * new Vector3(way.x * radius, h * 7, way.z * radius);
                        var facing = Mathf.Abs(Vector3.Dot((lean * way).normalized, (eye - p).normalized));
                        var k = Mathf.Pow(facing, 2.2f) * (0.05f + 0.2f * h) * Mathf.SmoothStep(0, 1, h / 0.12f) * cone;
                        if (Light.Neon) k *= k * 0.12f;
                        return new Corner { P = p, C = Tone(tint * k, 1), U = new Vector4(0, 0, Flat, 1) };
                    }
                    Corner c = Make(rows[r]), d = Make(rows[r + 1]);
                    if (i > 0) under.Quad(a, b, c, d);
                    a = c;
                    b = d;
                }
            }
        }

        // ———— 彩纸：从两边喷上去，慢慢翻着飘下来，落在地上就躺着

        struct Scrap { public Vector3 P, V, Axis; public Quaternion Q; public float Spin, Drift; public bool Down; public Vector4 Color; }
        Scrap[] scraps = Array.Empty<Scrap>();
        int next;
        bool paper;
        static readonly string[] Papers = { "#d4f33f", "#ffe36e", "#ff7d6b", "#8fcdf7", "#9fe8c3", "#c8beff", "#ff9ac4", "#ffffff" };

        public void Paper(int n)
        {
            scraps = new Scrap[n];
            for (var i = 0; i < n; i++) scraps[i] = new Scrap { P = new Vector3(0, -5, 0), Down = true, Q = Quaternion.identity, Color = Tone(Paint.Of(Papers[i % Papers.Length]), 1) };
        }
        public void Sweep() { for (var i = 0; i < scraps.Length; i++) (scraps[i].P, scraps[i].Down) = (new Vector3(0, -5, 0), true); paper = false; }

        /// <summary>从 at 两边往上喷 n 片</summary>
        public void Fire(Vector3 at, int n, float high = 1)
        {
            paper = true;
            float R() => UnityEngine.Random.value;
            for (var i = 0; i < n && scraps.Length > 0; i++)
            {
                ref var b = ref scraps[next];
                next = (next + 1) % scraps.Length;
                var side = i % 2 == 1 ? 1 : -1;
                b.P = new Vector3(at.x + side * 1.75f, 0.1f, at.z + 0.5f + (R() - 0.5f) * 0.3f);
                b.V = new Vector3(-side * (0.2f + R() * 1.9f), (5.6f + R() * 4.4f) * high, (R() - 0.55f) * 2.2f);
                b.Q = UnityEngine.Random.rotationUniform;
                b.Axis = new Vector3(R() - 0.5f, (R() - 0.5f) * 0.4f, R() - 0.5f).normalized;
                b.Spin = (6 + R() * 9) * Mathf.Rad2Deg;
                b.Drift = R() * 7;
                b.Down = false;
            }
        }

        public void Papering(float dt)
        {
            if (!paper) return;
            for (var i = 0; i < scraps.Length; i++)
            {
                ref var b = ref scraps[i];
                if (!b.Down)
                {
                    // 冲上去很快被空气拖住，然后一秒落一米左右，左右晃着下来
                    b.V *= Mathf.Exp(-dt * 2.1f);
                    b.V.y -= dt * 2.5f;
                    b.Drift += dt * 3.4f;
                    b.P += b.V * dt;
                    b.P.x += Mathf.Sin(b.Drift) * 0.35f * dt;
                    b.Q = Quaternion.AngleAxis(b.Spin * dt, b.Axis) * b.Q;
                    if (b.P.y < 0.012f)
                    {
                        b.P.y = 0.008f + i % 9 * 0.0006f;
                        b.Q = Quaternion.Euler(90, b.Drift * Mathf.Rad2Deg, 0);
                        b.Down = true;
                    }
                }
                if (b.P.y > -1) Face(under, b.P, b.Q * Vector3.right * 0.05f, b.Q * Vector3.up * 0.075f, b.Color, Flat);
            }
        }

        public void Dispose()
        {
            under.Dispose();
            over.Dispose();
            UnityEngine.Object.DestroyImmediate(sheet);
            UnityEngine.Object.DestroyImmediate(shapes);
        }
    }
}
