// 球线和磅数。线决定偏哪一头，磅数决定“打准了赚多少、打偏了亏多少”：
//   高磅：正中甜区更重、更准；打偏了又轻又飘；手上力气越大赚得越多
//   低磅：谁都打得动，打偏了也差不太多；打正了没有额外的加成
// 24 磅的 House 就是没有任何加减，和没有球线这回事时一模一样。电脑对手都按它算
//
// 对应网页版的 strings.ts。改数要两边一起改

using static Badie.Rules.JsMath;

namespace Badie.Rules
{
    public sealed class Cord
    {
        public string Id, Name, Line;
        public int Price;
        /// <summary>线有多粗，毫米。只用来看和听：细线更亮</summary>
        public double Gauge;
        public string Color;
        /// <summary>杀球、别的球的速度乘多少</summary>
        public double Smash, Pace;
        /// <summary>落点散开的大小乘多少：越小越准</summary>
        public double Spread;
        /// <summary>打偏了亏得多不多：1 = 普通，越小越容错</summary>
        public double Miss;
    }

    /// <summary>上场时的拍面</summary>
    public sealed class Bed
    {
        /// <summary>24 磅是 0，32 磅是 1，18 磅是 −0.75</summary>
        public double K;
        public double Smash, Pace, Spread, Miss;
        /// <summary>算打准的时间宽几倍：高磅甜区小，要点得更准</summary>
        public double Wide;
    }

    public static class StringRules
    {
        public static readonly Cord[] Cords =
        {
            new Cord { Id = "house", Name = "House", Line = "Does everything well enough.", Price = 0, Gauge = 0.7, Color = "#fbfaf4", Smash = 1, Pace = 1, Spread = 1, Miss = 1 },
            new Cord { Id = "snap", Name = "Snap", Line = "Thin and lively. Everything comes off faster, mishits cost more.", Price = 200, Gauge = 0.63, Color = "#ffe36e", Smash = 1.02, Pace = 1.06, Spread = 1.08, Miss = 1.25 },
            new Cord { Id = "boom", Name = "Boom", Line = "Hard and loud. Made for the smash, clumsy at the net.", Price = 200, Gauge = 0.66, Color = "#ff7d6b", Smash = 1.05, Pace = 0.98, Spread = 1.12, Miss = 1.1 },
            new Cord { Id = "sandy", Name = "Sandy", Line = "Rough to the touch. Lands where you aim, a little slower.", Price = 200, Gauge = 0.68, Color = "#9fe8c3", Smash = 0.97, Pace = 0.97, Spread = 0.84, Miss = 1 },
            new Cord { Id = "rope", Name = "Rope", Line = "Thick and patient. Mishits still go over, nothing flies.", Price = 200, Gauge = 0.72, Color = "#a8d8ff", Smash = 0.96, Pace = 0.97, Spread = 0.98, Miss = 0.55 },
        };

        public static Cord CordOf(string id)
        {
            foreach (var x in Cords) if (x.Id == id) return x;
            return Cords[0];
        }

        /// <summary>竖线、横线各多少根</summary>
        public const int Mains = 22, Crosses = 21, Pulls = Mains + Crosses;

        /// <summary>能穿几磅：新手 20 上下，打得多的 24–27，职业的 28 往上</summary>
        public const int Least = 18, Most = 32, Usual = 24;
        /// <summary>存档里没有、或者是坏的，都按平常的算</summary>
        public static int Pounds(double n)
        {
            var lb = Round(n);
            return lb > 0 && !double.IsInfinity(lb) ? (int)Max(Least, Min(Most, lb)) : Usual;
        }

        /// <summary>24 磅的 House 返回空：什么都不用改</summary>
        public static Bed BedOf(string cord, int tension)
        {
            var c = CordOf(cord);
            var k = (Pounds(tension) - Usual) / 8.0;
            if (k == 0 && c == Cords[0]) return null;
            return new Bed { K = k, Smash = c.Smash, Pace = c.Pace, Spread = c.Spread, Miss = c.Miss, Wide = Clamp((1 - (k > 0 ? 0.2 : 0.3) * k) * (1 + 0.35 * (1 - c.Miss)), 0.6, 1.4) };
        }
        public static Bed BedOf(Outfit o) => BedOf(o.String, o.Tension);

        /// <summary>从这里往上算打准了</summary>
        const double Sweet = 0.8;

        /// <summary>这一拍的力气乘多少。centre：打得多正，0–1；strength：手臂的力气（Skill.Strength，0.65–1.08）</summary>
        public static double Gain(Bed bed, double centre, double strength)
        {
            var up = Clamp((centre - Sweet) / (1 - Sweet), 0, 1);
            var down = Pow(Clamp((Sweet - centre) / Sweet, 0, 1), 0.8);
            // 硬邦邦的线要有力气才打得透：打准了，新手（力气 50）只赚三分之一，力气 90 的人全拿
            var arm = Clamp((strength - 0.72) / 0.28, 0, 1);
            var loss = 0.12 * (bed.Miss - 1) * down;
            return bed.K > 0
                ? 1 + bed.K * (0.11 * (0.35 + 0.65 * arm) * up - 0.4 * bed.Miss * down) - loss
                : 1 + 0.1 * bed.K * (0.35 + 0.65 * arm) * (1 - 0.65 * down) - loss;
        }

        /// <summary>打偏的那部分算多重：高磅的甜区小，偏一点就算偏很多；低磅、粗线反过来</summary>
        public static double Stray(Bed bed) => Clamp((1 + (bed.K > 0 ? 0.35 : 0.5) * bed.K) * bed.Miss, 0.3, 2);
        /// <summary>落点散开多少：打得正的时候，高磅更听话</summary>
        public static double Steady(Bed bed) => bed.Spread * (1 - (bed.K > 0 ? 0.28 : 0.16) * bed.K);

        /// <summary>甜区画多大（1 = 24 磅的 House），给界面看</summary>
        public static double SweetSpot(Bed bed) => bed != null ? Clamp(1 / Stray(bed), 0.5, 1.75) : 1;
        /// <summary>弹一下线是什么音：越紧、越细，越尖。22 磅发闷，28 磅“乒”</summary>
        public static double PitchOf(string cord, int tension) => Sqrt(Pounds(tension) / (double)Usual) * (0.7 / CordOf(cord).Gauge);

        /// <summary>站好了杀一拍有多快，公里/时。clean：打得多正。给界面比较用</summary>
        public static int SmashAt(Skill skill, double clean) =>
            (int)Round(skill.Smash * 3.6 * (0.86 + 0.14 * clean) * (skill.Bed is Bed bed ? Gain(bed, clean, skill.Strength) * bed.Smash : 1));
        /// <summary>界面上“打偏”说的是多偏</summary>
        public const double Mishit = 0.4;
    }
}
