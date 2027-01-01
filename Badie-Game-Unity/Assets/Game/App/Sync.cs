#if !BADIE_CN
using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using Badie.Rules;
using static Badie.App.T;

namespace Badie.App
{
    /// <summary>
    /// 云存档：登录以后点数、买的东西、练的能力都以服务器为准（网页版 gameSave.ts 同一套函数）。
    /// 打完一场先在手机上加好，再排队报上去；断网就留着，连上了按先后补。没登录什么都不报，点数在手机上攒着，登录时带过去
    /// </summary>
    public static class Sync
    {
        static App app;
        static Save Save => app.Save;
        static bool busy, waiting;
        static Task run = Task.CompletedTask;
        /// <summary>正在报的那一件</summary>
        static Save.Owed now;
        /// <summary>上一场、上一次训练是什么时候报的：服务器 20 秒内不收第二场，训练是 12 秒</summary>
        static DateTime finished, drilled, asked;
        static int tries;

        /// <summary>登录了，而且手机上的存档已经是这个账号的</summary>
        public static bool On => app && Cloud.In && Save.Who == Cloud.User;
        /// <summary>这个账号还没起过昵称（刚用 Apple 注册的）</summary>
        public static bool Nameless { get; private set; }

        /// <summary>打开 App</summary>
        public static void Wake(App to)
        {
            app = to;
            (busy, waiting, now, tries, Nameless) = (false, false, null, 0, false);
            (finished, drilled, asked) = (default, default, default);
            // 上次没报完就关了：不知道最后一次是几时报的，当作刚刚
            if (Save.Queue.Exists(x => x.Do == "game_finish")) finished = DateTime.UtcNow;
            Save.Dressed = Wear;
            Cloud.Changed += Switched;
            Cloud.Wake();
            Switched();
        }
        public static void Sleep() => Cloud.Changed -= Switched;
        /// <summary>从后台回来：别的手机、网页上可能打过</summary>
        public static void Back()
        {
            if (On && (DateTime.UtcNow - asked).TotalSeconds > 60) _ = Refresh();
        }

        /// <summary>登录、退出、换人</summary>
        static void Switched()
        {
            Nameless = false;
            if (!Cloud.In)
            {
                if (Save.Guest || Save.Local) return;
                Save.Forget(false);
                app.Fresh();
                return;
            }
            if (Save.Who != Cloud.User)
            {
#if UNITY_STANDALONE && !UNITY_EDITOR
                // 测试账号的点数和东西不带进真账号
                if (!Save.Guest) Save.Forget(false);
#else
                if (!Save.Guest && !Save.Local) Save.Forget(false);
#endif
                // 没登录时攒的点数、打到第几级一起带过去。服务器只在第一次建存档时收点数
                var p = Save.Progress;
                (Save.Who, Save.Nick, Save.Seen) = (Cloud.User, "", "");
                Save.Queue.Insert(0, new Save.Owed
                {
                    Do = "game_open", Who = Cloud.User, Points = Save.Points,
                    Body = Json.Write(Json.Of(("p_points", Save.Points), ("p_open", p.Open), ("p_beaten", p.Beaten.ConvertAll(x => (object)x)))),
                });
                // 第一球送的拍子、没登录时打出来的等级：紧跟着报
                if (Save.Starter != "") Save.Queue.Insert(1, new Save.Owed { Do = "game_starter", Who = Cloud.User, Body = Gifted });
                // 没登录时做的任务、攒的抽奖券。服务器也只收一次
                Save.Queue.Add(new Save.Owed { Do = "game_today", Who = Cloud.User, Body = Json.Write(Json.Of(("p_from", Dailies.Written))) });
                Save.Keep();
                _ = Send();
            }
            else _ = Refresh();
        }

        /// <summary>重新读一次存档（先把没报的报完）。读到了返回 true</summary>
        public static async Task<bool> Refresh()
        {
            if (!On) return false;
            if (!Save.Queue.Exists(x => x.Do == "game_open" && x.Who == Save.Who && x != now)) Put("game_open", "{}");
            Today();
            await Send();
            return On && !Save.Queue.Exists(x => x.Do == "game_open" && x.Who == Save.Who);
        }

        /// <summary>服务器给了新的存档：点数到了、排位打完了</summary>
        public static void Got(object data, bool dress = false)
        {
            if (!data.Has("points")) return;
            var (seen, points) = (Save.Seen, Save.Points);
            Save.Take(data, dress && !app.Playing);
            if (seen != Save.Seen || points != Save.Points) app.Fresh();
        }

        static string Gifted => Json.Write(Json.Of(("p_racket", Save.Starter), ("p_rating", Save.Rating)));

        // ———— 报上去

        /// <summary>赢下第一球，挑了一把拍子</summary>
        public static void Gift()
        {
            if (!On) return;
            Put("game_starter", Gifted);
            _ = Send();
        }

        /// <summary>打完一场和电脑的比赛。点数已经加在手机上了</summary>
        public static void Finished(Bout b)
        {
            if (!On) return;
            var m = b.Match;
            if (b.Log.Habit is { } h) _ = Cloud.Rpc("game_habit", ("p_habit", Write(h)));
            Put("game_finish", Json.Write(Json.Of(("p_level", b.Rival.Level), ("p_mine", m.Score(1)), ("p_theirs", m.Score(-1)), ("p_target", m.Target), ("p_points", b.Earned))), b.Earned);
            var t = b.Stats;
            Put("game_tally", Json.Write(Json.Of(("p_mine", t.Mine), ("p_theirs", t.Theirs), ("p_target", t.Target), ("p_smashes", t.Smashes), ("p_nets", t.Nets), ("p_rally", t.Rally), ("p_online", t.Online))));
            if (b.Cup != null && CupRules.Place(b.Cup) is var place and > 0) Put("game_cup", Json.Write(Json.Of(("p_cup", b.Cup.Cup), ("p_place", place), ("p_target", m.Target))), b.Purse);
            _ = Send();
        }
        /// <summary>练完十个</summary>
        public static void Practised(DrillId id, int level, int hits)
        {
            if (!On) return;
            Put("game_drill", Json.Write(Json.Of(("p_drill", id.ToString().ToLowerInvariant()), ("p_level", level), ("p_hits", hits))));
            Today();
            _ = Send();
        }
        /// <summary>问一次今天的任务。训练不用另外报，服务器自己看得到</summary>
        static void Today()
        {
            Save.Queue.RemoveAll(x => x.Do == "game_today" && x.Body == "{}" && x.Who == Save.Who && x != now);
            Put("game_today", "{}");
        }
        /// <summary>换了衣服：只报最后穿的那一身</summary>
        static void Wear()
        {
            if (!On) return;
            Save.Queue.RemoveAll(x => x.Do == "game_wear" && x.Who == Save.Who && x != now);
            Put("game_wear", Save.Worn);
            _ = Send();
        }
        static object Write(in Habit h)
        {
            var all = new Dictionary<string, object>();
            foreach (var (k, v) in new[] { ("clear", h.Clear), ("drop", h.Drop), ("smash", h.Smash), ("lift", h.Lift), ("soft", h.Soft), ("drive", h.Drive), ("jump", h.Jump), ("cross", h.Cross), ("body", h.Body), ("hold", h.Hold), ("good", h.Good) })
                if (v is { } n) all[k] = n;
            return all;
        }

        static void Put(string what, string body, int points = 0)
        {
            Save.Queue.Add(new Save.Owed { Do = what, Body = body, Who = Save.Who, Points = points });
            Save.Keep();
        }
        static Task Send()
        {
            if (busy) return run;
            busy = true;
            return run = Run();
        }

        /// <summary>连不上、服务器忙：这一件留着。别的回答都算数，不收的就丢掉</summary>
        static bool Down(Answer a) => a.Offline || a.Status is 401 or 408 or 429 or >= 500;

        static async Task Run()
        {
            var mine = app;
            try
            {
                while (mine && mine == App.One && On && Save.Queue.Find(q => q.Who == Save.Who) is { } x)
                {
                    var since = (DateTime.UtcNow - (x.Do == "game_finish" ? finished : drilled)).TotalSeconds;
                    var gap = x.Do == "game_finish" ? 21 - since : x.Do == "game_drill" ? 12.5 - since : 0;
                    if (gap > 0 && Cloud.Fake == null)
                    {
                        await Task.Delay(TimeSpan.FromSeconds(gap));
                        continue;
                    }
                    now = x;
                    // 上次发出去没等到回答：先看服务器记上了没有，记上了就不再报
                    if (x.Asked && x.Do is not ("game_open" or "game_wear" or "game_today" or "game_tally"))
                    {
                        var was = await Cloud.Rpc("game_open");
                        if (Gone(mine, x)) return;
                        if (Down(was))
                        {
                            Later();
                            return;
                        }
                        x.Asked = false;
                        if (was.Ok && Save.Seen != "" && Json.Write(was.Data) != Save.Seen)
                        {
                            Save.Queue.Remove(x);
                            Got(was.Data);
                            continue;
                        }
                    }
                    var a = await Cloud.Ask("POST", "/rest/v1/rpc/" + x.Do, Json.Read(x.Body));
                    if (x.Do == "game_finish") finished = DateTime.UtcNow;
                    if (x.Do == "game_drill") drilled = DateTime.UtcNow;
                    if (Gone(mine, x, a.Ok)) return;
                    if (Down(a))
                    {
                        x.Asked |= a.Unsure || a.Status >= 500;
                        Save.Keep();
                        Later();
                        return;
                    }
                    tries = 0;
                    Save.Queue.Remove(x);
                    now = null;
                    if (x.Do == "game_open") asked = DateTime.UtcNow;
                    // 还有没报的衣服：身上这件比账号里的新
                    if (a.Ok && a.Data.Has("daily")) Day(a.Data);
                    else if (a.Ok && a.Data.Has("points")) Got(a.Data, x.Do == "game_open" && !Save.Queue.Exists(q => q.Do == "game_wear" && q.Who == Save.Who));
                    // 不收的，点数按服务器上次说的
                    else if (x.Points != 0 && Json.Read(Save.Seen) is { } seen) Got(seen);
                    else Save.Keep();
                    if (x.Do == "game_open" && Save.Nick == "") await Named();
                }
            }
            catch (Exception e)
            {
                UnityEngine.Debug.LogException(e);
            }
            finally
            {
                now = null;
                busy = false;
            }
        }
        /// <summary>等回答的时候退出了、换人了。done：那边已经记上了，别留着再报一次</summary>
        static bool Gone(App mine, Save.Owed x, bool done = false)
        {
            if (mine != App.One || !mine) return true;
            if (On && Save.Who == x.Who) return false;
            if (done) Save.Queue.Remove(x);
            Save.Keep();
            // 换上来的人自己的那一份还等着
            if (On) Later();
            return true;
        }
        /// <summary>过一会儿再试，越等越久，最多五分钟</summary>
        static async void Later()
        {
            if (waiting || Cloud.Fake != null) return;
            waiting = true;
            var mine = app;
            await Task.Delay(TimeSpan.FromSeconds(Math.Min(300, 10 * Math.Pow(2, tries++))));
            if (!mine || mine != App.One) return;
            waiting = false;
            if (On) _ = Send();
        }

        // ———— 花点数：要联网，服务器点头才算

        /// <summary>买一样：'player:nok'。返回错误文字；成了返回空</summary>
        public static async Task<string> Buy(string item, int price)
        {
            if (Save.Local)
            {
                Save.Points -= price;
                Save.Owned.Add(item);
                Save.Keep();
                return "";
            }
            var a = await Cloud.Rpc("game_buy", ("p_item", item));
            if (a.Ok) Take(a.Data);
            // 发出去没等到回答：看看买到了没有
            else if (a.Unsure) await Refresh();
            return a.Ok || Save.Owned.Contains(item) ? "" : Problem(a);
        }
        /// <summary>第 k 项加一点</summary>
        public static async Task<string> Train(int k, int cost)
        {
            if (Save.Local)
            {
                Save.Points -= cost;
                Save.Trained[k]++;
                Save.Keep();
                return "";
            }
            var was = Save.Trained[k];
            var a = await Cloud.Rpc("game_train", ("p_add", Json.Of((Save.Ability(k), 1))));
            if (a.Ok) Take(a.Data);
            else if (a.Unsure) await Refresh();
            return a.Ok || Save.Trained[k] > was ? "" : Problem(a);
        }
        /// <summary>领取。返回领到了什么；没成的话带一句错误文字</summary>
        public static async Task<(Haul Got, string Wrong)> Claim()
        {
            if (Save.Local || Save.Guest) return (Dailies.Claim(), "");
            // 先把打完的几场报上去，不然服务器不知道任务做完了
            await Send();
            if (!On) return (null, Say("Something went wrong. Try again."));
            var due = Dailies.Due;
            var a = await Cloud.Rpc("game_claim");
            if (a.Ok)
            {
                Take(a.Data.At("save"));
                Day(a.Data, true);
                var h = new Haul { Points = a.Data.Map("got").Int("points"), Tickets = a.Data.Map("got").Int("tickets") };
                foreach (var x in a.Data.Map("got").List("items")) if (x is string id) h.Items.Add(id);
                return (h, "");
            }
            // 没等到回答：再问一次。没有可领的了，就是刚才已经到手了
            if (a.Unsure && await Refresh() && !Dailies.Due.Any) return (due, "");
            return (null, Problem(a));
        }
        /// <summary>抽 count 次。没等到回答就拿同一个数再问一次，服务器不会多抽</summary>
        public static async Task<(List<Drop> Got, string Wrong)> Draw(int count)
        {
            if (Save.Local) return (Dailies.Draw(count), "");
            var seen = Save.Daily.draws;
            Answer a = null;
            for (var i = 0; i < 2 && (i == 0 || a.Unsure); i++) a = await Cloud.Rpc("game_draw", ("p_count", count), ("p_seen", seen));
            if (!a.Ok || !On) return (null, Problem(a));
            Take(a.Data.At("save"));
            Day(a.Data, true);
            return (a.Data.List("drops").ConvertAll(x => new Drop { Grade = x.Int("grade"), Points = x.Int("points"), Item = x.Text("item") }), "");
        }
        /// <summary>服务器说的任务和券。还有没报上去的比赛、训练：手机上数的比较新，先不换。quiet：那一页自己会重画</summary>
        static void Day(object data, bool quiet = false)
        {
            if (!On || data.At("daily") is not { } d || Save.Queue.Exists(q => q.Who == Save.Who && q.Do is "game_tally" or "game_drill")) return;
            var was = Json.Write(Dailies.Written);
            Save.TakeDaily(d);
            if (!quiet && was != Json.Write(Dailies.Written)) app.Fresh();
        }

        static void Take(object data)
        {
            if (On && data.Has("points")) Save.Take(data, false);
        }

        /// <summary>哪里不对，说成人话</summary>
        public static string Problem(Answer a) => a.Offline ? Say("Couldn’t connect. Check your network and try again.") : a.Code switch
        {
            // 手机上看着够、服务器说不够：有几场还没报上去
            "not_enough_points" => Save.Queue.Exists(x => x.Points > 0) ? Say("Something went wrong. Try again in a moment.") : Say("Not enough points"),
            // 服务器还没上这样东西的价钱
            "unknown_item" => Say("Not on sale yet."),
            "invalid_credentials" => Say("Wrong email or password. If you used to sign in with an email code, tap “Forgot password?” to set one."),
            "email_not_confirmed" => Say("Confirm your email first: enter the code we sent when you signed up, or send a new one."),
            "email_address_invalid" => Say("That email address doesn’t look right."),
            "weak_password" => Say("Use at least {n} characters.", ("n", 8)),
            "over_email_send_rate_limit" or "over_request_rate_limit" => Say("Too many tries. Wait a minute, then try again."),
            "admin_account" => Say("Admin accounts can’t be deleted here. Ask another admin to remove your access first."),
            _ => a.Status == 429 ? Say("Too many tries. Wait a minute, then try again.") : Say("Something went wrong. Try again."),
        };

        // ———— 昵称

        /// <summary>问一次昵称。没起过返回 false；问不到当作起过了，不挡着人</summary>
        public static async Task<bool> Named()
        {
            if (!On) return true;
            if (Save.Nick != "") return true;
            var who = Cloud.User;
            var a = await Cloud.Get("profiles?select=nickname&id=eq." + who);
            if (!a.Ok || !On || who != Cloud.User || a.Data is not List<object> list) return true;
            Nameless = list.Count == 0;
            if (Nameless) return false;
            Save.Nick = list[0].Text("nickname");
            Save.Keep();
            return true;
        }
        /// <summary>起昵称：和 Badie 的 iPhone App 一样，建一份资料。返回错误文字；成了返回空</summary>
        public static async Task<string> Name(string nick, string country)
        {
            var a = await Cloud.Ask("POST", "/rest/v1/profiles", Json.Of(("id", Cloud.User), ("nickname", nick), ("country_code", country)));
            // 409：已经有了（在别的地方刚建好）
            if (!a.Ok && a.Status != 409) return a.Status == 400 ? Say("Couldn’t save. Try a different nickname.") : Problem(a);
            (Nameless, Save.Nick) = (false, a.Ok ? nick : "");
            Save.Keep();
            if (!a.Ok) await Named();
            return "";
        }
    }
}
#endif
