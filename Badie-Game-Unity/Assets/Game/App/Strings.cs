using System;
using Badie.Rules;
using UnityEngine;
using UnityEngine.UIElements;
using static Badie.App.T;

namespace Badie.App
{
    /// <summary>
    /// 穿线：先挑线和磅数（拍面上的甜区跟着变大变小，下面写着打准和打偏各多快），再上机器自己拉。
    /// 按住就一根接一根拉，点一下拉一根；不想拉可以跳过。穿完了能在拍面上划，听听这副线。对应网页版的 Stringer.tsx
    /// </summary>
    public sealed class Strings : Page
    {
        public enum Step { Pick, Pull, Done }
        readonly Step step;
        readonly Outfit next;
        /// <summary>磅数变了，页面上跟着变的那些</summary>
        Action fresh;
        double Pitch => StringRules.PitchOf(next.String, next.Tension);

        public Strings(App app, Step step = Step.Pick, Outfit trying = null) : base(app)
        {
            this.step = step;
            next = trying ?? Shelf.Copy(Save.Outfit);
            app.Stage.Stringing(next);
            if (step == Step.Pick) Pick();
            else Machine();
        }
        /// <summary>转了方向：停在原来那一步</summary>
        public Strings Again() => new(App, step, next);

        // ———— 挑

        void Pick()
        {
            if (!App.Stage.Bench.Strung) App.Stage.Bench.Full();
            Add(Round("chevronLeft", () => App.Go(new Locker(App, 1))).Pin(0, 0));
            var purse = Purse();
            Add(Lying ? purse.Pin(62, 0) : purse.Pin(right: 4, top: 0));
            var cord = StringRules.CordOf(next.String);
            var mine = cord.Price == 0 || Save.Owned.Contains("string:" + cord.Id);

            // 选单里面有多宽
            var wide = (Lying ? Mathf.Min(420, App.Size.x * 0.5f) : App.Size.x - 28) - 28;
            var body = new VisualElement().Pad(12, Lying ? 8 : 12);
            body.style.backgroundColor = Tone.Cream;
            body.style.borderTopWidth = body.style.borderBottomWidth = body.style.borderLeftWidth = body.style.borderRightWidth = 2;
            body.style.borderTopColor = body.style.borderBottomColor = body.style.borderLeftColor = body.style.borderRightColor = Tone.Ink;
            // 五种线
            var row = Ui.Row();
            foreach (var x in StringRules.Cords)
            {
                var (to, on, have) = (x.Id, x == cord, x.Price == 0 || Save.Owned.Contains("string:" + x.Id));
                var under = x.Id == Save.Outfit.String ? Ui.Row(new Icon("check", 13)) : have ? Ui.Row() : Ui.Row(new Icon("lock", 10, Tone.Soft).Gap(right: 3), Ui.Word(Count(x.Price), 12, Tone.Soft));
                var name = Say(x.Name);
                var card = new Slab(on ? Tone.Lime : Tone.White, 2, on ? 3 : 0) { Tilt = 0.09f }.Size(null, Lying ? 66 : 86).Grow().Gap(right: 1).Press(() =>
                {
                    var o = Shelf.Copy(next);
                    o.String = to;
                    App.Stage.Sound?.Pluck(StringRules.PitchOf(o.String, o.Tension), 1);
                    App.Go(new Strings(App, Step.Pick, o), false);
                });
                card.style.flexDirection = FlexDirection.Column;
                row.Add(card.With(Reel(x, Lying ? 28 : 38), Ui.Word(name, Ui.Fit(name, 13, wide / 5 - 22)).Gap(top: Lying ? 0 : 2), under.Size(null, 15)));
            }
            body.Add(row);
            var line = Ui.Text(Say(cord.Line), 13, Tone.Soft);
            // 长短不一，占的地方一样高：点来点去下面不跳
            line.style.minHeight = Lying ? 18 : 34;
            body.Add(line.Gap(2, Lying ? 3 : 8, 2));

            // 拍面和甜区，旁边调磅数
            Ratings Mine(Outfit o) => RosterRules.RatingsOf(o, Save.Trained);
            var was = StringRules.BedOf(Save.Outfit);
            var number = Ui.Word("", Lying ? 20 : 24);
            fresh += () => number.text = Say("{n} lb", ("n", next.Tension));
            var tune = Ui.Column(
                Ui.Row(Ui.Word(Say("Tension"), 14, Tone.Soft).Grow(), number),
                Dial(),
                Ui.Row(Ui.Text(Say("Larger sweet spot"), 11.5f, Tone.Soft).Grow(), Right(Ui.Text(Say("More power on clean hits"), 11.5f, Tone.Soft)).Grow())).Grow();
            var face = new Face(() => StringRules.SweetSpot(StringRules.BedOf(next)), StringRules.SweetSpot(was), Tone.Of(cord.Color), Lying ? 58 : 76);
            fresh += face.MarkDirtyRepaint;
            body.Add(Ui.Row(face.Gap(right: 14), tune).Gap(top: Lying ? 2 : 6));

            // 四条：打准的杀球、打偏的杀球、落点、别的球
            Skill Hand(Outfit o) => RosterRules.HumanSkill(Mine(o), o.Player, StringRules.BedOf(o));
            var before = Hand(Save.Outfit);
            static double Calm(Bed b) => b != null ? 1 / StringRules.Steady(b) : 1;
            var grid = Ui.Row().Gap(-4, Lying ? 2 : 8, -4);
            grid.style.flexWrap = Wrap.Wrap;
            void Stat(string label, Func<double> now, double b, Func<double, string> text, Func<double, double> part)
            {
                var value = Ui.Word("", 13);
                var bar = Locker.Bar(() =>
                {
                    var a = now();
                    return ((float)Math.Min(part(a), part(b)), (float)Math.Max(part(a), part(b)), a > b);
                });
                fresh += () =>
                {
                    value.text = text(now());
                    bar.MarkDirtyRepaint();
                };
                var cell = Ui.Column(Ui.Row(Ui.Word(label, Ui.Fit(label, 13, wide / 2 - 12 - Ui.Width(text(now())) * 13), Tone.Soft).Grow(), value), bar.Gap(top: 2));
                cell.style.width = Length.Percent(49.6f);
                grid.Add(cell.Pad(4, Lying ? 2 : 4));
            }
            string Speed(double n) => Say("{n} km/h", ("n", (int)n));
            static double Fast(double n) => (n - 160) / 380;
            Stat(Say("Clean smash"), () => StringRules.SmashAt(Hand(next), 1), StringRules.SmashAt(before, 1), Speed, Fast);
            Stat(Say("Off-center smash"), () => StringRules.SmashAt(Hand(next), StringRules.Mishit), StringRules.SmashAt(before, StringRules.Mishit), Speed, Fast);
            Stat(Say("Placement"), () => Calm(StringRules.BedOf(next)), Calm(was), n => Math.Round(n * 100).ToString(), n => (n - 0.6) / 0.9);
            Stat(Say("Other shots"), () => cord.Pace, StringRules.CordOf(Save.Outfit.String).Pace, n => Math.Round(n * 100).ToString(), n => (n - 0.9) / 0.2);
            body.Add(grid);
            fresh();

            var need = mine ? 0 : cord.Price - Save.Points;
            var guest = !mine && Save.Guest;
            Slab go = null;
            go = Main(guest ? Say("Sign in to buy players and gear") : need > 0 ? Shop.Open ? Say("Get {n} more points", ("n", Count(need))) : Say("{n} more points needed", ("n", Count(need))) : mine ? Say("String") : Say("Buy for {n} points", ("n", Count(cord.Price))), "", async () =>
            {
                if (guest)
                {
                    Account.Ask(App, () => { });
                    return;
                }
                if (need > 0)
                {
                    Shop.Go(App, () => App.Go(new Strings(App, Step.Pick, next)), need);
                    return;
                }
                if (!mine)
                {
                    go.SetEnabled(false);
                    var wrong = await Sync.Buy("string:" + cord.Id, cord.Price);
                    if (wrong != "")
                    {
                        App.Tell(wrong);
                        go.SetEnabled(true);
                        return;
                    }
                    App.Coins();
                    if (panel == null) return;
                }
                App.Stage.Bench.Begin();
                App.Go(new Strings(App, Step.Pull, next));
            }, 21).Size(null, Lying ? 46 : 58).Gap(top: Lying ? 4 : 10, right: 5, bottom: 5);
            go.SetEnabled(guest || need <= 0 || Shop.Open);
            body.Add(go);
            if (Lying) Add(body.Size(Mathf.Min(420, App.Size.x * 0.5f)).Pin(right: 0, bottom: 0));
            else Add(body.Pin(0, null, 0, 0));
            Cover = Lying ? new Vector2(0.52f, 0) : new Vector2(0, 0.5f);
        }

        static Label Right(Label l)
        {
            l.style.unityTextAlign = TextAnchor.UpperRight;
            return l;
        }

        /// <summary>磅数：十五格的滑杆，拖到哪听到哪</summary>
        VisualElement Dial()
        {
            const int least = StringRules.Least, most = StringRules.Most;
            var bar = new VisualElement().Size(null, Lying ? 34 : 40);
            bar.generateVisualContent += c =>
            {
                var p = c.painter2D;
                var (w, mid) = (bar.layout.width, bar.layout.height / 2);
                float At(float lb) => 13 + (w - 26) * (lb - least) / (most - least);
                void Quad(float x0, float x1, float half, Color fill, float line)
                {
                    var lean = half * Slab.Slope;
                    p.BeginPath();
                    p.MoveTo(new Vector2(x0 + lean, mid - half));
                    p.LineTo(new Vector2(x1 + lean, mid - half));
                    p.LineTo(new Vector2(x1 - lean, mid + half));
                    p.LineTo(new Vector2(x0 - lean, mid + half));
                    p.ClosePath();
                    p.fillColor = fill;
                    p.Fill();
                    if (line <= 0) return;
                    p.strokeColor = Tone.Ink;
                    p.lineWidth = line;
                    p.Stroke();
                }
                Quad(4, w - 4, 5, Tone.Pale, 2);
                Quad(4, At(next.Tension), 5, Tone.Lime, 2);
                for (var lb = least; lb <= most; lb += 2) Quad(At(lb) - 0.8f, At(lb) + 0.8f, 3, Tone.Ink, 0);
                Quad(At(next.Tension) - 10, At(next.Tension) + 10, 14, Tone.Lime, 2.5f);
            };
            void To(float x)
            {
                var lb = Mathf.Clamp(Mathf.RoundToInt((x - 13) / (bar.layout.width - 26) * (most - least)) + least, least, most);
                if (lb == next.Tension) return;
                next.Tension = lb;
                Buzz.Tick(0.2f);
                App.Stage.Sound?.Pluck(Pitch, 1, 0.7f);
                App.Stage.Stringing(next);
                bar.MarkDirtyRepaint();
                fresh();
            }
            bar.RegisterCallback<PointerDownEvent>(e =>
            {
                e.StopPropagation();
                bar.CapturePointer(e.pointerId);
                To(e.localPosition.x);
            });
            bar.RegisterCallback<PointerMoveEvent>(e =>
            {
                if (bar.HasPointerCapture(e.pointerId)) To(e.localPosition.x);
            });
            bar.RegisterCallback<PointerUpEvent>(e => bar.ReleasePointer(e.pointerId));
            return bar;
        }

        // ———— 上机器

        void Machine()
        {
            var bench = App.Stage.Bench;
            pickingMode = PickingMode.Position;
            this.Pin(0, 0, 0, 0);
            var s = App.Safe;
            var card = new Slab(Tone.Cream, 2, 4) { Tilt = 0.05f }.Pad(22, 12);
            card.style.flexDirection = FlexDirection.Column;
            card.style.alignItems = Align.Stretch;
            card.pickingMode = PickingMode.Position;
            card.RegisterCallback<PointerDownEvent>(e => e.StopPropagation());
            var name = Say(StringRules.CordOf(next.String).Name) + " · " + Say("{n} lb", ("n", next.Tension));
            if (step == Step.Pull) Pull(bench, card);
            else
            {
                var done = new Slab(Tone.Lime, 2, 3).Size(null, 46).Pad(24, 0).With(Ui.Word(Say("Done"), 18)).Press(() => App.Go(new Locker(App, 1)));
                card.With(Ui.Row(Ui.Column(Ui.Word(name, Ui.Fit(name, 20, 205)), Ui.Text(Say("Tap the strings to hear them"), 13, Tone.Soft)).Grow(), done.Gap(12)));
                var last = -1;
                void Strum(Vector2 at)
                {
                    var i = bench.Touch(App.Ray(at));
                    if (i == last) return;
                    // 划得快，中间跳过的那几根也响一下
                    if (i >= 0 && last >= 0 && Math.Abs(i - last) < 5) for (var k = last; k != i;) Sing(k += Math.Sign(i - last));
                    else if (i >= 0) Sing(i);
                    last = i;
                }
                RegisterCallback<PointerDownEvent>(e =>
                {
                    last = -1;
                    this.CapturePointer(e.pointerId);
                    Strum(e.position);
                });
                RegisterCallback<PointerMoveEvent>(e =>
                {
                    if (this.HasPointerCapture(e.pointerId)) Strum(e.position);
                });
                RegisterCallback<PointerUpEvent>(e => this.ReleasePointer(e.pointerId));
            }
            float side = Mathf.Max(14, Lying ? s.xMin : 0), low = Mathf.Max(18, App.Size.y - s.yMax + 8);
            if (Lying) Add(card.Size(Mathf.Min(372, App.Size.x * 0.45f)).Pin(right: Mathf.Max(18, App.Size.x - s.xMax), bottom: low));
            else Add(card.Pin(side, null, side + 4, low));
            Cover = Lying ? new Vector2(0.34f, 0) : new Vector2(0, 0.16f);
        }

        void Sing(int i)
        {
            Buzz.Tick(0.15f);
            App.Stage.Sound?.Pluck(Pitch, App.Stage.Bench.Pluck(i));
        }

        void Pull(Badie.Scene.Bench bench, VisualElement card)
        {
            var word = Ui.Text(Say("Press and hold to string"), 19, null, true);
            var skip = new Slab(Tone.White, 2).Size(null, 40).Pad(18, 0).With(Ui.Word(Say("Skip"), 15)).Press(bench.Finish);
            // 一根一格：竖线、横线中间留条缝
            var bar = new Sketch(0, 14, _ => { });
            bar.style.width = StyleKeyword.Auto;
            bar.generateVisualContent += c =>
            {
                var p = c.painter2D;
                const float split = 7;
                var (w, h) = ((bar.layout.width - split) / StringRules.Pulls, bar.layout.height);
                for (var i = 0; i < StringRules.Pulls; i++)
                {
                    var x = i * w + (i >= StringRules.Mains ? split : 0);
                    p.BeginPath();
                    p.MoveTo(new Vector2(x + 2, 0));
                    p.LineTo(new Vector2(x + w, 0));
                    p.LineTo(new Vector2(x + w - 2, h));
                    p.LineTo(new Vector2(x, h));
                    p.ClosePath();
                    p.fillColor = i < bench.Pulled ? Tone.Ink : Tone.Pale;
                    p.Fill();
                }
            };
            card.With(Ui.Row(word.Grow(), skip.Gap(10)), bar.Gap(top: 10));
            var touched = false;
            void Hold(bool on)
            {
                if (on && !touched)
                {
                    touched = true;
                    word.text = Say(bench.Pulled >= StringRules.Mains ? "Crosses" : "Mains");
                }
                bench.Hold(on);
            }
            bench.OnPull = (n, length) =>
            {
                App.Stage.Sound?.Zip(Pitch * (n < StringRules.Mains ? 1 : 1.12), length);
                Buzz.Tick(0.3f);
                bar.MarkDirtyRepaint();
            };
            bench.OnTurn = () =>
            {
                App.Stage.Sound?.Whoosh();
                if (touched) word.text = Say("Crosses");
            };
            bench.OnDone = Finish;
            RegisterCallback<PointerDownEvent>(e =>
            {
                this.CapturePointer(e.pointerId);
                Hold(true);
            });
            RegisterCallback<PointerUpEvent>(e =>
            {
                this.ReleasePointer(e.pointerId);
                Hold(false);
            });
            RegisterCallback<PointerCaptureOutEvent>(_ => Hold(false));
        }

        void Finish()
        {
            (Save.Outfit.String, Save.Outfit.Tension) = (next.String, next.Tension);
            Save.Keep();
            // 手里那支也换上新的线
            App.Stage.Wear(Save.Outfit);
            Buzz.Point(true);
            var page = new Strings(App, Step.Done, next);
            App.Go(page);
            // 从左到右扫一下，听听穿得怎么样
            for (var i = 0; i < 11; i++)
            {
                var k = i * 2;
                page.schedule.Execute(() => page.Sing(k)).StartingIn(260 + i * 42);
            }
        }

        // ———— 小图

        /// <summary>一卷线：线越细，卷得越密</summary>
        public static VisualElement Reel(Cord x, float size)
        {
            var n = x.Gauge < 0.65 ? 6 : x.Gauge < 0.69 ? 5 : x.Gauge < 0.71 ? 4 : 3;
            return new Sketch(size, size, p =>
            {
                var k = size / 48;
                Ink.Draw(p, "M12 10h24v28H12z", default, k, Tone.Of(x.Color), Tone.Ink, 2.4f);
                for (var i = 0; i < n; i++) Ink.Draw(p, "M12 0l24-2.4", new Vector2(0, 10 + (i + 1) * 28f / (n + 1)) * k, k, null, Tone.Ink, 1.3f);
                foreach (var y in new[] { 5, 36.5f }) Ink.Draw(p, "M11 0H37C39 0 40 1.5 40 3.2S39 6.5 37 6.5H11C9 6.5 8 5 8 3.2S9 0 11 0Z", new Vector2(0, y) * k, k, Color.white, Tone.Ink, 2.4f);
                Ink.Draw(p, "M36 31c5 .5 7-2 6.5-6", default, k, null, Tone.Ink, 2.4f);
            });
        }

        /// <summary>拍面和甜区。虚线是现在穿着的那副</summary>
        sealed class Face : VisualElement
        {
            public Face(Func<double> size_, double was, Color cord, float w)
            {
                pickingMode = PickingMode.Ignore;
                var k = w / 72;
                this.Size(w, 88 * k);
                style.flexShrink = 0;
                generateVisualContent += c =>
                {
                    var p = c.painter2D;
                    var size = size_();
                    void Oval(float cy, float rx, float ry, Color? fill, Color? line, float width, bool dashed = false)
                    {
                        const int n = 48;
                        void Path()
                        {
                            p.BeginPath();
                            for (var i = 0; i < n; i++)
                            {
                                var a = i * 2 * Mathf.PI / n;
                                var v = new Vector2(36 + Mathf.Cos(a) * rx, cy + Mathf.Sin(a) * ry) * k;
                                if (i == 0) p.MoveTo(v);
                                else p.LineTo(v);
                            }
                            p.ClosePath();
                        }
                        if (fill is { } f)
                        {
                            Path();
                            p.fillColor = f;
                            p.Fill();
                        }
                        if (line is not { } l) return;
                        p.strokeColor = l;
                        p.lineWidth = width * k;
                        p.lineCap = LineCap.Butt;
                        if (!dashed)
                        {
                            Path();
                            p.Stroke();
                            return;
                        }
                        for (var i = 0; i < n; i += 3)
                        {
                            float a = i * 2 * Mathf.PI / n, b = (i + 1.6f) * 2 * Mathf.PI / n;
                            p.BeginPath();
                            p.MoveTo(new Vector2(36 + Mathf.Cos(a) * rx, cy + Mathf.Sin(a) * ry) * k);
                            p.LineTo(new Vector2(36 + Mathf.Cos(b) * rx, cy + Mathf.Sin(b) * ry) * k);
                            p.Stroke();
                        }
                    }
                    Oval(43, 31, 39, Tone.Of("#1f9d76"), Tone.Ink, 6.5f);
                    p.strokeColor = cord;
                    p.lineWidth = 1.1f * k;
                    void Line(float x0, float y0, float x1, float y1)
                    {
                        p.BeginPath();
                        p.MoveTo(new Vector2(x0, y0) * k);
                        p.LineTo(new Vector2(x1, y1) * k);
                        p.Stroke();
                    }
                    for (var i = -4; i <= 4; i++)
                    {
                        var h = 36 * Mathf.Sqrt(1 - Mathf.Pow(i * 6.4f / 29, 2));
                        Line(36 + i * 6.4f, 43 - h, 36 + i * 6.4f, 43 + h);
                    }
                    for (var i = -5; i <= 5; i++)
                    {
                        var h = 28.5f * Mathf.Sqrt(1 - Mathf.Pow(i * 6.4f / 37, 2));
                        Line(36 - h, 43 + i * 6.4f, 36 + h, 43 + i * 6.4f);
                    }
                    var (now, old) = (Mathf.Sqrt((float)size), Mathf.Sqrt((float)was));
                    var lime = Tone.Lime;
                    lime.a = 0.78f;
                    Oval(41, 13.5f * now, 17 * now, lime, Tone.Ink, 2.4f);
                    if (Math.Abs(size - was) > 0.02) Oval(41, 13.5f * old, 17 * old, null, Tone.Ink, 1.6f, true);
                    Oval(43, 31, 39, null, Color.white, 2.2f);
                };
            }
        }
    }
}
