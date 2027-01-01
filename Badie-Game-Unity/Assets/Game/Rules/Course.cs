// 新手关：教练喂球，一样一样学，每样自己打对了才往下走。第一次球到面前停住等你，第二次照正常速度来。
// 照网页版 course.ts 搬：这里只管学到哪、教练下一拍打什么、时间走多快；写什么字、画什么手势是界面的事

using System;
using System.Collections.Generic;

namespace Badie.Rules
{
    /// <summary>Serve 发球、Deep 高远、Soft 放网、Attack 杀球、Side 左右、Spot 落点、Pick 选一种、Hold 停顿、Block 挡杀球、Stand 封网、Jump 跳杀</summary>
    public enum Step { Serve, Deep, Soft, Attack, Side, Spot, Pick, Hold, Block, Stand, Jump, End }

    /// <summary>现在该做的动作</summary>
    public enum Move { None, Serve, Up, Down, Tap, Left, Right, Spot, Hold, Jump, Stand }

    /// <summary>怎么选落点：斜着滑、按小球场、两种都行（还没选过）</summary>
    public enum Steer { Both, Slide, Pad }

    public enum Took { None, Good, Again }

    /// <summary>第一次打开打的那一分：对面一直喂高球，等你杀下去。杀下去了就不接，照常计分</summary>
    public sealed class Opener : ICoach
    {
        readonly Match match;
        public Opener(Match match) => this.match = match;
        /// <summary>话说完了才发球。场上的人一直在动，不用停住画面等</summary>
        public bool Ready = true;
        public int Serves => -1;
        public bool Multi => false;
        public Toss? Toss() => null;
        public Spot Stand => default;
        public double Rest => 9;
        public bool Counts => true;

        public Feed? Feed(Vec? at)
        {
            if (at == null) return Ready ? High : (Feed?)null;
            if (match.Shots.Count == 0) return High;
            var last = match.Shots[match.Shots.Count - 1].Stroke;
            return last == Stroke.Smash || last == Stroke.JumpSmash || last == Stroke.Kill ? (Feed?)null : High;
        }
        /// <summary>和新手关教杀球的那种一样：不到底线，够得着、压得下去</summary>
        static Feed High => new Feed { Intent = Intent.Deep, Target = new Spot(0.4, 3.7), Deep = -1 };
    }

    public sealed class Course : ICoach
    {
        /// <summary>一样东西这么多次没做对就先过去，不把人卡在这儿</summary>
        const int Patience = 5;
        public static int NeedOf(Step s) => s switch { Step.Deep or Step.Soft or Step.Attack or Step.Side or Step.Spot => 2, Step.Pick or Step.End => 0, _ => 1 };

        public readonly List<Step> Steps = new List<Step> { Step.Serve, Step.Deep, Step.Soft, Step.Attack, Step.Side, Step.Spot, Step.Pick, Step.Hold, Step.Block, Step.Stand, Step.Jump, Step.End };
        public int At { get; private set; }
        public int Got { get; private set; }
        readonly Match match;
        /// <summary>球到面前停住等你：头一次，或者刚才没打对</summary>
        bool gentle = true;
        int wrong, fed;
        bool stood;
        /// <summary>教练刚打过来的是不是杀球</summary>
        bool smashed;
        double side;
        bool spot;

        /// <summary>touch：手指在屏幕上打，多一步“选一种”</summary>
        public Course(Match match, bool touch = true)
        {
            this.match = match;
            if (!touch) Steps.Remove(Step.Pick);
        }

        public Step Step => Steps[At];
        public int Need => NeedOf(Step);

        // ———— 教练

        public int Serves => Step == Step.Serve ? 1 : -1;
        public bool Multi => false;
        public Toss? Toss() => null;
        public Spot Stand => default;
        public double Rest => 9;
        public bool Counts => false;

        public Feed? Feed(Vec? at)
        {
            var s = fed % 2 != 0 ? 1 : -1;
            Feed High(double r, double d) => new Feed { Intent = Intent.Deep, Target = new Spot(r * s, d), Deep = -1 };
            switch (Step)
            {
                // 最后一记跳杀不接了，让它落地
                case Step.End:
                    return at != null ? (Feed?)null : High(0.3, 4.4);
                case Step.Soft:
                    return new Feed { Intent = Intent.Soft, Aim = 0.4 * s };
                case Step.Attack:
                    return High(0.5, 3.7);
                case Step.Block:
                    // 给教练高的才杀得下来；低的就再放一个，让人挑高
                    return at is Vec p && p.Y > 1.9 ? new Feed { Intent = Intent.Attack } : new Feed { Intent = Intent.Soft, Aim = 0.2 * s };
                case Step.Stand:
                    return at != null ? new Feed { Intent = Intent.Soft } : High(0.3, 4.4);
                case Step.Jump:
                case Step.Hold:
                    return High(0.2, 4.2);
                default:
                    return High(0.7, 4.9);
            }
        }

        // ———— 学的人

        /// <summary>出手之前：往哪边打的（自己选的才算，−1…1），是不是选了落点</summary>
        public void Swung(double side, bool spot) => (this.side, this.spot) = (side, spot);

        /// <summary>球飞过去的时候挪站位</summary>
        public void Moved(in Dir dir)
        {
            if (dir.Y > 0.3) stood = true;
        }

        /// <summary>该往哪边打：先左后右</summary>
        public int Want => Got == 0 ? -1 : 1;

        /// <summary>现在该做什么</summary>
        public Move Move
        {
            get
            {
                var mine = match.Phase == Phase.Rally && match.Hitter == -1;
                switch (Step)
                {
                    case Step.Serve:
                        return Move.Serve;
                    case Step.Deep:
                        return Move.Up;
                    case Step.Soft:
                        return Move.Tap;
                    case Step.Attack:
                        return Move.Down;
                    case Step.Side:
                        return Want < 0 ? Move.Left : Move.Right;
                    case Step.Spot:
                        return Move.Spot;
                    // 这一拍停不了、跳不了（球太低、人还没站好）：照平常打回去，等下一拍
                    case Step.Hold:
                        return match.Me.Held || !can ? Move.Up : Move.Hold;
                    case Step.Jump:
                        return match.Me.Leap != 0 ? Move.Down : can ? Move.Jump : Move.Up;
                    case Step.Block:
                        return mine && smashed ? Move.Tap : Move.Up;
                    // 自己的球飞过去的时候才挪得了站位；球在这边就先打回去
                    case Step.Stand:
                        return stood ? Move.Tap : match.Hitter == 1 && match.Phase == Phase.Rally ? Move.Stand : Move.Up;
                    default:
                        return Move.None;
                }
            }
        }

        /// <summary>停在那儿等的是停顿、起跳：别的动作先不收</summary>
        public bool Waits { get; private set; }
        /// <summary>小球场只在教它的时候出来，别的时候让出地方</summary>
        public bool Pad => Step == Step.Spot || Step == Step.Pick;
        /// <summary>选过用哪种方式定落点了</summary>
        public bool Picked => At > Steps.IndexOf(Step.Pick);

        /// <summary>现在教的这一下，这一拍做不做得了。停住的那一刻定下来，一拍里不变</summary>
        bool can = true;
        int asked = -1;
        void Check()
        {
            if (asked == fed) return;
            asked = fed;
            can = Step == Step.Hold ? match.Lingers : Step != Step.Jump || match.CanJump;
        }

        /// <summary>每帧问一次：时间走多快。停住等人的时候告诉比赛，什么时候按都算正好</summary>
        public double Speed()
        {
            var m = match;
            m.Patient = Waits = false;
            if (Step == Step.Pick) return m.Phase != Phase.Rally || m.Since > 0.35 ? 0 : 1;
            if (Step == Step.End) return m.Phase == Phase.Rally || (m.Phase == Phase.Dead && m.Wait > 0.35) ? 1 : 0;
            if (m.Phase != Phase.Rally) return 1;
            if (m.Hitter == 1)
            {
                if (Step == Step.Stand && !stood && m.Since > 0.24) return m.Since > 0.34 ? 0 : 0.4;
                return 1;
            }
            if (!(m.Due is double due)) return 1;
            // 起跳、停顿都要早一点定：离击球还有一段就停住等他按
            var early = Step == Step.Jump ? (m.Me.Leap == 0 ? 0.64 : 0) : Step == Step.Hold && !m.Me.Held ? 0.3 : 0;
            if (early != 0 && due < early + 0.2)
            {
                if (due >= early) return 0.4;
                Check();
                Waits = can;
                if (can) return 0;
            }
            if (!gentle || due >= 0.5) return 1;
            var slow = due < 0.06 ? 0 : Math.Max(0.14, (due - 0.06) / 0.44);
            m.Patient = slow == 0;
            return slow;
        }

        /// <summary>场上出了什么事。Good = 做对了一次，Again = 打了，但不是现在教的这样</summary>
        public Took Take(in GameEvent e)
        {
            if (e.Kind == EventKind.Swing && e.Side == 1 && e.Miss) gentle = true;
            if (e.Kind == EventKind.Point && e.Side == -1)
            {
                gentle = true;
                stood = false;
            }
            if (e.Kind != EventKind.Hit) return Took.None;
            var stroke = e.Shot.Stroke;
            if (e.Side == -1)
            {
                smashed = stroke == Stroke.Smash || stroke == Stroke.JumpSmash;
                fed++;
                return Took.None;
            }
            var step = Step;
            var intent = e.Shot.Intent;
            // 挡杀球那一步，先挑一个高的给教练，不算做错
            var lifting = step == Step.Block && !smashed;
            var ok = step switch
            {
                Step.Serve => true,
                Step.Deep => intent == Intent.Deep,
                Step.Soft => intent == Intent.Soft,
                Step.Attack => intent == Intent.Attack,
                Step.Side => Math.Sign(side) == Want,
                Step.Spot => spot,
                Step.Hold => e.Held,
                Step.Block => !lifting,
                Step.Stand => stood,
                Step.Jump => stroke == Stroke.JumpSmash,
                _ => false,
            };
            var early = step == Step.Stand && !stood;
            (side, spot, stood) = (0, false, false);
            if (step == Step.Pick || step == Step.End || lifting || early) return Took.None;
            if (!ok && !can && asked == fed) return Took.None;
            gentle = !ok;
            if (ok) Got++;
            else wrong++;
            if (Got >= NeedOf(step) || wrong >= Patience) Next();
            return ok ? Took.Good : Took.Again;
        }

        public void Next()
        {
            if (Step == Step.End) return;
            At++;
            Got = wrong = 0;
            gentle = can = true;
            asked = -1;
        }

        /// <summary>教练：谁都行，但是哪儿都跑得到、手稳、不使坏</summary>
        public static Rival Teacher(Rival rival)
        {
            var r = rival.Copy();
            var s = r.Skill = rival.Skill.Copy();
            (s.Agility, s.Reaction, s.Stamina, s.Spread, s.Touch, s.Defence, s.Eager) = (1.5, 0.14, 4, 0.3, 1, 1, 0.9);
            (s.Sense, s.Reads, s.Hold, s.Jump, s.Strength, s.Smash) = (0, 0, 0, 0, 1.05, 72);
            return r;
        }

        /// <summary>学的人：打自己的球，手稳一点，不容易累；跳杀先借给他试一次</summary>
        public static Skill Pupil(Skill skill)
        {
            var s = skill.Copy();
            (s.Spread, s.Agility, s.Strength) = (Math.Min(s.Spread, 0.7), Math.Max(s.Agility, 0.9), Math.Max(s.Strength, 0.95));
            s.Stamina = Math.Max(s.Stamina, 4);
            s.Jump = Math.Max(s.Jump, (RatingsRules.JumpFrom - 45) / 54 * 0.55 + 0.05);
            return s;
        }
    }
}
