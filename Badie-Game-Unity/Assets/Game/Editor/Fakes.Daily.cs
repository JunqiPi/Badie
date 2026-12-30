#if !BADIE_CN
using System;
using System.Collections.Generic;
using Badie.App;
using Badie.Rules;

namespace Badie.Editor
{
    /// <summary>
    /// 假的每日任务、奖励路、抽奖：照迁移 20270117 的规矩记在内存里。
    /// -tickets 几张券，-xp 多少赛季分，-grade 0–3 每次都抽到这一档（看演出用）
    /// -guest 没登录的样子：手机上攒着 -tickets 那么多待领的券
    /// </summary>
    public static partial class Fakes
    {
        static partial void Daily()
        {
            var args = Environment.GetCommandLineArgs();
            int Number(string what, int or) => Array.IndexOf(args, what) is var i and >= 0 && i + 1 < args.Length && int.TryParse(args[i + 1], out var n) ? n : or;
            var (grade, luck) = (Number("-grade", -1), new Random(4));
            var b = new DailyBook { tickets = Number("-tickets", 0) };
            var (last, first) = (new List<object>(), true);
            if (Array.IndexOf(args, "-guest") >= 0)
            {
                var save = new Save(App.App.Slot) { Who = "" };
                save.Daily.coupons = b.tickets;
                save.Keep();
            }
            void Roll()
            {
                DailyRules.Roll(b, DailyRules.Day(DateTime.UtcNow), true, 1);
                if (first && Number("-xp", 0) is var xp and > 0) b.xp = xp;
                first = false;
            }
            object Book() => Json.Of(("day", b.day), ("season", b.season), ("quests", All(b.quests)), ("have", All(b.have)), ("taken", All(b.taken)), ("full", b.full), ("played", b.played), ("stamped", b.stamped),
                ("week", b.week), ("xp", b.xp), ("today", b.today), ("road", b.road), ("level", b.level), ("reach", 1), ("points", b.points), ("coupons", b.coupons), ("gifts", All(b.gifts)), ("tickets", b.tickets),
                ("draws", b.draws), ("epic", b.epic), ("legend", b.legend));
            List<object> All<T>(T[] of) => new List<T>(of).ConvertAll(x => (object)x);
            bool Has(string item) => On["game_open"](Json.Of()).List("owned").Contains(item);
            void Give(int points, string item) => On["fake_give"](Json.Of(("points", points), ("item", item)));

            On["game_today"] = _ =>
            {
                Roll();
                return Json.Of(("daily", Book()));
            };
            On["game_tally"] = x =>
            {
                Roll();
                DailyRules.Played(b, new MatchStats { Won = x.Int("p_mine") > x.Int("p_theirs"), Mine = x.Int("p_mine"), Theirs = x.Int("p_theirs"), Target = x.Int("p_target"), Smashes = x.Int("p_smashes"), Nets = x.Int("p_nets"), Rally = x.Int("p_rally"), Online = x.Flag("p_online") }, DailyRules.Weekend(DateTime.UtcNow));
                return Json.Of(("daily", Book()));
            };
            On["game_claim"] = _ =>
            {
                Roll();
                var h = DailyRules.Claim(b, 1, Has);
                Give(h.Points, "");
                foreach (var x in h.Items) Give(0, x);
                return Json.Of(("save", On["game_open"](Json.Of())), ("daily", Book()), ("got", Json.Of(("points", h.Points), ("tickets", h.Tickets), ("items", All(h.Items.ToArray())))));
            };
            On["game_draw"] = raw =>
            {
                var x = Json.Read(Json.Write(raw));
                Roll();
                if (x.Int("p_seen") >= b.draws)
                {
                    last.Clear();
                    for (var i = 0; i < x.Int("p_count"); i++)
                    {
                        // 指定了档位：只有第一次的随机数是挑档的
                        var once = grade >= 0 ? new[] { 0.99, 0.2, 0.05, 0.001 }[grade] : -1;
                        double Luck()
                        {
                            var u = once >= 0 ? once : luck.NextDouble();
                            once = -1;
                            return u;
                        }
                        var d = DrawRules.Draw(b, Luck, Has);
                        Give(d.Points, d.Item);
                        last.Add(Json.Of(("item", d.Item), ("grade", d.Grade), ("points", d.Points)));
                    }
                }
                return Json.Of(("save", On["game_open"](Json.Of())), ("daily", Book()), ("drops", last));
            };
        }
    }
}
#endif
