// 能选的球员。名字都是编的；顶尖那几位写的是打法类型，不用任何真人的名字、长相、国籍和赞助。
// 买球员只用打球挣的点数，不卖钱。
//
// 对应网页版的 roster.ts

using static Badie.Rules.JsMath;
using static Badie.Rules.KitRules;
using static Badie.Rules.RatingsRules;

namespace Badie.Rules
{
    public enum Tier { Club, National, Legend }

    public sealed class Player
    {
        public string Id, Name;
        public Tier Tier;
        public int Hand;
        /// <summary>一句话说打法（英文原文 = 翻译的 key）</summary>
        public string Line;
        public Ratings Ratings;
        public Look Look;
        /// <summary>用哪位真实球员的动作：0 控制型，1 高个子重炮，2 弹跳型重炮</summary>
        public int Style;
        /// <summary>招牌反手杀：反手高点能打出正手几成力</summary>
        public double? Backhand;
        public int Price;
    }

    public static class RosterRules
    {
        static Ratings R(double power, double speed, double stamina, double touch, double defence, double craft, double jump) =>
            new Ratings { Power = power, Speed = speed, Stamina = stamina, Touch = touch, Defence = defence, Craft = craft, Jump = jump };

        public static readonly Player[] Roster =
        {
            new Player
            {
                Id = "you", Name = "You", Tier = Tier.Club, Hand = 1, Style = 3, Price = 0, Line = "Your own player", Ratings = R(50, 52, 52, 50, 50, 44, 44),
                Look = new Look { Skin = "#e8b48f", Hair = "#2a1d16", Cut = "short", Front = "crumb", Back = "short", Shirt = "#d4f33f", Trim = "#17140f", Shorts = "#17140f", Shoes = "#ffffff", Height = 1.76, Number = "7" },
            },
            new Player
            {
                Id = "vivi", Name = "Vivi", Tier = Tier.Club, Hand = 1, Style = 4, Price = 1500, Line = "Sharp net play, low stamina", Ratings = R(74, 82, 56, 86, 68, 78, 84),
                Look = new Look { Who = "vivi", Skin = "#f3cdb0", Hair = "#fd5f91", Cut = "bun", Front = "blunt", Back = "twin", Shirt = "#782973", Trim = "#5c225c", Shorts = "#fee7d3", Shoes = "#fc4f90", Height = 1.7, Number = "0",
                    Shape = new Shape { Weight = -0.3, Waist = -0.35, Hips = 0.2, Legs = 0.35, Neck = -0.4, Face = 0.25, Jaw = -0.45 } },
            },
            new Player
            {
                Id = "nok", Name = "Nok", Tier = Tier.Club, Hand = 1, Style = 4, Price = 400, Line = "Soft hands, light smash", Ratings = R(56, 67, 66, 78, 63, 68, 54),
                Look = new Look { Who = "nok", Skin = "#c98f63", Hair = "#1c1512", Cut = "bun", Front = "airy", Back = "buns", Streak = "tip:#ff9ac4", Shirt = "#ffb3cf", Trim = "#17140f", Shorts = "#17140f", Shoes = "#ffe36e", Height = 1.65, Number = "3",
                    Shape = new Shape { Weight = -0.45, Muscle = -0.4, Shoulders = -0.6, Waist = -0.3, Hips = 0.1, Arms = -0.4, Forearms = -0.35, Neck = -0.6, Head = 0.15, Jaw = -0.6, Chin = -0.3 } },
            },
            new Player
            {
                Id = "min-jun", Name = "Min-jun", Tier = Tier.Club, Hand = 1, Style = 1, Price = 600, Line = "Flat and fast", Ratings = R(74, 71, 60, 63, 74, 58, 66),
                Look = new Look { Who = "min-jun", Skin = "#edc19d", Hair = "#201a17", Cut = "short", Front = "comma", Back = "block", Shirt = "#a8d8ff", Trim = "#17140f", Shorts = "#ffffff", Shoes = "#d4f33f", Height = 1.78, Number = "4",
                    Shape = new Shape { Weight = 0.15, Muscle = 0.35, Shoulders = 0.25, Thighs = 0.35, Legs = -0.4, Neck = 0.3, Face = 0.35, Jaw = 0.4, Chin = -0.3 } },
            },
            new Player
            {
                Id = "priya", Name = "Priya", Tier = Tier.Club, Hand = -1, Style = 4, Price = 800, Line = "Left-handed", Ratings = R(70, 74, 70, 72, 69, 70, 67),
                Look = new Look { Who = "priya", Skin = "#a86a43", Hair = "#17110e", Cut = "tail", Front = "side", Back = "braid", Shirt = "#c8beff", Trim = "#17140f", Shorts = "#17140f", Shoes = "#ffb3cf", Height = 1.72, Number = "5",
                    Shape = new Shape { Weight = -0.2, Shoulders = -0.35, Waist = -0.4, Hips = 0.25, Arms = -0.3, Forearms = -0.3, Legs = 0.4, Reach = 0.3, Neck = -0.6, Face = -0.3, Jaw = -0.4 } },
            },
            new Player
            {
                Id = "kai", Name = "Kai Luo", Tier = Tier.National, Hand = 1, Style = 0, Price = 2200, Line = "Runs down everything", Ratings = R(74, 90, 88, 78, 84, 74, 74),
                Look = new Look { Who = "kai", Skin = "#e6b48c", Hair = "#17110e", Cut = "crop", Front = "mshape", Back = "wolf", Shirt = "#ff7d6b", Trim = "#ffffff", Shorts = "#17140f", Shoes = "#ffffff", Height = 1.75, Number = "21",
                    Shape = new Shape { Weight = -0.6, Muscle = 0.05, Waist = -0.2, Arms = -0.2, Calves = 0.35, Legs = 0.35, Neck = -0.25, Face = -0.4, Chin = 0.2 } },
            },
            new Player
            {
                Id = "miao", Name = "Miao Sun", Tier = Tier.National, Hand = 1, Style = 4, Price = 2400, Line = "Waits for you to move", Ratings = R(70, 82, 82, 90, 80, 90, 66),
                Look = new Look { Who = "miao", Skin = "#f0c9a8", Hair = "#17110e", Cut = "tail", Front = "wings", Back = "low", Shirt = "#9fe8c3", Trim = "#17140f", Shorts = "#17140f", Shoes = "#ffffff", Height = 1.7, Number = "12",
                    Shape = new Shape { Weight = -0.15, Shoulders = -0.4, Waist = -0.5, Hips = 0.3, Arms = -0.3, Forearms = -0.3, Thighs = 0.25, Legs = 0.15, Neck = -0.55, Face = -0.15, Jaw = -0.5, Chin = -0.2 } },
            },
            new Player
            {
                Id = "yang", Name = "Yang Zhao", Tier = Tier.National, Hand = 1, Style = 1, Price = 2600, Line = "Punishes short lifts", Ratings = R(90, 80, 78, 76, 74, 72, 90),
                Look = new Look { Who = "yang", Skin = "#dba67c", Hair = "#17110e", Cut = "short", Front = "pomp", Back = "fade", Streak = "#ffc98f", Shirt = "#17140f", Trim = "#ffc98f", Shorts = "#17140f", Shoes = "#ffc98f", Height = 1.86, Number = "16",
                    Shape = new Shape { Muscle = 0.4, Shoulders = 0.5, Waist = -0.35, Thighs = 0.2, Legs = 0.35, Reach = 0.35, Neck = 0.1, Jaw = 0.35, Chin = 0.25 } },
            },
            new Player
            {
                Id = "kirito", Name = "Kirito", Tier = Tier.Legend, Hand = -1, Style = 0, Price = 6000, Line = "Left-handed. Hardly ever misses.", Ratings = R(85, 95, 99, 100, 99, 99, 81),
                Look = new Look { Who = "kirito", Skin = "#eec3a0", Hair = "#4a3021", Cut = "crop", Front = "curtain", Back = "short", Shirt = "#ffffff", Trim = "#ff7d6b", Shorts = "#17140f", Shoes = "#ff7d6b", Height = 1.75, Number = "2", Eye = "#5a3a26",
                    Shape = new Shape { Weight = -0.3, Shoulders = 0.2, Chest = -0.1, Waist = -0.4, Hips = -0.25, Arms = -0.25, Forearms = -0.1, Thighs = -0.1, Legs = -0.3, Head = 0.3, Face = -0.15, Jaw = -0.35, Chin = -0.2 } },
            },
            new Player
            {
                Id = "cheng", Name = "Cheng", Tier = Tier.Legend, Hand = 1, Style = 1, Price = 6200, Line = "Great defense, big smash", Ratings = R(95, 92, 99, 93, 100, 91, 93),
                Look = new Look { Who = "cheng", Skin = "#e2ad84", Hair = "#17110e", Cut = "crop", Front = "none", Back = "flat", Shirt = "#ffe36e", Trim = "#ff7d6b", Shorts = "#17140f", Shoes = "#ffffff", Height = 1.87, Number = "9",
                    Shape = new Shape { Weight = 0.25, Muscle = 0.5, Shoulders = 0.55, Chest = 0.4, Thighs = 0.3, Legs = -0.3, Neck = 0.5, Face = 0.2, Jaw = 0.65, Chin = 0.2 } },
            },
            new Player
            {
                Id = "wayne", Name = "Wayne", Tier = Tier.Legend, Hand = 1, Style = 0, Price = 6500, Line = "Fastest on court", Ratings = R(93, 100, 97, 97, 96, 91, 95),
                Look = new Look { Who = "wayne", Skin = "#d8a273", Hair = "#17110e", Cut = "short", Front = "spiky", Back = "fade", Streak = "tip:#7d9bff", Shirt = "#a8d8ff", Trim = "#ffe36e", Shorts = "#17140f", Shoes = "#ffe36e", Height = 1.72, Number = "8",
                    Shape = new Shape { Weight = -0.4, Muscle = 0.3, Shoulders = 0.1, Waist = -0.45, Arms = -0.3, Thighs = 0.45, Calves = 0.7, Legs = -0.15, Head = 0.25, Face = -0.1, Chin = 0.15 } },
            },
            new Player
            {
                Id = "anders", Name = "Anders", Tier = Tier.Legend, Hand = 1, Style = 1, Price = 6800, Line = "Tall. Smashes from the back.", Ratings = R(99, 93, 94, 94, 95, 90, 93),
                Look = new Look { Who = "anders", Skin = "#f3cdb0", Hair = "#c9a36a", Cut = "short", Front = "slick", Back = "lowbun", Shirt = "#ff7d6b", Trim = "#ffffff", Shorts = "#ffffff", Shoes = "#ffffff", Height = 1.94, Number = "10", Eye = "#3f7fa8",
                    Shape = new Shape { Weight = -0.35, Shoulders = 0.65, Chest = -0.25, Waist = -0.4, Hips = -0.3, Arms = -0.3, Forearms = -0.2, Thighs = -0.3, Calves = -0.25, Legs = 0.2, Reach = 0.4, Neck = 0.1, Face = -0.5, Jaw = 0.45, Chin = 0.6 } },
            },
            new Player
            {
                Id = "zack", Name = "Zack", Tier = Tier.Legend, Hand = 1, Style = 2, Backhand = 0.84, Price = 6800, Line = "Hardest smash, low stamina", Ratings = R(100, 95, 85, 90, 90, 85, 100),
                Look = new Look { Who = "zack", Skin = "#d9a57b", Hair = "#17110e", Cut = "crop", Front = "crop", Back = "mohawk", Streak = "#ffe36e", Shirt = "#17140f", Trim = "#ffe36e", Shorts = "#17140f", Shoes = "#ff7d6b", Height = 1.86, Number = "11",
                    Shape = new Shape { Weight = -0.1, Muscle = 0.85, Shoulders = 0.4, Waist = -0.4, Arms = 0.35, Forearms = 0.3, Thighs = 0.45, Calves = 0.2, Legs = -0.1, Neck = 0.4, Jaw = 0.5 } },
            },
            new Player
            {
                Id = "li", Name = "Li", Tier = Tier.Legend, Hand = -1, Style = 2, Price = 7200, Line = "Left-handed all-rounder", Ratings = R(96, 98, 96, 97, 98, 98, 95),
                Look = new Look { Who = "li", Skin = "#dca67d", Hair = "#17110e", Cut = "crop", Front = "sweep", Back = "wolf", Streak = "#ff7d6b", Shirt = "#d4f33f", Trim = "#ff7d6b", Shorts = "#17140f", Shoes = "#ffffff", Height = 1.78, Number = "1",
                    Shape = new Shape { Weight = -0.15, Muscle = 0.55, Shoulders = 0.3, Waist = -0.55, Hips = -0.1, Thighs = 0.3, Calves = 0.4, Reach = 0.15, Face = -0.2, Jaw = 0.25, Chin = 0.1 } },
            },
        };

        public static Player PlayerOf(string id)
        {
            foreach (var p in Roster) if (p.Id == id) return p;
            return Roster[0];
        }

        /// <summary>自己的人练成什么样了（trained：每一项加了多少）。别的球员练不了</summary>
        public static Ratings TrainedRatings(string player, in Ratings trained = default)
        {
            var r = PlayerOf(player).Ratings;
            if (player == "you") for (int i = 0; i < Ratings.Count; i++) r[i] = Min(TrainMax, r[i] + Max(0, trained[i]));
            return r;
        }

        /// <summary>先算自身和训练，再加两件装备。单项可以过百。</summary>
        public static Ratings RatingsOf(Outfit o, in Ratings trained = default) =>
            Plus(Plus(TrainedRatings(o.Player, trained), RacketOf(o.Racket).Add), ShoesOf(o.Shoes).Add);

        /// <summary>能力值加上这位球员的招牌球，和手里球拍穿的线</summary>
        public static Skill SkillFor(string player, in Ratings r, Bed bed = null)
        {
            var s = SkillOf(r);
            s.Backhand = PlayerOf(player).Backhand;
            s.Bed = bed;
            return s;
        }

        /// <summary>玩家操作的人：选球归玩家，跑动和力气归球员；等球掉到舒服的高度再打，留出看球的时间</summary>
        public static Skill HumanSkill(in Ratings r, string player = "you", Bed bed = null)
        {
            var s = SkillFor(player, r, bed);
            s.Eager = 0.45;
            s.Sense = 0;
            s.Hold = 0;
            return s;
        }

        public static Look LookOf(Outfit o)
        {
            var look = PlayerOf(o.Player).Look;
            // 捏的脸只给自己的那个人，别的球员长什么样是定好的
            var own = o.Player == "you" && !string.IsNullOrEmpty(o.Face) ? FeaturesRules.WithFace(look, FeaturesRules.Unpack(o.Face)) : look.Copy();
            own.Name ??= o.Player == "you" ? "" : PlayerOf(o.Player).Name;
            own.Number ??= "1";
            var shirt = ShirtOf(o.Shirt);
            if (shirt.Colour != "")
            {
                own.Shirt = shirt.Colour;
                own.Trim = shirt.Trim;
                own.Shorts = shirt.Shorts;
                own.Print = shirt.Print;
                own.Dye = shirt.Dye;
            }
            if (o.Shoes != "court")
            {
                var shoes = ShoesOf(o.Shoes);
                own.Shoes = shoes.Color;
                own.Accent = shoes.Accent;
                own.Gum = shoes.Gum;
            }
            return own;
        }

        /// <summary>两个人撞衫了：对手换客场球衣</summary>
        public static Look Apart(Look theirs, Look mine)
        {
            if (theirs.Shirt != mine.Shirt) return theirs;
            var white = mine.Shirt == "#ffffff";
            var l = theirs.Copy();
            l.Shirt = white ? "#ff7d6b" : "#ffffff";
            l.Trim = white ? "#ffffff" : "#ff7d6b";
            l.Print = "plain";
            return l;
        }

        static Rival Tour(string id, int level, Taste taste)
        {
            var p = PlayerOf(id);
            return new Rival { Level = level, Name = p.Name, City = "World Tour", Country = "", Path = "", Hand = p.Hand, Line = p.Line, Skill = SkillFor(id, p.Ratings), Taste = taste, Look = p.Look, Style = p.Style };
        }

        /// <summary>九级都打过了，还有六位顶尖球员等着</summary>
        public static readonly Rival[] TourRivals =
        {
            Tour("anders", 10, new Taste { Smash = 1.9, JumpSmash = 1.9, Clear = 1.2 }),
            Tour("zack", 11, new Taste { Smash = 2.2, JumpSmash = 2.2, Drive = 1.4 }),
            Tour("wayne", 12, new Taste { Net = 1.5, Drop = 1.3, Cross = 1.4 }),
            Tour("cheng", 13, new Taste { Smash = 1.5, JumpSmash = 1.5, Body = 1.6, Clear = 1.2 }),
            Tour("kirito", 14, new Taste { Net = 1.8, Drop = 1.4, Lift = 1.2, Repeat = 1.4 }),
            Tour("li", 15, new Taste { Smash = 1.4, JumpSmash = 1.4, Net = 1.4, Cross = 1.5 }),
        };

        public static readonly Rival[] Opponents = Join(RivalsRules.Rivals, TourRivals);

        static Rival[] Join(Rival[] a, Rival[] b)
        {
            var all = new Rival[a.Length + b.Length];
            a.CopyTo(all, 0);
            b.CopyTo(all, a.Length);
            // 用女选手动作的几位，打法也照女子比赛
            foreach (var r in all) if (r.Style == 4) r.Skill.Woman = true;
            return all;
        }
    }
}
