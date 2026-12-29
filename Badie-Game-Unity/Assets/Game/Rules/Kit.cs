// 装备：便宜的只做取舍，好球拍样样不弱，但差得不多；球鞋都是取舍；球衣只换样子。都用点数换：打球挣的，或者买的。
// 价钱在数据库里也有一份（迁移里的 game_items），网页版的测试会比对
//
// 对应网页版的 kit.ts。改价、加装备要两边一起改

using static Badie.Rules.JsMath;

namespace Badie.Rules
{
    public sealed class Racket
    {
        public string Id, Name, Line;
        /// <summary>每一项加多少，负的是减</summary>
        public Ratings Add;
        public string Frame;
        /// <summary>拍框上下两截和锥帽的颜色</summary>
        public string Accent;
        public string Grip;
        public int Price;
    }

    public sealed class Shoes
    {
        public string Id, Name, Line;
        public Ratings Add;
        public string Color;
        /// <summary>鞋头、侧面那道和后跟</summary>
        public string Accent;
        /// <summary>鞋底最下面一层</summary>
        public string Gum;
        public int Price;
    }

    public sealed class Shirt
    {
        public string Id, Name;
        /// <summary>底色。空的 = 球员自己的那一身</summary>
        public string Colour;
        /// <summary>花的颜色</summary>
        public string Dye;
        /// <summary>球衣上的花：fade 网点渐变，sash 斜襟，chevron 人字，halves 左右两色，stripes 竖条，bolt 折线，hoops 横条，panel 侧面拼色，tiger 虎纹，koi 锦鲤，stars 星点</summary>
        public string Print;
        public string Trim, Shorts;
        public int Price;
    }

    /// <summary>赢了以后跳什么。动作、音乐、这里，三处的 id 一样</summary>
    public sealed class Cheer
    {
        public string Id, Name, Line;
        public int Price;
    }

    public sealed class Outfit
    {
        public string Player = "you", Racket = "even", Shoes = "court", Shirt = "own", Win = "monkey";
        /// <summary>球拍上穿的线和磅数</summary>
        public string String = "house";
        public int Tension = StringRules.Usual;
        /// <summary>自己捏的脸（Features.cs 的 Pack）；空的就是还没捏过</summary>
        public string Face = "";
    }

    public static class KitRules
    {
        /// <summary>三档：起步的一项不加；500 的有一头强、一头弱，加起来多 7；2500 的样样不弱，加起来多 22（七项一共）。手感差得多的是线和磅数（Strings.cs）。头重的杀得重、防守慢半拍；头轻的反过来；中杆硬的准、软的省力</summary>
        public static readonly Racket[] Rackets =
        {
            new Racket { Id = "even", Name = "Even", Line = "Balanced. No strong side, no weak side.", Add = new Ratings(), Frame = "#d4f33f", Accent = "#17140f", Grip = "#ffffff", Price = 0 },
            new Racket { Id = "hammer", Name = "Hammer", Line = "Head-heavy. Bigger smash, slower defence.", Add = new Ratings { Power = 10, Defence = -3 }, Frame = "#e5383b", Accent = "#ffe36e", Grip = "#17140f", Price = 500 },
            new Racket { Id = "feather", Name = "Feather", Line = "Head-light. Quick in defence, less behind the smash.", Add = new Ratings { Defence = 10, Power = -3 }, Frame = "#8fcdf7", Accent = "#ffffff", Grip = "#ffffff", Price = 500 },
            new Racket { Id = "needle", Name = "Needle", Line = "Stiff shaft. Precise, but you do all the work.", Add = new Ratings { Touch = 10, Stamina = -3 }, Frame = "#7b5cff", Accent = "#ff9ac4", Grip = "#17140f", Price = 500 },
            new Racket { Id = "whip", Name = "Whip", Line = "Soft shaft. Easy length, less control.", Add = new Ratings { Power = 5, Stamina = 6, Touch = -4 }, Frame = "#ff8a3d", Accent = "#17324d", Grip = "#ffc98f", Price = 500 },
            new Racket { Id = "anvil", Name = "Anvil", Line = "Head-heavy without the slow defence. A smash you can hear outside.", Add = new Ratings { Power = 13, Jump = 5, Touch = 3, Defence = 1 }, Frame = "#2b2733", Accent = "#ff7d6b", Grip = "#ff7d6b", Price = 2500 },
            new Racket { Id = "dart", Name = "Dart", Line = "So light you forget it’s there. First to every shuttle.", Add = new Ratings { Defence = 10, Speed = 6, Touch = 3, Craft = 3 }, Frame = "#ffffff", Accent = "#7b5cff", Grip = "#8fcdf7", Price = 2500 },
            new Racket { Id = "quill", Name = "Quill", Line = "Writes the shuttle onto the line.", Add = new Ratings { Touch = 12, Craft = 7, Stamina = 3 }, Frame = "#1f8f88", Accent = "#ffe36e", Grip = "#ffffff", Price = 2500 },
            new Racket { Id = "gold", Name = "Goldie", Line = "Plays like the Even. Looks like a trophy.", Add = new Ratings(), Frame = "#ffc93c", Accent = "#ffffff", Grip = "#17140f", Price = 800 },
            new Racket { Id = "candy", Name = "Candy", Line = "Plays like the Even. Pink all the way down.", Add = new Ratings(), Frame = "#ff9ac4", Accent = "#9fe8c3", Grip = "#ff5f8f", Price = 800 },
        };

        public static readonly Shoes[] AllShoes =
        {
            new Shoes { Id = "court", Name = "Classic", Line = "Does everything well enough.", Add = new Ratings(), Color = "#ffffff", Accent = "#17324d", Gum = "#e0a15e", Price = 0 },
            new Shoes { Id = "grip", Name = "Sticky", Line = "Quicker first step, harder on the legs.", Add = new Ratings { Speed = 4, Stamina = -6 }, Color = "#d4f33f", Accent = "#17140f", Gum = "#ff7d6b", Price = 400 },
            new Shoes { Id = "cushion", Name = "Cushion", Line = "Fresh legs late in the match, a touch slower.", Add = new Ratings { Stamina = 7, Speed = -3 }, Color = "#a8d8ff", Accent = "#ffffff", Gum = "#ffb3cf", Price = 400 },
            new Shoes { Id = "spring", Name = "Spring", Line = "More height on the jump, less feel for the floor.", Add = new Ratings { Jump = 8, Defence = -3 }, Color = "#ff7d6b", Accent = "#ffe36e", Gum = "#17324d", Price = 400 },
            new Shoes { Id = "berry", Name = "Berry", Line = "Plays like the Classic. Purple with a mint sole.", Add = new Ratings(), Color = "#7b5cff", Accent = "#ff9ac4", Gum = "#9fe8c3", Price = 600 },
        };

        public static readonly string[] Prints = { "plain", "fade", "sash", "chevron", "halves", "stripes", "bolt", "hoops", "panel", "tiger", "koi", "stars" };

        /// <summary>own = 球员自己的那一身。配色照大家公认好看的那几类来：斜襟、人字、左右两色、天蓝竖条、网点渐变</summary>
        public static readonly Shirt[] Shirts =
        {
            new Shirt { Id = "own", Name = "Own colours", Colour = "", Dye = "", Print = "plain", Trim = "", Shorts = "", Price = 0 },
            new Shirt { Id = "sash", Name = "Red sash", Colour = "#ffffff", Dye = "#e5383b", Print = "sash", Trim = "#e5383b", Shorts = "#ffffff", Price = 150 },
            new Shirt { Id = "sky", Name = "Sky stripes", Colour = "#ffffff", Dye = "#8fcdf7", Print = "stripes", Trim = "#17324d", Shorts = "#17324d", Price = 150 },
            new Shirt { Id = "orange", Name = "Orange crush", Colour = "#ff8a3d", Dye = "#ffc68c", Print = "chevron", Trim = "#ffffff", Shorts = "#ffffff", Price = 150 },
            new Shirt { Id = "halves", Name = "Half and half", Colour = "#ff7d6b", Dye = "#17324d", Print = "halves", Trim = "#ffffff", Shorts = "#17324d", Price = 150 },
            new Shirt { Id = "mint", Name = "Mint fade", Colour = "#9fe8c3", Dye = "#1f8f88", Print = "fade", Trim = "#ffffff", Shorts = "#14504f", Price = 150 },
            new Shirt { Id = "sunset", Name = "Sunset", Colour = "#ffd08a", Dye = "#ff5f8f", Print = "fade", Trim = "#5a2a6b", Shorts = "#5a2a6b", Price = 150 },
            new Shirt { Id = "lavender", Name = "Lavender", Colour = "#c8beff", Dye = "#6b4dff", Print = "panel", Trim = "#ffffff", Shorts = "#2d2366", Price = 150 },
            new Shirt { Id = "jade", Name = "Jade bolt", Colour = "#0f9a6a", Dye = "#d4f33f", Print = "bolt", Trim = "#d4f33f", Shorts = "#ffffff", Price = 150 },
            new Shirt { Id = "bee", Name = "Bumblebee", Colour = "#ffd23f", Dye = "#2b2733", Print = "hoops", Trim = "#17140f", Shorts = "#17140f", Price = 150 },
            new Shirt { Id = "ink", Name = "Black and lime", Colour = "#17140f", Dye = "#d4f33f", Print = "chevron", Trim = "#d4f33f", Shorts = "#17140f", Price = 150 },
            new Shirt { Id = "tiger", Name = "Tiger", Colour = "#ff9a3d", Dye = "#2b2733", Print = "tiger", Trim = "#ffffff", Shorts = "#17140f", Price = 300 },
            new Shirt { Id = "koi", Name = "Koi", Colour = "#ffffff", Dye = "#ff5a3c", Print = "koi", Trim = "#17140f", Shorts = "#ffffff", Price = 300 },
            new Shirt { Id = "stars", Name = "Night sky", Colour = "#2d2366", Dye = "#ffe36e", Print = "stars", Trim = "#ff9ac4", Shorts = "#2d2366", Price = 300 },
        };

        public static readonly Cheer[] Cheers =
        {
            new Cheer { Id = "monkey", Name = "Monkey", Line = "Scoop left, scoop right, shake it all out.", Price = 0 },
            new Cheer { Id = "trophy", Name = "Trophy", Line = "Knees in, racket up, hold that cup.", Price = 0 },
            new Cheer { Id = "dino", Name = "Dino", Line = "Tiny arms. Big roar.", Price = 150 },
            new Cheer { Id = "strut", Name = "Strut", Line = "Right up to the camera and back again.", Price = 150 },
        };

        // 没有的 id 一律给第一个
        public static Racket RacketOf(string id)
        {
            foreach (var x in Rackets) if (x.Id == id) return x;
            return Rackets[0];
        }

        public static Shoes ShoesOf(string id)
        {
            foreach (var x in AllShoes) if (x.Id == id) return x;
            return AllShoes[0];
        }

        public static Shirt ShirtOf(string id)
        {
            foreach (var x in Shirts) if (x.Id == id) return x;
            return Shirts[0];
        }

        public static Cheer CheerOf(string id)
        {
            foreach (var x in Cheers) if (x.Id == id) return x;
            return Cheers[0];
        }

        /// <summary>
        /// 打完一场挣多少点：打赢的分、对手多强、赢没赢，局越长越多。
        /// 用比对手强很多的球员去打，点数少；以弱打强，点数多。换强的球员不会变成刷点机器
        /// </summary>
        public static int Earned(double mine, bool victory, double level, double target, double edge = 0)
        {
            var fair = Max(0.35, Min(1.6, 1 - edge * 0.03));
            return (int)Round((mine * 3 + (victory ? (20 + level * 12) * Pow(target / 11, 0.8) : 0)) * fair);
        }
    }
}
