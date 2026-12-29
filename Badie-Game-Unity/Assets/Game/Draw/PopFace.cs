// 潮玩人物的脸：大眼睛、一整块粗睫毛、眼里一颗四角星。画在贴图上，投到头的正面；
// 睫毛盖在头发上面（Pop.shader 的头发也读这张图里最深的那部分），远看眼神也不会被刘海吃掉。
//
// 对应网页版的 scene/popface.ts，一行对一行。数字都是毫米，y 往下

using System;
using Badie.Rules;

namespace Badie.Draw
{
    /// <summary>画脸的：两种画风各一个</summary>
    public interface IFace
    {
        Canvas Canvas { get; }
        Look Look { get; set; }
        /// <summary>gaze：左右看，−1…1；open：眼睛睁开多少。没变就不画，返回 false</summary>
        bool Draw(Mood mood, double open, double gaze);
    }

    public sealed class PopFace : IFace
    {
        public const string Plum = "#2a1238";
        const string EyeColor = "#eb3f6c";
        static readonly Rgba PlumColor = Rgba.Hex(Plum), Star = Rgba.Hex("#fff3c4"), White = Rgba.Hex("#fff1ea"), Tooth = Rgba.Hex("#fff6ee"), Inside = Rgba.Hex("#7a1838"), Tongue = Rgba.Hex("#ff6f86");
        static readonly Drawn Plain = new Drawn { Eyes = "plain", Brows = "plain", Mouth = "plain", Extra = "none" };
        // 按 Mood 的顺序：平静、盯着、使劲、高兴、累
        static readonly double[] LidOf = { 0, 3, -13, 0, 11 }, Tilt = { 0, 9, 15, -6, -10 }, BrowAt = { -84, -76, -74, -92, -84 };
        static readonly (double X, double Y)[] Dots = { (70, 58), (88, 50), (104, 60), (84, 70) };

        public Canvas Canvas { get; }
        public Look Look { get; set; }
        readonly Canvas c;
        readonly int size;
        readonly double span, middle, low;
        readonly Gradient cheek = new Gradient(), glass = new Gradient();

        bool drawn;
        Mood mood;
        int open6, gaze4;
        string skin, hair, eyeColor;
        bool lash;
        Drawn kind;

        /// <summary>eye、mouth、span：模型文件开头 face 里写的</summary>
        public PopFace(Look look, double eyeX, double eyeY, double mouthY, double span, int size = 1024, bool upward = false)
        {
            Look = look;
            middle = eyeX * 1000;
            low = (eyeY - mouthY) * 1000;
            this.span = span * 1000;
            this.size = size;
            Canvas = c = new Canvas(size, size, upward);
        }

        public bool Draw(Mood mood, double open, double gaze)
        {
            var o6 = (int)JsMath.Round(open * 6);
            var g4 = (int)JsMath.Round(gaze * 4);
            var look = Look;
            var k = look.Face ?? Plain;
            var same = drawn && mood == this.mood && look.Skin == skin && look.Hair == hair && look.Eye == eyeColor && (look.Lash ?? false) == lash
                && k.Eyes == kind.Eyes && k.Brows == kind.Brows && k.Mouth == kind.Mouth && k.Extra == kind.Extra;
            if (same && o6 == open6 && g4 == gaze4) return false;
            this.mood = mood;
            open6 = o6;
            gaze4 = g4;
            skin = look.Skin;
            hair = look.Hair;
            eyeColor = look.Eye;
            lash = look.Lash ?? false;
            kind = k;
            drawn = true;
            // 只是眨眼、转眼珠：别的地方不动，只重画眼睛那一条
            if (same)
            {
                double u = size / span, m = size / 2.0;
                c.Limit(new Box(0, (int)(m - 72 * u), size, (int)(m + 52 * u) + 1));
            }
            Paint(o6 / 6.0, g4 / 4.0);
            c.Unlimit();
            return true;
        }

        void Paint(double o, double g)
        {
            c.Reset();
            c.Clear();
            var k = size / span;
            c.SetTransform(k, 0, 0, k, size / 2.0, size / 2.0);
            c.LineCap = Cap.Round;
            c.LineJoin = Join.Round;
            for (var s = -1; s <= 1; s += 2)
            {
                c.FillStyle = cheek.Radial(s * 112, 48, 0, 34).Stop(0, new Rgba(255, 96, 110, kind.Extra == "blush" ? 0.72 : lash ? 0.3 : 0.14)).Stop(1, new Rgba(255, 96, 110, 0));
                c.FillRect(-200, -60, 400, 200);
                c.Save();
                c.Translate(s * middle, 0);
                c.Scale(s * 1.07, 1.07);
                // 外眼角往上提一点，眼神才利落
                if (kind.Eyes != "dots" && kind.Brows != "worried" && kind.Brows != "plain") c.Rotate(-0.11);
                if (kind.Eyes == "dots") Dot(o);
                else Eye(kind.Eyes == "sleepy" ? o * 0.72 : o, kind.Eyes == "wonky" ? (s > 0 ? 0.8 : -0.5) : g * s);
                c.Restore();
                if (kind.Brows != "none") Brow(s);
            }
            if (kind.Brows == "mono") Line(Hairline, 13, -44, -84, 0, -76, 44, -84);
            c.FillStyle = new Rgba(200, 62, 74, 0.9);
            c.BeginPath();
            c.Ellipse(0, 24, 2.4, 3.6, 0, 0, 7);
            c.Fill();
            c.Save();
            c.Translate(0, low);
            Lips(mood, kind.Mouth, lash);
            c.Restore();
            Bits();
        }

        /// <summary>上睫毛：里细外粗，尾巴往上挑。d：整块往下落多少</summary>
        void Lash(double d)
        {
            c.FillStyle = PlumColor;
            c.BeginPath();
            if (!lash)
            {
                // 利落的一道粗眼皮：平着过去，外角收成一个尖
                c.MoveTo(-54, -10 + d * 0.6);
                c.BezierCurveTo(-30, -31 + d, 6, -44 + d, 40, -45 + d);
                c.LineTo(92, -45 + d * 0.8);
                c.BezierCurveTo(86, -30 + d * 0.8, 80, -14 + d * 0.6, 72, d * 0.4);
                c.BezierCurveTo(71, -14 + d * 0.8, 66, -23 + d * 0.9, 56, -25 + d);
                c.BezierCurveTo(24, -29 + d, -14, -23 + d, -54, -10 + d * 0.6);
                c.Fill();
                return;
            }
            c.MoveTo(-56, -3 + d * 0.5);
            c.BezierCurveTo(-40, -25 + d, -16, -42 + d, 16, -46 + d);
            c.BezierCurveTo(44, -49 + d, 64, -43 + d * 0.8, 104, -52 + d * 0.7);
            c.BezierCurveTo(98, -34 + d * 0.8, 84, -21 + d * 0.8, 68, -15 + d * 0.8);
            c.BezierCurveTo(48, -21 + d, 12, -22 + d, -14, -17 + d);
            c.BezierCurveTo(-32, -13 + d, -44, -8 + d * 0.6, -56, -3 + d * 0.5);
            c.Fill();
        }

        void Blob(double x, double y, double rx, double ry)
        {
            c.BeginPath();
            c.Ellipse(x, y, rx, ry, 0, 0, 7);
            c.Fill();
        }

        /// <summary>一只眼：外眼角在 +x。原点是眼睛正中</summary>
        void Eye(double open, double gaze)
        {
            if (mood == Mood.Happy || open < 0.2)
            {
                // 笑：弯上去；眨眼：弯下来
                var up = mood == Mood.Happy ? 1 : -0.7;
                Line(PlumColor, 11, -44, 8, 6, 8 - 46 * up, 54, 6);
                if (lash) Line(PlumColor, 8, 50, 4, 66, 2, 82, -10);
                return;
            }
            bool wide = kind.Eyes == "wide";
            var lid = LidOf[(int)mood] + (1 - open) * 34 - (wide ? 9 : 0);
            var iris = Tint.Hex(string.IsNullOrEmpty(eyeColor) ? EyeColor : eyeColor);
            // 眼白：上边让睫毛盖住，下边一道平平的弧
            c.Save();
            c.BeginPath();
            c.MoveTo(-47, -8 + lid * 0.5);
            c.BezierCurveTo(-30, -32 + lid, 30, -40 + lid, 70, -20 + lid * 0.8);
            c.BezierCurveTo(70, 8, 63, 31, 44, 38);
            c.BezierCurveTo(14, 39, -22, 35, -43, 25);
            c.ClosePath();
            c.FillStyle = White;
            c.Fill();
            c.Clip();
            var small = (mood == Mood.Effort ? 0.86 : 1) * (wide ? 0.74 : kind.Eyes == "googly" ? 0.62 : 1);
            var x = -2 + gaze * 13;
            const double y = 4;
            c.FillStyle = iris.Times(0.42).Css();
            Blob(x, y, 42 * small, 45 * small);
            c.FillStyle = iris.Css();
            Blob(x, y + 9, 37 * small, 34 * small);
            c.FillStyle = iris.Times(0.5).Css();
            Blob(x, y - 13, 38 * small, 24 * small);
            c.FillStyle = new Rgba(255, 214, 206, 0.55);
            Blob(x, y + 31 * small, 20, 7);
            c.FillStyle = new Rgba(70, 20, 80, 0.32);
            c.FillRect(-60, -60 + lid, 140, 44);
            c.Restore();
            // 四角星
            c.FillStyle = Star;
            c.BeginPath();
            const double r = 20;
            double sx = x - 1, sy = y - 6 + Math.Max(0, lid * 0.5);
            for (var i = 0; i < 4; i++)
            {
                double a = i * Math.PI / 2 - Math.PI / 2, b = a + Math.PI / 4, a2 = a + Math.PI / 2;
                var px = sx + Math.Cos(a) * r * (i % 2 == 1 ? 0.86 : 1.12);
                var py = sy + Math.Sin(a) * r * 1.12;
                if (i == 0) c.MoveTo(px, py);
                c.LineTo(px, py);
                c.QuadraticCurveTo(sx + Math.Cos(b) * r * 0.16, sy + Math.Sin(b) * r * 0.16, sx + Math.Cos(a2) * r * (i % 2 == 1 ? 1.12 : 0.86), sy + Math.Sin(a2) * r * 1.12);
            }
            c.Fill();
            if (kind.Eyes == "shiny")
            {
                Blob(x + 17, y + 15, 7, 9);
                Blob(x - 19, y + 11, 4.5, 6);
            }
            // 外眼角往下带一笔，下眼线收住
            c.FillStyle = PlumColor;
            c.BeginPath();
            c.MoveTo(62, -24 + lid * 0.8);
            c.LineTo(76, -26 + lid * 0.8);
            c.BezierCurveTo(76, 6, 66, 32, 42, 41);
            c.BezierCurveTo(58, 26, 63, 4, 62, -24 + lid * 0.8);
            c.Fill();
            c.StrokeStyle = new Rgba(150, 42, 72, 0.75);
            c.LineWidth = 3;
            c.BeginPath();
            c.MoveTo(-42, 27);
            c.BezierCurveTo(-22, 35, 14, 40, 44, 39);
            c.Stroke();
            Lash(lid);
        }

        /// <summary>豆豆眼</summary>
        void Dot(double open)
        {
            if (mood == Mood.Happy || open < 0.2)
            {
                Line(PlumColor, 11, -26, 6, 4, mood == Mood.Happy ? -26 : 20, 34, 6);
                return;
            }
            c.FillStyle = PlumColor;
            Blob(4, 0, 17, 25 * Math.Max(0.4, open) * (mood == Mood.Effort ? 1.15 : 1));
            c.FillStyle = Star;
            Blob(9, -9, 5, 6.5);
        }

        /// <summary>眉毛、胡子的颜色：头发往深紫里压</summary>
        Rgba Hairline
        {
            get
            {
                Tint a = Tint.Hex(hair), b = Tint.Hex(Plum);
                return new Tint(a.R + (b.R - a.R) * 0.97, a.G + (b.G - a.G) * 0.97, a.B + (b.B - a.B) * 0.97).Css();
            }
        }

        void Line(in Rgba color, double width, double ax, double ay, double bx, double by, double dx, double dy)
        {
            c.StrokeStyle = color;
            c.LineWidth = width;
            c.BeginPath();
            c.MoveTo(ax, ay);
            c.QuadraticCurveTo(bx, by, dx, dy);
            c.Stroke();
        }

        void Bits()
        {
            switch (kind.Extra)
            {
                case "freckles":
                    c.FillStyle = new Rgba(190, 84, 60, 0.75);
                    for (var s = -1; s <= 1; s += 2) foreach (var (x, y) in Dots) Blob(s * x, y, 3.6, 3.6);
                    break;
                case "plaster":
                    c.Save();
                    c.Translate(104, 62);
                    c.Rotate(-0.5);
                    c.FillStyle = "#fde134";
                    c.StrokeStyle = PlumColor;
                    c.LineWidth = 4;
                    c.BeginPath();
                    c.RoundRect(-32, -12, 64, 24, 10);
                    c.Fill();
                    c.Stroke();
                    c.FillStyle = new Rgba(42, 18, 56, 0.3);
                    c.FillRect(-10, -10, 20, 20);
                    c.Restore();
                    break;
                case "glasses":
                case "shades":
                    for (var s = -1; s <= 1; s += 2)
                    {
                        c.BeginPath();
                        c.RoundRect(s * (middle + 6) - 66, -56, 132, 108, 40);
                        if (kind.Extra == "shades")
                        {
                            c.FillStyle = glass.Linear(0, -56, 0, 52).Stop(0, PlumColor).Stop(1, "#b0409c");
                            c.Fill();
                            c.Save();
                            c.Clip();
                            c.FillStyle = new Rgba(255, 241, 226, 0.5);
                            c.BeginPath();
                            c.MoveTo(s * middle - 40, -60);
                            c.LineTo(s * middle - 14, -60);
                            c.LineTo(s * middle - 54, 56);
                            c.LineTo(s * middle - 80, 56);
                            c.Fill();
                            c.Restore();
                            c.BeginPath();
                            c.RoundRect(s * (middle + 6) - 66, -56, 132, 108, 40);
                        }
                        c.StrokeStyle = PlumColor;
                        c.LineWidth = 9;
                        c.Stroke();
                    }
                    Line(PlumColor, 9, -26, -8, 0, -20, 26, -8);
                    break;
                case "beard":
                    c.FillStyle = Hairline;
                    c.BeginPath();
                    c.MoveTo(-108, low - 34);
                    c.BezierCurveTo(-100, low + 40, -46, low + 72, 0, low + 72);
                    c.BezierCurveTo(46, low + 72, 100, low + 40, 108, low - 34);
                    c.BezierCurveTo(84, low + 6, 44, low - 26, 0, low - 24);
                    c.BezierCurveTo(-44, low - 26, -84, low + 6, -108, low - 34);
                    c.Fill();
                    c.FillStyle = skin;
                    Blob(0, low + 3, 30, 15);
                    c.Save();
                    c.Translate(0, low);
                    Lips(Mood.Calm, "plain", false);
                    c.Restore();
                    break;
                case "moustache":
                    c.FillStyle = Hairline;
                    c.BeginPath();
                    c.MoveTo(0, low - 24);
                    c.BezierCurveTo(22, low - 34, 40, low - 12, 62, low - 24);
                    c.BezierCurveTo(54, low - 2, 20, low - 2, 0, low - 12);
                    c.BezierCurveTo(-20, low - 2, -54, low - 2, -62, low - 24);
                    c.BezierCurveTo(-40, low - 12, -22, low - 34, 0, low - 24);
                    c.Fill();
                    break;
            }
        }

        void Brow(int s)
        {
            double tilt = Tilt[(int)mood], y = BrowAt[(int)mood];
            if (lash && kind.Brows == "plain")
            {
                Line(Hairline, 9, s * 40, y + tilt, s * 86, y - 9, s * 122, y + 4 - tilt * 0.3);
                return;
            }
            // 里粗外尖的一笔，里头压得低
            var fat = kind.Brows == "thick" ? 18 : 10.5;
            var (i, o) = kind.Brows == "worried" ? (-16, 14) : kind.Brows == "thick" ? (16, -10) : (6, 0);
            c.FillStyle = Hairline;
            c.BeginPath();
            c.MoveTo(s * 34, y + tilt + i - fat);
            c.QuadraticCurveTo(s * 84, y - 12 - fat * 0.7, s * 136, y + 10 + o - tilt * 0.3);
            c.QuadraticCurveTo(s * 84, y - 6 + fat, s * 36, y + tilt + i + fat);
            c.ClosePath();
            c.Fill();
        }

        void Laugh(double wide, double top, double deep, double bend)
        {
            c.BeginPath();
            c.MoveTo(-wide, top);
            c.QuadraticCurveTo(0, top + bend, wide, top);
            c.BezierCurveTo(wide * 0.95, top + deep * 0.9, wide * 0.4, top + deep, 0, top + deep);
            c.BezierCurveTo(-wide * 0.4, top + deep, -wide * 0.95, top + deep * 0.9, -wide, top);
        }
        void Moon()
        {
            c.BeginPath();
            c.MoveTo(-32, -8);
            c.QuadraticCurveTo(0, 2, 32, -8);
            c.BezierCurveTo(26, 20, -26, 20, -32, -8);
        }

        void Lips(Mood mood, string mouth, bool lash)
        {
            Rgba line = lash ? "#b8304e" : "#7a2440";
            if (mood == Mood.Happy || mood == Mood.Effort)
            {
                var happy = mood == Mood.Happy;
                double wide = happy ? 30 : 25, top = happy ? -8 : -12, deep = happy ? 34 : 30, bend = happy ? 9 : -7;
                Laugh(wide, top, deep, bend);
                c.FillStyle = Inside;
                c.Fill();
                c.Save();
                c.Clip();
                c.FillStyle = Tongue;
                Blob(0, top + deep + 2, wide * 0.62, 13);
                // 一颗小虎牙
                c.FillStyle = Tooth;
                c.BeginPath();
                c.MoveTo(-wide * 0.62, top - 4);
                c.LineTo(-wide * 0.42, top + 13);
                c.LineTo(-wide * 0.18, top - 4);
                c.Fill();
                c.Restore();
                c.StrokeStyle = PlumColor;
                c.LineWidth = 4.5;
                Laugh(wide, top, deep, bend);
                c.Stroke();
                return;
            }
            c.StrokeStyle = line;
            c.LineWidth = 5;
            if (mood == Mood.Tired)
            {
                c.FillStyle = Inside;
                Blob(0, 2, 10, 8);
                c.Stroke();
                return;
            }
            if (mouth == "teeth")
            {
                // 一口白牙：两头方方的，中间一道缝
                void Wide()
                {
                    c.BeginPath();
                    c.MoveTo(-46, -16);
                    c.QuadraticCurveTo(0, -8, 46, -16);
                    c.BezierCurveTo(46, 14, 26, 21, 0, 21);
                    c.BezierCurveTo(-26, 21, -46, 14, -46, -16);
                }
                Wide();
                c.FillStyle = Tooth;
                c.Fill();
                Line("rgba(150,90,130,.5)", 3, -42, 3, 0, 9, 42, 3);
                c.StrokeStyle = PlumColor;
                c.LineWidth = 5.5;
                Wide();
                c.Stroke();
                return;
            }
            if (mouth is "grin" or "tongue")
            {
                // 咧嘴：一牙弯月，露牙或吐舌头
                Moon();
                c.FillStyle = Inside;
                c.Fill();
                if (mouth == "tongue")
                {
                    c.FillStyle = Tongue;
                    c.BeginPath();
                    c.Ellipse(9, 14, 11, 15, 0.15, 0, 7);
                    c.Fill();
                }
                c.StrokeStyle = PlumColor;
                c.LineWidth = 4.5;
                Moon();
                c.Stroke();
                return;
            }
            var firm = mood == Mood.Focus;
            if (mouth == "smile")
            {
                Line(line, 5, -19, -4, 0, 10, 19, -4);
                return;
            }
            if (mouth == "cat")
            {
                Line(line, 5, -24, -3, -13, 13, 0, -2);
                Line(line, 5, 0, -2, 13, 13, 24, -3);
                return;
            }
            c.BeginPath();
            if (mouth == "wobble")
            {
                c.MoveTo(-24, 0);
                c.BezierCurveTo(-14, -10, -10, 9, 0, 0);
                c.BezierCurveTo(10, -9, 14, 10, 24, 0);
            }
            else if (!lash && mouth == "plain")
            {
                // 不长睫毛的那种脸默认是一边嘴角挑起来的笑
                c.MoveTo(-26, firm ? 0 : -6);
                c.BezierCurveTo(-16, 8, 10, 8, 30, firm ? 0 : -2);
            }
            else
            {
                double w = firm ? 13 : 15;
                c.MoveTo(-w, 7);
                c.QuadraticCurveTo(-3, -9, 0, -8);
                c.QuadraticCurveTo(3, -9, w, 7);
            }
            c.Stroke();
        }
    }
}
