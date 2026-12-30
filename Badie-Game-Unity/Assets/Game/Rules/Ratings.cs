// 能力值：每个人七项，基础值 40–100。规则只认换算出来的 Skill，不认名字；电脑和玩家、谁和谁打都用同一套换算。
// 装备可突破 100。40 上下是刚会打，55–70 是球馆里 3–5 级，80 上下是国家一级，90 以上是世界冠军
//
// 对应网页版的 ratings.ts

using static Badie.Rules.JsMath;

namespace Badie.Rules
{
    public struct Ratings
    {
        /// <summary>杀球和后场的力气</summary>
        public double Power;
        public double Speed;
        public double Stamina;
        /// <summary>控球：指哪打哪的准头</summary>
        public double Touch;
        /// <summary>反应：多快看清来球，接杀全靠它</summary>
        public double Defence;
        /// <summary>球路：看穿对手、停顿、假动作</summary>
        public double Craft;
        public double Jump;

        public const int Count = 7;

        /// <summary>按上面写的先后取第几项</summary>
        public double this[int i]
        {
            get
            {
                switch (i)
                {
                    case 0: return Power;
                    case 1: return Speed;
                    case 2: return Stamina;
                    case 3: return Touch;
                    case 4: return Defence;
                    case 5: return Craft;
                    default: return Jump;
                }
            }
            set
            {
                switch (i)
                {
                    case 0: Power = value; break;
                    case 1: Speed = value; break;
                    case 2: Stamina = value; break;
                    case 3: Touch = value; break;
                    case 4: Defence = value; break;
                    case 5: Craft = value; break;
                    default: Jump = value; break;
                }
            }
        }
    }

    public static class RatingsRules
    {
        static readonly string[] Keys = { "power", "speed", "stamina", "touch", "defence", "craft", "jump" };
        /// <summary>网页版里的名字：存档用</summary>
        public static string Key(int i) => Keys[i];

        static double U(double rating) => (Clamp(rating, 20, 100) - 40 + 0.4 * Clamp(rating - 100, 0, 35)) / 59;

        /// <summary>Eager、Sense 只有电脑用</summary>
        public static Skill SkillOf(in Ratings r)
        {
            var craft = Max(0, U(r.Craft));
            return new Skill
            {
                // 真人世界级从看到球算起，退两米半杀球要 1.1 到 1.3 秒；球馆里的人要多半秒
                Agility = 0.5 + 0.62 * U(r.Speed),
                Stamina = 0.76 + 1.14 * U(r.Stamina),
                Reaction = 0.345 - 0.17 * U(r.Defence),
                Spread = Max(0.17, 1.5 - 1.22 * U(r.Touch)),
                Touch = 0.7 + 0.21 * U(r.Touch),
                // 新手站好了杀 250 公里上下，力气 99 的人站着杀 440、跳起来 490；再加运气见 Strokes.cs 的 Lucky
                Smash = 60 + 63.5 * U(r.Power),
                Strength = 0.65 + 0.43 * U(r.Power),
                Jump = Max(0, (Min(r.Jump, 100) - 45 + 0.4 * Clamp(r.Jump - 100, 0, 35)) / 54 * 0.55),
                Defence = Clamp(0.05 + 0.92 * U(r.Defence), 0, 1),
                Eager = Clamp(0.2 + 0.7 * U(r.Speed), 0.05, 0.95),
                Sense = craft > 0 ? 0.2 + 0.68 * craft : 0,
                Reads = 0.82 * craft,
                Hold = 0.36 * craft,
            };
        }

        /// <summary>弹跳到这个数才会跳杀。五级以下的人跳起来杀，和站着杀没有区别，还落地慢</summary>
        public const double JumpFrom = 65;
        public static bool CanLeap(Skill s) => s.Jump >= (JumpFrom - 45) / 54 * 0.55 - 1e-6;

        /// <summary>自己的人最多练到这么高：再往上是世界冠军的本事，只能换球员</summary>
        public const double TrainMax = 90;

        /// <summary>从 from 往上加 add 点要多少点数：越往上越贵。数据库里的 game_train 用同一张表</summary>
        public static int TrainCost(int from, int add)
        {
            var sum = 0;
            for (var i = 0; i < add; i++) sum += from + i < 60 ? 10 : from + i < 70 ? 20 : from + i < 80 ? 40 : 80;
            return sum;
        }

        static readonly double[] Weight = { 0.17, 0.2, 0.11, 0.18, 0.17, 0.11, 0.06 };
        public static double Overall(in Ratings r)
        {
            double sum = 0;
            for (var i = 0; i < Ratings.Count; i++) sum += r[i] * Weight[i];
            return Round(sum);
        }

        public static Ratings Plus(Ratings r, in Ratings add)
        {
            for (var i = 0; i < Ratings.Count; i++) r[i] = Max(20, r[i] + add[i]);
            return r;
        }

        /// <summary>联机时把两个人拉到同一个总评：长处和短处都还在，但谁也不能靠球员贵来赢</summary>
        public static Ratings Level(Ratings r, double to)
        {
            // 补回单项触顶时损失的加权分，联机仍保持相同总评。
            for (var pass = 0; pass < Ratings.Count; pass++)
            {
                var gap = to - Overall(r);
                if (pass > 0 && gap == 0) break;
                for (var i = 0; i < Ratings.Count; i++) r[i] = Clamp(Round(r[i] + gap), 20, 99);
            }
            return r;
        }
    }
}
