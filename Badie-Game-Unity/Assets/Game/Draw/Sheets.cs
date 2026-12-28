// 场馆里的贴图：球网、广告板、横幅、锦旗、大屏幕、地上的字。对应网页版的 scene/arena.ts。
// 地面本身在网页里是着色器算的，不是贴图，这里只有地上的“badie”那几个字

using System;

namespace Badie.Draw
{
    public static class Palette
    {
        public const string Ink = "#17140f", Cream = "#f5f0e6", Lime = "#d4f33f", Lavender = "#c8beff", Peach = "#ffc98f", Pink = "#ffb3cf", Sky = "#a8d8ff", Butter = "#ffe36e", Mint = "#9fe8c3";
    }

    public static class Sheets
    {
        internal const int Heavy = 900;

        /// <summary>地上的字：白字透明底，着色器只用透明度</summary>
        public static Canvas FloorWord(ITextPainter text, bool upward = false)
        {
            var c = new Canvas(512, 160, upward) { Text = text, FillStyle = "#ffffff", TextAlign = TextAlign.Center };
            c.Font(Heavy, 150);
            c.FillText("badie", 256, 74);
            return c;
        }

        /// <summary>球网的一格，上下左右重复</summary>
        public static Canvas NetMesh(bool upward = false)
        {
            var c = new Canvas(128, 128, upward) { StrokeStyle = new Rgba(28, 22, 18), LineWidth = 11 };
            c.StrokeRect(0, 0, 128, 128);
            return c;
        }

        /// <summary>拍线，椭圆外面透明。对应 scene/gear.ts</summary>
        public static Canvas Strings(bool upward = false)
        {
            const int size = 1024;
            var c = new Canvas(size, size, upward);
            c.BeginPath();
            c.Ellipse(512, 512, 511, 511, 0, 0, Math.PI * 2);
            c.Clip();
            void Weave(double dx, double dy, Rgba color, double w)
            {
                c.StrokeStyle = color;
                c.LineWidth = w;
                for (var i = 0; i < 22; i++)
                {
                    var p = (i + 0.5) / 22 * size + dx;
                    c.BeginPath();
                    c.MoveTo(p, 0);
                    c.LineTo(p, size);
                    c.Stroke();
                }
                for (var i = 0; i < 23; i++)
                {
                    var p = (i + 0.5) / 23 * size + dy;
                    c.BeginPath();
                    c.MoveTo(0, p);
                    c.LineTo(size, p);
                    c.Stroke();
                }
            }
            Weave(1.5, 2, new Rgba(23, 20, 15, 0.35), 5);
            Weave(0, 0, "#fbfaf4", 4.6);
            return c;
        }

        // 城市锦旗轮着用的颜色
        static readonly string[] Tints = { Palette.Mint, Palette.Pink, Palette.Butter, Palette.Sky, Palette.Peach, Palette.Lavender };

        /// <summary>屋顶下挂的锦旗：第 index 位对手的级别和城市</summary>
        public static Canvas Pennant(int index, int level, string city, ITextPainter text, bool upward = false)
        {
            var c = new Canvas(204, 540, upward) { Text = text };
            void Shape(double inset)
            {
                c.BeginPath();
                c.MoveTo(inset, inset);
                c.LineTo(204 - inset, inset);
                c.LineTo(204 - inset, 470 - inset * 0.4);
                c.LineTo(102, 540 - inset * 1.4);
                c.LineTo(inset, 470 - inset * 0.4);
                c.ClosePath();
                c.Fill();
            }
            c.FillStyle = Palette.Ink;
            Shape(0);
            c.FillStyle = Tints[index % Tints.Length];
            Shape(9);
            c.FillStyle = Palette.Ink;
            c.TextAlign = TextAlign.Center;
            c.Font(Heavy, 88);
            c.FillText(level.ToString(System.Globalization.CultureInfo.InvariantCulture), 102, 76);
            c.FillRect(34, 128, 136, 7);
            c.Save();
            c.Translate(106, 298);
            c.Rotate(-Math.PI / 2);
            c.Font(Heavy, 66);
            c.FillText(city, 0, 0, 296);
            c.Restore();
            return c;
        }
    }

    /// <summary>场边一条广告板。换对手时对面那条换字的颜色：再 Draw 一次</summary>
    public sealed class Board
    {
        public struct Word
        {
            public string Text;
            /// <summary>离板子正中多少米</summary>
            public double At;
        }

        public struct Strip
        {
            /// <summary>多长（米）、底色、字色</summary>
            public double Length;
            public string Fill, Type;
            public Word[] Words;
        }

        static Word W(string text, double at) => new Word { Text = text, At = at };

        /// <summary>四条：对面（字色跟着对手，Type 是空的）、自己身后、左边、右边</summary>
        public static readonly Strip[] Strips =
        {
            new Strip { Length = 12.1, Fill = Palette.Ink, Words = new[] { W("badie", 0), W("badie.rsvp", -4.52), W("badie.rsvp", 4.3) } },
            new Strip { Length = 12.1, Fill = Palette.Ink, Type = Palette.Lime, Words = new[] { W("badie", 0), W("badie.rsvp", -4.52), W("badie.rsvp", 4.52) } },
            new Strip { Length = 19.3, Fill = Palette.Lavender, Type = Palette.Ink, Words = new[] { W("badie.rsvp", -5), W("find your court", 0.3), W("badie.rsvp", 7) } },
            new Strip { Length = 19.3, Fill = Palette.Sky, Type = Palette.Ink, Words = new[] { W("put your name down", -5.35), W("badie.rsvp", 0.35), W("put your name down", 5.35) } },
        };

        /// <summary>板子多高（米）</summary>
        public const double Tall = 0.86;
        public readonly Canvas Canvas;
        readonly Strip strip;
        string type;

        public Board(in Strip strip, ITextPainter text, bool upward = false)
        {
            this.strip = strip;
            var px = Math.Min(230, 4096 / strip.Length);
            Canvas = new Canvas((int)Math.Floor(strip.Length * px + 0.5), (int)Math.Floor(Tall * px + 0.5), upward) { Text = text };
        }

        public bool Draw(string type)
        {
            if (type == this.type) return false;
            this.type = type;
            var c = Canvas;
            double w = c.Width, h = c.Height;
            c.Reset();
            c.FillStyle = strip.Fill;
            c.FillRect(0, 0, w, h);
            c.FillStyle = type;
            c.Font(Sheets.Heavy, h * 0.54);
            c.TextAlign = TextAlign.Center;
            foreach (var word in strip.Words) c.FillText(word.Text, (word.At / strip.Length + 0.5) * w, h * 0.485);
            // 一块一块拼的缝
            c.FillStyle = strip.Fill == Palette.Ink ? Palette.Cream : Palette.Ink;
            c.GlobalAlpha = 0.16;
            var n = (int)Math.Floor(strip.Length / 2.35 + 0.5);
            for (var i = 1; i < n; i++) c.FillRect(i / (double)n * w - 1.5, 0, 3, h);
            c.GlobalAlpha = 1;
            c.FillStyle = type;
            c.FillRect(0, 0, w, h * 0.055);
            c.FillRect(0, h * 0.945, w, h * 0.055);
            return true;
        }
    }

    /// <summary>球迷挂在看台栏杆上的横幅：一共两张，自己的和对手的</summary>
    public sealed class Banner
    {
        public readonly Canvas Canvas;
        string words, fill;
        public Banner(ITextPainter text, bool upward = false) => Canvas = new Canvas(1024, 185, upward) { Text = text };

        public bool Draw(string words, string fill)
        {
            if (words == this.words && fill == this.fill) return false;
            this.words = words;
            this.fill = fill;
            var c = Canvas;
            c.Reset();
            c.FillStyle = Palette.Ink;
            c.FillRect(0, 0, 1024, 185);
            c.FillStyle = fill;
            c.FillRect(9, 9, 1006, 167);
            c.FillStyle = Palette.Ink;
            c.Font(Sheets.Heavy, 124);
            c.TextAlign = TextAlign.Center;
            c.FillText(words, 512, 98, 860);
            return true;
        }
    }

    /// <summary>对面墙上的大屏：城市名和比分</summary>
    public sealed class Scoreboard
    {
        public readonly Canvas Canvas;
        string title, left, right, accent;
        int a = -2, b, serving;
        public Scoreboard(ITextPainter text, bool upward = false) => Canvas = new Canvas(1280, 360, upward) { Text = text };

        /// <summary>a 为 −1：正在玩，比分在界面上已经有了，这里只写谁对谁。serving：0 没人、1 左边、2 右边</summary>
        public bool Draw(string title, string left, string right, int a, int b, string accent, int serving)
        {
            if (a < 0) b = 0;
            if (title == this.title && left == this.left && right == this.right && a == this.a && b == this.b && accent == this.accent && serving == this.serving) return false;
            this.title = title;
            this.left = left;
            this.right = right;
            this.a = a;
            this.b = b;
            this.accent = accent;
            this.serving = serving;
            var c = Canvas;
            c.Reset();
            c.FillStyle = Palette.Ink;
            c.FillRect(0, 0, 1280, 360);
            c.FillStyle = accent;
            c.FillRect(0, 0, 1280, 92);
            c.FillStyle = Palette.Ink;
            c.TextAlign = TextAlign.Center;
            c.Font(Sheets.Heavy, 62);
            c.FillText(title, 640, 49);
            c.Font(Sheets.Heavy, 84);
            c.FillStyle = Palette.Cream;
            if (a < 0)
            {
                c.Font(Sheets.Heavy, 118);
                c.FillText($"{left} – {right}", 640, 232, 1160);
                return true;
            }
            c.TextAlign = TextAlign.Left;
            c.FillText(left, 70, 226, 340);
            c.TextAlign = TextAlign.Right;
            c.FillText(right, 1210, 226, 340);
            c.TextAlign = TextAlign.Center;
            c.Font(Sheets.Heavy, 190);
            c.FillStyle = Palette.Lime;
            c.FillText(Digits(a), 520, 234);
            c.FillStyle = Palette.Cream;
            c.FillText(Digits(b), 760, 234);
            c.FillRect(618, 226, 44, 14);
            if (serving != 0)
            {
                c.FillStyle = Palette.Butter;
                c.BeginPath();
                c.Arc(serving == 1 ? 420 : 860, 234, 15, 0, 7);
                c.Fill();
            }
            return true;
        }

        // 比分最多 30：先备好，记分时不产生垃圾
        static readonly string[] Ready = Array.ConvertAll(new int[31], (_) => "");
        static string Digits(int n)
        {
            if (n < 0 || n >= Ready.Length) return n.ToString(System.Globalization.CultureInfo.InvariantCulture);
            if (Ready[n].Length == 0) Ready[n] = n.ToString(System.Globalization.CultureInfo.InvariantCulture);
            return Ready[n];
        }
    }

    /// <summary>衣服上印的字：背后名字和号码，胸口一行小字。黑底白字，着色器只看有多白。对应 scene/athlete.ts 的 Plate</summary>
    public sealed class Plate
    {
        public readonly Canvas Canvas;
        string name, number;
        public Plate(ITextPainter text, bool upward = false) => Canvas = new Canvas(1024, 512, upward) { Text = text };

        public bool Draw(string name, string number)
        {
            if (name == this.name && number == this.number) return false;
            this.name = name;
            this.number = number;
            var c = Canvas;
            c.Reset();
            c.FillStyle = "#000000";
            c.FillRect(0, 0, 1024, 512);
            c.FillStyle = "#ffffff";
            c.TextAlign = TextAlign.Center;
            c.Font(Sheets.Heavy, 76);
            c.LetterSpacing = 6;
            c.FillText(name.ToUpperInvariant(), 259, 118, 380);
            c.LetterSpacing = 0;
            c.Font(Sheets.Heavy, 250);
            c.FillText(number, 256, 300, 330);
            c.Font(Sheets.Heavy, 44);
            c.FillText("badie", 768 + 118, 118);
            return true;
        }
    }
}
