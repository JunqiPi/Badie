// 潮玩画风里每个人的样子。名单、本事、价钱还是 Rivals.cs 和 Roster.cs 的，这里只管长相和穿着。
// 比赛里人只有一百多像素高，涂黑了也要分得出是谁：每人一个大特点（头发、体型、衣服轮廓），颜色和旁边的人错开。
// 按 Look.Who（球员的 Id）找，不看名字：联机的朋友叫什么都行。自己捏的人（没有 Who）照捏出来的发型、颜色和身材，衣服给一套默认的。
//
// 对应网页版的 scene/crew.ts，和 scene/pop.ts 里的 CAST

using System;
using System.Collections.Generic;
using System.Globalization;

namespace Badie.Rules
{
    public static class CrewRules
    {
        const string Plum = "#5c225c", Inky = "#43205a", Dark = "#33204a";
        static Drawn Draw(string eyes = "plain", string brows = "plain", string mouth = "plain", string extra = "none") => new Drawn { Eyes = eyes, Brows = brows, Mouth = mouth, Extra = extra };

        /// <summary>定下画风的两个人：新玩家还没捏自己的时候是 Girl</summary>
        public static readonly Look Girl = new Look { Face = Draw(brows: "none"), Skin = "#fbd2c0", Hair = "#fb4a90", Streak = "tip:#fee0c4", Cut = "short", Front = "doll", Back = "horns", Eye = "#eb3f6c", Top = "tee", Bottom = "bubble", Lash = true, Shirt = "#782973", Trim = "#5c225c", Shorts = "#fee7d3", Shoes = "#fc4f90", Accent = "#fc4f90", Height = 1.775 };
        public static readonly Look Boy = new Look { Skin = "#fdb68c", Hair = "#d6e6dc", Cut = "short", Front = "curls", Back = "curls", Eye = "#2fa89a", Top = "zip", Bottom = "pants", Shirt = "#a6deb0", Trim = "#5c225c", Shorts = "#5c225c", Shoes = "#fee7d6", Accent = "#a0dca8", Height = 1.8 };

        public static readonly Dictionary<string, Look> Crew = new Dictionary<string, Look>
        {
            // 看板娘
            ["vivi"] = Girl,
            // 巡回的九位对手
            ["aino"] = new Look { Skin = "#fec5a1", Hair = "#fee1a9", Front = "scallop", Back = "bell", Eye = "#3fae86", Top = "hood", Bottom = "puff", Lash = true, Shirt = "#8fe0a8", Trim = "#6e2668", Shorts = "#6e2668", Stripe = "#6e2668", Shoes = "#8fe0a8", Accent = "#8fe0a8", Height = 1.64, Face = Draw(eyes: "wide", brows: "worried", mouth: "smile", extra: "blush"), Shape = new Shape { Weight = 0.5, Legs = -0.5, Face = 0.6, Chin = -0.5, Neck = -0.4 } },
            ["tom"] = new Look { Skin = "#febc8f", Hair = "#8c4c3d", Front = "curls", Back = "afro", Eye = "#8c4c3d", Top = "zip", Bottom = "wide", Shirt = "#fe9d50", Trim = "#6f2669", Shorts = "#6f2669", Stripe = "#6f2669", Shoes = "#fe9d50", Accent = "#fe9d50", Height = 1.9, Face = Draw(eyes: "sleepy", brows: "thick", extra: "freckles"), Shape = new Shape { Weight = -0.45, Legs = 0.8, Reach = 0.6, Neck = 0.4, Face = -0.3, Shoulders = -0.5 } },
            ["nok"] = new Look { Skin = "#e8955c", Hair = "#352940", Streak = "tip:#fe3896", Front = "notch", Back = "buns", Eye = "#e02a86", Top = "tee", Bottom = "skirt", Lash = true, Shirt = "#fe3896", Trim = "#6e1f63", Shorts = "#fee539", Hose = "#3c2b50", Shoes = "#fe3896", Accent = "#fee539", Height = 1.56, Face = Draw(mouth: "cat"), Shape = new Shape { Weight = -0.35, Legs = -0.2, Head = 0.5, Jaw = -0.4 } },
            ["min-jun"] = new Look { Skin = "#febe92", Hair = "#3b2f49", Front = "comma", Back = "block", Eye = "#3f78e8", Top = "vest", Bottom = "pants", Shirt = "#6ea6ff", Trim = "#d5f54d", Shorts = "#6ea6ff", Stripe = "#d5f54d", Shoes = "#6ea6ff", Accent = "#6ea6ff", Height = 1.72, Face = Draw(brows: "thick"), Shape = new Shape { Weight = 0.3, Muscle = 0.7, Legs = -0.7, Thighs = 0.6, Jaw = 0.5, Face = 0.3, Shoulders = 0.3 } },
            ["priya"] = new Look { Skin = "#c4663f", Hair = "#38233d", Front = "side", Back = "braid", Eye = "#8a4fe0", Top = "tee", Bottom = "wide", Lash = true, Shirt = "#cf9bff", Trim = "#cf9bff", Shorts = "#3c2b50", Hose = "#cf9bff", Stripe = "#cf9bff", Shoes = "#cf9bff", Accent = "#cf9bff", Height = 1.76, Face = Draw(brows: "thick", mouth: "smile"), Shape = new Shape { Weight = -0.35, Legs = 0.9, Reach = 0.5, Neck = 0.3, Face = -0.3 } },
            ["wei"] = new Look { Skin = "#f19a67", Hair = "#4a2830", Front = "none", Back = "buzz", Eye = "#8a4a1e", Top = "hood", Bottom = "puff", Shirt = "#fede39", Trim = "#fede39", Shorts = "#7a3a34", Stripe = "#7a3a34", Shoes = "#fede39", Accent = "#fede39", Height = 1.66, Face = Draw(brows: "thick", mouth: "teeth"), Shape = new Shape { Weight = 1, Muscle = 0.9, Shoulders = 0.9, Legs = -0.9, Neck = 0.4, Jaw = 1, Face = 0.6, Arms = 0.5 } },
            ["freja"] = new Look { Skin = "#fec7a2", Hair = "#fde07e", Front = "flick", Back = "pony", Eye = "#3f86e0", Top = "vest", Bottom = "skirt", Lash = true, Shirt = "#fe5f62", Trim = "#fe5f62", Shorts = "#fff0de", Hose = "#fe5f62", Shoes = "#fe5f62", Accent = "#fe5f62", Height = 1.88, Face = Draw(mouth: "smile"), Shape = new Shape { Muscle = 0.3, Legs = 0.9, Shoulders = 0.2, Waist = -0.4, Jaw = -0.2 } },
            ["rafi"] = new Look { Skin = "#c86f45", Hair = "#37223b", Front = "tower", Back = "tower", Eye = "#a8c81e", Top = "vest", Bottom = "widepad", Shirt = "#3c2b50", Trim = "#e6fb34", Shorts = "#3c2b50", Hose = "#e6fb34", Stripe = "#3c2b50", Pad = "#2f1d3a", Shoes = "#e6fb34", Accent = "#3c2b50", Height = 1.74, Face = Draw(brows: "thick"), Shape = new Shape { Weight = -0.9, Legs = 0.4, Reach = 0.6, Face = -0.5 } },
            ["haruka"] = new Look { Skin = "#fdceab", Hair = "#35283c", Streak = "#fff3df", Front = "blunt", Back = "bob", Eye = "#e23a3a", Top = "tee", Bottom = "skirt", Lash = true, Shirt = "#fff3e4", Trim = "#f34944", Shorts = "#f34944", Hose = "#3c2b50", Shoes = "#f34944", Accent = "#f34944", Height = 1.62, Face = Draw(eyes: "sleepy", mouth: "smile"), Shape = new Shape { Weight = -0.2, Legs = 0, Head = 0.3 } },
            // 国手
            ["kai"] = new Look { Skin = "#ec9159", Hair = "#35263a", Front = "mshape", Back = "wild", Eye = "#e8842a", Top = "hood", Bottom = "puffpad", Shirt = "#fe5836", Trim = "#fe5836", Shorts = "#3c2b50", Stripe = "#3c2b50", Pad = "#fe7a3c", Shoes = "#fd944a", Accent = "#fd944a", Height = 1.74, Face = Draw(brows: "thick", mouth: "pout"), Shape = new Shape { Muscle = 0.3, Legs = 0 } },
            ["miao"] = new Look { Skin = "#ffc69c", Hair = "#33253a", Front = "wings", Back = "low", Eye = "#1fa57a", Top = "vest", Bottom = "wide", Lash = true, Shirt = "#72dc9c", Trim = "#1f6478", Shorts = "#1f6478", Hose = "#72dc9c", Stripe = "#1f6478", Shoes = "#72dc9c", Accent = "#72dc9c", Height = 1.7, Face = Draw(eyes: "sleepy", mouth: "smile"), Shape = new Shape { Weight = -0.3, Legs = 0.4, Waist = -0.4 } },
            ["yang"] = new Look { Skin = "#f6a974", Hair = "#35263c", Streak = "#fe9b4d", Front = "pomp", Back = "quiff", Eye = "#5a4ad8", Top = "vest", Bottom = "pants", Shirt = "#3c2b50", Trim = "#fe9b4d", Shorts = "#3c2b50", Stripe = "#fe9b4d", Shoes = "#fe9b4d", Accent = "#fe9b4d", Height = 1.92, Face = Draw(brows: "thick"), Shape = new Shape { Muscle = 0.9, Shoulders = 0.8, Legs = 0.5, Jaw = 0.4 } },
            // 大师
            ["kirito"] = new Look { Skin = "#fdc9a5", Hair = "#8a4834", Front = "curtain", Back = "short", Eye = "#8a4834", Top = "zip", Bottom = "pufftall", Shirt = "#fff3ea", Trim = "#fb6c68", Shorts = "#fff3ea", Hose = "#fff3ea", Stripe = "#fff3ea", Shoes = "#fff3ea", Accent = "#fff3ea", Height = 1.73, Face = Draw(eyes: "sleepy", brows: "thick"), Shape = new Shape { Weight = -0.2 } },
            ["cheng"] = new Look { Skin = "#d98350", Hair = "#35263c", Front = "none", Back = "flat", Eye = "#c98a1e", Top = "vest", Bottom = "pants", Shirt = "#ffd02e", Trim = "#fd6560", Shorts = "#ffd02e", Stripe = "#fd6560", Shoes = "#fd6560", Accent = "#fd6560", Height = 1.94, Face = Draw(brows: "thick", mouth: "pout"), Shape = new Shape { Weight = 0.6, Muscle = 1, Shoulders = 1, Chest = 0.7, Neck = 0.8, Arms = 1, Forearms = 0.8, Jaw = 1, Thighs = 0.5 } },
            ["wayne"] = new Look { Skin = "#fcae7b", Hair = "#392b63", Streak = "tip:#7cc1fb", Front = "spiky", Back = "spiky", Eye = "#2f8fe0", Top = "hood", Bottom = "puffpad", Shirt = "#7cc6ff", Trim = "#ffda32", Shorts = "#43305f", Stripe = "#43305f", Pad = "#ffda32", Shoes = "#7cc6ff", Accent = "#7cc6ff", Height = 1.64, Face = Draw(brows: "thick", mouth: "teeth"), Shape = new Shape { Weight = -0.4, Calves = 0.6, Legs = -0.4, Face = 0.2 } },
            ["anders"] = new Look { Skin = "#fdc7a2", Hair = "#fbdc86", Front = "crop", Back = "knot", Eye = "#4a86e0", Top = "zip", Bottom = "wide", Shirt = "#fc6f62", Trim = "#fff3ea", Shorts = "#fff3ea", Hose = "#fff3ea", Stripe = "#fc6f62", Shoes = "#fc6f62", Accent = "#fc6f62", Height = 1.985, Face = Draw(brows: "thick"), Shape = new Shape { Legs = 1, Reach = 0.9, Weight = -0.3, Neck = 0.5, Chin = 0.6, Shoulders = 0.2 } },
            ["zack"] = new Look { Skin = "#e0834e", Hair = "#372036", Streak = "#fdd924", Front = "none", Back = "mohawk", Eye = "#f0a21e", Top = "vest", Bottom = "pufftall", Shirt = "#3c2b50", Trim = "#fdd924", Shorts = "#3c2b50", Hose = "#3c2b50", Stripe = "#fdd924", Shoes = "#fe575d", Accent = "#fdd924", Height = 1.8, Face = Draw(brows: "thick", mouth: "teeth"), Shape = new Shape { Muscle = 1, Arms = 0.7, Shoulders = 0.6, Thighs = 0.5, Legs = -0.1 } },
            ["li"] = new Look { Skin = "#fec592", Hair = "#3a2442", Streak = "#fe4351", Front = "sweep", Back = "mane", Eye = "#e8324a", Top = "zip", Bottom = "pants", Shirt = "#cdf52a", Trim = "#fe4351", Shorts = "#3c2b50", Stripe = "#fe4351", Shoes = "#cdf52a", Accent = "#fe4351", Height = 1.82, Face = Draw(brows: "thick"), Shape = new Shape { Muscle = 0.4, Legs = 0.6, Shoulders = 0.4 } },
            ["coach"] = new Look { Skin = "#fecfa5", Hair = "#e8dbe6", Front = "side", Back = "sidebun", Eye = "#6a2f68", Top = "jacket", Bottom = "slacks", Lash = true, Shirt = "#9c55d3", Trim = "#7a3cb4", Shorts = "#582056", Stripe = "#582056", Shoes = "#9c55d3", Accent = "#9c55d3", Height = 1.68, Face = Draw(eyes: "sleepy", brows: "thick", mouth: "pout"), Shape = new Shape { Weight = -0.1, Legs = -0.1, Shoulders = -0.3 } },
        };

        /// <summary>描边是黑的，衣服和头发就不能也是黑的，不然糊成一团：太深的往紫里提</summary>
        static string Lift(string hex, string to)
        {
            if (string.IsNullOrEmpty(hex)) return hex;
            var n = int.Parse(hex.Substring(1), NumberStyles.HexNumber, CultureInfo.InvariantCulture);
            return 0.3 * (n >> 16) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255) < 42 ? to : hex;
        }
        static string Dyed(string streak) => string.IsNullOrEmpty(streak) ? streak : streak.StartsWith("tip:", StringComparison.Ordinal) ? "tip:" + Lift(streak.Substring(4), Dark) : Lift(streak, Dark);

        /// <summary>长头发的几款，捏人时没说就给长睫毛</summary>
        static readonly HashSet<string> Long = new HashSet<string> { "bob", "lob", "long", "wave", "half", "low", "pony", "sidepony", "twin", "braid", "braids", "bun", "buns", "horns" };

        /// <summary>这个人的潮玩样子。shirt、shoes：玩家给这个人换过球衣、球鞋，颜色就照换上的来</summary>
        public static Look Toy(Look look, bool shirt = false, bool shoes = false)
        {
            // 按球员的 Id 找，不看名字：联机的朋友叫什么都行
            Crew.TryGetValue(look.Who ?? "", out var me);
            // 还没捏过的新玩家
            var fresh = look.Face == null && string.IsNullOrEmpty(look.Who);
            Look l;
            if (me != null || fresh)
            {
                l = (me ?? Girl).Copy();
                if (fresh) l.Bottom = "skirt";
                (l.Who, l.Name, l.Number) = (look.Who, fresh ? null : look.Name, look.Number);
                l.Cut ??= "short";
            }
            else
            {
                l = look.Copy();
                l.Lash ??= Long.Contains(look.Back ?? "");
                (l.Hair, l.Streak) = (Lift(look.Hair, Dark), Dyed(look.Streak));
                (l.Shirt, l.Trim, l.Shorts, l.Shoes) = (Lift(look.Shirt, Inky), Lift(look.Trim, Plum), Lift(look.Shorts, Inky), Lift(look.Shoes, Inky));
                l.Top ??= l.Lash.Value ? "tee" : "zip";
                l.Bottom ??= l.Lash.Value ? "bubble" : "pants";
                return l;
            }
            if (shirt) (l.Shirt, l.Trim, l.Shorts, l.Print, l.Dye, l.Hose, l.Stripe, l.Pad) = (look.Shirt, Lift(look.Trim, Plum), Lift(look.Shorts, Inky), look.Print, look.Dye, null, null, null);
            if (shoes) (l.Shoes, l.Accent, l.Gum) = (Lift(look.Shoes, Inky), look.Accent, look.Gum);
            return l;
        }

        /// <summary>袜子、鞋舌和绑带：都得和鞋面分得开，不然鞋、袜子、脚看着化成一团。浅色的鞋配深袜子，深色的鞋配奶白袜子</summary>
        static string Apart(Look look, bool sock)
        {
            var pale = Bright(look.Shoes) > 0.72;
            if (sock && !pale) return "#fff6ee";
            foreach (var x in sock ? new[] { look.Trim, look.Shorts, look.Accent, Plum } : new[] { look.Accent, look.Gum, look.Stripe, "#fc4f90", Plum })
                if (!string.IsNullOrEmpty(x) && Bright(x) < 0.72 && Gap(x, look.Shoes) > 0.35) return x;
            return Plum;
        }
        static (double R, double G, double B) Split(string hex)
        {
            var n = int.Parse(string.IsNullOrEmpty(hex) ? "ffffff" : hex.Substring(1), NumberStyles.HexNumber, CultureInfo.InvariantCulture);
            return ((n >> 16) / 255.0, ((n >> 8) & 255) / 255.0, (n & 255) / 255.0);
        }
        static double Bright(string hex)
        {
            var (r, g, b) = Split(hex);
            return 0.3 * r + 0.59 * g + 0.11 * b;
        }
        static double Gap(string a, string b)
        {
            var (x, y) = (Split(a), Split(b));
            return Math.Abs(x.R - y.R) * 0.5 + Math.Abs(x.G - y.G) + Math.Abs(x.B - y.B) * 0.5;
        }

        /// <summary>衣服调色板的名字，次序照模型文件里 colours 那一行；这里给这个人每一格是什么颜色</summary>
        public static string Colour(Look look, string name)
        {
            var accent = !string.IsNullOrEmpty(look.Accent) ? look.Accent : !string.IsNullOrEmpty(look.Dye) ? look.Dye : "#fc4f90";
            switch (name)
            {
                case "shirt": return look.Shirt;
                case "collar": return look.Trim;
                case "shorts": return look.Shorts;
                case "pad": return look.Pad ?? (string.IsNullOrEmpty(look.Trim) ? Plum : look.Trim);
                case "stripe": return look.Stripe ?? accent;
                case "hose": return look.Hose ?? (look.Legs == null && look.Bottom == "skirt" && !string.IsNullOrEmpty(look.Trim) ? look.Trim : FeaturesRules.Tight(FeaturesRules.LegsOf(look)) ? Plum : "#fee3d0");
                case "sole": return "#fee3d0";
                case "sock": return Apart(look, true);
                case "upper": return look.Shoes;
                case "tongue": return Apart(look, false);
                case "tread": return string.IsNullOrEmpty(look.Gum) ? accent : look.Gum;
                case "patch": return "#fde134";
                case "ink": return "#54244f";
                default: return accent; // heel
            }
        }
    }
}
