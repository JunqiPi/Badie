// 排位没人的时候，和别的玩家的“克隆体”打：他的人物和加点、他平时的打法，由电脑来操作。
// 打法是每场打完记下来的（Habit），存在他的存档里；实力看他的排位分，和球馆里那一串电脑对手用同一把尺子
//
// 对应网页版的 clone.ts

using static Badie.Rules.JsMath;
using static Badie.Rules.RatingsRules;
using static Badie.Rules.RosterRules;

namespace Badie.Rules
{
    /// <summary>都是 0 到 1，没记到的是 null。高球、低球各分三种，三种加起来是 1</summary>
    public struct Habit
    {
        /// <summary>高球：打高远、吊下去、杀</summary>
        public double? Clear, Drop, Smash;
        /// <summary>低球：挑起来、放网或挡、平推</summary>
        public double? Lift, Soft, Drive;
        /// <summary>杀球里跳起来的</summary>
        public double? Jump;
        public double? Cross, Body;
        /// <summary>停一下再打的</summary>
        public double? Hold;
        /// <summary>打得多正：击球质量的平均</summary>
        public double? Good;
    }

    /// <summary>边打边记自己这边每一拍</summary>
    public sealed class HabitLog
    {
        int high, clear, drop, smash, low, lift, soft, drive, jump, aimed, cross, body, hold;
        double good;

        public void Add(in GameEvent e)
        {
            if (e.Kind != EventKind.Hit || e.Side != 1 || e.Shot.Stroke == Stroke.ServeLow || e.Shot.Stroke == Stroke.ServeHigh) return;
            var intent = e.Shot.Intent;
            var target = e.Shot.Target;
            if (e.P.Y >= 1.9 && Abs(e.P.Z) > 2.3)
            {
                high++;
                if (intent == Intent.Deep) clear++;
                else if (intent == Intent.Soft) drop++;
                else smash++;
                if (e.Shot.Stroke == Stroke.JumpSmash) jump++;
            }
            else
            {
                low++;
                if (intent == Intent.Deep) lift++;
                else if (intent == Intent.Soft) soft++;
                else drive++;
            }
            aimed++;
            // 自己的右边是对方的左边：两个数同号就是打到了对角
            if (Abs(target.R) < 0.7) body++;
            else if (Sign(target.R) == Sign(e.P.X)) cross++;
            if (e.Held) hold++;
            good += e.Quality;
        }

        static double Part(double a, double b) => Round(a / b * 1000) / 1000;

        /// <summary>拍数太少看不出打法，返回空；没碰到过的那几项不写</summary>
        public Habit? Habit
        {
            get
            {
                if (aimed < 12) return null;
                var h = new Habit();
                if (high > 3)
                {
                    h.Clear = Part(clear, high);
                    h.Drop = Part(drop, high);
                    h.Smash = Part(smash, high);
                }
                if (low > 3)
                {
                    h.Lift = Part(lift, low);
                    h.Soft = Part(soft, low);
                    h.Drive = Part(drive, low);
                }
                if (smash > 2) h.Jump = Part(jump, smash);
                h.Cross = Part(cross, aimed);
                h.Body = Part(body, aimed);
                h.Hold = Part(hold, aimed);
                h.Good = Part(good, aimed);
                return h;
            }
        }
    }

    /// <summary>被克隆的那个人</summary>
    public sealed class Twin
    {
        public string Name;
        public double Rating;
        /// <summary>1–9</summary>
        public int Level;
        public Outfit Outfit;
        /// <summary>自己的人每一项加了多少</summary>
        public Ratings Trained;
        public Habit Habit;
    }

    public static class CloneRules
    {
        /// <summary>排位里两边的总评都拉到这么高：谁的球员贵不算数</summary>
        public const double Even = 82;

        /// <summary>三选一平均是三分之一：用得越多越偏爱，从来不用的也留一点</summary>
        static double Lean(double? share) => share is double s ? Clamp(Pow(s * 3, 1.5), 0.06, 4.5) : 1;

        /// <summary>打法 → 电脑选球时的偏好</summary>
        public static Taste TasteOf(in Habit h) => new Taste
        {
            Clear = Lean(h.Clear), Drop = Lean(h.Drop), Smash = Lean(h.Smash), JumpSmash = h.Jump is double jump ? Clamp(jump * 2, 0, 2.2) : Lean(h.Smash),
            Lift = Lean(h.Lift), Net = Lean(h.Soft), Block = Lean(h.Soft), Drive = Lean(h.Drive), Push = Lean(h.Drive), Kill = Max(1, Lean(h.Drive)),
            Cross = h.Cross is double cross ? Clamp(0.4 + cross * 2, 0.4, 2) : 1, Body = h.Body is double body ? Clamp(0.4 + body * 2.5, 0.4, 2.5) : 1,
        };

        /// <summary>排位分 → 实力：0 分是一级的对手，每 100 分往上一位，1400 分是最后一位</summary>
        public static Skill StrengthOf(double rating)
        {
            var at = Clamp(rating / 100, 0, Opponents.Length - 1);
            var a = Opponents[(int)Floor(at)].Skill;
            var b = Opponents[(int)Ceil(at)].Skill;
            var s = new Skill();
            for (var k = 0; k < Skill.Count; k++) s[k] = a[k] + (b[k] - a[k]) * (at % 1);
            return s;
        }

        /// <summary>他的分数决定有多强，他的人物和加点决定强在哪、弱在哪，他的打法决定打什么球</summary>
        public static Rival CloneOf(Twin t)
        {
            var p = PlayerOf(t.Outfit.Player);
            var own = SkillFor(p.Id, Level(RatingsOf(t.Outfit, t.Trained), Even), StringRules.BedOf(t.Outfit));
            var flat = SkillOf(new Ratings { Power = Even, Speed = Even, Stamina = Even, Touch = Even, Defence = Even, Craft = Even, Jump = Even });
            var plain = StrengthOf(t.Rating);
            var skill = new Skill();
            for (var k = 0; k < Skill.Count; k++)
            {
                double least = double.PositiveInfinity, most = double.NegativeInfinity;
                foreach (var r in Opponents)
                {
                    least = Min(least, r.Skill[k]);
                    most = Max(most, r.Skill[k]);
                }
                skill[k] = Clamp(plain[k] + own[k] - flat[k], least, most);
            }
            if (t.Habit.Hold is double hold) skill.Hold = Clamp((skill.Hold + hold) / 2, 0, 0.4);
            if (t.Habit.Good is double good) skill.Touch = Clamp(skill.Touch + (good - 0.8) * 0.1, 0.6, 0.95);
            skill.Backhand = p.Backhand;
            skill.Bed = own.Bed;
            return new Rival
            {
                Level = t.Level, Name = t.Name, City = "", Country = "", Path = "", Hand = p.Hand, Line = "A clone of another player. The computer is playing.",
                Skill = skill, Taste = TasteOf(t.Habit), Look = LookOf(t.Outfit), Style = p.Style, Racket = t.Outfit.Racket, String = t.Outfit.String, Tension = t.Outfit.Tension, Win = t.Outfit.Win, Clone = true,
            };
        }
    }
}
