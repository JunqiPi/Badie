// 脸：画在透明小画布上，贴到头的正面。墨色圆头线条，和网站的插画一个手法。远看要读得出表情，所以眉眼都偏大
//
// 对应网页版的 scene/face.ts，一行对一行。数字都是米（头上的真实大小），U() 换成像素

using Badie.Rules;

namespace Badie.Draw
{
    public enum Mood : byte { Calm, Focus, Effort, Happy, Tired }

    public sealed class Face : IFace
    {
        /// <summary>画布一边对应头上多少米</summary>
        public const double Span = 0.26;
        public const string Ink = "#17140f";
        static readonly Drawn Plain = new Drawn { Eyes = "plain", Brows = "plain", Mouth = "plain", Extra = "none" };
        static readonly Rgba InkColor = Rgba.Hex(Ink), White = new Rgba(255, 255, 255), Egg = Rgba.Hex("#fffdf6"), Tongue = Rgba.Hex("#ff8f9c");
        // 按 Mood 的顺序
        static readonly double[] Tilt = { 0.001, 0.0055, 0.009, -0.002, -0.005 };
        static readonly double[] Lift = { 0, -0.0035, -0.0055, 0.005, 0.001 };
        static readonly double[] LidOf = { 1, 0.80, 0.52, 0, 0.6 };
        static readonly double[] Teeth = { -0.011, 0, 0.011 };
        static readonly double[] Freckles = { 0.022, 0.026, 0.031, 0.031, 0.04, 0.025, 0.027, 0.037, 0.037, 0.038 };

        public Canvas Canvas { get; }
        readonly Canvas c;
        readonly int size;
        readonly double eye, eyeY, mouthY;
        readonly Gradient cheek = new Gradient(), iris = new Gradient();
        public Look Look { get; set; }

        // 上一次画的是什么
        bool drawn;
        Mood mood;
        int open6, gaze4;
        string skin, hair, eyeColor;
        Drawn kind;

        /// <summary>eye、mouth：模型文件开头 face 里写的位置（左右、高低）。size：画布多大，网页是 1024</summary>
        public Face(Look look, double eyeX, double eyeY, double mouthY, int size = 1024, bool upward = false)
        {
            Look = look;
            eye = eyeX;
            this.eyeY = eyeY;
            this.mouthY = mouthY;
            this.size = size;
            Canvas = c = new Canvas(size, size, upward);
        }

        double U(double m) => m / Span * size;

        /// <summary>gaze：左右看，−1…1；open：眼睛睁开多少。没变就不画，返回 false。改过哪一块问 Canvas.TakeDirty</summary>
        public bool Draw(Mood mood, double open, double gaze)
        {
            // 睁眼 7 档、看的方向 9 档：差一点点的不重画
            var o6 = (int)JsMath.Round(open * 6);
            var g4 = (int)JsMath.Round(gaze * 4);
            var look = Look;
            var k = look.Face ?? Plain;
            var same = drawn && mood == this.mood && look.Skin == skin && look.Hair == hair && look.Eye == eyeColor
                && k.Eyes == kind.Eyes && k.Brows == kind.Brows && k.Mouth == kind.Mouth && k.Extra == kind.Extra;
            if (same && o6 == open6 && g4 == gaze4) return false;
            this.mood = mood;
            open6 = o6;
            gaze4 = g4;
            skin = look.Skin;
            hair = look.Hair;
            eyeColor = look.Eye;
            kind = k;
            drawn = true;
            // 只是眨眼、转眼珠：别的地方不动，只重画眼睛那一条
            if (same)
            {
                var big = Bulging;
                double w = U(big ? 0.085 : 0.066), up = U(big ? 0.054 : 0.033), down = U(big ? 0.05 : 0.024), m = size / 2.0;
                c.Limit(new Box((int)(m - w), (int)(m - up), (int)(m + w) + 1, (int)(m + down) + 1));
            }
            Paint(o6 / 6.0, g4 / 4.0);
            c.Unlimit();
            return true;
        }

        bool Bulging => kind.Eyes != "plain" && kind.Eyes != "sleepy" && kind.Eyes != "shiny" && kind.Eyes != "dots";

        void Paint(double o, double g)
        {
            c.Reset();
            c.Clear();
            c.Translate(size / 2.0, size / 2.0);
            c.LineCap = Cap.Round;
            c.LineJoin = Join.Round;
            var ex = U(eye * 1.02);
            var my = U(eyeY - mouthY);
            var dark = string.CompareOrdinal(skin, "#c0") < 0;
            var flush = kind.Extra == "blush" ? 2.2 : 0.42;
            for (var s = -1; s <= 1; s += 2)
            {
                cheek.Radial(s * ex * 1.35, U(0.03), 0, U(0.026))
                    .Stop(0, dark ? new Rgba(214, 92, 70, 0.2 * flush) : new Rgba(255, 120, 104, 0.34 * flush))
                    .Stop(1, dark ? new Rgba(214, 92, 70, 0) : new Rgba(255, 120, 104, 0));
                c.FillStyle = cheek;
                c.FillRect(-size / 2.0, -size / 2.0, size, size);
            }
            var tall = Eyes(o, g, ex);
            // 眉毛：一笔粗，表情主要靠它
            var tilt = Tilt[(int)mood];
            var lift = Lift[(int)mood];
            c.FillStyle = ShadeOf(hair);
            var thick = kind.Brows == "thick" || kind.Brows == "mono" ? 1.75 : 1;
            if (kind.Brows != "none")
                for (var s = -1; s <= 1; s += 2)
                {
                    var y = -U(0.0205 + lift + tall);
                    var t = U(kind.Brows == "worried" ? tilt - 0.0085 : tilt);
                    var inn = s * ex * (kind.Brows == "mono" ? -0.02 : 0.40);
                    // 眉头方、眉峰有角、眉尾收尖
                    c.BeginPath();
                    c.MoveTo(inn, y + t - U(0.0012) - U(0.004 * (thick - 1)));
                    c.LineTo(s * ex * 1.22, y - U(0.0088 * thick) + t * 0.1);
                    c.QuadraticCurveTo(s * ex * 1.52, y - U(0.0062) - t * 0.3, s * ex * 1.80, y + U(0.0022) - t * 0.5);
                    c.QuadraticCurveTo(s * ex * 1.45, y - U(0.0012) - t * 0.2, s * ex * 1.18, y - U(0.0012));
                    c.LineTo(inn + s * U(0.0010), y + t + U(0.0066));
                    c.ClosePath();
                    c.Fill();
                }
            // 鼻子：底下一小块影子
            var ny = U(eyeY - 1.612);
            c.FillStyle = Shadow(skin, 0.74);
            c.BeginPath();
            c.MoveTo(-U(0.0095), ny - U(0.0008));
            c.QuadraticCurveTo(-U(0.004), ny + U(0.0034), 0, ny + U(0.0022));
            c.QuadraticCurveTo(U(0.004), ny + U(0.0034), U(0.0095), ny - U(0.0008));
            c.QuadraticCurveTo(U(0.0055), ny + U(0.0072), 0, ny + U(0.0066));
            c.QuadraticCurveTo(-U(0.0055), ny + U(0.0072), -U(0.0095), ny - U(0.0008));
            c.Fill();
            // 捏出来的嘴画大一点，远看也认得出
            var big = kind.Mouth == "plain" ? 1 : 1.42;
            c.Save();
            c.Translate(0, my + (kind.Extra == "moustache" ? U(0.004) : 0));
            c.Scale(big, big);
            Mouth();
            c.Restore();
            Extra(ex, my, tall);
        }

        /// <summary>笑眯了 / 闭上：一道弯</summary>
        void Shut(double x, double w, double up)
        {
            c.LineWidth = U(0.0058);
            c.BeginPath();
            c.MoveTo(x - w, up * U(0.004));
            c.QuadraticCurveTo(x, -up * U(0.012), x + w, up * U(0.004));
            c.Stroke();
        }

        /// <summary>眼睛。返回眉毛要多抬高多少米</summary>
        double Eyes(double open, double gaze, double ex)
        {
            c.StrokeStyle = InkColor;
            if (kind.Eyes == "dots")
            {
                Dots(open, gaze, ex);
                return 0;
            }
            if (Bulging) return Big(open, gaze, ex);
            var shiny = kind.Eyes == "shiny";
            var lid = open * LidOf[(int)mood] * (kind.Eyes == "sleepy" ? 0.62 : 1);
            var more = shiny ? 1.25 : 1;
            var w = U(0.0182) * (shiny ? 1.08 : 1);
            var h = U(0.0128) * lid * more;
            var ball = Tint.Hex(eyeColor ?? "#4a2d1c");
            for (var s = -1; s <= 1; s += 2)
            {
                var x = s * (ex + U(0.0012));
                c.StrokeStyle = InkColor;
                if (lid < 0.2)
                {
                    var up = mood == Mood.Happy ? -1 : 1;
                    c.FillStyle = InkColor;
                    c.BeginPath();
                    c.MoveTo(x - w * 0.95, up * -U(0.001));
                    c.QuadraticCurveTo(x, up * U(0.0125), x + w * 0.95, up * -U(0.001));
                    c.QuadraticCurveTo(x, up * U(0.0055), x - w * 0.95, up * -U(0.001));
                    c.Fill();
                    continue;
                }
                // 眼白的形状：内眼角低、外眼角略高，上眼皮的最高点偏外
                double inX = x - s * w * 0.98, inY = U(0.0036), outX = x + s * w * 1.02, outY = -U(0.0012);
                c.Save();
                c.BeginPath();
                Lids(x, s, w, h, inX, inY, outX, outY);
                c.BezierCurveTo(x + s * w * 0.72, h * 0.72, x - s * w * 0.38, h * 0.98 + U(0.001), inX, inY);
                c.FillStyle = "#fbf8f1";
                c.Fill();
                c.Clip();
                double ix = x + gaze * U(0.0052) - s * U(0.0004), iy = -h * 0.10, rx = U(0.0096) * more, ry = U(0.0114) * more;
                c.FillStyle = iris.Linear(0, iy - ry, 0, iy + ry).Stop(0, ball.Times(0.28).Css()).Stop(0.5, ball.Times(0.8).Css()).Stop(1, ball.Times(1.9).Css());
                c.BeginPath();
                c.Ellipse(ix, iy, rx, ry, 0, 0, 7);
                c.Fill();
                c.LineWidth = U(0.0014);
                c.StrokeStyle = ball.Times(0.22).Css();
                c.Stroke();
                c.FillStyle = "#120c0a";
                c.BeginPath();
                c.Ellipse(ix, iy, rx * 0.46, ry * 0.48, 0, 0, 7);
                c.Fill();
                // 上眼皮落在眼球上的影子
                c.StrokeStyle = new Rgba(58, 44, 84, 0.38);
                c.LineWidth = U(0.0072);
                c.BeginPath();
                Lids(x, s, w, h, inX, inY, outX, outY);
                c.Stroke();
                c.FillStyle = White;
                c.BeginPath();
                c.Ellipse(ix - rx * 0.36, iy - ry * 0.34, U(0.0027) * more, U(0.0033) * more, 0.3, 0, 7);
                c.Fill();
                c.BeginPath();
                c.Arc(ix + rx * 0.42, iy + ry * 0.46, U(0.0013) * more, 0, 7);
                c.Fill();
                if (shiny)
                {
                    c.BeginPath();
                    c.Arc(ix + rx * 0.3, iy + ry * 0.4, U(0.0022), 0, 7);
                    c.Fill();
                }
                c.Restore();
                // 上睫毛：里细外粗，尾巴挑出去一点
                c.FillStyle = InkColor;
                c.BeginPath();
                Lids(x, s, w, h, inX, inY, outX, outY);
                c.LineTo(outX + s * U(0.0052), outY - U(0.0030));
                c.BezierCurveTo(x + s * w * 0.60, -h * 1.42 - U(0.0052), x - s * w * 0.52, -h * 1.05 - U(0.0040), inX - s * U(0.0010), inY - U(0.0004));
                c.ClosePath();
                c.Fill();
                // 双眼皮和下眼线：都是细的
                c.StrokeStyle = Shadow(skin, 0.62);
                c.LineWidth = U(0.0017);
                c.BeginPath();
                c.MoveTo(x - s * w * 0.60, -h * 0.98 - U(0.0052));
                c.QuadraticCurveTo(x + s * w * 0.35, -h * 1.22 - U(0.0088), outX + s * U(0.002), outY - U(0.0072));
                c.Stroke();
                c.StrokeStyle = InkColor;
                c.LineWidth = U(0.0015);
                c.BeginPath();
                c.MoveTo(outX - s * U(0.0008), outY + U(0.0010));
                c.QuadraticCurveTo(x + s * w * 0.62, h * 0.66, x + s * w * 0.12, h * 0.80);
                c.Stroke();
            }
            return shiny ? 0.004 : 0;
        }

        void Lids(double x, int s, double w, double h, double inX, double inY, double outX, double outY)
        {
            c.MoveTo(inX, inY);
            c.BezierCurveTo(x - s * w * 0.62, -h * 1.05, x + s * w * 0.42, -h * 1.42, outX, outY);
        }

        void Dots(double open, double gaze, double ex)
        {
            for (var s = -1; s <= 1; s += 2)
            {
                var x = s * ex * 0.96;
                if (mood == Mood.Happy) Shut(x, U(0.012), 1);
                else if (open < 0.2) Shut(x, U(0.01), -0.2);
                else
                {
                    var effort = mood == Mood.Effort;
                    c.FillStyle = InkColor;
                    c.BeginPath();
                    c.Ellipse(x + gaze * U(0.004), 0, U(effort ? 0.0062 : 0.0078), U(0.0105) * (effort ? 0.6 : mood == Mood.Tired ? 0.5 : open), 0, 0, 7);
                    c.Fill();
                }
            }
        }

        /// <summary>鼓出来的大白眼：瞳孔越小越傻，一使劲就缩成一个点</summary>
        double Big(double open, double gaze, double ex)
        {
            bool wide = kind.Eyes == "wide", wonky = kind.Eyes == "wonky";
            var line = U(0.0052);
            var big = wide ? 0.033 : 0.0295;
            for (var s = -1; s <= 1; s += 2)
            {
                var lop = wonky ? s < 0 ? 1.18 : 0.74 : 1;
                var r = U(big) * lop * (mood == Mood.Effort ? 1.1 : 1);
                var x = s * JsMath.Max(ex * 0.9, U(big) * 1.03);
                var y = -U(0.004) + (wonky ? s * U(0.0035) : 0);
                var lid = mood == Mood.Tired ? 0.5 : mood == Mood.Focus ? 0.2 : 0;
                if (open < 0.2)
                {
                    c.FillStyle = skin;
                    c.BeginPath();
                    c.Arc(x, y, r, 0, 7);
                    c.Fill();
                    c.LineWidth = line * 0.8;
                    c.Stroke();
                    c.BeginPath();
                    c.MoveTo(x - r, y);
                    c.LineTo(x + r, y);
                    c.LineWidth = line;
                    c.Stroke();
                    continue;
                }
                c.Save();
                c.BeginPath();
                c.Arc(x, y, r, 0, 7);
                c.FillStyle = Egg;
                c.Fill();
                c.Clip();
                c.FillStyle = new Rgba(120, 108, 150, 0.22);
                c.FillRect(x - r, y - r, r * 2, r * 0.5);
                // 两只眼不完全看一个方向
                var off = wonky ? -s * 0.42 : wide ? -s * 0.16 : -s * 0.08;
                var pupil = U(wide ? 0.0062 : 0.0088) * (mood == Mood.Effort ? 0.55 : mood == Mood.Happy ? 1.35 : 1);
                var drop = (mood == Mood.Tired ? 0.3 : 0.06) * r;
                c.FillStyle = InkColor;
                c.BeginPath();
                c.Arc(x + (gaze * 0.52 + off) * r, y + drop, pupil, 0, 7);
                c.Fill();
                c.FillStyle = White;
                c.BeginPath();
                c.Arc(x + (gaze * 0.52 + off) * r - pupil * 0.34, y - pupil * 0.36 + drop, pupil * 0.3, 0, 7);
                c.Fill();
                if (lid > 0 || mood == Mood.Happy)
                {
                    c.FillStyle = skin;
                    if (lid > 0) c.FillRect(x - r, y - r, r * 2, r * 2 * lid);
                    c.StrokeStyle = InkColor;
                    c.LineWidth = line;
                    c.BeginPath();
                    if (lid > 0)
                    {
                        c.MoveTo(x - r, y - r + r * 2 * lid);
                        c.LineTo(x + r, y - r + r * 2 * lid);
                        c.Stroke();
                    }
                    else
                    {
                        // 笑：下眼皮往上顶
                        c.MoveTo(x - r * 1.1, y + r * 1.1);
                        c.QuadraticCurveTo(x, y - r * 0.05, x + r * 1.1, y + r * 1.1);
                        c.Fill();
                        c.Stroke();
                    }
                }
                c.Restore();
                c.StrokeStyle = InkColor;
                c.LineWidth = line;
                c.BeginPath();
                c.Arc(x, y, r, 0, 7);
                c.Stroke();
            }
            return big - 0.012;
        }

        /// <summary>上排牙：当前形状里从 top 往下一条白的</summary>
        void Upper(double top, double high)
        {
            c.Save();
            c.Clip();
            c.FillStyle = White;
            c.FillRect(-U(0.04), top, U(0.08), high);
            c.Restore();
        }

        /// <summary>门牙：两颗大的，盖在下嘴唇上</summary>
        void Buck(double top)
        {
            c.FillStyle = Egg;
            c.LineWidth = U(0.0034);
            for (var s = -1; s <= 1; s += 2)
            {
                c.BeginPath();
                c.RoundRect(s < 0 ? -U(0.0088) : 0, top, U(0.0088), U(0.0125), U(0.002));
                c.Fill();
                c.Stroke();
            }
        }

        void Lick(double x, double y, double rx, double ry, double turn)
        {
            c.FillStyle = Tongue;
            c.BeginPath();
            c.Ellipse(x, y, rx, ry, turn, 0, 7);
            c.Fill();
            c.Stroke();
        }

        void Mouth()
        {
            var m = kind.Mouth;
            c.StrokeStyle = InkColor;
            c.FillStyle = "#7a2630";
            c.LineWidth = U(m == "plain" ? 0.0046 : 0.0038);
            var wide = m == "grin" ? 1.35 : m == "pout" ? 0.6 : 1;
            c.BeginPath();
            if (mood == Mood.Happy)
            {
                c.MoveTo(-U(0.021) * wide, -U(0.006));
                c.QuadraticCurveTo(0, -U(0.001), U(0.021) * wide, -U(0.006));
                c.QuadraticCurveTo(U(0.014) * wide, U(0.017), 0, U(0.0175));
                c.QuadraticCurveTo(-U(0.014) * wide, U(0.017), -U(0.021) * wide, -U(0.006));
                c.Fill();
                if (m != "teeth") Upper(-U(0.008), U(0.0085));
                if (m == "tongue")
                {
                    Lick(U(0.004), U(0.014), U(0.0085), U(0.011), 0);
                    c.BeginPath();
                    c.MoveTo(-U(0.021), -U(0.006));
                    c.QuadraticCurveTo(0, -U(0.001), U(0.021), -U(0.006));
                }
                c.Stroke();
                if (m == "teeth") Buck(-U(0.005));
                return;
            }
            if (mood == Mood.Effort)
            {
                c.MoveTo(-U(0.0145) * wide, -U(0.003));
                c.QuadraticCurveTo(0, -U(0.009), U(0.0145) * wide, -U(0.003));
                c.QuadraticCurveTo(U(0.0155) * wide, U(0.0105), 0, U(0.011));
                c.QuadraticCurveTo(-U(0.0155) * wide, U(0.0105), -U(0.0145) * wide, -U(0.003));
                c.Fill();
                Upper(-U(0.012), U(0.0092));
                c.Stroke();
                if (m == "teeth") Buck(-U(0.006));
                return;
            }
            if (mood == Mood.Tired)
            {
                c.Ellipse(0, U(0.001), U(0.0088), U(0.0062) * (m == "pout" ? 1.3 : 1), 0, 0, 7);
                c.Fill();
                c.Stroke();
                if (m == "tongue") Lick(U(0.003), U(0.0095), U(0.006), U(0.009), 0);
                return;
            }
            var firm = mood == Mood.Focus;
            switch (m)
            {
                case "grin":
                    c.MoveTo(-U(0.023), -U(0.004));
                    c.QuadraticCurveTo(0, U(0.004), U(0.023), -U(0.004));
                    c.QuadraticCurveTo(U(0.012), U(firm ? 0.008 : 0.0125), 0, U(firm ? 0.0085 : 0.013));
                    c.QuadraticCurveTo(-U(0.012), U(firm ? 0.008 : 0.0125), -U(0.023), -U(0.004));
                    c.FillStyle = Egg;
                    c.Fill();
                    c.Stroke();
                    c.LineWidth = U(0.002);
                    c.BeginPath();
                    foreach (var x in Teeth)
                    {
                        c.MoveTo(U(x), -U(0.001));
                        c.LineTo(U(x), U(0.0095));
                    }
                    c.Stroke();
                    break;
                case "teeth":
                    c.MoveTo(-U(0.014), -U(0.001));
                    c.QuadraticCurveTo(0, U(0.003), U(0.014), -U(0.002));
                    c.Stroke();
                    Buck(0);
                    break;
                case "tongue":
                    c.MoveTo(-U(0.0145), -U(0.002));
                    c.QuadraticCurveTo(0, U(0.007), U(0.0155), -U(0.004));
                    c.Stroke();
                    Lick(U(0.0075), U(0.0065), U(0.0055), U(0.0085), -0.15);
                    break;
                case "pout":
                    c.Ellipse(0, -U(0.001), U(0.0065), U(0.0036), 0, 0, 7);
                    c.FillStyle = "#e8837f";
                    c.Fill();
                    c.Stroke();
                    c.BeginPath();
                    c.Ellipse(0, U(0.0055), U(0.0055), U(0.0032), 0, 0, 7);
                    c.Fill();
                    c.Stroke();
                    break;
                case "cat":
                    c.MoveTo(-U(0.0135), -U(0.001));
                    c.QuadraticCurveTo(-U(0.0068), U(0.0085), 0, -U(0.002));
                    c.QuadraticCurveTo(U(0.0068), U(0.0085), U(0.0135), -U(0.001));
                    c.Stroke();
                    break;
                case "wobble":
                    c.MoveTo(-U(0.018), U(0.002));
                    c.BezierCurveTo(-U(0.013), -U(0.007), -U(0.008), -U(0.007), -U(0.004), 0);
                    c.BezierCurveTo(0, U(0.007), U(0.005), U(0.007), U(0.009), 0);
                    c.QuadraticCurveTo(U(0.013), -U(0.006), U(0.018), -U(0.001));
                    c.Stroke();
                    break;
                default:
                    // 一笔有粗细的线：中间重、两头轻，一边嘴角微微上去；下面一点唇影
                    c.FillStyle = InkColor;
                    c.MoveTo(-U(0.0165), -U(firm ? -0.0008 : 0.0012));
                    c.QuadraticCurveTo(-U(0.004), U(firm ? -0.0008 : 0.0026), 0, U(firm ? 0.0002 : 0.0022));
                    c.QuadraticCurveTo(U(0.006), U(firm ? -0.0006 : 0.0022), U(0.0178), -U(firm ? 0.0002 : 0.0036));
                    c.QuadraticCurveTo(U(0.006), U(firm ? 0.0036 : 0.0056), 0, U(firm ? 0.0040 : 0.0054));
                    c.QuadraticCurveTo(-U(0.006), U(firm ? 0.0034 : 0.0056), -U(0.0165), -U(firm ? -0.0008 : 0.0012));
                    c.Fill();
                    c.BeginPath();
                    c.LineWidth = U(0.0026);
                    c.StrokeStyle = Shadow(skin, 0.80);
                    c.MoveTo(-U(0.0062), U(0.0108));
                    c.QuadraticCurveTo(0, U(0.0126), U(0.0062), U(0.0108));
                    c.Stroke();
                    break;
            }
        }

        void Extra(double ex, double my, double tall)
        {
            c.StrokeStyle = InkColor;
            switch (kind.Extra)
            {
                case "glasses":
                case "shades":
                    Glasses(ex, tall > 0.005, kind.Extra == "shades");
                    break;
                case "moustache":
                {
                    var y = my - U(0.0135);
                    c.FillStyle = ShadeOf(hair);
                    c.BeginPath();
                    c.MoveTo(0, y - U(0.002));
                    for (var s = 1; s >= -1; s -= 2)
                    {
                        if (s < 0) c.MoveTo(0, y - U(0.002));
                        c.BezierCurveTo(s * U(0.008), y - U(0.009), s * U(0.022), y - U(0.004), s * U(0.03), y - U(0.007));
                        c.BezierCurveTo(s * U(0.026), y + U(0.008), s * U(0.008), y + U(0.009), 0, y + U(0.004));
                    }
                    c.Fill();
                    break;
                }
                case "beard":
                    c.Save();
                    c.FillStyle = ShadeOf(hair);
                    // 胡子垫在已经画好的嘴下面
                    c.CompositeOperation = Blend.DestinationOver;
                    c.BeginPath();
                    c.MoveTo(-U(0.1), my - U(0.05));
                    c.BezierCurveTo(-U(0.062), my - U(0.004), -U(0.034), my - U(0.021), 0, my - U(0.019));
                    c.BezierCurveTo(U(0.034), my - U(0.021), U(0.062), my - U(0.004), U(0.1), my - U(0.05));
                    c.LineTo(U(0.1), my + U(0.07));
                    c.LineTo(-U(0.1), my + U(0.07));
                    c.Fill();
                    c.Restore();
                    break;
                case "freckles":
                    c.FillStyle = ShadeOf(skin, 0.62);
                    for (var s = -1; s <= 1; s += 2)
                        for (var i = 0; i < Freckles.Length; i += 2)
                        {
                            c.BeginPath();
                            c.Arc(s * U(Freckles[i]), U(Freckles[i + 1] + tall * 0.5), U(0.0019), 0, 7);
                            c.Fill();
                        }
                    break;
                case "plaster":
                    c.Save();
                    c.Translate(0, U(0.031));
                    c.Rotate(-0.22);
                    c.FillStyle = "#f7d9b0";
                    c.LineWidth = U(0.0032);
                    c.BeginPath();
                    c.RoundRect(-U(0.019), -U(0.0058), U(0.038), U(0.0116), U(0.0055));
                    c.Fill();
                    c.Stroke();
                    c.FillStyle = "#e9bd86";
                    c.FillRect(-U(0.0065), -U(0.0042), U(0.013), U(0.0084));
                    c.Restore();
                    break;
            }
        }

        void Glasses(double ex, bool bulge, bool shades)
        {
            var r = U(bulge ? 0.034 : 0.0265);
            var x = JsMath.Max(ex, r * 1.12);
            c.LineWidth = U(0.0056);
            for (var s = -1; s <= 1; s += 2)
            {
                c.BeginPath();
                if (!shades) c.Arc(s * x, 0, r, 0, 7);
                else
                {
                    c.RoundRect(s * x - r, -r * 0.72, r * 2, r * 1.5, r * 0.3, r * 0.3, r * 0.75, r * 0.75);
                    c.FillStyle = InkColor;
                    c.Fill();
                    c.Save();
                    c.Clip();
                    c.StrokeStyle = new Rgba(255, 255, 255, 0.55);
                    c.LineWidth = U(0.006);
                    c.BeginPath();
                    c.MoveTo(s * x - r * 0.5, r * 0.5);
                    c.LineTo(s * x + r * 0.1, -r * 0.7);
                    c.Stroke();
                    c.Restore();
                    c.StrokeStyle = InkColor;
                    c.LineWidth = U(0.0056);
                }
                // 墨镜到这里路径已经换成那道反光了：网页版就是这样，反光上会再描一遍墨线
                c.Stroke();
                c.BeginPath();
                c.MoveTo(s * (x + r), -r * 0.2);
                c.LineTo(s * U(0.09), -r * 0.35);
                c.Stroke();
            }
            c.BeginPath();
            c.MoveTo(-(x - r), -r * 0.1);
            c.QuadraticCurveTo(0, -r * 0.38, x - r, -r * 0.1);
            c.Stroke();
        }

        /// <summary>比原来的颜色深一档：眉毛、胡子、雀斑</summary>
        static Rgba ShadeOf(string color, double most = 0.3)
        {
            Tint.Hex(color).ToHsl(out var h, out var s, out var l);
            return Tint.Hsl(h, s * 0.8, JsMath.Min(l * 0.62, most)).Css();
        }

        /// <summary>皮肤的影子色：往暖里压</summary>
        static Rgba Shadow(string skin, double k) => Tint.Hex(skin).Times(k, k * 0.68, k * 0.60).Css();
    }
}
