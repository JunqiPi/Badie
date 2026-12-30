#if !BADIE_CN
using System.Collections.Generic;
using Badie.App;

namespace Badie.Editor
{
    /// <summary>假的收款：三包，买了马上到账</summary>
    public static partial class Fakes
    {
        static partial void Points()
        {
            var packs = new Dictionary<string, int> { ["rsvp.badie.game.points.1000"] = 3000, ["rsvp.badie.game.points.3000"] = 8000, ["rsvp.badie.game.points.7500"] = 18000 };
            On["game-apple"] = body =>
            {
                if (body == null)
                {
                    var list = new List<object>();
                    foreach (var p in packs) list.Add(Json.Of(("id", p.Key), ("points", p.Value)));
                    return Json.Of(("products", list), ("limit", false));
                }
                var n = packs[body.Text("transaction")];
                // 账号那边记着的点数也跟着加
                var save = On["game_finish"](Json.Read(Json.Write(Json.Of(("p_points", n)))));
                return Json.Of(("state", "paid"), ("points", n), ("mine", true), ("save", save));
            };
            On["game_orders_mine"] = _ => new List<object>
            {
                Json.Of(("id", "ap_2000000123456789"), ("points", 3000), ("amount", 499), ("currency", "USD"), ("paid_at", "2026-12-27T18:20:00+00:00"), ("back", 0), ("refunded", false), ("returnable", false), ("store", "apple")),
                Json.Of(("id", "cs_live_00000000001"), ("points", 1000), ("amount", 199), ("currency", "USD"), ("paid_at", "2026-12-20T03:00:00+00:00"), ("back", 0), ("refunded", false), ("returnable", true)),
                Json.Of(("id", "ap_2000000123450000"), ("points", 1000), ("amount", 300), ("currency", "JPY"), ("paid_at", "2026-12-02T03:00:00+00:00"), ("back", 1000), ("refunded", true), ("returnable", false), ("store", "apple")),
            };
        }
    }
}
#endif
