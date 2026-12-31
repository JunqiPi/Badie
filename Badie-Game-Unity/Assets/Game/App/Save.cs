using System;
using System.Collections.Generic;
using Badie.Rules;
using UnityEngine;

namespace Badie.App
{
    /// <summary>这台手机上存着的：打到第几级、穿什么、有多少点数、练了多少</summary>
    public sealed class Save
    {
        [Serializable]
        class Paper
        {
            public string starter = "";
            public int rating, open = 1, smash, rally, wins, losses, days, target = 11, points, tips, aimed;
            public int[] beaten = { };
            public string last = "", player = "you", racket = "even", cord = "house", shoes = "court", shirt = "own", win = "monkey", face = "", court = "neon", view = "behind", steer = "both";
            public string[] owned = { };
            public int[] trained = new int[Ratings.Count], reps = new int[Ratings.Count], drills = new int[24];
            public bool taught, muted, still, drilled, plain, hushed, quiet;
            public int tension = StringRules.Usual;
            public Run[] runs = { };
            public Trophy[] trophies = { };
            public string who = "", nick = "", seen = "";
            public Owed[] queue = { };
            public DailyBook daily = new();
            public string[] told = { };
        }

        /// <summary>还没报给服务器的一件事。断网时先记着，按先后补报</summary>
        [Serializable]
        public sealed class Owed
        {
            /// <summary>哪个函数、发什么、谁的</summary>
            public string Do = "", Body = "", Who = "";
            /// <summary>已经按这件事加减过的点数</summary>
            public int Points;
            /// <summary>发过一次、没等到回答：再发以前先看看服务器是不是已经记上了</summary>
            public bool Asked;
        }
        /// <summary>点数、买的东西、练的能力是哪个账号的；空的 = 没登录</summary>
        public string Who = "";
        /// <summary>账号的昵称</summary>
        public string Nick = "";
        /// <summary>服务器上次回答的存档，原样</summary>
        public string Seen = "";
        public readonly List<Owed> Queue = new();
#if BADIE_CN
        // 国内版没有账号：能买能练，全在这台手机上算
        public bool Guest => false;
        public bool Local => true;
#else
        public bool Guest => Who == "";
        /// <summary>自动测试用的假账号：能买能练，全在这台机器上算</summary>
        public bool Local => Who == "pilot";
#endif
        /// <summary>登录了的人换了衣服、改了脸</summary>
        public Action Dressed;
        string worn;

        public Progress Progress = new();
        public Outfit Outfit = new();
        public Ratings Trained;
        /// <summary>练出来、还不够涨一点的那些，每项能力一个</summary>
        public readonly int[] Reps = new int[Ratings.Count];
        /// <summary>训练每项三档的最好成绩</summary>
        readonly int[] drills = new int[24];
        public readonly HashSet<string> Owned = new();
        public int Points, Target = 11, Tips, Aimed;
        /// <summary>看板娘说过的那几段，每段只说一次。“*” = 都当说过了（自动测试用）</summary>
        public readonly HashSet<string> Told = new();
        /// <summary>锦标赛：每一站正在打的（或者刚打完的）那次，关掉再开也在</summary>
        readonly List<Run> runs = new();
        /// <summary>每一站拿过几次冠军、最好第几</summary>
        public readonly List<Trophy> Trophies = new();
        public Run Run(string cup) => runs.Find(r => r.Cup == cup);
        public void Put(Run run)
        {
            runs.RemoveAll(r => r.Cup == run.Cup);
            runs.Add(run);
        }
        /// <summary>等级分，100 分一级。登录了以后跟着服务器的</summary>
        public int Rating;
        /// <summary>每日任务、奖励路、抽奖券。登录了跟着服务器的</summary>
        public DailyBook Daily = new();
        /// <summary>服务器说历史最高打到第几级：升级的券按这个给</summary>
        public int Reach = 1;
        /// <summary>赢下第一球挑的那把拍子，登录的时候报上去</summary>
        public string Starter = "";
        /// <summary>三种打法都教过了</summary>
        public bool Taught;
        /// <summary>新手关走过了（或者跳过了）</summary>
        public bool Drilled;
        /// <summary>怎么选落点</summary>
        public Steer Steer;
        public bool Muted;
        /// <summary>不要背景音乐，别的声音照响</summary>
        public bool Quiet;
        /// <summary>不要震动</summary>
        public bool Still;
        public bool FirstPerson;
        /// <summary>得分后那一条、打球中间的提示。设置里能关</summary>
        public bool Hints = true;
        /// <summary>打完一拍蹦出来的字：完美、太早、太晚。设置里能关</summary>
        public bool Feedback = true;
        /// <summary>存盘的名字。测试用别的名字，不碰真的</summary>
        readonly string slot;

        public Save(string slot = "badie")
        {
            this.slot = slot;
            var text = PlayerPrefs.GetString(slot, "");
            if (text == "") return;
            var p = JsonUtility.FromJson<Paper>(text);
            Progress = new Progress { Open = p.open, Smash = p.smash, Rally = p.rally, Wins = p.wins, Losses = p.losses, Days = p.days, Last = p.last, Beaten = new List<int>(p.beaten) };
            Outfit = new Outfit { Player = p.player, Racket = p.racket, String = StringRules.CordOf(p.cord).Id, Tension = StringRules.Pounds(p.tension), Shoes = p.shoes, Shirt = p.shirt, Win = p.win, Face = p.face, Court = KitRules.CourtOf(p.court).Id };
            for (var i = 0; i < Ratings.Count && i < p.trained.Length; i++) Trained[i] = p.trained[i];
            for (var i = 0; i < Reps.Length && i < p.reps.Length; i++) Reps[i] = p.reps[i];
            for (var i = 0; i < drills.Length && i < p.drills.Length; i++) drills[i] = p.drills[i];
            foreach (var x in p.owned) Owned.Add(x);
            Outfit.Face = FeaturesRules.Allowed(Outfit.Face, Owned.Contains);
            foreach (var r in p.runs) if (CupRules.Sound(r)) Put(r);
            foreach (var t in p.trophies) if (Array.Exists(CupRules.Cups, c => c.Id == t.Cup)) Trophies.Add(t);
            (Points, Target, Tips, Aimed, Taught, Muted, Still, FirstPerson, Hints, Feedback) = (p.points, p.target, p.tips, p.aimed, p.taught, p.muted, p.still, p.view == "first", !p.plain, !p.hushed);
            (Rating, Starter, Quiet) = (p.rating, p.starter ?? "", p.quiet);
            (Who, Nick, Seen, worn) = (p.who, p.nick, p.seen, Worn);
            if (Greet()) Keep();
            foreach (var x in p.queue) Queue.Add(x);
            foreach (var x in p.told ?? new string[0]) Told.Add(x);
            if (p.daily is { quests: { } q, have: { Length: 3 }, taken: { Length: 3 }, gifts: { } } && (q.Length == 3 || p.daily.day < 0)) Daily = p.daily;
            (Drilled, Steer) = (p.drilled, p.steer == "slide" ? Steer.Slide : p.steer == "pad" ? Steer.Pad : Steer.Both);
        }

        public void Keep()
        {
            var g = Progress;
            var trained = new int[Ratings.Count];
            for (var i = 0; i < trained.Length; i++) trained[i] = (int)Trained[i];
            var owned = new string[Owned.Count];
            Owned.CopyTo(owned);
            var told = new string[Told.Count];
            Told.CopyTo(told);
            PlayerPrefs.SetString(slot, JsonUtility.ToJson(new Paper
            {
                rating = Rating, starter = Starter, quiet = Quiet, open = g.Open, smash = g.Smash, rally = g.Rally, wins = g.Wins, losses = g.Losses, days = g.Days, last = g.Last, beaten = g.Beaten.ToArray(),
                player = Outfit.Player, racket = Outfit.Racket, cord = Outfit.String, tension = Outfit.Tension, shoes = Outfit.Shoes, shirt = Outfit.Shirt, win = Outfit.Win, court = Outfit.Court, face = Outfit.Face ?? "",
                points = Points, target = Target, tips = Tips, aimed = Aimed, taught = Taught, muted = Muted, still = Still, plain = !Hints, hushed = !Feedback, view = FirstPerson ? "first" : "behind", drilled = Drilled, steer = Steer == Steer.Slide ? "slide" : Steer == Steer.Pad ? "pad" : "both",
                owned = owned, trained = trained, reps = Reps, drills = drills, runs = runs.ToArray(), trophies = Trophies.ToArray(),
                who = Who, nick = Nick, seen = Seen, queue = Queue.ToArray(), daily = Daily, told = told,
            }));
            PlayerPrefs.Save();
            var now = Worn;
            if (worn == now) return;
            worn = now;
            if (!Guest) Dressed?.Invoke();
        }

        /// <summary>身上这一套，写成给服务器的样子</summary>
        public string Worn => Json.Write(Json.Of(("p_outfit", Json.Of(("player", Outfit.Player), ("racket", Outfit.Racket), ("string", Outfit.String), ("tension", Outfit.Tension), ("shoes", Outfit.Shoes), ("shirt", Outfit.Shirt), ("win", Outfit.Win), ("court", Outfit.Court), ("face", Outfit.Face ?? "")))));

        static readonly string[] abilities = { "power", "speed", "stamina", "touch", "defence", "craft", "jump" };
        public static string Ability(int k) => abilities[k];

        /// <summary>服务器说的存档。dress：把账号里存着的那一身也穿上</summary>
        public void Take(object data, bool dress)
        {
            Seen = Json.Write(data);
            Points = data.Int("points");
            foreach (var x in Queue) if (x.Who == Who) Points += x.Points;
            Points = Math.Max(0, Points);
            Owned.Clear();
            foreach (var x in data.List("owned")) if (x is string id) Owned.Add(id);
            // 服务器还不会记训练的时候，手机上练出来的先留着
            var old = !data.Has("reps");
            for (var i = 0; i < Ratings.Count; i++)
            {
                var there = data.Map("trained").Int(abilities[i]);
                (Trained[i], Reps[i]) = (old ? Math.Max((int)Trained[i], there) : there, old ? Reps[i] : data.Map("reps").Int(abilities[i]));
            }
            for (var d = 0; d < 8; d++)
            {
                var best = data.Map("drills").List(((DrillId)d).ToString().ToLowerInvariant());
                for (var i = 0; i < 3 && i < best.Count; i++) if (best[i] is double n) drills[d * 3 + i] = Math.Max(drills[d * 3 + i], (int)n);
            }
            foreach (var c in CupRules.Cups)
            {
                if (data.At("cups", c.Id) is not { } x) continue;
                var mine = Trophies.Find(t => t.Cup == c.Id);
                if (mine == null) Trophies.Add(mine = new Trophy { Cup = c.Id });
                (mine.Wins, mine.Best) = (Math.Max(mine.Wins, x.Int("wins")), Math.Min(mine.Best, x.Int("best", CupRules.Seats)));
            }
            Progress.Open = Math.Max(Progress.Open, Math.Min(ProgressRules.Last, data.Int("open", 1)));
            foreach (var x in data.List("beaten")) if (x is double n && !Progress.Beaten.Contains((int)n)) Progress.Beaten.Add((int)n);
            if (dress && data.At("outfit") is { } o)
            {
                string Or(string key, string now) => o.Text(key) is { Length: > 0 } v ? v : now;
                Outfit = new Outfit
                {
                    Player = RosterRules.PlayerOf(Or("player", Outfit.Player)).Id, Racket = KitRules.RacketOf(Or("racket", Outfit.Racket)).Id, Shoes = KitRules.ShoesOf(Or("shoes", Outfit.Shoes)).Id,
                    Shirt = KitRules.ShirtOf(Or("shirt", Outfit.Shirt)).Id, Win = KitRules.CheerOf(Or("win", Outfit.Win)).Id, Court = KitRules.CourtOf(Or("court", Outfit.Court)).Id, Face = FeaturesRules.Allowed(Or("face", Outfit.Face ?? ""), Owned.Contains),
                    String = StringRules.CordOf(Or("string", Outfit.String)).Id, Tension = StringRules.Pounds(o.Num("tension", Outfit.Tension)),
                };
                // 手机上捏过脸、账号里还没有：让它存上去
                worn = o.Text("face") != "" || string.IsNullOrEmpty(Outfit.Face) ? Worn : "";
                if (Greet()) worn = "";
            }
            Keep();
        }

        /// <summary>打过球却从来没捏过人的（以前没有捏人这一步）：随便配一个，记下来，以后一直是这个样子</summary>
        bool Greet()
        {
            if (!string.IsNullOrEmpty(Outfit.Face) || Progress.Wins + Progress.Losses == 0 && Progress.Beaten.Count == 0) return false;
            Outfit.Face = FeaturesRules.Allowed(FeaturesRules.Pack(FeaturesRules.Shuffle(new System.Random().NextDouble)), Owned.Contains);
            return true;
        }

        /// <summary>服务器说的每日任务、奖励路、抽奖券</summary>
        public void TakeDaily(object d)
        {
            string[] Texts(string key) => d.List(key).ConvertAll(x => x as string ?? "").ToArray();
            var (quests, have, taken) = (Texts("quests"), d.List("have"), d.List("taken"));
            if (quests.Length != 3 || have.Count != 3 || taken.Count != 3) return;
            Daily = new DailyBook
            {
                day = d.Int("day"), season = d.Int("season"), quests = quests, have = have.ConvertAll(x => x is double n ? (int)n : 0).ToArray(), taken = taken.ConvertAll(x => x is true).ToArray(),
                full = d.Flag("full"), played = d.Flag("played"), stamped = d.Flag("stamped"), week = d.Int("week") % DailyRules.Week.Length, xp = d.Int("xp"), today = d.Int("today"), road = d.Int("road"), level = d.Int("level", 1),
                points = d.Int("points"), coupons = d.Int("coupons"), gifts = Texts("gifts"), tickets = d.Int("tickets"), draws = d.Int("draws"), epic = d.Int("epic"), legend = d.Int("legend"),
            };
            Reach = d.Int("reach", 1);
            Keep();
        }

        /// <summary>退出了、账号删了：账号里的东西不留在手机上。all：连打到第几级、纪录也清掉，只留开关</summary>
        public void Forget(bool all)
        {
            if (all) Queue.RemoveAll(x => x.Who == Who);
            (Who, Nick, Seen, Points, Rating, Starter) = ("", "", "", 0, 0, "");
            (Daily, Reach) = (new DailyBook(), 1);
            Owned.Clear();
            Outfit.Face = FeaturesRules.Allowed(Outfit.Face, Owned.Contains);
            for (var i = 0; i < Ratings.Count; i++) Trained[i] = Reps[i] = 0;
            foreach (var s in Shelf.All) if (!Has(s, s.Worn(Outfit))) s.Wear(Outfit, s.Ids[0]);
            if (StringRules.CordOf(Outfit.String).Price > 0) Outfit.String = new Outfit().String;
            if (all)
            {
                Progress = new Progress();
                Outfit = new Outfit();
                Array.Clear(drills, 0, drills.Length);
                runs.Clear();
                Trophies.Clear();
            }
            Keep();
        }

        /// <summary>这一项三档各进过几个</summary>
        public int[] Best(DrillId id) => new[] { drills[(int)id * 3], drills[(int)id * 3 + 1], drills[(int)id * 3 + 2] };
        /// <summary>自己这个人的能力，加上练的</summary>
        public Ratings Own => RosterRules.TrainedRatings("you", Trained);
        /// <summary>练完一次：记最好成绩，攒够了就涨。和数据库里的 game_drill 一样算</summary>
        public void Practised(DrillId id, int level, int hits)
        {
            var at = (int)id * 3 + level - 1;
            drills[at] = Math.Max(drills[at], hits);
            // 没登录只记最好成绩，能力等登录了再涨（和网页一样）
            if (Guest)
            {
                Keep();
                return;
            }
            var k = DrillRules.TrainsOf(id);
            var left = Reps[k] + DrillRules.GainOf(level, hits);
            for (var now = (int)Own[k]; now < RatingsRules.TrainMax && left >= RatingsRules.TrainCost(now, 1); now++)
            {
                left -= RatingsRules.TrainCost(now, 1);
                Trained[k]++;
            }
            Reps[k] = Own[k] >= RatingsRules.TrainMax ? 0 : left;
            Keep();
        }

        public bool Has(Shelf shelf, string id) => shelf.Price(id) == 0 || Owned.Contains(shelf.Key + ":" + id);
    }

    /// <summary>更衣室里的一类东西</summary>
    public sealed class Shelf
    {
        public string Key, Name;
        public string[] Ids;
        public Func<string, string> Title;
        public Func<string, string> Line;
        public Func<string, int> Price;
        public Func<Outfit, string> Worn;
        public Action<Outfit, string> Wear;
        public Badie.Scene.Detail Detail;

        public static readonly Shelf[] All =
        {
            new() { Key = "player", Name = "Athlete", Ids = Array.ConvertAll(RosterRules.Roster, x => x.Id), Title = id => RosterRules.PlayerOf(id).Name, Line = id => RosterRules.PlayerOf(id).Line, Price = id => RosterRules.PlayerOf(id).Price, Worn = o => o.Player, Wear = (o, id) => o.Player = id, Detail = Scene.Detail.Player },
            new() { Key = "racket", Name = "Racket", Ids = Array.ConvertAll(KitRules.Rackets, x => x.Id), Title = id => KitRules.RacketOf(id).Name, Line = id => KitRules.RacketOf(id).Line, Price = id => KitRules.RacketOf(id).Price, Worn = o => o.Racket, Wear = (o, id) => o.Racket = id, Detail = Scene.Detail.Racket },
            new() { Key = "shoes", Name = "Shoes", Ids = Array.ConvertAll(KitRules.AllShoes, x => x.Id), Title = id => KitRules.ShoesOf(id).Name, Line = id => KitRules.ShoesOf(id).Line, Price = id => KitRules.ShoesOf(id).Price, Worn = o => o.Shoes, Wear = (o, id) => o.Shoes = id, Detail = Scene.Detail.Shoes },
            new() { Key = "shirt", Name = "Outfit", Ids = Array.ConvertAll(KitRules.Shirts, x => x.Id), Title = id => KitRules.ShirtOf(id).Name, Line = _ => "", Price = id => KitRules.ShirtOf(id).Price, Worn = o => o.Shirt, Wear = (o, id) => o.Shirt = id, Detail = Scene.Detail.Shirt },
            new() { Key = "win", Name = "Emotes", Ids = Array.ConvertAll(KitRules.Cheers, x => x.Id), Title = id => KitRules.CheerOf(id).Name, Line = id => KitRules.CheerOf(id).Line, Price = id => KitRules.CheerOf(id).Price, Worn = o => o.Win, Wear = (o, id) => o.Win = id, Detail = Scene.Detail.Win },
            // 场地排最后：别处按第几格打开更衣室，前面的不能挪。镜头借用看全身的那个
            new() { Key = "court", Name = "Courts", Ids = Array.ConvertAll(KitRules.Courts, x => x.Id), Title = id => KitRules.CourtOf(id).Name, Line = _ => "", Price = id => KitRules.CourtOf(id).Price, Worn = o => o.Court, Wear = (o, id) => o.Court = id, Detail = Scene.Detail.Player },
        };
        public static Outfit Copy(Outfit o) => new() { Player = o.Player, Racket = o.Racket, String = o.String, Tension = o.Tension, Shoes = o.Shoes, Shirt = o.Shirt, Win = o.Win, Face = o.Face, Court = o.Court };
    }
}
