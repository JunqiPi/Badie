using System;
using System.Collections.Generic;
using Badie.Rules;
using Badie.Scene;
using UnityEngine;
using UnityEngine.UIElements;
using Shot = Badie.Scene.Shot;
using static Badie.App.T;

namespace Badie.App
{
    // 横屏的大厅、捏人、更衣室。位置照 1920×886 的设计图写

    /// <summary>大厅：自己站在场馆里，右边是打什么，左下角是去哪</summary>
    public sealed partial class Home
    {
        /// <summary>斜着的一块，带网点和黑边；上面可以探出一个人</summary>
        Slab Tile(float w, float h, Color fill, string text, float size, float room, string more, VisualElement face, Action on)
        {
            var s = new Slab(fill, 5 * K, 0).Size(w * K, h * K).Press(on);
            // 网点：一格一格铺，跟着斜边走
            s.generateVisualContent += c =>
            {
                var p = c.painter2D;
                var (a, b, lean) = (s.layout.width, s.layout.height, s.layout.height * s.Tilt);
                p.fillColor = new Color(Hue.Ink.r, Hue.Ink.g, Hue.Ink.b, 0.13f);
                var gap = 15 * K;
                for (var y = gap; y < b - gap * 0.4f; y += gap)
                    for (var x = lean * (1 - y / b) + gap; x < a - lean * y / b - gap * 0.5f; x += gap)
                    {
                        p.BeginPath();
                        p.Arc(new Vector2(x, y), 3.1f * K, 0, 360);
                        p.Fill();
                    }
            };
            // 字永远在人前面
            s.Add(face);
            var words = Ui.Column(Edged(text, Mathf.Min(size, room / Ui.Width(text))), more == "" ? null : Edged(more, 40, Hue.Yellow)).Pin(h * 0.16f * K + 26 * K, null, null, 14 * K);
            s.Add(words);
            return s;
        }
        /// <summary>从格子里探出来的人：下面齐着格子的边切掉</summary>
        VisualElement Bust(string name, float wide, float w, float h, float ratio)
        {
            var hold = new VisualElement { pickingMode = PickingMode.Ignore }.Size(w * K, h * K);
            hold.style.overflow = Overflow.Hidden;
            hold.Add(Pic(name, wide, wide * ratio).Pin(0, 0));
            return hold;
        }

        void Lobby()
        {
            var app = App;
            // 试过没买的场地，回到大厅就换回自己的那块
            Badie.Scene.Hall.Court = KitRules.CourtOf(Save.Outfit.Court);
            var overall = (int)RatingsRules.Overall(RosterRules.RatingsOf(Save.Outfit, Save.Trained));
            // 左上：头像、名字、总评
            var shot = app.Stage.Selfie();
            var frame = new Slab(Hue.Yellow, 5 * K).Size(118 * K, 108 * K).Press(() => app.Sweep(() => app.Go(new Locker(app, 0))));
            if (shot) frame.Add(Pictures.Me(shot, 92 * K));
            var name = Bout.MyName(Save.Outfit);
            var card = Put(Ui.Row(frame, Ui.Column(Edged(name, 54), Edged(Say("Overall {n}", ("n", overall)), 34, Hue.Yellow)).Gap(22 * K)), 131, 36);
            // 右上：点数、设置
            var purse = Flair.Link(Ui.Row(Flair.Coin(60 * K), Edged(Count(Save.Points), 46).Gap(16 * K)), () =>
            {
                if (Shop.Open) app.Sweep(() => Shop.Go(app, () => app.Go(new Home(app))));
                else app.Sweep(() => app.Go(new Locker(app, 0)));
            }, 12 * K);
            var gear = Flair.Link(Flair.Sign("gear", 70 * K), () => app.Go(new Options(app, false)), 12 * K);
            var top = Right(Ui.Row(purse, gear.Gap(14 * K)), 119, 28);

            // 左下：去哪
            var doors = new List<(string Sign, string Name, Action On)>
            {
                ("shirt", Say("Locker"), () => app.Go(new Locker(app, 0))), ("target", Say("Training"), app.Train),
            };
            if (Shop.Open) doors.Add(("bag", Say("Shop"), () => Shop.Go(app, () => app.Go(new Home(app)))));
#if !BADIE_CN
            doors.Add(("cup", Say("Leaderboard"), () => app.Go(new Arena(app))));
#endif
            // 上面一排：任务、抽奖
            var news = new List<(string Sign, string Name, Action On)> { ("quests", Say("Quests"), () => app.Go(new Quests(app))), ("draw", Say("Draw"), () => app.Go(new Draws(app))) };
            var size = 30f;
            foreach (var d in doors) size = Mathf.Min(size, 138 / Ui.Width(d.Name));
            foreach (var d in news) size = Mathf.Min(size, 138 / Ui.Width(d.Name));
            // 有能领的、有券：角上一个红点
            VisualElement Dot(string sign) => sign == "quests" && Dailies.Due.Any ? Token.Dot(34 * K) : sign == "draw" && Dailies.Book.tickets > 0 ? Token.Dot(42 * K, Dailies.Book.tickets) : null;
            var (bar, over) = (Ui.Row(), Ui.Row());
            news.AddRange(doors);
            foreach (var (sign, text, on) in news)
            {
                var face = Ui.Column(sign is "quests" or "draw" ? Token.Sign(sign, 88 * K) : Flair.Sign(sign, 88 * K), Edged(text, size).Gap(top: 4 * K));
                face.style.alignItems = Align.Center;
                if (Dot(sign) is { } dot) face.Add(dot.Pin(null, -6 * K, 14 * K));
                (sign is "quests" or "draw" ? over : bar).Add(Flair.Link(face.Size(138 * K), () => app.Sweep(on), 4 * K));
            }
            var foot = At(100, 0);
            All.Add(bar.Pin(Mathf.Max(foot.x, App.Safe.xMin - 8), null, null, 34 * H / 886));
            All.Add(over.Pin(Mathf.Max(foot.x, App.Safe.xMin - 8), null, null, 34 * H / 886 + 150 * K));

            // 右边：打什么
            var (busy, found) = (false, "");
#if !BADIE_CN
            (busy, found) = (app.Net.Seeking || app.Net.Found != "", app.Net.Found);
#endif
            var tiles = new List<VisualElement>();
#if !BADIE_CN
            var ranked = Right(Tile(520, 210, Tone.Of("#ff5a9d"), Say("Ranked"), 76, 250, Say("Level {n}", ("n", Levels.Of(app.Rating))), Bust("key-li", 232, 232, 274, 560 / 212f).Pin(null, null, -8 * K, 0), () => app.Speak("ranked", () => Account.Ask(app, () => app.Net.Seek(Way.Ranked), true))), 131, 176);
            var cups = Right(Tile(252, 150, Tone.Of("#ff8000"), Say("Tournament"), 44, 164, "", Flair.Sign("cup", 92 * K).Pin(null, -20 * K, 26 * K), () => app.Sweep(() => app.Go(new Cups(app)))), 399, 412);
            var friends = Right(Tile(252, 150, Tone.Of("#0fb5a6"), Say("Friend match"), 44, 120, "", Bust("key-boy", 134, 134, 176, 480 / 168f).Pin(null, null, -10 * K, 0), () => app.Sweep(() => app.Go(new Partners(app)))), 131, 412);
            tiles.AddRange(new[] { ranked, cups, friends });
#else
            var cups = Right(Tile(520, 210, Tone.Of("#ff5a9d"), Say("Tournament"), 76, 250, "", Bust("key-li", 232, 232, 274, 560 / 212f).Pin(null, null, -8 * K, 0), () => app.Sweep(() => app.Go(new Cups(app)))), 131, 350);
            tiles.Add(cups);
#endif

            var foe = app.Rival;
            VisualElement strip = null, go;
            if (busy)
            {
                foreach (var t in tiles) t.SetEnabled(false);
                foreach (var t in tiles) t.style.opacity = 0.55f;
#if !BADIE_CN
                // 等人：就在这儿等，按钮自己报时
                var clock = Ui.Word("", 44 * K);
                void Show() => clock.text = app.Net.Sought / 60 + ":" + (app.Net.Sought % 60).ToString("00");
                Show();
                clock.schedule.Execute(Show).Every(200);
                var says = found != "" ? Say("Found {name}. Connecting…", ("name", found)) : Say("Searching for opponent");
                var wait = new Slab(Tone.White, 5 * K, 0).Size(520 * K, 136 * K).With(NetPage.Spin(40 * K).Gap(right: 18 * K), Ui.Word(says, Ui.Fit(says, 46 * K, (found != "" ? 380 : 260) * K)), found != "" ? null : clock.Gap(20 * K));
                var stop = new Slab(Tone.White, 5 * K, 0).Size(520 * K, 64 * K).With(Ui.Word(Say("Cancel"), 34 * K)).Press(() =>
                {
                    app.Net.Quit();
                    app.Go(new Home(app, false), false);
                });
                strip = Right(stop, 131, 594);
                go = wait;
#else
                go = null;
#endif
            }
            else
            {
                var change = Say("Change opponent");
                var line = new Slab(Hue.Ink, 0).Size(520 * K, 64 * K).Pad(36 * K, 0).Press(() => app.Sweep(() => app.Go(new Ladder(app))));
                line.style.justifyContent = Justify.SpaceBetween;
                var wrong = "";
#if !BADIE_CN
                wrong = app.Net.Wrong;
#endif
                if (wrong != "") line.With(Ui.Word(wrong, Ui.Fit(wrong, 30 * K, 440 * K), Hue.Yellow));
                else line.With(Ui.Row(Pictures.Who(foe.Look, 78 * K, foe.Level.ToString()).Gap(right: 20 * K), Ui.Word(Bout.NameOf(foe.Name), 36 * K, Hue.Cream)), Ui.Word(change, Ui.Fit(change, 32 * K, 210 * K), Hue.Yellow));
                strip = Right(line, 131, 594);
                go = new Slab(Hue.Yellow, 6 * K, 16 * K).Size(520 * K, 136 * K).With(Ui.Word(Say("Start match"), Ui.Fit(Say("Start match"), 76 * K, 430 * K))).Press(() => app.Sweep(() =>
                {
                    // 还没捏过自己的人先捏
                    if (Save.Outfit.Player == "you" && Save.Outfit.Face == "") app.Go(new Maker(app, true, Say("That’s me"), () => app.Sweep(app.Play, true)));
                    else app.Play();
                }, true));
            }
            All.Add(go.Pin(null, null, At(131, 0).x + Mathf.Max(0, W - App.Safe.xMax + 6 - At(125, 0).x), 62 * H / 886));

            Cover = new Vector2(0.13f, 0);
            if (!Live) return;
            card.Slide(-400 * K, 0, 0.26f, 0.12f);
            top.Slide(400 * K, 0, 0.26f, 0.12f);
            var i = 0;
            foreach (var d in bar.Children()) d.Slide(0, 260 * K, 0.26f, 0.16f + 0.04f * i++);
            i = 0;
            foreach (var d in over.Children()) d.Slide(-400 * K, 0, 0.26f, 0.24f + 0.05f * i++);
            i = 0;
            foreach (var t in tiles) t.Slide(700 * K, 0, 0.26f, 0.16f + 0.05f * i++);
            strip?.Slide(700 * K, 0, 0.26f, 0.32f);
            go.Slide(700 * K, 0, 0.28f, 0.38f);
        }
    }

    /// <summary>右边一片墨，左边站着人：捏人、更衣室共用的样子</summary>
    public static class Backdrop
    {
        /// <summary>一排页签：选中的那个是黄纸片</summary>
        public static VisualElement Tabs(string[] names, int on, float size, float gap, float k, Action<int> turn)
        {
            var row = Ui.Row();
            for (var i = 0; i < names.Length; i++)
            {
                var to = i;
                VisualElement face = i == on ? new Rip(names[i], size * 1.24f, Hue.Gold, true, i) : Ui.Word(names[i], size, Hue.Cream);
                row.Add(Flair.Link(face, () => turn(to), gap / 2));
            }
            return row;
        }
        /// <summary>这一排放得下的字号</summary>
        public static float Fit(string[] names, float size, float gap, float room)
        {
            var all = 0.6f;
            foreach (var n in names) all += Ui.Width(n) * 1.06f;
            return Mathf.Min(size, (room - names.Length * gap) / all);
        }
    }

    public sealed partial class Maker
    {
        VisualElement strip;
        /// <summary>横屏：人站在追光里，右边一片墨上挑</summary>
        void Studio(bool fresh, string say, Action done, int at)
        {
            var app = App;
            var ink = Sheet(Hue.Ink, Paper.Print.Words, 9, 1010, -60, 2000, -60, 2000, 946, 860, 946);
            Rip one, two = null;
            var title = Say(fresh ? "Create your player" : "Edit look");
            var split = title.Length is > 3 and < 9 && title[0] > 0x2e80;
            if (split)
            {
                one = Put(new Rip(title[..2], 104 * K, Hue.Mixed, false, 6), 125, 92, -6);
                two = Put(new Rip(title[2..], 78 * K, Hue.OnInk, false, 8), 119, 232, -6);
            }
            else one = Put(new Rip(title, Rip.Fit(title, 90, 620) * K, Hue.Mixed, false, 6), fresh ? 125 : 215, 92, -6);
            if (!fresh) Put(Flair.Link(Flair.Sign("back", 74 * K), Up = () => Leave(() => app.Sweep(() => app.Go(new Locker(app, 0)))), 14 * K).Says(Sfx.Back), 105, 84);
            strip = new VisualElement { pickingMode = PickingMode.Ignore };
            Put(strip, 1040, 34, -2);
            body.Size(At(1800, 0).x - At(1024, 0).x, 548 * H / 886);
            Put(body, 1024, 136);
            var dice = Put(Flair.Link(Flair.Sign("dice", 100 * K), Roll, 14 * K), 970, 708);
            var go = Right(Flair.Press(say, 560 * K, 140 * K, 76 * K, K, () => Leave(done)), 125, 694, -4);
            Cover = new Vector2(0.28f, 0);
            Set(face);
            Turn(at);
            if (!Live) return;
            ink.Slide(1000 * K, 0, 0.24f, 0.05f);
            one.Slam(0.35f, 0.09f);
            two?.Slam(0.55f, 0.07f);
            foreach (var e in new[] { strip, body }) e.Slide(900 * K, 0, 0.24f, 0.2f);
            dice.Slide(0, 260 * K, 0.24f, 0.4f);
            go.Slide(800 * K, 0, 0.26f, 0.4f);
        }
        void Tabs()
        {
            if (strip == null) return;
            strip.Clear();
            var names = Array.ConvertAll(tabs, x => Say(x.Name));
            strip.Add(Backdrop.Tabs(names, tab, Backdrop.Fit(names, 50 * K, 40 * K, At(740, 0).x), 40 * K, K, Turn));
        }
        /// <summary>一张小纸片：每张歪得不一样，选中的大一圈、黄底</summary>
        Slab Snip(float size, int i, Func<bool> on)
        {
            var lit = false;
            var s = new Slab(Color.clear, 0)
            {
                Shape = (p, w, h, _) =>
                {
                    void Box(float by, Color c)
                    {
                        Paper.Path(p, new[] { new Vector2(-by, -by), new Vector2(w + by, -by), new Vector2(w + by, h + by), new Vector2(-by, h + by) });
                        p.fillColor = c;
                        p.Fill();
                    }
                    if (lit)
                    {
                        Box(5 * K, Hue.Cream);
                        Box(0, Hue.Ink);
                    }
                    Box(lit ? -6 * K : 0, lit ? Hue.Yellow : Hue.Cream);
                },
            }.Size(size, size);
            s.style.rotate = new Rotate(new[] { -4, 3, -2, 5, 3, -5, 4, -3 }[i % 8]);
            Sync(() =>
            {
                lit = on();
                s.style.scale = new Scale(lit ? new Vector2(1.08f, 1.08f) : Vector2.one);
                s.MarkDirtyRepaint();
            });
            return s;
        }
    }

    public sealed partial class Locker
    {
        /// <summary>横屏：左边人穿着，右边一片墨上挑</summary>
        void Rack(int shelf, Outfit trying, string piece)
        {
            var app = App;
            var s = Shelf.All[shelf];
            var look = trying ?? Shelf.Copy(Save.Outfit);
            Badie.Scene.Hall.Court = KitRules.CourtOf(look.Court);
            var id = s.Worn(look);
            var (have, worn) = (Save.Has(s, id), id == s.Worn(Save.Outfit));
            var self = s.Key == "player" && id == "you";
            // 挑场地的时候左边不铺纸、不压暗，直接看后面真的场馆
            var venue = s.Key == "court";
            if (venue) Cover = new Vector2(0.56f, 0);
            if (!venue) Wash(new Color(Hue.Night.r, Hue.Night.g, Hue.Night.b, 0.5f));
            var pink = venue ? null : Sheet(Hue.Pink, Paper.Print.Dots, 96, -80, -80, 760, -80, 560, 966, -80, 966);
            var ink = Sheet(Hue.Ink, Paper.Print.Words, 97, 850, -60, 2000, -60, 2000, 946, 650, 946);
            // 看鞋、看拍子的时候镜头凑近
            var near = s.Key switch { "shoes" => new Shot { Far = 4f, Look = 0.46f, High = 0.5f, Turn = -18 }, "shirt" when look.Player == "you" => new Shot { Far = 4.7f, Look = 0.55f, High = 0.48f }, "shirt" => new Shot { Far = 3.6f, Look = 0.66f, High = 0.6f }, _ => new Shot { Far = 4.7f, Look = 0.55f, High = 0.48f } };
            var me = venue ? null : Shoot(near, 760, 886);
            if (me != null) All.Add(me.Pin(At(40, 0).x, 0));
            Up = () => app.Sweep(() => app.Go(new Home(app)));
            Put(Flair.Link(Flair.Sign("back", 74 * K), Up, 14 * K).Says(Sfx.Back), 105, 34);
            var title = Put(new Rip(Say("Locker"), Rip.Fit(Say("Locker"), 72, 420) * K, null, true, 5), 222, 48, -5);
            void Till(int short_) => Shop.Go(app, () => app.Go(new Locker(app, shelf, trying, false, piece)), short_);
            var purse = Ui.Row(Flair.Coin(50 * K), Edged(Count(Save.Points), 42).Gap(12 * K));
            Put(Shop.Open ? Flair.Link(purse, () => app.Sweep(() => Till(0)), 10 * K) : (VisualElement)purse, 121, Shop.Open ? 770 : 780);

            var names = Array.ConvertAll(Shelf.All, x => Say(x.Name));
            Put(Backdrop.Tabs(names, shelf, Backdrop.Fit(names, 46 * K, 40 * K, At(900, 0).x), 40 * K, K, to => app.Go(new Locker(app, to, null, false), false)), 900, 26, -2);

            // 自己的人：衣服的款式、颜色、图案都在这一页
            var closet = s.Key == "shirt" && look.Player == "you";
            if (closet) Closet(app, shelf, look);
            var cost = piece == null ? s.Price(id) : FeaturesRules.Cost(piece);
            if (piece != null)
            {
                have = cost == 0 || Save.Owned.Contains(piece);
                worn = look.Face == Save.Outfit.Face && look.Shirt == Save.Outfit.Shirt;
            }
            void Apply()
            {
                if (piece == null) s.Wear(Save.Outfit, id);
                else
                {
                    // 试穿着的时候可能刚登录、刚同步过，存档里已经是另一张脸：只换这一件，不拿旧的整个盖上去
                    var (mine, tried) = (FeaturesRules.Unpack(Save.Outfit.Face), FeaturesRules.Unpack(look.Face));
                    if (piece.StartsWith("top:")) mine.Top = tried.Top;
                    else if (piece.StartsWith("bottom:")) mine.Bottom = tried.Bottom;
                    else if (piece.StartsWith("legs:")) mine.Legs = tried.Legs;
                    else
                    {
                        var dye = Array.IndexOf(FeaturesRules.FabricDyes, piece.Substring(4));
                        if (tried.Shirt == dye) mine.Shirt = dye;
                        if (tried.Shorts == dye) mine.Shorts = dye;
                        if (tried.Hose == dye) mine.Hose = dye;
                        if (part != 2) Save.Outfit.Shirt = "own";
                    }
                    Save.Outfit.Face = FeaturesRules.Pack(mine);
                }
                Save.Keep();
                app.Bought(s);
            }

            // 东西本身，画大
            var grade = s.Key == "racket" ? KitRules.RacketOf(id).Grade : 0;
            if (s.Key == "racket")
            {
                if (grade > 1) Put(Flair.Halo(grade, 640 * K), 770, 60);
                Put(Flair.Racket(id, 500 * K, 20), 966, 136);
                if (grade > 0) Put(Flair.Mark(KitRules.RacketOf(id), K), 1236, 101, -4);
            }
            else if (s.Key == "player" && !self) Put(Shoot(new Shot { Once = true, Far = 1.62f, Look = 0.91f, High = 0.92f }, 300, 300), 880, 176, -4);
            else if (!self && !closet && !venue)
            {
                var plate = new Slab(Hue.Cream, 0) { Tilt = 0.06f }.Size(290 * K, 300 * K).With(Thing(s, id, 250 * K));
                Put(plate, 880, 176, -4);
            }
            var says = s.Key == "player" ? self ? Bout.MyName(look) : Bout.NameOf(s.Title(id)) : Say(s.Title(id));
            var left = self || venue ? 900f : 1230f;
            if (piece != null)
            {
                var preview = FeaturesRules.Unpack(look.Face);
                says = piece.StartsWith("top:") ? Say(FeaturesRules.TopNames[preview.Top]) :
                    piece.StartsWith("bottom:") ? Say(FeaturesRules.BottomNames[preview.Bottom]) :
                    piece.StartsWith("legs:") ? Say(FeaturesRules.LegsNames[LegsAt(preview)]) : Say("Colors");
            }
            var covered = closet && part == 2 && FeaturesRules.LegsOf(CrewRules.Toy(RosterRules.LookOf(look))) == null;
            VisualElement word = closet ? Put(P(covered ? Say("Hidden under long trousers") : piece == null ? Say("Pattern") + " · " + says : says, 30, covered ? Hue.Yellow : Hue.Cream), 806, 612, -2) : Put(new Rip(says, Rip.Fit(says, self ? 84 : 108, 1780 - left) * K, Hue.White, false, 4), left, self ? 128 : 150, -4);
            var line = s.Line(id);
            if (line != "" && !self)
            {
                // 一行放不下就小一号，折成两行也碰不到下面的数
                var l = Ui.Text(Say(line), (Ui.Width(Say(line)) * 34 > 530 ? 27 : 34) * K, Hue.Cream, true);
                l.style.maxWidth = 540 * K;
                Put(l, left + 8, 304, -4);
            }

            if (self && !Save.Guest)
            {
                var grid = Train(app, shelf);
                Put(grid.Size(At(900, 0).x), 890, 240);
            }
            else if (s.Key == "player")
            {
                var stats = RosterRules.TrainedRatings(id, Save.Trained);
                for (int i = 0; i < Ratings.Count; i++)
                {
                    var name = Say(WordsRules.RatingName[i]);
                    var value = (int)stats[i];
                    var x = left + (i / 4) * 282;
                    var y = 390 + i % 4 * 57;
                    Put(P(name, Mathf.Min(32, 167 / Ui.Width(name)), Hue.Cream), x, y);
                    Put(P(value.ToString(), 39, value >= 90 ? Hue.Yellow : Hue.Cream), x + 173, y - 5);
                }
            }
            else if (s.Key is "racket" or "shoes")
            {
                var add = Bonus(s.Key, id);
                var order = new List<int>();
                for (var i = 0; i < Ratings.Count; i++) if (add[i] != 0) order.Add(i);
                order.Sort((a, b) => Math.Abs(add[b]).CompareTo(Math.Abs(add[a])));
                if (order.Count == 0) Put(P(Say("No bonuses"), 34, Hue.Cream), left, 395);
                var step = Mathf.Min(63, 186f / Mathf.Max(1, order.Count));
                for (var i = 0; i < order.Count; i++)
                {
                    var k = order[i];
                    var delta = (int)add[k];
                    var tone = delta > 0 ? Hue.Pink : Hue.Blue;
                    var label = Say(WordsRules.RatingName[k]);
                    var size = Mathf.Min(step * .67f, 185 / Ui.Width(label));
                    var part = Mathf.Abs(delta) / 18f;
                    Put(Row(P(label, size).Size(200 * K), Flair.Meter(220 * K, step * .48f * K, K, () => part, tone),
                        P(Signed(delta), step * .75f, tone).Gap(15 * K)), left, 388 + i * step, -2);
                }
            }
            if (s.Key == "racket" && have)
            {
                var cord = StringRules.CordOf(Save.Outfit.String);
                Put(Flair.Link(Ui.Row(P(Say(cord.Name) + " · " + Say("{n} lb", ("n", Save.Outfit.Tension)), 34, Hue.Yellow), new Icon("chevronRight", 26 * K, Hue.Yellow).Gap(8 * K)), () => app.Sweep(() => app.Go(new Strings(app))), 10 * K), left - 30, 584, -2);
            }
            if (self) Right(Flair.Link(Ui.Row(new Icon("pencil", 34 * K, Hue.Yellow).Gap(right: 10 * K), P(Say("Edit look"), 38, Hue.Yellow)), () => app.Sweep(() => app.Go(new Maker(app, false, Say("Done"), () => app.Sweep(() => app.Go(new Locker(app, 0)))))), 12 * K), 125, 138);

            // 一排小样：横着滑
            // 场地就几块：照片放大，一排摆开
            var room = At(venue ? 1860 : 1300, 0).x - At(800, 0).x;
            var list = Ui.Scroll(ScrollViewMode.Horizontal).Size(room, (venue ? 260 : 176) * K);
            list.contentContainer.Pad(12 * K, 0);
            list.contentContainer.style.alignItems = Align.Center;
            var chosen = 0;
            // 球拍多，排成两行，少划几下
            var two = s.Key == "racket";
            var (cw, ch, pic, gap) = two ? (92f, 80f, 74f, 10f) : venue ? (186f, 186f, 160f, 18f) : (108f, 114f, 88f, 12f);
            VisualElement column = null;
            for (var i = 0; i < s.Ids.Length; i++)
            {
                var x = s.Ids[i];
                var rank = two ? KitRules.RacketOf(x).Grade : 0;
                var (on, own, dressed) = (x == id, Save.Has(s, x), x == s.Worn(Save.Outfit));
                if (on) chosen = i;
                var cell = new Slab(Color.clear, 0)
                {
                    Shape = (p, w, h, _) =>
                    {
                        void Box(float by, Color c)
                        {
                            Paper.Path(p, new[] { new Vector2(-by, -by), new Vector2(w + by, -by), new Vector2(w + by, h + by), new Vector2(-by, h + by) });
                            p.fillColor = c;
                            p.Fill();
                        }
                        if (on)
                        {
                            Box(5 * K, Hue.Cream);
                            Box(0, Hue.Ink);
                        }
                        Box(on ? -5 * K : 0, on ? Hue.Yellow : own ? Hue.Cream : Tone.Of("#a59e92"));
                        if (rank == 0) return;
                        // 左上角折一个角，颜色是哪一档
                        var (o, f) = (on ? 5 * K : 0, 26 * K);
                        Paper.Path(p, new[] { new Vector2(o, o), new Vector2(o + f, o), new Vector2(o, o + f) });
                        p.fillColor = Tone.Of(Portrait.Tones[rank]);
                        p.Fill();
                    },
                }.Size(cw * K, ch * K).Gap(right: gap * K).Press(() =>
                {
                    var next = Shelf.Copy(closet ? Save.Outfit : look);
                    s.Wear(next, x);
                    app.Try(next, s);
                    app.Go(new Locker(app, shelf, next), false);
                });
                cell.style.rotate = new Rotate(new[] { -3, 3, -2, 4 }[i % 4]);
                cell.Add(s.Key == "player" && x == "you" && Save.Outfit.Player == "you" && app.Stage.Selfie() is { } shot ? Pictures.Me(shot, pic * K) : Thing(s, x, pic * K));
                if (dressed || !own) cell.Add(new Icon(dressed ? "check" : "lock", (two ? 24 : 30) * K).Pin(null, null, 4 * K, 4 * K));
                if (!two) list.Add(cell);
                else if (i % 2 == 0) list.Add(column = Ui.Column(cell));
                else column.Add(cell.Gap(top: 10 * K));
            }
            Put(list, 800, two ? 676 : venue ? 366 : 668);
            if (!venue) list.schedule.Execute(() => list.scrollOffset = new Vector2(Mathf.Max(0, (two ? chosen / 2 : chosen) * (cw + gap) * K - room * 0.4f), 0));

            // 右下角那个按钮
            VisualElement go = null;
            void Big_(string text, Action on) => go = Right(Flair.Press(text, 440 * K, 140 * K, 70 * K, K, on), 125, 690, -4);
            if (have)
            {
                if (worn) Right(P(Say("Equipped"), Mathf.Min(48, 380 / Ui.Width(Say("Equipped")))), 190, 736, -4);
                else Big_(Say("Equip"), () =>
                {
                    Apply();
                    app.Go(new Locker(app, shelf, null, false), false);
                });
            }
            else if (Save.Guest) Big_(Say("Sign in to buy"), () => Account.Ask(app, () => { }));
            else
            {
                var need = cost - Save.Points;
                if (need > 0 && !Shop.Open) Right(P(Say("{n} more points needed", ("n", Count(need))), Mathf.Min(40, 440 / Ui.Width(Say("{n} more points needed", ("n", Count(need)))))), 150, 740, -4);
                else Big_(need > 0 ? Say("Get {n} more points", ("n", Count(need))) : Say("Buy for {n} points", ("n", Count(cost))), async () =>
                {
                    if (need > 0)
                    {
                        Till(need);
                        return;
                    }
                    go.SetEnabled(false);
                    var buyer = Save.Who;
                    var wrong = await Sync.Buy(piece ?? (s.Key + ":" + id), cost);
                    if (Save.Who != buyer) return;
                    if (panel == null)
                    {
                        // 等的时候这一页换掉了：没买成要说一声，买成了让现在这一页的点数、锁跟上
                        if (wrong != "") app.Tell(wrong);
                        else app.Fresh();
                        return;
                    }
                    if (wrong == "") Apply();
                    else app.Tell(wrong);
                    app.Go(new Locker(app, shelf, wrong == "" ? null : look, false, wrong == "" ? null : piece), false);
                });
            }
            if (!Live) return;
            pink?.Slide(-800 * K, 0, 0.22f, 0.05f);
            me?.Slide(-700 * K, 100 * K, 0.26f, 0.1f);
            title.Slam(0.3f);
            (word as Rip)?.Slam(0.35f, 0.06f);
            go?.Slide(700 * K, 0, 0.24f, 0.3f);
        }

        /// <summary>一件东西的小图。场地的是照片（art/pop-courts，Editor/Courts.cs 拍的），从左到右和 KitRules.Courts 一样</summary>
        static VisualElement Thing(Shelf s, string id, float size)
        {
            if (s.Key != "court") return Pictures.Of(s, id, size);
            var i = Array.FindIndex(KitRules.Courts, x => x.Id == id);
            var all = new VisualElement { pickingMode = PickingMode.Ignore }.Pin(-i * size, 0).Size(size * KitRules.Courts.Length, size);
            all.style.backgroundImage = Resources.Load<Texture2D>("art/pop-courts");
            return Pictures.Frame(size, all);
        }

        /// <summary>服装页开着哪一栏：上衣、下装、腿部</summary>
        static int part;
        /// <summary>腿上穿的是第几款；穿着长裤也照算，换回短裤就露出来</summary>
        static int LegsAt(in Features f) => f.Legs > 0 ? f.Legs - 1 : Mathf.Max(0, Array.IndexOf(FeaturesRules.Legs, FeaturesRules.LegsWith(FeaturesRules.Bottoms[f.Bottom])));

        /// <summary>只试穿本次选中的单品。换选项时从已经拥有的穿搭出发。</summary>
        void Closet(App app, int shelf, Outfit look)
        {
            var face = FeaturesRules.Unpack(look.Face);
            var original = FeaturesRules.Unpack(Save.Outfit.Face);
            void TryPiece(string key, int i)
            {
                var next = Shelf.Copy(Save.Outfit);
                var f = original;
                var item = FeaturesRules.Item(key, i);
                if (key == "top") f.Top = i;
                else if (key == "bottom") f.Bottom = i;
                else if (key == "legs")
                {
                    // 下装本来配着的那款不用买
                    var with = Array.IndexOf(FeaturesRules.Legs, FeaturesRules.LegsWith(FeaturesRules.Bottoms[f.Bottom]));
                    f.Legs = i == with ? 0 : i + 1;
                    if (i == with) item = "legs:" + FeaturesRules.Legs[0];
                }
                else if (part == 2) f.Hose = i;
                else
                {
                    next.Shirt = "own";
                    if (part == 1) f.Shorts = i;
                    else f.Shirt = i;
                }
                next.Face = FeaturesRules.Pack(f);
                app.Try(next, Shelf.All[shelf]);
                app.Go(new Locker(app, shelf, next, false, item), false);
            }
            void Lock(VisualElement cell, string key, int i, float size)
            {
                var item = FeaturesRules.Item(key, i);
                if (FeaturesRules.Cost(item) > 0 && !Save.Owned.Contains(item))
                    cell.Add(new Slab(Hue.Cream, K).Size(size * K, size * K).With(new Icon("lock", size * 0.78f * K)).Pin(null, null, 0, 0));
            }
            void Box(MeshGenerationContext c, float w, float h, float by, Color fill)
            {
                Paper.Path(c.painter2D, new[] { new Vector2(-by, -by), new Vector2(w + by, -by), new Vector2(w + by, h + by), new Vector2(-by, h + by) });
                c.painter2D.fillColor = fill;
                c.painter2D.Fill();
            }
            VisualElement Cell(float w, float h, bool on, Color fill, Action press)
            {
                var e = new Slab(Color.clear, 0).Size(w * K, h * K).Press(press);
                e.generateVisualContent = c =>
                {
                    var (x, y) = (e.layout.width, e.layout.height);
                    if (on)
                    {
                        Box(c, x, y, 7 * K, Hue.Yellow);
                        Box(c, x, y, 3 * K, Hue.Ink);
                    }
                    Box(c, x, y, 0, fill);
                };
                return e;
            }
            // 一栏的款式：两排，放不下就横着滑
            void Looks(string key, int now, Func<int, bool> skip, Func<int, bool> free)
            {
                var art = Resources.Load<Texture2D>("art/pop-" + (key == "legs" ? key : key + "s"));
                const float side = 158, gap = 14;
                var list = Ui.Scroll(ScrollViewMode.Horizontal).Size(At(1790, 0).x - At(812, 0).x, (side * 2 + gap + 20) * K);
                list.contentContainer.Pad(12 * K, 10 * K);
                VisualElement column = null;
                var (count, selected) = (0, 0);
                for (var i = 0; i < FeaturesRules.Names(key).Length; i++)
                {
                    var k = i;
                    if (skip(k)) continue;
                    if (k == now) selected = count / 2;
                    var cell = Cell(side, side, k == now, k == now ? Hue.Yellow : Hue.Cream, () => TryPiece(key, k));
                    var pic = new VisualElement { pickingMode = PickingMode.Ignore }.Size(side * K, side * K);
                    pic.style.overflow = Overflow.Hidden;
                    var all = new VisualElement { pickingMode = PickingMode.Ignore }.Pin(-(k % 8) * side * K, -(k / 8) * side * K).Size(side * 8 * K, side * 8 * K * art.height / art.width);
                    all.style.backgroundImage = art;
                    pic.Add(all);
                    cell.Add(pic);
                    if (!free(k)) Lock(cell, key, k, 38);
                    if (count++ % 2 == 0) list.Add(column = Ui.Column(cell).Gap(right: gap * K));
                    else column.Add(cell.Gap(top: gap * K));
                }
                Put(list, 812, 168);
                list.schedule.Execute(() => list.scrollOffset = new Vector2(Mathf.Max(0, (selected * (side + gap) - 400) * K), 0));
            }
            void Dyes(string first, int now)
            {
                var row = Ui.Row();
                for (var i = 0; i <= FeaturesRules.Cloths.Length; i++)
                {
                    var k = i;
                    var cell = Cell(58, 58, i == now, Tone.Of(i == 0 ? first : FeaturesRules.Cloths[i - 1]), () => TryPiece("dye", k));
                    Lock(cell, "dye", i, 22);
                    row.Add(cell.Gap(right: 11 * K));
                }
                Put(row, 824, 532);
            }
            // 第一格是这个人本来的颜色
            var bare = Shelf.Copy(look);
            bare.Shirt = "own";
            if (bare.Face != "")
            {
                var f = face;
                f.Shirt = f.Shorts = f.Hose = 0;
                bare.Face = FeaturesRules.Pack(f);
            }
            var own = CrewRules.Toy(RosterRules.LookOf(bare));
            var plain = look.Shirt == "own";
            Put(Backdrop.Tabs(new[] { Say("Tops"), Say("Bottoms"), Say("Legs") }, part, 38 * K, 44 * K, K, to =>
            {
                part = to;
                app.Go(new Locker(app, shelf, null, false), false);
            }), 806, 100, -2);
            // 旧款只给买过的人留着
            bool Gone(string key, int i, int now) => i != now && FeaturesRules.Retired(FeaturesRules.Item(key, i)) && !Save.Owned.Contains(FeaturesRules.Item(key, i));
            if (part == 0)
            {
                Looks("top", face.Top, i => Gone("top", i, face.Top), _ => false);
                Dyes(own.Shirt, plain ? face.Shirt : -1);
            }
            else if (part == 1)
            {
                Looks("bottom", face.Bottom, i => Gone("bottom", i, face.Bottom), _ => false);
                Dyes(own.Shorts, plain ? face.Shorts : -1);
            }
            else
            {
                Looks("legs", LegsAt(face), _ => false, i => FeaturesRules.Legs[i] == FeaturesRules.LegsWith(FeaturesRules.Bottoms[face.Bottom]));
                Dyes(CrewRules.Colour(own, "hose"), face.Hose);
            }
        }
    }
}
