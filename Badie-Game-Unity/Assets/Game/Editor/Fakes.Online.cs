#if !BADIE_CN
using System;
using System.Collections.Generic;
using Badie.App;
using Badie.Rules;

namespace Badie.Editor
{
    /// <summary>
    /// 假的联机服务器：榜、名片、战绩、找对手。截图和自动测试用，里面的名字都是编的。
    /// 环境变量 BADIE_NET：house 配到电脑（默认配到克隆体）；live 配到真人——对面是同一个进程里的另一个房间，自己会打
    /// </summary>
    public static partial class Fakes
    {
        static readonly string[] people = { "Mei", "Arjun", "Sofia", "Kento", "Nadia", "Bao", "Lucas", "Hana", "Omar", "Priya", "Jonas", "Yuki", "Tran", "Elif", "Marco", "Siti" };
        static object Stands(int rating, int wins, int losses, int rank) => Json.Of(("rating", rating), ("level", Math.Min(9, rating / 100 + 1)), ("peak", rating), ("wins", wins), ("losses", losses), ("rank", rank));
        static Dictionary<string, object> Worn(string player, string racket, string shirt) => Json.Of(("player", player), ("racket", racket), ("shirt", shirt), ("shoes", "court"), ("string", "house"), ("tension", 26));
        static int sought;

        static partial void Online()
        {
            On["my_friends"] = _ => Json.Of(("friends", new List<object> {
                Json.Of(("id", "friend-a"), ("nickname", people[0])), Json.Of(("id", "friend-b"), ("nickname", people[1])) }));
            On["my_threads"] = _ => new List<object> {
                Json.Of(("kind", "dm"), ("id", "friend-b"), ("last", Json.Of(("body", Badie.App.Online.LinkOf("demoabcd")), ("created_at", DateTimeOffset.UtcNow.ToString("O"))))) };
            On["send_message"] = _ => 1;
            On["game_standing"] = _ => Json.Of(("rating", 342), ("level", 4), ("peak", 360), ("wins", 18), ("losses", 11), ("rank", 7), ("prize", Json.Of(("week", "2026-12-21"), ("place", 2), ("points", 400))));
            On["game_climb"] = _ => Stands(342, 18, 11, 7);
            On["game_unseek"] = _ => null;
            On["game_again"] = _ => Json.Of();
            On["game_duel_end"] = b =>
            {
                b = Json.Read(Json.Write(b));
                var won = b.Text("p_how") == "they_left" || b.Num("p_mine") > b.Num("p_theirs");
                var o = Json.Of(("rating", won ? 361 : 333), ("level", 4), ("peak", 361), ("wins", 19), ("losses", 11), ("rank", 6), ("change", won ? 19 : -9));
                return o;
            };
            On["game_seek"] = b =>
            {
                if (++sought % 3 != 0) return Json.Of(("waiting", true));
                var way = Environment.GetEnvironmentVariable("BADIE_NET");
                if (way == "live")
                {
                    Other.Join("fakeroom");
                    return Json.Of(("duel", "d1"), ("room", "fakeroom"), ("host", true), ("name", "Kento"), ("theirs", Stands(415, 30, 22, 4)), ("casual", b.Flag("p_casual")));
                }
                if (way == "house") return Json.Of(("duel", "d2"), ("house", 5), ("casual", b.Flag("p_casual")));
                return Json.Of(("duel", "d3"), ("name", "Mei"), ("theirs", Stands(388, 25, 20, 5)), ("casual", b.Flag("p_casual")), ("clone", Json.Of(("outfit", Worn("you", "heavy", "own")), ("trained", Json.Of(("power", 8))), ("habit", Json.Of(("smash", 0.5), ("clear", 0.3), ("drop", 0.2))))));
            };
            On["game_board"] = b =>
            {
                var kind = b.Text("p_kind");
                var rows = new List<object>();
                var n = kind == "friends" ? 4 : people.Length;
                for (var i = 0; i < n; i++)
                {
                    var rating = 1130 - i * 63;
                    rows.Add(Json.Of(("rank", i + 1), ("name", i == 6 ? "Robin" : people[i]), ("level", Math.Min(9, rating / 100 + 1)), ("rating", rating), ("week", 260 - i * 15), ("card", "c" + i), ("me", i == 6 && kind != "friends"), ("medal", i < 3 ? (object)(i + 1) : null)));
                }
                return Json.Of(("rows", rows), ("near", new List<object>()), ("ends", DateTime.UtcNow.AddDays(4.5).ToString("o")));
            };
            On["game_card"] = b =>
            {
                var i = int.Parse(b.Text("p_card").Substring(1));
                var me = i == 6;
                return Json.Of(("name", me ? "Robin" : people[i]), ("me", me), ("rating", 1130 - i * 63), ("level", Math.Min(9, (1130 - i * 63) / 100 + 1)), ("peak", 1130), ("wins", 41), ("losses", 23), ("rank", i + 1),
                    ("outfit", Worn(i % 2 == 0 ? "li" : "you", "even", "own")), ("trained", Json.Of(("power", 10), ("speed", 6))), ("habit", Json.Of(("smash", 0.52), ("soft", 0.6), ("cross", 0.4))), ("medals", 3), ("form", new List<object> { true, false, true, true, true }));
            };
            On["game_history"] = _ => new List<object>
            {
                Json.Of(("at", "2026-12-28T10:00:00Z"), ("name", "Mei"), ("house", null), ("clone", true), ("won", true), ("mine", 11), ("theirs", 7), ("change", 14)),
                Json.Of(("at", "2026-12-28T09:40:00Z"), ("name", "Kento"), ("house", null), ("clone", false), ("won", false), ("mine", 8), ("theirs", 11), ("change", -9)),
                Json.Of(("at", "2026-12-27T21:12:00Z"), ("name", null), ("house", 4), ("clone", false), ("won", true), ("mine", 11), ("theirs", 5), ("change", 12)),
            };
        }

        /// <summary>对面那个人：另一个房间，用同一套规则自己打。只为了在一台电脑上把整条路走一遍</summary>
        public sealed class Other : IRoom
        {
            static Other now;
            Room room;
            Match match;
            double? when;
            readonly Random luck = new(3);
            readonly Friend me = new() { Name = "Kento", Outfit = new Outfit { Player = "kirito" } };

            /// <summary>环境变量 BADIE_QUIET=几：打到第几秒以后不出声，看断线怎么显示</summary>
            static float Hush => float.TryParse(Environment.GetEnvironmentVariable("BADIE_QUIET"), out var x) ? x : float.PositiveInfinity;
            float since;

            public static void Join(string code)
            {
                now = new Other();
                now.room = new Room(code, false, now.me, 11, now, (c, hear, up, _) => new Loop(c, hear, up));
                if (!pulse) pulse = new UnityEngine.GameObject("other").AddComponent<Pulse>();
            }
            static Pulse pulse;
            sealed class Pulse : UnityEngine.MonoBehaviour
            {
                void Update() => now.Tick(Badie.App.App.Step);
            }

            void Tick(float dt)
            {
                if (match != null) since += dt;
                if (since > Hush) return;
                room.Tick();
                if (match == null) return;
                match.Step(Math.Min(0.05, dt));
                foreach (var e in match.Take()) if (e.Kind == EventKind.Hit) when = null;
                if (match.Phase == Phase.Ready && match.Server == 1 && match.Wait <= 0) match.Press(Intent.Deep, luck.NextDouble() * 2 - 1);
                if (match.Phase == Phase.Rally && match.Hitter == -1 && match.Me.Swing == null && match.Me.Contact is { } c)
                {
                    when ??= c.T + (luck.NextDouble() - 0.5) * 0.24;
                    if (match.Since >= when) match.Press(c.Incoming > 25 ? Intent.Soft : c.P.Y > 2.1 && c.P.Z < 5 ? Intent.Attack : Intent.Deep, match.Foe.Body.R > 0 ? 0.9 : -0.9);
                }
                foreach (var w in match.Wires) room.Send(w);
                match.Wires.Clear();
                if (match.Phase == Phase.Over && room.Playing)
                {
                    room.Playing = false;
                    room.Say(1);
                }
            }

            public void Joined(Friend f, int target)
            {
                var even = RatingsRules.Level(RosterRules.RatingsOf(f.Outfit), CloneRules.Even);
                match = new Match(new Rival { Hand = RosterRules.PlayerOf(f.Outfit.Player).Hand, Skill = RatingsRules.SkillOf(even) }, new Badie.Rules.Options { Target = target, Online = true, First = false, Random = luck.NextDouble, Human = RosterRules.HumanSkill(RatingsRules.Level(RosterRules.RatingsOf(me.Outfit), CloneRules.Even), me.Outfit.Player) });
                room.Playing = true;
                room.Say(0);
            }
            public void Left(bool me) => match = null;
            public void Full() { }
            public void Failed() { }
            public void Again() { }
            public void Wire(in Wire w) => match?.Receive(w);
            public void Lag(double seconds)
            {
                if (match != null) match.Lag = seconds;
            }
            public void Say(int n) { }
            public Going? Back(bool fresh) => null;
            public void Resumed(Friend friend, int target, Going going) { }
            public void Quiet(int seconds) { }
            public void Sit(string seat) { }
        }
    }
}
#endif
