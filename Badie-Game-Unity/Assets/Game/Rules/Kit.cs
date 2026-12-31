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
        /// <summary>0 普通，1 稀有，2 史诗，3 传说</summary>
        public int Grade;
        /// <summary>杀球带的特效：flame bolt petal frost ink star，空的就是普通的。只好看，不影响球</summary>
        public string Burst = "";
        public int Price;
        // ———— 下面这些只管长什么样，网页版没有
        /// <summary>外形（Scene/Frames.cs）：box 方框，blade 破风，node 竹节，ears 猫耳，fang 尖牙，armor 护甲，fin 尾翼，plume 翎毛，flower 花，shard 冰晶，studs 灯泡，wing 翅膀，zig 闪电，horn 龙角，star 星星；空的是最平常的</summary>
        public string Form = "";
        /// <summary>花纹（Racket.shader）：spear halves slash candy brick scales crack flame petals brush facets nebula tabby bamboo tiles stripes；空的是上下两截换色</summary>
        public string Print = "";
        /// <summary>第三个颜色、会发亮的那个颜色</summary>
        public string Third = "", Glow = "";
        /// <summary>漆面：matte 哑光，metal 金属，pearl 珠光；空的是亮漆</summary>
        public string Skin = "";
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

    /// <summary>场地。只换样子，不影响球；联网时各看各的</summary>
    public sealed class CourtLook
    {
        public string Id, Name;
        /// <summary>场内、场边那一圈、再往外的地面、场地线。球是白的，前三个都不能太浅</summary>
        public string Mat, Apron, Ground, Line;
        /// <summary>墙和灯的颜色</summary>
        public string Wall, Lamp;
        /// <summary>地面：mat 地胶，wood 木地板，vinyl 带碎点的塑胶</summary>
        public string Floor = "mat";
        /// <summary>房子（Scene/Rooms.cs）：半宽、半长、多高、灯多高，旁边那片场隔多远（0 = 只有一片）</summary>
        public float Wide, Deep, High, Lit, Next;
        /// <summary>远处沉成什么颜色、场地外面的地暗成什么颜色</summary>
        public string Air, Dusk;
        public int Price;
    }

    public sealed class Outfit
    {
        public string Player = "you", Racket = "even", Shoes = "court", Shirt = "own", Win = "monkey", Court = "neon";
        /// <summary>球拍上穿的线和磅数</summary>
        public string String = "house";
        public int Tension = StringRules.Usual;
        /// <summary>自己捏的脸（Features.cs 的 Pack）；空的就是还没捏过</summary>
        public string Face = "";
    }

    public static class KitRules
    {
        /// <summary>
        /// 四档：普通的有一头强、一头弱，加起来多 7（只换样子的一项不加）；稀有多 14，史诗多 22，传说多 25（七项一共），一项最多 13。手感差得多的是线和磅数（Strings.cs）。
        /// 新手完美杀球要在 230–260 公里：普通和稀有的力量最多加 2，十点力量就差 39 公里。
        /// 头重的杀得重、防守慢半拍；头轻的反过来；中杆硬的准、软的省力
        /// </summary>
        public static readonly Racket[] Rackets =
        {
            new Racket { Id = "even", Name = "Balance", Line = "All-round", Add = new Ratings(), Frame = "#d4f33f", Accent = "#17140f", Grip = "#ffffff", Price = 0, Print = "slash", Third = "#ffffff" },
            new Racket { Id = "hammer", Name = "Hammer", Line = "Head-heavy. More power, slower defense.", Add = new Ratings { Power = 2, Jump = 8, Defence = -3 }, Frame = "#e5383b", Accent = "#ffe36e", Grip = "#17140f", Price = 500, Form = "box" },
            new Racket { Id = "feather", Name = "Feather", Line = "Head-light. Faster defense, less power.", Add = new Ratings { Defence = 10, Power = -3 }, Frame = "#8fcdf7", Accent = "#ffffff", Grip = "#ffffff", Price = 500, Form = "blade", Print = "spear", Third = "#3a78d8" },
            new Racket { Id = "needle", Name = "Needle", Line = "Stiff shaft. More control, less power.", Add = new Ratings { Touch = 10, Stamina = -3 }, Frame = "#7b5cff", Accent = "#ff9ac4", Grip = "#17140f", Price = 500, Print = "slash", Third = "#ffffff" },
            new Racket { Id = "whip", Name = "Whip", Line = "Flexible shaft. Easy depth, less control.", Add = new Ratings { Power = 2, Stamina = 8, Touch = -3 }, Frame = "#ff8a3d", Accent = "#17324d", Grip = "#ffc98f", Price = 500, Print = "spear", Third = "#ffe36e" },
            new Racket { Id = "gold", Name = "Goldie", Line = "Same stats as Balance", Add = new Ratings(), Frame = "#ffc93c", Accent = "#ffffff", Grip = "#17140f", Price = 800, Skin = "metal" },
            new Racket { Id = "candy", Name = "Candy", Line = "Same stats as Balance", Add = new Ratings(), Frame = "#ff9ac4", Accent = "#ffffff", Grip = "#9fe8c3", Price = 800, Print = "candy" },
            new Racket { Id = "comet", Name = "Comet", Line = "Slim frame. Quicker feet.", Add = new Ratings { Speed = 8, Defence = 4, Stamina = 2 }, Frame = "#22348c", Accent = "#ffffff", Grip = "#ffffff", Price = 1200, Grade = 1, Form = "blade", Print = "spear", Third = "#ff5a36" },
            new Racket { Id = "bamboo", Name = "Bamboo", Line = "Easy swing. Tires you less.", Add = new Ratings { Stamina = 9, Touch = 5 }, Frame = "#7cc04b", Accent = "#2f6b2f", Grip = "#d9b27a", Price = 1200, Grade = 1, Form = "node", Print = "bamboo", Third = "#f3e6a8", Skin = "matte" },
            new Racket { Id = "brick", Name = "Brick", Line = "Solid frame. Good for blocking.", Add = new Ratings { Defence = 9, Stamina = 5 }, Frame = "#c8452f", Accent = "#f3dfc0", Grip = "#3a3447", Price = 1200, Grade = 1, Form = "box", Print = "brick", Third = "#96301f", Skin = "matte" },
            new Racket { Id = "retro", Name = "Retro", Line = "A little of everything", Add = new Ratings { Power = 2, Touch = 4, Defence = 4, Stamina = 4 }, Frame = "#f3e3c3", Accent = "#c8452f", Grip = "#7a4a2a", Price = 1400, Grade = 1, Print = "stripes", Third = "#e8a33d", Skin = "matte" },
            new Racket { Id = "tabby", Name = "Tabby", Line = "Playful. Better fakes.", Add = new Ratings { Craft = 8, Speed = 4, Touch = 2 }, Frame = "#ff9d3c", Accent = "#7a3412", Grip = "#fff3dc", Price = 1500, Grade = 1, Form = "ears", Print = "tabby", Third = "#ffc4cf" },
            new Racket { Id = "viper", Name = "Viper", Line = "Sharp at the net", Add = new Ratings { Touch = 9, Craft = 5 }, Frame = "#1d9a5c", Accent = "#0c3326", Grip = "#d4f33f", Price = 1600, Grade = 1, Form = "fang", Print = "scales", Third = "#d4f33f" },
            new Racket { Id = "neon", Name = "Neon", Line = "Fast and tricky", Add = new Ratings { Speed = 6, Craft = 5, Touch = 3 }, Frame = "#1d1733", Accent = "#ff2e93", Grip = "#22e6ff", Price = 1800, Grade = 1, Form = "blade", Print = "halves", Third = "#22e6ff" },
            new Racket { Id = "disco", Name = "Disco", Line = "Lively. Great for fakes.", Add = new Ratings { Craft = 10, Speed = 7, Jump = 5 }, Frame = "#d6d9ea", Accent = "#ff4fb0", Grip = "#2b2240", Price = 4000, Grade = 2, Burst = "star", Form = "studs", Print = "tiles", Third = "#5ad1ff", Skin = "metal", Glow = "#ffffff" },
            new Racket { Id = "blossom", Name = "Blossom", Line = "Light and soft. Saves stamina.", Add = new Ratings { Stamina = 8, Touch = 8, Craft = 6 }, Frame = "#ffd3e2", Accent = "#ff5c98", Grip = "#ffffff", Price = 4000, Grade = 2, Burst = "petal", Form = "flower", Print = "petals", Third = "#fff4f8", Skin = "pearl", Glow = "#ffd23c" },
            new Racket { Id = "anvil", Name = "Anvil", Line = "Head-heavy. Big power, quick defense.", Add = new Ratings { Power = 13, Jump = 5, Touch = 3, Defence = 1 }, Frame = "#2b2733", Accent = "#ff5a2a", Grip = "#ff7d6b", Price = 4500, Grade = 2, Burst = "flame", Form = "armor", Print = "crack", Third = "#6b647c", Skin = "metal", Glow = "#ffc23c" },
            new Racket { Id = "dart", Name = "Dart", Line = "Super light. Quick defense.", Add = new Ratings { Defence = 10, Speed = 6, Touch = 3, Craft = 3 }, Frame = "#ffffff", Accent = "#7b5cff", Grip = "#8fcdf7", Price = 4500, Grade = 2, Burst = "bolt", Form = "fin", Print = "slash", Third = "#3ad0ff", Skin = "pearl", Glow = "#e9ff5a" },
            new Racket { Id = "quill", Name = "Quill", Line = "Great control", Add = new Ratings { Touch = 12, Craft = 7, Stamina = 3 }, Frame = "#1f8f88", Accent = "#0f2f3a", Grip = "#ffffff", Price = 4500, Grade = 2, Burst = "ink", Form = "plume", Print = "brush", Third = "#ffe36e", Glow = "#fff6c9" },
            new Racket { Id = "glacier", Name = "Glacier", Line = "Rock steady. Very quick defense.", Add = new Ratings { Defence = 12, Touch = 6, Stamina = 4 }, Frame = "#bfeaff", Accent = "#3f8fe0", Grip = "#2b5fa8", Price = 5000, Grade = 2, Burst = "frost", Form = "shard", Print = "facets", Third = "#ffffff", Skin = "pearl", Glow = "#e4fdff" },
            new Racket { Id = "galaxy", Name = "Galaxy", Line = "Calm. Nothing gets past.", Add = new Ratings { Defence = 12, Touch = 7, Craft = 6 }, Frame = "#221a6b", Accent = "#c23bff", Grip = "#2a1f6b", Price = 8000, Grade = 3, Burst = "star", Form = "star", Print = "nebula", Third = "#35c6ff", Glow = "#fff0a8" },
            new Racket { Id = "storm", Name = "Storm", Line = "The fastest one. Hits hard.", Add = new Ratings { Speed = 12, Power = 8, Defence = 5 }, Frame = "#24186e", Accent = "#8a4dff", Grip = "#17140f", Price = 8500, Grade = 3, Burst = "bolt", Form = "zig", Print = "crack", Third = "#12d8ff", Glow = "#fff36b" },
            new Racket { Id = "jade", Name = "Jade Dragon", Line = "Best control", Add = new Ratings { Touch = 13, Craft = 8, Stamina = 4 }, Frame = "#0f7a63", Accent = "#f2c94c", Grip = "#123f38", Price = 8500, Grade = 3, Burst = "ink", Form = "horn", Print = "scales", Third = "#46e6ac", Skin = "metal", Glow = "#c8ffe6" },
            new Racket { Id = "phoenix", Name = "Phoenix", Line = "Huge smashes, high jumps", Add = new Ratings { Power = 12, Jump = 8, Speed = 5 }, Frame = "#d4202a", Accent = "#ff8a1e", Grip = "#7a0f1c", Price = 9000, Grade = 3, Burst = "flame", Form = "wing", Print = "flame", Third = "#ffe36e", Glow = "#ffd23c" },
        };

        /// <summary>特效叫什么</summary>
        public static string BurstName(string burst) => burst switch
        {
            "flame" => "Flame smash",
            "bolt" => "Lightning smash",
            "petal" => "Petal smash",
            "frost" => "Frost smash",
            "ink" => "Ink smash",
            "star" => "Star smash",
            _ => "",
        };

        public static readonly Shoes[] AllShoes =
        {
            new Shoes { Id = "court", Name = "Classic", Line = "All-round", Add = new Ratings(), Color = "#ffffff", Accent = "#17324d", Gum = "#e0a15e", Price = 0 },
            new Shoes { Id = "grip", Name = "Sticky", Line = "Faster first step, uses more stamina", Add = new Ratings { Speed = 14, Defence = 4, Stamina = -4 }, Color = "#d4f33f", Accent = "#17140f", Gum = "#ff7d6b", Price = 400 },
            new Shoes { Id = "cushion", Name = "Cushion", Line = "Saves stamina, slower first step", Add = new Ratings { Stamina = 18, Defence = 5, Speed = -2 }, Color = "#a8d8ff", Accent = "#ffffff", Gum = "#ffb3cf", Price = 400 },
            new Shoes { Id = "spring", Name = "Spring", Line = "Higher jump, less grip", Add = new Ratings { Jump = 16, Speed = 5, Defence = -3 }, Color = "#ff7d6b", Accent = "#ffe36e", Gum = "#17324d", Price = 400 },
            new Shoes { Id = "berry", Name = "Berry", Line = "All-round", Add = new Ratings { Speed = 12, Stamina = 10, Jump = 8 }, Color = "#7b5cff", Accent = "#ff9ac4", Gum = "#9fe8c3", Price = 600 },
        };

        public static readonly string[] Prints = { "plain", "fade", "sash", "chevron", "halves", "stripes", "bolt", "hoops", "panel", "tiger", "koi", "stars" };

        /// <summary>own = 球员自己的那一身。配色照大家公认好看的那几类来：斜襟、人字、左右两色、天蓝竖条、网点渐变</summary>
        public static readonly Shirt[] Shirts =
        {
            new Shirt { Id = "own", Name = "Own colors", Colour = "", Dye = "", Print = "plain", Trim = "", Shorts = "", Price = 0 },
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
            new Cheer { Id = "monkey", Name = "Monkey", Line = "", Price = 0 },
            new Cheer { Id = "trophy", Name = "Trophy", Line = "", Price = 0 },
            new Cheer { Id = "dino", Name = "Dino", Line = "", Price = 150 },
            new Cheer { Id = "strut", Name = "Strut", Line = "", Price = 150 },
        };

        /// <summary>第一块是原来的霓虹馆，颜色写在着色器里。别的四块是普通地方，各有各的房子</summary>
        public static readonly CourtLook[] Courts =
        {
            new CourtLook { Id = "neon", Name = "Neon arena", Mat = "#0b839c", Apron = "#352375", Ground = "#352375", Line = "#ffffff", Lamp = "#ff70d0", Price = 0 },
            new CourtLook { Id = "school", Name = "School gym", Mat = "#c48c50", Apron = "#ad7440", Ground = "#ad7440", Line = "#ffffff", Lamp = "#fff1d0", Floor = "wood", Wide = 9.6f, Deep = 13.4f, High = 8.4f, Lit = 6.6f, Air = "#e9c896", Dusk = "#e6d3c4", Price = 500 },
            new CourtLook { Id = "club", Name = "Badminton club", Mat = "#17955c", Apron = "#0f6e4c", Ground = "#0f6e4c", Line = "#ffffff", Lamp = "#e8f4ff", Wide = 14.6f, Deep = 12.6f, High = 8, Lit = 6.4f, Next = 9.2f, Air = "#4b86a6", Dusk = "#c4ccdf", Price = 500 },
            new CourtLook { Id = "community", Name = "Community center", Mat = "#2f86a0", Apron = "#a5674a", Ground = "#a5674a", Line = "#fff3c4", Lamp = "#ffe2b0", Floor = "vinyl", Wide = 9, Deep = 12.8f, High = 6.8f, Lit = 6.2f, Air = "#d98f5c", Dusk = "#e0c0b0", Price = 600 },
            new CourtLook { Id = "training", Name = "Training hall", Mat = "#ad3944", Apron = "#692838", Ground = "#3b3547", Line = "#ffffff", Lamp = "#fff6ea", Wide = 9.4f, Deep = 13, High = 7.8f, Lit = 6.2f, Air = "#413b50", Dusk = "#b9b2cc", Price = 600 },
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

        public static CourtLook CourtOf(string id)
        {
            foreach (var x in Courts) if (x.Id == id) return x;
            return Courts[0];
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
