// 捏脸：每一项都是从几个里挑一个。存成一串数字（肤色.发色.发型.眼睛.眉毛.嘴.配饰），联机时也发这一串。
// 顺序不能动、只能往后加：别人已经存下来的脸会变样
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

    public struct Features
    {
        public int Skin, Hair, Cut, Eyes, Brows, Mouth, Extra;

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
    }

    public static class FeaturesRules
    {
        public static readonly string[] Skins = { "#f6d3b8", "#eec3a0", "#e6b48c", "#d8a273", "#c98f63", "#a86a43", "#7d4a2e", "#5a3423" };
        public static readonly string[] Hairs = { "#1c1512", "#4a3021", "#8a5a34", "#d9a441", "#c4482f", "#b9b4aa", "#ff9ac4", "#7d9bff", "#5fcf8a" };
        public static readonly string[] Cuts = { "short", "crop", "tail", "bun", "curly", "band" };
        public static readonly string[] Eyes = { "plain", "googly", "dots", "sleepy", "shiny", "wonky", "wide" };
        public static readonly string[] Brows = { "plain", "thick", "worried", "mono", "none" };
        public static readonly string[] Mouths = { "plain", "grin", "teeth", "tongue", "pout", "cat", "wobble" };
        public static readonly string[] Extras = { "none", "glasses", "shades", "moustache", "beard", "freckles", "plaster", "blush" };

        /// <summary>第几项有几个可以挑</summary>
        public static readonly int[] Choices = { Skins.Length, Hairs.Length, Cuts.Length, Eyes.Length, Brows.Length, Mouths.Length, Extras.Length };

        public static readonly Features Face = new Features { Skin = 2, Hair = 0, Cut = 0, Eyes = 1, Brows = 0, Mouth = 0, Extra = 0 };

        public static string Pack(in Features f) =>
            string.Join(".", new[] { f.Skin, f.Hair, f.Cut, f.Eyes, f.Brows, f.Mouth, f.Extra });

        /// <summary>认不出来的、超出范围的，一律用默认的脸</summary>
        public static Features Unpack(string code)
        {
            var part = (code ?? "").Split('.');
            if (part.Length != Features.Count) return Face;
            var f = new Features();
            for (var i = 0; i < part.Length; i++)
            {
                // 空着的算 0，和网页一样
                var n = 0;
                if (part[i].Trim().Length > 0 && !int.TryParse(part[i], NumberStyles.Integer, CultureInfo.InvariantCulture, out n)) return Face;
                if (n < 0 || n >= Choices[i]) return Face;
                f[i] = n;
            }
            return f;
        }

        /// <summary>换上这张脸</summary>
        public static Look WithFace(Look look, in Features f)
        {
            var l = look.Copy();
            l.Skin = Skins[f.Skin];
            l.Hair = Hairs[f.Hair];
            l.Cut = Cuts[f.Cut];
            l.Face = new Drawn { Eyes = Eyes[f.Eyes], Brows = Brows[f.Brows], Mouth = Mouths[f.Mouth], Extra = Extras[f.Extra] };
            return l;
        }

        static int Of(Func<double> random, int n) => (int)Floor(random() * n);
        static int Odd(Func<double> random, int n) => random() < 0.25 ? 0 : 1 + Of(random, n - 1);

        /// <summary>随便来一张。怪一点才好玩：普通的眼睛嘴巴少给一些</summary>
        public static Features Shuffle(Func<double> random)
        {
            Features f;
            f.Skin = Of(random, Skins.Length);
            f.Hair = random() < 0.6 ? Of(random, 6) : Of(random, Hairs.Length);
            f.Cut = Of(random, Cuts.Length);
            f.Eyes = Odd(random, Eyes.Length);
            f.Brows = Of(random, Brows.Length);
            f.Mouth = Odd(random, Mouths.Length);
            f.Extra = random() < 0.45 ? 0 : Of(random, Extras.Length);
            return f;
        }
    }
}
