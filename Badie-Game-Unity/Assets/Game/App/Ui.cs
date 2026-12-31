using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.TextCore.LowLevel;
using UnityEngine.TextCore.Text;
using UnityEngine.UIElements;

namespace Badie.App
{
    /// <summary>界面用的颜色：和网页版一样。新画风里主色（Lime）是黄、对手（Coral）是粉、白是奶油色</summary>
    public static class Tone
    {
        public static readonly Color Ink = Of("#17140f"), Cream = Of("#fffbf2"), Paper = Of("#f5efe2"), White = Of(Rules.Style.Pop ? "#fff6e8" : "#ffffff"), Lime = Of(Rules.Style.Pop ? "#ffd322" : "#d4f33f"), Coral = Of(Rules.Style.Pop ? "#ff5a9d" : "#ff7d6b"), Butter = Of("#ffe36e"), Sky = Of("#a8d8ff"),
            Peach = Of("#ffc98f"), Mint = Of("#8fe3b0"), Pink = Of("#ff9ac4"), Lavender = Of("#cdbcff"), Soft = Of("#5b554b"), Pale = Of("#ede6d8");
        /// <summary>小球场的底色：霓虹场馆是蓝场，原来的是绿场</summary>
        public static Color Court => Of(Badie.Scene.Hall.Plain ? Badie.Scene.Hall.Court.Mat : Rules.Style.Pop ? "#0b86b8" : "#1fa97b");
        public static Color Of(string hex) => ColorUtility.TryParseHtmlString(hex, out var c) ? c : Color.magenta;
        /// <summary>色块下面那条边：黄配橙，奶油配紫，别的压暗一点；原来那一套是墨色</summary>
        public static Color Lip(Color c)
        {
            if (!Rules.Style.Pop) return Ink;
            Color.RGBToHSV(c, out var h, out var v, out var b);
            if (v < 0.25f && b > 0.8f) return Of("#a236d5");
            if (h > 0.1f && h < 0.17f) return Of("#ff8000");
            return Color.HSVToRGB(h, Mathf.Min(1, v * 1.25f), b * 0.62f);
        }
        /// <summary>纯黑的球衣提亮一点，墨线才看得见</summary>
        public static Color Cloth(string hex) => Of(hex == "#17140f" ? "#2b2733" : hex);
    }

    /// <summary>字：英文和数字用 Nunito，别的文字用带着的 Noto（Tools/fonts.mjs 挑出来的），带着的里面没有的才找系统的</summary>
    public static class Type
    {
        static FontAsset black, bold, own;
        /// <summary>这种语言带着的字体；英文、印尼语、马来语、越南语没有，Nunito 就够</summary>
        public static Font Own => Resources.Load<Font>("fonts/" + T.Language);
        public static FontAsset Black => black ? black : black = Make("fonts/Nunito-Black");
        public static FontAsset Bold => bold ? bold : bold = Make("fonts/Nunito-Bold");

        static FontAsset Make(string name)
        {
            var a = FontAsset.CreateFontAsset(Resources.Load<Font>(name), 72, 12, GlyphRenderMode.SDFAA, 1024, 1024, AtlasPopulationMode.Dynamic, true);
            a.fallbackFontAssetTable = new List<FontAsset>();
            // 不能只靠系统的：iOS 18 起 Unity 找不到苹方，简体中文会缺字
            if (!own && Own is { } font && font) own = FontAsset.CreateFontAsset(font, 72, 12, GlyphRenderMode.SDFAA, 2048, 2048, AtlasPopulationMode.Dynamic, true);
            if (own) a.fallbackFontAssetTable.Add(own);
            // 苹果手机上的在前，后面几个给 Windows 上测试用
            (string family, string style)[] zh = { ("PingFang SC", "Semibold"), ("Microsoft YaHei", "Bold") }, tw = { ("PingFang TC", "Semibold"), ("Microsoft JhengHei", "Bold") }, ja = { ("Hiragino Sans", "W7"), ("Yu Gothic", "Bold") },
                ko = { ("Apple SD Gothic Neo", "Bold"), ("Malgun Gothic", "Bold") }, th = { ("Thonburi", "Bold"), ("Leelawadee UI", "Bold") }, hi = { ("Kohinoor Devanagari", "Semibold"), ("Nirmala UI", "Bold") };
            var first = T.Language switch { "zh-Hant" => tw, "ja" => ja, "ko" => ko, "th" => th, "hi" => hi, _ => zh };
            foreach (var list in new[] { first, zh, ja, ko, th, hi })
                foreach (var (family, style) in list)
                {
                    var f = FontAsset.CreateFontAsset(family, style, 72);
                    if (!f) continue;
                    if (!a.fallbackFontAssetTable.Exists(x => x.faceInfo.familyName == f.faceInfo.familyName)) a.fallbackFontAssetTable.Add(f);
                    break;
                }
            return a;
        }

        /// <summary>换了语言：汉字用哪国的写法要重新挑</summary>
        public static void Forget() => black = bold = own = null;
    }

    /// <summary>
    /// 斜着切的色块：整套界面的底子。左右两边往右倒，里面的东西照样是正的。
    /// 点得动的就是按钮：按下去往影子上压
    /// </summary>
    public class Slab : VisualElement
    {
        /// <summary>往右倒多少：高的几分之几</summary>
        public const float Slope = 0.16f;
        /// <summary>很高的一块要倒得少一点，不然字会压到斜边上</summary>
        public float Tilt = Slope;
        Color fill;
        public Color Fill
        {
            get => fill;
            set
            {
                if (fill == value) return;
                fill = value;
                MarkDirtyRepaint();
            }
        }
        public Color Line = Tone.Ink;
        public float Border;
        public Vector2 Drop;
        public bool Left = true, Right = true;
        /// <summary>不要斜块，自己画：笔、宽、高、是不是按着</summary>
        public Action<Painter2D, float, float, bool> Shape;
        Action pressed;
        bool down;

        public Slab(Color fill, float border = 2, float drop = 0)
        {
            this.fill = fill;
            Border = border;
            Drop = Rules.Style.Pop ? new Vector2(drop * 0.3f, drop * 1.15f) : new Vector2(drop * 0.8f, drop);
            generateVisualContent += Paint;
            style.alignItems = Align.Center;
            style.justifyContent = Justify.Center;
            style.flexDirection = FlexDirection.Row;
            style.flexShrink = 0;
        }

        /// <summary>按下去响哪一声。没写就按大小挑</summary>
        public Scene.Sfx? Voice;
        public Slab Says(Scene.Sfx voice)
        {
            Voice = voice;
            return this;
        }
        bool early;
        public Slab Press(Action on)
        {
            pressed = on;
            RegisterCallback<PointerDownEvent>(e =>
            {
                if (!enabledSelf) return;
                Down(true);
                // 按下去就响，手指觉得快。能滑的单子里先不响：可能只是想滑
                if (early = GetFirstAncestorOfType<ScrollView>() == null) App.Tap(this);
                this.CapturePointer(e.pointerId);
                e.StopPropagation();
            });
            RegisterCallback<PointerUpEvent>(e =>
            {
                if (!down) return;
                Down(false);
                this.ReleasePointer(e.pointerId);
                e.StopPropagation();
                if (!worldBound.Contains(e.position)) return;
                if (!early) App.Tap(this);
                pressed?.Invoke();
            });
            RegisterCallback<PointerCaptureOutEvent>(_ => Down(false));
            return this;
        }
        /// <summary>测试用：当作点了一下</summary>
        public bool CanPoke => pressed != null;
        public bool Poke()
        {
            if (pressed == null || !enabledSelf) return false;
            App.Tap(this);
            pressed();
            return true;
        }
        void Down(bool on)
        {
            if (down == on) return;
            down = on;
            if (Shape == null) style.translate = on ? new Translate(Drop.x * 0.7f + 1, Drop.y * 0.7f + 1) : new Translate(0, 0);
            else if (on) style.scale = new Scale(new Vector2(0.94f, 0.94f));
            // 松手弹一下。正在滑进来的就不弹，免得停在半路
            else if (Ui.Moving(this)) style.scale = new Scale(Vector2.one);
            else this.Play(0.2f, u =>
            {
                var k = Mathf.LerpUnclamped(0.94f, 1, Ui.Back(u, 2.6f));
                style.scale = new Scale(new Vector2(k, k));
            });
            MarkDirtyRepaint();
        }

        void Paint(MeshGenerationContext c)
        {
            var (w, h) = (layout.width, layout.height);
            if (w <= 0 || h <= 0 || float.IsNaN(w)) return;
            var lean = h * Tilt;
            var p = c.painter2D;
            if (Shape != null)
            {
                Shape(p, w, h, down);
                return;
            }
            void Quad(Vector2 o)
            {
                p.BeginPath();
                p.MoveTo(o + new Vector2(Left ? lean : 0, 0));
                p.LineTo(o + new Vector2(w, 0));
                p.LineTo(o + new Vector2(Right ? w - lean : w, h));
                p.LineTo(o + new Vector2(0, h));
                p.ClosePath();
            }
            if (Drop != default)
            {
                // 下面露出来的一条边：同一块色块的厚度，颜色跟着面上走
                var o = down ? Drop * 0.3f : Drop;
                p.BeginPath();
                p.MoveTo(new Vector2(Left ? lean : 0, 0));
                p.LineTo(new Vector2(w, 0));
                p.LineTo(o + new Vector2(w, 0));
                p.LineTo(o + new Vector2(Right ? w - lean : w, h));
                p.LineTo(o + new Vector2(0, h));
                p.LineTo(new Vector2(0, h));
                p.ClosePath();
                p.fillColor = Line == Tone.Ink ? Tone.Lip(fill) : Line;
                p.Fill();
                Edge(p, Line);
            }
            Quad(default);
            p.fillColor = enabledSelf ? fill : Color.Lerp(fill, Tone.Pale, 0.75f);
            p.Fill();
            if (Border > 0) Edge(p, Line);
        }
        void Edge(Painter2D p, Color line)
        {
            p.strokeColor = line;
            p.lineWidth = Mathf.Max(1, Border);
            p.lineJoin = LineJoin.Round;
            p.Stroke();
        }
    }

    /// <summary>白字黑边的大字。边画在字的外面，字本身不变细</summary>
    public sealed class Big : VisualElement
    {
        readonly Label back, face;
        public Big(float size, Color color, float edge = 0.12f)
        {
            pickingMode = PickingMode.Ignore;
            back = Ui.Word("", size, Tone.Ink);
            back.style.unityTextOutlineColor = Tone.Ink;
            back.style.unityTextOutlineWidth = size * edge;
            face = Ui.Word("", size, color);
            face.style.position = Position.Absolute;
            face.style.left = face.style.right = face.style.top = face.style.bottom = 0;
            Add(back);
            Add(face);
        }
        public string Text { set => back.text = face.text = value; }
        public Color Tint { set => face.style.color = value; }
        public float Size
        {
            set
            {
                back.style.fontSize = face.style.fontSize = value;
                back.style.unityTextOutlineWidth = value * 0.12f;
            }
        }
        public TextAnchor Align { set => back.style.unityTextAlign = face.style.unityTextAlign = value; }
    }

    /// <summary>图标</summary>
    public sealed class Icon : VisualElement
    {
        string name;
        Color tint;
        public Icon(string name, float size, Color? tint = null)
        {
            this.name = name;
            this.tint = tint ?? Tone.Ink;
            pickingMode = PickingMode.Ignore;
            style.width = style.height = size;
            style.flexShrink = 0;
            generateVisualContent += c => Ink.Draw(c.painter2D, Icons.Paths[this.name], default, layout.width / 256, this.tint);
        }
        public string Name
        {
            get => name;
            set
            {
                if (name == value) return;
                name = value;
                MarkDirtyRepaint();
            }
        }
    }

    /// <summary>自己画的一小块</summary>
    public sealed class Sketch : VisualElement
    {
        public Sketch(float w, float h, Action<Painter2D> draw)
        {
            pickingMode = PickingMode.Ignore;
            style.width = w;
            style.height = h;
            style.flexShrink = 0;
            generateVisualContent += c => draw(c.painter2D);
        }
    }

    public static class Ui
    {
        static Texture2D dot;
        /// <summary>面板后面压暗，人和观众不抢字。霓虹场馆里是夜里的紫色，带一层网点</summary>
        public static T Shade<T>(this T e, float deep = 0.62f) where T : VisualElement
        {
            if (!Rules.Style.Pop)
            {
                e.style.backgroundColor = new Color(0.05f, 0.03f, 0.1f, deep);
                return e;
            }
            var night = Tone.Of("#220d58");
            night.a = Mathf.Min(0.94f, deep + 0.26f);
            e.style.backgroundColor = night;
            if (!dot)
            {
                const int n = 48;
                dot = new Texture2D(n, n, TextureFormat.RGBA32, false) { name = "dot", hideFlags = HideFlags.HideAndDontSave };
                var all = new Color32[n * n];
                for (var i = 0; i < all.Length; i++) all[i] = new Color32(0x4a, 0x26, 0xa6, (byte)(255 * Mathf.Clamp01(5.6f - new Vector2(i % n - (n - 1) / 2f, i / n - (n - 1) / 2f).magnitude)));
                dot.SetPixels32(all);
                dot.Apply(false, true);
            }
            e.style.backgroundImage = dot;
            e.style.backgroundRepeat = new BackgroundRepeat(Repeat.Repeat, Repeat.Repeat);
            e.style.backgroundSize = new BackgroundSize(16, 16);
            return e;
        }

        public static Label Word(string text, float size, Color? color = null, bool black = true)
        {
            var l = new Label(text) { pickingMode = PickingMode.Ignore };
            var s = l.style;
            s.unityFontDefinition = new FontDefinition { fontAsset = black ? Type.Black : Type.Bold };
            s.fontSize = size;
            s.color = color ?? Tone.Ink;
            s.marginLeft = s.marginRight = s.marginTop = s.marginBottom = 0;
            s.paddingLeft = s.paddingRight = s.paddingTop = s.paddingBottom = 0;
            s.whiteSpace = WhiteSpace.NoWrap;
            // 印地文的字母要连写、换位置，普通的排字只会一个一个摆；新的排字器（HarfBuzz）才会
            if (T.Language == "hi") s.unityTextGenerator = TextGeneratorType.Advanced;
            return l;
        }
        /// <summary>能折行的一段字</summary>
        public static Label Text(string text, float size, Color? color = null, bool black = false)
        {
            // 中文、日文折行时标点不能单独跑到下一行开头
            var l = Word(System.Text.RegularExpressions.Regex.Replace(text, "([\u3040-\u9fff]{1,2}[，。、！？；：」』）…]+)", "<nobr>$1</nobr>"), size, color, black);
            l.style.whiteSpace = WhiteSpace.Normal;
            l.style.flexShrink = 1;
            return l;
        }

        /// <summary>大概多宽，几个字高：汉字算一个，字母算半个多</summary>
        public static float Width(string s)
        {
            var n = 0f;
            foreach (var c in s) n += c > 0x2e80 ? 1 : 0.58f;
            return n;
        }
        /// <summary>room 点宽放得下的字号，不超过 size</summary>
        public static float Fit(string s, float size, float room) => Mathf.Min(size, room / Mathf.Max(1, Width(s)));
        /// <summary>一排标签一起分 room 点宽：大家同一个字号，最长的语言也放得下</summary>
        public static float Even(string[] names, float size, float room)
        {
            var all = 0f;
            foreach (var n in names) all += Width(n);
            return Mathf.Min(size, (room - names.Length * 22) / all);
        }
        /// <summary>一排里的一个标签：字长的分到的宽一点，不是大家一样宽</summary>
        public static Slab Tab(this Slab s)
        {
            s.Pad(5, 0).Grow();
            s.style.flexBasis = StyleKeyword.Auto;
            return s;
        }

        public static E Pad<E>(this E e, float x, float y) where E : VisualElement
        {
            e.style.paddingLeft = e.style.paddingRight = x;
            e.style.paddingTop = e.style.paddingBottom = y;
            return e;
        }
        public static E Size<E>(this E e, float? w, float? h = null) where E : VisualElement
        {
            if (w is { } a) e.style.width = a;
            if (h is { } b) e.style.height = b;
            return e;
        }
        /// <summary>钉在哪：左、上、右、下，空着就不管</summary>
        public static E Pin<E>(this E e, float? left = null, float? top = null, float? right = null, float? bottom = null) where E : VisualElement
        {
            e.style.position = Position.Absolute;
            e.style.left = left is { } l ? l : StyleKeyword.Auto;
            e.style.top = top is { } t ? t : StyleKeyword.Auto;
            e.style.right = right is { } r ? r : StyleKeyword.Auto;
            e.style.bottom = bottom is { } b ? b : StyleKeyword.Auto;
            return e;
        }
        public static E Gap<E>(this E e, float left = 0, float top = 0, float right = 0, float bottom = 0) where E : VisualElement
        {
            e.style.marginLeft = left;
            e.style.marginTop = top;
            e.style.marginRight = right;
            e.style.marginBottom = bottom;
            return e;
        }
        public static E Grow<E>(this E e, float n = 1) where E : VisualElement
        {
            e.style.flexGrow = n;
            e.style.flexShrink = 1;
            e.style.flexBasis = 0;
            return e;
        }
        public static E With<E>(this E e, params VisualElement[] all) where E : VisualElement
        {
            foreach (var x in all) if (x != null) e.Add(x);
            return e;
        }
        public static VisualElement Row(params VisualElement[] all)
        {
            var e = new VisualElement { pickingMode = PickingMode.Ignore };
            e.style.flexDirection = FlexDirection.Row;
            e.style.alignItems = Align.Center;
            return e.With(all);
        }
        public static VisualElement Column(params VisualElement[] all) => new VisualElement { pickingMode = PickingMode.Ignore }.With(all);
        /// <summary>能滑的一栏，不露滚动条</summary>
        public static ScrollView Scroll(ScrollViewMode way) => new(way) { verticalScrollerVisibility = ScrollerVisibility.Hidden, horizontalScrollerVisibility = ScrollerVisibility.Hidden, touchScrollBehavior = ScrollView.TouchScrollBehavior.Elastic };
        public static void Show(this VisualElement e, bool on)
        {
            var d = on ? DisplayStyle.Flex : DisplayStyle.None;
            if (e.style.display != d) e.style.display = d;
        }
        public static bool Shown(this VisualElement e) => e.style.display != DisplayStyle.None;

        // ———— 动一下：一个东西同时只有一个动作，新的盖掉旧的

        sealed class Move { public VisualElement On; public float T, Long; public Action<float> Step; public Action Done; }
        static readonly List<Move> moves = new();
        public static void Play(this VisualElement e, float seconds, Action<float> step, Action done = null)
        {
            Still(e);
            moves.Add(new Move { On = e, Long = Mathf.Max(0.001f, seconds), Step = step, Done = done });
            step(0);
        }
        public static void Still(this VisualElement e) => moves.RemoveAll(m => m.On == e);
        public static bool Moving(VisualElement e) => moves.Exists(m => m.On == e);
        /// <summary>这一页开着 wait 秒以后做一件事（响一声、震一下）。页已经走了就不做</summary>
        public static void After(this VisualElement page, float wait, Action what) =>
            moves.Add(new Move { On = new VisualElement(), Long = Mathf.Max(0.001f, wait), Step = _ => { }, Done = () => { if (page.panel != null) what(); } });
        public static void Tick(float real)
        {
            for (var i = 0; i < moves.Count; i++)
            {
                var m = moves[i];
                m.T += real;
                m.Step(Mathf.Min(1, m.T / m.Long));
                if (m.T < m.Long) continue;
                moves.Remove(m);
                i--;
                m.Done?.Invoke();
            }
        }
        public static void Clear() => moves.Clear();
        public static float Out(float u) => 1 - (1 - u) * (1 - u) * (1 - u);
        /// <summary>冲过头一点再回来</summary>
        public static float Back(float u, float over = 1.7f)
        {
            u -= 1;
            return u * u * ((over + 1) * u + over) + 1;
        }
        /// <summary>从旁边滑进来</summary>
        public static void Slide(this VisualElement e, float x, float y, float seconds = 0.32f, float wait = 0) => e.Play(seconds + wait, u =>
        {
            u = Mathf.Clamp01((u * (seconds + wait) - wait) / seconds);
            var k = 1 - Back(u, 1.1f);
            e.style.translate = new Translate(x * k, y * k);
            e.style.opacity = Mathf.Min(1, u * 4);
        });
        public static void Pop(this VisualElement e, float from = 0.7f, float seconds = 0.26f) => e.Play(seconds, u =>
        {
            var k = Mathf.LerpUnclamped(from, 1, Back(u));
            e.style.scale = new Scale(new Vector2(k, k));
            e.style.opacity = Mathf.Min(1, u * 5);
        });
    }
}
