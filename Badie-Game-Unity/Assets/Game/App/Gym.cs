using System;
using System.Collections.Generic;
using Badie.Rules;
using UnityEngine;
using UnityEngine.UIElements;
using static Badie.App.T;

namespace Badie.App
{
    /// <summary>训练：选练什么、第几档。喂什么球、怎么算进在 Rules/Practice.cs。对应网页版 Training.tsx</summary>
    public sealed class Gym : Page
    {
        public Gym(App app, DrillId id, int level = 0) : base(app)
        {
            var best = Save.Best(id);
            var open = DrillRules.OpenTo(best);
            level = level == 0 ? open : Mathf.Min(level, open);
            app.Last = (id, level);
            var own = Save.Own;
            Add(Round("chevronLeft", () => app.Go(new Home(app))).Pin(0, 0));
            var title = new Big(Ui.Fit(Say("Training"), 34, 118), Color.white) { Text = Say("Training") };
            Add(Ui.Row(title).Pin(64, 0).Size(null, 44));

            // 八项：俯视的小球场、练哪项能力、过了几档
            // 老尺寸的手机（16:9）横着拿：窄，卡片里不画小球场，把地方让给字
            var slim = Lying && app.Size.x < 760;
            var grid = Ui.Row();
            grid.style.flexWrap = Wrap.Wrap;
            foreach (var d in DrillRules.All)
            {
                var (to, on, b) = (d, d == id, Save.Best(d));
                var pips = Ui.Row().Gap(top: Lying ? 2 : 4);
                foreach (var n in b)
                {
                    var past = n >= DrillRules.Pass;
                    pips.Add(new Slab(past ? on ? Tone.Ink : Tone.Lime : on ? Tone.Lime : Tone.White, 1.6f) { Line = past || on ? Tone.Ink : Tone.Soft }.Size(15, 9).Gap(right: 1));
                }
                var k = DrillRules.TrainsOf(d);
                // 一行放得下就一行，太长就小一号、折成两行
                var called = Say(WordsRules.DrillName[(int)d]);
                var fit = Ui.Fit(called, 15, slim ? 100 : Lying ? 68 : 86);
                var name = Ui.Text(called, fit < (slim ? 11 : 12.5f) ? (slim ? fit < 9.5f ? 10.5f : 12 : Lying ? 12 : 13) : fit, null, true);
                var words = Ui.Column(name, Ui.Word(Say(WordsRules.RatingName[k]) + " " + (int)own[k], Ui.Fit(Say(WordsRules.RatingName[k]) + " " + (int)own[k], 12, slim ? 90 : Lying ? 62 : 80), on ? Tone.Ink : Tone.Soft, false), pips).Grow();
                words.style.justifyContent = Justify.Center;
                var card = new Slab(on ? Tone.Lime : Tone.White, 2, on ? 3 : 0) { Tilt = 0.1f }.Size(null, Lying ? 62 : 74).Pad(12, 0).With(slim ? null : new Plan(d, Lying ? 48 : 58).Gap(right: 9), words).Press(() => app.Go(new Gym(app, to), false));
                var cell = new VisualElement { pickingMode = PickingMode.Ignore }.Pad(2, Lying ? 1.5f : 2.5f).With(card);
                cell.style.width = Length.Percent(49.6f);
                grid.Add(cell);
            }

            // 第几档，那项能力练到哪了
            var line = Ui.Text(Say(WordsRules.DrillLine[(int)id]), 15, null, true);
            var stages = Ui.Row().Gap(top: 8);
            var stage = Ui.Fit(Say("Stage {n}", ("n", 3)), 14, (Lying ? (Mathf.Min(600, app.Size.x * (slim ? 0.74f : 0.68f)) - 38) / 2.35f : app.Size.x - 76) / DrillRules.Top - 19);
            for (var i = 0; i < DrillRules.Top; i++)
            {
                var (n, on, shut) = (i + 1, i + 1 == level, i + 1 > open);
                var face = on ? Tone.Cream : shut ? Tone.Soft : Tone.Ink;
                var s = new Slab(on ? Tone.Ink : shut ? Tone.Pale : Tone.White, 2).Size(null, 50).Grow().Gap(i == 0 ? 0 : -3);
                s.style.flexDirection = FlexDirection.Column;
                s.With(Ui.Word(Say("Stage {n}", ("n", n)), stage, face), shut ? new Icon("lock", 13, face).Gap(top: 2) : Ui.Word(best[i] + "/" + DrillRules.Reps, 15, on ? Tone.Lime : face));
                if (!shut) s.Press(() => app.Go(new Gym(app, id, n), false));
                stages.Add(s);
            }
            var pick = Ui.Column(line, stages, new Growth(DrillRules.TrainsOf(id), Save).Gap(top: 10), Main(Say("Start"), "play", () => app.Practise(id, level), 24).Size(null, Lying ? 54 : 60).Gap(top: 12, right: 5, bottom: 5));

            var sheet = new VisualElement().Pad(Lying ? 10 : 12, Lying ? 8 : 12);
            sheet.style.backgroundColor = Tone.Cream;
            sheet.style.borderTopWidth = sheet.style.borderBottomWidth = sheet.style.borderLeftWidth = sheet.style.borderRightWidth = 2;
            sheet.style.borderTopColor = sheet.style.borderBottomColor = sheet.style.borderLeftColor = sheet.style.borderRightColor = Tone.Ink;
            if (Lying)
            {
                // 横着拿：左边八项，右边选档和开始
                sheet.style.flexDirection = FlexDirection.Row;
                sheet.With(grid.Grow(1.35f), pick.Grow().Gap(left: 14));
                pick.style.justifyContent = Justify.SpaceBetween;
                Add(sheet.Size(Mathf.Min(600, app.Size.x * (slim ? 0.74f : 0.68f))).Pin(right: 0, bottom: 0));
                Cover = new Vector2(0.66f, 0);
            }
            else
            {
                Add(sheet.With(grid, pick.Gap(4, 10, 4)).Pin(0, null, 0, 0));
                // 人往右让一点，左上角的字不压着脸
                Cover = new Vector2(-0.18f, 0.62f);
            }
        }
    }

    /// <summary>练完：进了几个、几颗星、那项能力涨了多少</summary>
    public sealed class Report : Page
    {
        public Report(App app, DrillId id, int level, int hits, (int at, int reps) was, bool record, bool slide = true) : base(app)
        {
            var k = DrillRules.TrainsOf(id);
            var passed = hits >= DrillRules.Pass;
            var stars = Ui.Row().Gap(top: 4);
            for (var i = 0; i < 3; i++)
            {
                var (star, lit) = (new Icon("star", 30, i < DrillRules.StarsOf(hits) ? Tone.Of("#f0b400") : Tone.Pale), i < DrillRules.StarsOf(hits));
                stars.Add(star.Gap(right: 3));
                if (!lit || !slide) continue;
                var wait = 0.25f + i * 0.14f;
                star.Play(wait + 0.26f, u =>
                {
                    var t = Mathf.Clamp01((u * (wait + 0.26f) - wait) / 0.26f);
                    var s = Mathf.LerpUnclamped(2, 1, Ui.Back(t));
                    star.style.scale = new Scale(new Vector2(s, s));
                    star.style.opacity = Mathf.Min(1, t * 4);
                });
            }
            if (record) stars.Add(new Slab(Tone.Butter, 2).Pad(12, 2).Gap(5).With(Ui.Word(Say("New record"), 13)));
            var name = Ui.Column(Ui.Text(Say(WordsRules.DrillName[(int)id]), 23, null, true), Ui.Word(Say("Stage {n}", ("n", level)), 14, Tone.Soft), stars).Grow();
            var score = Ui.Row(Ui.Word(hits.ToString(), 58), Ui.Word("/" + DrillRules.Reps, 21, Tone.Soft).Gap(top: 22));
            var sheet = new Slab(Tone.Cream, 3, 5) { Tilt = 0 }.Pad(20, 16).Gap(right: 4, bottom: 5);
            sheet.style.flexDirection = FlexDirection.Column;
            sheet.style.alignItems = Align.Stretch;
            sheet.With(Ui.Row(name, score));
            if (!passed && level < DrillRules.Top) sheet.Add(Ui.Text(Say("{n} to unlock stage {stage}", ("n", DrillRules.Pass), ("stage", level + 1)), 15, Tone.Soft).Gap(top: 6));
            // 没登录只记最好成绩，能力不涨
            if (Save.Guest) sheet.Add(new Slab(Tone.White, 2) { Tilt = 0.1f }.Pad(16, 8).Gap(top: 12).With(Ui.Text(Say("Sign in to upgrade your player"), 14).Grow(), new Icon("chevronRight", 14).Gap(8)).Press(() => Account.Ask(app, () => { })));
            else sheet.Add(new Growth(k, Save, slide ? was : null).Gap(top: 12));
            var again = passed && level < DrillRules.Top;
            var next = again ? level + 1 : level;
            sheet.Add(Main(again ? Say("Stage {n}", ("n", next)) : Say("Retry"), "play", () => app.Practise(id, next), 23).Size(null, Lying ? 54 : 62).Gap(top: 14, right: 5));
            var list = Half(Say("Drills"), Up = app.Train).Grow();
            sheet.Add(Ui.Row(again ? Half(Say("Retry"), () => app.Practise(id, level)).Grow().Gap(right: 6) : null, list).Gap(top: 11, right: 4));
            if (Lying) Add(sheet.Size(Mathf.Min(400, app.Size.x * 0.5f)).Pin(right: 0, bottom: 0));
            else Add(sheet.Pin(0, null, 0, 0));
            if (slide) sheet.Slide(0, 80, 0.34f);
            if (slide && Save.Own[k] > was.at) schedule.Execute(app.Coins).StartingIn(700);
        }
    }

    /// <summary>俯视的小球场：上面半场是对面，亮着的是要打的那一块，虚线是球怎么走</summary>
    public sealed class Plan : VisualElement
    {
        static readonly (string Lit, string Path, string Feed)[] all =
        {
            ("M29 5h7v20h-7z", "M19 44 32 13", ""),
            ("M4 20h32v7H4z", "M14 33 22 23", ""),
            ("M4 20h15v7H4zM21 3h15v7H21z", "M22 50 11 23M22 50 29 7", ""),
            ("M4 18h32v9H4z", "M24 42 14 23", "M18 10 24 40"),
            ("M4 30h7v6H4zM29 30h7v6h-7zM4 40h7v6H4zM29 40h7v6h-7zM4 49h7v5H4zM29 49h7v5h-7z", "M20 42 11 34M20 42 29 34M20 42 11 51M20 42 29 51", ""),
            ("", "M14 46C8 34 8 22 14 9M26 9C32 22 32 34 26 46", ""),
            ("M21 3h15v9H21z", "M18 34 29 8", "M18 34 9 8"),
            ("M4 5h7v20H4z", "M22 45 8 13", ""),
        };

        public Plan(DrillId id, float high)
        {
            var k = high / 57;
            pickingMode = PickingMode.Ignore;
            this.Size(40 * k, high);
            style.flexShrink = 0;
            var (lit, path, feed) = all[(int)id];
            generateVisualContent += c =>
            {
                var p = c.painter2D;
                Ink.Draw(p, "M6.25 1.25H33.75A5 5 0 0 1 38.75 6.25V50.75A5 5 0 0 1 33.75 55.75H6.25A5 5 0 0 1 1.25 50.75V6.25A5 5 0 0 1 6.25 1.25Z", default, k, Tone.Court, Tone.Ink, 2.5f);
                Ink.Draw(p, "M4 4v49M36 4v49M4 10h32M4 47h32M20 4v14M20 39v14M4 18h32M4 39h32", default, k, null, new Color(1, 1, 1, 0.45f), 1);
                if (lit != "") Ink.Draw(p, lit, default, k, Tone.Lime, Tone.Ink, 1.6f);
                Ink.Draw(p, "M2 28.5h36", default, k, null, Tone.Ink, 2.6f);
                if (feed != "") Dots(p, feed, k, Tone.Of("#ffd34d"), 0.95f);
                Dots(p, path, k, Color.white, 1.15f);
            };
        }

        /// <summary>一串小圆点。路径只有直线和一段曲线</summary>
        static void Dots(Painter2D p, string path, float k, Color tone, float r)
        {
            p.fillColor = tone;
            foreach (var line in path.Split('M', StringSplitOptions.RemoveEmptyEntries))
            {
                var n = Array.ConvertAll(line.Split(new[] { ' ', 'C' }, StringSplitOptions.RemoveEmptyEntries), s => float.Parse(s, System.Globalization.CultureInfo.InvariantCulture));
                Vector2 V(int i) => new(n[i * 2], n[i * 2 + 1]);
                Vector2 At(float u) => n.Length == 4 ? Vector2.Lerp(V(0), V(1), u) : V(0) * ((1 - u) * (1 - u) * (1 - u)) + V(1) * (3 * u * (1 - u) * (1 - u)) + V(2) * (3 * u * u * (1 - u)) + V(3) * (u * u * u);
                var far = Vector2.Distance(At(0), At(0.5f)) + Vector2.Distance(At(0.5f), At(1));
                var many = Mathf.Max(2, Mathf.RoundToInt(far / 3.8f));
                for (var i = 0; i <= many; i++)
                {
                    p.BeginPath();
                    p.Arc(At(i / (float)many) * k, r * k, 0, 360);
                    p.Fill();
                }
            }
        }
    }

    /// <summary>这项能力现在多少、离下一点还差多少。给了练之前的，就从那儿涨上来</summary>
    public sealed class Growth : VisualElement
    {
        public Growth(int k, Save save, (int at, int reps)? was = null)
        {
            pickingMode = PickingMode.Ignore;
            var at = (int)save.Own[k];
            var full = at >= RatingsRules.TrainMax;
            static float Part(int now, int reps) => now >= RatingsRules.TrainMax ? 1 : reps / (float)RatingsRules.TrainCost(now, 1);
            var part = Part(at, save.Reps[k]);
            var number = Ui.Word(at.ToString(), 19);
            var plus = new Slab(Tone.Lime, 2).Pad(9, 1).Gap(right: 7).With(Ui.Word("", 14));
            plus.Show(false);
            Add(Ui.Row(Ui.Word(Say(WordsRules.RatingName[k]), 14, Tone.Soft).Grow(), plus, number));
            var bar = new Slab(Tone.Pale, 2).Size(null, 14).Gap(top: 3);
            var shown = part;
            bar.generateVisualContent += c =>
            {
                var (w, h, lean) = (bar.layout.width, bar.layout.height, bar.layout.height * Slab.Slope);
                var x = Mathf.Lerp(lean, w, shown);
                if (shown <= 0.01f) return;
                var p = c.painter2D;
                p.BeginPath();
                p.MoveTo(new Vector2(lean, 0));
                p.LineTo(new Vector2(x, 0));
                p.LineTo(new Vector2(x - lean, h));
                p.LineTo(new Vector2(0, h));
                p.ClosePath();
                p.fillColor = Tone.Lime;
                p.Fill();
                p.strokeColor = Tone.Ink;
                p.lineWidth = 2;
                p.lineJoin = LineJoin.Round;
                p.Stroke();
            };
            Add(bar);
            if (was is not { } old || (old.at == at && old.reps == save.Reps[k])) return;
            // 一点一点涨上去，满一次加一
            var from = old.at + Part(old.at, old.reps);
            var to = at + (full ? 0 : part);
            var up = at - old.at;
            number.text = old.at.ToString();
            bar.Play(1.1f, u =>
            {
                var v = Mathf.Lerp(from, to, Ui.Out(Mathf.Clamp01((u - 0.3f) / 0.7f)));
                var now = Mathf.Min(at, Mathf.FloorToInt(v + 0.0001f));
                shown = u >= 1 ? part : Mathf.Clamp01(v - now);
                if (number.text != now.ToString())
                {
                    number.text = now.ToString();
                    number.Pop(1.6f, 0.3f);
                }
                bar.MarkDirtyRepaint();
                if (u < 1 || up <= 0 || plus.Shown()) return;
                ((Label)plus[0]).text = "+" + up;
                plus.Show(true);
                plus.Pop(0.4f, 0.3f);
            });
        }
    }

    /// <summary>练到第几个了：进了是绿的，没进是红的</summary>
    public sealed class WorkoutBar : Slab
    {
        readonly Label name = Ui.Word("", 16, Tone.Cream), stage = Ui.Word("", 13, new Color(1, 1, 1, 0.7f), false);
        readonly VisualElement[] pips = new VisualElement[DrillRules.Reps];
        int shown = -1;

        public WorkoutBar() : base(Tone.Ink, 0)
        {
            Left = false;
            this.Size(222, 48).Pad(14, 0);
            var row = Ui.Row().Gap(top: 5);
            for (var i = 0; i < pips.Length; i++)
            {
                var e = pips[i] = new VisualElement { pickingMode = PickingMode.Ignore }.Size(null, 8).Grow().Gap(right: 3);
                e.style.borderTopLeftRadius = e.style.borderTopRightRadius = e.style.borderBottomLeftRadius = e.style.borderBottomRightRadius = 3;
                row.Add(e);
            }
            name.Grow().Gap(right: 8).style.overflow = Overflow.Hidden;
            Add(Ui.Column(Ui.Row(name, stage), row).Grow().Gap(right: 12));
        }
        public void Begin(Practice p)
        {
            shown = -1;
            stage.text = Say("Stage {n}", ("n", p.Level));
            name.text = Say(WordsRules.DrillName[(int)p.Id]);
            name.style.fontSize = Ui.Fit(name.text, 16, 170 - Ui.Width(stage.text) * 13);
            Set(p);
        }
        public void Set(Practice p)
        {
            var n = p.Marks.Count;
            if (n == shown) return;
            // 多拍两拍算一格：一拍没过去，这一格就空着
            var step = p.Total / pips.Length;
            for (var i = 0; i < pips.Length; i++)
            {
                var (done, missed) = (Mathf.Clamp(n - i * step, 0, step), false);
                for (var j = 0; j < done; j++) missed |= !p.Marks[i * step + j].Good;
                pips[i].style.backgroundColor = missed ? Tone.Coral : done == step ? Tone.Lime : i == n / step ? Color.white : new Color(1, 1, 1, 0.2f);
                if (shown >= 0 && n > shown && done > 0 && i == (n - 1) / step) pips[i].Pop(2, 0.3f);
            }
            shown = n;
        }
    }
}
