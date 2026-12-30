using System;
using System.Collections.Generic;
using Badie.Rules;
using UnityEngine;
using UnityEngine.UIElements;
using static Badie.App.T;

namespace Badie.App
{
    /// <summary>一整页。换页时左边、右边、下面的东西各自滑进来</summary>
    public abstract class Page : VisualElement
    {
        protected readonly App App;
        protected Save Save => App.Save;
        /// <summary>手机横着拿</summary>
        protected bool Lying => App.Lying;
        /// <summary>画面被盖住多少（右边几成、下面几成）：三维里的人往空的那边让</summary>
        public Vector2 Cover;
        /// <summary>退一层：安卓的返回键。和页上“返回”那个按钮做同一件事；空的 = 已经是最外面一层</summary>
        public Action Up { get; protected set; }
        protected Page(App app)
        {
            App = app;
            pickingMode = PickingMode.Ignore;
            var s = app.Safe;
            const float edge = 14;
            this.Pin(Mathf.Max(edge, s.xMin), Mathf.Max(edge, s.yMin), Mathf.Max(edge, app.Size.x - s.xMax), Mathf.Max(edge, app.Size.y - s.yMax));
        }
        protected static Label White(string text, float size) => Ui.Word(text, size, Color.white);
        protected Slab Round(string icon, Action on)
        {
            if (icon == "chevronLeft") Up = on;
            // 新界面：返回是一支奶白的箭头，走的时候斜片扫过
            if (App.Fancy && icon == "chevronLeft") return Flair.Link(Flair.Sign("back", 36), () => App.Sweep(on), 4).Says(Badie.Scene.Sfx.Back);
            return new Slab(Tone.White, 2, 3).Size(50, 44).With(new Icon(icon, 20)).Press(on);
        }
        /// <summary>页头的名字：新界面是剪报字</summary>
        protected VisualElement Named(string text, float size, float room) => App.Fancy ? new Rip(text, Rip.Fit(text, Mathf.Min(size, 32), room), null, true, 5) : new Big(Ui.Fit(text, size, room), Color.white) { Text = text };
        /// <summary>有多少点数</summary>
        protected Slab Purse() => App.Fancy ? Flair.Link(Ui.Row(Flair.Coin(26), new Big(20, Hue.Cream, 0.09f) { Text = Count(Save.Points) }.Gap(7)), () => { }, 6) : new Slab(Tone.Butter, 2, 3).Pad(16, 0).Size(null, 44).With(new Icon("coins", 20).Gap(right: 6), Ui.Word(Count(Save.Points), 19));
        public static string Count(int n) => n.ToString("#,0", System.Globalization.CultureInfo.InvariantCulture);
        /// <summary>最重要的那个按钮：一页只有一个</summary>
        protected static Slab Main(string text, string icon, Action on, float size = 26) => new Slab(global::Badie.App.App.One.Fancy ? Hue.Yellow : Tone.Lime, 3, 6).Size(null, 70).Pad(26, 0).With(icon == "" ? null : new Icon(icon, size * 0.9f).Gap(right: 10), Ui.Word(text, size)).Press(on);
        protected static Slab Plain(string text, Action on, float size = 17) => new Slab(Tone.White, 2, 4).Size(null, 48).Pad(18, 0).With(Ui.Word(text, size)).Press(on);
        /// <summary>两个并排的按钮：字长的语言自己缩到放得下</summary>
        protected Slab Half(string text, Action on) => Plain(text, on, Ui.Fit(text, 17, (Mathf.Min(App.Size.x, Lying ? 400 : 480) - 80) / 2 - 52));
        /// <summary>打完球的一个数：最快杀球、最长回合。破了自己的纪录就亮起来，带一颗星。room 是整块多宽</summary>
        protected Slab Stat(string label, string value, bool record, float room)
        {
            room -= 32;
            return new Slab(record ? Tone.Butter : Tone.Cream, 2, 0).Size(null, Lying ? 54 : 58).Pad(16, 0).Grow().Gap(right: 2).With(
                Ui.Column(Ui.Row(record ? new Icon("star", 13).Gap(right: 4) : null, Ui.Word(label, Ui.Fit(label, 13, room - (record ? 17 : 0)), Tone.Soft)), Ui.Word(value, Ui.Fit(value, 19, room))).Grow());
        }
        protected static string Place(Rival r) => r.Level > 9 ? Say("World Tour") : Say("Level {n}", ("n", r.Level)) + " · " + Say(r.City);
    }

    /// <summary>打开就是这一页：自己的人站在中间，下面是下一个对手和一个大按钮</summary>
    public sealed partial class Home : Act
    {
        public Home(App app, bool live = true) : base(app, live)
        {
            Again = () => new Home(app, false);
            if (app.Fancy)
            {
                Lobby();
                return;
            }
            var gear = Round("gear", () => app.Go(new Options(app, false)));
            var purse = Purse().Press(() =>
            {
                if (Shop.Open) Shop.Go(app, () => app.Go(new Home(app)));
                else app.Go(new Locker(app, 0));
            });
            Add(gear.Pin(0, 0));
            Add(purse.Pin(right: 4, top: 0));
            gear.Slide(-40, 0);
            purse.Slide(40, 0);

            // 自己：名字和总评，去更衣室、去训练
            static Slab Door(string text, Action on) => new Slab(Tone.White, 2, 3).Pad(15, 3).Gap(4).With(Ui.Word(text, 17), new Icon("chevronRight", 14).Gap(5)).Press(on);
            var overall = (int)RatingsRules.Overall(RosterRules.RatingsOf(Save.Outfit, Save.Trained));
            var name = new Big(Lying ? 40 : 46, Color.white) { Text = Bout.MyName(Save.Outfit) };
            var rate = new Slab(Tone.Lime, 2, 3).Pad(14, 3).With(Ui.Word(Say("Overall {n}", ("n", overall)), 17));
            var doors = new[]
            {
#if !BADIE_CN
                Door(Say("Online"), () => app.Go(new Arena(app))),
#endif
                Door(Say("Locker"), () => app.Go(new Locker(app, 0))), Door(Say("Training"), app.Train), Door(Say("Tournament"), () => app.Go(new Cups(app))),
                Door(Say("Quests"), () => app.Go(new Quests(app))), Door(Say("Draw"), () => app.Go(new Draws(app))),
            };
            // 有能领的、有券：角上一个红点
            if (Dailies.Due.Any) doors[^2].Add(Token.Dot(16).Pin(null, -6, 2));
            if (Dailies.Book.tickets > 0) doors[^1].Add(Token.Dot(20, Dailies.Book.tickets).Pin(null, -8, 0));
            // 横着拿：分两行，别压着人的脚；字长的语言一行放不下，也分两行
            var me = Ui.Column(Ui.Row(name, rate.Gap(12)), Ui.Row(doors).Gap(top: 4, left: -4));
            me[1].style.flexWrap = Wrap.Wrap;
            if (Lying) me[1].style.maxWidth = app.Size.x * 0.3f;
            foreach (var e in me[1].Children()) e.style.marginBottom = 3;
            me.style.alignItems = Align.FlexStart;
            me.Slide(-60, 0, 0.36f, 0.05f);

            // 对手：左右换一个，点名字看全部
            var foe = app.Rival;
            Slab Turn(string icon, int by) => new Slab(Tone.White, 2, 0).Size(44, 58).With(new Icon(icon, 18)).Press(() =>
            {
                var i = Array.IndexOf(RosterRules.Opponents, foe) + by;
                app.Rival = RosterRules.Opponents[(i + RosterRules.Opponents.Length) % RosterRules.Opponents.Length];
                app.Go(new Home(app), false);
            });
            var text = Ui.Column(Ui.Word(Bout.NameOf(foe.Name), 21, Tone.Ink), Ui.Word(Place(foe), Ui.Fit(Place(foe), 14, (Lying ? Mathf.Min(380, app.Size.x * 0.44f) : app.Size.x - 34) - 82 - 28 - 58 - 26), Tone.Ink, false));
            var card = new Slab(Tone.Coral, 2, 0).Size(null, 58).Pad(14, 0).Grow().With(Pictures.Who(foe.Look, 42, foe.Level.ToString()).Gap(right: 8), text.Grow(), Save.Progress.Beaten.Contains(foe.Level) ? new Icon("check", 20) : null).Press(() => app.Go(new Ladder(app)));
            var row = Ui.Row(Turn("chevronLeft", -1), card.Gap(-3, 0, -3), Turn("chevronRight", 1));
            row.Slide(60, 0, 0.36f, 0.1f);
            var go = Main(Say("Start match"), "play", () =>
            {
                // 第一次打球：先捏一个自己
                if (Save.Outfit.Player == "you" && Save.Outfit.Face == "") app.Go(new Maker(app, true, Say("Start match"), app.Play));
                else app.Play();
            }, Ui.Fit(Say("Start match"), 26, (Lying ? Mathf.Min(380, app.Size.x * 0.44f) : app.Size.x - 34) - 108)).Gap(top: 10);
            go.Slide(0, 60, 0.36f, 0.15f);
            var bottom = Ui.Column(row, go);
            if (Lying)
            {
                Add(me.Pin(0, bottom: 6));
                Add(bottom.Size(Mathf.Min(380, app.Size.x * 0.44f)).Pin(right: 6, bottom: 6));
            }
            else Add(Ui.Column(me, bottom.Gap(top: 14)).Pin(0, null, 6, 6));
            Cover = Lying ? new Vector2(0.3f, 0) : new Vector2(0, 0.24f);
        }
    }

    /// <summary>十五个对手，一级一级往上</summary>
    public sealed class Ladder : Page
    {
        public Ladder(App app) : base(app)
        {
            // 名单后面压暗，人和观众不抢字
            var dim = new VisualElement { pickingMode = PickingMode.Ignore }.Pin(-200, -200, -200, -200);
            dim.Shade();
            if (!Lying) Add(dim);
            var title = Named(Say("Opponent"), 34, 260);
            Add(Round("chevronLeft", () => app.Go(new Home(app))).Pin(0, 0));
            Add(title.Pin(64, 0));
            var list = Ui.Scroll(ScrollViewMode.Vertical);
            var i = 0;
            foreach (var r in RosterRules.Opponents)
            {
                var (rival, on, beaten) = (r, r == app.Rival, Save.Progress.Beaten.Contains(r.Level));
                var line = Ui.Text(Say(r.Line), 13);
                line.style.whiteSpace = WhiteSpace.NoWrap;
                line.style.overflow = Overflow.Hidden;
                line.style.textOverflow = TextOverflow.Ellipsis;
                var row = new Slab(on ? Tone.Lime : Tone.Cream, 2, on ? 4 : 0).Size(null, 62).Pad(14, 0).Gap(0, 0, 6, on ? 10 : 6).With(
                    Pictures.Who(r.Look, 44, r.Level.ToString()).Gap(right: 10),
                    Ui.Column(Ui.Row(Ui.Word(Bout.NameOf(r.Name), 19), Ui.Word(r.Level > 9 ? Say("World Tour") : Say(r.City), 13, Tone.Soft, false).Gap(7, 3)), line).Grow(),
                    beaten ? new Icon("check", 20).Gap(8) : null).Press(() =>
                {
                    app.Rival = rival;
                    app.Go(new Home(app));
                });
                list.Add(row);
                if (i < 10) row.Slide(80 + i * 8, 0, 0.3f, i * 0.025f);
                i++;
            }
            list.Pin(0, 56, 0, 58);
            Add(list);
            // 打到几分
            var row2 = Ui.Row(White(Say("First to"), 17).Gap(right: 10));
            foreach (var n in ProgressRules.Targets)
                row2.Add(new Slab(Save.Target == n ? Tone.Lime : Tone.White, 2, 0).Size(64, 44).Gap(right: 2).With(Ui.Word(n.ToString(), 20)).Press(() =>
                {
                    Save.Target = n;
                    Save.Keep();
                    app.Go(new Ladder(app), false);
                }));
            Add(row2.Pin(0, bottom: 4));
            Cover = Lying ? new Vector2(0.5f, 0) : new Vector2(0, 0.6f);
            if (Lying) list.Pin(app.Size.x * 0.4f, 0, 0, 0);
            // 正选着的那一个滚到看得见的地方
            list.schedule.Execute(() => list.scrollOffset = new Vector2(0, Mathf.Max(0, (app.Rival.Level - 3) * 68)));
        }
    }

    /// <summary>更衣室：上面是穿着新东西的自己，下面挑。点一下就穿上看</summary>
    public sealed partial class Locker : Act
    {
        public Locker(App app, int shelf, Outfit trying = null, bool live = true, string piece = null) : base(app, live && trying == null)
        {
            Again = () => new Locker(app, shelf, trying, false, piece);
            if (app.Fancy)
            {
                Rack(shelf, trying, piece);
                return;
            }
            var s = Shelf.All[shelf];
            var look = trying ?? Shelf.Copy(Save.Outfit);
            var id = s.Worn(look);
            var have = Save.Has(s, id);
            Add(Round("chevronLeft", () => app.Go(new Home(app))).Pin(0, 0));
            var purse = Purse();
            // 能买的时候，点数旁边多个加号
            void Till(int short_) => Shop.Go(app, () => app.Go(new Locker(app, shelf, trying)), short_);
            if (Shop.Open) purse.With(new Icon("plus", 14).Gap(7)).Press(() => Till(0));
            Add(Lying ? purse.Pin(62, 0) : purse.Pin(right: 4, top: 0));

            var sheet = new VisualElement();
            // 五类
            var tabs = Ui.Row().Gap(bottom: -2);
            var tabSize = Ui.Even(Array.ConvertAll(Shelf.All, x => Say(x.Name)), 15, Lying ? Mathf.Min(420, app.Size.x * 0.5f) : app.Size.x - 28);
            for (var i = 0; i < Shelf.All.Length; i++)
            {
                var to = i;
                tabs.Add(new Slab(i == shelf ? Tone.Ink : Tone.White, 2).Size(null, 40).Tab().Gap(i == 0 ? 0 : -3).With(Ui.Word(Say(Shelf.All[i].Name), tabSize, i == shelf ? Tone.Lime : Tone.Ink)).Press(() => app.Go(new Locker(app, to), false)));
            }
            sheet.Add(tabs);
            var body = new VisualElement().Pad(12, Lying ? 8 : 12);
            body.style.backgroundColor = Tone.Cream;
            body.style.borderTopWidth = body.style.borderBottomWidth = body.style.borderLeftWidth = body.style.borderRightWidth = 2;
            body.style.borderTopColor = body.style.borderBottomColor = body.style.borderLeftColor = body.style.borderRightColor = Tone.Ink;
            sheet.Add(body);

            var row = Ui.Scroll(ScrollViewMode.Horizontal);
            row.Size(null, Lying ? 78 : 96).Gap(-12, 0, -12);
            row.contentContainer.Pad(12, 0);
            VisualElement chosen = null;
            for (var i = 0; i < s.Ids.Length; i++)
            {
                var x = s.Ids[i];
                var (on, own, worn) = (x == id, Save.Has(s, x), x == s.Worn(Save.Outfit));
                var under = worn ? Ui.Row(new Icon("check", 13)) : own ? Ui.Row() : Ui.Row(new Icon("lock", 10, Tone.Soft).Gap(right: 3), Ui.Word(Count(s.Price(x)), 12, Tone.Soft));
                var card = new Slab(on ? Tone.Lime : Tone.White, 2, on ? 3 : 0).Size(null, Lying ? 72 : 88).Pad(Lying ? 14 : 16, 0).Gap(right: 1).Press(() =>
                {
                    var next = Shelf.Copy(look);
                    s.Wear(next, x);
                    app.Try(next, s);
                    // 已经有的，点了就是穿上
                    if (Save.Has(s, x))
                    {
                        s.Wear(Save.Outfit, x);
                        Save.Keep();
                    }
                    app.Go(new Locker(app, shelf, next), false);
                });
                card.style.flexDirection = FlexDirection.Column;
                // 名字长的那张宽一点
                (card.style.minWidth, card.style.flexShrink) = (86, 0);
                if (on) chosen = card;
                card.With(Style.Pop && s.Key == "player" && x == "you" && Save.Outfit.Player == "you" && app.Stage.Selfie() is { } shot ? Pictures.Me(shot, Lying ? 32 : 40) : Pictures.Of(s, x, Lying ? 32 : 40), Ui.Word(s.Key == "player" ? Bout.NameOf(s.Title(x)) : Say(s.Title(x)), 13).Gap(top: Lying ? 0 : 2), under.Size(null, 15));
                row.Add(card);
            }
            body.Add(row);
            chosen?.RegisterCallback<GeometryChangedEvent>(e => row.scrollOffset = new Vector2(Mathf.Max(0, e.newRect.x - 132), 0));

            var training = s.Key == "player" && id == "you";
            var gear = s.Key is "racket" or "shoes";
            var now = gear ? Bonus(s.Key, id) : RosterRules.TrainedRatings(look.Player, Save.Trained);
            var line = s.Line(id);
            // 拍子底下：现在穿的线，点了去换
            VisualElement cords = null;
            if (s.Key == "racket")
            {
                var cord = StringRules.CordOf(Save.Outfit.String);
                cords = new Slab(Tone.White, 2, 3) { Tilt = 0.1f }.Size(null, Lying ? 42 : 52).Pad(14, 0).Gap(top: Lying ? 6 : 10, right: 4, bottom: 3).With(Strings.Reel(cord, Lying ? 28 : 34).Gap(right: 9),
                    Ui.Column(Ui.Word(Say(cord.Name) + " · " + Say("{n} lb", ("n", Save.Outfit.Tension)), 16), Lying ? null : Ui.Word(Say("Restring"), 12, Tone.Soft, false)).Grow(), new Icon("chevronRight", 16)).Press(() => app.Go(new Strings(app)));
            }
            var words = Ui.Column(Ui.Word(s.Key == "player" ? Bout.NameOf(s.Title(id)) : Say(s.Title(id)), 21), line == "" || training ? null : Ui.Text(Say(line), 13, Tone.Soft)).Grow();
            var edit = training ? new Slab(Tone.White, 2).Size(null, Lying ? 36 : 44).Pad(16, 0).With(new Icon("pencil", 16).Gap(right: 6), Ui.Word(Say("Edit look"), 15)).Press(() => app.Go(new Maker(app, false, Say("Done"), () => app.Go(new Locker(app, 0))))) : null;
            body.Add(Ui.Row(words, edit, s.Key == "win" || gear ? null : new Slab(Tone.Lime, 2).Size(62, Lying ? 36 : 44).Gap(8).With(Ui.Word(((int)RatingsRules.Overall(now)).ToString(), 23))).Gap(top: Lying ? 4 : 8));
            if (s.Key != "win") body.Add(training && !Save.Guest ? Train(app, shelf) : Bars(now, gear, ((Lying ? Mathf.Min(420, app.Size.x * 0.5f) : app.Size.x - 28) - 28) / 4 - 10));
            if (cords != null && have) body.Add(cords);
            // 没登录：点数先在手机上攒着，要花得有个账号
            if (Save.Guest && (!have || training))
            {
                var ask = training ? Say("Sign in to upgrade your player") : Say("Sign in to buy players and gear");
                body.Add(Main(ask, "", () => Account.Ask(app, () => { }), Ui.Fit(ask, 20, (Lying ? Mathf.Min(420, app.Size.x * 0.5f) : app.Size.x - 28) - 100)).Size(null, Lying ? 46 : 54).Gap(top: Lying ? 6 : 12, right: 5, bottom: 5));
            }
            else if (!have)
            {
                var need = s.Price(id) - Save.Points;
                Slab buy = null;
                buy = Main(need > 0 ? Shop.Open ? Say("Get {n} more points", ("n", Count(need))) : Say("{n} more points needed", ("n", Count(need))) : Say("Buy for {n} points", ("n", Count(s.Price(id)))), "", async () =>
                {
                    if (need > 0)
                    {
                        Till(need);
                        return;
                    }
                    buy.SetEnabled(false);
                    var wrong = await Sync.Buy(s.Key + ":" + id, s.Price(id));
                    if (wrong == "")
                    {
                        s.Wear(Save.Outfit, id);
                        Save.Keep();
                        app.Bought(s);
                    }
                    else app.Tell(wrong);
                    if (panel != null) app.Go(new Locker(app, shelf, wrong == "" ? null : look), false);
                }, 20).Size(null, Lying ? 46 : 54).Gap(top: Lying ? 6 : 12, right: 5, bottom: 5);
                buy.SetEnabled(need <= 0 || Shop.Open);
                body.Add(buy);
            }
            if (Lying) Add(sheet.Size(Mathf.Min(420, app.Size.x * 0.5f)).Pin(right: 0, bottom: 0));
            else Add(sheet.Pin(0, null, 0, 0));
            Cover = Lying ? new Vector2(0.5f, 0) : new Vector2(0, cords != null ? 0.48f : 0.44f);
        }

        /// <summary>七项能力。涨的部分是绿的，掉的是红的</summary>
        static Ratings Bonus(string key, string id) => key == "racket" ? KitRules.RacketOf(id).Add : KitRules.ShoesOf(id).Add;
        static string Signed(int n) => n.ToString("+0;-0;0");

        static VisualElement Bars(Ratings now, bool gear, float room)
        {
            var grid = Ui.Row().Gap(top: 8);
            grid.style.flexWrap = Wrap.Wrap;
            for (var i = 0; i < Ratings.Count; i++)
            {
                if (gear && now[i] == 0) continue;
                var value = (int)now[i];
                var up = value >= 0;
                var part = Mathf.Clamp01(Mathf.Abs(value) / (gear ? 18f : 100f));
                var bar = Bar(() => (0, part, up));
                var name = Say(WordsRules.RatingName[i]);
                // 名字自己占一行，条和数字在下一行：字长的语言也不用缩
                var cell = Ui.Column(Ui.Word(name, Ui.Fit(name, 12, room), Tone.Soft), Ui.Row(bar.Grow(), Ui.Word(gear ? Signed(value) : value.ToString(), 13).Gap(5)));
                cell.style.width = Length.Percent(24.6f);
                cell.Pad(4, 4);
                grid.Add(cell);
            }
            if (gear && grid.childCount == 0) grid.Add(Ui.Word(Say("No bonuses"), 14));
            return grid;
        }

        /// <summary>一条：黑的到 a，多出来到 b 的那一截，涨了是绿的、掉了是红的</summary>
        public static VisualElement Bar(Func<(float a, float b, bool up)> parts)
        {
            var bar = new Sketch(0, 9, _ => { });
            bar.style.width = StyleKeyword.Auto;
            bar.generateVisualContent += c =>
            {
                var p = c.painter2D;
                var (a, b, up) = parts();
                void Fill(float part, Color tone)
                {
                    var (w, h) = (bar.layout.width * Mathf.Clamp(part, 0.04f, 1), bar.layout.height);
                    p.BeginPath();
                    p.MoveTo(new Vector2(2, 0));
                    p.LineTo(new Vector2(w, 0));
                    p.LineTo(new Vector2(w - 2, h));
                    p.LineTo(new Vector2(0, h));
                    p.ClosePath();
                    p.fillColor = tone;
                    p.Fill();
                }
                Fill(1, Tone.Pale);
                if (a != b) Fill(b, up ? Tone.Mint : Tone.Pink);
                Fill(a, Tone.Ink);
            };
            return bar;
        }

        /// <summary>自己的人：每一项点一下，花点数加一点</summary>
        VisualElement Train(App app, int shelf)
        {
            var grid = Ui.Row().Gap(top: Lying ? 2 : 8);
            grid.style.flexWrap = Wrap.Wrap;
            var own = RosterRules.TrainedRatings("you", Save.Trained);
            for (var i = 0; i < Ratings.Count; i++)
            {
                var k = i;
                var cost = RatingsRules.TrainCost((int)own[i], 1);
                var full = own[i] >= RatingsRules.TrainMax;
                var plus = new Slab(Tone.Lime, 2).Size(58, Lying ? 30 : 36).With(full ? new Icon("check", 14) : Ui.Row(new Icon("coins", 11).Gap(right: 3), Ui.Word(cost.ToString(), 14))).Press(async () =>
                {
                    grid.SetEnabled(false);
                    var leapt = RatingsRules.JumpFrom;
                    var before = RosterRules.TrainedRatings("you", Save.Trained).Jump;
                    var wrong = await Sync.Train(k, cost);
                    if (wrong == "") app.Spent();
                    else app.Tell(wrong);
                    if (panel != null) app.Go(new Locker(app, shelf, null, false), false);
                    if (wrong != "") return;
                    // 弹跳练够了：告诉他怎么跳杀
                    if (before < leapt && before + 1 >= leapt) app.Tell(Say(WordsRules.Tips[2].Second));
                });
                plus.SetEnabled(!full && cost <= Save.Points);
                var ink = app.Fancy ? Hue.Cream : Tone.Ink;
                var (name, now) = (Ui.Word(Say(WordsRules.RatingName[i]), Ui.Fit(Say(WordsRules.RatingName[i]), app.Fancy ? 16 : 13, ((Lying ? Mathf.Min(420, app.Size.x * 0.5f) : app.Size.x - 28) - 28) / 2 - 66 - (Lying ? 38 : 0)), app.Fancy ? ink : Tone.Soft), Ui.Word(((int)own[i]).ToString(), 18, ink));
                // 横着拿时矮：名字和数字放一行
                var cell = Ui.Row(Lying ? Ui.Row(name.Grow(), now.Gap(right: 8)).Grow() : Ui.Column(name, now).Grow(), plus);
                cell.style.width = Length.Percent(49.6f);
                cell.Pad(4, Lying ? 2 : 3);
                grid.Add(cell);
            }
            return grid;
        }
    }

    /// <summary>打完：谁赢、几比几、挣了多少，然后一个大按钮接着打</summary>
    public sealed class Over : Page
    {
        public Over(App app, Bout bout, bool slide = true) : base(app)
        {
            var (won, foe, p) = (bout.Won, bout.Rival, Save.Progress);
            var (mine, theirs) = (bout.Match.Score(1), bout.Match.Score(-1));
            // 横着拿时一共只有 340 到 370 点高：谁赢了写在比分旁边，每样都矮一点
            var wide = Lying ? Mathf.Min(400, app.Size.x * 0.48f) : 0;
            var (box, gap) = Lying ? (new Vector2(78, 60), 8) : (new Vector2(92, 74), 12);
            var says = won ? Say("You win") : Say("{name} wins", ("name", Bout.NameOf(foe.Name)));
            var title = new Big(Lying ? Ui.Fit(says, 34, wide - box.x * 2 - 10) : 42, won ? Tone.Lime : Color.white) { Text = says };
            var score = Ui.Row(new Slab(Tone.Lime, 3, 5).Size(box.x, box.y).With(Ui.Word(mine.ToString(), Lying ? 38 : 46)), new Slab(Tone.Coral, 3, 5).Size(box.x, box.y).Gap(-6).With(Ui.Word(theirs.ToString(), Lying ? 38 : 46)));
            var half = ((Lying ? wide : Mathf.Min(app.Size.x - 28, 560)) - 4) / 2;
            var stats = Ui.Row(Stat(Say("Fastest smash"), bout.Smash > 0 ? Say("{n} km/h", ("n", bout.Smash)) : "–", bout.NewSmash, half), Stat(Say("Longest rally"), Say("{n} shot|{n} shots", ("n", bout.Rally)), bout.NewRally, half)).Gap(top: gap);
            // 挣的点数：一下一下加上去
            var coins = Ui.Word("+0", 24);
            var total = Ui.Word("", 15, Tone.Soft);
            var purse = new Slab(Tone.Butter, 2, 4).Size(null, Lying ? 50 : 58).Pad(18, 0).Gap(top: 8, right: 4).With(new Icon("coins", 24).Gap(right: 8), coins.Grow(), total, new Icon("chevronRight", 16).Gap(8)).Press(() => app.Go(new Locker(app, 0)));
            var rung = false;
            coins.Play(0.9f, u =>
            {
                if (!rung && u > 0.35f)
                {
                    rung = true;
                    if (slide) app.Coins();
                }
                var n = Mathf.RoundToInt(bout.Earned * Ui.Out(Mathf.Clamp01((u - 0.35f) / 0.65f)));
                coins.text = "+" + n;
                total.text = Say("{n} points", ("n", Count(Save.Points - bout.Earned + n)));
            });
            var streak = Ui.Row().Gap(top: 8);
            if (p.Wins > 1) streak.Add(new Slab(Tone.Lime, 2).Pad(14, 3).Gap(right: 4).With(Ui.Word(Say("{n}-win streak", ("n", p.Wins)), 14)));
            if (Save.Guest) streak.Add(new Slab(Tone.White, 2).Pad(14, 3).With(Ui.Word(Say("Sign in to save your points"), 14), new Icon("chevronRight", 12).Gap(5)).Press(() => Account.Ask(app, () => { })));
            else if (p.Days > 1) streak.Add(new Slab(Tone.Peach, 2).Pad(14, 3).With(Ui.Word(Say("{n}-day streak", ("n", p.Days)), 14)));

            // 赢了接着打下一个，输了再来
            var last = foe.Level >= ProgressRules.Last;
            var next = won && !last ? RosterRules.Opponents[Math.Max(Math.Min(foe.Level + 1, ProgressRules.Last), Math.Min(p.Open, foe.Level + 2)) - 1] : foe;
            var go = Main(won && !last ? Say("Next match") : Say("Play again"), "play", () =>
            {
                app.Rival = next;
                app.Play();
            }, 24).Size(null, Lying ? 60 : 70).Gap(top: gap, right: 5);
            var home = Plain(Say("Back"), Up = () =>
            {
                app.Rival = next;
                app.Go(new Home(app));
            }).Grow().Gap(top: gap, right: 6);
            home.Size(null, 48);
            var sheet = Ui.Column(Lying ? Ui.Row(title.Grow(), score) : title, Lying ? null : score.Gap(top: 2), stats, purse, streak, go, won && !last ? Ui.Row(home, Half(Say("Play again"), app.Play).Grow().Gap(top: gap, right: 5)) : Ui.Row(home));
            if (!Lying) title.style.alignSelf = score.style.alignSelf = Align.FlexStart;
            var i = 0;
            foreach (var e in new VisualElement[] { title, score, stats, purse, streak, go })
            {
                if (e == purse) e.Slide(50, 0, 0.34f, 0.06f * i++);
                else e.Slide(i % 2 == 0 ? -60 : 60, 0, 0.34f, 0.06f * i++);
            }
            if (Lying)
            {
                Add(sheet.Size(wide).Pin(right: 4, bottom: 4));
                Cover = new Vector2(0.5f, 0);
            }
            else
            {
                Add(sheet.Pin(0, null, 4, 6));
                Cover = new Vector2(0, 0.52f);
            }
        }
    }

    /// <summary>暂停，也是设置。playing = 正打着</summary>
    public sealed class Options : Page
    {
        public Options(App app, bool playing) : base(app)
        {
            pickingMode = PickingMode.Position;
            this.Pin(0, 0, 0, 0);
            this.Shade();
            style.alignItems = Align.Center;
            style.justifyContent = Justify.Center;
            var title = new Big(Lying ? 36 : 44, Color.white) { Text = playing && app.Bout is not { Live: true } ? Say("Paused") : Say("Settings") };
            title.style.alignSelf = Align.FlexStart;
            Slab Switch(string text, bool on, Action flip) => new Slab(Tone.White, 2, 0).Size(null, 50).Pad(20, 0).Gap(top: 4).With(Ui.Word(text, 17).Grow(), new Slab(on ? Tone.Lime : Tone.Pale, 2).Size(60, 30).With(Ui.Word(on ? Say("On") : Say("Off"), 14))).Press(() =>
            {
                flip();
                Save.Keep();
                app.Apply();
                app.Go(new Options(app, playing), false);
            });
            var switches = Ui.Column(
                playing ? null : Account.Row(app),
                Switch(Say("Sound"), !Save.Muted, () => Save.Muted = !Save.Muted),
                Switch(Say("Music"), !Save.Quiet, () => Save.Quiet = !Save.Quiet),
                Switch(Say("Vibration"), !Save.Still, () => Save.Still = !Save.Still),
                Switch(Say("First person"), Save.FirstPerson, () => Save.FirstPerson = !Save.FirstPerson));
            // 怎么选落点：三选一
            var steer = new Slab(Tone.White, 2, 0).Size(null, 50).Pad(20, 0).Gap(top: 4).With(Ui.Word(Say("Aim"), 17).Grow());
            var ways = Ui.Row();
            var room = Ui.Width(Say("Aim")) * 17;
            foreach (var (_, name) in Steers.All) room += Ui.Width(Say(name)) * 14 + 24;
            if (room > (Lying ? 270 : Mathf.Min(360, app.Size.x - 40) - 50))
            {
                // 字长的语言：分两行
                steer.Tilt = 0.09f;
                steer.Size(null, 82).style.flexDirection = FlexDirection.Column;
                steer.style.alignItems = Align.Stretch;
                var label = steer[0];
                label.style.flexGrow = 0;
                label.style.flexBasis = StyleKeyword.Auto;
                label.Gap(6, 0, 0, 5);
                ways.style.justifyContent = Justify.FlexEnd;
            }
            steer.Add(ways);
            foreach (var (way, name) in Steers.All)
                ways.Add(new Slab(Save.Steer == way ? Tone.Lime : Tone.Pale, 2).Size(null, 30).Pad(12, 0).Gap(way == Steer.Slide ? 0 : -1).With(Ui.Word(Say(name), 14)).Press(() =>
                {
                    Save.Steer = way;
                    Save.Keep();
                    app.Go(new Options(app, playing), false);
                }));
            switches.Add(steer);
            var words = Ui.Column(
                Switch(Say("Shot feedback"), Save.Feedback, () => Save.Feedback = !Save.Feedback),
                Switch(Say("Hints"), Save.Hints, () => Save.Hints = !Save.Hints));
            var on_ = playing ? Main(Say("Resume"), "play", () => app.Pause(false), 24) : null;
            // 打着的时候，返回键是接着打
            Up = () =>
            {
                if (playing) app.Pause(false);
                else app.Go(new Home(app));
            };
            var off = Half(playing ? Say("Quit") : Say("Back"), playing ? app.Leave : Up).Grow();
            // 练着的时候：换一项练
            var gym = playing && app.Bout?.Practice != null;
            var draw = playing && app.Bout?.Cup != null;
            var foot = playing && app.Bout?.Versus != null ? Ui.Row(off).Gap(top: 12, right: 4) : Ui.Row(off, Half(gym ? Say("Drills") : draw ? Say("Bracket") : Say("Tutorial"), gym ? app.Train : draw ? app.Draw : app.Learn).Grow().Gap(4)).Gap(top: 12, right: 4);
            VisualElement box;
            if (Lying)
            {
                // 横着拿：开关分两边，按钮在右边
                var half = Mathf.Min(330, (app.Size.x - 48) / 2);
                box = Ui.Row(Ui.Column(title, switches.Gap(top: 6)).Size(half), Ui.Column(on_?.Gap(bottom: 8, right: 5), words, foot).Size(half).Gap(left: 16));
                box.style.alignItems = Align.FlexEnd;
            }
            else box = Ui.Column(title, on_?.Gap(top: 10, right: 5), switches.Gap(top: 10), words, foot).Size(Mathf.Min(360, app.Size.x - 40));
            Add(box);
            // 版本号。点一下换成声音的自检：手机上没声时截这一行给我们看
            var made = Ui.Word(Application.version, 11, new Color(1, 1, 1, 0.5f), false);
            made.pickingMode = PickingMode.Position;
            made.RegisterCallback<PointerDownEvent>(_ => made.text = (app.Stage.Sound as Badie.Sound.Sound)?.Health ?? "no sound");
            Add(made.Pin(app.Safe.x + 12, null, null, 8));
            var i = 0;
            foreach (var e in box.Children()) e.Slide(i % 2 == 0 ? -70 : 70, 0, 0.3f, 0.03f * i++);
        }
    }
}
