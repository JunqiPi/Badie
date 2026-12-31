// 雷、樱花、冰、星星、泼墨和普通杀球：挥拍时拍头先带出一点，碰球那一下炸开，半秒左右碎光。球后面和落地什么都没有。
// 形状是一片一片拼的：所有片的最外一层先画，再画里面一层，叠起来是一整块剪影，不是一张张贴纸。每一片长什么样在 Hits.shader。
// 火单独在 Fire.cs。为什么这么做见 docs/smash-effects.md

using System;
using UnityEngine;
using UnityEngine.Rendering;

namespace Badie.Scene
{
    /// <summary>除了火以外的六套杀球特效。用法和 Fire 一样，多一个“哪一套”。每帧重新铺一个网格，一次画完</summary>
    public sealed class Hits : IDisposable
    {
        // 哪一套，和 Hits.shader 里颜色的顺序一样
        const int Plain = 0, Bolt = 1, Petal = 2, Frost = 3, Star = 4, Ink = 5;
        // 一片是什么形状，和 Hits.shader 里的编号一样
        const int Kite = 0, Shard = 1, Leaf = 2, Fang = 3, Pip = 4, Drop = 5, Splat = 6, Brush = 7, Halo = 8, Burst = 9;

        /// <summary>从外到里四层颜色；每层最多几片</summary>
        const int Layers = 4, Quads = 120;
        /// <summary>拍头后面留多久；拍头的位置记几个</summary>
        const float Keep = 0.05f;
        const int Room = 24;
        /// <summary>球周围空出多少米</summary>
        const float Gap = 0.12f;
        const float Done = 9;

        /// <summary>放开以后多久收完（普通、完美），一秒画几张。每套的节奏都不一样</summary>
        static readonly (float Life, float Best, float Rate)[] Pace =
        {
            (0.17f, 0.21f, 45),
            (0.2f, 0.25f, 24),
            (0.4f, 0.45f, 30),
            (0.36f, 0.42f, 30),
            (0.32f, 0.38f, 30),
            (0.38f, 0.44f, 30),
        };

        // 角度都从球飞的方向算起，正前方留空给球走
        static readonly float[] Fan = { 0.28f, -0.4f, 0.66f, -0.86f, 1.08f, -1.24f, 2.3f, -2.5f, -0.17f };
        static readonly float[] Ways = { 0.42f, -0.36f, 2.7f, -1.4f, 1.55f, -2.5f };
        /// <summary>冰的六根各多长：往前的长，往后的短</summary>
        static readonly float[] Arms = { 0.5f, 0.36f, 0.27f, 0.36f, 0.3f, 0.46f };
        /// <summary>雷一张一张的样子：从哪到哪（占全长多少）、多粗。先满，再从根上断开</summary>
        static readonly Vector3[] Jolts =
        {
            new(0.1f, 0.5f, 0.05f), new(0.05f, 1, 0.07f), new(0.2f, 1.06f, 0.058f),
            new(0.42f, 1.1f, 0.044f), new(0.62f, 1.14f, 0.034f), new(0.8f, 1.17f, 0.024f),
        };

        static readonly int BallId = Shader.PropertyToID("_HitBall");

        struct Corner { public Vector3 P; public Vector4 A, B; }
        struct Hit { public Vector3 P; public float Turn, T, Wide, Flip, Hold, Seed; public int Kind; public bool Best, Small; }
        struct Stop { public Vector3 P; public float T, Fast; }

        sealed class Arc
        {
            public readonly Stop[] Stops = new Stop[Room];
            public int Head, Count, Kind;
            public float From, Until = -1, Seed;
            /// <summary>往回数第 i 个，两头封住</summary>
            public ref readonly Stop At(int i) => ref Stops[(Head - Mathf.Clamp(i, 0, Count - 1) + Room) % Room];
        }

        readonly Mesh mesh = new() { indexFormat = IndexFormat.UInt16 };
        readonly Material material;
        readonly GameObject holder;
        readonly MeshRenderer paint;
        readonly Corner[][] list = new Corner[Layers][];
        readonly int[] count = new int[Layers];
        int shown = -1;

        readonly Hit[] hits = new Hit[3];
        int next;
        /// <summary>两个人各一道：自己、对手</summary>
        readonly Arc[] arcs = { new(), new() };

        Vector3 eye, right = Vector3.right, up = Vector3.up, front = Vector3.forward;
        float lens = 0.5f;

        // 正在画的这一下：在哪、往前和往旁边各是哪（已经乘了大小）、多大
        Vector3 at, ax, ay;
        float unit, seed, turn, flip;
        int kind;
        bool hot, best;
        // 一条带子的点和半宽
        readonly Vector3[] path = new Vector3[16];
        readonly float[] girth = new float[16];

        public Hits()
        {
            for (var i = 0; i < Layers; i++) list[i] = new Corner[Quads * 4];
            const int All = Quads * Layers;
            mesh.SetVertexBufferParams(All * 4, new VertexAttributeDescriptor(VertexAttribute.Position), new VertexAttributeDescriptor(VertexAttribute.TexCoord0, VertexAttributeFormat.Float32, 4), new VertexAttributeDescriptor(VertexAttribute.TexCoord1, VertexAttributeFormat.Float32, 4));
            var index = new ushort[All * 6];
            for (var i = 0; i < All; i++) for (var k = 0; k < 6; k++) index[i * 6 + k] = (ushort)(i * 4 + (k switch { 0 => 0, 1 => 1, 2 => 2, 3 => 0, 4 => 2, _ => 3 }));
            mesh.SetIndexBufferParams(index.Length, IndexFormat.UInt16);
            mesh.SetIndexBufferData(index, 0, 0, index.Length);
            mesh.subMeshCount = 1;
            mesh.bounds = new Bounds(Vector3.zero, Vector3.one * 100);
            // 排在火（3101、3102）后面、Fx 的 over（3200）前面：会被人和网挡住，时机圈还在最前
            material = new Material(Shader.Find("Badie/Hits")) { renderQueue = 3103, hideFlags = HideFlags.DontSave };
            holder = new GameObject("hits");
            holder.AddComponent<MeshFilter>().sharedMesh = mesh;
            paint = holder.AddComponent<MeshRenderer>();
            paint.sharedMaterial = material;
            Calm();
        }

        /// <summary>Kit.cs 的 Burst 是哪一套；空的是普通的。火在 Fire.cs，给 -1</summary>
        public static int KindOf(string burst) => burst switch
        {
            "flame" => -1,
            "bolt" => Bolt,
            "petal" => Petal,
            "frost" => Frost,
            "star" => Star,
            "ink" => Ink,
            _ => Plain,
        };

        /// <summary>每帧先告诉它镜头在哪</summary>
        public void Look(Camera c)
        {
            var from = c.transform;
            eye = from.position;
            right = from.right;
            up = from.up;
            front = from.forward;
            lens = Mathf.Tan(c.fieldOfView * Mathf.Deg2Rad / 2);
        }

        /// <summary>拍头开始带特效：从现在起 span 秒。挥得够快才看得见</summary>
        public void Light(int who, int burst, float now, float span)
        {
            if (burst < 0) return;
            var arc = arcs[who];
            if (arc.Until < now) (arc.From, arc.Seed) = (now, UnityEngine.Random.Range(0f, 50f));
            arc.Kind = burst;
            arc.Until = Mathf.Max(arc.Until, now + span);
        }

        /// <summary>这个人的拍头带着特效，或者还没收完</summary>
        public bool Lit(int who, float now) => now < arcs[who].Until + Keep;

        /// <summary>每帧记一下拍头在哪：tip 顶端，low 下沿</summary>
        public void Sweep(int who, Vector3 tip, Vector3 low, float now, float dt)
        {
            if (dt <= 0) return;
            var arc = arcs[who];
            var p = Vector3.Lerp(low, tip, 0.75f);
            var pace = arc.Count > 0 ? Vector3.Distance(p, arc.Stops[arc.Head].P) / dt : 0;
            // 换人、换位的那一帧会瞬移，从头记
            if (pace > 160) (arc.Count, pace) = (0, 0);
            arc.Head = (arc.Head + 1) % Room;
            arc.Count = Mathf.Min(Room, arc.Count + 1);
            arc.Stops[arc.Head] = new Stop { P = p, T = now, Fast = Mathf.Clamp01((pace - 7) / 12) };
        }

        /// <summary>碰球。who：谁打的，-1 是没人挥拍（只看特效）；burst：KindOf 给的；power：0–1，越快越大；perfect：再大一档</summary>
        public void Strike(int who, int burst, Vector3 p, Vector3 way, float now, float power, bool perfect)
        {
            if (burst < 0) return;
            var span = Span(p);
            // 往球在画面上飞去的那边冲，要按透视算
            Vector2 from = Seen(p), to = Seen(p + way.normalized * 3);
            next = (next + 1) % hits.Length;
            hits[next] = new Hit
            {
                P = p,
                Kind = burst,
                Best = perfect,
                Turn = Mathf.Atan2(to.y - from.y, to.x - from.x),
                Wide = Mathf.Clamp(Mathf.Lerp(1.25f, 1.75f, power) * (perfect ? 1.3f : 1), span * (perfect ? 0.22f : 0.18f), span * (perfect ? 0.31f : 0.24f)),
                Flip = UnityEngine.Random.value < 0.5f ? 1 : -1,
                Hold = perfect ? 0.05f : 0.033f,
                Seed = UnityEngine.Random.Range(0f, 50f)
            };
            if (who < 0) return;
            // 碰到球就不再续了，收拍不带特效
            var arc = arcs[who];
            if (arc.Until < now) (arc.From, arc.Seed) = (now - Keep, hits[next].Seed);
            (arc.Kind, arc.Until) = (burst, now);
        }

        /// <summary>不是杀球、但打正了：小小一下，前面几根短尖，两三帧就没。wide：多大，米</summary>
        public void Tick(Vector3 p, Vector3 way, float wide)
        {
            Vector2 from = Seen(p), to = Seen(p + way.normalized * 3);
            next = (next + 1) % hits.Length;
            hits[next] = new Hit
            {
                P = p,
                Small = true,
                Turn = Mathf.Atan2(to.y - from.y, to.x - from.x),
                Wide = Mathf.Min(wide, Span(p) * 0.12f),
                Flip = UnityEngine.Random.value < 0.5f ? 1 : -1,
                Hold = 0.017f,
                Seed = UnityEngine.Random.Range(0f, 50f)
            };
        }

        /// <summary>real：真实过了多久；now：和 Sweep 同一个钟（定格的时候不走）；ball：球在哪，看不见的时候给 null</summary>
        public void Update(float real, float now, Vector3? ball)
        {
            for (var i = 0; i < arcs.Length; i++) if (Lit(i, now)) Wind(arcs[i], now);
            for (var i = 0; i < hits.Length; i++) if (hits[i].T < Done) Draw(ref hits[i], real);
            if (count[0] > 0) material.SetVector(BallId, ball is { } b ? new Vector4(b.x, b.y, b.z, Gap) : Vector4.zero);
            Send();
        }

        /// <summary>全部收走</summary>
        public void Calm()
        {
            for (var i = 0; i < hits.Length; i++) hits[i].T = Done;
            foreach (var a in arcs) (a.Count, a.Until) = (0, -1);
            for (var i = 0; i < Layers; i++) count[i] = 0;
            Send();
        }

        public void Dispose()
        {
            UnityEngine.Object.DestroyImmediate(mesh);
            UnityEngine.Object.DestroyImmediate(material);
            UnityEngine.Object.DestroyImmediate(holder);
        }

        // ———— 碰球那一下

        void Draw(ref Hit h, float real)
        {
            h.T += real;
            var pace = Pace[h.Kind];
            var life = h.Small ? 0.13f : h.Best ? pace.Best : pace.Life;
            var t = h.T - h.Hold;
            if (t >= life)
            {
                h.T = Done;
                return;
            }
            (kind, best, seed, unit, turn, flip, at) = (h.Kind, h.Best, h.Seed, h.Wide, h.Turn, h.Flip, h.P);
            float cos = Mathf.Cos(turn) * unit, sin = Mathf.Sin(turn) * unit;
            ax = right * cos + up * sin;
            ay = (up * cos - right * sin) * flip;
            // 定住的那一两帧是小而白的；放开以后一张一张地换，比屏幕慢，才像画的
            hot = t < 0;
            var n = hot ? 0 : Mathf.FloorToInt(t * pace.Rate) + 1;
            t = Mathf.Min(life, n / pace.Rate);
            switch (kind)
            {
                case Bolt: Sparks(n); break;
                case Petal: Bloom(t, life); break;
                case Frost: Crystal(n, t, life); break;
                case Star: Stars(t, life); break;
                case Ink: Splash(t, life); break;
                default: Spikes(t, life, h.Small); break;
            }
        }

        /// <summary>一整块炸开的尖角。corners：几个角；wild：长短多乱；gone：从中间空掉多少</summary>
        void Nova(float size, int corners, float wild, float gone, float salt, int top = 4, float lean = 0)
        {
            var x = Dir(lean) * size;
            Piece(at - x, at + x, unit * size, Burst, top, corners + wild, gone, salt);
        }

        /// <summary>普通：一大块往前冲的尖角，从中间空掉，剩下的尖往外甩。最短、最干脆</summary>
        void Spikes(float t, float life, bool small)
        {
            var open = hot ? 0.5f : Over(t / 0.05f);
            var gone = Part(0.03f, life * 0.95f, t);
            if (gone < 1) Nova(0.47f * open, best ? 11 : small ? 7 : 9, 0.55f, hot ? 0 : gone, seed);
            if (hot || small) return;
            var many = best ? Fan.Length : 6;
            for (var i = 0; i < many; i++)
            {
                var ang = Fan[i] + (H(i) - 0.5f) * 0.16f;
                var ahead = Mathf.Abs(ang) < 0.75f;
                var off = Part(0.02f, life * (0.75f + 0.25f * H(i + 40)), t);
                float head = (0.36f + 0.2f * H(i + 20)) * (ahead ? 1.15f : 0.9f) * (0.8f + 0.3f * Out(off)), root = Mathf.Lerp(0.24f, head, off * off);
                if (off > 0 && head - root > 0.02f) Piece(Polar(ang, root), Polar(ang, head), unit * (i % 3 == 0 ? 0.04f : 0.026f) * (1 - 0.6f * off), Kite, 3, 0.25f, 0, H(i + 50));
            }
        }

        /// <summary>雷：没有长大的过程，第一张就是满的；一张一个样子，从根上断开，剩几截在外面跳</summary>
        void Sparks(int n)
        {
            var j = Jolts[Mathf.Min(n, Jolts.Length - 1)];
            if (n <= 2) Glow(0.46f, 0.4f);
            // 正中间乱炸的一团，一张换一个样子
            if (n < 3) Nova(n switch { 0 => 0.2f, 1 => 0.27f, _ => 0.25f }, 7 + n, 0.8f, n == 2 ? 0.5f : 0, seed + n * 13, 4, n * 1.7f);
            var many = best ? 6 : 4;
            for (var i = 0; i < many; i++)
            {
                // 快没的时候隔一张少一根
                if (n > 3 && (i + n) % 2 == 0) continue;
                var salt = i * 23 + n * 7;
                var ang = Ways[i] + (H(salt) - 0.5f) * 0.3f;
                var reach = (0.5f + 0.14f * H(salt + 1)) * (i < 2 ? 1.1f : 0.72f);
                Zig(ang, reach * j.x, reach * j.y, j.z * (i < 2 ? 1 : 0.7f), salt + 2);
                if (n < 1 || n > 2 || i > 2) continue;
                // 从折角上岔出去一根
                var knee = path[3];
                Piece(knee, knee + Dir(ang + (H(salt + 3) < 0.5f ? 0.7f : -0.7f)) * 0.17f, unit * j.z * 0.5f, Kite, 3, 0, 0, 0);
            }
        }

        /// <summary>一根折线：根上粗，头上尖成一根针，长折和短折交替</summary>
        void Zig(float ang, float from, float to, float thick, int salt)
        {
            const int Joints = 6;
            var side = H(salt) < 0.5f ? 1 : -1;
            float cos = Mathf.Cos(ang), sin = Mathf.Sin(ang), far = to - from;
            for (var j = 0; j <= Joints; j++)
            {
                var end = j == 0 || j == Joints;
                // 一去一回：去的长、回的短，才像劈出来的
                var f = (j + (end ? 0 : j % 2 == 0 ? -0.32f : 0.22f) + (end ? 0 : (H(salt + j) - 0.5f) * 0.3f)) / Joints;
                var r = from + far * f;
                var off = end ? 0 : side * (j % 2 == 0 ? 1 : -1) * (0.05f + 0.06f * H(salt + j + 5)) * far * (1.2f - 0.5f * f);
                path[j] = On(cos * r - sin * off, sin * r + cos * off);
                girth[j] = unit * thick * (1 - f) * (j == 0 && from > 0.1f ? 0.3f : 1);
            }
            Strip(Joints + 1, 0, 0, 0, 3);
        }

        /// <summary>樱花：一整朵拧着打开；停一下，再一瓣一瓣松开，翻着面往球飞的那边飘走。最慢、最软</summary>
        void Bloom(float t, float life)
        {
            var open = hot ? 0.5f : Over(t / 0.1f);
            if (!hot && t < 0.12f) Glow(0.46f, 0.22f);
            for (var i = 0; i < 5; i++)
            {
                var off = Part(0.13f + 0.022f * i, life, t);
                var ang = i * 1.2566f - 0.9f * (1 - Mathf.Min(1, open)) + off * (0.4f + 0.5f * H(i));
                var size = 0.36f * (0.94f + 0.12f * H(i + 5)) * open * (1 - 0.55f * off * off);
                var root = Polar(ang, 0.05f + 0.2f * Out(off)) + ax * (0.16f * off * off) - up * (0.14f * unit * off * off);
                var flat = hot ? 1 : Mathf.Cos(off * (3.5f + 3 * H(i + 15)));
                Piece(root, root + Dir(ang + 0.1f + off * (1 + H(i + 10))) * size, unit * size * 0.46f * flat * (1 - off * off), Leaf, 4);
            }
            if (hot) return;
            // 花心的几根蕊，花一松就没
            var heart = Part(0.06f, 0.16f, t);
            if (heart < 1) for (var i = 0; i < 5; i++) Piece(Polar(0.628f + i * 1.2566f, 0.03f + 0.08f * heart), Polar(0.628f + i * 1.2566f, 0.13f), unit * 0.012f, Drop, 1);
            var many = best ? 11 : 6;
            for (var i = 0; i < many; i++)
            {
                var a = Part(0.02f + 0.05f * H(i + 20), life * (0.8f + 0.2f * H(i + 28)), t);
                if (a <= 0 || a >= 1) continue;
                // 一多半顺着球路飘，剩下的散在四周
                var ang = i % 3 < 2 ? (H(i + 36) - 0.5f) * 1.7f : 1.2f + (i + H(i + 36)) * 3.9f / many;
                var size = (0.08f + 0.06f * H(i + 44)) * (1 - a * a);
                var p = Polar(ang + 0.5f * a, 0.3f + (i % 3 < 2 ? 0.42f : 0.2f) * Out(a)) - up * (0.2f * unit * a * a);
                Piece(p, p + Dir(ang + 5 * a + i) * size, unit * size * 0.5f * Mathf.Cos(a * 7 + i), Leaf, 3);
            }
        }

        /// <summary>冰：两张就长满，然后一动不动；咔地从中间断开，两截错开往下掉</summary>
        void Crystal(int n, float t, float life)
        {
            const float Crack = 0.13f;
            var grow = n switch { 0 => 0.42f, 1 => 0.82f, 2 => 1.06f, _ => 1f };
            var c = Part(Crack, life, t);
            float late = c * (life - Crack), rest = 1 - c * c;
            if (n > 0 && n < 4) Glow(0.46f, 0.3f);
            // 正中间一颗六角的冰花，把六根连成一整块；断的时候从里面空掉
            var heart = Part(0.07f, Crack + 0.05f, t);
            if (heart < 1) Nova(0.25f * grow, 6, 0, n > 1 ? 0.35f + 0.65f * heart : 0, 0, 4, 0.5236f);
            for (var i = 0; i < 6; i++)
            {
                var ang = 0.5236f + i * 1.0472f + (H(i) - 0.5f) * 0.2f;
                var far = Arms[i] * grow * (0.92f + 0.16f * H(i + 6));
                var mid = Polar(ang, 0.07f + far / 2);
                var thick = unit * (0.02f + far * 0.16f) * Facing(ang);
                if (c <= 0)
                {
                    var x = Dir(ang) * (far / 2);
                    Piece(mid - x, mid + x, thick, Shard, 4);
                }
                else for (var k = 1; k <= 2; k++)
                {
                    // 1 是前半截，甩得远；2 是后半截，几乎直着掉
                    var fall = 4.9f * late * late * (0.7f + 0.8f * H(i * 2 + k + 24));
                    var p = mid + Dir(ang) * ((k == 1 ? 0.12f : 0.03f) * Out(c)) - up * fall;
                    var x = Dir(ang + (H(i * 2 + k + 12) - 0.5f) * 3.2f * c) * (far / 2 * (0.4f + 0.6f * rest));
                    Piece(p - x, p + x, thick * rest, Shard, 3, k);
                }
                // 长的几根两边长小枝，断的时候崩成碎渣
                if (n < 2 || c >= 1 || !best && i != 0 && i != 3 && i != 5) continue;
                for (var s = -1; s <= 1; s += 2)
                {
                    var way = ang + s * (1.05f + 2.4f * c * H(i + 40 + s * 7));
                    var size = 0.3f * far * (1 - c);
                    var p = Polar(ang, 0.09f + far * 0.5f) + Dir(way) * (0.16f * Out(c)) - up * (5.5f * late * late);
                    Piece(p, p + Dir(way) * size, unit * size * 0.2f * Facing(way), Shard, 3);
                }
            }
        }

        /// <summary>星星：一大颗转着弹出来，从中间空成一圈边；五个角再散开、越拉越细，小星星蹦出去</summary>
        void Stars(float t, float life)
        {
            const float Split = 0.12f;
            var pop = hot ? 0.5f : Over(t / 0.08f);
            var spin = 0.9f * (1 - Out(t / 0.12f)) - 0.12f;
            if (!hot && t < 0.1f) Glow(0.44f, 0.3f);
            const float size = 0.42f;
            if (t < Split) Nova(size * pop, 5, 0, hot ? 0 : 0.6f * Out(Part(0.02f, Split, t)), 0, 4, -spin);
            else for (var i = 0; i < 5; i++)
            {
                var off = Part(Split - 0.02f + 0.012f * i, life, t);
                if (off >= 1) continue;
                var ang = i * 1.2566f;
                float from = 0.405f * size + off * 0.36f * size, to = size + (0.1f + 0.08f * Mathf.Cos(ang)) * Out(off);
                Piece(Polar(ang - spin, from), Polar(ang - spin, to), unit * 0.294f * size * (1 - 0.7f * off) * Facing(ang), Fang, 4, Mathf.Lerp(0.34f, 0.24f, off));
            }
            if (hot) return;
            var many = best ? 9 : 5;
            for (var i = 0; i < many; i++)
            {
                var a = Part(0.015f + 0.05f * H(i + 10), life * (0.8f + 0.2f * H(i + 18)), t);
                if (a <= 0 || a >= 1) continue;
                var ang = i % 2 == 0 ? (H(i + 26) - 0.5f) * 1.6f : 1 + (i + H(i + 26)) * 4.3f / many;
                var little = (0.045f + 0.04f * H(i + 34)) * Mathf.Min(1, 1.6f * (1 - a)) * Mathf.Min(1, a * 8);
                var p = Polar(ang, 0.26f + (i % 2 == 0 ? 0.4f : 0.24f) * Out(a)) - up * (0.16f * unit * a * a);
                var x = Dir(ang + 4 * a) * little;
                Piece(p - x, p + x, unit * little, Pip, 4);
            }
        }

        /// <summary>泼墨：啪的一摊，边上甩出一圈长短不一的墨脚，往前的最长；中间空掉，墨脚断成点往下掉</summary>
        void Splash(float t, float life)
        {
            var grow = hot ? 0.5f : Over(t / 0.07f);
            var gone = Mathf.Pow(Part(0.05f, life * 0.62f, t), 0.8f);
            var many = best ? 11 : 8;
            for (var i = 0; i < many; i++)
            {
                var ang = (i + (H(i + 20) - 0.5f) * 0.6f) * 6.2832f / many;
                var ahead = Mathf.Cos(ang);
                var reach = (0.3f + 0.1f * H(i + 26) * (i % 2 == 0 ? 1 : 0.2f)) * (1 + 0.5f * Mathf.Max(0, ahead) * ahead - 0.12f * Mathf.Max(0, -ahead));
                var fat = 0.026f + 0.022f * H(i + 44);
                // 脖子先从根上断，剩下圆的那一头往外飞、往下掉
                var cut = Part(0.05f + 0.03f * H(i + 32), 0.2f, t);
                var late = Part(0.16f, life * (0.75f + 0.25f * H(i + 38)), t);
                var size = unit * fat * (hot ? 0.8f : 1) * (1 - late * late);
                var head = hot ? Polar(ang, reach * 0.5f) : Fling(ang, reach, t);
                if (cut < 1)
                {
                    Piece(Polar(ang, Mathf.Lerp(0.12f, reach * 0.8f, cut)), head + (head - at).normalized * size, size, Drop, 4);
                    continue;
                }
                var way = (head - Fling(ang, reach, t - 0.02f)).normalized;
                Piece(head - way * (size * 2.2f), head + way * size, size, Drop, 4);
            }
            if (gone >= 1) return;
            // 中间这一摊，往前鼓一点
            var blot = Dir(0) * (0.27f * grow);
            var mid = ax * 0.03f;
            Piece(at + mid - blot, at + mid + blot, unit * 0.27f * grow, Splat, 4, 0, hot ? 0 : gone, seed);
        }

        /// <summary>甩出去的墨点 t 秒的时候在哪：先冲，再往下掉</summary>
        Vector3 Fling(float ang, float reach, float t)
        {
            var late = Mathf.Max(0, t - 0.09f);
            return Polar(ang, reach * Over(t / 0.09f) + 0.14f * Part(0.09f, 0.4f, t)) - up * (3.6f * late * late);
        }

        // ———— 挥拍：碰球前几帧，拍头后面带出一点。各带各的东西

        void Wind(Arc arc, float now)
        {
            const int N = 9;
            float to = Mathf.Min(now, arc.Until), from = Mathf.Max(now - Keep, arc.From), fast = 0;
            if (arc.Count < 2 || to - from < 0.01f) return;
            for (var j = 0; j < N; j++)
            {
                Past(arc, Mathf.Lerp(to, from, j / (N - 1f)), out path[j], out var pace);
                fast = Mathf.Max(fast, pace);
            }
            if (fast < 0.05f) return;
            (kind, seed, hot, best) = (arc.Kind, arc.Seed, false, false);
            var span = Span(path[0]);
            unit = Mathf.Clamp(1.2f, span * 0.18f, span * 0.24f) * fast * Mathf.Clamp01((now - arc.From) / 0.045f + 0.3f);
            if (kind == Plain || kind == Ink || kind == Bolt)
            {
                var pose = (int)(now * 24) % 64 * 11;
                for (var j = 0; j < N; j++)
                {
                    var f = j / (N - 1f);
                    // 普通是细细一笔，墨是粗细不匀的一笔，雷是乱折的
                    girth[j] = unit * (kind == Ink ? 0.05f * (0.75f + 0.5f * H(j)) : 0.022f) * Mathf.Sqrt(Mathf.Clamp01(f / 0.15f)) * (1 - f);
                    if (kind == Bolt && j > 0) path[j] += (right * (H(pose + j) - 0.5f) + up * (H(pose + j + 5) - 0.5f)) * (0.2f * unit);
                }
                Strip(N, kind == Bolt ? 0 : 1.2f, 0, seed, kind == Ink ? 4 : 3);
                return;
            }
            for (var j = 1; j < N - 1; j += kind == Star ? 3 : 2)
            {
                var f = j / (N - 1f);
                var back = (path[j + 1] - path[j - 1]).normalized;
                var p = path[j];
                if (kind == Petal)
                {
                    var size = unit * 0.1f * (1 - 0.5f * f);
                    Piece(p, p + back * size, size * 0.42f * Mathf.Cos(j * 1.7f + now * 20), Leaf, 3);
                }
                else if (kind == Frost)
                {
                    var side = Vector3.Cross(back, eye - p).normalized * (j % 4 == 1 ? 0.8f : -0.8f);
                    var size = unit * 0.15f * (1 - 0.6f * f);
                    Piece(p, p + (back + side).normalized * size, size * 0.2f, Shard, 4);
                }
                else
                {
                    var size = unit * 0.055f * (1 - 0.6f * f);
                    Piece(p - back * size, p + back * size, size, Pip, 3);
                }
            }
        }

        /// <summary>拍头 when 那一刻在哪、挥得多快。比记得的还早，就给最早的那个</summary>
        static void Past(Arc arc, float when, out Vector3 p, out float fast)
        {
            for (var i = 0; i < arc.Count - 1; i++)
            {
                ref readonly var b = ref arc.At(i);
                ref readonly var c = ref arc.At(i + 1);
                if (when < c.T) continue;
                var u = Mathf.Clamp01((b.T - when) / Mathf.Max(1e-5f, b.T - c.T));
                p = Curve(arc.At(i - 1).P, b.P, c.P, arc.At(i + 2).P, u);
                fast = Mathf.Lerp(b.Fast, c.Fast, u);
                return;
            }
            ref readonly var last = ref arc.At(arc.Count - 1);
            p = last.P;
            fast = last.Fast;
        }

        static Vector3 Curve(Vector3 a, Vector3 b, Vector3 c, Vector3 d, float u)
        {
            float u2 = u * u, u3 = u2 * u;
            return a * (-0.5f * u3 + u2 - 0.5f * u) + b * (1.5f * u3 - 2.5f * u2 + 1) + c * (-1.5f * u3 + 2 * u2 + 0.5f * u) + d * (0.5f * u3 - 0.5f * u2);
        }

        // ———— 小工具

        static float Part(float from, float to, float t) => Mathf.Clamp01((t - from) / (to - from));
        /// <summary>先快后慢</summary>
        static float Out(float u)
        {
            u = 1 - Mathf.Clamp01(u);
            return 1 - u * u * u;
        }
        /// <summary>冲过头一点再收回来</summary>
        static float Over(float u)
        {
            u = Mathf.Clamp01(u) - 1;
            return 1 + u * u * (2.4f * u + 1.4f);
        }
        /// <summary>这一下里第 i 个随机数，每帧都一样</summary>
        float H(int i)
        {
            var s = Mathf.Sin((seed + i) * 127.1f) * 43758.5453f;
            return s - Mathf.Floor(s);
        }
        /// <summary>这一点上，画面从上到下是多少米</summary>
        float Span(Vector3 p) => 2 * Vector3.Distance(eye, p) * lens;
        /// <summary>这一点在画面上的位置，按透视算</summary>
        Vector2 Seen(Vector3 p)
        {
            var way = p - eye;
            var deep = Mathf.Max(0.3f, Vector3.Dot(way, front));
            return new Vector2(Vector3.Dot(way, right) / deep, Vector3.Dot(way, up) / deep);
        }
        /// <summary>x 顺着球路，y 横着，1 是这一下的大小</summary>
        Vector3 On(float x, float y) => at + ax * x + ay * y;
        Vector3 Dir(float ang) => ax * Mathf.Cos(ang) + ay * Mathf.Sin(ang);
        Vector3 Polar(float ang, float r) => at + Dir(ang) * r;
        /// <summary>亮的那一面总朝画面上方</summary>
        float Facing(float ang) => Mathf.Cos(turn + flip * ang) < 0 ? -1 : 1;

        // ———— 铺网格

        /// <summary>从 a 到 b 的一片。thick：半宽，负的就是翻个面；top：画到第几层，小片不用画满</summary>
        void Piece(Vector3 a, Vector3 b, float thick, int shape, int top, float more = 0, float gone = 0, float salt = 0)
        {
            var x = b - a;
            float far = x.magnitude, wide = Mathf.Abs(thick);
            if (far < 0.004f || wide < 0.002f) return;
            var y = Vector3.Cross(x, eye - (a + b) / 2).normalized * thick;
            var size = far / wide;
            for (var i = 0; i < top; i++) Put(i, a - y, b - y, b + y, a + y, 0, size, size, shape, new Vector3(more, gone, salt));
        }

        /// <summary>沿着 path 前 n 个点铺一条，半宽在 girth</summary>
        void Strip(int n, float more, float gone, float salt, int top)
        {
            Vector3 p0 = default, y0 = default;
            for (var i = 0; i < n; i++)
            {
                var p = path[i];
                var after = (i < n - 1 ? path[i + 1] - p : p - path[i - 1]).normalized;
                var before = i > 0 ? (p - path[i - 1]).normalized : after;
                var y = Vector3.Cross(before + after, eye - p).normalized;
                // 拐角的地方补宽一点，折线才不会一折就变细
                y *= girth[i] / Mathf.Max(0.55f, Vector3.Dot(y, Vector3.Cross(after, eye - p).normalized));
                if (i > 0) for (var k = 0; k < top; k++) Put(k, p0 - y0, p - y, p + y, p0 + y0, (i - 1) / (n - 1f), i / (n - 1f), 1, Brush, new Vector3(more, gone, salt));
                p0 = p;
                y0 = y;
            }
        }

        /// <summary>映在周围的一点光，只加亮。要最先画，垫在下面</summary>
        void Glow(float size, float much)
        {
            size *= unit;
            Vector3 x = right * size, y = up * size;
            Put(0, at - x - y, at + x - y, at + x + y, at - x + y, 0, 2, 2, Halo, new Vector3(much, 0, 0));
        }

        void Put(int layer, Vector3 a, Vector3 b, Vector3 c, Vector3 d, float x0, float x1, float size, int shape, Vector3 rest)
        {
            var n = count[layer];
            var to = list[layer];
            if (n + 4 > to.Length) return;
            // 24 往后是定住那一下的白；最外一层不变白，剪影才清楚
            var tone = new Vector4((hot && layer > 0 ? 24 : kind * 4) + layer, rest.x, rest.y, rest.z);
            to[n] = new Corner { P = a, A = new Vector4(x0, -1, size, shape), B = tone };
            to[n + 1] = new Corner { P = b, A = new Vector4(x1, -1, size, shape), B = tone };
            to[n + 2] = new Corner { P = c, A = new Vector4(x1, 1, size, shape), B = tone };
            to[n + 3] = new Corner { P = d, A = new Vector4(x0, 1, size, shape), B = tone };
            count[layer] = n + 4;
        }

        /// <summary>四层依次接在一起送出去：先全部的外层，最后全部的芯</summary>
        void Send()
        {
            const MeshUpdateFlags Quiet = MeshUpdateFlags.DontRecalculateBounds | MeshUpdateFlags.DontValidateIndices | MeshUpdateFlags.DontNotifyMeshUsers;
            var all = 0;
            for (var i = 0; i < Layers; i++)
            {
                if (count[i] > 0) mesh.SetVertexBufferData(list[i], 0, all, count[i], 0, Quiet);
                all += count[i];
                count[i] = 0;
            }
            if (all == shown) return;
            mesh.SetSubMesh(0, new SubMeshDescriptor(0, all / 4 * 6) { bounds = mesh.bounds, vertexCount = all }, Quiet);
            paint.enabled = all > 0;
            shown = all;
        }
    }
}
