// 球员的身体：跑动、转髋、体能。两边用同一套，规则一样，谁也不占便宜。
//
// 每个人用自己的坐标：r = 自己的右边，d = 离网多远（0 是网，6.7 是底线）。
// 真实羽毛球里“到不了”多半不是因为远，而是因为要先刹住、先把髋转过来。这里就照这样算：
// - 速度要靠加速度慢慢起来，往回跑时先得把原来的速度刹掉（所以打回头球、重复落点有用）；
// - 髋没转到位之前蹬不出全力；短时间里来回转，越转越慢；
// - 跑动、起跳、杀球都耗体力。体力掉了，速度掉一点，准头掉很多，容易打出界
//   （Le Mansec 等 2020：疲劳后球速 −3.3%、准确度 −10.3%，多出来的主要是失误；体力和脑力一起累时准确度掉得更多）。
//
// 对应网页版的 body.ts。side：1 = 自己这边，−1 = 对面

using static Badie.Rules.JsMath;

namespace Badie.Rules
{
    public struct Spot
    {
        public double R, D;

        public Spot(double r, double d)
        {
            R = r;
            D = d;
        }
    }

    public struct Body
    {
        /// <summary>反手高点能打出正手几成力，不写就是一般人</summary>
        public double? Backhand;
        public int Side;
        /// <summary>1 = 右手，−1 = 左手</summary>
        public int Hand;
        public double R, D, Vr, Vd;
        /// <summary>髋的朝向（度）：0 = 正对网，正 = 转向持拍手那边（侧身），负 = 转向反手</summary>
        public double Yaw;
        /// <summary>上一次往哪边转，用来数来回</summary>
        public double Turned;
        /// <summary>短时间来回转髋攒下的迟滞，0–1</summary>
        public double Hips;
        /// <summary>回合体力，0–1：跑动、挥拍当场就掉，两分之间回一部分，最多回到总体力那么高。速度、力气、准头都看它</summary>
        public double Legs;
        /// <summary>总体力，0–1：整场慢慢往下走，不会自己涨回来（中场歇一分钟能缓一点）</summary>
        public double Tank;
        /// <summary>脚下能力：加速度和最高速度的倍数（按等级）</summary>
        public double Agility;
        /// <summary>耐力：消耗除以它</summary>
        public double Stamina;
        /// <summary>这一局跑了多少米</summary>
        public double Run;
    }

    public static class BodyRules
    {
        public static Body NewBody(int side, int hand = 1, double agility = 1, double stamina = 1) =>
            new Body { Side = side, Hand = hand, R = 0, D = 3.4, Legs = 1, Tank = 1, Agility = agility, Stamina = stamina };

        public static Vec ToWorld(int side, in Spot s, double y = 0) => new Vec(s.R * side, y, s.D * side);
        public static Spot ToLocal(int side, in Vec p) => new Spot(p.X * side, p.Z * side);

        // 体力 → 各项能力。速度、力气掉得少，准头掉得多
        public static double Pace(in Body b) => b.Agility * (0.74 + 0.26 * b.Legs);
        public static double Power(in Body b) => 0.88 + 0.12 * b.Legs;
        public static double Wobble(in Body b) => 1 + 0.6 * (1 - b.Legs);
        /// <summary>累到什么程度，0–1：刚开始掉的时候不太影响手，过了一半就明显</summary>
        public static double Weary(in Body b) => Pow(1 - b.Legs, 1.5);

        /// <summary>体力剩多少是什么颜色：够用、该省着点了、快没了</summary>
        public static string Vigour(double legs) => legs > 0.55 ? "#d4f33f" : legs > 0.28 ? "#ffd34d" : "#ff5a4a";

        /// <summary>
        /// 每个动作费多少体力（满格 = 1，再除以这个人的耐力）。进攻永远比防守费：跳杀最费，然后是杀球；接杀、挑球、放网只是借力，费得很少，
        /// 防守的人累，是跑出来的
        /// </summary>
        public static double Cost(Stroke stroke)
        {
            switch (stroke)
            {
                case Stroke.JumpSmash: return 0.115;
                case Stroke.Smash: return 0.078;
                case Stroke.Clear: return 0.024;
                case Stroke.Kill: return 0.014;
                case Stroke.Drive: return 0.012;
                case Stroke.Drop: return 0.007;
                case Stroke.Push: return 0.007;
                case Stroke.Lift: return 0.006;
                case Stroke.Net: return 0.003;
                case Stroke.Block: return 0.003;
                default: return 0;
            }
        }
        public const double CostDive = 0.034, CostLunge = 0.005;
        /// <summary>跑一米费多少：照场上真跑的米数算，跑得越快一米越费。一条大对角来回，跟杀一拍差不多</summary>
        public const double Metre = 0.016;
        /// <summary>回合里掉的体力，有这么多是从总体力里扣掉的</summary>
        const double Share = 0.08;

        const double MaxV = 4.5;
        const double MaxA = 10;
        /// <summary>
        /// 再怎么拼也是人，脚程以动作库里顶尖男单最快的几拍为限。从对手出手那一刻算起，他们最远挪了：
        ///   往网前 0.5 秒 1.57 米、0.8 秒 2.73 米、1.0 秒 3.35 米；往后退 0.6 秒 1.44 米、1.0 秒 2.58 米、1.4 秒 3.39 米。
        /// 顶速照这条线的斜率定，拼到头也落在线以内：
        ///   正对着网跑每秒 3.8 米，背对着网退每秒 2.6 米，横着走在两者中间；蹬地不过每秒 24 米/秒。
        /// 脚下要好到 Full 这个数，顶速才是真人最快；差一点的人按比例慢
        /// </summary>
        const double HumanV = 3.8, HumanBack = 2.6, HumanA = 24, Full = 5.2;
        /// <summary>脚下最慢的人，后退也有高手的几成</summary>
        const double BackFloor = 0.45;
        /// <summary>从站着起动，t 秒里人最多能跑多远（米）</summary>
        public static double Ground(double t) => t < HumanV / HumanA ? HumanA * t * t / 2 : HumanV * (t - HumanV / HumanA / 2);
        /// <summary>新鲜时每秒能转多少度</summary>
        public const double Turn = 400;

        public static double TurnRate(in Body b) => Turn * (0.82 + 0.18 * b.Legs) * (1 - 0.5 * b.Hips) * (0.8 + 0.2 * b.Agility);

        /// <summary>
        /// 往 to 跑、同时把髋转到 yaw，走一小步。
        /// drain = false 用来预估（不耗体能、不记来回）
        /// </summary>
        public static void Move(ref Body b, in Spot to, double yaw, double dt, bool drain = true)
        {
            // 髋
            var gap = yaw - b.Yaw;
            var rate = TurnRate(b);
            var turn = Sign(gap) * Min(Abs(gap), rate * dt);
            b.Yaw += turn;
            if (Abs(gap) > 25)
            {
                var dir = Sign(gap);
                if (b.Turned != 0 && dir != b.Turned) b.Hips = Min(1, b.Hips + Min(0.42, Abs(gap) / 330));
                b.Turned = dir;
            }
            b.Hips *= Exp(-dt / 1.9);

            // 脚：髋差得越多，蹬地越使不上劲
            var ready = 1 - 0.62 * Min(1, Max(0, Abs(yaw - b.Yaw) - 20) / 90);
            var dr = to.R - b.R;
            var dd = to.D - b.D;
            var far = Hypot(dr, dd);
            // 往后退比往前跑慢得多：way = 1 正对着网跑，0 横着走，−1 背对着网退
            var way = far > 0.01 ? -dd / far : 0;
            var a = Min(HumanA, MaxA * Pace(b)) * ready * (1 - 0.25 * b.Hips);
            // 脚下慢的人，往前冲慢得多，往后退慢得少：谁退都快不了，差距没那么大
            var slow = Min(1, MaxV * Pace(b) / Full);
            var back = HumanBack * (BackFloor + (1 - BackFloor) * slow);
            var top = back + (HumanV * slow - back) * (0.5 + 0.5 * way);
            var want = Min(top, Sqrt(2 * a * 0.8 * far));
            var wr = far > 0.004 ? dr / far * want : 0;
            var wd = far > 0.004 ? dd / far * want : 0;
            var er = wr - b.Vr;
            var ed = wd - b.Vd;
            var e = Hypot(er, ed);
            var k = e > 0 ? Min(1, a * dt / e) : 0;
            b.Vr += er * k;
            b.Vd += ed * k;
            b.R += b.Vr * dt;
            b.D += b.Vd * dt;
            if (b.D < 0.35)
            {
                b.D = 0.35;
                b.Vd = Max(0, b.Vd);
            }

            if (drain)
            {
                var v = Hypot(b.Vr, b.Vd);
                b.Run += v * dt;
                // 急停急起另外多费一点
                var fast = v / 2.6;
                Tire(ref b, Metre * v * dt * (0.6 + 0.4 * (fast * fast)) + 0.00016 * e * k);
            }
        }

        /// <summary>掉体力：回合体力掉得快，总体力跟着少一点</summary>
        public static void Tire(ref Body b, double amount)
        {
            var n = amount / b.Stamina;
            b.Legs = Max(0, b.Legs - n);
            b.Tank -= b.Tank * Min(1, n * Share);
        }

        /// <summary>两分之间喘口气：刚才掉的回一半多，耐力好的回得多，但回不过总体力。part 大于 1 是歇得久，总体力也缓上来一点</summary>
        public static void Rest(ref Body b, double part = 1)
        {
            if (part > 1) b.Tank += (1 - b.Tank) * Min(1, (part - 1) * 0.125);
            b.Legs += Max(0, b.Tank - b.Legs) * (1 - Pow(1 - Min(0.8, 0.5 + 0.1 * b.Stamina), part));
            b.Hips = 0;
            b.Turned = 0;
        }

        /// <summary>从现在的姿势跑到 to（人离它 slack 米以内就算到）、髋也差不多转到位，要多久；超过 limit 就不算了，返回无穷大</summary>
        public static double TimeTo(in Body b, in Spot to, double yaw, double limit = 3, double slack = 0.1)
        {
            var g = b;
            const double dt = 1.0 / 60;
            for (double t = 0; t <= limit; t += dt)
            {
                if (Hypot(to.R - g.R, to.D - g.D) <= slack && Abs(yaw - g.Yaw) < 34) return t;
                Move(ref g, to, yaw, dt, false);
            }
            return double.PositiveInfinity;
        }

        /// <summary>朝 to 跑，不用跑到：离球（ball）不超过 reach 米、球在身后不超过 behind 米、髋也差不多转到位，就算够着了。要多久；超过 limit 就不算了</summary>
        public static double TimeNear(in Body b, in Spot to, double yaw, double limit, in Spot ball, double reach, double behind)
        {
            var g = b;
            const double dt = 1.0 / 60;
            for (double t = 0; t <= limit; t += dt)
            {
                if (Hypot(ball.R - g.R, ball.D - g.D) <= reach && ball.D - g.D <= behind && Abs(yaw - g.Yaw) < 34) return t;
                Move(ref g, to, yaw, dt, false);
            }
            return double.PositiveInfinity;
        }

        /// <summary>单打的回位点：打完什么球，站哪等下一拍（以自己的直线那边为主）</summary>
        public static Spot Base(Intent last, double shuttle, bool tight = false)
        {
            // 网前搓得贴，就留在网前等着扑；后场要是被挑过来，那是自己选的
            var d = last == Intent.Deep ? 3.75 : last == Intent.Soft ? (tight ? 2.5 : 3.1) : last == Intent.Attack ? 3.2 : 3.5;
            return new Spot(Max(-0.42, Min(0.42, shuttle * 0.17)), d);
        }

        public const double LimitR = Court.HalfSingles, LimitD = Court.HalfLength;
    }
}
