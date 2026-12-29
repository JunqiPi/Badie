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
            public int open = 1, smash, rally, wins, losses, days, target = 11, points, tips, aimed;
            public int[] beaten = { };
            public string last = "", player = "you", racket = "even", cord = "house", shoes = "court", shirt = "own", win = "monkey", face = "", view = "behind", steer = "both";
            public string[] owned = { };
            public int[] trained = new int[Ratings.Count], reps = new int[Ratings.Count], drills = new int[24];
            public bool taught, muted, still, drilled;
            public int tension = StringRules.Usual;
            public Run[] runs = { };
            public Trophy[] trophies = { };
        }

        public Progress Progress = new();
        public Outfit Outfit = new();
        public Ratings Trained;
        /// <summary>练出来、还不够涨一点的那些，每项能力一个</summary>
        public readonly int[] Reps = new int[Ratings.Count];
        /// <summary>训练每项三档的最好成绩</summary>
        readonly int[] drills = new int[24];
        public readonly HashSet<string> Owned = new();
        public int Points, Target = 11, Tips, Aimed;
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
        /// <summary>三种打法都教过了</summary>
        public bool Taught;
        /// <summary>新手关走过了（或者跳过了）</summary>
        public bool Drilled;
        /// <summary>怎么选落点</summary>
        public Steer Steer;
        public bool Muted;
        /// <summary>不要震动</summary>
        public bool Still;
        public bool FirstPerson;
        /// <summary>存盘的名字。测试用别的名字，不碰真的</summary>
        readonly string slot;

        public Save(string slot = "badie")
        {
            this.slot = slot;
            var text = PlayerPrefs.GetString(slot, "");
            if (text == "") return;
            var p = JsonUtility.FromJson<Paper>(text);
            Progress = new Progress { Open = p.open, Smash = p.smash, Rally = p.rally, Wins = p.wins, Losses = p.losses, Days = p.days, Last = p.last, Beaten = new List<int>(p.beaten) };
            Outfit = new Outfit { Player = p.player, Racket = p.racket, String = StringRules.CordOf(p.cord).Id, Tension = StringRules.Pounds(p.tension), Shoes = p.shoes, Shirt = p.shirt, Win = p.win, Face = p.face };
            for (var i = 0; i < Ratings.Count && i < p.trained.Length; i++) Trained[i] = p.trained[i];
            for (var i = 0; i < Reps.Length && i < p.reps.Length; i++) Reps[i] = p.reps[i];
            for (var i = 0; i < drills.Length && i < p.drills.Length; i++) drills[i] = p.drills[i];
            foreach (var x in p.owned) Owned.Add(x);
            foreach (var r in p.runs) if (CupRules.Sound(r)) Put(r);
            foreach (var t in p.trophies) if (Array.Exists(CupRules.Cups, c => c.Id == t.Cup)) Trophies.Add(t);
            (Points, Target, Tips, Aimed, Taught, Muted, Still, FirstPerson) = (p.points, p.target, p.tips, p.aimed, p.taught, p.muted, p.still, p.view == "first");
            (Drilled, Steer) = (p.drilled, p.steer == "slide" ? Steer.Slide : p.steer == "pad" ? Steer.Pad : Steer.Both);
        }

        public void Keep()
        {
            var g = Progress;
            var trained = new int[Ratings.Count];
            for (var i = 0; i < trained.Length; i++) trained[i] = (int)Trained[i];
            var owned = new string[Owned.Count];
            Owned.CopyTo(owned);
            PlayerPrefs.SetString(slot, JsonUtility.ToJson(new Paper
            {
                open = g.Open, smash = g.Smash, rally = g.Rally, wins = g.Wins, losses = g.Losses, days = g.Days, last = g.Last, beaten = g.Beaten.ToArray(),
                player = Outfit.Player, racket = Outfit.Racket, cord = Outfit.String, tension = Outfit.Tension, shoes = Outfit.Shoes, shirt = Outfit.Shirt, win = Outfit.Win, face = Outfit.Face ?? "",
                points = Points, target = Target, tips = Tips, aimed = Aimed, taught = Taught, muted = Muted, still = Still, view = FirstPerson ? "first" : "behind", drilled = Drilled, steer = Steer == Steer.Slide ? "slide" : Steer == Steer.Pad ? "pad" : "both",
                owned = owned, trained = trained, reps = Reps, drills = drills, runs = runs.ToArray(), trophies = Trophies.ToArray(),
            }));
            PlayerPrefs.Save();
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
            new() { Key = "shirt", Name = "Shirt", Ids = Array.ConvertAll(KitRules.Shirts, x => x.Id), Title = id => KitRules.ShirtOf(id).Name, Line = _ => "", Price = id => KitRules.ShirtOf(id).Price, Worn = o => o.Shirt, Wear = (o, id) => o.Shirt = id, Detail = Scene.Detail.Shirt },
            new() { Key = "win", Name = "Dance", Ids = Array.ConvertAll(KitRules.Cheers, x => x.Id), Title = id => KitRules.CheerOf(id).Name, Line = id => KitRules.CheerOf(id).Line, Price = id => KitRules.CheerOf(id).Price, Worn = o => o.Win, Wear = (o, id) => o.Win = id, Detail = Scene.Detail.Win },
        };
        public static Outfit Copy(Outfit o) => new() { Player = o.Player, Racket = o.Racket, String = o.String, Tension = o.Tension, Shoes = o.Shoes, Shirt = o.Shirt, Win = o.Win, Face = o.Face };
    }
}
