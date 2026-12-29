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
        public static readonly Look Girl = new Look { Skin = "#fdc0a5", Hair = "#fd5f91", Streak = "tip:#fed9b8", Cut = "short", Front = "doll", Back = "horns", Eye = "#eb3f6c", Top = "tee", Bottom = "bubble", Lash = true, Shirt = "#782973", Trim = "#5c225c", Shorts = "#fee7d3", Shoes = "#fc4f90", Accent = "#fc4f90", Height = 1.775 };
        public static readonly Look Boy = new Look { Skin = "#fdb68c", Hair = "#d6e6dc", Cut = "short", Front = "curls", Back = "curls", Eye = "#2fa89a", Top = "zip", Bottom = "pants", Shirt = "#a6deb0", Trim = "#5c225c", Shorts = "#5c225c", Shoes = "#fee7d6", Accent = "#a0dca8", Height = 1.8 };

        public static readonly Dictionary<string, Look> Crew = new Dictionary<string, Look>
        {
            // 巡回的九位对手
            ["aino"] = new Look { Skin = "#fdd0b4", Hair = "#fbe3a2", Front = "airy", Back = "braids", Eye = "#4b9fd8", Top = "hood", Bottom = "bubble", Lash = true, Shirt = "#8fe0c0", Trim = "#fff1de", Shorts = "#fff1de", Shoes = "#8fe0c0", Accent = "#4fbf9f", Height = 1.66, Face = Draw(eyes: "wide", brows: "worried", mouth: "wobble", extra: "blush"), Shape = new Shape { Weight = 0.5, Legs = -0.4, Face = 0.6, Chin = -0.5, Neck = -0.4 } },
            ["tom"] = new Look { Skin = "#f7bb95", Hair = "#8f4a2c", Front = "curls", Back = "afro", Eye = "#7fae3f", Top = "zip", Bottom = "wide", Shirt = "#ffab5e", Trim = "#3c6e8f", Shorts = "#3c6e8f", Shoes = "#fee7d6", Accent = "#ffd98a", Height = 1.9, Face = Draw(eyes: "sleepy", mouth: "grin", extra: "freckles"), Shape = new Shape { Weight = -0.35, Legs = 0.7, Reach = 0.6, Neck = 0.4, Face = -0.3, Shoulders = -0.4 } },
            ["nok"] = new Look { Skin = "#d8905f", Hair = "#3a1c3f", Streak = "tip:#ff7ab8", Front = "airy", Back = "buns", Eye = "#c25a1e", Top = "tank", Bottom = "pants", Lash = true, Shirt = "#ffe04a", Trim = "#ff5fa8", Shorts = "#ff5fa8", Shoes = "#ffe04a", Accent = "#ffe04a", Height = 1.58, Face = Draw(mouth: "cat"), Shape = new Shape { Weight = -0.3, Legs = -0.3, Head = 0.4, Jaw = -0.4 } },
            ["min-jun"] = new Look { Skin = "#fcc6a0", Hair = "#33204a", Front = "comma", Back = "block", Eye = "#5a3fd0", Top = "zip", Bottom = "wide", Shirt = "#6cc4ff", Trim = "#ffffff", Shorts = "#ffffff", Shoes = "#c9f23c", Accent = "#c9f23c", Height = 1.74, Face = Draw(brows: "thick"), Shape = new Shape { Weight = 0.35, Muscle = 0.6, Legs = -0.7, Thighs = 0.6, Jaw = 0.5, Face = 0.3 } },
            ["priya"] = new Look { Skin = "#b06a42", Hair = "#2f1836", Front = "side", Back = "braid", Eye = "#e08a1e", Top = "tee", Bottom = "skirt", Lash = true, Shirt = "#bda6ff", Trim = "#ffce3a", Shorts = "#ffce3a", Shoes = "#bda6ff", Accent = "#ff7a4a", Height = 1.76, Face = Draw(), Shape = new Shape { Weight = -0.3, Legs = 0.8, Reach = 0.4, Neck = 0.2, Face = -0.3 } },
            ["wei"] = new Look { Skin = "#eaa873", Hair = "#33204a", Front = "crop", Back = "buzz", Eye = "#8a4a1e", Top = "jersey", Bottom = "wide", Shirt = "#ffd23a", Trim = "#e23a5a", Shorts = "#e23a5a", Shoes = "#ffffff", Accent = "#ffd23a", Height = 1.68, Face = Draw(brows: "thick", mouth: "teeth"), Shape = new Shape { Weight = 0.95, Muscle = 0.7, Shoulders = 0.6, Legs = -0.8, Neck = 0.4, Jaw = 0.9, Face = 0.5 } },
            ["freja"] = new Look { Skin = "#fecdb2", Hair = "#ffd66b", Cut = "band", Front = "tendrils", Back = "pony", Eye = "#2f8fd0", Top = "tank", Bottom = "bubble", Lash = true, Shirt = "#ff6f5e", Trim = "#ffffff", Shorts = "#ffffff", Shoes = "#ff6f5e", Accent = "#ff6f5e", Height = 1.88, Shape = new Shape { Muscle = 0.4, Legs = 0.7, Shoulders = 0.2, Waist = -0.4, Jaw = -0.2 } },
            ["rafi"] = new Look { Skin = "#a8683f", Hair = "#3a1c3f", Front = "curls", Back = "fade", Eye = "#c9f23c", Top = "hood", Bottom = "pants", Shirt = "#43205a", Trim = "#d8f53c", Shorts = "#43205a", Shoes = "#d8f53c", Accent = "#d8f53c", Height = 1.74, Face = Draw(extra: "plaster"), Shape = new Shape { Weight = -0.8, Legs = 0.3, Reach = 0.6, Face = -0.5 } },
            ["haruka"] = new Look { Skin = "#fed3b8", Hair = "#33204a", Streak = "#ffffff", Front = "blunt", Back = "bob", Eye = "#d8324a", Top = "zip", Bottom = "skirt", Lash = true, Shirt = "#ffffff", Trim = "#e0344a", Shorts = "#e0344a", Shoes = "#ffffff", Accent = "#e0344a", Height = 1.66, Face = Draw(eyes: "sleepy"), Shape = new Shape { Weight = -0.2, Legs = 0.1, Head = 0.2 } },
            // 国手
            ["kai"] = new Look { Skin = "#f4b286", Hair = "#4a2348", Front = "mshape", Back = "wolf", Eye = "#e0562a", Top = "jersey", Bottom = "pants", Shirt = "#ff5a36", Trim = "#ffffff", Shorts = "#2f4fc4", Shoes = "#ffffff", Accent = "#ffffff", Height = 1.74, Face = Draw(brows: "thick", mouth: "pout"), Shape = new Shape { Muscle = 0.2, Legs = 0.1 } },
            ["miao"] = new Look { Skin = "#fed0b0", Hair = "#2f2a5a", Front = "wings", Back = "low", Eye = "#1fa58a", Top = "zip", Bottom = "bubble", Lash = true, Shirt = "#2fb59a", Trim = "#fff1de", Shorts = "#2b3f7a", Shoes = "#fff1de", Accent = "#7fe8d0", Height = 1.7, Face = Draw(eyes: "sleepy"), Shape = new Shape { Weight = -0.2, Legs = 0.3 } },
            ["yang"] = new Look { Skin = "#eaae80", Hair = "#33204a", Streak = "#ffab5e", Front = "pomp", Back = "fade", Eye = "#ffab3a", Top = "tank", Bottom = "pants", Shirt = "#43205a", Trim = "#ffab5e", Shorts = "#ffab5e", Shoes = "#43205a", Accent = "#43205a", Height = 1.92, Face = Draw(brows: "thick"), Shape = new Shape { Muscle = 0.9, Shoulders = 0.7, Legs = 0.3, Jaw = 0.4 } },
            // 大师
            ["kirito"] = new Look { Skin = "#fdcaa6", Hair = "#8a4f30", Front = "curtain", Back = "short", Eye = "#5b7fe0", Top = "hood", Bottom = "wide", Shirt = "#ffffff", Trim = "#ff6f5e", Shorts = "#33407a", Shoes = "#ff6f5e", Accent = "#ff6f5e", Height = 1.75, Face = Draw(eyes: "sleepy"), Shape = new Shape { Weight = -0.15 } },
            ["cheng"] = new Look { Skin = "#f0b287", Hair = "#33204a", Front = "none", Back = "flat", Eye = "#b06a1e", Top = "jersey", Bottom = "wide", Shirt = "#ffc02e", Trim = "#ff6a4a", Shorts = "#8a1f3f", Shoes = "#ffc02e", Accent = "#ff6a4a", Height = 1.94, Face = Draw(brows: "thick", mouth: "pout"), Shape = new Shape { Weight = 0.6, Muscle = 1, Shoulders = 1, Chest = 0.5, Neck = 0.6, Jaw = 1, Face = 0.4 } },
            ["wayne"] = new Look { Skin = "#eaa873", Hair = "#33407a", Streak = "tip:#6cc4ff", Front = "spiky", Back = "fade", Eye = "#2f8fe0", Top = "jersey", Bottom = "wide", Shirt = "#8fd4ff", Trim = "#ffe04a", Shorts = "#ffe04a", Shoes = "#33407a", Accent = "#33407a", Height = 1.68, Face = Draw(eyes: "wide", mouth: "teeth"), Shape = new Shape { Weight = -0.5, Calves = 0.6, Legs = -0.1 } },
            ["anders"] = new Look { Skin = "#fed0b4", Hair = "#f3c766", Front = "slick", Back = "lowbun", Eye = "#3f9fc8", Top = "zip", Bottom = "pants", Shirt = "#ffffff", Trim = "#ff6250", Shorts = "#ff6250", Shoes = "#ffffff", Accent = "#ffffff", Height = 1.985, Face = Draw(), Shape = new Shape { Legs = 0.8, Reach = 0.9, Weight = -0.2, Neck = 0.4, Chin = 0.6 } },
            ["zack"] = new Look { Skin = "#e8a878", Hair = "#33204a", Streak = "#ffe04a", Front = "crop", Back = "mohawk", Eye = "#ffb01e", Top = "tank", Bottom = "wide", Shirt = "#ffe04a", Trim = "#43205a", Shorts = "#43205a", Shoes = "#ff6a4a", Accent = "#ffe04a", Height = 1.84, Face = Draw(brows: "thick", mouth: "grin"), Shape = new Shape { Muscle = 1, Arms = 0.7, Shoulders = 0.6, Thighs = 0.5 } },
            ["li"] = new Look { Skin = "#eeb084", Hair = "#2f1836", Streak = "#ff4a4a", Front = "sweep", Back = "wolf", Eye = "#d8324a", Top = "jersey", Bottom = "pants", Shirt = "#c9f23c", Trim = "#d8324a", Shorts = "#d8324a", Shoes = "#ffffff", Accent = "#c9f23c", Height = 1.79, Face = Draw(brows: "thick"), Shape = new Shape { Muscle = 0.4, Legs = 0.2, Shoulders = 0.2 } },
            ["coach"] = new Look { Skin = "#eaa873", Hair = "#b9b4c4", Front = "slick", Back = "buzz", Eye = "#8a4a1e", Top = "zip", Bottom = "pants", Shirt = "#43205a", Trim = "#c9f23c", Shorts = "#43205a", Shoes = "#c9f23c", Accent = "#c9f23c", Height = 1.76, Face = Draw(eyes: "sleepy", brows: "thick", extra: "moustache"), Shape = new Shape { Weight = 0.7, Legs = -0.4, Waist = 0.6 } },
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
            if (shirt) (l.Shirt, l.Trim, l.Shorts, l.Print, l.Dye) = (look.Shirt, Lift(look.Trim, Plum), Lift(look.Shorts, Inky), look.Print, look.Dye);
            if (shoes) (l.Shoes, l.Accent, l.Gum) = (Lift(look.Shoes, Inky), look.Accent, look.Gum);
            return l;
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
                case "pad": return string.IsNullOrEmpty(look.Trim) ? Plum : look.Trim;
                case "sock": case "sole": return "#fee3d0";
                case "upper": return look.Shoes;
                case "tongue": return "#fee7d6";
                case "tread": return string.IsNullOrEmpty(look.Gum) ? accent : look.Gum;
                case "patch": return "#fde134";
                case "ink": return "#54244f";
                default: return accent; // stripe、heel
            }
        }
    }
}
