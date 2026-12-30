// 杀球特效：蓄力收拢 → 碰球那一下定住 → 炸开 → 从中间烂掉；球后面一条有墨边的带子；落地再炸一下。
// 普通的一套，球拍自带的六套。每套自己的形状、带子、小碎片怎么动。为什么这么做、每一段多长，见 docs/smash-effects.md

using System;
using System.Threading.Tasks;
using Badie.Draw;
using UnityEngine;

namespace Badie.Scene
{
    public sealed partial class Fx
    {
        /// <summary>和 Racket.Burst 对应，空的是普通杀球</summary>
        public static readonly string[] Kinds = { "", "flame", "bolt", "petal", "frost", "ink", "star" };
        public static int KindOf(string burst) => Math.Max(0, Array.IndexOf(Kinds, burst ?? ""));

        // 着色器里的编号：20 起是形状，40 是带子
        const float Shapes = 20, Band = 40;

        /// <summary>每套四个颜色：墨线、外层、中层、最亮的芯。最后一行是星星带子多出来的那一条</summary>
        static readonly string[] Tones =
        {
            "#17140f", "#ff3d8b", "#ffd322", "#fff6e8",
            "#2a0a12", "#ff4a1c", "#ffb01f", "#fff3b0",
            "#1c0f45", "#8a4dff", "#ffe93a", "#ffffff",
            "#4a1030", "#ff7fb4", "#ffc9df", "#fff4c0",
            "#0e1d4a", "#46a8ff", "#c4f4ff", "#ffffff",
            "#fff6e8", "#17140f", "#ff3d8b", "#fff6e8",
            "#17140f", "#ff5fb0", "#ffe14a", "#ffffff",
            "#3fe0ff", "#ffffff", "#ffffff", "#ffffff"
        };
        /// <summary>这一套的主色：挥拍的弧光跟着它</summary>
        public static Color Glow(int kind) => Paint.Of(Tones[kind * 4 + (kind == 5 ? 2 : kind is 1 or 2 ? 2 : 1)]);
        static readonly int ShapesId = Shader.PropertyToID("_Shapes"), TonesId = Shader.PropertyToID("_Tones"), BallId = Shader.PropertyToID("_Ball"), PulseId = Shader.PropertyToID("_Pulse");

        Texture2DArray shapes;
        Task<byte[][]> drawing;
        float pulse;

        /// <summary>形状在后台画，开场不等它</summary>
        void Prepare()
        {
            shapes = new Texture2DArray(Blasts.Size, Blasts.Size, Blasts.Count, TextureFormat.RGBA32, true, true) { wrapMode = TextureWrapMode.Clamp, hideFlags = HideFlags.DontSave };
            drawing = Task.Run(Blasts.All);
            var tones = Array.ConvertAll(Tones, x => (Vector4)Paint.Of(x));
            foreach (var l in new[] { under, over })
            {
                l.Material.SetTexture(ShapesId, shapes);
                l.Material.SetVectorArray(TonesId, tones);
            }
        }

        /// <summary>画好了没有。没好之前什么都不画</summary>
        bool Ready
        {
            get
            {
                if (drawing == null) return shapes;
                if (!drawing.IsCompleted) return false;
                var all = drawing.Result;
                drawing = null;
                for (var i = 0; i < all.Length; i++) shapes.SetPixelData(all[i], 0, i);
                shapes.Apply(true, true);
                return true;
            }
        }

        /// <summary>量性能用：形状好了没有；这一帧铺了多少片</summary>
        public bool Warm() => Ready;
        public int Quads => under.Quads;

        /// <summary>球在哪、多大：特效在这里留一个洞，球永远看得见</summary>
        public void Ball(Vector3 p, float radius) => under.Material.SetVector(BallId, new Vector4(p.x, p.y, p.z, radius));

        // ———— 大形状：一次一两个

        struct Big
        {
            public Vector3 P, Way;
            public Blast Shape;
            public int Tone;
            /// <summary>Hold：白着定住多久；From：定住的时候多大（1 = 炸开以后）</summary>
            public float T, Life, Size, Turn, Spin, From, Hold;
            /// <summary>压扁到几成，0 = 不压</summary>
            public float Thin;
            /// <summary>贴地；顺着 Way 转；竖着站在地上</summary>
            public bool Floor, Aim, Stands;
        }
        readonly Big[] bigs = new Big[14];
        int nextBig;

        void Add(in Big b)
        {
            bigs[nextBig] = b;
            nextBig = (nextBig + 1) % bigs.Length;
        }

        // ———— 小碎片：数量封顶，满了就顶掉最早的

        enum Move : byte { Dart, Lick, Jump, Flutter, Chip, Drip, Stain, Bounce, Grow, Burn }
        struct Mote
        {
            public Vector3 P, V;
            public float T, Life, Size, Turn, Spin;
            public Blast Shape;
            public byte Tone;
            public Move Move;
        }
        readonly Mote[] motes = new Mote[96];
        int nextMote;

        void Add(in Mote m)
        {
            motes[nextMote] = m;
            nextMote = (nextMote + 1) % motes.Length;
        }

        static float R(float a, float b) => UnityEngine.Random.Range(a, b);
        /// <summary>冲过头一点再弹回来</summary>
        static float Overshoot(float u) => 1 + 2.7f * (u - 1) * (u - 1) * (u - 1) + 1.7f * (u - 1) * (u - 1);
        /// <summary>这一点上，画面从上到下是多少米</summary>
        float Span(Vector3 p) => 2 * Vector3.Distance(eye, p) * lens;

        // ———— 蓄力：碰球前 0.15 秒，几笔往击球点收

        /// <summary>left：还有多少秒碰到球（真实时间）</summary>
        public void Gather(Vector3 p, float left, int kind)
        {
            const float Long = 0.15f;
            if (left <= 0 || left >= Long || !Ready) return;
            var u = 1 - left / Long;
            var span = Span(p);
            var wide = Mathf.Clamp(0.62f, span * 0.07f, span * 0.13f);
            var shape = kind switch { 1 => Blast.Tongue, 2 => Blast.Zig, 3 => Blast.Petal, 4 => Blast.Shard, 5 => Blast.Drop, 6 => Blast.Star, _ => Blast.Comma };
            var n = kind == 0 ? 5 : 6;
            for (var i = 0; i < n; i++)
            {
                var turn = i * 2 * Mathf.PI / n + 0.5f + (1 - u) * 1.1f;
                var far = wide * (i % 2 == 0 ? 1 : 0.76f) * (1 - u * u * 0.86f);
                var at = p + right * (Mathf.Cos(turn) * far) + up * (Mathf.Sin(turn) * far);
                var size = wide * (kind == 0 ? 0.62f : 0.42f) * Mathf.Sin(Mathf.PI * (0.12f + 0.8f * u));
                Board(under, at, size, kind is 1 ? Mathf.Sin(i * 3 + u * 5) * 0.4f : turn + Mathf.PI - 0.55f, new Vector4(-0.1f, u > 0.8f ? 1 : 0, 1, 1), Shapes + (int)shape, kind);
            }
        }

        // ———— 碰球

        /// <summary>power：0–1，越快越大；perfect：时机正好的那种，更大、多一道长的横切、碎片翻倍</summary>
        public void Strike(Vector3 p, Vector3 way, int kind, float power, bool perfect)
        {
            if (!Ready) return;
            way = way.normalized;
            var span = Span(p);
            // 按画面高限住：近处不许糊一脸，远处也要看得见
            var size = Mathf.Clamp(Mathf.Lerp(0.95f, 1.45f, power) * (perfect ? 1.35f : 1), span * (perfect ? 0.2f : 0.14f), span * (perfect ? 0.32f : 0.24f));
            var hold = perfect ? 0.05f : 0.033f;
            var life = (perfect ? 0.34f : 0.26f) + 0.04f * power;
            var big = new Big { P = p, Way = way, Tone = kind, Size = size, Life = life, Hold = hold, From = 0.6f };
            // 拍面切过去的那一道：和球路垂直。普通的每次都有，自带特效的只有完美的才有，不抢形状
            if (kind == 0 || perfect) Add(new Big { P = p, Way = way, Tone = kind, Shape = Blast.Slash, Aim = true, Turn = Mathf.PI / 2 + 0.12f, Thin = kind == 0 ? 0.8f : 0.5f, Size = size * (perfect ? 1.75f : 1.4f), Life = hold + 0.13f, Hold = hold, From = 0.6f });
            var n = (perfect ? 9 : 4) + (int)(3 * power);
            switch (kind)
            {
                case 0:
                    (big.Shape, big.Aim, big.Size) = (Blast.Crash, true, size * 1.3f);
                    Spray(p, way, size, n, Blast.Sliver, kind, Move.Dart, size * 0.42f, 9, 0.55f, 0.24f);
                    break;
                case 1:
                    (big.Shape, big.Size, big.Life) = (Blast.Blaze, size * 1.12f, life + 0.06f);
                    Spray(p, way, size, n, Blast.Tongue, kind, Move.Lick, size * 0.34f, 3.2f, 1.2f, 0.42f);
                    break;
                case 2:
                    (big.Shape, big.Size, big.Life, big.Turn) = (Blast.Thunder, size * 1.15f, life - 0.04f, R(0, 6));
                    Spray(p, way, size, n, Blast.Zig, kind, Move.Jump, size * 0.36f, 5, 1.6f, 0.24f);
                    break;
                case 3:
                    (big.Shape, big.Turn, big.Spin) = (Blast.Blossom, R(0, 1.2f), 2.6f);
                    Spray(p, way, size, n + 4, Blast.Petal, kind, Move.Flutter, size * 0.17f, 4.2f, 1.1f, 0.85f);
                    break;
                case 4:
                    (big.Shape, big.Size, big.From) = (Blast.Crystal, size * 1.08f, 0.42f);
                    Spray(p, way, size, n, Blast.Shard, kind, Move.Chip, size * 0.26f, 6.5f, 0.9f, 0.42f);
                    break;
                case 5:
                    (big.Shape, big.Aim, big.Size) = (Blast.Splat, true, size * 1.1f);
                    Spray(p, way, size, n + 2, Blast.Drop, kind, Move.Drip, size * 0.18f, 4.6f, 0.9f, 0.7f);
                    break;
                default:
                    (big.Shape, big.Turn, big.Spin) = (Blast.Nova, -0.5f, 3);
                    Spray(p, way, size, n, Blast.Star, kind, Move.Bounce, size * 0.2f, 4.2f, 1, 0.8f);
                    break;
            }
            Add(big);
        }

        /// <summary>不是杀球、但打正了：一小下，两三帧就没</summary>
        public void Tick(Vector3 p, Vector3 way, float size)
        {
            if (Ready) Add(new Big { P = p, Way = way, Shape = Blast.Crash, Aim = true, Size = Mathf.Clamp(size, 0, Span(p) * 0.12f), Life = 0.17f, Hold = 0.017f, From = 0.6f });
        }

        /// <summary>从一点往前撒。wild：散得多开</summary>
        void Spray(Vector3 p, Vector3 way, float reach, int n, Blast shape, int tone, Move move, float size, float speed, float wild, float life)
        {
            for (var i = 0; i < n; i++)
            {
                // 在画面上均匀散开，不全挤在球路上
                var turn = i * 2.4f + R(-0.3f, 0.3f);
                var aside = (right * Mathf.Cos(turn) + up * Mathf.Sin(turn)) * wild;
                var v = (way * 0.75f + aside).normalized * (speed * R(0.6f, 1.15f));
                // 从大形状的边上冒出来，不压在它脸上
                Add(new Mote { P = p + v.normalized * (reach * R(0.3f, 0.46f)), V = v, T = -0.07f, Life = life * R(0.75f, 1.1f), Size = size * R(0.7f, 1.2f), Turn = R(0, 6), Spin = R(5, 11) * (i % 2 == 0 ? 1 : -1), Shape = shape, Tone = (byte)tone, Move = move });
            }
        }

        // ———— 落地

        /// <summary>贴着地炸一圈，中间空着：看得见球、看得见线。旁边站起来几样矮的</summary>
        public void Land(Vector3 p, Vector3 way, int kind, float power, bool perfect)
        {
            if (!Ready) return;
            p.y = 0;
            way.y = 0;
            way = way.sqrMagnitude < 1e-4f ? Vector3.forward : way.normalized;
            // 对面底线那么远也看得清；贴在地上是扁的，可以比碰球那下大
            var span = Span(p);
            var size = Mathf.Clamp(Mathf.Lerp(1.15f, 1.6f, power) * (perfect ? 1.35f : 1), span * (perfect ? 0.27f : 0.2f), span * (perfect ? 0.5f : 0.38f));
            var ground = new Big { P = p + Vector3.up * 0.012f, Way = way, Tone = kind, Floor = true, Aim = true, Size = size, Life = perfect ? 0.38f : 0.3f, Hold = 0.033f, From = 0.45f };
            var n = (perfect ? 7 : 4) + (int)(2 * power);
            switch (kind)
            {
                case 0:
                    ground.Shape = Blast.Crater;
                    Crown(p, way, n, Blast.Sliver, kind, Move.Dart, size * 0.24f, 4.4f, 0.26f);
                    break;
                case 1:
                    (ground.Shape, ground.Spin) = (Blast.Corona, 2.2f);
                    Circle(p, n, Blast.Tongue, kind, Move.Burn, size * 0.33f, size * 0.33f, 0.5f);
                    break;
                case 2:
                    (ground.Shape, ground.Turn) = (Blast.Thunder, R(0, 6));
                    // 从上面劈下来的一道，只亮一下
                    Add(new Big { P = p, Tone = kind, Shape = Blast.Zig, Stands = true, Size = size * (perfect ? 1.25f : 0.95f), Life = 0.17f, Hold = 0.033f, From = 0.8f });
                    Crown(p, way, n - 1, Blast.Zig, kind, Move.Jump, size * 0.24f, 2.6f, 0.26f);
                    break;
                case 3:
                    (ground.Shape, ground.Spin) = (Blast.Blossom, 1.8f);
                    Crown(p, way, n + 4, Blast.Petal, kind, Move.Flutter, size * 0.13f, 3.4f, 0.9f);
                    break;
                case 4:
                    ground.Shape = Blast.Crystal;
                    Circle(p, n, Blast.Shard, kind, Move.Grow, size * 0.32f, size * 0.42f, 0.44f);
                    break;
                case 5:
                    (ground.Shape, ground.Life) = (Blast.Splat, ground.Life + 0.16f);
                    Crown(p, way, n + 2, Blast.Drop, kind, Move.Drip, size * 0.13f, 3.6f, 0.6f);
                    break;
                default:
                    (ground.Shape, ground.Spin) = (Blast.Nova, 2.4f);
                    Crown(p, way, n, Blast.Star, kind, Move.Bounce, size * 0.17f, 3.4f, 0.85f);
                    break;
            }
            Add(ground);
        }

        /// <summary>像水冠一样往上往外溅</summary>
        void Crown(Vector3 p, Vector3 way, int n, Blast shape, int tone, Move move, float size, float speed, float life)
        {
            for (var i = 0; i < n; i++)
            {
                var turn = i * 2 * Mathf.PI / n + R(-0.2f, 0.2f);
                var v = new Vector3(Mathf.Cos(turn), R(0.8f, 1.5f), Mathf.Sin(turn)) + way * 0.45f;
                v *= speed * R(0.7f, 1.05f) / 1.5f;
                Add(new Mote { P = p + new Vector3(v.x, 0, v.z).normalized * (size * 1.1f) + Vector3.up * 0.04f, V = v, T = -0.02f, Life = life * R(0.75f, 1.1f), Size = size * R(0.75f, 1.15f), Turn = R(0, 6), Spin = R(5, 11) * (i % 2 == 0 ? 1 : -1), Shape = shape, Tone = (byte)tone, Move = move });
            }
        }

        /// <summary>绕着落点站一圈：火苗、冰锥</summary>
        void Circle(Vector3 p, int n, Blast shape, int tone, Move move, float ring, float size, float life)
        {
            for (var i = 0; i < n; i++)
            {
                var turn = i * 2 * Mathf.PI / n + R(-0.25f, 0.25f);
                var out_ = new Vector3(Mathf.Cos(turn), 0, Mathf.Sin(turn));
                Add(new Mote { P = p + out_ * ring, V = (out_ * 0.55f + Vector3.up).normalized, T = -0.016f * (i % 3), Life = life * R(0.8f, 1.1f), Size = size * R(0.7f, 1.2f), Turn = R(0, 6), Shape = shape, Tone = (byte)tone, Move = move });
            }
        }

        // ———— 每帧

        void Smashes(float dt)
        {
            if (shapes == null) return;
            pulse = (pulse + dt) % 600;
            under.Material.SetFloat(PulseId, pulse);
            // 从最早的画起：后放的盖在先放的上面
            for (var i = 0; i < bigs.Length; i++)
            {
                ref var b = ref bigs[(nextBig + i) % bigs.Length];
                if (b.T < b.Life) Draw(ref b, dt);
            }
            for (var i = 0; i < motes.Length; i++) if (motes[i].T < motes[i].Life) Draw(ref motes[i], dt);
        }

        /// <summary>全部收走</summary>
        public void Calmly()
        {
            Array.Clear(bigs, 0, bigs.Length);
            Array.Clear(motes, 0, motes.Length);
        }

        void Draw(ref Big b, float dt)
        {
            b.T += dt;
            if (b.T < 0 || b.T >= b.Life) return;
            float flash = b.T < b.Hold ? 1 : 0, open = Mathf.Clamp01((b.T - b.Hold) / 0.07f);
            var scale = flash > 0 ? b.From : Mathf.LerpUnclamped(b.From, 1, Overshoot(open)) * (1 + 0.05f * (b.T - b.Hold) / b.Life);
            // 炸到头就开始从中间空：四分之一的时间到顶，剩下的都在退。先快后慢，后面的球和对手马上露出来
            var gone = Mathf.Pow(Mathf.Clamp01((b.T - b.Hold - 0.02f) / (b.Life - b.Hold - 0.02f)), 0.72f);
            var c = new Vector4(-0.08f + 1.08f * gone, flash, 1, 1);
            var turn = b.Turn;
            // 花和星星：转得快、停得也快
            if (b.Spin != 0) turn += b.Spin * 0.3f * (1 - Mathf.Exp(-b.T * 9));
            // 闪电一格一格地换样子，不是转过去的
            if (b.Shape == Blast.Thunder)
            {
                var frame = Mathf.Floor(b.T / 0.042f);
                turn += frame * 2.17f;
                if (frame % 3 == 2) c.y = 1;
            }
            if (b.Stands)
            {
                // 闪电：尖朝下插在落点上
                var tall = b.Size * scale;
                Face(under, b.P + Vector3.up * (tall * 0.46f), Vector3.down * tall, right * (tall * 0.8f), c, Shapes + (int)b.Shape, b.Tone);
                return;
            }
            var size = b.Size * scale;
            if (b.Floor)
            {
                var x = Quaternion.AngleAxis(-turn * Mathf.Rad2Deg, Vector3.up) * (b.Aim ? b.Way : Vector3.right);
                Face(under, b.P, x * size, Vector3.Cross(x, Vector3.up) * size, c, Shapes + (int)b.Shape, b.Tone);
                return;
            }
            if (b.Aim) turn += Heading(b.Way);
            if (b.Thin > 0)
            {
                float cos = Mathf.Cos(turn), sin = Mathf.Sin(turn);
                Face(under, b.P, (right * cos + up * sin) * size, (up * cos - right * sin) * (size * b.Thin), c, Shapes + (int)b.Shape, b.Tone);
                return;
            }
            Board(under, b.P, size, turn, c, Shapes + (int)b.Shape, b.Tone);
        }

        /// <summary>这个方向在画面上朝哪（弧度）</summary>
        float Heading(Vector3 way) => Mathf.Atan2(Vector3.Dot(way, up), Vector3.Dot(way, right));

        /// <summary>顺着 along 摆、面朝镜头</summary>
        void Along(Vector3 at, Vector3 along, float tall, float wide, Vector4 c, float kind, float tone)
        {
            var side = Vector3.Cross(along, eye - at);
            if (side.sqrMagnitude < 1e-8f) return;
            Face(under, at, along * tall, side.normalized * wide, c, kind, tone);
        }

        void Draw(ref Mote m, float dt)
        {
            m.T += dt;
            if (m.T < 0 || m.T >= m.Life) return;
            float u = m.T / m.Life, kind = Shapes + (int)m.Shape;
            // 出来得快，收得也干脆：不淡出，烂掉或者缩没
            var size = m.Size * Mathf.Min(1, 0.35f + m.T / 0.05f);
            var c = new Vector4(-0.1f, m.T < 0.017f ? 1 : 0, 1.4f, 1);
            var late = Mathf.Clamp01((u - 0.45f) / 0.55f);
            switch (m.Move)
            {
                case Move.Dart:
                {
                    m.V *= Mathf.Exp(-dt * 7);
                    m.P += m.V * dt;
                    c.x += 1.1f * Mathf.Clamp01((u - 0.2f) / 0.8f);
                    c.z = 0.8f;
                    Along(m.P, m.V.normalized, size, size * 0.8f, c, kind, m.Tone);
                    break;
                }
                case Move.Lick:
                    m.V *= Mathf.Exp(-dt * 4);
                    m.V.y += dt * 9;
                    m.P += m.V * dt;
                    c.x += 1.1f * late;
                    Board(under, m.P, size * (1 - 0.35f * u), Mathf.Sin(m.Turn + m.T * 16) * 0.35f, c, kind, m.Tone);
                    break;
                case Move.Jump:
                {
                    // 一格一跳：0.04 秒换一个地方、换一个角度
                    var frame = (int)(m.T / 0.042f);
                    m.P += m.V * dt;
                    var a = m.Turn + frame * 2.3f;
                    var at = m.P + (right * Mathf.Cos(a * 3) + up * Mathf.Sin(a * 3)) * (size * 0.4f);
                    if (frame % 3 != 2) Board(under, at, size * (1 - 0.4f * u), a, new Vector4(c.x, frame % 2 == 0 ? 1 : 0, 0.8f, 1), kind, m.Tone);
                    break;
                }
                case Move.Flutter:
                {
                    m.V *= Mathf.Exp(-dt * 3.4f);
                    m.V.y -= dt * 2.6f;
                    m.P += (m.V + right * (Mathf.Sin(m.T * 7 + m.Turn) * 0.5f)) * dt;
                    if (m.P.y < 0.02f) m.P.y = 0.02f;
                    // 花瓣是翻着落的：有时候正着、有时候侧着
                    var q = Quaternion.AngleAxis((m.Turn + m.Spin * 0.35f * m.T) * Mathf.Rad2Deg, Vector3.Cross(right, up));
                    var tip = Mathf.Lerp(0.3f, 1, Mathf.Abs(Mathf.Cos(m.T * m.Spin * 0.8f + m.Turn)));
                    size *= Mathf.Min(1, (1 - u) / 0.25f);
                    Face(under, m.P, q * right * size, q * up * (size * tip), c, kind, m.Tone);
                    break;
                }
                case Move.Chip:
                    m.V *= Mathf.Exp(-dt * 2.4f);
                    m.V.y -= dt * 7;
                    m.P += m.V * dt;
                    c.x += 1.1f * late;
                    Board(under, m.P, size, Heading(m.V) + m.Spin * 0.12f * m.T, c, kind, m.Tone);
                    break;
                case Move.Drip:
                    m.V *= Mathf.Exp(-dt * 1.2f);
                    m.V.y -= dt * 11;
                    m.P += m.V * dt;
                    if (m.P.y < 0.02f)
                    {
                        // 落在地上变成一个点
                        m.P.y = 0.014f;
                        (m.Move, m.Shape, m.T, m.Life, m.Size) = (Move.Stain, Blast.Splat, 0.03f, 0.34f, m.Size * 1.5f);
                        break;
                    }
                    size *= Mathf.Min(1, (1 - u) / 0.2f);
                    Along(m.P, m.V.normalized, size * (1 + m.V.magnitude * 0.08f), size * 0.8f, c, kind, m.Tone);
                    break;
                case Move.Stain:
                    c.x += 1.1f * late;
                    var flat = Quaternion.AngleAxis(m.Turn * Mathf.Rad2Deg, Vector3.up);
                    Face(under, m.P, flat * Vector3.right * size, flat * Vector3.forward * size, c, kind, m.Tone);
                    break;
                case Move.Bounce:
                    m.V.y -= dt * 10;
                    m.P += m.V * dt;
                    if (m.P.y < size * 0.4f && m.V.y < 0)
                    {
                        m.P.y = size * 0.4f;
                        m.V = new Vector3(m.V.x * 0.7f, -m.V.y * 0.6f, m.V.z * 0.7f);
                    }
                    size *= Mathf.Min(1, (1 - u) / 0.22f);
                    Board(under, m.P, size, m.Turn + m.Spin * 0.6f * m.T, c, kind, m.Tone);
                    break;
                case Move.Grow:
                {
                    // 冰锥：一下子顶出来，停住，再从根上碎掉
                    var tall = m.Size * Overshoot(Mathf.Clamp01(m.T / 0.07f));
                    c.x += 1.1f * Mathf.Clamp01((u - 0.5f) / 0.5f);
                    Along(m.P + m.V * (tall * 0.44f), m.V, tall, tall * 0.72f, c, kind, m.Tone);
                    break;
                }
                default:
                {
                    // 火苗：原地窜上来，左右晃着烧完
                    var tall = m.Size * Overshoot(Mathf.Clamp01(m.T / 0.09f)) * (1 + 0.16f * Mathf.Sin(m.T * 34 + m.Turn));
                    c.x += 1.1f * late;
                    var lean = up * 1 + right * (Mathf.Sin(m.T * 18 + m.Turn) * 0.18f);
                    Face(under, m.P + Vector3.up * (tall * 0.4f), right * (tall * 0.86f), lean * tall, c, kind, m.Tone);
                    break;
                }
            }
        }

        // ———— 球后面的带子：每套一种，花样在着色器里

        /// <summary>width：最宽的地方离中线多少米</summary>
        void Ribbon(Trail t, float now, float width)
        {
            if (!Ready) return;
            var list = t.Points;
            var n = list.Count;
            Corner a = default, b = default;
            var kept = Vector3.up;
            for (var i = n - 1; i >= 0; i--)
            {
                var way = Vector3.Cross(list[Mathf.Min(n - 1, i + 1)].p - list[Mathf.Max(0, i - 1)].p, eye - list[i].p);
                way = way.sqrMagnitude < 1e-8f ? kept : way.normalized;
                kept = way;
                // 远近差很多，粗细只差一点：对面杀过来的看得清，到眼前也不糊脸
                way *= Mathf.Min(width * Mathf.Clamp(Vector3.Distance(eye, list[i].p) / 7, 0.3f, 1.3f), Span(list[i].p) * 0.04f);
                var tone = new Vector4((now - list[i].t) / t.Life, list[i].m, t.Seed, 1);
                Corner c = new() { P = list[i].p + way, C = tone, U = new Vector4(1, 0, Band, t.Tone) }, d = new() { P = list[i].p - way, C = tone, U = new Vector4(-1, 0, Band, t.Tone) };
                if (i < n - 1) under.Quad(a, b, c, d);
                a = c;
                b = d;
            }
        }
    }
}
