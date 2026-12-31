// 捏人：脸上每一项都是从几个里挑一个，体型每一项是一根滑杆。存成一串数字，联机时也发这一串：
//   肤色.发色.发型.眼睛.眉毛.嘴.配饰[.刘海.后发.挑染.体型那十八项[.上衣.下装.睫毛]]
// 后面方括号里的可以没有（以前存的只有前七个），没有就照发型给刘海和后发、体型是标准的。
// 顺序不能动、只能往后加：别人已经存下来的人会变样
//
// 对应网页版的 features.ts

using System;
using System.Globalization;
using static Badie.Rules.JsMath;

namespace Badie.Rules
{
    /// <summary>画脸要用的几样</summary>
    public struct Drawn
    {
        public string Eyes, Brows, Mouth, Extra;
    }

    /// <summary>体型的十八项，次序就是存的次序。各是什么意思见 Motion/Shape.cs</summary>
    public enum BodyPart { Height, Weight, Muscle, Shoulders, Chest, Waist, Hips, Arms, Forearms, Thighs, Calves, Legs, Reach, Neck, Head, Face, Jaw, Chin }

    /// <summary>身高以外的十七项，−1…1，0 是标准身材。身高单独写在 Look.Height 里</summary>
    public struct Shape
    {
        public double Weight, Muscle, Shoulders, Chest, Waist, Hips, Arms, Forearms, Thighs, Calves, Legs, Reach, Neck, Head, Face, Jaw, Chin;

        public double this[BodyPart part]
        {
            get
            {
                switch (part)
                {
                    case BodyPart.Weight: return Weight;
                    case BodyPart.Muscle: return Muscle;
                    case BodyPart.Shoulders: return Shoulders;
                    case BodyPart.Chest: return Chest;
                    case BodyPart.Waist: return Waist;
                    case BodyPart.Hips: return Hips;
                    case BodyPart.Arms: return Arms;
                    case BodyPart.Forearms: return Forearms;
                    case BodyPart.Thighs: return Thighs;
                    case BodyPart.Calves: return Calves;
                    case BodyPart.Legs: return Legs;
                    case BodyPart.Reach: return Reach;
                    case BodyPart.Neck: return Neck;
                    case BodyPart.Head: return Head;
                    case BodyPart.Face: return Face;
                    case BodyPart.Jaw: return Jaw;
                    case BodyPart.Chin: return Chin;
                    default: return 0;
                }
            }
            set
            {
                switch (part)
                {
                    case BodyPart.Weight: Weight = value; break;
                    case BodyPart.Muscle: Muscle = value; break;
                    case BodyPart.Shoulders: Shoulders = value; break;
                    case BodyPart.Chest: Chest = value; break;
                    case BodyPart.Waist: Waist = value; break;
                    case BodyPart.Hips: Hips = value; break;
                    case BodyPart.Arms: Arms = value; break;
                    case BodyPart.Forearms: Forearms = value; break;
                    case BodyPart.Thighs: Thighs = value; break;
                    case BodyPart.Calves: Calves = value; break;
                    case BodyPart.Legs: Legs = value; break;
                    case BodyPart.Reach: Reach = value; break;
                    case BodyPart.Neck: Neck = value; break;
                    case BodyPart.Head: Head = value; break;
                    case BodyPart.Face: Face = value; break;
                    case BodyPart.Jaw: Jaw = value; break;
                    case BodyPart.Chin: Chin = value; break;
                }
            }
        }

        public bool Same(in Shape o)
        {
            for (var i = BodyPart.Weight; i <= BodyPart.Chin; i++) if (this[i] != o[i]) return false;
            return true;
        }
    }

    public struct Features
    {
        public int Skin, Hair, Cut, Eyes, Brows, Mouth, Extra;
        /// <summary>刘海、后发；−1 = 没单独挑过，照发型来</summary>
        public int Front, Back;
        public int Streak;
        /// <summary>体型那十八格，0–20。几份脸会共用一个，别就地改：要改用 With</summary>
        public int[] Body;
        /// <summary>上衣、下装（Tops、Bottoms 的第几款）和长不长睫毛</summary>
        public int Top, Bottom, Lash;
        /// <summary>上衣、下装的颜色：0 = 原来那个，1… 是 Cloths 的第几个</summary>
        public int Shirt, Shorts;
        /// <summary>腿上穿什么：0 = 照下装配，1… 是 Legs 的第几款；和它的颜色</summary>
        public int Legs, Hose;

        /// <summary>脸上那几项</summary>
        public const int Count = 7;
        public int this[int i]
        {
            get => i == 0 ? Skin : i == 1 ? Hair : i == 2 ? Cut : i == 3 ? Eyes : i == 4 ? Brows : i == 5 ? Mouth : Extra;
            set
            {
                switch (i)
                {
                    case 0: Skin = value; break;
                    case 1: Hair = value; break;
                    case 2: Cut = value; break;
                    case 3: Eyes = value; break;
                    case 4: Brows = value; break;
                    case 5: Mouth = value; break;
                    default: Extra = value; break;
                }
            }
        }

        /// <summary>一根滑杆拨到第几格</summary>
        public Features With(BodyPart part, int step)
        {
            var f = this;
            f.Body = (int[])Body.Clone();
            f.Body[(int)part] = step;
            return f;
        }
    }

    /// <summary>一键体型：和标准身材差几格</summary>
    public sealed class Build
    {
        public string Name;
        public (BodyPart Part, int More)[] Parts;
    }

    /// <summary>细调的一组滑杆，镜头看哪儿（player、shirt、legs、face）</summary>
    public sealed class BodyGroup
    {
        public string Name, View;
        public (BodyPart Part, string Name)[] Sliders;
    }

    public static class FeaturesRules
    {
        public static readonly string[] Skins = { "#f6d3b8", "#eec3a0", "#e6b48c", "#d8a273", "#c98f63", "#a86a43", "#7d4a2e", "#5a3423" };
        public static readonly string[] Hairs = { "#1c1512", "#4a3021", "#8a5a34", "#d9a441", "#c4482f", "#b9b4aa", "#ff9ac4", "#7d9bff", "#5fcf8a", "#d6e6dc", "#fd5f91" };
        public static readonly string[] Cuts = { "short", "crop", "tail", "bun", "curly", "band" };
        /// <summary>刘海和后发随便搭。每一样是一个模型文件（game/hair/front-….bin、back-….bin）；none = 没有这一块</summary>
        public static readonly string[] Fronts = { "none", "crumb", "airy", "blunt", "mshape", "wings", "curtain", "comma", "side", "sweep", "tendrils", "curls", "crop", "spiky", "pomp", "slick", "doll", "scallop", "flick", "notch", "tower" };
        public static readonly string[] Backs = { "none", "buzz", "fade", "block", "flat", "short", "wolf", "mohawk", "curls", "afro", "dreads", "bob", "lob", "long", "wave", "half", "low", "pony", "sidepony", "twin", "braid", "braids", "bun", "lowbun", "buns", "horns", "bell", "quiff", "spiky", "tower", "knot", "sidebun", "wild", "mane" };
        /// <summary>最后那几款只有潮玩画风才有，以前的画风里换成最像的一款，也不给挑</summary>
        public static int FrontsShown => Style.Pop ? Fronts.Length : Array.IndexOf(Fronts, "doll");
        public static int BacksShown => Style.Pop ? Backs.Length : Array.IndexOf(Backs, "horns");
        public static int HairsShown => Hairs.Length - (Style.Pop ? 0 : 2);
        static string OldFront(string x) => x == "none" ? "" : Style.Pop ? x : x switch { "doll" or "notch" => "blunt", "scallop" => "crumb", "flick" => "side", "tower" => "curls", _ => x };
        static string OldBack(string x) => x == "none" ? "" : Style.Pop ? x : x switch
        {
            "horns" => "twin", "bell" => "bob", "quiff" => "flat", "spiky" => "short", "tower" => "curls", "knot" => "bun", "sidebun" => "lowbun", "wild" => "wolf", "mane" => "long", _ => x,
        };
        /// <summary>有几款后面的头发只配这几种刘海好看：随机的时候照着挑，自己想怎么搭都行</summary>
        static string[] Fits(string back) => !Style.Pop ? null : back switch
        {
            "mohawk" => new[] { "none", "crop", "spiky", "pomp", "slick" }, "flat" or "knot" => new[] { "none", "slick" }, "buzz" => new[] { "none", "crop", "slick" },
            "quiff" => new[] { "none", "pomp", "slick" }, "tower" => new[] { "none", "tower", "curls" }, "spiky" => new[] { "none", "crop", "spiky", "crumb" },
            "mane" => new[] { "none", "sweep", "slick" }, "wild" => new[] { "mshape", "crumb", "spiky", "notch" }, _ => null,
        };
        /// <summary>读屏的时候念的名字（英文原文 = 翻译的 key），次序和上面两行一样</summary>
        public static readonly string[] FrontNames =
        {
            "No bangs", "Choppy bangs", "Wispy bangs", "Straight bangs", "Split bangs", "Curtain bangs", "Center part", "Comma hair",
            "Side part", "Long side bangs", "Face-framing strands", "Curly bangs", "Short crop", "Spikes", "Quiff", "Slicked back", "Rounded bangs",
            "Scalloped bangs", "Flipped bangs", "Notched bangs", "Curls in front",
        };
        public static readonly string[] BackNames =
        {
            "Bald", "Buzz cut", "Fade", "Undercut", "Flat top", "Short hair", "Wolf cut", "Mohawk", "Short curls", "Afro", "Locs",
            "Bob", "Shoulder length", "Long and straight", "Long waves", "Half-up bun", "Low ponytail", "High ponytail", "Side ponytail", "Pigtails",
            "Braid", "Two braids", "Top bun", "Low bun", "Space buns", "Curled pigtails",
            "Rounded bob", "Swept-up hair", "Spiky hair", "Curly top fade", "Slicked-back knot", "Side bun", "Wild long hair", "Long spiky hair",
        };
        /// <summary>以前的整头发型拆成哪款刘海、哪款后发，次序和 Cuts 一样</summary>
        static readonly (string Front, string Back)[] old = { ("crumb", "short"), ("crop", "fade"), ("none", "pony"), ("none", "bun"), ("curls", "curls"), ("spiky", "short") };
        /// <summary>染的颜色</summary>
        public static readonly string[] Dyes = { "#f5f0e6", "#ff7d6b", "#ff9ac4", "#c8beff", "#7d9bff", "#a8d8ff", "#5fcf8a", "#d4f33f", "#ffe36e", "#c4482f", "#17140f" };
        /// <summary>染发：第一个是不染，然后是挑几束，最后是染发梢（前面带 tip:）</summary>
        public static readonly string[] Streaks = AllStreaks();
        static string[] AllStreaks()
        {
            var list = new string[1 + Dyes.Length * 2];
            list[0] = "";
            for (var i = 0; i < Dyes.Length; i++)
            {
                list[1 + i] = Dyes[i];
                list[1 + Dyes.Length + i] = "tip:" + Dyes[i];
            }
            return list;
        }

        /// <summary>体型有几项；每一项 0–20，10 是标准。前十五项是身子，后三项是脸型</summary>
        public const int BodyCount = 18, BodyMax = 20;
        const int FromFace = (int)BodyPart.Face;
        /// <summary>滑杆第几格是多高（米）</summary>
        public static double Tall(int step) => 1.55 + step * 0.0225;

        public static readonly string[] Eyes = { "plain", "googly", "dots", "sleepy", "shiny", "wonky", "wide" };
        public static readonly string[] Brows = { "plain", "thick", "worried", "mono", "none" };
        public static readonly string[] Mouths = { "plain", "grin", "teeth", "tongue", "pout", "cat", "wobble" };
        /// <summary>潮玩画风的上衣和下装，每一款是一个模型文件（game/pop/wear/top-….bin、bottom-….bin）</summary>
        public static readonly string[] Tops = { "tee", "zip", "tank", "hood", "jersey", "vest", "jacket", "bomber", "shell", "slouch", "puffer", "armlet" };
        public static readonly string[] Bottoms = { "bubble", "pants", "wide", "skirt", "puff", "puffpad", "pufftall", "widepad", "slacks", "belted", "swing" };
        /// <summary>腿上穿的，跟哪条下装都能搭（game/pop/wear/legs-….bin）。长裤盖住了就不画</summary>
        public static readonly string[] Legs = { "bare", "slouch", "long", "calf", "capri", "tights", "single", "pads", "longpads", "warmers" };
        /// <summary>以前护膝、长袜是和短裤做在一起的，编号还留着：样子就是那条短裤</summary>
        public static string Cut(string bottom) => bottom switch { "puffpad" or "pufftall" => "puff", "widepad" => "wide", _ => bottom };
        /// <summary>这个人腿上穿什么；长裤里面看不见，是空的</summary>
        public static string LegsOf(Look look) => look.Bottom is "pants" or "slacks" ? null : look.Legs ?? LegsWith(look.Bottom);
        /// <summary>下装本来配的那一款，不用另外买</summary>
        public static string LegsWith(string bottom) => bottom switch
        {
            "bubble" or "puffpad" => "pads", "widepad" => "longpads", "wide" or "pufftall" or null => "long", "skirt" => "tights", "swing" => "warmers", _ => "slouch"
        };
        /// <summary>贴着腿的那几款：压力裤、小腿套</summary>
        public static bool Tight(string legs) => legs is "calf" or "capri" or "tights" or "single";
        /// <summary>衣服能选的颜色</summary>
        public static readonly string[] Cloths = { "#ffffff", "#3c2b50", "#e5383b", "#ff8a3d", "#ffd23f", "#0f9a6a", "#9fe8c3", "#8fcdf7", "#2f6bff", "#7b5cff", "#ff9ac4", "#fc4f90" };
        // 与云端 game_items 对齐。染料买一次，上下装共用。0 是原色，1 是白色。
        public static readonly string[] FabricDyes = { "base", "white", "plum", "red", "orange", "gold", "jade", "mint", "ice", "blue", "violet", "pink", "rose" };
        public static readonly int[] TopPrices = { 0, 0, 350, 650, 500, 850, 1100, 1500, 1300, 800, 950, 900 };
        public static readonly int[] BottomPrices = { 400, 0, 300, 0, 500, 750, 950, 650, 600, 650, 550 };
        public static readonly int[] LegsPrices = { 0, 0, 150, 200, 250, 300, 400, 350, 450, 500 };
        public static readonly int[] DyePrices = { 0, 0, 100, 100, 100, 150, 150, 200, 200, 250, 300, 350, 400 };
        /// <summary>不再卖的款：买过的、正穿着的还在，别人看不到</summary>
        public static bool Retired(string piece) => piece is "top:jersey" or "top:vest" or "bottom:widepad" or "bottom:puffpad" or "bottom:pufftall";
        public static string[] Names(string group) => group switch
        {
            "top" => Tops, "bottom" => Bottoms, "legs" => Legs, "dye" => FabricDyes, _ => throw new ArgumentException(group)
        };
        public static string Item(string group, int index) => group + ":" + Names(group)[index];
        public static int Cost(string item)
        {
            var i = item.IndexOf(':');
            var (names, prices) = item.Substring(0, i) switch
            {
                "top" => (Tops, TopPrices), "bottom" => (Bottoms, BottomPrices), "legs" => (Legs, LegsPrices), "dye" => (FabricDyes, DyePrices),
                _ => throw new ArgumentException(item)
            };
            return prices[Array.IndexOf(names, item.Substring(i + 1))];
        }
        public static string Allowed(string code, Func<string, bool> owned)
        {
            if (string.IsNullOrEmpty(code)) return code;
            var f = Unpack(code);
            int Keep(string key, int n, int fallback) => Cost(Item(key, n)) == 0 || owned(Item(key, n)) ? n : fallback;
            f.Top = Keep("top", f.Top, Face.Top);
            f.Bottom = Keep("bottom", f.Bottom, Face.Bottom);
            f.Shirt = Keep("dye", f.Shirt, 0);
            f.Shorts = Keep("dye", f.Shorts, 0);
            if (f.Legs > 0) f.Legs = Keep("legs", f.Legs - 1, -1) + 1;
            f.Hose = Keep("dye", f.Hose, 0);
            return Pack(f);
        }
        public static readonly string[] TopNames = { "Crop top", "Zip top", "Vest", "Hoodie", "Jersey", "Sleeveless zip top", "Track jacket", "Bomber jacket", "Windbreaker", "Sweatshirt", "Puff-sleeve top", "Arm-sleeve top" };
        public static readonly string[] BottomNames = { "Bubble shorts", "Balloon trousers", "Wide shorts", "Pleated skirt", "Sport shorts", "Sport shorts, knee pads", "Sport shorts, long socks", "Wide shorts, knee pads", "Straight trousers", "Belted shorts", "Flared skirt" };
        public static readonly string[] LegsNames = { "Ankle socks", "Slouch socks", "Long socks", "Calf sleeves", "Cropped tights", "Compression tights", "One-leg tights", "Knee pads", "Long socks, knee pads", "Leg warmers" };
        public static readonly string[] Extras = { "none", "glasses", "shades", "moustache", "beard", "freckles", "plaster", "blush" };

        /// <summary>脸上第几项有几个可以挑</summary>
        public static readonly int[] Choices = { Skins.Length, Hairs.Length, Cuts.Length, Eyes.Length, Brows.Length, Mouths.Length, Extras.Length };

        /// <summary>默认高 1.775，和模型一样</summary>
        static readonly int[] plain = { 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10 };
        public static readonly Features Face = new Features { Skin = 2, Hair = 0, Cut = 0, Eyes = 1, Brows = 0, Mouth = 0, Extra = 0, Front = -1, Back = -1, Streak = 0, Body = plain, Top = 1, Bottom = 1, Lash = 0 };

        /// <summary>这个人头上是哪两块；空的 = 没有</summary>
        public static (string Front, string Back) HairOf(Look look) => HairOf(look.Cut, look.Front, look.Back);
        static (string Front, string Back) HairOf(string cut, string front, string back)
        {
            var o = old[Math.Max(0, Array.IndexOf(Cuts, cut))];
            front ??= o.Front;
            back ??= o.Back;
            return (OldFront(front), OldBack(back));
        }

        /// <summary>后面那些都没动过，就还存成以前的七个数。没挑过的刘海、后发写 99</summary>
        public static string Pack(in Features f)
        {
            var head = string.Join(".", new[] { f.Skin, f.Hair, f.Cut, f.Eyes, f.Brows, f.Mouth, f.Extra });
            var worn = f.Top != Face.Top || f.Bottom != Face.Bottom || f.Lash != Face.Lash;
            var legs = f.Legs != 0 || f.Hose != 0;
            var dyed = f.Shirt != 0 || f.Shorts != 0 || legs;
            if (!worn && !dyed && f.Front < 0 && f.Back < 0 && f.Streak == 0 && Array.TrueForAll(f.Body, x => x == 10)) return head;
            var all = $"{head}.{(f.Front < 0 ? 99 : f.Front)}.{(f.Back < 0 ? 99 : f.Back)}.{f.Streak}.{string.Join(".", f.Body)}";
            if (legs) return $"{all}.{f.Top}.{f.Bottom}.{f.Lash}.{f.Shirt}.{f.Shorts}.{f.Legs}.{f.Hose}";
            if (dyed) return $"{all}.{f.Top}.{f.Bottom}.{f.Lash}.{f.Shirt}.{f.Shorts}";
            return worn ? $"{all}.{f.Top}.{f.Bottom}.{f.Lash}" : all;
        }

        /// <summary>认不出来的、超出范围的，一律用默认的脸</summary>
        public static Features Unpack(string code)
        {
            var part = (code ?? "").Split('.');
            if (part.Length < Features.Count) return Face;
            var f = Face;
            for (var i = 0; i < Features.Count; i++)
            {
                var n = Known(part[i], Choices[i]);
                if (n < 0) return Face;
                f[i] = n;
            }
            const int tail = Features.Count + 3 + BodyCount;
            if (part.Length < tail) return f;
            // 新版本里才有的发型，旧版本不认得：照发型来，别的照收
            f.Front = Known(part[7], Fronts.Length);
            f.Back = Known(part[8], Backs.Length);
            f.Streak = Math.Max(0, Known(part[9], Streaks.Length));
            f.Body = new int[BodyCount];
            for (var i = 0; i < BodyCount; i++)
            {
                var n = Known(part[10 + i], BodyMax + 1);
                f.Body[i] = n < 0 ? 10 : n;
            }
            int More(int i, int list, int or)
            {
                var n = part.Length > tail + i ? Known(part[tail + i], list) : -1;
                return n < 0 ? or : n;
            }
            (f.Top, f.Bottom, f.Lash) = (More(0, Tops.Length, f.Top), More(1, Bottoms.Length, f.Bottom), More(2, 2, 0));
            (f.Shirt, f.Shorts) = (More(3, Cloths.Length + 1, 0), More(4, Cloths.Length + 1, 0));
            (f.Legs, f.Hose) = (More(5, Legs.Length + 1, 0), More(6, Cloths.Length + 1, 0));
            return f;
        }

        /// <summary>第几个；认不出来是 −1。空着的算 0，和网页一样</summary>
        static int Known(string s, int list)
        {
            var n = 0;
            if (s.Trim().Length > 0 && !int.TryParse(s, NumberStyles.Integer, CultureInfo.InvariantCulture, out n)) return -1;
            return n >= 0 && n < list ? n : -1;
        }

        /// <summary>换上这张脸</summary>
        public static Look WithFace(Look look, in Features f)
        {
            var l = look.Copy();
            l.Skin = Skins[f.Skin];
            l.Hair = Hairs[f.Hair];
            l.Cut = Cuts[f.Cut];
            l.Height = Tall(f.Body[0]);
            l.Front = f.Front < 0 ? null : Fronts[f.Front];
            l.Back = f.Back < 0 ? null : Backs[f.Back];
            l.Streak = f.Streak == 0 ? null : Streaks[f.Streak];
            for (var i = 1; i < BodyCount; i++) l.Shape[(BodyPart)i] = f.Body[i] / 10.0 - 1;
            (l.Top, l.Bottom, l.Lash) = (Tops[f.Top], Bottoms[f.Bottom], f.Lash == 1);
            l.Legs = f.Legs == 0 ? null : Legs[f.Legs - 1];
            // 深色上衣配亮领口，别的颜色领口照旧；粉的、红的裤子，裤边换成奶白
            if (f.Shirt > 0) (l.Shirt, l.Trim) = (Cloths[f.Shirt - 1], f.Shirt == 2 ? "#ffd23f" : l.Trim);
            if (f.Shorts > 0) (l.Shorts, l.Stripe) = (Cloths[f.Shorts - 1], f.Shorts is 3 or 4 or 11 or 12 ? "#fff1e2" : l.Stripe);
            // 高档配色带成套的滚边、拉链、护膝与袜口，不影响球场、拍子和速度。
            if (f.Shirt >= 10) (l.Trim, l.Accent) = f.Shirt switch
            {
                10 => ("#a1f7ed", "#ffe36e"),
                11 => ("#532650", "#fff1e2"),
                _ => ("#341942", "#ffd367")
            };
            if (f.Shorts >= 10) (l.Hose, l.Pad, l.Stripe) = f.Shorts switch
            {
                10 => ("#342454", "#a1f7ed", "#a1f7ed"),
                11 => ("#fff1e2", "#532650", "#532650"),
                _ => ("#341942", "#ffbf59", "#ffd367")
            };
            if (f.Hose > 0) l.Hose = Cloths[f.Hose - 1];
            l.Face = new Drawn { Eyes = Eyes[f.Eyes], Brows = Brows[f.Brows], Mouth = Mouths[f.Mouth], Extra = Extras[f.Extra] };
            return l;
        }

        /// <summary>一键体型。脸型那三项不管，留着自己调的</summary>
        public static readonly Build[] Builds =
        {
            new Build { Name = "Slim", Parts = new[] { (BodyPart.Height, 5), (BodyPart.Weight, -7), (BodyPart.Shoulders, 1), (BodyPart.Arms, -2), (BodyPart.Legs, 4), (BodyPart.Reach, 3), (BodyPart.Neck, -2) } },
            new Build { Name = "Standard", Parts = new (BodyPart, int)[0] },
            new Build { Name = "Sturdy", Parts = new[] { (BodyPart.Weight, 1), (BodyPart.Muscle, 5), (BodyPart.Shoulders, 2), (BodyPart.Thighs, 3), (BodyPart.Calves, 3), (BodyPart.Legs, -3), (BodyPart.Neck, 2) } },
            new Build { Name = "Strong", Parts = new[] { (BodyPart.Height, 4), (BodyPart.Muscle, 10), (BodyPart.Shoulders, 5), (BodyPart.Chest, 4), (BodyPart.Waist, -3), (BodyPart.Arms, 3), (BodyPart.Neck, 4) } },
            new Build { Name = "Round", Parts = new[] { (BodyPart.Height, -1), (BodyPart.Weight, 9), (BodyPart.Muscle, -3), (BodyPart.Waist, 3), (BodyPart.Legs, -1) } },
            new Build { Name = "Small", Parts = new[] { (BodyPart.Height, -7), (BodyPart.Weight, -3), (BodyPart.Muscle, -1), (BodyPart.Shoulders, -3), (BodyPart.Waist, -1), (BodyPart.Head, 2) } },
        };

        public static readonly BodyGroup[] BodyGroups =
        {
            new BodyGroup { Name = "Overall", View = "player", Sliders = new[] { (BodyPart.Height, "Height"), (BodyPart.Weight, "Weight"), (BodyPart.Muscle, "Muscle") } },
            new BodyGroup { Name = "Upper body", View = "shirt", Sliders = new[] { (BodyPart.Shoulders, "Shoulders"), (BodyPart.Chest, "Chest"), (BodyPart.Waist, "Waist"), (BodyPart.Arms, "Upper arms"), (BodyPart.Forearms, "Forearms"), (BodyPart.Reach, "Arm length"), (BodyPart.Neck, "Neck") } },
            new BodyGroup { Name = "Lower body", View = "legs", Sliders = new[] { (BodyPart.Hips, "Hips"), (BodyPart.Thighs, "Thighs"), (BodyPart.Calves, "Calves"), (BodyPart.Legs, "Leg length") } },
            new BodyGroup { Name = "Head", View = "face", Sliders = new[] { (BodyPart.Head, "Head size"), (BodyPart.Face, "Face width"), (BodyPart.Jaw, "Jaw"), (BodyPart.Chin, "Chin") } },
        };

        public static Features WithBuild(in Features f, Build build)
        {
            var l = f;
            l.Body = (int[])f.Body.Clone();
            for (var i = 0; i < FromFace; i++) l.Body[i] = 10;
            foreach (var (part, more) in build.Parts) l.Body[(int)part] = 10 + more;
            return l;
        }

        /// <summary>随便来一副身材：先抽一个一键体型，再每项动一两格</summary>
        public static Features ShuffleBody(in Features f, Func<double> random)
        {
            var l = WithBuild(f, Builds[Of(random, Builds.Length)]);
            for (var i = 0; i < BodyCount; i++)
            {
                var body = i < FromFace;
                l.Body[i] = (int)Max(0, Min(BodyMax, Round((body ? l.Body[i] : 10) + (random() + random() - 1) * (body ? 4 : 9))));
            }
            return l;
        }

        /// <summary>头上是第几款刘海、第几款后发：没单独挑过就照老发型</summary>
        public static (int Front, int Back) HairsOf(in Features f)
        {
            var o = old[f.Cut];
            return (f.Front < 0 ? Array.IndexOf(Fronts, o.Front) : f.Front, f.Back < 0 ? Array.IndexOf(Backs, o.Back) : f.Back);
        }
        /// <summary>换刘海或者后发。两块一起写死，老发型只剩发带还管用</summary>
        public static Features WithFront(in Features f, int i)
        {
            var l = f;
            (_, l.Back) = HairsOf(f);
            l.Front = i;
            return l;
        }
        public static Features WithBack(in Features f, int i)
        {
            var l = f;
            (l.Front, _) = HairsOf(f);
            l.Back = i;
            return l;
        }
        public static bool Banded(in Features f) => Cuts[f.Cut] == "band";
        public static Features WithBand(in Features f, bool on)
        {
            var l = WithFront(f, HairsOf(f).Front);
            l.Cut = Array.IndexOf(Cuts, on ? "band" : "short");
            return l;
        }

        static int Of(Func<double> random, int n) => (int)Floor(random() * n);
        static int Odd(Func<double> random, int n) => random() < 0.25 ? 0 : 1 + Of(random, n - 1);

        /// <summary>随便来一头头发。光头不给，发带少给</summary>
        public static Features ShuffleHair(in Features f, Func<double> random)
        {
            var l = f;
            l.Hair = random() < 0.6 ? Of(random, 6) : Of(random, HairsShown);
            l.Cut = random() < 0.12 ? Array.IndexOf(Cuts, "band") : 0;
            l.Front = Of(random, FrontsShown);
            l.Back = 1 + Of(random, BacksShown - 1);
            l.Streak = random() < 0.65 ? 0 : 1 + Of(random, Streaks.Length - 1);
            if (Fits(Backs[l.Back]) is { } fit && Array.IndexOf(fit, Fronts[l.Front]) < 0) l.Front = Array.IndexOf(Fronts, fit[Of(random, fit.Length)]);
            return l;
        }

        /// <summary>随便来一身</summary>
        public static Features ShuffleWear(in Features f, Func<double> random)
        {
            var l = f;
            l.Top = Of(random, 2);
            l.Bottom = Of(random, 2) == 0 ? 1 : 3;
            return l;
        }

        static readonly int[] CalmEyes = { 0, 0, 3, 4, 6 }, CalmMouths = { 0, 0, 1, 5 }, CalmExtras = { 0, 0, 0, 5, 7 };
        /// <summary>替人配的第一张脸：头发、肤色随便来，五官只挑耐看的（豆豆眼、胡子、墨镜留给自己去捏）</summary>
        public static Features First(Func<double> random)
        {
            var f = Shuffle(random);
            f.Eyes = CalmEyes[Of(random, CalmEyes.Length)];
            f.Brows = Of(random, 2);
            f.Mouth = CalmMouths[Of(random, CalmMouths.Length)];
            f.Extra = CalmExtras[Of(random, CalmExtras.Length)];
            // 额头不光着：没刘海、往后梳的换成有刘海的，配不上的后发一起换掉。莫西干自己前面就垂着几缕
            if (Fronts[f.Front] is "none" or "slick" && Backs[f.Back] != "mohawk")
            {
                f.Front = 1 + Of(random, Array.IndexOf(Fronts, "slick") - 1);
                if (Fits(Backs[f.Back]) != null) f.Back = Array.IndexOf(Backs, "short");
            }
            return f;
        }

        /// <summary>随便来一张。怪一点才好玩：普通的眼睛嘴巴少给一些</summary>
        public static Features Shuffle(Func<double> random)
        {
            var f = ShuffleHair(Face, random);
            if (Style.Pop)
            {
                f = ShuffleWear(f, random);
                f.Lash = Of(random, 2);
            }
            f.Skin = Of(random, Skins.Length);
            f.Eyes = Odd(random, Eyes.Length);
            f.Brows = Of(random, Brows.Length);
            f.Mouth = Odd(random, Mouths.Length);
            f.Extra = random() < 0.45 ? 0 : Of(random, Extras.Length);
            return f;
        }
    }
}
