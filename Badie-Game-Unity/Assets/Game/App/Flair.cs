using System;
using System.Collections.Generic;
using Badie.Scene;
using UnityEngine;
using UnityEngine.UIElements;

namespace Badie.App
{
    /// <summary>撕纸片那一套用的颜色：一屏一个主色，黄的只给下一步</summary>
    public static class Hue
    {
        public static readonly Color Pink = Tone.Of("#ff3d8b"), Ink = Tone.Of("#17140f"), Cream = Tone.Of("#fff6e8"), Yellow = Tone.Of("#ffd322"), Blue = Tone.Of("#6f7fd8"), Night = Tone.Of("#2a0a5e");
        /// <summary>剪报字的几种配法：底色、字色轮着来</summary>
        public static readonly (Color, Color)[] OnPink = { (Ink, Cream), (Cream, Ink), (Ink, Cream), (Cream, Ink) }, OnInk = { (Cream, Ink), (Cream, Ink), (Pink, Ink) }, Gold = { (Yellow, Ink) }, Mixed = { (Cream, Ink), (Yellow, Ink), (Cream, Ink) },
            Icy = { (Cream, Ink), (Blue, Ink), (Ink, Cream) }, White = { (Cream, Ink) }, Versus = { (Cream, Ink), (Yellow, Ink) };
    }

    /// <summary>撕下来的一片纸：奶白的毛边，里面一个颜色，可以印网点或者一行行淡淡的字。角的坐标是整个屏幕上的点</summary>
    public sealed class Paper : VisualElement
    {
        public enum Print { None, Dots, Words }
        readonly Vector2[] edge;
        readonly Color fill;
        readonly float rim, k;
        readonly Print print;
        static Texture2D dots;

        public Paper(Vector2[] corners, Color fill, float k, Print print = Print.None, float rim = 8, float rough = 9, float step = 70, int seed = 7)
        {
            pickingMode = PickingMode.Ignore;
            this.Pin(0, 0, 0, 0);
            (this.fill, this.rim, this.print, this.k) = (fill, rim * k, print, k);
            edge = Jag(corners, rough * k, step * k * 2, seed);
            generateVisualContent += Paint;
            if (print == Print.None) return;
            var over = new VisualElement { pickingMode = PickingMode.Ignore }.Pin(0, 0, 0, 0);
            over.generateVisualContent += Ply;
            Add(over);
        }

        /// <summary>直线中间随机进出一点</summary>
        public static Vector2[] Jag(Vector2[] corners, float rough, float step, int seed)
        {
            var luck = new System.Random(seed);
            float R() => (float)luck.NextDouble() - 0.5f;
            var all = new List<Vector2>();
            for (var i = 0; i < corners.Length; i++)
            {
                Vector2 p = corners[i], q = corners[(i + 1) % corners.Length];
                var d = (q - p).magnitude;
                var n = Mathf.Max(1, Mathf.RoundToInt(d / step));
                for (var j = 0; j < n; j++)
                {
                    var f = j == 0 ? 0 : (j + R() * 0.7f) / n;
                    var o = j == 0 ? 0 : R() * 2 * rough;
                    all.Add(Vector2.Lerp(p, q, f) + new Vector2(p.y - q.y, q.x - p.x) / d * o);
                }
            }
            return all.ToArray();
        }

        public static void Path(Painter2D p, IReadOnlyList<Vector2> at)
        {
            p.BeginPath();
            p.MoveTo(at[0]);
            for (var i = 1; i < at.Count; i++) p.LineTo(at[i]);
            p.ClosePath();
        }
        void Paint(MeshGenerationContext c)
        {
            var p = c.painter2D;
            Path(p, edge);
            if (rim > 0)
            {
                p.strokeColor = Hue.Cream;
                p.lineWidth = rim * 2;
                p.lineJoin = LineJoin.Miter;
                p.Stroke();
            }
            p.fillColor = fill;
            p.Fill();
        }

        /// <summary>印在上面的一层：同一个形状，贴一张能接上的花样</summary>
        void Ply(MeshGenerationContext c)
        {
            var (art, size, turn, alpha) = print == Print.Dots ? (Dots, 128 * k, 24f, 0.17f) : (Resources.Load<Texture2D>("art/print-words"), 1536 * k, -14f, 0.014f);
            if (!art) return;
            var cut = Ears(edge);
            var m = c.Allocate(edge.Length, cut.Count, art);
            var (cos, sin) = (Mathf.Cos(turn * Mathf.Deg2Rad), Mathf.Sin(turn * Mathf.Deg2Rad));
            var tint = print == Print.Dots ? Hue.Ink : Hue.Cream;
            tint.a = alpha;
            foreach (var v in edge)
            {
                var u = new Vector2(v.x * cos + v.y * sin, -v.x * sin + v.y * cos) / size;
                m.SetNextVertex(new Vertex { position = new Vector3(v.x, v.y, Vertex.nearZ), tint = tint, uv = new Vector2(u.x, -u.y * art.width / art.height) });
            }
            foreach (var i in cut) m.SetNextIndex(i);
        }
        static Texture2D Dots
        {
            get
            {
                if (dots) return dots;
                // 128 见方，八乘八格，每格一个角上一个、中间一个
                const int n = 128, cell = 16;
                dots = new Texture2D(n, n, TextureFormat.RGBA32, true) { name = "print dots", hideFlags = HideFlags.HideAndDontSave, wrapMode = TextureWrapMode.Repeat };
                var all = new Color32[n * n];
                for (var i = 0; i < all.Length; i++)
                {
                    var p = new Vector2(i % n % cell + 0.5f - cell / 2f, i / n % cell + 0.5f - cell / 2f);
                    all[i] = new Color32(255, 255, 255, (byte)(255 * Mathf.Clamp01(5 - p.magnitude)));
                }
                dots.SetPixels32(all);
                dots.Apply(true, true);
                return dots;
            }
        }

        /// <summary>把一圈点切成三角：一只耳朵一只耳朵地剪</summary>
        static List<ushort> Ears(Vector2[] at)
        {
            static float Cross(Vector2 a, Vector2 b, Vector2 c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
            var area = 0f;
            for (var i = 0; i < at.Length; i++)
            {
                var (p, q) = (at[i], at[(i + 1) % at.Length]);
                area += p.x * q.y - q.x * p.y;
            }
            var left = new List<int>();
            for (var i = 0; i < at.Length; i++) left.Add(area > 0 ? i : at.Length - 1 - i);
            var cut = new List<ushort>();
            for (var guard = 0; left.Count > 2 && guard < 9999; guard++)
            {
                var done = false;
                for (var i = 0; i < left.Count && !done; i++)
                {
                    int a = left[(i + left.Count - 1) % left.Count], b = left[i], c = left[(i + 1) % left.Count];
                    if (Cross(at[a], at[b], at[c]) <= 0) continue;
                    var clear = true;
                    foreach (var x in left)
                    {
                        if (x == a || x == b || x == c) continue;
                        if (Cross(at[a], at[b], at[x]) >= 0 && Cross(at[b], at[c], at[x]) >= 0 && Cross(at[c], at[a], at[x]) >= 0) { clear = false; break; }
                    }
                    if (!clear) continue;
                    cut.Add((ushort)a);
                    cut.Add((ushort)b);
                    cut.Add((ushort)c);
                    left.RemoveAt(i);
                    done = true;
                }
                if (!done) break;
            }
            return cut;
        }
    }

    /// <summary>剪报字：一个字一张纸片。字母要连写的语言一个词一张</summary>
    public sealed class Rip : VisualElement
    {
        readonly List<VisualElement> bits = new();
        /// <summary>几张纸片</summary>
        public int Count => bits.Count;
        /// <summary>这几个字大概要多宽，几个字高</summary>
        public static float Wide(string s) => Ui.Width(s) * 1.22f + 0.1f;
        public static float Fit(string s, float size, float room) => Mathf.Min(size, room / Wide(s));

        public Rip(string text, float size, (Color, Color)[] tones = null, bool calm = false, int seed = 3)
        {
            pickingMode = PickingMode.Ignore;
            style.flexDirection = FlexDirection.Row;
            style.alignItems = Align.Center;
            style.flexShrink = 0;
            tones ??= Hue.OnPink;
            var luck = new System.Random(seed + text.Length * 31);
            float R() => (float)luck.NextDouble();
            var first = luck.Next(tones.Length);
            var n = 0;
            foreach (var part in Split(text))
            {
                if (part == " ")
                {
                    Add(new VisualElement { pickingMode = PickingMode.Ignore }.Size(size * 0.28f));
                    continue;
                }
                var (back, face) = tones[(first + n++) % tones.Length];
                var big = size * (calm ? 0.94f + R() * 0.1f : 0.92f + R() * 0.24f);
                var cut = new Vector2[4];
                for (var i = 0; i < 4; i++) cut[i] = new Vector2(R() * 0.08f, R() * 0.08f);
                var word = Ui.Word(part, big, face);
                // 字比纸片高，不许它自己缩：一缩就贴着上边，字会往下掉
                word.style.flexShrink = 0;
                // 汉字、假名、谚文在行里偏低，往上提一点。用 top 不用 translate：换页时位移会被清零
                if (part[0] > 0x2e80) word.style.top = -0.15f * big;
                var bit = new VisualElement { pickingMode = PickingMode.Ignore }.Pad(big * (part.Length > 1 || part[0] > 0x2e80 ? 0.1f : 0.15f), 0).With(word);
                bit.style.justifyContent = Justify.Center;
                bit.style.alignItems = Align.Center;
                bit.Size(null, big * 1.2f).Gap(-size * 0.02f, 0, -size * 0.02f);
                bit.style.flexShrink = 0;
                bit.style.rotate = new Rotate((R() - 0.5f) * (calm ? 6 : 14));
                bit.style.translate = new Translate(0, (R() - 0.5f) * size * 0.12f);
                bit.generateVisualContent += c =>
                {
                    var (w, h) = (bit.layout.width, bit.layout.height);
                    var p = c.painter2D;
                    Paper.Path(p, new[] { new Vector2(cut[0].x * w, cut[0].y * h), new Vector2(w - cut[1].x * w, cut[1].y * h), new Vector2(w - cut[2].x * w, h - cut[2].y * h), new Vector2(cut[3].x * w, h - cut[3].y * h) });
                    p.fillColor = back;
                    p.Fill();
                };
                bits.Add(bit);
                Add(bit);
            }
        }
        static IEnumerable<string> Split(string text)
        {
            if (T.Language is "hi" or "th" || text.Length > 14)
            {
                var words = text.Split(' ');
                for (var i = 0; i < words.Length; i++)
                {
                    if (i > 0) yield return " ";
                    yield return words[i];
                }
                yield break;
            }
            foreach (var c in text) yield return c.ToString();
        }

        /// <summary>一张一张砸下来</summary>
        public Rip Slam(float wait = 0, float gap = 0.055f, float seconds = 0.15f)
        {
            for (var i = 0; i < bits.Count; i++)
            {
                var (e, late) = (bits[i], wait + i * gap);
                e.Play(late + seconds, u =>
                {
                    u = Mathf.Clamp01((u * (late + seconds) - late) / seconds);
                    var s = Mathf.Lerp(1.55f, 1, Ui.Out(u));
                    e.style.scale = new Scale(new Vector2(s, s));
                    e.style.opacity = u > 0 ? Mathf.Min(1, 0.3f + u * 2) : 0;
                });
            }
            return this;
        }
    }

    /// <summary>翻牌比分的一张</summary>
    public sealed class Flap : VisualElement
    {
        readonly Label word;
        public Flap(int n, Color fill, float w, float h, float k)
        {
            pickingMode = PickingMode.Ignore;
            this.Size(w, h);
            style.flexShrink = 0;
            style.alignItems = Align.Center;
            style.justifyContent = Justify.Center;
            word = Ui.Word(n.ToString(), Mathf.Min(h * 0.74f, w * 0.9f / Ui.Width(n.ToString())));
            word.style.flexShrink = 0;
            Add(word);
            generateVisualContent += c =>
            {
                var p = c.painter2D;
                void Box(float by, Color tone)
                {
                    p.BeginPath();
                    p.MoveTo(new Vector2(-by, -by));
                    p.LineTo(new Vector2(w + by, -by));
                    p.LineTo(new Vector2(w + by, h + by));
                    p.LineTo(new Vector2(-by, h + by));
                    p.ClosePath();
                    p.fillColor = tone;
                    p.Fill();
                }
                Box(7 * k, Hue.Cream);
                Box(0, Hue.Ink);
                Box(-7 * k, fill);
            };
            // 中间那道缝压在字上面
            var seam = new VisualElement { pickingMode = PickingMode.Ignore }.Pin(0, h / 2 - 0.8f * k, 0).Size(null, 1.6f * k);
            seam.style.backgroundColor = Hue.Ink;
            Add(seam);
        }
        public string Text { set => word.text = value; }
    }

    /// <summary>贴在纸片上的人：照相棚每帧拍一张</summary>
    public sealed class Photo : VisualElement
    {
        public readonly Shot Shot;
        /// <summary>w、h：界面上多大；dense：一个点几个像素</summary>
        public Photo(Stage stage, Shot shot, float w, float h, float dense)
        {
            Shot = shot;
            pickingMode = PickingMode.Ignore;
            this.Size(w, h);
            // 手机上没必要比屏幕还细
            var k = Mathf.Min(dense, 1200 / Mathf.Max(w, h));
            shot.Size = new Vector2Int(Mathf.RoundToInt(w * k), Mathf.RoundToInt(h * k));
            RegisterCallback<AttachToPanelEvent>(_ =>
            {
                if (!stage.Shots.Contains(shot)) stage.Shots.Add(shot);
            });
            RegisterCallback<DetachFromPanelEvent>(_ =>
            {
                stage.Shots.Remove(shot);
                shot.Dispose();
            });
            schedule.Execute(() =>
            {
                if (shot.Out) style.backgroundImage = Background.FromRenderTexture(shot.Out);
            }).Until(() => shot.Out);
        }
        /// <summary>定格的一张，别人拍好的</summary>
        public Photo(Shot taken, float w, float h)
        {
            Shot = taken;
            pickingMode = PickingMode.Ignore;
            this.Size(w, h);
            if (taken.Out) style.backgroundImage = Background.FromRenderTexture(taken.Out);
        }
        /// <summary>先是一个黑影甩进来，落定了才亮</summary>
        public Photo Toss(float x, float y, float wait = 0, float seconds = 0.26f)
        {
            this.Play(wait + seconds, u =>
            {
                var t = u * (wait + seconds) - wait;
                var v = Mathf.Clamp01(t / seconds);
                var k = 1 - Ui.Back(v, 1.4f);
                style.translate = new Translate(x * k, y * k);
                style.opacity = t > 0 ? 1 : 0;
                Shot.Dark = v < 0.92f ? 1 : 0;
            });
            return this;
        }
    }

    public static class Flair
    {
        /// <summary>要按的那个：一道黄，奶白边，稍微歪着。一页只有一个</summary>
        public static Slab Press(string text, float w, float h, float size, float k, Action on)
        {
            var b = new Slab(Hue.Yellow, 0) { Shape = (p, _, _, down) => Torn(p, w, h, k, Hue.Yellow, down) }.Size(w, h).With(Ui.Word(text, Mathf.Min(size, w * 0.84f / Mathf.Max(1, Ui.Width(text))), Hue.Ink)).Press(on);
            b.style.rotate = new Rotate(-3);
            return b;
        }
        static void Torn(Painter2D p, float w, float h, float k, Color fill, bool down)
        {
            Paper.Path(p, new[] { new Vector2(w * 0.04f, h * 0.1f), new Vector2(w * 0.55f, 0), new Vector2(w, h * 0.07f), new Vector2(w * 0.965f, h * 0.9f), new Vector2(w * 0.4f, h), new Vector2(0, h * 0.94f) });
            p.strokeColor = Hue.Cream;
            p.lineWidth = 16 * k;
            p.lineJoin = LineJoin.Miter;
            p.Stroke();
            p.fillColor = Hue.Ink;
            p.Fill();
            Paper.Path(p, new[] { new Vector2(w * 0.055f, h * 0.14f), new Vector2(w * 0.55f, h * 0.05f), new Vector2(w * 0.985f, h * 0.11f), new Vector2(w * 0.952f, h * 0.85f), new Vector2(w * 0.4f, h * 0.94f), new Vector2(w * 0.02f, h * 0.88f) });
            p.fillColor = down ? Color.Lerp(fill, Hue.Ink, 0.18f) : fill;
            p.Fill();
        }

        /// <summary>只有字的按钮：周围留够手指</summary>
        public static Slab Link(VisualElement face, Action on, float pad = 10) => new Slab(Color.clear, 0) { Shape = (_, _, _, _) => { } }.Pad(pad, pad).With(face).Press(on);
        public static Slab Link(string text, float size, Action on, Color? tone = null) => Link(Ui.Word(text, size, tone ?? Hue.Cream), on);

        /// <summary>斜着的一条：奶白框，里面从左往右涨</summary>
        public static VisualElement Meter(float w, float h, float k, Func<float> part, Color fill)
        {
            var e = new Sketch(w, h, _ => { });
            e.generateVisualContent += c =>
            {
                var p = c.painter2D;
                void Bar(float a, float b, float inset, Color tone)
                {
                    float y0 = inset, y1 = h - inset, lean = 0.25f;
                    Paper.Path(p, new[] { new Vector2(a + (h - y0) * lean, y0), new Vector2(b + (h - y0) * lean, y0), new Vector2(b + (h - y1) * lean, y1), new Vector2(a + (h - y1) * lean, y1) });
                    p.fillColor = tone;
                    p.Fill();
                }
                Bar(0, w - h * 0.25f, 0, Hue.Cream);
                Bar(5 * k, w - h * 0.25f - 5 * k, 5 * k, Hue.Ink);
                var x = Mathf.Clamp01(part());
                if (x > 0.005f) Bar(9 * k, Mathf.Lerp(9 * k, w - h * 0.25f - 9 * k, x), 9 * k, fill);
            };
            return e;
        }

        /// <summary>点数</summary>
        public static VisualElement Coin(float size) => new Sketch(size, size, p =>
        {
            var k = size / 100;
            p.BeginPath();
            p.Arc(new Vector2(50, 50) * k, 42 * k, 0, 360);
            p.fillColor = Hue.Yellow;
            p.Fill();
            p.strokeColor = Hue.Ink;
            p.lineWidth = 9 * k;
            p.Stroke();
            p.lineCap = LineCap.Round;
            p.lineJoin = LineJoin.Round;
            p.BeginPath();
            p.MoveTo(new Vector2(50, 70) * k);
            p.LineTo(new Vector2(50, 30) * k);
            p.MoveTo(new Vector2(35, 43) * k);
            p.LineTo(new Vector2(50, 29) * k);
            p.LineTo(new Vector2(65, 43) * k);
            p.Stroke();
        });

        /// <summary>几级的盾牌</summary>
        public static VisualElement Badge(int level, float size, Color fill, float k)
        {
            var s = size / 200;
            var e = new Sketch(size, size * 1.1f, p =>
            {
                Vector2[] Of(params float[] v)
                {
                    var a = new Vector2[v.Length / 2];
                    for (var i = 0; i < a.Length; i++) a[i] = new Vector2(v[i * 2], v[i * 2 + 1]) * s;
                    return a;
                }
                Paper.Path(p, Of(100, 4, 190, 40, 176, 150, 100, 214, 24, 150, 10, 40));
                p.strokeColor = Hue.Cream;
                p.lineWidth = 28 * s;
                p.lineJoin = LineJoin.Miter;
                p.Stroke();
                p.fillColor = Hue.Ink;
                p.Fill();
                Paper.Path(p, Of(100, 24, 172, 52, 160, 142, 100, 192, 40, 142, 28, 52));
                p.fillColor = fill;
                p.Fill();
                Paper.Path(p, Of(100, 24, 172, 52, 166, 96, 34, 96, 28, 52));
                p.fillColor = Color.Lerp(fill, Color.white, 0.28f);
                p.Fill();
            });
            var n = new Big(size * 0.6f, Hue.Cream, 0.1f) { Text = level.ToString(), Align = TextAnchor.MiddleCenter };
            e.Add(n.Pin(0, size * 0.12f, 0));
            return e;
        }

        // ———— 大厅左下角的彩色小图，100 见方

        public static VisualElement Sign(string name, float size) => new Sketch(size, size, p =>
        {
            var k = size / 100;
            void D(string d, string fill, float w = 5.5f) => Ink.Draw(p, d, default, k, fill == null ? null : Tone.Of(fill), w > 0 ? Hue.Ink : null, w);
            void Line(string d, string tone, float w) => Ink.Draw(p, d, default, k, null, Tone.Of(tone), w);
            void Ring(float r, string fill)
            {
                p.BeginPath();
                p.Arc(new Vector2(50, 50) * k, r * k, 0, 360);
                p.fillColor = Tone.Of(fill);
                p.Fill();
                p.strokeColor = Hue.Ink;
                p.lineWidth = 5.5f * k;
                p.Stroke();
            }
            switch (name)
            {
                case "shirt":
                    D("M34 14 12 26l8 22 12-5v41h36V43l12 5 8-22-22-12c-5 9-27 9-32 0Z", "#ff5a9d");
                    Line("M35 66h30", "#fff6e8", 7);
                    break;
                case "target":
                    Ring(37, "#fff6e8");
                    Ring(24, "#ff5a9d");
                    Ring(10, "#ffd322");
                    D("M52 48 84 16M74 12v13l13 1", null);
                    break;
                case "bag":
                    D("M18 36h64l-6 50H24Z", "#5fe0b5");
                    Line("M26 74h48", "#fff6e8", 6);
                    D("M35 44V28c0-20 30-20 30 0v16", null);
                    break;
                case "cup":
                    D("M28 20H12c0 18 8 24 18 25M72 20h16c0 18-8 24-18 25", null);
                    D("M28 14h44v22c0 30-44 30-44 0Z", "#ffd322");
                    D("M50 60v14", null);
                    D("M32 86h36l-6-12H38Z", "#ff8000");
                    break;
                case "gear":
                    D("M43 10h14l3 12 10 5 12-4 8 13-9 9v10l9 9-8 13-12-4-10 5-3 12H43l-3-12-10-5-12 4-8-13 9-9V45l-9-9 8-13 12 4 10-5Z", "#fff6e8");
                    p.BeginPath();
                    p.Arc(new Vector2(50, 50) * k, 13 * k, 0, 360);
                    p.fillColor = Tone.Of("#7b2ff2");
                    p.Fill();
                    p.strokeColor = Hue.Ink;
                    p.lineWidth = 5.5f * k;
                    p.Stroke();
                    break;
                case "dice":
                    D("M22 12 82 18a8 8 0 0 1 6 9L82 80a8 8 0 0 1-9 7L20 81a8 8 0 0 1-7-9L19 20Z", "#fff6e8");
                    foreach (var (x, y) in new[] { (35, 33), (66, 37), (50, 50), (33, 63), (64, 67) })
                    {
                        p.BeginPath();
                        p.Arc(new Vector2(x, y) * k, 6 * k, 0, 360);
                        p.fillColor = Hue.Ink;
                        p.Fill();
                    }
                    break;
                case "down":
                    Ink.Draw(p, "M50 12v66M26 56l24 26 24-26", default, k, null, Hue.Ink, 13);
                    break;
                case "back":
                    Ink.Draw(p, "M62 20 32 50l30 30", default, k, null, Hue.Cream, 14);
                    break;
            }
        });

        /// <summary>
        /// 一把大球拍：场上那支的画像，外面一圈是这一档的颜色。史诗以上的慢慢转，漆面会动。
        /// h：拍子多高；占的地方是 h×0.385 宽，翅膀和角会伸到外面
        /// </summary>
        public static VisualElement Racket(string id, float h, float turn)
        {
            var r = Rules.KitRules.RacketOf(id);
            var e = new VisualElement { pickingMode = PickingMode.Ignore }.Size(h * 0.385f, h);
            e.style.flexShrink = 0;
            var tall = h * Portrait.Room;
            var wide = tall * Portrait.Shape;
            var pic = new VisualElement { pickingMode = PickingMode.Ignore }.Size(wide, tall).Pin((h * 0.385f - wide) / 2, (h - tall) / 2);
            e.Add(pic);
            e.style.rotate = new Rotate(turn);
            var net = Rules.StringRules.CordOf(App.One.Save.Outfit.String).Color;
            // 小图留着反复用；大图自己拍，离开这一页就还掉
            var small = h < 200;
            RenderTexture paper = null;
            void Take() => Portrait.Take(paper, r, net, r.Grade < 2 ? -20 : -14 + 24 * Mathf.Sin(Time.realtimeSinceStartup * 0.9f));
            pic.RegisterCallback<AttachToPanelEvent>(_ =>
            {
                var high = Mathf.Clamp(Mathf.RoundToInt(tall * pic.panel.scaledPixelsPerPoint), 32, 1500);
                if (small) paper = Portrait.Still(r, net, high);
                else
                {
                    if (!paper) paper = Portrait.Paper(high);
                    Take();
                }
                pic.style.backgroundImage = Background.FromRenderTexture(paper);
            });
            if (small) return e;
            pic.RegisterCallback<DetachFromPanelEvent>(_ =>
            {
                if (!paper) return;
                pic.style.backgroundImage = StyleKeyword.None;
                paper.Release();
                UnityEngine.Object.DestroyImmediate(paper);
                paper = null;
            });
            if (r.Grade > 1) pic.schedule.Execute(() =>
            {
                if (!paper) return;
                Take();
                pic.MarkDirtyRepaint();
            }).Every(33);
            return e;
        }

        /// <summary>大球拍背后那一团：这一档的颜色，带尖。传说的慢慢转</summary>
        public static VisualElement Halo(int grade, float size)
        {
            var e = new Sketch(size, size, p =>
            {
                var tone = Tone.Of(Portrait.Tones[grade]);
                foreach (var (k, a) in new[] { (1f, 0.16f), (0.72f, 0.24f) })
                {
                    p.BeginPath();
                    for (var i = 0; i < 28; i++)
                    {
                        var r = size / 2 * k * (i % 2 == 1 ? 0.62f : 0.82f + 0.18f * Mathf.Abs(Mathf.Sin(i * 2.4f)));
                        var v = new Vector2(size / 2 + Mathf.Cos(i * Mathf.PI / 14) * r, size / 2 + Mathf.Sin(i * Mathf.PI / 14) * r);
                        if (i == 0) p.MoveTo(v);
                        else p.LineTo(v);
                    }
                    p.ClosePath();
                    p.fillColor = new Color(tone.r, tone.g, tone.b, a);
                    p.Fill();
                }
            });
            if (grade > 2) e.schedule.Execute(() => e.style.rotate = new Rotate(Time.realtimeSinceStartup * 9 % 360)).Every(33);
            return e;
        }

        /// <summary>哪一档，带什么特效：一块斜纸条，后面跟几个字</summary>
        public static VisualElement Mark(Rules.Racket r, float k)
        {
            var tone = Tone.Of(Portrait.Tones[r.Grade]);
            var word = Ui.Text(T.Say(Rules.DrawRules.Names[r.Grade]), 30 * k, Hue.Ink, true);
            word.style.whiteSpace = WhiteSpace.NoWrap;
            var tag = new Slab(tone, 0) { Tilt = 0.16f }.Pad(24 * k, 4 * k).With(word);
            tag.style.flexShrink = 0;
            if (r.Burst == "") return Ui.Row(tag);
            var burst = Ui.Text(T.Say(Rules.KitRules.BurstName(r.Burst)), 32 * k, tone, true);
            burst.style.whiteSpace = WhiteSpace.NoWrap;
            return Ui.Row(tag, burst.Gap(14 * k));
        }
    }

    /// <summary>平时换页：手一点新的就在下面了，上面盖一层夜色，一眨眼淡掉</summary>
    public sealed class Blink : VisualElement
    {
        public Blink()
        {
            this.Pin(0, 0, 0, 0);
            pickingMode = PickingMode.Ignore;
            style.backgroundColor = Hue.Night;
            this.Show(false);
        }
        public void Run(Action middle)
        {
            this.Show(true);
            style.opacity = 0.9f;
            middle();
            BringToFront();
            this.Play(0.14f, u => style.opacity = 0.9f * (1 - u) * (1 - u), () => this.Show(false));
        }
    }

    /// <summary>换页：先一道黄线，再一片墨色斜着扫满，换好了再扫走</summary>
    public sealed class Slash : VisualElement
    {
        float at = -1;
        const float In = 0.2f, Hold = 0.05f, Off = 0.2f;
        public bool Busy { get; private set; }
        public Slash()
        {
            this.Pin(0, 0, 0, 0);
            pickingMode = PickingMode.Position;
            this.Show(false);
            generateVisualContent += Paint;
        }
        public void Run(Action middle)
        {
            if (Busy)
            {
                // 正扫着又要换：直接换，不再扫一遍
                middle();
                return;
            }
            Busy = true;
            this.Show(true);
            BringToFront();
            var told = false;
            const float all = In + Hold + Off;
            this.Play(all, u =>
            {
                var t = u * all;
                at = t < In ? -1 + t / In : t < In + Hold ? 0 : (t - In - Hold) / Off;
                MarkDirtyRepaint();
                if (told || t < In) return;
                told = true;
                middle();
                BringToFront();
            }, () =>
            {
                Busy = false;
                this.Show(false);
            });
        }
        void Paint(MeshGenerationContext c)
        {
            var (w, h) = (layout.width, layout.height);
            if (float.IsNaN(w) || w <= 0) return;
            var p = c.painter2D;
            var lean = h * 0.5f;
            var wide = w + lean + 120;
            var x = at * wide - 60;
            void Band(float a, float b, Color tone)
            {
                p.BeginPath();
                p.MoveTo(new Vector2(a + lean, -10));
                p.LineTo(new Vector2(b + lean, -10));
                p.LineTo(new Vector2(b, h + 10));
                p.LineTo(new Vector2(a, h + 10));
                p.ClosePath();
                p.fillColor = tone;
                p.Fill();
            }
            Band(x - lean - 34, x + wide + 34, Hue.Yellow);
            Band(x - lean - 14, x + wide + 14, Hue.Cream);
            Band(x - lean, x + wide, Hue.Ink);
        }
    }
}
