#if !BADIE_CN
using System;
using System.Collections.Generic;
using Badie.App;

namespace Badie.Editor
{
    /// <summary>
    /// 假的账号和云存档：打开就是登录着的（加 -guest 从没登录开始，-new 是还没起昵称的新人，-flaky 第一场报上去了但没收到回答）。
    /// 点数、买东西、练能力照服务器的规矩记在内存里
    /// </summary>
    public static partial class Fakes
    {
        static partial void Account()
        {
            var args = Environment.GetCommandLineArgs();
            bool Asked(string what) => Array.IndexOf(args, what) >= 0;
            var (points, open, owned, beaten) = (0, 1, new List<object>(), new List<object>());
            var (trained, reps, outfit, drills, cups) = (new Dictionary<string, object>(), new Dictionary<string, object>(), new Dictionary<string, object>(), new Dictionary<string, object>(), new Dictionary<string, object>());
            var (made, nick) = (false, Asked("-new") ? "" : "Momo");
            object Paper() => Json.Of(("points", points), ("owed", 0), ("owned", owned), ("trained", trained), ("reps", reps), ("drills", drills), ("cups", cups), ("outfit", outfit), ("open", open), ("beaten", beaten));

            object token = Json.Of(("access_token", "fake"), ("refresh_token", "fake"), ("expires_in", 360000), ("user", Json.Of(("id", "00000000-0000-4000-8000-000000000001"), ("email", "player@example.com"))));
            On["token"] = _ => token;
            On["signup"] = _ => Json.Of(("id", "new"), ("identities", new List<object> { Json.Of(("provider", "email")) }));
            On["resend"] = _ => Json.Of();
            On["verify"] = _ =>
            {
                nick = "";
                return token;
            };
            On["logout"] = _ => null;
            On["user"] = _ => Json.Of(("app_metadata", Json.Of(("providers", new List<object> { "apple" }))));
            On["profiles"] = body =>
            {
                if (body != null) nick = body.Text("nickname");
                return nick == "" ? new List<object>() : new List<object> { Json.Of(("nickname", nick)) };
            };
            On["game_open"] = body =>
            {
                if (!made) (made, points, open, beaten) = (true, body.Int("p_points"), body.Int("p_open", 1), body.List("p_beaten"));
                return Paper();
            };
            On["game_finish"] = body =>
            {
                points += body.Int("p_points");
                UnityEngine.Debug.Log($"BADIE 假服务器记了一场 +{body.Int("p_points")}，现在 {points}");
                return Paper();
            };
            // 领取、抽奖给的点数和东西
            On["fake_give"] = raw =>
            {
                var body = Json.Read(Json.Write(raw));
                points += body.Int("points");
                if (body.Text("item") != "") owned.Add(body.Text("item"));
                return Paper();
            };
            if (Asked("-flaky"))
            {
                var (open_, cut) = (On["game_open"], 0);
                On["game_open"] = body =>
                {
                    if (cut++ > 0) return open_(body);
                    var real = Cloud.Fake;
                    Cloud.Fake = (path, x) =>
                    {
                        var a = real(path, x);
                        return path.EndsWith("game_finish") && cut++ < 100 && (cut = 100) > 0 ? new Answer { Code = "offline", Unsure = true } : a;
                    };
                    return open_(body);
                };
            }
            On["game_cup"] = On["game_drill"] = On["game_habit"] = _ => Paper();
            On["game_wear"] = body =>
            {
                outfit = body.Map("p_outfit");
                return Paper();
            };
            On["game_buy"] = body =>
            {
                var (key, id) = (body.Text("p_item").Split(':')[0], body.Text("p_item").Split(':')[1]);
                points -= key is "top" or "bottom" or "dye" ? Badie.Rules.FeaturesRules.Cost(body.Text("p_item")) : key == "string" ? Badie.Rules.StringRules.CordOf(id).Price : Array.Find(Shelf.All, s => s.Key == key).Price(id);
                owned.Add(body.Text("p_item"));
                return Paper();
            };
            On["game_train"] = body =>
            {
                foreach (var k in body.Map("p_add").Keys)
                {
                    points -= 1;
                    trained[k] = trained.TryGetValue(k, out var n) ? (double)n + 1 : 1.0;
                }
                return Paper();
            };
            On["apple-revoke"] = On["set_avatar"] = On["set_card_photo"] = On["delete_account"] = _ => null;
            On["avatars"] = _ => new List<object>();
            if (Asked("-guest") || Asked("-new")) return;
            // 接上假服务器再登录，不往电脑里存令牌
            Cloud.Fake = (_, _) => null;
            Cloud.Enter(token);
        }
    }
}
#endif
