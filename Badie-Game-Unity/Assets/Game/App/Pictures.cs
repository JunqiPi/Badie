using System;
using System.Collections.Generic;
using Badie.Rules;
using UnityEngine;
using UnityEngine.UIElements;

namespace Badie.App
{
    /// <summary>小图：球衣、球拍、球鞋、跳舞的小人。路径和网页版同一份（GameHud.tsx、Locker.tsx）</summary>
    public static class Pictures
    {
        const string Shape = "M19 6 5 13l5 13 6-2.5V50h24V23.5l6 2.5 5-13-14-7c-1.5 4-4.5 6-9 6s-7.5-2-9-6Z";
        const string Collar = "M19 6c1.5 4 4.5 6 9 6s7.5-2 9-6M9.5 26 16 23.3M46.5 26 40 23.3";

        /// <summary>球衣：底色、花纹、领口、墨线。花纹放在一个裁成长方形的小框里，不会画到袖子外面去</summary>
        public static VisualElement Tee(Look look, float size, string number = "")
        {
            var k = size / 56;
            var e = new Sketch(size, size, p => Ink.Draw(p, Shape, default, k, Tone.Cloth(look.Shirt), null));
            var body = new Sketch(24 * k, 38 * k, p => Print(p, look.Print, Tone.Cloth(string.IsNullOrEmpty(look.Dye) ? look.Shirt : look.Dye), new Vector2(-16 * k, -12 * k), k)).Pin(16 * k, 12 * k);
            body.style.overflow = Overflow.Hidden;
            if (!string.IsNullOrEmpty(look.Print) && look.Print != "plain") e.Add(body);
            e.Add(new Sketch(size, size, p =>
            {
                Ink.Draw(p, Collar, default, k, null, Tone.Cloth(look.Trim), 4.5f);
                Ink.Draw(p, Shape, default, k, null, Tone.Ink, 2.5f);
            }).Pin(0, 0));
            if (number == "") return e;
            var n = new Big(size * 0.36f, Tone.Ink, 0) { Text = number, Align = TextAnchor.MiddleCenter };
            var back = (Label)n[0];
            back.style.color = back.style.unityTextOutlineColor = Color.white;
            back.style.unityTextOutlineWidth = size * 0.05f;
            e.Add(n.Pin(0, size * 0.24f, 0));
            return e;
        }

        /// <summary>球员：新画风里是头像，名单里没有的人、原来的画风都是号码衣</summary>
        public static VisualElement Who(string name, Look look, float size, string number = "")
        {
            var i = Style.Pop ? Array.IndexOf(Style.Portraits, name.ToLowerInvariant().Split(' ')[0]) : -1;
            if (i < 0) return Tee(look, size, number);
            var art = Resources.Load<Texture2D>("art/pop-people");
            var all = new VisualElement { pickingMode = PickingMode.Ignore }.Pin(-(i % 8) * size, -(i / 8) * size).Size(size * 8, size * art.height / 128f);
            all.style.backgroundImage = art;
            return Frame(size, all);
        }

        /// <summary>头像外面一圈黑边</summary>
        public static VisualElement Frame(float size, VisualElement face)
        {
            var e = new VisualElement { pickingMode = PickingMode.Ignore }.Size(size, size);
            e.style.overflow = Overflow.Hidden;
            e.style.borderTopLeftRadius = e.style.borderTopRightRadius = e.style.borderBottomLeftRadius = e.style.borderBottomRightRadius = size * 0.2f;
            e.Add(face);
            var line = new VisualElement { pickingMode = PickingMode.Ignore }.Pin(0, 0, 0, 0);
            line.style.borderTopLeftRadius = line.style.borderTopRightRadius = line.style.borderBottomLeftRadius = line.style.borderBottomRightRadius = size * 0.2f;
            line.style.borderTopWidth = line.style.borderBottomWidth = line.style.borderLeftWidth = line.style.borderRightWidth = 2;
            line.style.borderTopColor = line.style.borderBottomColor = line.style.borderLeftColor = line.style.borderRightColor = Tone.Ink;
            e.Add(line);
            return e;
        }

        /// <summary>自己的头像：现拍的</summary>
        public static VisualElement Me(Texture shot, float size)
        {
            var e = new VisualElement { pickingMode = PickingMode.Ignore }.Pin(0, 0, 0, 0);
            e.style.backgroundImage = shot switch { RenderTexture r => Background.FromRenderTexture(r), _ => Background.FromTexture2D((Texture2D)shot) };
            return Frame(size, e);
        }

        static void Print(Painter2D p, string print, Color dye, Vector2 at, float k)
        {
            void Line(string d, float width) => Ink.Draw(p, d, at, k, null, dye, width);
            void Fill(string d) => Ink.Draw(p, d, at, k, dye);
            switch (print)
            {
                case "sash": Line("M10 2 46 54", 8); break;
                case "chevron": Line("M0 8 28 24 56 8", 4); Line("M0 16 28 32 56 16", 4); break;
                case "halves": Fill("M28 0h28v56H28z"); break;
                case "stripes": Fill("M6 0h4v56H6zM14 0h4v56h-4zM22 0h4v56h-4zM30 0h4v56h-4zM38 0h4v56h-4zM46 0h4v56h-4z"); break;
                case "bolt": Line("m6 32 7-6 7 6 7-6 7 6 7-6 7 6", 4); break;
                case "hoops": Fill("M0 18h56v5H0zM0 28h56v5H0zM0 38h56v5H0zM0 48h56v5H0z"); break;
                case "panel": Fill("M0 0h21v56h-5l3-28-3-8ZM56 0H35l2 20-3 8 3 28h19z"); break;
                case "fade":
                    Fill("M0 42h56v14H0z");
                    for (var i = 0; i < 4; i++)
                        for (var j = 0; j < 10; j++)
                        {
                            p.BeginPath();
                            p.Arc(at + new Vector2(4 + j * 5.2f + i % 2 * 2.6f, new[] { 38, 33, 28, 23.5f }[i]) * k, new[] { 2.6f, 2, 1.4f, 0.9f }[i] * k, 0, 360);
                            p.fillColor = dye;
                            p.Fill();
                        }
                    break;
                case "tiger": Line("M4 14c8 0 8 4 16 3M52 14c-8 0-8 4-16 3M12 26c5-1 7 3 13 1M44 26c-5-1-7 3-13 1M14 35c5-1 6 3 11 2M42 35c-5-1-6 3-11 2M14 44c5-1 7 3 12 1M42 44c-5-1-7 3-12 1", 3); break;
                case "koi": Fill("M14 4c8 2 14 10 9 17s-8 1-11 8L0 24V4ZM36 24c7-2 12 5 8 12s-12 2-13 10-2 6-2 6h22V28Z"); break;
                case "stars": Fill("m17 16 1 3 3 1-3 1-1 3-1-3-3-1 3-1ZM34 24l1.2 3.3 3.3 1.2-3.3 1.2-1.2 3.3-1.2-3.3-3.3-1.2 3.3-1.2ZM22 34l1 3 3 1-3 1-1 3-1-3-3-1 3-1Z"); break;
            }
        }

        static readonly Dictionary<string, (Vector2 head, string body, Vector3 racket)> poses = new()
        {
            ["monkey"] = (new(15, 17), "M20 22 31 26M31 26 25 34 24 43M31 26 37 34 38 43M21 23 17 31 10 35M24 24 33 17 40 15", new(8, 37, -140)),
            ["trophy"] = (new(24, 14), "M24 21V32M24 32 19 37 23 43M24 32 29 37 25 43M24 23 14 18 13 9M24 23 34 18 35 9", new(13, 6, 90)),
            ["dino"] = (new(18, 13), "M21 20 27 31M27 31 21 36 22 43M27 31 34 36 33 43M22 22 16 26 12 24M23 24 18 29 14 28", new(12, 23, -25)),
            ["strut"] = (new(27, 11), "M25 18 23 30M23 30 15 36 11 43M23 30 32 35 37 42M25 20 16 25 10 21M25 20 33 26 39 22", new(40, 21, 40)),
        };

        public static VisualElement Of(Shelf shelf, string id, float size)
        {
            var k = size / 48;
            switch (shelf.Key)
            {
                case "player":
                    var who = RosterRules.PlayerOf(id);
                    return id == "you" ? Tee(who.Look, size, who.Look.Number ?? "") : Who(who.Name, who.Look, size, who.Look.Number ?? "");
                case "shirt":
                    if (id == "own") return new Sketch(size, size, p => Ink.Draw(p, Shape, default, size / 56, Color.white, Tone.Soft, 2.4f));
                    var s = KitRules.ShirtOf(id);
                    return Tee(new Look { Shirt = s.Colour, Trim = s.Trim, Print = s.Print, Dye = s.Dye }, size);
                case "racket":
                    var r = KitRules.RacketOf(id);
                    var e = new Sketch(size, size, p =>
                    {
                        void Line(string d, Color c, float w) => Ink.Draw(p, d, default, k, null, c, w);
                        void Head(Color? fill, Color c, float w) => Ink.Draw(p, "M33.5 12.5A9.5 11.5 0 1 1 14.5 12.5A9.5 11.5 0 1 1 33.5 12.5Z", default, k, fill, c, w);
                        Line("M24 24v13", Tone.Ink, 3.4f);
                        Line("M24 28v4", Tone.Of(r.Frame), 2);
                        Line("M24 35v11", Tone.Ink, 7);
                        Line("M24 36v9", Tone.Of(r.Grip), 3.6f);
                        Head(Color.white, Tone.Ink, 6);
                        Head(null, Tone.Of(r.Frame), 2.8f);
                        Line("M18.6 3A9.5 11.5 0 0 1 29.4 3M15 16A9.5 11.5 0 0 0 19 22.3M33 16A9.5 11.5 0 0 1 29 22.3", Tone.Of(r.Accent), 2.8f);
                        Line("M20 4v17M24 2.5v20M28 4v17M16 9h16M15.5 13h17M16.5 17h15", new Color(0.09f, 0.08f, 0.06f, 0.55f), 0.7f);
                    });
                    e.style.rotate = new Rotate(38);
                    return e;
                case "shoes":
                    var f = KitRules.ShoesOf(id);
                    return new Sketch(size, size, p =>
                    {
                        void Part(string d, Color? c, float w = 2.4f) => Ink.Draw(p, d, default, k, c, Tone.Ink, w);
                        Part("M6 15c4 3 9 2 11-1l9 8c4 3 10 3 14 6 2 1.5 2 5 2 6H6V15Z", Tone.Of(f.Color));
                        Part("M34 25.4c2.4.8 4.4 1.6 6 2.6 2 1.5 2 5 2 6h-9c-1-3 0-6 1-8.6ZM6 15c1.3 1 2.7 1.5 4 1.6.7 6 .5 12-.5 17.4H6V15Z", Tone.Of(f.Accent), 1.6f);
                        Part("M6 34h36v4H6z", Color.white);
                        Ink.Draw(p, "M7 38h34", default, k, null, Tone.Of(f.Gum), 2);
                        Part("m20 21 4-3.5M24 24.5l4-3.5", null);
                    });
                default:
                    var (head, body, hold) = poses.TryGetValue(id, out var q) ? q : poses["monkey"];
                    return new Sketch(size, size, p =>
                    {
                        // 拍子跟着手转
                        var a = hold.z * Mathf.Deg2Rad;
                        Vector2 Turn(float x, float y) => new Vector2(hold.x + x * Mathf.Cos(a) - y * Mathf.Sin(a), hold.y + x * Mathf.Sin(a) + y * Mathf.Cos(a)) * k;
                        p.strokeColor = Tone.Ink;
                        p.lineCap = LineCap.Round;
                        p.lineWidth = 2.4f * k;
                        p.BeginPath();
                        p.MoveTo(Turn(0, 0));
                        p.LineTo(Turn(0, -5));
                        p.Stroke();
                        p.BeginPath();
                        for (var i = 0; i < 20; i++)
                        {
                            var t = i / 20f * Mathf.PI * 2;
                            var v = Turn(Mathf.Cos(t) * 3.4f, -8.5f + Mathf.Sin(t) * 4.4f);
                            if (i == 0) p.MoveTo(v);
                            else p.LineTo(v);
                        }
                        p.ClosePath();
                        p.fillColor = Color.white;
                        p.Fill();
                        p.lineWidth = 2 * k;
                        p.Stroke();
                        Ink.Draw(p, body, default, k, null, Tone.Ink, 7.6f);
                        p.BeginPath();
                        p.Arc(head * k, 5.6f * k, 0, 360);
                        p.fillColor = Tone.Peach;
                        p.Fill();
                        p.lineWidth = 2.4f * k;
                        p.strokeColor = Tone.Ink;
                        p.Stroke();
                        Ink.Draw(p, body, default, k, null, Tone.Coral, 3.4f);
                    });
            }
        }
    }
}
