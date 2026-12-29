using System;
using System.Collections.Generic;
using Badie.Rules;
using UnityEngine;
using UnityEngine.UIElements;
using static Badie.App.T;

namespace Badie.App
{
    /// <summary>对阵图：左边八个人，往右一轮一轮剩下的，自己那一路是绿的。对应网页版的 Cup.tsx</summary>
    public sealed class Bracket : VisualElement
    {
        /// <summary>三站的颜色：越往上越像金的</summary>
        public static Color Tint(string cup) => cup == "city" ? Tone.Peach : cup == "national" ? Tone.Lavender : Tone.Butter;

        public Bracket(Run run, Look mine, float w, float row)
        {
            pickingMode = PickingMode.Ignore;
            this.Size(w, row * CupRules.Seats);
            const float gap = 14;
            var top = Mathf.Min(38, row * 1.7f);
            var room = w - top - gap * 3;
            float[] wide = { room * 0.4f, room * 0.3f, room * 0.3f }, from = { 0, room * 0.4f + gap, room * 0.7f + gap * 2, w - top };
            var fields = new List<int[]>();
            for (var i = 0; i <= run.Rounds; i++) fields.Add(CupRules.Field(run, i));
            var now = run.Rounds;
            var live = CupRules.Ended(run) ? -1 : Array.IndexOf(fields[now], 0) >> 1;
            float Middle(int round, int i) => row * (1 << round) * (i + 0.5f);
            // 线：两个人合成一个。先画别人的，自己那一路盖在上面
            generateVisualContent += c =>
            {
                var p = c.painter2D;
                for (var pass = 0; pass < 2; pass++)
                    for (var round = 1; round <= 3; round++)
                        for (var i = 0; i < CupRules.Seats >> round; i++)
                        {
                            var own = round < fields.Count && fields[round][i] == 0;
                            if (own != (pass == 1)) continue;
                            var (x, y) = (from[round], Middle(round, i));
                            var near = own ? new[] { fields[round - 1][i * 2] == 0 ? i * 2 : i * 2 + 1 } : new[] { i * 2, i * 2 + 1 };
                            foreach (var k in near)
                            {
                                p.BeginPath();
                                p.MoveTo(new Vector2(from[round - 1] + wide[round - 1], Middle(round - 1, k)));
                                p.LineTo(new Vector2(x - gap / 2, Middle(round - 1, k)));
                                p.LineTo(new Vector2(x - gap / 2, y));
                                p.LineTo(new Vector2(x, y));
                                p.strokeColor = own ? Tone.Ink : Of("#cfc6b4");
                                p.lineWidth = own ? 3 : 2;
                                p.lineJoin = LineJoin.Round;
                                p.Stroke();
                            }
                        }
            };
            var high = Mathf.Min(34, row - 3);
            for (var round = 0; round < 3; round++)
                for (var i = 0; i < CupRules.Seats >> round; i++)
                {
                    var known = round < fields.Count;
                    var level = known ? fields[round][i] : -1;
                    var played = round < run.Rounds;
                    var (a, b) = played ? run.Score(round, i >> 1) : (0, 0);
                    var (own, theirs) = i % 2 == 0 ? (a, b) : (b, a);
                    var lost = played && own < theirs;
                    var me = level == 0;
                    var seat = new Slab(me ? lost ? Tone.Pale : Tone.Lime : known ? Tone.White : Tone.Cream, me || (round == now && i >> 1 == live) ? 2 : 1.4f) { Tilt = 0.1f, Line = me || (round == now && i >> 1 == live) ? Tone.Ink : Of("#cfc6b4") };
                    seat.Size(wide[round], high).Pin(from[round], Middle(round, i) - high / 2);
                    seat.Pad(6, 0).style.justifyContent = Justify.FlexStart;
                    if (known)
                    {
                        var name = me ? Say("You") : Bout.NameOf(RosterRules.Opponents[level - 1].Name);
                        var tee = round == 0 && high > 17 ? Mathf.Min(22, high - 4) : 0;
                        if (tee > 0) seat.Add(Pictures.Tee(me ? mine : RosterRules.Opponents[level - 1].Look, tee).Gap(right: 3));
                        var ink = lost ? Tone.Of("#8a8272") : Tone.Ink;
                        var word = Ui.Word(name, Ui.Fit(name, Mathf.Min(13, high * 0.6f), wide[round] - 14 - tee - (played ? 18 : 0)), ink, !lost);
                        seat.Add(word.Grow());
                        if (played) seat.Add(Ui.Word(own.ToString(), Mathf.Min(13, high * 0.6f), ink, !lost));
                    }
                    Add(seat);
                }
            // 最右边：冠军
            var champion = run.Rounds == CupRules.Rounds ? fields[^1][0] : -1;
            var cup = new Slab(champion == 0 ? Tone.Lime : champion > 0 ? Tone.Pale : Tint(run.Cup), 2) { Tilt = 0.1f }.Size(top, top).Pin(from[3], row * 4 - top / 2).With(new Icon("trophy", top * 0.55f));
            Add(cup);
            if (champion == 0) cup.Pop(0.4f, 0.5f);
        }
        static Color Of(string hex) => Tone.Of(hex);
    }

    /// <summary>锦标赛：挑哪一站，看对阵图，打下一场</summary>
    public sealed class Cups : Page
    {
        /// <summary>奶油色的一块底，和更衣室下面那块一样</summary>
        public static VisualElement Sheet(float x, float y)
        {
            var e = new VisualElement().Pad(x, y);
            e.style.backgroundColor = Tone.Cream;
            e.style.borderTopWidth = e.style.borderBottomWidth = e.style.borderLeftWidth = e.style.borderRightWidth = 2;
            e.style.borderTopColor = e.style.borderBottomColor = e.style.borderLeftColor = e.style.borderRightColor = Tone.Ink;
            return e;
        }
        /// <summary>这一页、名次卡里对阵图能有多宽</summary>
        public static float Room(App app) => app.Lying ? Mathf.Min(470, app.Size.x * 0.56f) : Mathf.Min(app.Size.x - 28, 520);
        public static string RoundOf(Run run) => Say(CupRules.RoundName[Mathf.Min(2, run.Rounds)]);

        readonly string id;
        public Cups Again() => new(App, id);

        public Cups(App app, string id = null) : base(app)
        {
            // 没说看哪一站：打到一半的那一站，不然就是能打的里面最难的
            if (id == null)
            {
                id = CupRules.Cups[0].Id;
                foreach (var c in CupRules.Cups) if (CupRules.Unlocked(c.Id, Save.Trophies)) id = c.Id;
                foreach (var c in CupRules.Cups) if (Save.Run(c.Id) is { } r && !CupRules.Ended(r)) id = c.Id;
            }
            this.id = id;
            var cup = CupRules.CupOf(id);
            var run = Save.Run(id);
            var foe = run != null ? CupRules.Foe(run) : null;
            var shut = !CupRules.Unlocked(id, Save.Trophies);
            Add(Round("chevronLeft", () => app.Go(new Home(app))).Pin(0, 0));
            Add(Ui.Row(new Big(Ui.Fit(Say("Tournament"), Lying ? 28 : 34, Lying ? 120 : 200), Color.white) { Text = Say("Tournament") }).Pin(64, 0).Size(null, 44));

            var wide = Room(app);
            var sheet = new VisualElement().Size(wide);
            var tabs = Ui.Row().Gap(bottom: -2);
            for (var i = 0; i < CupRules.Cups.Length; i++)
            {
                var c = CupRules.Cups[i];
                var (on, closed, wins) = (c == cup, !CupRules.Unlocked(c.Id, Save.Trophies), CupRules.TrophyOf(Save.Trophies, c.Id)?.Wins ?? 0);
                var name = Say(c.Name);
                var tab = new Slab(on ? Bracket.Tint(c.Id) : Tone.White, 2) { Tilt = Lying ? Slab.Slope : 0.1f }.Size(null, Lying ? 40 : 62).Grow().Gap(i == 0 ? 0 : -3).Press(() => app.Go(new Cups(app, c.Id), false));
                var mark = Ui.Row(new Icon(closed ? "lock" : "trophy", Lying ? 15 : 20), wins > 0 ? Ui.Word("×" + wins, 13).Gap(4) : null);
                if (!Lying) tab.style.flexDirection = FlexDirection.Column;
                tabs.Add(tab.With(mark.Gap(right: Lying ? 6 : 0), Ui.Word(name, Ui.Fit(name, 14, wide / 3 - (Lying ? 56 : 30)))));
            }
            sheet.Add(tabs);
            var body = Sheet(12, Lying ? 8 : 14);
            sheet.Add(body);
            var tall = Lying ? Mathf.Floor(Mathf.Clamp((app.Size.y - 196) / 8, 19, 28)) : 33;
            if (run != null) body.Add(new Bracket(run, RosterRules.LookOf(Save.Outfit), wide - 28, tall));
            else
            {
                var before = Array.IndexOf(CupRules.Cups, cup) - 1;
                body.Add(Ui.Text(shut ? Say("Reach the final of the {cup} to open this one.", ("cup", Say(CupRules.Cups[before].Name))) : Say("Eight players, three matches. Lose one and you’re out."), 16, null, true));
                // 名次能拿多少点数
                var purse = Ui.Row().Gap(top: 12);
                foreach (var (at, name) in new[] { (1, "Champion"), (2, "Runner-up"), (4, "Semifinal") })
                {
                    var label = Say(name);
                    var s = new Slab(at == 1 ? Bracket.Tint(id) : Tone.Pale, 2) { Tilt = 0.1f }.Size(null, 60).Grow().Gap(at == 1 ? 0 : -3);
                    s.style.flexDirection = FlexDirection.Column;
                    purse.Add(s.With(Ui.Word(label, Ui.Fit(label, 13, wide / 3 - 34)), Ui.Row(new Icon("coins", 15).Gap(right: 4), Ui.Word(Count(CupRules.PurseOf(cup, at, Save.Target)), 19))));
                }
                body.Add(purse);
            }
            if (foe == null && !shut)
            {
                var row = Ui.Row(Ui.Word(Say("Play to"), 16).Grow()).Gap(top: Lying ? 6 : 12);
                foreach (var n in ProgressRules.Targets)
                    row.Add(new Slab(Save.Target == n ? Tone.Lime : Tone.White, 2).Size(58, 40).Gap(right: 1).With(Ui.Word(n.ToString(), 18)).Press(() =>
                    {
                        Save.Target = n;
                        Save.Keep();
                        app.Go(new Cups(app, cup.Id), false);
                    }));
                body.Add(row);
            }
            var says = foe != null ? RoundOf(run) + " · " + Bout.NameOf(foe.Name) : run != null ? Say("Enter again") : Say("Enter");
            var go = Main(says, foe != null ? "play" : shut ? "lock" : "trophy", () =>
            {
                if (foe != null) app.PlayCup(run);
                else app.Enter(cup);
            }, Ui.Fit(says, 23, wide - 110)).Size(null, Lying ? 52 : 64).Gap(top: Lying ? 8 : 14, right: 5, bottom: 5);
            go.SetEnabled(!shut);
            body.Add(go);
            sheet.Slide(Lying ? 60 : 0, Lying ? 0 : 60, 0.34f);
            if (Lying) Add(sheet.Pin(right: 0, bottom: 0));
            else Add(sheet.Pin((app.Size.x - 28 - wide) / 2, null, null, 0));
            Cover = Lying ? new Vector2(0.56f, 0) : new Vector2(0, run != null ? 0.56f : 0.44f);
        }
    }

    /// <summary>锦标赛打完一场：到哪一轮了，或者停在第几</summary>
    public sealed class Placed : Page
    {
        readonly Bout bout;
        public Placed Again() => new(App, bout, false);

        public Placed(App app, Bout bout, bool slide = true) : base(app)
        {
            this.bout = bout;
            var run = bout.Cup;
            var (at, foe, cup) = (CupRules.Place(run), CupRules.Foe(run), Say(CupRules.CupOf(run.Cup).Name));
            var says = at switch
            {
                1 => Say("You won the {cup}", ("cup", cup)), 2 => Say("Runner-up of the {cup}", ("cup", cup)), 4 => Say("Out in the semifinal"), 8 => Say("Out in the quarterfinal"),
                _ => run.Rounds == 2 ? Say("You’re in the final") : Say("You’re in the semifinal"),
            };
            var wide = Cups.Room(app);
            var title = new Big(Ui.Fit(says, Lying ? 28 : 38, wide - (Lying ? 120 : 6)), at is 0 or 1 ? Tone.Lime : Color.white) { Text = says };
            Slab Part(int n, Color c) => new Slab(c, 3, Lying ? 3 : 5).Size(Lying ? 56 : 78, Lying ? 42 : 60).With(Ui.Word(n.ToString(), Lying ? 26 : 38));
            var score = Ui.Row(Part(bout.Match.Score(1), Tone.Lime), Part(bout.Match.Score(-1), Tone.Coral).Gap(-5));
            // 后面是球场和人，字底下垫一块
            var met = CupsBefore(run) + " · " + Bout.NameOf(bout.Rival.Name);
            var name = new Slab(Tone.Ink, 2).Size(null, 34).Pad(14, 0).With(Ui.Word(met, Ui.Fit(met, 16, wide - 210), Tone.Cream));
            var tall = Lying ? Mathf.Floor(Mathf.Clamp((app.Size.y - 186) / 8, 18, 27)) : Mathf.Floor(Mathf.Clamp((app.Size.y - 400) / 8, 25, 31));
            var draw = Cups.Sheet(12, Lying ? 7 : 12).With(new Bracket(run, RosterRules.LookOf(Save.Outfit), wide - 28, tall));

            // 挣的点数，名次的奖金另外一格
            Slab Coins(string icon, int n, Color tone) => new Slab(tone, 2, 3).Size(null, Lying ? 48 : 52).Pad(18, 0).With(new Icon(icon, 20).Gap(right: 7), Ui.Word("+" + Count(n), 21));
            var purse = Ui.Row(Coins("coins", bout.Earned, Tone.Butter), bout.Purse > 0 ? Coins("trophy", bout.Purse, Tone.Lime).Gap(4) : null);
            if (slide) purse.schedule.Execute(app.Coins).StartingIn(420);
            var next = foe != null ? Cups.RoundOf(run) + " · " + Bout.NameOf(foe.Name) : Say("Enter again");
            var go = Main(next, foe != null ? "play" : "trophy", () =>
            {
                if (foe != null) app.PlayCup(run);
                else app.Enter(CupRules.CupOf(run.Cup));
            }, Ui.Fit(next, 23, wide - (Lying ? 330 : 110))).Size(null, Lying ? 52 : 64);
            var back = Plain(Say("Back"), Up = () => app.Go(new Home(app)));
            VisualElement sheet;
            if (Lying) sheet = Ui.Column(Ui.Row(title.Grow(), score), draw.Gap(top: 6), Ui.Row(purse, go.Grow().Gap(8), back.Gap(8)).Gap(top: 8, right: 5));
            else
            {
                title.style.alignSelf = Align.FlexStart;
                sheet = Ui.Column(title, Ui.Row(score, name.Gap(10)).Gap(top: 2), draw.Gap(top: 12), purse.Gap(top: 10), go.Gap(top: 12, right: 5));
            }
            var i = 0;
            foreach (var e in sheet.Children()) e.Slide(i % 2 == 0 ? -60 : 60, 0, 0.34f, 0.06f * i++);
            if (Lying) Add(sheet.Size(wide).Pin(right: 4, bottom: 4));
            else
            {
                Add(sheet.Size(wide).Pin((app.Size.x - 28 - wide) / 2, null, null, 6));
                Add(Round("chevronLeft", () => app.Go(new Home(app))).Pin(0, 0));
            }
            Cover = Lying ? new Vector2(0.56f, 0) : new Vector2(0, 0.56f);
        }
        /// <summary>刚打完的是哪一轮</summary>
        static string CupsBefore(Run run) => Say(CupRules.RoundName[Mathf.Max(0, run.Rounds - 1)]);
    }
}
