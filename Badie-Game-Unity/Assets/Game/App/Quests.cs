using System;
using System.Collections.Generic;
using Badie.Rules;
using Badie.Scene;
using UnityEngine;
using UnityEngine.UIElements;
using static Badie.App.T;

namespace Badie.App
{
    /// <summary>每日任务、奖励路、抽奖券的账，手机这一边。规则在 Rules/Daily.cs；登录了以后以服务器的为准（Sync）</summary>
    public static class Dailies
    {
        static App App => App.One;
        static Save Save => App.Save;
        static readonly System.Random luck = new();

        /// <summary>今天是第几天：和服务器一样按世界时换日；国内单机版按手机的零点</summary>
#if BADIE_CN
        static int Now => DailyRules.Day(DateTime.Now);
        static bool Online => false;
#else
        static int Now => DailyRules.Day(DateTime.UtcNow);
        static bool Online => !Save.Guest;
#endif
        /// <summary>升级的券按历史最高给：登录了听服务器的，不然看手机上的</summary>
        static int Level => Save.Guest || Save.Local ? Levels.Of(App.Rating) : Save.Reach;
        static bool Has(string item) => Save.Owned.Contains(item);
        /// <summary>现在是双倍赛季分</summary>
        public static bool Double => DailyRules.Weekend(DateTime.UtcNow);

        public static DailyBook Book
        {
            get
            {
                DailyRules.Roll(Save.Daily, Now, Online, Level);
                return Save.Daily;
            }
        }
        /// <summary>现在按领取会得到什么</summary>
        public static Haul Due => DailyRules.Due(Book, Level, Has, Save.Guest);
        /// <summary>有几样东西要登录了才能领</summary>
        public static int Kept => Save.Guest ? Book.gifts.Length : 0;

        public static void Played(in MatchStats m)
        {
            DailyRules.Played(Book, m, Double);
            Save.Keep();
        }
        public static void Drilled()
        {
            DailyRules.Drilled(Book, Double);
            Save.Keep();
        }

        // ———— 不经过服务器的：没登录、国内单机版、自动测试

        public static Haul Claim()
        {
            var h = DailyRules.Claim(Book, Level, Has, Save.Guest);
            Save.Points += h.Points;
            foreach (var x in h.Items) Save.Owned.Add(x);
            Save.Keep();
            return h;
        }
        public static List<Drop> Draw(int count)
        {
            var all = new List<Drop>();
            for (var i = 0; i < count && Book.tickets > 0; i++)
            {
                var d = DrawRules.Draw(Book, luck.NextDouble, Has);
                if (d.Item != "") Save.Owned.Add(d.Item);
                Save.Points += d.Points;
                all.Add(d);
            }
            Save.Keep();
            return all;
        }

        /// <summary>成绩页上那一行：任务，三个小格子做完一个亮一个，有能领的带个红点</summary>
        public static VisualElement Mark(float k, Action on)
        {
            var (b, say) = (Book, Say("Quests"));
            var row = Ui.Row(Ui.Word(say, Ui.Fit(say, 34, 190) * k, Hue.Cream));
            for (var i = 0; i < b.quests.Length; i++)
            {
                var q = Quest.Of(b.quests[i]);
                var (part, done) = (b.have[i] / (float)q.Goal, b.have[i] >= q.Goal);
                row.Add(Token.Strip(76 * k, 38 * k, Tone.Of("#3a3150"), Hue.Yellow, () => part, 4 * k).Gap(i == 0 ? 20 * k : 6 * k).With(done ? Token.Tick(26 * k, Hue.Ink) : null));
            }
            if (Due.Any) row.Add(Token.Dot(26 * k).Gap(12 * k));
            return Flair.Link(row, on, 8 * k);
        }

        /// <summary>写成给服务器的样子</summary>
        public static object Written
        {
            get
            {
                var b = Save.Daily;
                List<object> All<T>(T[] of) => new List<T>(of).ConvertAll(x => (object)x);
                return Json.Of(("day", b.day), ("season", b.season), ("quests", All(b.quests)), ("have", All(b.have)), ("taken", All(b.taken)), ("full", b.full), ("played", b.played), ("stamped", b.stamped),
                    ("week", b.week), ("xp", b.xp), ("today", b.today), ("road", b.road), ("level", b.level), ("points", b.points), ("coupons", b.coupons), ("gifts", All(b.gifts)), ("tickets", b.tickets),
                    ("draws", b.draws), ("epic", b.epic), ("legend", b.legend));
            }
        }
    }

    /// <summary>抽奖券、球筒、羽毛球、四档的颜色：任务页和抽奖页共用的小图</summary>
    public static class Token
    {
        public static readonly Color[] Grades = Array.ConvertAll(Portrait.Tones, Tone.Of);

        /// <summary>抽奖券：两边各缺一个半圆，中间一颗星</summary>
        public static VisualElement Ticket(float size) => new Sketch(size, size, p =>
        {
            var k = size / 100;
            Ink.Draw(p, "M8 30 88 18 90 35C82 38 83 51 93 52L95 70 14 83 12 66C20 63 19 50 10 48Z", default, k, Tone.Of("#ff5a9d"), Hue.Ink, 6);
            Ink.Draw(p, "M52 32 57 43 69 43 60 51 64 63 53 57 43 65 45 53 35 46 47 44Z", default, k, Hue.Yellow, Hue.Ink, 3.5f);
        });
        /// <summary>大厅左下角的两个：任务、抽奖。100 见方</summary>
        public static VisualElement Sign(string name, float size) => new Sketch(size, size, p =>
        {
            var k = size / 100;
            void D(string d, string fill, float w = 5.5f) => Ink.Draw(p, d, default, k, fill == null ? null : Tone.Of(fill), w > 0 ? Hue.Ink : null, w);
            void Line(string d, string tone, float w) => Ink.Draw(p, d, default, k, null, Tone.Of(tone), w);
            if (name == "quests")
            {
                D("M18 18 80 14 84 86 22 90Z", "#fff6e8");
                D("M36 10 62 8 63 22 37 24Z", "#ff8000");
                D("M30 36 41 35 42 46 31 47Z", "#5fe0b5", 4);
                D("M32 60 43 59 44 70 33 71Z", "#ffd322", 4);
                Line("M52 40 72 39M54 64 74 63", "#17140f", 6);
                return;
            }
            // 斜着的球筒，盖子开了，球冒出来
            D("M52 34 62 8 70 5 78 7 85 12 88 19 66 42Z", "#fff6e8", 4.5f);
            Line("M58 34 70 8M62 38 80 12", "#17140f", 3);
            D("M46 28 72 46 42 92 14 74Z", "#2f9bff");
            D("M37 42 63 60 53 75 27 57Z", "#ffd322", 4.5f);
        });
        /// <summary>有东西可领：右上角一个红点。写数字的给数字</summary>
        public static VisualElement Dot(float size, int n = 0)
        {
            var e = new VisualElement { pickingMode = PickingMode.Ignore }.Size(size, size);
            e.style.alignItems = Align.Center;
            e.style.justifyContent = Justify.Center;
            e.generateVisualContent += c =>
            {
                var p = c.painter2D;
                p.BeginPath();
                p.Arc(new Vector2(size, size) / 2, size * 0.46f, 0, 360);
                p.fillColor = Tone.Of("#ff2d3f");
                p.Fill();
                p.strokeColor = Hue.Cream;
                p.lineWidth = size * 0.1f;
                p.Stroke();
            };
            if (n > 0) e.Add(Ui.Word(n > 99 ? "99" : n.ToString(), size * (n > 9 ? 0.52f : 0.66f), Hue.Cream));
            return e;
        }
        /// <summary>一个勾</summary>
        public static VisualElement Tick(float size, Color tone) => new Sketch(size, size, p => Ink.Draw(p, "M18 54 42 76 84 26", default, size / 100, null, tone, 17));

        public static Shelf ShelfOf(string item) => Array.Find(Shelf.All, s => item.StartsWith(s.Key + ":", StringComparison.Ordinal));
        public static string IdOf(string item) => item.Substring(item.IndexOf(':') + 1);
        public static string NameOf(string item) => Say(ShelfOf(item).Title(IdOf(item)));
        /// <summary>一样东西，画在 size 见方的格子里</summary>
        public static VisualElement Thing(string item, float size)
        {
            var hold = new VisualElement { pickingMode = PickingMode.Ignore }.Size(size, size);
            hold.style.alignItems = Align.Center;
            hold.style.justifyContent = Justify.Center;
            hold.Add(item.StartsWith("racket:", StringComparison.Ordinal) ? Flair.Racket(IdOf(item), size, 32) : Pictures.Of(ShelfOf(item), IdOf(item), size));
            return hold;
        }

        /// <summary>斜着的一条，左边 part 那么长是另一种颜色</summary>
        public static Slab Strip(float w, float h, Color back, Color fill, Func<float> part, float rim)
        {
            var s = new Slab(back, 0) { pickingMode = PickingMode.Ignore };
            s.Shape = (p, a, b, _) =>
            {
                const float lean = 0.16f;
                void Bar(float x0, float x1, float inset, Color tone)
                {
                    float y0 = inset, y1 = b - inset;
                    p.BeginPath();
                    p.MoveTo(new Vector2(x0 + (b - y0) * lean, y0));
                    p.LineTo(new Vector2(x1 - y0 * lean, y0));
                    p.LineTo(new Vector2(x1 - y1 * lean, y1));
                    p.LineTo(new Vector2(x0 + (b - y1) * lean, y1));
                    p.ClosePath();
                    p.fillColor = tone;
                    p.Fill();
                }
                Bar(0, a, 0, Hue.Ink);
                Bar(rim, a - rim, rim, back);
                var u = Mathf.Clamp01(part());
                if (u > 0.01f) Bar(rim, Mathf.Lerp(rim + b * lean, a - rim, u), rim, fill);
            };
            return s.Size(w, h);
        }
    }

    /// <summary>任务和奖励路。左边今天的三个和七天奖励，右边这一季</summary>
    public sealed class Quests : Act
    {
        /// <summary>设计图上的一个点在屏幕上多大。横着拿和别的页一样，竖着拿按宽度</summary>
        readonly float U;
        readonly DailyBook book = Dailies.Book;
        readonly Haul due = Dailies.Due;
        /// <summary>按下领取以后：先别让人再按</summary>
        bool busy;

        /// <summary>got：刚领到的，盖在上面给人看一眼</summary>
        public Quests(App app, bool live = true, Haul got = null) : base(app, live)
        {
            Again = () => new Quests(app, false);
            Up = () => app.Sweep(() => app.Go(new Home(app)));
            U = app.Lying ? K : W / 900;
            var back = Flair.Link(Flair.Sign("back", 74 * U), Up, 14 * U).Says(Sfx.Back);
            var title = new Rip(Say("Quests"), Rip.Fit(Say("Quests"), 72, 380) * U, null, true, 5);
            if (app.Lying)
            {
                Wash(Hue.Ink);
                var ink = Sheet(Hue.Ink, Paper.Print.Words, 97, 850, -60, 2000, -60, 2000, 946, 650, 946);
                var pink = Sheet(Hue.Pink, Paper.Print.Dots, 96, -80, -80, 930, -80, 760, 966, -80, 966);
                Put(back, 105, 34);
                Put(title, 222, 48, -5);
                var today = Put(Today(640), 128, 158);
                var week = Put(Week(640), 128, 664);
                var season = Put(Season(820), 960, 44);
                var road = Put(Road(At(1920, 0).x / U - 930), 930, 462);
                var go = Right(Go(560, 140, 76), 125, 706, -4);
                if (live)
                {
                    pink.Slide(-800 * K, 0, 0.24f, 0.05f);
                    ink.Slide(1000 * K, 0, 0.24f, 0.05f);
                    title.Slam(0.25f);
                    var i = 0;
                    foreach (var e in today.Children()) e.Slide(-700 * K, 0, 0.24f, 0.14f + 0.05f * i++);
                    week.Slide(-700 * K, 0, 0.24f, 0.36f);
                    season.Slide(900 * K, 0, 0.24f, 0.18f);
                    road.Slide(900 * K, 0, 0.26f, 0.26f);
                    go.Slide(800 * K, 0, 0.26f, 0.4f);
                }
            }
            else
            {
                Wash(Hue.Pink);
                var top = Mathf.Max(14, app.Safe.yMin);
                All.Add(back.Pin(20 * U, top));
                All.Add(title.Pin(130 * U, top + 14 * U));
                var list = Ui.Scroll(ScrollViewMode.Vertical);
                var dark = new VisualElement().Pad(30 * U, 26 * U).Gap(0, 34 * U);
                dark.style.backgroundColor = Hue.Ink;
                dark.With(Season(840), Road(840).Gap(top: 24 * U));
                list.With(Ui.Column(Today(820), Week(820).Gap(top: 26 * U)).Gap(40 * U), dark);
                All.Add(list.Pin(0, top + 120 * U, 0, H - app.Safe.yMax + 200 * U));
                var foot = new VisualElement { pickingMode = PickingMode.Ignore }.Pin(0, null, 0, H - app.Safe.yMax + 24 * U).With(Go(600, 150, 80));
                foot.style.alignItems = Align.Center;
                All.Add(foot);
            }
            if (got is { Any: true }) Show(got);
        }

        Label Text(string text, float size, float room, Color tone) => Ui.Word(text, Ui.Fit(text, size, room) * U, tone);
        VisualElement Coins(int n, float size, Color tone) => Ui.Row(Flair.Coin(size * U), Ui.Word(n.ToString(), size * 0.86f * U, tone).Gap(8 * U));
        VisualElement Tickets(int n, float size, Color tone) => Ui.Row(Token.Ticket(size * 1.2f * U), n > 1 ? Ui.Word("×" + n, size * 0.86f * U, tone).Gap(4 * U) : null);

        // ———— 今天的三个

        VisualElement Today(float wide)
        {
            var all = Ui.Column();
            for (var i = 0; i < book.quests.Length; i++)
            {
                var q = Quest.Of(book.quests[i]);
                var (have, done) = (Mathf.Min(book.have[i], q.Goal), book.have[i] >= q.Goal);
                all.Add(Line(wide, Say(q.Line, ("n", q.Goal)), have / (float)q.Goal, done, done && book.taken[i], q.Goal > 1 && !done ? have + "/" + q.Goal : "", Coins(DailyRules.QuestPoints, 40, Hue.Ink)));
            }
            var left = 0;
            for (var i = 0; i < book.quests.Length; i++) if (book.have[i] >= Quest.Of(book.quests[i]).Goal) left++;
            all.Add(Line(wide, Say("Finish all 3"), left / 3f, left == 3, book.full, left < 3 ? left + "/3" : "", Tickets(DailyRules.FullTickets, 44, Hue.Ink)));
            return all;
        }
        /// <summary>一行：底下的黄色从左往右涨，做完整条是黄的，领过了变淡</summary>
        VisualElement Line(float wide, string text, float part, bool done, bool taken, string count, VisualElement prize)
        {
            var s = Token.Strip(wide * U, 104 * U, Hue.Cream, done ? Hue.Yellow : Tone.Of("#ffe58a"), () => part, 5 * U).Gap(bottom: 14 * U);
            s.style.justifyContent = Justify.FlexStart;
            s.Pad(38 * U, 0);
            var words = Text(text, 38, wide - (count == "" ? 290 : 370), Hue.Ink).Grow();
            s.With(words, count == "" ? null : Ui.Word(count, 34 * U, Hue.Ink).Gap(right: 20 * U), taken ? Token.Tick(56 * U, Hue.Ink) : prize);
            if (taken) s.style.opacity = 0.55f;
            return s;
        }

        // ———— 七天

        VisualElement Week(float wide)
        {
            var row = Ui.Row();
            var each = wide / 7;
            // 今天这一格记过了，亮到昨天为止的都算走过
            var next = book.week;
            var lit = book.stamped && next == 0 ? 7 : next;
            for (var i = 0; i < 7; i++)
            {
                var (points, tickets) = DailyRules.Week[i];
                var (gone, today) = (i < lit, i == lit && !book.stamped);
                var s = new Slab(gone ? Hue.Yellow : today ? Hue.Cream : Tone.Of("#c22e68"), 4 * U) { Tilt = 0.08f, pickingMode = PickingMode.Ignore }.Size((each - 8) * U, 132 * U).Gap(right: 8 * U);
                s.style.flexDirection = FlexDirection.Column;
                s.Add(Ui.Word((i + 1).ToString(), 30 * U, gone || today ? Hue.Ink : Hue.Cream));
                s.Add(gone ? Token.Tick(58 * U, Hue.Ink) : tickets > 0 ? Token.Ticket(56 * U) : Flair.Coin(48 * U).Gap(top: 6 * U));
                if (!gone && tickets > 1) s.Add(Ui.Word("×" + tickets, 26 * U, today ? Hue.Ink : Hue.Cream).Pin(null, null, 14 * U, 2 * U));
                if (today && book.played) s.Add(Token.Dot(30 * U).Pin(null, -10 * U, -4 * U));
                row.Add(s);
            }
            return row;
        }

        // ———— 这一季

        VisualElement Season(float wide)
        {
            var (tier, left) = (SeasonRules.Tier(book.xp), SeasonRules.Left(book.day));
            var days = Say("{n} day left|{n} days left", ("n", left));
            var name = Say("Season {n}", ("n", book.season));
            var head = Ui.Row(new Rip(name, Rip.Fit(name, 64, 420) * U, Hue.OnInk, true, 4), Text(days, 36, 300, Hue.Cream).Gap(30 * U));
            head.style.alignItems = Align.Center;
            // 左边走到哪了，右边最后一格那把拍子
            var full = tier >= SeasonRules.Tiers;
            var now = Ui.Row(Flair.Badge(Mathf.Max(1, tier), 150 * U, Hue.Yellow, U), Ui.Column(
                Flair.Meter(400 * U, 46 * U, U, () => full ? 1 : book.xp % SeasonRules.Step / (float)SeasonRules.Step, Hue.Pink),
                Ui.Word(full ? Say("All rewards unlocked") : book.xp % SeasonRules.Step + " / " + SeasonRules.Step, 34 * U, Hue.Cream).Gap(6 * U, 6 * U),
                Dailies.Double ? new Rip(Say("Double XP weekend"), Rip.Fit(Say("Double XP weekend"), 34, 400) * U, Hue.Gold, true, 2).Gap(top: 10 * U) : null).Gap(28 * U));
            var item = SeasonRules.At(book.season, SeasonRules.Tiers).Item;
            VisualElement prize = null;
            if (item != "")
            {
                var title = Token.NameOf(item);
                prize = Ui.Column(Flair.Racket(Token.IdOf(item), 330 * U, 24), Ui.Word(title, Ui.Fit(title, 36, 260) * U, Tone.Of(Portrait.Tones[2])).Gap(top: 6 * U));
                prize.style.alignItems = Align.Center;
                prize.Pin(null, 0, 50 * U);
            }
            var body = Ui.Column(head, now.Gap(top: 40 * U)).Size(wide * U, 390 * U);
            if (prize != null) body.Add(prize);
            return body;
        }

        /// <summary>三十格，横着滑。走到的是黄的，领过的打勾</summary>
        VisualElement Road(float wide)
        {
            var tier = SeasonRules.Tier(book.xp);
            var list = Ui.Scroll(ScrollViewMode.Horizontal).Size(wide * U, 214 * U);
            list.contentContainer.style.flexDirection = FlexDirection.Row;
            const float each = 146;
            for (var i = 1; i <= SeasonRules.Tiers; i++)
            {
                var r = SeasonRules.At(book.season, i);
                var (got, open) = (i <= book.road && !Waits(r.Item), i <= tier);
                var s = new Slab(open ? Hue.Yellow : Tone.Of("#3a3150"), 4 * U) { Tilt = 0.07f, pickingMode = PickingMode.Ignore }.Size((each - 10) * U, 190 * U).Gap(right: 10 * U, top: 12 * U);
                s.style.flexDirection = FlexDirection.Column;
                s.style.justifyContent = Justify.FlexStart;
                var tone = open ? Hue.Ink : Hue.Cream;
                s.Add(Ui.Word(i.ToString(), 34 * U, tone).Gap(top: 8 * U));
                var face = r.Item != "" ? Token.Thing(r.Item, 104 * U) : r.Tickets > 0 ? Ui.Column(Token.Ticket(88 * U), r.Tickets > 1 ? Ui.Word("×" + r.Tickets, 32 * U, tone) : null) : Ui.Column(Flair.Coin(66 * U), Ui.Word(r.Points.ToString(), 32 * U, tone).Gap(top: 4 * U));
                face.style.alignItems = Align.Center;
                s.Add(face.Gap(top: 4 * U));
                if (got)
                {
                    face.style.opacity = 0.22f;
                    s.Add(Token.Tick(84 * U, Hue.Ink).Pin(26 * U, 70 * U));
                }
                else if (open) s.Add(Token.Dot(32 * U).Pin(null, -10 * U, 0));
                list.Add(s);
            }
            // 走到的那一格放在左边第二个
            list.schedule.Execute(() => list.scrollOffset = new Vector2(Mathf.Clamp(tier - 2, 0, SeasonRules.Tiers) * each * U, 0)).StartingIn(20);
            return list;
        }
        /// <summary>没登录的人：这样东西还留着没给</summary>
        bool Waits(string item) => item != "" && Array.IndexOf(book.gifts, item) >= 0;

        // ———— 领取

        VisualElement Go(float w, float h, float size)
        {
            if (due.Any) return Flair.Press(Say("Claim"), w * U, h * U, size * U, U, Claim).Says(Sfx.Claim);
#if !BADIE_CN
            if (Dailies.Kept > 0) return Flair.Press(Say("Sign in to claim"), w * U, h * U, size * U, U, () => Account.Ask(App, () => App.Go(new Quests(App))));
#endif
            return Flair.Press(Say("Start match"), w * U, h * U, size * U, U, () => App.Sweep(App.Play, true));
        }
        async void Claim()
        {
            if (busy) return;
            busy = true;
            var (got, wrong) = await Sync.Claim();
            if (panel == null) return;
            busy = false;
            if (wrong != "") App.Tell(wrong);
            App.Go(new Quests(App, false, got));
        }

        /// <summary>刚到手的：盖一层暗，一样一样蹦出来。点一下就走</summary>
        void Show(Haul got)
        {
            var dim = new Slab(Color.clear, 0) { Shape = (_, _, _, _) => { } }.Pin(0, 0, 0, 0);
            dim.style.backgroundColor = new Color(Hue.Night.r, Hue.Night.g, Hue.Night.b, App.Lying ? 0.7f : 0.95f);
            dim.style.flexDirection = App.Lying ? FlexDirection.Row : FlexDirection.Column;
            dim.With(Ui.Word("Continue", 1, Color.clear).Pin(0, 0));
            // 后面垫一条墨色的，底下的字才不会透上来
            if (App.Lying) dim.Add(new Slab(Hue.Ink, 0) { Tilt = 0.02f, pickingMode = PickingMode.Ignore }.Size(W + 80 * U, 430 * U).Pin(-40 * U, H / 2 - 215 * U));
            var faces = new List<VisualElement>();
            if (got.Points > 0) faces.Add(Face(Flair.Coin(170 * U), "+" + Count(got.Points), Hue.Yellow));
            if (got.Tickets > 0) faces.Add(Face(Token.Ticket(200 * U), "+" + got.Tickets, Hue.Yellow));
            foreach (var x in got.Items) faces.Add(Face(Token.Thing(x, 260 * U), Token.NameOf(x), Hue.Cream));
            var wait = 0.05f;
            foreach (var f in faces)
            {
                dim.Add(f.Gap(46 * U, 10 * U, 46 * U, 10 * U));
                var late = wait;
                f.Play(late + 0.28f, u =>
                {
                    var t = Mathf.Clamp01((u * (late + 0.28f) - late) / 0.28f);
                    var s = Mathf.LerpUnclamped(0.3f, 1, Ui.Back(t, 2.4f));
                    f.style.scale = new Scale(new Vector2(s, s));
                    f.style.opacity = t > 0 ? 1 : 0;
                });
                wait += 0.22f;
            }
            if (got.Points > 0) this.After(0.05f, () => App.Coins());
            if (got.Tickets > 0) this.After(got.Points > 0 ? 0.27f : 0.05f, () => App.Stage.Sound?.Play(Sfx.Ticket));
            if (got.Items.Count > 0) this.After(wait - 0.22f, () => App.Stage.Sound?.Play(Sfx.Unlock));
            dim.Press(() => dim.RemoveFromHierarchy());
            All.Add(dim);
        }
        VisualElement Face(VisualElement pic, string text, Color tone)
        {
            var e = Ui.Column(pic, Edged(text, tone));
            e.style.alignItems = Align.Center;
            return e;
        }
        Big Edged(string text, Color tone) => new(Ui.Fit(text, 72, 420) * U, tone, 0.09f) { Text = text };
    }
}
