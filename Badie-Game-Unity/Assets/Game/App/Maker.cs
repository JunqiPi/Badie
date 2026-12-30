using System;
using System.Collections.Generic;
using Badie.Rules;
using Badie.Scene;
using UnityEngine;
using UnityEngine.UIElements;
using static Badie.App.T;

namespace Badie.App
{
    /// <summary>捏人：脸、头发、衣服、身体四页（原来的画风没有衣服那页）。改的是三维里那个人，马上看得到。第一次打球先到这里，已经随便配好一个</summary>
    public sealed partial class Maker : Act
    {
        static readonly (string Name, Detail See)[] tabs = Style.Pop
            ? new[] { ("Face", Detail.Face), ("Hair", Detail.Hair), ("Body", Detail.Player) }
            : new[] { ("Face", Detail.Face), ("Hair", Detail.Hair), ("Body", Detail.Player) };
        static readonly (string Name, int At)[] shapes = { ("Eyes", 3), ("Eyebrows", 4), ("Mouth", 5), ("Accessories", 6) };

        Features face;
        int tab;
        readonly VisualElement body = new();
        /// <summary>改了一样东西以后，每个按钮自己看看该不该亮</summary>
        readonly List<Action> syncs = new();
        readonly List<Slab> heads = new();
        readonly System.Random luck = new();

        /// <summary>fresh：第一次来，先随便配一个；done：做完去哪</summary>
        public Maker(App app, bool fresh, string say, Action done, Features? made = null, int at = 0) : base(app, made == null)
        {
            // 转了方向：挑好的不动，停在原来那一栏
            Again = () => new Maker(app, fresh, say, done, face, tab);
            face = made ?? (fresh ? FeaturesRules.Shuffle(luck.NextDouble) : FeaturesRules.Unpack(Save.Outfit.Face));
            var preview = new VisualElement();
            All.Add(preview.Pin(0, 0).Size(app.Fancy ? W * 0.47f : Lying ? W * 0.48f : W, app.Fancy || Lying ? H : H * 0.47f));
            PreviewControls(preview);
            if (app.Fancy)
            {
                Studio(fresh, say, done, at);
                return;
            }
            Add(Round("chevronLeft", () => Leave(() => app.Go(fresh ? new Home(app) : new Locker(app, 0)))).Pin(0, 0));
            var dice = new Slab(Tone.White, 2, 3).Size(null, 44).Pad(16, 0).With(new Icon("dice", 20).Gap(right: 6), Ui.Word(Say("Randomize"), 16)).Press(Roll);
            Add(Lying ? dice.Pin(62, 0) : dice.Pin(right: 4, top: 0));

            var row = Ui.Row().Gap(bottom: -2);
            var size = Ui.Even(Array.ConvertAll(tabs, x => Say(x.Name)), 16, Lying ? Mathf.Min(420, app.Size.x * 0.5f) : app.Size.x - 28);
            for (var i = 0; i < tabs.Length; i++)
            {
                var to = i;
                var t = new Slab(Tone.White, 2).Size(null, 40).Tab().Gap(i == 0 ? 0 : -3).With(Ui.Word(Say(tabs[i].Name), size)).Press(() => Turn(to));
                heads.Add(t);
                row.Add(t);
            }
            body.style.backgroundColor = Tone.Cream;
            body.style.borderTopWidth = body.style.borderBottomWidth = body.style.borderLeftWidth = body.style.borderRightWidth = 2;
            body.style.borderTopColor = body.style.borderBottomColor = body.style.borderLeftColor = body.style.borderRightColor = Tone.Ink;
            body.Size(null, Lying ? Mathf.Min(236, app.Size.y - 150) : Mathf.Min(312, app.Size.y * 0.4f));
            var sheet = Ui.Column(row, body, Main(say, "", () => Leave(done), 22).Size(null, Lying ? 50 : 60).Gap(top: 10, right: 5, bottom: 5));
            if (Lying) Add(sheet.Size(Mathf.Min(420, app.Size.x * 0.5f)).Pin(right: 0, bottom: 0));
            else Add(sheet.Pin(0, null, 0, 0));
            Cover = Lying ? new Vector2(0.5f, 0) : new Vector2(0, 0.46f);
            Set(face);
            Turn(at);
        }

        void Leave(Action next)
        {
            Save.Keep();
            next();
        }
        void Roll() => Set(tabs[tab].Name switch
        {
            // 在哪一页就只换哪一页的，别的页挑好的不动
            "Face" => Only(FeaturesRules.Shuffle(luck.NextDouble)),
            "Hair" => FeaturesRules.ShuffleHair(face, luck.NextDouble),
            _ => FeaturesRules.ShuffleBody(face, luck.NextDouble),
        });

        Features Only(in Features f)
        {
            var next = face;
            (next.Skin, next.Eyes, next.Brows, next.Mouth, next.Extra) = (f.Skin, f.Eyes, f.Brows, f.Mouth, f.Extra);
            return next;
        }

        Features Put(int at, int to)
        {
            var f = face;
            f[at] = to;
            return f;
        }

        void Set(in Features f)
        {
            face = f;
            (Save.Outfit.Player, Save.Outfit.Face) = ("you", FeaturesRules.Pack(f));
            App.Stage.Wear(Save.Outfit);
            foreach (var s in syncs) s();
        }
        void See(Detail d) => App.Stage.FocusOn(d);

        void PreviewControls(VisualElement area)
        {
            var touches = new Dictionary<int, Vector2>();
            float Span()
            {
                using var it = touches.Values.GetEnumerator();
                it.MoveNext();
                var a = it.Current;
                it.MoveNext();
                return Mathf.Max(12, Vector2.Distance(a, it.Current));
            }
            area.RegisterCallback<PointerDownEvent>(e =>
            {
                if (touches.Count >= 2 || e.button != 0) return;
                touches[e.pointerId] = e.position;
                area.CapturePointer(e.pointerId);
            });
            area.RegisterCallback<PointerMoveEvent>(e =>
            {
                if (!touches.TryGetValue(e.pointerId, out var old)) return;
                var two = touches.Count == 2;
                var span = two ? Span() : 1;
                touches[e.pointerId] = e.position;
                if (two) App.Stage.AdjustPreview(0, Span() / span);
                else App.Stage.AdjustPreview((old.x - e.position.x) * Mathf.PI / Mathf.Max(1, area.layout.width), 1);
            });
            void Up(int id)
            {
                if (touches.Remove(id) && area.HasPointerCapture(id)) area.ReleasePointer(id);
            }
            area.RegisterCallback<PointerUpEvent>(e => Up(e.pointerId));
            area.RegisterCallback<PointerCancelEvent>(e => Up(e.pointerId));
            area.RegisterCallback<PointerCaptureOutEvent>(e => touches.Remove(e.pointerId));
            area.RegisterCallback<WheelEvent>(e => App.Stage.AdjustPreview(0, Mathf.Exp(-0.05f * e.delta.y)));
        }

        void Turn(int to)
        {
            tab = to;
            Tabs();
            for (var i = 0; i < heads.Count; i++)
            {
                heads[i].Fill = i == to ? Tone.Ink : Tone.White;
                ((Label)heads[i][0]).style.color = i == to ? Tone.Lime : Tone.Ink;
            }
            See(tabs[to].See);
            Fill(tabs[to].Name switch { "Face" => Faces(), "Hair" => Hairs(), _ => Bodies() });
        }
        void Fill(VisualElement e)
        {
            syncs.RemoveAll(_ => true);
            body.Clear();
            pending.ForEach(syncs.Add);
            pending.Clear();
            var roll = Ui.Scroll(ScrollViewMode.Vertical);
            roll.style.flexGrow = 1;
            roll.contentContainer.Pad(12, 12);
            roll.Add(e);
            body.Add(roll);
            foreach (var s in syncs) s();
        }
        /// <summary>正在搭的这一页的</summary>
        readonly List<Action> pending = new();
        void Sync(Action a) => pending.Add(a);

        /// <summary>直接写在底上的字：墨底上是奶白的</summary>
        Color Say_ => App.Fancy ? Hue.Cream : Tone.Ink;
        Label Small(string text) => Ui.Word(text, 13, App.Fancy ? Hue.Cream : Tone.Soft);

        /// <summary>一排颜色</summary>
        VisualElement Swatches(IReadOnlyList<string> list, Func<int> now, Action<int> pick, int columns, bool none = false)
        {
            var grid = Ui.Row();
            grid.style.flexWrap = Wrap.Wrap;
            for (var i = none ? -1 : 0; i < list.Count; i++)
            {
                var k = i;
                var dot = new Slab(i < 0 ? Tone.White : Tone.Of(list[i]), 2).Size(null, 34).Grow().Gap(1, 2, 1, 2).With(i < 0 ? new Icon("x", 14) : null).Press(() => pick(k));
                var cell = new VisualElement { pickingMode = PickingMode.Ignore }.With(dot);
                cell.style.width = Length.Percent(100f / columns);
                dot.style.flexGrow = 0;
                dot.style.flexBasis = StyleKeyword.Auto;
                Sync(() =>
                {
                    var on = now() == k;
                    dot.Border = on ? 4 : 1.5f;
                    dot.style.scale = new Scale(on ? new Vector2(1.04f, 1.1f) : new Vector2(0.92f, 0.86f));
                    dot.MarkDirtyRepaint();
                });
                grid.Add(cell);
            }
            return grid;
        }

        // ———— 脸

        VisualElement Faces()
        {
            var page = Ui.Column(Swatches(FeaturesRules.Skins, () => face.Skin, i => Set(Put(0, i)), 8).Gap(bottom: 8));
            foreach (var (name, at) in shapes)
            {
                var n = FeaturesRules.Choices[at];
                void By(int by) => Set(Put(at, (face[at] + by + n) % n));
                var dots = new Sketch(n * 11 + 10, 7, p =>
                {
                    var x = 0f;
                    for (var i = 0; i < n; i++)
                    {
                        var w = i == face[at] ? 16 : 6;
                        p.BeginPath();
                        p.MoveTo(new Vector2(x + 1.5f, 0));
                        p.LineTo(new Vector2(x + w, 0));
                        p.LineTo(new Vector2(x + w - 1.5f, 6));
                        p.LineTo(new Vector2(x, 6));
                        p.ClosePath();
                        p.fillColor = i == face[at] ? (App.Fancy ? Hue.Yellow : Tone.Ink) : Tone.Of(App.Fancy ? "#6a6355" : "#cfc7b6");
                        p.Fill();
                        x += w + 5;
                    }
                });
                Sync(dots.MarkDirtyRepaint);
                var mid = Ui.Column(Ui.Word(Say(name), 16, Say_), dots.Gap(top: 4)).Grow();
                mid.style.alignItems = Align.Center;
                page.Add(Ui.Row(new Slab(Tone.White, 2).Size(56, 46).With(new Icon("chevronLeft", 18)).Press(() => By(-1)), mid, new Slab(Tone.Lime, 2).Size(56, 46).With(new Icon("chevronRight", 18)).Press(() => By(1))).Gap(top: 5));
            }
            if (Style.Pop) page.Add(Switch("Long lashes", () => face.Lash == 1, on =>
            {
                var next = face;
                next.Lash = on ? 1 : 0;
                Set(next);
            }));
            return page;
        }

        // ———— 头发

        VisualElement Hairs()
        {
            var page = Ui.Column();
            page.Add(Small(Say("Bangs")));
            page.Add(Styles("fronts", FeaturesRules.FrontsShown, () => FeaturesRules.HairsOf(face).Front, i =>
            {
                Set(FeaturesRules.WithFront(face, i));
                See(Detail.Hair);
            }));
            page.Add(Small(Say("Back hair")).Gap(top: 8));
            page.Add(Styles("backs", FeaturesRules.BacksShown, () => FeaturesRules.HairsOf(face).Back, i =>
            {
                Set(FeaturesRules.WithBack(face, i));
                See(Detail.Back);
            }));
            page.Add(Small(Say("Hair color")).Gap(top: 8));
            page.Add(Swatches(new ArraySegment<string>(FeaturesRules.Hairs, 0, FeaturesRules.HairsShown), () => face.Hair, i => Set(Put(1, i)), Mathf.Max(9, FeaturesRules.HairsShown)));

            // 0 不染；1… 挑几束；再往后染发梢，颜色一样排
            var count = FeaturesRules.Dyes.Length;
            var ends = face.Streak > count;
            int Dye() => face.Streak == 0 ? -1 : (face.Streak - 1) % count;
            void Paint(int i)
            {
                var next = face;
                next.Streak = i < 0 ? 0 : 1 + i + (ends ? count : 0);
                Set(next);
            }
            Slab Way(string name, bool to)
            {
                var b = new Slab(Tone.White, 2).Size(null, 32).Pad(16, 0).Gap(left: -2).With(Ui.Word(Say(name), 14)).Press(() =>
                {
                    ends = to;
                    Paint(Dye());
                });
                Sync(() =>
                {
                    b.Fill = ends == to ? Tone.Ink : Tone.White;
                    ((Label)b[0]).style.color = ends == to ? Tone.Lime : Tone.Ink;
                });
                return b;
            }
            page.Add(Ui.Row(Small(Say("Dye")).Grow(), Way("Hair highlights", false), Way("Hair tips", true)).Gap(top: 10, bottom: 2));
            page.Add(Swatches(FeaturesRules.Dyes, Dye, Paint, 6, true));

            if (!Style.Pop) page.Add(Switch("Headband", () => FeaturesRules.Banded(face), on =>
            {
                Set(FeaturesRules.WithBand(face, on));
                See(Detail.Hair);
            }));
            return page;
        }

        /// <summary>开关：一行字，右边一个钮</summary>
        VisualElement Switch(string name, Func<bool> now, Action<bool> turn)
        {
            var b = new Slab(Tone.Pale, 2).Size(60, 30).With(Ui.Word("", 14)).Press(() => turn(!now()));
            Sync(() =>
            {
                b.Fill = now() ? Tone.Lime : Tone.Pale;
                ((Label)b[0]).text = now() ? Say("On") : Say("Off");
            });
            return Ui.Row(Ui.Word(Say(name), 16, Say_).Grow(), b).Gap(top: 10);
        }

        /// <summary>一格一款的小图，横着滑</summary>
        VisualElement Styles(string sheet, int count, Func<int> now, Action<int> pick)
        {
            var size = App.Fancy ? 114 * K : 68;
            var art = Resources.Load<Texture2D>((Style.Pop ? "art/pop-" : "art/hair-") + sheet);
            var row = Ui.Scroll(ScrollViewMode.Horizontal).Size(null, size + (App.Fancy ? 14 : 8)).Gap(-12, 3, -12);
            row.contentContainer.Pad(12, App.Fancy ? 6 : 0);
            for (var i = 0; i < count; i++)
            {
                var k = i;
                var cell = App.Fancy ? Snip(size, i, () => now() == k).Gap(right: 14 * K).Press(() => pick(k)) : new Slab(Tone.White, 2).Size(size + 8, size).Gap(right: -3).Press(() => pick(k));
                // 八列一张的大图里切一格
                var pic = new VisualElement { pickingMode = PickingMode.Ignore }.Size(size - 6, size - 6);
                pic.style.overflow = Overflow.Hidden;
                var all = new VisualElement { pickingMode = PickingMode.Ignore }.Pin(-(i % 8) * (size - 6), -(i / 8) * (size - 6)).Size((size - 6) * 8, (size - 6) * art.height / 128f);
                all.style.backgroundImage = art;
                pic.Add(all);
                cell.Add(pic);
                if (!App.Fancy) Sync(() => cell.Fill = now() == k ? Tone.Lime : Tone.White);
                row.Add(cell);
            }
            row.schedule.Execute(() => row.scrollOffset = new Vector2(Mathf.Max(0, now() * (size + (App.Fancy ? 14 * K : 5)) - 120), 0));
            return row;
        }

        // ———— 身体

        VisualElement Bodies()
        {
            var page = Ui.Column();
            var grid = Ui.Row();
            grid.style.flexWrap = Wrap.Wrap;
            foreach (var build in FeaturesRules.Builds)
            {
                var b = new Slab(Tone.White, 2).Size(null, 44).With(Ui.Word(Say(build.Name), Ui.Fit(Say(build.Name), 16, ((Lying ? Mathf.Min(420, App.Size.x * 0.5f) : App.Size.x - 28) - 28) / FeaturesRules.Builds.Length - 26))).Press(() =>
                {
                    Set(FeaturesRules.WithBuild(face, build));
                    See(Detail.Player);
                });
                var cell = new VisualElement { pickingMode = PickingMode.Ignore }.With(b);
                cell.style.width = Length.Percent(33.33f);
                cell.Pad(0, 2);
                Sync(() => b.Fill = FeaturesRules.Pack(FeaturesRules.WithBuild(face, build)) == FeaturesRules.Pack(face) ? Tone.Lime : Tone.White);
                grid.Add(cell);
            }
            page.Add(grid);
            // 细调：四组滑杆，拖到哪组镜头就看哪儿
            foreach (var group in FeaturesRules.BodyGroups)
            {
                page.Add(Small(Say(group.Name)).Gap(top: 12, bottom: 2));
                var see = (Detail)Enum.Parse(typeof(Detail), group.View, true);
                foreach (var (part, name) in group.Sliders) page.Add(Slide(part, name, see));
            }
            return page;
        }

        /// <summary>一根滑杆，中间是标准身材；连点两下回到中间</summary>
        VisualElement Slide(BodyPart part, string name, Detail see)
        {
            const int max = FeaturesRules.BodyMax;
            var now = Ui.Word("", 14, App.Fancy ? Hue.Cream : Tone.Soft);
            now.style.width = 58;
            now.style.unityTextAlign = TextAnchor.MiddleRight;
            var bar = new VisualElement().Size(null, 36).Grow();
            bar.style.height = 36;
            bar.generateVisualContent += c =>
            {
                var p = c.painter2D;
                var w = bar.layout.width;
                var at = 12 + (w - 24) * face.Body[(int)part] / max;
                void Quad(float x0, float x1, float y0, float y1, Color fill, float line)
                {
                    var lean = (y1 - y0) * Slab.Slope;
                    p.BeginPath();
                    p.MoveTo(new Vector2(x0 + lean, y0));
                    p.LineTo(new Vector2(x1 + lean, y0));
                    p.LineTo(new Vector2(x1, y1));
                    p.LineTo(new Vector2(x0, y1));
                    p.ClosePath();
                    p.fillColor = fill;
                    p.Fill();
                    p.strokeColor = Tone.Ink;
                    p.lineWidth = line;
                    p.Stroke();
                }
                Quad(10, w - 12, 14, 22, Tone.Pale, 2);
                Quad(Mathf.Min(at, w / 2), Mathf.Max(at, w / 2), 14, 22, Tone.Lime, 2);
                Quad(w / 2 - 1, w / 2 + 1, 10, 26, Tone.Ink, 1);
                Quad(at - 9, at + 9, 6, 30, Tone.Lime, 2.5f);
            };
            Sync(() =>
            {
                var v = face.Body[(int)part];
                now.text = part == BodyPart.Height ? Say("{n} cm", ("n", (int)Math.Round(FeaturesRules.Tall(v) * 100))) : v == max / 2 ? "" : v > max / 2 ? "+" + (v - max / 2) : "−" + (max / 2 - v);
                bar.MarkDirtyRepaint();
            });
            float pressed = -9;
            void To(float x)
            {
                var v = Mathf.Clamp(Mathf.RoundToInt((x - 12) / (bar.layout.width - 24) * max), 0, max);
                if (v == face.Body[(int)part]) return;
                Buzz.Tick(v == max / 2 ? 0.5f : 0.2f);
                Set(face.With(part, v));
            }
            bar.RegisterCallback<PointerDownEvent>(e =>
            {
                See(see);
                // 抓着滑杆的时候，外面那一栏不跟着滚
                bar.CapturePointer(e.pointerId);
                e.StopPropagation();
                if (App.Now - pressed < 0.35f) To(bar.layout.width / 2);
                else To(e.localPosition.x);
                pressed = App.Now;
            });
            bar.RegisterCallback<PointerMoveEvent>(e =>
            {
                if (bar.HasPointerCapture(e.pointerId)) To(e.localPosition.x);
            });
            bar.RegisterCallback<PointerUpEvent>(e => bar.ReleasePointer(e.pointerId));
            var word = Ui.Word(Say(name), Ui.Fit(Say(name), 14, 88), Say_);
            word.style.width = 96;
            word.style.overflow = Overflow.Hidden;
            word.style.textOverflow = TextOverflow.Ellipsis;
            return Ui.Row(word, bar, now);
        }
    }
}
