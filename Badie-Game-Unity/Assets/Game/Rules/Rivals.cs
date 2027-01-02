// 九个对手，对应 Badie 的 1–9 级。难度不只是“更快更准”，每个人有自己的打法，像真的在各地球馆碰到的人。
// 名字都是编的，不影射任何真球员
//
// 对应网页版的 rivals.ts

namespace Badie.Rules
{
    /// <summary>一个人的本事。用 class：对手表、比赛里指的是同一份</summary>
    public sealed class Skill
    {
        /// <summary>脚下</summary>
        public double Agility;
        /// <summary>耐力</summary>
        public double Stamina;
        /// <summary>看清球到起动，秒</summary>
        public double Reaction;
        /// <summary>手的稳定，越小越稳</summary>
        public double Spread;
        /// <summary>打到甜点的把握：击球质量的平均值</summary>
        public double Touch;
        /// <summary>杀球出手速度上限，米/秒</summary>
        public double Smash;
        /// <summary>力气：后场能不能把球打到底线，0.5–1.1</summary>
        public double Strength;
        /// <summary>起跳能多够多高，米</summary>
        public double Jump;
        /// <summary>女选手：打法上的数字照女子比赛量的来（起跳少一半）</summary>
        public bool Woman;
        /// <summary>接杀，0–1</summary>
        public double Defence;
        /// <summary>抢点：0 等球掉下来打，1 见高就打</summary>
        public double Eager;
        /// <summary>选球有多清醒：0 随手打，1 每次都打最难受的</summary>
        public double Sense;
        /// <summary>会不会记住你爱打哪（提前往那边靠）</summary>
        public double Reads;
        /// <summary>停顿、晃一下再出手的概率</summary>
        public double Hold;
        /// <summary>反手高点能打出正手几成力。多数人五六成，招牌反手杀的人八成多</summary>
        public double? Backhand;
        /// <summary>球拍上穿的线；空着就是 24 磅的普通线，电脑对手都是</summary>
        public Bed Bed;

        /// <summary>前面十三项，不算反手</summary>
        public const int Count = 13;

        public double this[int i]
        {
            get
            {
                switch (i)
                {
                    case 0: return Agility;
                    case 1: return Stamina;
                    case 2: return Reaction;
                    case 3: return Spread;
                    case 4: return Touch;
                    case 5: return Smash;
                    case 6: return Strength;
                    case 7: return Jump;
                    case 8: return Defence;
                    case 9: return Eager;
                    case 10: return Sense;
                    case 11: return Reads;
                    default: return Hold;
                }
            }
            set
            {
                switch (i)
                {
                    case 0: Agility = value; break;
                    case 1: Stamina = value; break;
                    case 2: Reaction = value; break;
                    case 3: Spread = value; break;
                    case 4: Touch = value; break;
                    case 5: Smash = value; break;
                    case 6: Strength = value; break;
                    case 7: Jump = value; break;
                    case 8: Defence = value; break;
                    case 9: Eager = value; break;
                    case 10: Sense = value; break;
                    case 11: Reads = value; break;
                    default: Hold = value; break;
                }
            }
        }

        public Skill Copy() => (Skill)MemberwiseClone();
    }

    /// <summary>各种球的偏好：1 = 不偏不倚，不写也是 1</summary>
    public sealed class Taste
    {
        public double? Clear, Smash, JumpSmash, Drop, Drive, Push, Kill, Lift, Net, Block, Cross, Body, Repeat;

        public double? Of(Stroke stroke)
        {
            switch (stroke)
            {
                case Stroke.Clear: return Clear;
                case Stroke.Smash: return Smash;
                case Stroke.JumpSmash: return JumpSmash;
                case Stroke.Drop: return Drop;
                case Stroke.Drive: return Drive;
                case Stroke.Push: return Push;
                case Stroke.Kill: return Kill;
                case Stroke.Lift: return Lift;
                case Stroke.Net: return Net;
                case Stroke.Block: return Block;
                default: return null;
            }
        }
    }

    public sealed class Look
    {
        /// <summary>哪一位球员（Roster.cs 的 Id，九位对手是小写的名字）：潮玩样子和头像按它找。自己捏的人没有；名字是自己起的，不拿来认人</summary>
        public string Who;
        /// <summary>印在背后的名字和号码</summary>
        public string Name, Number;
        /// <summary>眼珠的颜色；不写就照原来的画</summary>
        public string Eye;
        public string Skin;
        public string Hair;
        /// <summary>以前的整头发型（FeaturesRules.HairOf 拆成刘海和后发）：short、bun、curly、tail、crop、band；band = 戴发带</summary>
        public string Cut;
        public string Shirt;
        public string Trim;
        public string Shorts;
        public string Shoes;
        /// <summary>球衣上的花和它的颜色；不写就是一个颜色</summary>
        public string Print;
        public string Dye;
        /// <summary>球鞋的第二个颜色和鞋底；不写就照球衣配</summary>
        public string Accent;
        public string Gum;
        public double Height;
        /// <summary>体型；不写就是标准身材。只管样子，不影响打球的本事</summary>
        public Shape Shape;
        /// <summary>刘海、后发（FeaturesRules.Fronts / Backs）；不写就照 Cut 来</summary>
        public string Front, Back;
        /// <summary>挑染的颜色；前面带 tip: 是只染发梢</summary>
        public string Streak;
        /// <summary>潮玩人物穿哪一款上衣、下装（FeaturesRules.Tops / Bottoms），长不长睫毛；不写就给一套默认的</summary>
        public string Top, Bottom;
        /// <summary>腿上穿什么（FeaturesRules.Legs）：袜子、压力裤、护膝……不写就照下装配</summary>
        public string Legs;
        /// <summary>袜子（紧身裤）、裤子侧面那一条、护膝的颜色；不写就照别的颜色配</summary>
        public string Hose, Stripe, Pad;
        public bool? Lash;
        /// <summary>捏出来的脸；没有就是原来画的那种</summary>
        public Drawn? Face;

        public Look Copy() => (Look)MemberwiseClone();
    }

    public sealed class Rival
    {
        public int Level;
        public string Name;
        /// <summary>网站上的城市：国家代码 + 城市页</summary>
        public string City;
        /// <summary>纬度、经度</summary>
        public double Lat, Lon;
        public string Country;
        public string Path;
        public int Hand;
        /// <summary>一句话说打法（英文原文 = 翻译的 key）</summary>
        public string Line;
        public Skill Skill;
        public Taste Taste;
        public Look Look;
        /// <summary>动作更像哪一类真实球员：0 控制型，1 进攻型；不写 = 都有</summary>
        public int? Style;
        /// <summary>朋友自己选的球拍；电脑对手的跟着球衣配</summary>
        public string Racket;
        /// <summary>朋友穿的线和磅数</summary>
        public string String;
        public int Tension = StringRules.Usual;
        /// <summary>别的玩家的克隆体：人是他的，电脑在打</summary>
        public bool Clone;
        /// <summary>赢了以后跳什么；没写就按等级轮着来</summary>
        public string Win;

        public Rival Copy() => (Rival)MemberwiseClone();
    }

    public static class RivalsRules
    {
        static Skill S(double agility, double stamina, double reaction, double spread, double touch, double smash, double strength, double jump, double defence, double eager, double sense, double reads, double hold) => new Skill
        {
            Agility = agility, Stamina = stamina, Reaction = reaction, Spread = spread, Touch = touch, Smash = smash, Strength = strength, Jump = jump, Defence = defence, Eager = eager, Sense = sense, Reads = reads, Hold = hold,
        };

        public static readonly Rival[] Rivals =
        {
            new Rival
            {
                Level = 1, Name = "Aino", City = "Helsinki", Lat = 60.17, Lon = 24.94, Country = "FI", Path = "/courts/fi/helsinki-uusimaa/", Hand = 1,
                Line = "First month on court",
                Style = 4,
                Skill = S(0.56, 0.8, 0.36, 1.5, 0.64, 64, 0.64, 0, 0.05, 0.1, 0, 0, 0),
                Taste = new Taste { Clear = 1.6, Lift = 1.6, Smash = 0.15, Drop = 0.4, Net = 0.5, Cross = 0.3, Body = 2.2 },
                Look = new Look { Who = "aino", Skin = "#f3cdb0", Hair = "#d9b36c", Cut = "tail", Front = "airy", Back = "braids", Shirt = "#9fe8c3", Trim = "#17140f", Shorts = "#17140f", Shoes = "#ffffff", Height = 1.7,
                    Shape = new Shape { Weight = 0.3, Muscle = -0.4, Shoulders = -0.5, Chest = -0.2, Hips = 0.35, Arms = -0.2, Forearms = -0.3, Neck = -0.6, Face = 0.35, Jaw = -0.4, Chin = -0.35 } },
            },
            new Rival
            {
                Level = 2, Name = "Tom", City = "London", Lat = 51.5, Lon = -0.1, Country = "GB", Path = "/courts/gb/london-southwark/", Hand = 1,
                Line = "Lifts high, waits for errors",
                Skill = S(0.64, 0.95, 0.31, 1.22, 0.74, 67, 0.74, 0, 0.2, 0.25, 0.18, 0, 0),
                Taste = new Taste { Clear = 2.4, Lift = 2.2, Smash = 0.2, Drop = 0.5, Drive = 0.4, Net = 0.5, Cross = 0.7 },
                Look = new Look { Who = "tom", Skin = "#e8b48f", Hair = "#7a4b2a", Cut = "curly", Front = "curls", Back = "curls", Shirt = "#ffc98f", Trim = "#17140f", Shorts = "#3a4a6b", Shoes = "#ffffff", Height = 1.82,
                    Shape = new Shape { Weight = 0.6, Muscle = -0.5, Shoulders = -0.2, Waist = 0.35, Calves = -0.2, Legs = 0.1, Face = 0.25, Chin = 0.2 } },
            },
            new Rival
            {
                Level = 3, Name = "Nok", City = "Bangkok", Lat = 13.75, Lon = 100.52, Country = "TH", Path = "/courts/th/", Hand = 1,
                Line = "Loves the drop shot",
                Style = 4,
                Skill = S(0.7, 0.95, 0.28, 0.9, 0.79, 71, 0.76, 0.08, 0.3, 0.45, 0.38, 0.1, 0.05),
                Taste = new Taste { Drop = 2.6, Net = 1.6, Block = 1.6, Clear = 1, Smash = 0.35, Cross = 1.2 },
                Look = new Look { Who = "nok", Skin = "#c98f63", Hair = "#1c1512", Cut = "bun", Front = "airy", Back = "buns", Streak = "tip:#ff9ac4", Shirt = "#ffb3cf", Trim = "#17140f", Shorts = "#17140f", Shoes = "#ffe36e", Height = 1.65,
                    Shape = new Shape { Weight = -0.45, Muscle = -0.4, Shoulders = -0.6, Waist = -0.3, Hips = 0.1, Arms = -0.4, Forearms = -0.35, Neck = -0.6, Head = 0.15, Jaw = -0.6, Chin = -0.3 } },
            },
            new Rival
            {
                Level = 4, Name = "Min-jun", City = "Seoul", Lat = 37.55, Lon = 126.98, Country = "KR", Path = "/courts/kr/seoul/", Hand = 1,
                Line = "Doubles player. Flat and fast.",
                Style = 1,
                Skill = S(0.78, 1, 0.25, 0.94, 0.83, 79, 0.83, 0.16, 0.45, 0.7, 0.45, 0.2, 0),
                Taste = new Taste { Drive = 2.6, Push = 2.4, Smash = 1.5, Clear = 0.6, Lift = 0.6, Net = 0.7, Body = 2 },
                Look = new Look { Who = "min-jun", Skin = "#edc19d", Hair = "#201a17", Cut = "short", Front = "comma", Back = "block", Shirt = "#a8d8ff", Trim = "#17140f", Shorts = "#ffffff", Shoes = "#d4f33f", Height = 1.78,
                    Shape = new Shape { Weight = 0.15, Muscle = 0.35, Shoulders = 0.25, Thighs = 0.35, Legs = -0.4, Neck = 0.3, Face = 0.35, Jaw = 0.4, Chin = -0.3 } },
            },
            new Rival
            {
                Level = 5, Name = "Priya", City = "Bangalore", Lat = 12.97, Lon = 77.59, Country = "IN", Path = "/courts/in/bangalore-karnataka/", Hand = -1,
                Line = "Left-handed",
                Style = 4,
                Skill = S(0.84, 1.05, 0.24, 0.86, 0.845, 84, 0.86, 0.2, 0.5, 0.65, 0.6, 0.3, 0.1),
                Taste = new Taste { Smash = 1.2, Drop = 1.3, Cross = 1.5 },
                Look = new Look { Who = "priya", Skin = "#a86a43", Hair = "#17110e", Cut = "tail", Front = "side", Back = "braid", Shirt = "#c8beff", Trim = "#17140f", Shorts = "#17140f", Shoes = "#ffb3cf", Height = 1.72,
                    Shape = new Shape { Weight = -0.2, Shoulders = -0.35, Waist = -0.4, Hips = 0.25, Arms = -0.3, Forearms = -0.3, Legs = 0.4, Reach = 0.3, Neck = -0.6, Face = -0.3, Jaw = -0.4 } },
            },
            new Rival
            {
                Level = 6, Name = "Wei", City = "Kuala Lumpur", Lat = 3.14, Lon = 101.69, Country = "MY", Path = "/courts/my/kuala-lumpur/", Hand = 1,
                Line = "Owns the net",
                Skill = S(0.91, 1.05, 0.22, 0.79, 0.85, 89, 0.88, 0.22, 0.58, 0.75, 0.64, 0.4, 0.15),
                Taste = new Taste { Net = 2, Drop = 1.4, Block = 1.4, Kill = 1.6, Lift = 0.7, Repeat = 1.3 },
                Look = new Look { Who = "wei", Skin = "#d8a273", Hair = "#17110e", Cut = "crop", Front = "crop", Back = "buzz", Shirt = "#ffe36e", Trim = "#17140f", Shorts = "#17140f", Shoes = "#ffffff", Height = 1.76,
                    Shape = new Shape { Weight = 0.3, Muscle = 0.3, Shoulders = 0.1, Thighs = 0.3, Calves = 0.3, Legs = -0.5, Reach = -0.2, Neck = 0.35, Head = 0.2, Face = 0.5, Jaw = 0.2 } },
            },
            new Rival
            {
                Level = 7, Name = "Freja", City = "Copenhagen", Lat = 55.68, Lon = 12.57, Country = "DK", Path = "/courts/dk/", Hand = 1,
                Line = "Punishes short lifts",
                Style = 4,
                Skill = S(0.95, 1.1, 0.21, 0.77, 0.86, 100, 0.94, 0.34, 0.58, 0.75, 0.66, 0.45, 0.12),
                Taste = new Taste { Smash = 1.9, JumpSmash = 1.9, Clear = 0.9, Drop = 1, Net = 1.2 },
                Look = new Look { Who = "freja", Skin = "#f0c6a6", Hair = "#e2c27a", Cut = "band", Front = "tendrils", Back = "pony", Shirt = "#ff7d6b", Trim = "#ffffff", Shorts = "#17140f", Shoes = "#ffffff", Height = 1.84,
                    Shape = new Shape { Muscle = 0.15, Shoulders = -0.1, Waist = -0.5, Hips = 0.2, Arms = -0.2, Forearms = -0.2, Thighs = 0.25, Calves = 0.2, Legs = 0.5, Reach = 0.2, Neck = -0.45, Jaw = -0.2, Chin = 0.2 } },
            },
            new Rival
            {
                Level = 8, Name = "Rafi", City = "Jakarta", Lat = -6.2, Lon = 106.83, Country = "ID", Path = "/courts/id/dki-jakarta-jakarta-raya/", Hand = 1,
                Line = "Master of the hold",
                Skill = S(0.98, 1.12, 0.2, 0.71, 0.875, 95, 0.92, 0.28, 0.68, 0.8, 0.7, 0.55, 0.3),
                Taste = new Taste { Repeat = 1.8, Net = 1.4, Push = 1.3, Drop = 1.3 },
                Look = new Look { Who = "rafi", Skin = "#b57a4e", Hair = "#17110e", Cut = "short", Front = "curls", Back = "fade", Shirt = "#17140f", Trim = "#d4f33f", Shorts = "#17140f", Shoes = "#d4f33f", Height = 1.74,
                    Shape = new Shape { Weight = -0.5, Muscle = 0.1, Waist = -0.2, Arms = -0.2, Calves = 0.2, Legs = 0.3, Reach = 0.4, Neck = -0.2, Face = -0.35, Jaw = 0.2 } },
            },
            new Rival
            {
                Level = 9, Name = "Haruka", City = "Tokyo", Lat = 35.68, Lon = 139.7, Country = "JP", Path = "/courts/jp/", Hand = 1,
                Line = "Gets everything back",
                Style = 4,
                Skill = S(1.03, 1.25, 0.19, 0.65, 0.89, 97, 0.94, 0.28, 0.8, 0.85, 0.76, 0.65, 0.2),
                Taste = new Taste(),
                Look = new Look { Who = "haruka", Skin = "#f0cba9", Hair = "#1b1614", Cut = "bun", Front = "blunt", Back = "bob", Shirt = "#ffffff", Trim = "#d22f35", Shorts = "#d22f35", Shoes = "#ffffff", Height = 1.68,
                    Shape = new Shape { Weight = -0.35, Muscle = -0.1, Shoulders = -0.5, Waist = -0.3, Hips = 0.15, Arms = -0.35, Forearms = -0.3, Calves = 0.3, Legs = -0.2, Neck = -0.55, Head = 0.2, Face = 0.1, Jaw = -0.55, Chin = -0.4 } },
            },
        };
    }
}
