using System;
using System.Collections.Generic;
using Badie.Rules;
using Badie.Scene;
using UnityEngine;
using UnityEngine.UIElements;
using static Badie.App.T;

namespace Badie.App
{
    /// <summary>球筒和羽毛球：抽奖页和演出里用</summary>
    static class Tube
    {
        public static readonly Color Skin = Tone.Of("#2f7bff"), Deep = Tone.Of("#1b3fae");
        static void Oval(Painter2D p, float x, float y, float rx, float ry)
        {
            p.BeginPath();
            for (var i = 0; i <= 28; i++)
            {
                var a = i / 28f * Mathf.PI * 2;
                var at = new Vector2(x + Mathf.Cos(a) * rx, y + Mathf.Sin(a) * ry);
                if (i == 0) p.MoveTo(at);
                else p.LineTo(at);
            }
            p.ClosePath();
        }
        /// <summary>两头是扁圆的一截</summary>
        static void Drum(Painter2D p, float x0, float x1, float y0, float y1, float dip)
        {
            var (c, r) = ((x0 + x1) / 2, (x1 - x0) / 2);
            p.BeginPath();
            p.MoveTo(new Vector2(x0, y0));
            for (var i = 0; i <= 14; i++)
            {
                var a = Mathf.PI * (1 - i / 14f);
                p.LineTo(new Vector2(c + Mathf.Cos(a) * r, y1 + Mathf.Sin(a) * dip));
            }
            p.LineTo(new Vector2(x1, y0));
            for (var i = 0; i <= 14; i++)
            {
                var a = Mathf.PI * i / 14f;
                p.LineTo(new Vector2(c + Mathf.Cos(a) * r, y0 + Mathf.Sin(a) * dip));
            }
            p.ClosePath();
        }
        static void Both(Painter2D p, Color fill, float line)
        {
            p.fillColor = fill;
            p.Fill();
            if (line <= 0) return;
            p.strokeColor = Hue.Ink;
            p.lineWidth = line;
            p.lineJoin = LineJoin.Round;
            p.Stroke();
        }
        /// <summary>筒身：高 h，宽是高的 0.36。口朝上，里面是黑的</summary>
        public static VisualElement Body(float h) => new Sketch(h * 0.36f, h, p =>
        {
            var (w, k) = (h * 0.36f, h / 500);
            float a = 8 * k, b = w - 8 * k, dip = 26 * k, top = 34 * k, end = h - 38 * k;
            Drum(p, a, b, top, end, dip);
            Both(p, Skin, 12 * k);
            // 暗的一边、亮的一条
            Drum(p, a + (b - a) * 0.76f, b - 5 * k, top + 8 * k, end + 2 * k, dip * 0.4f);
            Both(p, Deep, 0);
            Drum(p, a + (b - a) * 0.12f, a + (b - a) * 0.2f, top + 26 * k, end + 6 * k, dip * 0.1f);
            Both(p, new Color(1, 1, 1, 0.5f), 0);
            // 腰上一圈黄，一颗星
            Drum(p, a, b, h * 0.36f, h * 0.7f, dip);
            Both(p, Hue.Yellow, 10 * k);
            Ink.Draw(p, "M50 8 61 37 92 38 67 57 76 88 50 70 24 88 33 57 8 38 39 37Z", new Vector2(w * 0.5f - 52 * k, h * 0.56f - 34 * k), 1.04f * k, Hue.Pink, Hue.Ink, 8 * k);
            Drum(p, a, b, h * 0.8f, h * 0.83f, dip);
            Both(p, Hue.Cream, 0);
            // 口
            Oval(p, w / 2, top, (b - a) / 2, dip);
            Both(p, Hue.Night, 12 * k);
        });
        /// <summary>盖子，和筒身一样宽。h 是筒身的高</summary>
        public static VisualElement Lid(float h) => new Sketch(h * 0.38f, h * 0.17f, p =>
        {
            var (w, k) = (h * 0.38f, h / 500);
            Drum(p, 7 * k, w - 7 * k, 34 * k, h * 0.17f - 34 * k, 27 * k);
            Both(p, Hue.Cream, 12 * k);
            Oval(p, w / 2, 34 * k, w / 2 - 7 * k, 27 * k);
            Both(p, Hue.Cream, 10 * k);
            Oval(p, w / 2, 34 * k, w / 2 - 34 * k, 17 * k);
            Both(p, Tone.Of("#e6dcc8"), 0);
        });
        /// <summary>一只羽毛球，球头朝下，size 见方</summary>
        public static VisualElement Shuttle(float size) => new Sketch(size, size, p =>
        {
            var k = size / 100;
            Vector2 V(float x, float y) => new Vector2(x, y) * k;
            // 七片毛，外面先铺一圈墨
            for (var pass = 0; pass < 2; pass++)
                for (var i = 0; i < 7; i++)
                {
                    var u = (i - 3) / 3f;
                    var (x0, x1, y1) = (50 + u * 9, 50 + u * 36, 14 + Mathf.Abs(u) * 7);
                    p.BeginPath();
                    p.MoveTo(V(x0 - 3, 72));
                    p.LineTo(V(x1 - 7.5f, y1 + 5));
                    p.LineTo(V(x1, y1 - 5));
                    p.LineTo(V(x1 + 7.5f, y1 + 5));
                    p.LineTo(V(x0 + 3, 72));
                    p.ClosePath();
                    if (pass == 0)
                    {
                        p.strokeColor = Hue.Ink;
                        p.lineWidth = 9 * k;
                        p.lineJoin = LineJoin.Round;
                        p.Stroke();
                    }
                    else
                    {
                        p.fillColor = i % 2 == 0 ? Hue.Cream : Color.white;
                        p.Fill();
                        p.strokeColor = Hue.Ink;
                        p.lineWidth = 1.8f * k;
                        p.Stroke();
                    }
                }
            foreach (var (y, half) in new[] { (55f, 15f), (42f, 21f) })
            {
                p.BeginPath();
                p.MoveTo(V(50 - half, y));
                p.LineTo(V(50 + half, y));
                p.strokeColor = Hue.Ink;
                p.lineWidth = 2.6f * k;
                p.Stroke();
            }
            p.BeginPath();
            p.MoveTo(V(36, 70));
            p.LineTo(V(64, 70));
            p.LineTo(V(63, 82));
            p.BezierCurveTo(V(60, 97), V(40, 97), V(37, 82));
            p.ClosePath();
            Both(p, Color.white, 5 * k);
            p.BeginPath();
            p.MoveTo(V(37, 72));
            p.LineTo(V(63, 72));
            p.LineTo(V(62.6f, 79));
            p.LineTo(V(37.4f, 79));
            p.ClosePath();
            Both(p, Hue.Pink, 0);
        });
    }

    /// <summary>抽奖：左边一筒球，右边四把传说球拍、还差几次保底</summary>
    public sealed class Draws : Act
    {
        readonly DailyBook book = Dailies.Book;
        readonly float U;
        bool busy;

        public Draws(App app, bool live = true) : base(app, live)
        {
            Again = () => new Draws(app, false);
            Up = () => app.Sweep(() => app.Go(new Home(app)));
            U = app.Lying ? K : W / 900;
            var back = Flair.Link(Flair.Sign("back", 74 * U), Up, 14 * U).Says(Sfx.Back);
            var title = new Rip(Say("Draw"), Rip.Fit(Say("Draw"), 72, 380) * U, null, true, 5);
            var have = Ui.Row(Token.Ticket(84 * U), new Big(56 * U, Hue.Cream, 0.09f) { Text = book.tickets.ToString() }.Gap(14 * U));
            var odds = Flair.Link(Say("Odds"), Ui.Fit(Say("Odds"), 42, 260) * U, () => app.Sweep(() => app.Go(new Odds(app))));
            var ten = book.tickets >= 10 && !Save.Guest ? Flair.Link(Say("Draw 10"), Ui.Fit(Say("Draw 10"), 42, 260) * U, () => Go(10), Hue.Yellow) : null;
            var links = Ui.Row(ten, odds);
            if (app.Lying)
            {
                Wash(Hue.Ink);
                var ink = Sheet(Hue.Ink, Paper.Print.Words, 97, 850, -60, 2000, -60, 2000, 946, 650, 946);
                var pink = Sheet(Hue.Pink, Paper.Print.Dots, 96, -80, -80, 930, -80, 740, 966, -80, 966);
                var tube = Put(Can(640), 380, 150, 12);
                Put(back, 105, 34);
                Put(title, 222, 48, -5);
                Right(have, 125, 40);
                var stars = Put(Stars(840), 940, 150);
                var near = Put(Near(800), 950, 514);
                var go = Right(Main(560, 140, 76), 125, 706, -4);
                Right(links, 710, 752, -4);
                if (!live) return;
                pink.Slide(-800 * K, 0, 0.24f, 0.05f);
                ink.Slide(1000 * K, 0, 0.24f, 0.05f);
                tube.Slide(0, 800 * K, 0.3f, 0.12f);
                title.Slam(0.25f);
                var i = 0;
                foreach (var e in stars.Children()) e.Slide(900 * K, 0, 0.26f, 0.14f + 0.05f * i++);
                foreach (var e in near.Children()) e.Slide(900 * K, 0, 0.24f, 0.2f + 0.05f * i++);
                go.Slide(800 * K, 0, 0.26f, 0.46f);
            }
            else
            {
                Wash(Hue.Pink);
                var top = Mathf.Max(14, app.Safe.yMin);
                All.Add(back.Pin(20 * U, top));
                All.Add(title.Pin(130 * U, top + 14 * U));
                All.Add(have.Pin(null, top + 14 * U, 30 * U));
                var can = Can(560);
                can.style.rotate = new Rotate(12);
                var foot = Ui.Column(Stars(840), Near(840).Gap(top: 24 * U), Main(600, 150, 80).Gap(top: 30 * U), links.Gap(top: 10 * U));
                foot.style.alignItems = Align.Center;
                foot.style.backgroundColor = Hue.Ink;
                foot.Pad(30 * U, 26 * U);
                foot.style.paddingBottom = H - app.Safe.yMax + 26 * U;
                var mid = new VisualElement { pickingMode = PickingMode.Ignore }.Grow().With(can);
                mid.style.alignItems = Align.Center;
                mid.style.justifyContent = Justify.Center;
                All.Add(Ui.Column(mid, foot).Pin(0, top + 110 * U, 0, 0));
            }
        }
        /// <summary>开着口的球筒，冒出一只球</summary>
        static VisualElement Hold(params VisualElement[] all) => new VisualElement { pickingMode = PickingMode.Ignore }.With(all);
        VisualElement Can(float h)
        {
            var (w, ball) = (h * 0.36f, h * 0.27f);
            return Hold(Tube.Body(h * U).Pin(0, 0), Tube.Shuttle(ball * U).Pin((w - ball) / 2 * U, -ball * 0.62f * U)).Size(w * U, h * U);
        }
        /// <summary>传说的那几把</summary>
        VisualElement Stars(float wide)
        {
            var row = Ui.Row().Size(wide * U);
            row.style.alignItems = Align.FlexStart;
            var pool = DrawRules.Pool(3);
            var each = wide / Mathf.Max(1, pool.Count);
            foreach (var x in pool)
            {
                var racket = x.StartsWith("racket:", StringComparison.Ordinal);
                var name = Token.NameOf(x);
                var one = Ui.Column(racket ? Flair.Racket(Token.IdOf(x), 280 * U, 14) : Token.Thing(x, 240 * U), Ui.Word(name, Ui.Fit(name, 34, each - 20) * U, Token.Grades[3]).Gap(top: 10 * U)).Size(each * U);
                one.style.alignItems = Align.Center;
                if (Save.Owned.Contains(x)) one.Add(Token.Tick(56 * U, Hue.Yellow).Pin(null, 0, 20 * U));
                row.Add(one);
            }
            return row;
        }
        /// <summary>还差几次必出</summary>
        VisualElement Near(float wide)
        {
            VisualElement Bar(string text, int gone, int by, int grade)
            {
                var says = Say(text, ("n", by - gone));
                var s = Token.Strip(wide * U, 78 * U, Tone.Of("#3a3150"), Color.Lerp(Token.Grades[grade], Hue.Ink, 0.25f), () => gone / (float)by, 5 * U).Gap(bottom: 12 * U);
                s.style.justifyContent = Justify.FlexStart;
                return s.Pad(40 * U, 0).With(Ui.Word(says, Ui.Fit(says, 36, wide - 100) * U, Hue.Cream));
            }
            return Ui.Column(
                Bar("Epic or better within {n} draw|Epic or better within {n} draws", Mathf.Min(book.epic, DrawRules.EpicBy - 1), DrawRules.EpicBy, 2),
                Bar("Legendary within {n} draw|Legendary within {n} draws", Mathf.Min(book.legend, DrawRules.LegendBy - 1), DrawRules.LegendBy, 3));
        }
        VisualElement Main(float w, float h, float size)
        {
            Slab Big(string text, Action on) => Flair.Press(text, w * U, h * U, size * U, U, on);
#if !BADIE_CN
            if (Save.Guest) return Big(Say("Sign in to draw"), () => Account.Ask(App, () => App.Go(new Draws(App))));
#endif
            if (book.tickets > 0) return Big(Say("Draw"), () => Go(1));
#if !BADIE_CN
            if (DrawRules.Selling && Shop.Open) return Big(Say("Get tickets"), () => App.Sweep(() => Shop.Go(App, () => App.Go(new Draws(App)))));
#endif
            return Big(Say("Get tickets"), () => App.Sweep(() => App.Go(new Quests(App))));
        }
        void Go(int count)
        {
            if (busy) return;
            busy = true;
            Pull(App, count, () => busy = false);
        }
        /// <summary>抽，抽到了就去演</summary>
        public static async void Pull(App app, int count, Action failed)
        {
            var on = app.Page;
            var (got, wrong) = await Sync.Draw(count);
            if (app.Page != on) return;
            if (wrong != "" || got == null || got.Count == 0)
            {
                app.Tell(wrong != "" ? wrong : Say("Something went wrong. Try again."));
                failed();
                return;
            }
            app.Sweep(() => app.Go(new Reveal(app, got)));
        }
    }

    /// <summary>概率：四档各多少、里面都有什么、保底、重复怎么办</summary>
    public sealed class Odds : Act
    {
        public Odds(App app, bool live = true) : base(app, live)
        {
            Again = () => new Odds(app, false);
            Up = () => app.Sweep(() => app.Go(new Draws(app)));
            var u = app.Lying ? K : W / 900;
            Wash(Hue.Ink);
            if (app.Lying) Sheet(Hue.Ink, Paper.Print.Words, 97, -300, -300, 2300, -300, 2300, 1200, -300, 1200);
            var top = app.Lying ? 34 * H / 886 : Mathf.Max(14, app.Safe.yMin);
            var left = app.Lying ? Mathf.Max(At(105, 0).x, app.Safe.xMin) : 20 * u;
            All.Add(Flair.Link(Flair.Sign("back", 74 * u), Up, 14 * u).Says(Sfx.Back).Pin(left, top));
            All.Add(new Rip(Say("Odds"), Rip.Fit(Say("Odds"), 72, 600) * u, null, true, 5).Pin(left + 117 * u, top + 14 * u));
            var wide = app.Lying ? Mathf.Min(At(1690, 0).x, app.Safe.xMax - left - 20) / u : 840;
            var list = Ui.Scroll(ScrollViewMode.Vertical);
            Label Line(string text)
            {
                var l = Ui.Text(text, 34 * u, Hue.Cream, true).Gap(bottom: 10 * u);
                l.style.maxWidth = wide * u;
                return l;
            }
            list.Add(Line(Say("Epic or better within {n} draw|Epic or better within {n} draws", ("n", DrawRules.EpicBy))));
            list.Add(Line(Say("Legendary within {n} draw|Legendary within {n} draws", ("n", DrawRules.LegendBy))));
            list.Add(Line(Say("No repeats until you own everything of that rarity. After that, points.")));
            for (var g = 3; g >= 0; g--)
            {
                var name = Say(DrawRules.Names[g]);
                var rate = (DrawRules.Odds[g] / 100f).ToString("0.##", System.Globalization.CultureInfo.InvariantCulture) + "%";
                var head = Token.Strip(wide * u, 78 * u, Token.Grades[g], Token.Grades[g], () => 0, 5 * u).Gap(top: 22 * u, bottom: 14 * u).Pad(40 * u, 0);
                head.style.justifyContent = Justify.SpaceBetween;
                head.With(Ui.Word(name, Ui.Fit(name, 42, 400) * u, Hue.Ink), Ui.Row(Flair.Coin(40 * u), Ui.Word(DrawRules.Spare[g].ToString(), 34 * u, Hue.Ink).Gap(8 * u, 0, 50 * u), Ui.Word(rate, 46 * u, Hue.Ink)));
                list.Add(head);
                var grid = new VisualElement();
                grid.style.flexDirection = FlexDirection.Row;
                grid.style.flexWrap = Wrap.Wrap;
                var each = wide / (app.Lying ? 10 : 5);
                foreach (var x in DrawRules.Pool(g))
                {
                    var says = Token.NameOf(x);
                    var one = Ui.Column(Token.Thing(x, 118 * u), Ui.Word(says, Ui.Fit(says, 26, each - 14) * u, Hue.Cream).Gap(top: 4 * u)).Size(each * u).Gap(bottom: 14 * u);
                    one.style.alignItems = Align.Center;
                    if (Save.Owned.Contains(x)) one.Add(Token.Tick(44 * u, Hue.Yellow).Pin(null, 0, 14 * u));
                    grid.Add(one);
                }
                list.Add(grid);
            }
            All.Add(list.Pin(left + 14 * u, top + 124 * u, null, 0).Size(wide * u));
            list.contentContainer.style.paddingBottom = 60 * u;
        }
    }

    /// <summary>
    /// 开一筒：球筒晃、盖子蹦开、光一档一档变色（白、蓝、紫、金），球飞出去，再朝镜头杀回来，东西砸出来。
    /// 传说在砸出来以前全场黑一下，只剩一圈金边。点一下直接看结果
    /// </summary>
    public sealed class Reveal : Act
    {
        /// <summary>盖子开、每升一档隔多久、球飞出去、杀回来（都是秒）</summary>
        const float Pop = 0.95f, Climb = 0.42f, Fly = 0.42f, Rush = 0.3f, Dark = 0.42f;
        readonly List<Drop> got;
        readonly int best;
        readonly float launch, smash, hit, show, U;
        readonly VisualElement tube, lid, ball, prize, foot;
        readonly Sketch scene, front;
        readonly Vector2 mid;
        readonly List<(float At, Action Do)> cues = new();
        float t, tall;
        /// <summary>筒口现在在哪、筒歪几度：光从这里出来</summary>
        Vector2 mouth;
        float lean = 10;
        bool busy;
        struct Quill { public Vector2 At, Go; public float Turn, Roll, Size; public Color Tone; }
        readonly List<Quill> quills = new();

        public Reveal(App app, List<Drop> got, bool live = true) : base(app, live)
        {
            this.got = got;
            Again = () => new Reveal(app, got, false);
            Up = () => app.Sweep(() => app.Go(new Draws(app)));
            U = app.Lying ? K : Mathf.Min(W / 900, H / 1620);
            foreach (var d in got) best = Mathf.Max(best, d.Grade);
            launch = Pop + 0.4f + Climb * best;
            smash = launch + Fly;
            hit = smash + Rush;
            show = hit + (best == 3 ? Dark : 0);
            mid = new Vector2(W / 2, H * (app.Lying ? 0.56f : 0.5f));

            Wash(Hue.Night);
            All.Add((scene = new Sketch(W, H, Behind)).Pin(0, 0));
            var h = tall = 520 * U;
            tube = new VisualElement { pickingMode = PickingMode.Ignore }.Size(h * 0.36f, h).With(Tube.Body(h).Pin(0, 0));
            tube.style.transformOrigin = new TransformOrigin(Length.Percent(50), Length.Percent(80));
            All.Add(tube.Pin(mid.x - h * 0.18f, mid.y - h * 0.42f));
            tube.Add((lid = Tube.Lid(h)).Pin(-h * 0.01f, -h * 0.02f));
            All.Add((ball = Tube.Shuttle(190 * U)).Pin(-95 * U, -95 * U));
            ball.style.opacity = 0;
            All.Add((front = new Sketch(W, H, Before)).Pin(0, 0));
            prize = new VisualElement { pickingMode = PickingMode.Ignore }.Pin(0, 0, 0, 0);
            foot = new VisualElement { pickingMode = PickingMode.Ignore }.Pin(0, 0, 0, 0);
            All.Add(prize);
            if (!live)
            {
                t = show + 9;
                Result(false);
                Step(0);
                return;
            }
            Whole(Skip, "Skip");
            All.Add(foot);
            Cue(0, Sfx.Draw);
            Cue(0.3f, Sfx.Drum);
            cues.Add((Pop, () => Bang(Sfx.Rip, 1, 0)));
            for (var g = 1; g <= best; g++)
            {
                var n = g;
                cues.Add((Pop + Climb * n, () => Bang(Sfx.Stamp, 0.9f + 0.12f * n, n)));
            }
            Cue(launch, Sfx.Sweep);
            cues.Add((hit, () => Buzz.Point(true)));
            cues.Add((show, () =>
            {
                Ring(best switch { 3 => Sfx.Legend, 2 => Sfx.Epic, 1 => Sfx.Rare, _ => Sfx.Common });
                Burst();
                Result(true);
            }));
            Step(0);
        }
        void Ring(Sfx what, float pitch = 1) => App.Stage.Sound?.Play(what, 1, pitch);
        void Cue(float at, Sfx what) => cues.Add((at, () => Ring(what)));
        void Bang(Sfx what, float pitch, int grade)
        {
            Ring(what, pitch);
            Buzz.Tick(0.4f + 0.2f * grade);
        }
        /// <summary>直接看结果：只留最后那一声</summary>
        void Skip()
        {
            if (t >= show)
            {
                if (t > show + 0.4f) spot?.Invoke();
                return;
            }
            cues.RemoveAll(c => c.At < show);
            t = show;
        }

        public override void Step(float real)
        {
            t += real;
            while (cues.Count > 0 && cues[0].At <= t)
            {
                var c = cues[0];
                cues.RemoveAt(0);
                c.Do();
            }
            Pose();
            // 揭晓以后只有光在转，慢慢停下来重画也没关系
            scene.MarkDirtyRepaint();
            if (t < show + 4) front.MarkDirtyRepaint();
        }

        /// <summary>光现在是哪一档的颜色</summary>
        int Lit => t < Pop ? 0 : Mathf.Min(best, Mathf.FloorToInt((t - Pop) / Climb + 0.001f));
        /// <summary>离上一次变色多久</summary>
        float Since => t - Pop - Climb * Lit;

        void Pose()
        {
            var gone = t >= hit;
            tube.Show(!gone);
            ball.Show(t >= launch && !gone);
            if (gone) return;
            // 从下面弹上来，越晃越厉害；每变一次色蹦一下
            var rise = 1 - Ui.Back(Mathf.Clamp01(t / 0.3f), 1.6f);
            var wild = t < 0.3f ? 0 : t < Pop ? Mathf.Lerp(1.5f, 7, (t - 0.3f) / (Pop - 0.3f)) : t < launch ? 2 + 2 * Lit : 0;
            var kick = t < Pop ? 0 : Mathf.Exp(-9 * Since);
            var sink = t < launch ? 0 : Ui.Out(Mathf.Clamp01((t - launch) / 0.3f));
            lean = 10 + Mathf.Sin(t * 41) * wild;
            var shift = new Vector2(Mathf.Sin(t * 57) * wild, rise * 900 + sink * 760 - kick * 26) * U;
            tube.style.rotate = new Rotate(lean);
            tube.style.translate = new Translate(shift.x, shift.y);
            // 绕着筒身八成高的地方转
            var arm = 0.73f * tall * (1 + kick * 0.12f);
            if (t < launch) mouth = mid + new Vector2(0, 0.38f * tall) + shift + new Vector2(Mathf.Sin(lean * Mathf.Deg2Rad), -Mathf.Cos(lean * Mathf.Deg2Rad)) * arm;
            tube.style.scale = new Scale(new Vector2(1 - kick * 0.05f, 1 + kick * 0.12f));
            var off = Mathf.Max(0, t - Pop);
            lid.style.translate = new Translate(off * 620 * U, (-1500 * off + 2300 * off * off) * U);
            lid.style.rotate = new Rotate(off * 640);
            if (t < launch) return;
            var u = (t - launch) / Fly;
            if (u < 1)
            {
                // 从筒口蹿出去
                // 先被顶出来一点，再一下子没影
                var v0 = u < 0.35f ? 0.16f * Ui.Out(u / 0.35f) : 0.16f + 1.1f * Mathf.Pow((u - 0.35f) / 0.65f, 2);
                Place(mouth + new Vector2(Mathf.Sin(10 * Mathf.Deg2Rad), -Mathf.Cos(10 * Mathf.Deg2Rad)) * v0 * 900 * U, 0.8f + 0.3f * u, 190);
                return;
            }
            // 从右上角朝镜头杀过来，越来越大
            u = Mathf.Clamp01((t - smash) / Rush);
            var v = u * u * u;
            Place(Vector2.Lerp(new Vector2(W * 0.86f, H * 0.06f), new Vector2(W * 0.5f, H * 0.5f), Mathf.Sqrt(u)), 0.35f + 9 * v, 42 - 20 * u);
        }
        void Place(Vector2 at, float scale, float turn)
        {
            ball.style.opacity = 1;
            ball.style.translate = new Translate(at.x, at.y);
            ball.style.scale = new Scale(new Vector2(scale, scale));
            ball.style.rotate = new Rotate(turn);
        }

        static void Fill(Painter2D p, Color tone, params Vector2[] at)
        {
            p.BeginPath();
            p.MoveTo(at[0]);
            for (var i = 1; i < at.Length; i++) p.LineTo(at[i]);
            p.ClosePath();
            p.fillColor = tone;
            p.Fill();
        }
        void Cover(Painter2D p, Color tone) => Fill(p, tone, default, new Vector2(W, 0), new Vector2(W, H), new Vector2(0, H));
        void Rays(Painter2D p, Vector2 c, int n, float turn, Color tone)
        {
            var far = W + H;
            for (var i = 0; i < n; i++)
            {
                var a = (i / (float)n + turn) * Mathf.PI * 2;
                var b = a + Mathf.PI / n;
                Fill(p, tone, c, c + new Vector2(Mathf.Cos(a), Mathf.Sin(a)) * far, c + new Vector2(Mathf.Cos(b), Mathf.Sin(b)) * far);
            }
        }

        /// <summary>球筒后面：光柱，揭晓以后是这一档的底色</summary>
        void Behind(Painter2D p)
        {
            if (t >= hit)
            {
                if (t < show)
                {
                    Cover(p, Color.black);
                    return;
                }
                var tone = Token.Grades[best];
                var c = new Vector2(W / 2, H * 0.46f);
                Cover(p, best == 3 ? Hue.Pink : best == 0 ? Tone.Of("#6f6883") : Color.Lerp(tone, Hue.Ink, 0.12f));
                var slow = (t - show) * 0.012f + 0.35f * Ui.Out(Mathf.Clamp01((t - show) / 0.6f)) * 0.1f;
                if (best == 3)
                {
                    Rays(p, c, 14, slow, Token.Grades[3]);
                    Rays(p, c, 14, slow + 1 / 56f, Hue.Yellow);
                }
                else Rays(p, c, 12, slow, best == 0 ? Tone.Of("#5d5670") : Color.Lerp(tone, Hue.Ink, 0.42f));
                return;
            }
            // 场子跟着光变色：开盖以前是夜里，每升一档亮一点。网点从中间往外变小
            var now = Token.Grades[Lit];
            var glow = t < Pop ? 0 : (0.1f + 0.06f * Lit + 0.25f * Mathf.Exp(-6 * Since)) * (t < launch ? 1 : 1 - 0.6f * Mathf.Clamp01((t - launch) / Fly));
            Cover(p, Color.Lerp(Hue.Night, now, glow));
            var spot = Color.Lerp(Color.Lerp(Hue.Night, Hue.Pink, 0.22f), now, glow * 1.7f);
            p.fillColor = spot;
            for (var j = 0; j * 46 * U < H + 40 * U; j++)
                for (var i = 0; i * 46 * U < W + 40 * U; i++)
                {
                    var at = new Vector2(i * 46 + (j % 2) * 23, j * 46) * U;
                    var r = 17 * U * (1 - (at - mid).magnitude / (900 * U));
                    if (r < 1) continue;
                    p.BeginPath();
                    p.MoveTo(at + new Vector2(r, 0));
                    p.LineTo(at + new Vector2(0, r));
                    p.LineTo(at - new Vector2(r, 0));
                    p.LineTo(at - new Vector2(0, r));
                    p.ClosePath();
                    p.Fill();
                }
            if (t < Pop || t >= smash) return;
            // 筒口朝上的一束光：外面一层淡的，里面一层实的
            var open = Ui.Out(Mathf.Clamp01((t - Pop) / 0.25f)) * (t < launch ? 1 : 1 - Mathf.Clamp01((t - launch) / 0.22f));
            var fat = (1 + 0.28f * Lit + 0.5f * Mathf.Exp(-8 * Since) + 0.05f * Mathf.Sin(t * 30)) * open;
            var from = mouth;
            var up = new Vector2(Mathf.Sin(lean * Mathf.Deg2Rad), -Mathf.Cos(lean * Mathf.Deg2Rad));
            var side = new Vector2(-up.y, up.x);
            foreach (var (wide, alpha) in new[] { (430f, 0.28f), (290f, 0.5f), (150f, 0.95f) })
            {
                var end = from + up * H * 1.2f;
                Fill(p, new Color(now.r, now.g, now.b, alpha), from - side * 74 * U * Mathf.Min(1, fat), from + side * 74 * U * Mathf.Min(1, fat), end + side * wide * fat * U, end - side * wide * fat * U);
            }
            // 变色那一下往外推一圈
            var u = Since / 0.36f;
            if (u is <= 0 or >= 1) return;
            p.BeginPath();
            p.Arc(from, Mathf.Lerp(60, 900, Ui.Out(u)) * U, 0, 360);
            p.strokeColor = now;
            p.lineWidth = Mathf.Max(0.1f, 70 * (1 - u) * (1 - u) * U);
            p.Stroke();
        }

        /// <summary>最前面：杀过来的速度线、撞上那一下的白、羽毛</summary>
        void Before(Painter2D p)
        {
            var now = Token.Grades[best];
            if (t >= smash && t < hit)
            {
                var u = (t - smash) / Rush;
                var from = new Vector2(W * 0.86f, H * 0.06f);
                var luck = new System.Random(5);
                for (var i = 0; i < 44; i++)
                {
                    var a = 1.5f + (float)luck.NextDouble() * 2.1f;
                    var way = new Vector2(Mathf.Cos(a), Mathf.Sin(a));
                    var side = new Vector2(-way.y, way.x) * (4 + 24 * (float)luck.NextDouble()) * U * u;
                    var near = from + way * (240 + 900 * (float)luck.NextDouble()) * U * u;
                    Fill(p, i % 3 == 0 ? Hue.Cream : now, near, near + way * 1500 * U * u + side, near + way * 1500 * U * u - side);
                }
                return;
            }
            // 黑下来的时候：一圈金边在中间收紧
            if (t >= hit && t < show)
            {
                var u = (t - hit) / Dark;
                p.BeginPath();
                p.Arc(new Vector2(W / 2, H * 0.46f), Mathf.Lerp(620, 70, u * u) * U, 0, 360);
                p.strokeColor = now;
                p.lineWidth = Mathf.Lerp(3, 16, u) * U;
                p.Stroke();
                return;
            }
            if (t < show) return;
            var s = t - show;
            if (s < 0.22f) Cover(p, new Color(1, 1, 1, 1 - s / 0.22f));
            foreach (var q in quills)
            {
                var drag = (1 - Mathf.Exp(-3.2f * s)) / 3.2f;
                var at = q.At + q.Go * drag + new Vector2(Mathf.Sin(s * 4 + q.Turn) * 30, 230 * s * s) * U;
                if (at.y > H + 60 * U) continue;
                var a = (q.Turn + q.Roll * s) * Mathf.Deg2Rad;
                Vector2 x = new Vector2(Mathf.Cos(a), Mathf.Sin(a)) * q.Size, y = new Vector2(-Mathf.Sin(a), Mathf.Cos(a)) * q.Size * (0.12f + 0.2f * Mathf.Abs(Mathf.Cos(s * 6 + q.Turn)));
                Fill(p, q.Tone, at - x, at + x * 0.35f - y, at + x, at + x * 0.35f + y);
            }
        }
        /// <summary>羽毛往外炸：档越高越多</summary>
        void Burst()
        {
            var luck = new System.Random(got.Count * 31 + best);
            float R(float a, float b) => a + (float)luck.NextDouble() * (b - a);
            var tones = best == 3 ? new[] { Hue.Cream, Hue.Yellow, Color.white, Hue.Ink } : new[] { Hue.Cream, Color.white, Token.Grades[best] };
            for (var i = 0; i < new[] { 0, 16, 36, 80 }[best]; i++)
            {
                var a = R(0, Mathf.PI * 2);
                var way = new Vector2(Mathf.Cos(a), Mathf.Sin(a) - 0.3f);
                quills.Add(new Quill { At = new Vector2(W / 2, H * 0.46f) + way * 160 * U, Go = way * R(700, 2500) * U, Turn = R(0, 360), Roll = R(-420, 420), Size = R(20, 46) * U, Tone = tones[i % tones.Length] });
            }
        }

        // ———— 揭晓

        static void Zoom(VisualElement e, float wait, float from, float seconds = 0.2f) => e.Play(wait + seconds, u =>
        {
            var v = Mathf.Clamp01((u * (wait + seconds) - wait) / seconds);
            var s = Mathf.LerpUnclamped(from, 1, Ui.Back(v, 1.5f));
            e.style.scale = new Scale(new Vector2(s, s));
            e.style.opacity = v > 0 ? 1 : 0;
        });
        static VisualElement Center(VisualElement e, float x, float y, float turn = 0)
        {
            var hold = new VisualElement { pickingMode = PickingMode.Ignore }.Pin(x - 2000, y - 2000).Size(4000, 4000).With(e);
            hold.style.alignItems = Align.Center;
            hold.style.justifyContent = Justify.Center;
            e.style.rotate = new Rotate(turn);
            return hold;
        }
        void Result(bool live)
        {
            var star = got.Count > 1 && best >= 2 && live ? got.FindIndex(d => d.Grade == best && d.Item != "") : -1;
            if (star < 0)
            {
                if (got.Count == 1) One(got[0], live);
                else Ten(live);
                Foot(live);
                return;
            }
            // 十连里有史诗以上：最好的那样先单独亮相，再翻十张。点一下就往下走
            One(got[star], true);
            spot = () =>
            {
                spot = null;
                prize.Clear();
                Ten(true);
                Foot(true);
            };
            this.After(best == 3 ? 2 : 1.6f, () => spot?.Invoke());
        }
        Action spot;
        void One(Drop d, bool live)
        {
            var flat = App.Lying;
            var c = new Vector2(W / 2, H * (flat ? 0.4f : 0.36f));
            // 底下垫一张撕纸，东西压在上面。史诗以上的是墨色的，拍子才亮
            var racket = d.Item.StartsWith("racket:", StringComparison.Ordinal);
            var pic = d.Item == "" ? Flair.Coin(280 * U) : racket ? Flair.Racket(Token.IdOf(d.Item), 620 * U, 24) : Token.Thing(d.Item, 420 * U);
            var plate = new Slab(d.Grade > 1 ? Hue.Ink : Hue.Cream, 0) { Tilt = 0.08f, pickingMode = PickingMode.Ignore }.Size((racket ? 640 : 520) * U, 430 * U);
            plate.Add(Flair.Halo(d.Grade, 420 * U));
            if (d.Item != "") prize.Add(Center(plate, c.x, c.y, -4));
            prize.Add(Center(pic, c.x, c.y, racket ? 24 : -4));
            var name = d.Item == "" ? "+" + Count(d.Points) : Token.NameOf(d.Item);
            var says = new Rip(name, Rip.Fit(name, 116, flat ? 720 : 680) * U, best == 0 ? Hue.OnInk : Hue.OnPink, false, 6);
            var under = c.y + (d.Item == "" ? 168 : racket ? 268 : 244) * U;
            prize.Add(Center(says, c.x, under, -4));
            var grade = Say(DrawRules.Names[d.Grade]);
            var tag = new Rip(grade, Rip.Fit(grade, d.Grade == 3 ? 116 : 72, flat ? 440 : 380) * U, new[] { (Hue.Ink, Token.Grades[d.Grade]) }, d.Grade < 3, 3);
            prize.Add(Center(tag, flat ? W / 2 - 540 * U : c.x - 190 * U, c.y - (flat ? 190 : 330) * U, -9));
            // 这一档都有了：说一句为什么是点数
            if (d.Item == "")
            {
                var why = Say("You own every item of this rarity");
                prize.Add(Center(new Slab(Hue.Ink, 0) { Tilt = 0.12f, pickingMode = PickingMode.Ignore }.Size(null, 58 * U).Pad(26 * U, 0).With(Ui.Word(why, Ui.Fit(why, 34, 700) * U, Hue.Cream)), c.x, under + 172 * U));
            }
            if (!live) return;
            Zoom(plate, 0, 0.2f);
            Zoom(pic, 0.03f, 3, 0.16f);
            says.Slam(0.24f, 0.05f);
            tag.Slam(d.Grade == 3 ? 0.12f : 0.4f, 0.06f);
        }
        void Ten(bool live)
        {
            var flat = App.Lying;
            var (cols, w, h, gap) = flat ? (5, 262f, 268f, 14f) : (2, 390f, 236f, 14f);
            var rows = Mathf.CeilToInt(got.Count / (float)cols);
            var (x0, y0) = (W / 2 - (cols * (w + gap) - gap) * U / 2, flat ? 62 * U : Mathf.Max(app.y, 30) + 20 * U);
            var order = new List<int>();
            for (var i = 0; i < got.Count; i++) order.Add(i);
            // 最好的最后翻
            order.Sort((a, b) => got[a].Grade != got[b].Grade ? got[a].Grade.CompareTo(got[b].Grade) : a.CompareTo(b));
            for (var i = 0; i < got.Count; i++)
            {
                var d = got[i];
                var card = new Slab(Token.Grades[d.Grade], 5 * U) { Tilt = 0.06f, pickingMode = PickingMode.Ignore }.Size(w * U, h * U);
                card.style.flexDirection = FlexDirection.Column;
                var name = d.Item == "" ? "+" + d.Points : Token.NameOf(d.Item);
                card.With(d.Item == "" ? Flair.Coin(110 * U).Gap(0, 20 * U, 0, 24 * U) : Token.Thing(d.Item, (flat ? 170 : 150) * U), Ui.Word(name, Ui.Fit(name, 34, w - 50) * U, Hue.Ink).Gap(top: 8 * U));
                prize.Add(card.Pin(x0 + i % cols * (w + gap) * U, y0 + i / cols * (h + gap) * U));
                if (!live) continue;
                var at = 0.15f + 0.09f * order.IndexOf(i) + (d.Grade >= 2 ? 0.12f : 0);
                Zoom(card, at, d.Grade >= 2 ? 1.9f : 0.4f, 0.18f);
                var pitch = 0.9f + 0.05f * order.IndexOf(i);
                this.After(at, () => Ring(d.Grade >= 2 ? Sfx.Stamp : Sfx.Flap, pitch));
            }
        }
        Vector2 app => new(App.Safe.xMin, App.Safe.yMin);

        /// <summary>下面：再抽一次（没券了就是完成），换上，完成</summary>
        void Foot(bool live)
        {
            if (foot.parent == null) All.Add(foot);
            var flat = App.Lying;
            var more = Dailies.Book.tickets;
            var item = got.Count == 1 ? got[0].Item : "";
            var main = Flair.Press(more > 0 ? Say("Draw again") : Say("Done"), 520 * U, 132 * U, 70 * U, U, () =>
            {
                if (busy) return;
                if (more <= 0)
                {
                    Up();
                    return;
                }
                busy = true;
                Draws.Pull(App, 1, () => busy = false);
            });
            Slab Dark(params VisualElement[] all) => new Slab(Hue.Ink, 0) { Tilt = 0.12f }.Size(null, 84 * U).Pad(30 * U, 0).With(all);
            var left = more > 0 ? Dark(Token.Ticket(56 * U), Ui.Word(more.ToString(), 44 * U, Hue.Cream).Gap(8 * U)) : null;
            var wear = item == "" ? null : Dark(Edge(Say("Equip"))).Gap(right: 16 * U).Press(() =>
            {
                Token.ShelfOf(item).Wear(Save.Outfit, Token.IdOf(item));
                Save.Keep();
                App.Stage.Wear(Save.Outfit);
                Up();
            }).Says(Sfx.Equip);
            var done = more > 0 ? Dark(Edge(Say("Done"))).Press(Up) : null;
            if (flat)
            {
                var y = 40 * H / 886;
                foot.Add(main.Pin(null, null, At(125, 0).x, y));
                if (left != null) foot.Add(left.Pin(null, null, At(125, 0).x + 560 * U, y + 24 * U));
                foot.Add(Ui.Row(wear, done).Pin(Mathf.Max(At(118, 0).x, App.Safe.xMin), null, null, y + 24 * U));
            }
            else
            {
                var all = Ui.Column(left, main.Gap(top: 10 * U), Ui.Row(wear, done).Gap(top: 14 * U)).Pin(0, null, 0, H - App.Safe.yMax + 20 * U);
                all.style.alignItems = Align.Center;
                foot.Add(all);
            }
            if (live) foot.Slide(0, 300 * U, 0.24f, got.Count > 1 ? 1.35f : best == 3 ? 1.1f : 0.6f);
        }
        VisualElement Edge(string text) => Ui.Word(text, Ui.Fit(text, 46, 280) * U, Hue.Cream);
    }
}
