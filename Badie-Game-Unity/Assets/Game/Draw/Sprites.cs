// 小图：球的影子、追光落地的一圈、击球爆花、时机圈、地上的圈。对应网页版的 scene/effects.ts。
// 都不会变，开场各画一次

using System;

namespace Badie.Draw
{
    public enum Pop { Clean, Good, Floor, Smash, Shock, Feather }
    public enum RingKind { Easy, Firm, Hard, Now, Inner }

    public static class Sprites
    {
        static Canvas Square(int size, bool upward) => new Canvas(size, size, upward);

        static Canvas Glow(int size, bool upward, params (double at, Rgba color)[] stops)
        {
            var c = Square(size, upward);
            var g = new Gradient().Radial(size / 2.0, size / 2.0, 0, size / 2.0);
            foreach (var (at, color) in stops) g.Stop(at, color);
            c.FillStyle = g;
            c.FillRect(0, 0, size, size);
            return c;
        }

        /// <summary>球正下方的影子</summary>
        public static Canvas Spot(bool upward = false) => Glow(128, upward, (0, new Rgba(10, 8, 20, 0.95)), (0.45, new Rgba(10, 8, 20, 0.6)), (1, new Rgba(10, 8, 20, 0)));

        /// <summary>追光落在地上的一圈亮（叠加着画）</summary>
        public static Canvas Beam(bool upward = false) => Glow(256, upward, (0, new Rgba(255, 248, 226, 0.62)), (0.78, new Rgba(255, 244, 214, 0.4)), (0.9, new Rgba(255, 244, 214, 0.1)), (1, new Rgba(255, 244, 214, 0)));

        /// <summary>击球爆花</summary>
        public static Canvas Burst(Pop kind, bool upward = false)
        {
            switch (kind)
            {
                case Pop.Clean: return Rays(Palette.Lime, 12, 0.24, 0.45, 9, upward);
                case Pop.Good: return Rays("#ffffff", 8, 0.27, 0.4, 7, upward);
                case Pop.Floor: return Rays(Palette.Cream, 7, 0.2, 0.36, 8, upward);
                case Pop.Smash: return Smash(upward);
                case Pop.Shock: return Hoop(14, "#ffffff", 11, 20, upward);
                default:
                {
                    var c = Square(64, upward);
                    c.Translate(32, 32);
                    c.BeginPath();
                    c.Ellipse(0, 0, 8, 24, 0, 0, 7);
                    c.FillStyle = "#ffffff";
                    c.StrokeStyle = Palette.Ink;
                    c.LineWidth = 4;
                    c.Fill();
                    c.Stroke();
                    return c;
                }
            }
        }

        /// <summary>几条短线从中间放射出去</summary>
        static Canvas Rays(string color, int n, double from, double to, double w, bool upward)
        {
            const int s = 256;
            var c = Square(s, upward);
            c.Translate(s / 2.0, s / 2.0);
            c.LineCap = Cap.Round;
            for (var pass = 0; pass < 2; pass++)
            {
                c.StrokeStyle = pass == 0 ? Palette.Ink : color;
                c.LineWidth = pass == 0 ? w + w * 0.9 : w;
                for (var i = 0; i < n; i++)
                {
                    var a = i / (double)n * Math.PI * 2 + 0.2;
                    var far = i % 2 != 0 ? 0.86 : 1;
                    c.BeginPath();
                    c.MoveTo(Math.Cos(a) * s * from, Math.Sin(a) * s * from);
                    c.LineTo(Math.Cos(a) * s * to * far, Math.Sin(a) * s * to * far);
                    c.Stroke();
                }
            }
            return c;
        }

        /// <summary>完美杀球：长短不齐的尖角，外面一圈墨线，中间留白</summary>
        static Canvas Smash(bool upward)
        {
            const int s = 512;
            var c = Square(s, upward);
            c.Translate(s / 2.0, s / 2.0);
            c.LineJoin = Join.Round;
            void Star(int n, double outer, double inner, double turn)
            {
                c.BeginPath();
                for (var i = 0; i < n * 2; i++)
                {
                    var a = i / (n * 2.0) * Math.PI * 2 + turn;
                    var r = s * (i % 2 != 0 ? inner : outer * (0.74 + 0.26 * Math.Abs(Math.Sin(i * 2.4))));
                    c.LineTo(Math.Cos(a) * r, Math.Sin(a) * r);
                }
                c.ClosePath();
            }
            Star(13, 0.47, 0.25, 0.1);
            c.StrokeStyle = Palette.Ink;
            c.LineWidth = 20;
            c.Stroke();
            c.FillStyle = "#ff7d6b";
            c.Fill();
            Star(11, 0.34, 0.18, 0.4);
            c.FillStyle = Palette.Butter;
            c.Fill();
            Star(9, 0.2, 0.1, 0.2);
            c.FillStyle = "#ffffff";
            c.Fill();
            return c;
        }

        /// <summary>墨色描边的一个圈</summary>
        static Canvas Hoop(double inset, string color, double line, double ink, bool upward)
        {
            const int s = 256;
            var c = Square(s, upward);
            for (var pass = 0; pass < 2; pass++)
            {
                c.StrokeStyle = pass == 0 ? Palette.Ink : color;
                c.LineWidth = pass == 0 ? ink : line;
                c.BeginPath();
                c.Arc(s / 2.0, s / 2.0, s / 2.0 - inset, 0, 7);
                c.Stroke();
            }
            return c;
        }

        /// <summary>时机圈：外圈按难度三种颜色、可以挥的那一刻一种，里面的小圈一种</summary>
        public static Canvas Ring(RingKind kind, bool upward = false)
        {
            switch (kind)
            {
                case RingKind.Easy: return Hoop(14, "#ffffff", 13, 24, upward);
                case RingKind.Firm: return Hoop(14, Palette.Butter, 13, 24, upward);
                case RingKind.Hard: return Hoop(14, "#ff7d6b", 13, 24, upward);
                case RingKind.Now: return Hoop(14, Palette.Lime, 22, 34, upward);
                default: return Hoop(14, "#ffffff", 10, 22, upward);
            }
        }

        static readonly (int x, int y)[] Four = { (1, 0), (-1, 0), (0, 1), (0, -1) };

        /// <summary>地上的圈。cross：对面的落点，带准星和淡底色；没有的是自己等球的位置</summary>
        public static Canvas Marker(bool cross, bool upward = false)
        {
            if (!cross) return Hoop(20, "#ffffff", 15, 30, upward);
            const int s = 256;
            var c = Square(s, upward);
            // 圈里铺一层淡的底色：一眼看出球会落在多大一片里
            c.FillStyle = new Rgba(255, 255, 255, 0.3);
            c.BeginPath();
            c.Arc(s / 2.0, s / 2.0, s / 2.0 - 20, 0, 7);
            c.Fill();
            c.LineCap = Cap.Round;
            for (var pass = 0; pass < 2; pass++)
            {
                c.StrokeStyle = pass == 0 ? Palette.Ink : "#ffffff";
                c.LineWidth = pass == 0 ? 38 : 21;
                c.BeginPath();
                c.Arc(s / 2.0, s / 2.0, s / 2.0 - 20, 0, 7);
                c.Stroke();
                foreach (var (dx, dy) in Four)
                {
                    c.BeginPath();
                    c.MoveTo(s / 2.0 + dx * 26, s / 2.0 + dy * 26);
                    c.LineTo(s / 2.0 + dx * 58, s / 2.0 + dy * 58);
                    c.Stroke();
                }
            }
            return c;
        }
    }
}
