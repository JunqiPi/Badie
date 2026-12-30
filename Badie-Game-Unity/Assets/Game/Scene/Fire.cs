// 带火的球拍杀球：挥拍时拍头拖出一道火弧，碰球那一下火顺着球路喷出去、撕成丝，再剩几点火星。半秒内全没。
// 火是先在电脑上模拟出来的，一帧一帧存成一张图，这里只管摆位置，染色在 Fire.shader。对应网页版的 fire.ts，为什么这么做见 docs/smash-effects.md

using System;
using UnityEngine;
using UnityEngine.Rendering;

namespace Badie.Scene
{
    /// <summary>带火的球拍单独一套特效。每帧重新铺两个网格：映在地上的光，和空中的火</summary>
    internal sealed class Fire : IDisposable
    {
        /// <summary>art/fire：两组火，每组 16 帧，每行 8 格。喷口在格子横着 0.146、竖着正中</summary>
        const int Frames = 16;
        const float Nozzle = 0.146f;
        /// <summary>一格高是宽的多少</summary>
        const float Tall = 160 / 256f;
        /// <summary>一秒放几帧：比屏幕慢，才像一张一张画的</summary>
        const float Rate = 46;
        /// <summary>火弧烧多久；拍头的位置记几个</summary>
        const float Burning = 0.12f;
        const int Room = 40;

        // 着色器里的编号：喷出去的火、挥拍的火弧、火星、碰球那一下的闪光、映在周围的光
        const float Flow = 0, Bow = 1, Ember = 2, Flare = 3, Halo = 4;

        static readonly int TimeId = Shader.PropertyToID("_FireTime");

        struct Corner { public Vector3 P; public Vector4 A; public Vector2 B; }

        /// <summary>一片一片铺进一个网格</summary>
        sealed class Layer
        {
            public readonly Material Material;
            readonly Mesh mesh = new() { indexFormat = IndexFormat.UInt16 };
            readonly GameObject holder;
            readonly Corner[] list;
            int count, shown = -1;

            public Layer(string name, int quads, int queue, float bias, Texture2D film, Texture2D noise)
            {
                list = new Corner[quads * 4];
                mesh.SetVertexBufferParams(list.Length, new VertexAttributeDescriptor(VertexAttribute.Position), new VertexAttributeDescriptor(VertexAttribute.TexCoord0, VertexAttributeFormat.Float32, 4), new VertexAttributeDescriptor(VertexAttribute.TexCoord1, VertexAttributeFormat.Float32, 2));
                var index = new ushort[quads * 6];
                for (var i = 0; i < quads; i++) for (var k = 0; k < 6; k++) index[i * 6 + k] = (ushort)(i * 4 + (k switch { 0 => 0, 1 => 1, 2 => 2, 3 => 0, 4 => 2, _ => 3 }));
                mesh.SetIndexBufferParams(index.Length, IndexFormat.UInt16);
                mesh.SetIndexBufferData(index, 0, 0, index.Length);
                mesh.subMeshCount = 1;
                mesh.bounds = new Bounds(Vector3.zero, Vector3.one * 100);
                Material = new Material(Shader.Find("Badie/Fire")) { renderQueue = queue, hideFlags = HideFlags.DontSave };
                Material.SetFloat("_Bias", bias);
                Material.SetTexture("_FireFilm", film);
                Material.SetTexture("_FireNoise", noise);
                holder = new GameObject(name);
                holder.AddComponent<MeshFilter>().sharedMesh = mesh;
                holder.AddComponent<MeshRenderer>().sharedMaterial = Material;
            }

            public void Quad(in Corner a, in Corner b, in Corner c, in Corner d)
            {
                if (count + 4 > list.Length) return;
                list[count++] = a;
                list[count++] = b;
                list[count++] = c;
                list[count++] = d;
            }

            /// <summary>中心在 at、半边是 x 和 y 的一片。lo：四角从 lo 到 1</summary>
            public void Face(Vector3 at, Vector3 x, Vector3 y, float lo, float w, float kind, float more)
            {
                var b = new Vector2(kind, more);
                Quad(new Corner { P = at - x - y, A = new Vector4(lo, lo, 0, w), B = b },
                    new Corner { P = at + x - y, A = new Vector4(1, lo, 0, w), B = b },
                    new Corner { P = at + x + y, A = new Vector4(1, 1, 0, w), B = b },
                    new Corner { P = at - x + y, A = new Vector4(lo, 1, 0, w), B = b });
            }

            public void Send()
            {
                const MeshUpdateFlags Quiet = MeshUpdateFlags.DontRecalculateBounds | MeshUpdateFlags.DontValidateIndices | MeshUpdateFlags.DontNotifyMeshUsers;
                if (count > 0) mesh.SetVertexBufferData(list, 0, 0, count, 0, Quiet);
                if (count != shown)
                {
                    mesh.SetSubMesh(0, new SubMeshDescriptor(0, count / 4 * 6) { bounds = mesh.bounds, vertexCount = count }, Quiet);
                    shown = count;
                }
                count = 0;
            }

            public void Dispose()
            {
                UnityEngine.Object.DestroyImmediate(mesh);
                UnityEngine.Object.DestroyImmediate(Material);
                UnityEngine.Object.DestroyImmediate(holder);
            }
        }

        /// <summary>拍头扫过的一点。A 顶端，B 下沿；M：走了几米；Hot：这一点着没着</summary>
        struct Stop { public Vector3 A, B; public float T, M, Fast, Hot; }

        sealed class Arc
        {
            public readonly Stop[] Stops = new Stop[Room];
            public int Head, Count;
            public float Until = -1, Seed;
            /// <summary>往回数第 i 个，两头封住</summary>
            public ref readonly Stop At(int i) => ref Stops[(Head - Mathf.Clamp(i, 0, Count - 1) + Room) % Room];
        }

        struct Jet { public Vector3 P; public float Turn, T, Wide, Flip, Hold; public int Set; }
        struct Spark { public Vector3 P, V; public float T, Life, Size, Spin; }
        struct Flash { public Vector3 P; public float Turn, T, Size, Much; }

        readonly Texture2D film, noise;
        readonly Layer floor, air;
        Vector3 eye, right = Vector3.right, up = Vector3.up, front = Vector3.forward;
        float lens = 0.5f, time;

        readonly Jet[] jets = new Jet[6];
        readonly Spark[] sparks = new Spark[72];
        int nextJet, nextSpark;
        Flash flash;
        /// <summary>两个人各一道火弧：自己、对手</summary>
        readonly Arc[] arcs = { new(), new() };

        public Fire()
        {
            film = Resources.Load<Texture2D>("art/fire");
            noise = Noise();
            // 紧跟在 Fx 的 under（3100）后面、over（3200）前面：会被人和网挡住，盖在淡线和弧光上面，时机圈还在最前
            floor = new Layer("fire floor", 4, 3101, -4, film, noise);
            air = new Layer("fire air", 420, 3102, 0, film, noise);
            Calm();
        }

        /// <summary>能四面接起来的噪声，三层叠起来</summary>
        static Texture2D Noise()
        {
            const int Size = 128;
            var sum = new float[Size * Size];
            long seed = 7;
            foreach (var (cells, much) in new[] { (6, 0.5f), (13, 0.3f), (27, 0.2f) })
            {
                var grid = new float[cells * cells];
                for (var i = 0; i < grid.Length; i++)
                {
                    seed = seed * 16807 % 2147483647;
                    grid[i] = seed / 2147483647f;
                }
                float At(int a, int b) => grid[b % cells * cells + a % cells];
                for (var y = 0; y < Size; y++) for (var x = 0; x < Size; x++)
                {
                    float gx = x / (float)Size * cells, gy = y / (float)Size * cells;
                    int ix = (int)gx, iy = (int)gy;
                    float fx = gx - ix, fy = gy - iy;
                    fx = fx * fx * (3 - 2 * fx);
                    fy = fy * fy * (3 - 2 * fy);
                    sum[y * Size + x] += much * Mathf.Lerp(Mathf.Lerp(At(ix, iy), At(ix + 1, iy), fx), Mathf.Lerp(At(ix, iy + 1), At(ix + 1, iy + 1), fx), fy);
                }
            }
            // 拉开对比：最暗的到 0，最亮的到 1
            float lo = 1, hi = 0;
            foreach (var v in sum) (lo, hi) = (Mathf.Min(lo, v), Mathf.Max(hi, v));
            var bytes = new byte[sum.Length];
            for (var i = 0; i < sum.Length; i++) bytes[i] = (byte)((sum[i] - lo) / (hi - lo) * 255);
            var t = new Texture2D(Size, Size, TextureFormat.R8, true, true) { wrapMode = TextureWrapMode.Repeat, filterMode = FilterMode.Trilinear, hideFlags = HideFlags.DontSave };
            t.SetPixelData(bytes, 0);
            t.Apply(true, true);
            return t;
        }

        static float R(float a, float b) => UnityEngine.Random.Range(a, b);
        /// <summary>这一点上，画面从上到下是多少米</summary>
        float Span(Vector3 p) => 2 * Vector3.Distance(eye, p) * lens;

        /// <summary>每帧先告诉它镜头在哪</summary>
        public void Look(Camera c)
        {
            var at = c.transform;
            eye = at.position;
            right = at.right;
            up = at.up;
            front = at.forward;
            lens = Mathf.Tan(c.fieldOfView * Mathf.Deg2Rad / 2);
        }

        /// <summary>拍头着火：从现在起 span 秒。挥得够快才看得见</summary>
        public void Light(int who, float now, float span)
        {
            var arc = arcs[who];
            if (arc.Until < now) arc.Seed = UnityEngine.Random.value;
            arc.Until = Mathf.Max(arc.Until, now + span);
        }

        /// <summary>这个人的拍头着着，或者还没烧完</summary>
        public bool Lit(int who, float now) => now < arcs[who].Until + Burning;

        /// <summary>每帧记一下拍头在哪：tip 顶端，low 下沿</summary>
        public void Sweep(int who, Vector3 tip, Vector3 low, float now, float dt)
        {
            if (dt <= 0) return;
            var arc = arcs[who];
            var last = arc.Stops[arc.Head];
            var far = arc.Count > 0 ? Vector3.Distance(tip, last.A) : 0;
            // 换人、换位的那一帧会瞬移，从头记
            if (far / dt > 160) arc.Count = 0;
            arc.Head = (arc.Head + 1) % Room;
            arc.Count = Mathf.Min(Room, arc.Count + 1);
            arc.Stops[arc.Head] = new Stop { A = tip, B = low, T = now, M = arc.Count > 1 ? last.M + far : 0, Fast = Mathf.Clamp01((far / dt - 7) / 12), Hot = now < arc.Until ? 1 : 0 };
        }

        /// <summary>这一点在画面上的位置，按透视算</summary>
        Vector2 Seen(Vector3 p)
        {
            var way = p - eye;
            var deep = Mathf.Max(0.3f, Vector3.Dot(way, front));
            return new Vector2(Vector3.Dot(way, right) / deep, Vector3.Dot(way, up) / deep);
        }

        /// <summary>碰球。who：谁打的，-1 是没人挥拍（只看特效）；power：0–1，越快越大；perfect：再大一档</summary>
        public void Strike(int who, Vector3 p, Vector3 way, float now, float power, bool perfect)
        {
            way = way.normalized;
            var span = Span(p);
            var wide = Mathf.Clamp(Mathf.Lerp(1.25f, 1.75f, power) * (perfect ? 1.3f : 1), span * (perfect ? 0.24f : 0.19f), span * (perfect ? 0.33f : 0.26f));
            // 火往球在画面上飞去的那边冲：要按透视算，往远处打的球在画面上不是往上走
            Vector2 from = Seen(p), to = Seen(p + way * 3);
            var turn = Mathf.Atan2(to.y - from.y, to.x - from.x);
            var hold = perfect ? 0.05f : 0.033f;
            // 完美的两股叠着，一长一短，岔开一点
            var set = UnityEngine.Random.value < 0.5f ? 0 : 1;
            if (perfect) Blow(p, turn + R(0.22f, 0.34f) * (to.x > from.x ? 1 : -1), wide * 0.66f, 1 - set, hold);
            Blow(p, turn, wide, set, hold);
            flash = new Flash { P = p, Turn = turn, Size = wide * (perfect ? 0.8f : 0.6f), Much = perfect ? 1 : 0.8f };
            if (who >= 0) Kindle(arcs[who], p, now, wide, 1 - set);
            var n = (perfect ? 26 : 12) + Mathf.RoundToInt(6 * power);
            for (var i = 0; i < n; i++)
            {
                nextSpark = (nextSpark + 1) % sparks.Length;
                sparks[nextSpark] = new Spark
                {
                    P = p + new Vector3(R(-0.1f, 0.1f), R(-0.1f, 0.1f), R(-0.1f, 0.1f)),
                    V = new Vector3(R(-1, 1), R(-0.7f, 1), R(-1, 1)) * 2.6f + way * R(1, 8.5f),
                    T = -R(0, 0.05f) - hold,
                    Life = R(0.22f, 0.62f),
                    Size = R(0.4f, 1),
                    Spin = R(0, 6)
                };
            }
        }

        /// <summary>已经扫过的那一段也着起来；碰到球就不再续了，收拍不带火</summary>
        void Kindle(Arc arc, Vector3 p, float now, float wide, int set)
        {
            if (arc.Until < now) arc.Seed = UnityEngine.Random.value;
            arc.Until = now;
            // 拍子刚走过的那一段，再铺一股真的火：从后面往击球点卷
            var k = 0;
            while (k < arc.Count - 1 && now - arc.At(k).T < 0.075f) k++;
            if (k > 1)
            {
                var from = arc.At(k).A;
                var way = p - from;
                float x = Vector3.Dot(way, right), y = Vector3.Dot(way, up), far = Mathf.Sqrt(x * x + y * y);
                if (far > 0.15f) Blow(from, Mathf.Atan2(y, x), Mathf.Clamp(far * 1.5f, wide * 0.5f, wide * 0.8f), set, 0);
            }
            for (var i = 0; i < arc.Count; i++)
            {
                ref var s = ref arc.Stops[(arc.Head - i + Room) % Room];
                if (now - s.T < Burning) s.Hot = 1;
            }
        }

        void Blow(Vector3 p, float turn, float wide, int set, float hold)
        {
            nextJet = (nextJet + 1) % jets.Length;
            jets[nextJet] = new Jet { P = p, Turn = turn, Wide = wide, Set = set, Flip = UnityEngine.Random.value < 0.5f ? 1 : -1, Hold = hold };
        }

        /// <summary>real：真实过了多久；now：和 Sweep 同一个钟（定格的时候不走）</summary>
        public void Update(float real, float now)
        {
            time = (time + real) % 600;
            floor.Material.SetFloat(TimeId, time);
            air.Material.SetFloat(TimeId, time);
            if (!film) return;
            flash.T += real;
            // 映在地上和周围的光：先有光，火才像真的
            var fade = flash.T < 0.05f ? 1 : Mathf.Max(0, 1 - (flash.T - 0.05f) / 0.3f);
            var glow = flash.Much * fade * fade;
            if (glow > 0.01f)
            {
                air.Face(flash.P, right * (flash.Size * 2.1f), up * (flash.Size * 2.1f), -1, glow * 0.42f, Halo, 0);
                floor.Face(new Vector3(flash.P.x, 0.012f, flash.P.z), Vector3.right * 2.3f, Vector3.forward * 2.3f, -1, glow * 0.5f, Halo, 0);
            }
            for (var i = 0; i < arcs.Length; i++) Draw(arcs[i], now);
            for (var i = 0; i < jets.Length; i++) if (jets[i].T <= 2) Draw(ref jets[i], real);
            var drag = Mathf.Exp(-real * 7.5f);
            for (var i = 0; i < sparks.Length; i++) if (sparks[i].T <= 2) Draw(ref sparks[i], real, drag);
            if (flash.T < 0.085f)
            {
                var u = flash.T < 0.034f ? 1 : 1 - (flash.T - 0.034f) / 0.051f;
                float cos = Mathf.Cos(flash.Turn) * flash.Size, sin = Mathf.Sin(flash.Turn) * flash.Size;
                air.Face(flash.P, right * cos + up * sin, (up * cos - right * sin) * (0.55f * (0.4f + 0.6f * u)), -1, flash.Much * u, Flare, 0);
            }
            floor.Send();
            air.Send();
        }

        void Draw(ref Jet j, float real)
        {
            j.T += real;
            var n = j.T < j.Hold ? 1 : 2 + Mathf.FloorToInt((j.T - j.Hold) * Rate);
            if (n >= Frames)
            {
                j.T = 9;
                return;
            }
            var wide = j.Wide * 0.5f * (j.T < j.Hold ? 0.8f : 1);
            float cos = Mathf.Cos(j.Turn) * wide, sin = Mathf.Sin(j.Turn) * wide;
            var x = right * cos + up * sin;
            var y = (up * cos - right * sin) * (Tall * j.Flip);
            // 喷口对着击球点，稍微往后缩一点，把球包进去
            air.Face(j.P + x * (1 - 2 * Nozzle - 0.1f), x, y, 0, 0, Flow, j.Set * Frames + n);
        }

        void Draw(ref Spark s, float real, float drag)
        {
            s.T += real;
            if (s.T < 0) return;
            var u = s.T / s.Life;
            if (u >= 1)
            {
                s.T = 9;
                return;
            }
            // 冲出去就被空气拽住，剩下的时间打着转往上飘
            s.V *= drag;
            s.V.y += real * 2.2f;
            s.V.x += Mathf.Sin(s.T * 21 + s.Spin) * real * 9;
            s.V.z += Mathf.Cos(s.T * 17 + s.Spin) * real * 9;
            s.P += s.V * real;
            var span = Span(s.P);
            // 再远也有一两个像素，再近也只是一点
            var r = Mathf.Clamp(0.034f * s.Size, span * 0.0026f, span * 0.006f) * (1 - 0.5f * u);
            var pace = s.V.magnitude;
            var x = s.V / (pace + 1e-6f);
            var y = Vector3.Cross(eye - s.P, x).normalized * r;
            air.Face(s.P, x * (r + pace * 0.013f), y, -1, 1 - u * u * 0.4f, Ember, 1 - u * 1.15f);
        }

        static Vector3 Curve(Vector3 a, Vector3 b, Vector3 c, Vector3 d, float u)
        {
            float u2 = u * u, u3 = u2 * u;
            return a * (-0.5f * u3 + u2 - 0.5f * u) + b * (1.5f * u3 - 2.5f * u2 + 1) + c * (-1.5f * u3 + 2 * u2 + 0.5f * u) + d * (0.5f * u3 - 0.5f * u2);
        }

        /// <summary>一道火弧：每两帧之间补几段，是圆的不是折线</summary>
        void Draw(Arc arc, float now)
        {
            var count = arc.Count;
            // 撑哪一边：整条加起来看拍头在哪边多；top：着火的那一段到哪为止。
            // 左手系里叉乘是反的，但这里和下面各用一次，正好抵掉
            float lean = 0, top = -1;
            for (var i = 0; i < count - 1 && now - arc.At(i).T < Burning; i++)
            {
                ref readonly var q = ref arc.At(i);
                if (q.Hot * q.Fast < 0.01f) continue;
                if (top < 0) top = q.M;
                lean += Vector3.Dot(Vector3.Cross(eye - q.A, q.A - arc.At(i + 1).A), q.A - q.B);
            }
            if (top < 0) return;
            var side = lean < 0 ? -1 : 1;
            var kind = new Vector2(Bow, arc.Seed);
            Corner c0 = default, d0 = default;
            float w0 = -1;
            for (var i = 0; i < count - 1 && now - arc.At(i).T < Burning; i++)
            {
                ref readonly var o = ref arc.At(i - 1);
                ref readonly var p = ref arc.At(i);
                ref readonly var q = ref arc.At(i + 1);
                ref readonly var r = ref arc.At(i + 2);
                for (var k = 0; k <= 4; k++)
                {
                    if (k == 4 && i < count - 2) break;
                    var u = k / 4f;
                    var s = Mathf.Clamp01((now - Mathf.Lerp(p.T, q.T, u)) / Burning);
                    var w = Mathf.Lerp(p.Hot * p.Fast, q.Hot * q.Fast, u);
                    var m = Mathf.Lerp(p.M, q.M, u);
                    var on = Curve(o.A, p.A, q.A, r.A, u);
                    Vector3 c = on, d = Curve(o.B, p.B, q.B, r.B, u);
                    // 越往后越散：外沿甩出去，整条往上飘一点
                    var across = c - d;
                    c += across * (0.18f + 0.5f * s);
                    d -= across * (0.1f + 0.15f * s);
                    c.y += 0.16f * s * s;
                    d.y += 0.1f * s * s;
                    // 从后面看，拍子扫过的面几乎是侧着的，会薄成一条线：往两边撑开。
                    // 整条只往一边撑，不然会拧成麻花；越靠近拍头越收，头是尖的
                    var along = Curve(o.A, p.A, q.A, r.A, Mathf.Min(1, u + 0.05f)) - on;
                    var open = Vector3.Cross(eye - c, along);
                    var size = open.sqrMagnitude;
                    if (size > 1e-12f)
                    {
                        open *= side / Mathf.Sqrt(size);
                        var want = (0.3f + 0.24f * s) * Mathf.Clamp01((top - m) / 0.9f);
                        var more = (want - Vector3.Dot(c - d, open)) / 2;
                        if (more > 0)
                        {
                            c += open * more;
                            d -= open * more;
                        }
                    }
                    Corner c1 = new() { P = c, A = new Vector4(s, 1.35f, m, w), B = kind }, d1 = new() { P = d, A = new Vector4(s, -0.1f, m, w), B = kind };
                    if (w0 >= 0 && (w > 0.01f || w0 > 0.01f)) air.Quad(d0, c0, c1, d1);
                    c0 = c1;
                    d0 = d1;
                    w0 = w;
                }
            }
        }

        /// <summary>全部收走</summary>
        public void Calm()
        {
            for (var i = 0; i < jets.Length; i++) jets[i].T = 9;
            for (var i = 0; i < sparks.Length; i++) sparks[i].T = 9;
            foreach (var a in arcs) (a.Count, a.Until) = (0, -1);
            flash.T = 9;
            floor.Send();
            air.Send();
        }

        public void Dispose()
        {
            floor.Dispose();
            air.Dispose();
            UnityEngine.Object.DestroyImmediate(noise);
            // 这张是资源，不是自己造的，只能卸掉不能销毁
            if (film) Resources.UnloadAsset(film);
        }
    }
}
