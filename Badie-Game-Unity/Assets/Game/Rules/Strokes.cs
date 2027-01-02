// 击球：先看球在哪能打到（够得着、来得及、越早越高越好），再按“想打什么 + 打得怎么样”算出球飞出去的速度。
//
// 玩家只说三件事里的一件：Deep（打到后场）、Attack（往下压）、Soft（放到网前），加一个左右。
// 具体是高远还是挑球、是杀还是平抽，由球当时的高度和位置决定，和真打球一样
//
// 对应网页版的 strokes.ts。随机数的先后顺序是规则的一部分：两边取的次数、次序必须一样，改动时别把哪个挪到前面去

using System;
using static Badie.Rules.JsMath;
using static Badie.Rules.PhysicsRules;
using static Badie.Rules.BodyRules;

namespace Badie.Rules
{
    /// <summary>None 只用在“上一拍打的什么”：还没打过</summary>
    public enum Intent { None, Deep, Attack, Soft }

    public enum Stroke { ServeLow, ServeHigh, Clear, Smash, JumpSmash, Drop, Drive, Push, Kill, Lift, Net, Block }

    /// <summary>用哪一面、什么姿势够到球</summary>
    public enum Grip { Over, Round, BackOver, Fore, Back, ForeNet, BackNet, Under }

    /// <summary>
    /// 每种姿势：髋要转到多少度；人站在球的哪儿（右手球员，Lr = 人在球左边多少，Ld = 人在球后面多少）。
    /// Most：伸手、跨步到头，骨盆离球最远多远（米）。照动作库里的真人量的：头顶球最远 1.11，
    /// 中场两侧 1.58，网前跨到底 1.47。再远就是人够不着，不许靠“手变长”
    /// </summary>
    public struct Pose
    {
        public double Yaw, Lr, Ld, Reach, Most;

        public Pose(double yaw, double lr, double ld, double reach, double most)
        {
            Yaw = yaw;
            Lr = lr;
            Ld = ld;
            Reach = reach;
            Most = most;
        }
    }

    public struct Contact
    {
        /// <summary>从对方出手算起的时刻</summary>
        public double T;
        public Vec P;
        /// <summary>来球速度</summary>
        public double Incoming;
        public Grip Grip;
        /// <summary>人要站到哪</summary>
        public Spot Spot;
        /// <summary>有多勉强：0 = 早早站好，1 = 刚好够到</summary>
        public double Stretch;
        /// <summary>有富余时间，可以起跳</summary>
        public double Spare;
        /// <summary>封网：球还没飞过去就跳起来截住</summary>
        public bool Cut;
        /// <summary>跳起来打的</summary>
        public bool Leap;
    }

    public struct Request
    {
        public Intent Intent;
        /// <summary>−1 最左 … 1 最右（自己的左右）</summary>
        public double Aim;
        /// <summary>打得多干净，0–1</summary>
        public double Quality;
        /// <summary>跳杀的本事，0–1：SpringOf</summary>
        public double Spring;
        /// <summary>这个人能打多快的杀球（米/秒）</summary>
        public double Smash;
        /// <summary>手有多稳：1 = 普通，越小越稳</summary>
        public double Spread;
        /// <summary>手臂和身体的力气，0.5–1.1：后场能不能打到底线全靠它。不写算 0.9</summary>
        public double? Strength;
        /// <summary>接重球的本事，0–1。不写算 0.5</summary>
        public double? Defence;
        /// <summary>想打的具体落点（对方的坐标）；不给就按打法的常用落点</summary>
        public Spot? Target;
        /// <summary>高远、挑球打多平：0 = 又高又慢，1 = 又平又快（会被守在网前的人截）</summary>
        public double? Flat;
        /// <summary>来球刚滚过网，还在翻跟头</summary>
        public bool Tumbling;
        /// <summary>球线和磅数；空着就是 24 磅的普通线</summary>
        public Bed Bed;
        /// <summary>0–1 的随机数</summary>
        public Func<double> Random;
    }

    public struct Shot
    {
        public Stroke Stroke;
        public Intent Intent;
        public Vec V;
        public Flight Flight;
        /// <summary>本来想打的落点（对方的坐标）</summary>
        public Spot Target;
        /// <summary>搓得贴着白带翻过去的球：滚网</summary>
        public bool Cord;
    }

    public static class StrokesRules
    {
        static readonly string[] StrokeKeys = { "serve-low", "serve-high", "clear", "smash", "jump-smash", "drop", "drive", "push", "kill", "lift", "net", "block" };
        static readonly string[] IntentKeys = { "none", "deep", "attack", "soft" };
        static readonly string[] GripKeys = { "over", "round", "back-over", "fore", "back", "fore-net", "back-net", "under" };
        /// <summary>网页版里的名字：联机的消息、译文的 key 用</summary>
        public static string Key(this Stroke s) => StrokeKeys[(int)s];
        public static string Key(this Intent i) => IntentKeys[(int)i];
        public static string Key(this Grip g) => GripKeys[(int)g];

        static readonly Pose[] Poses =
        {
            new Pose(72, 0.36, 0.32, 0.4, 1.1),
            new Pose(84, -0.24, 0.3, 0.34, 1),
            new Pose(-118, -0.6, -0.12, 0.4, 1.05),
            new Pose(34, 0.74, 0.6, 0.62, 1.55),
            new Pose(-42, -0.62, 0.66, 0.62, 1.55),
            new Pose(30, 0.62, 1.12, 0.55, 1.47),
            new Pose(-40, -0.52, 1.14, 0.55, 1.47),
            new Pose(0, 0.12, 0.6, 0.4, 1.1),
        };
        public static ref readonly Pose PoseOf(Grip grip) => ref Poses[(int)grip];

        public const double ReachTop = 2.62;
        /// <summary>离网多远算后场。被压到这里来不及到球后面时，职业选手在身侧打（正手蹬跨、反手转身背对网），打法和中场不一样</summary>
        public const double Rear = 4.4;
        /// <summary>扑出去，从骨盆到拍面最多多远（米）。动作库里真人鱼跃碰球那一下是 1.46–1.58</summary>
        const double Span = 1.6;
        /// <summary>球最多在身后多远还打得到：真人录像里低手球最靠后的一拍，球在骨盆后面六十几厘米。再靠后就得先退到位，手往身后够不着</summary>
        const double Behind = 0.65;
        /// <summary>击球点高过这里，要跳起来才打得到</summary>
        public static bool Airborne(double y) => y > ReachTop + 0.03;

        /// <summary>arm：手臂已经伸出去多少（0–1）。球来得太快时手还没伸开，只够得着身边的</summary>
        public static Spot SpotFor(int hand, int side, in Vec p, Grip grip, double arm = 1)
        {
            var s = ToLocal(side, p);
            ref readonly var o = ref PoseOf(grip);
            // 后场在身侧打的球：量过真人，人和球差不多一样深，不退到球后面
            var ld = (grip == Grip.Fore || grip == Grip.Back) && s.D > Rear ? o.Ld + (0.1 - o.Ld) * Min(1, (s.D - Rear) / 0.8) : o.Ld;
            return new Spot(s.R - hand * o.Lr * (0.3 + 0.7 * arm), Max(0.42, s.D + ld * (0.5 + 0.5 * arm)));
        }

        /// <summary>手和拍子从身前伸到最远：先认出来往哪边，再伸开，一共 0.27 秒</summary>
        static double StretchOut(double have) => Pow(Min(1, Max(0, (have - 0.07) / 0.2)), 1.2);

        /// <summary>能用哪种姿势打；有两种的时候，第二种放在 second，没有就和第一种一样</summary>
        /// <summary>后场左边、胸口以上的球：该用背对网的高位反手</summary>
        static bool RearBackhand(in Body b, in Vec p)
        {
            var s = ToLocal(b.Side, p);
            return s.D > Rear && p.Y >= 1.5 && p.Y <= 1.95 && s.R * b.Hand < -0.5 && (s.R - b.R) * b.Hand <= 0.24;
        }

        /// <summary>后场、腰以上、在身侧打：0 不是，1 完全是（离网 4.4–5 米、高 0.8–1.2 米之间渐变）</summary>
        public static double SideArm(double y, double d) => Min(1, Max(0, (d - Rear) / 0.6)) * Min(1, Max(0, (y - 0.8) / 0.4));

        static Grip Grips(in Body b, in Vec p, out Grip second)
        {
            var s = ToLocal(b.Side, p);
            var lateral = (s.R - b.R) * b.Hand;
            Grip first;
            if (p.Y > 1.95)
            {
                if (s.R * b.Hand < -0.5)
                {
                    second = Grip.BackOver;
                    return Grip.Round;
                }
                first = Grip.Over;
            }
            else if (s.D < 2.35) first = lateral >= -0.1 ? Grip.ForeNet : Grip.BackNet;
            // 后场左边来不及：真人都是转身背对网、反手举过肩打
            else if (RearBackhand(b, p))
            {
                second = Grip.Back;
                return Grip.BackOver;
            }
            // 胸前这一块反手好打（真打球接追身也是反手为主）
            else first = lateral > 0.24 ? Grip.Fore : Grip.Back;
            second = first;
            return first;
        }

        /// <summary>
        /// 在这条来球上选一个打球的时刻：来得及的里面，越早、越高越好。
        /// now = 已经过了多久（从对方出手算起），delay = 还要多久才能动（反应）。
        /// eager 越大越抢点（等级高的对手）；玩家自己用小一点，多留一点看球的时间。
        /// jump = 能跳多高（来得及才跳）；dive = 扑出去能多够多少米；
        /// cut = 守在网前、拍子已经举着：从头上过的平球能多跳多少去截
        /// </summary>
        public static Contact? Plan(in Body b, Flight flight, double now, double delay, double eager = 1, double jump = 0, double dive = 0, double cut = 0)
        {
            Contact best = default;
            var found = false;
            var top = double.NegativeInfinity;
            var last = flight.End - (dive != 0 ? 0.02 : 0.05);
            var step = flight.End < 0.7 ? 0.012 : 0.02;
            for (var t = Max(now + 0.06, (flight.Crossing ?? 0) + 0.01); t <= last; t += step)
            {
                var here = At(flight, t);
                var p = here.P;
                var s = ToLocal(b.Side, p);
                // 截球：身前三米半以内、头顶上飞过去的
                var steal = cut > 0 && s.D < 3.7 && p.Y > 1.75;
                var leap = b.Legs > 0.3 ? Max(jump, steal ? cut : 0) * (0.6 + 0.4 * b.Legs) : 0;
                if (s.D < 0.12 || p.Y > ReachTop + leap || p.Y < (dive != 0 ? 0.08 : 0.18)) continue;
                // 扑出去的人贴着地，够不到高的球
                if (Abs(s.R) > 4.4 || s.D > 8.3 || (dive != 0 && p.Y > 0.95)) continue;
                // 扑也是人扑：这点时间身子能挪多远，加上伸直的手和拍子，还差一截就是够不着
                if (dive != 0 && Hypot(s.R - b.R, s.D - b.D) > Span + Ground(t - now - delay)) continue;
                // 扑和跨到底都是往网前、往两边；落在身后的球没人扑，只能转身退着打
                if (dive != 0 && s.D - b.D > 0.5 && s.D - b.D > Abs(s.R - b.R) * 0.7) continue;
                var have = t - now - delay;
                if (have < 0.03) continue;
                var arm = steal ? 1 : StretchOut(have);
                var height = Min(1, Max(0, (p.Y - 0.3) / 2.3));
                // 网前冒高的球：抢在它掉下去之前扑
                // 站得到球后面就跳起来打：早一点、高一点，角度大得多
                var rush = (s.D < 1.7 && p.Y > 1.6 ? 0.55 : 0) + (steal ? 1.3 : 0) + (Airborne(p.Y) && s.D > 2.3 ? 0.34 : 0);
                var most = height * 1.7 + rush - (t - now) * (0.55 + 0.75 * eager);
                // 再顺利也比不过已经找到的：不用往下算
                if (most + 0.12 <= top) continue;
                var grip = Grips(b, p, out var second);
                for (var way = 0; way < 2; way++)
                {
                    if (way == 1)
                    {
                        if (second == grip) break;
                        grip = second;
                    }
                    ref readonly var pose = ref PoseOf(grip);
                    var high = grip == Grip.Over || grip == Grip.Round || grip == Grip.BackOver;
                    // 头顶的球要抡起来打，来不及引拍就打不了
                    if (high && have < (steal ? 0.1 : 0.26)) continue;
                    var spot = SpotFor(b.Hand, b.Side, p, grip, arm);
                    // 举着拍子截：身子不用全转过去
                    var yaw = steal ? pose.Yaw * 0.35 : pose.Yaw;
                    // 先问“舒服地到位”要多久；不行再问“伸长了刚好够到”
                    var need = TimeTo(b, spot, yaw, have + 0.6);
                    double stretch = 0;
                    var spare = have - need;
                    // 这一拍人往哪走：平常是该站的地方；扑出去、跨到底的，冲着球去
                    var stand = spot;
                    if (need > have)
                    {
                        // 伸手、跨步能多够到的那一段；扑救还能再多一截，但扑出去也要时间
                        // 够得再远也是人的胳膊和腿：骨盆离球不超过真人的最远
                        var wide = (pose.Reach + 0.28) * (0.1 + 0.9 * arm) + dive * Min(1, Max(0, have - 0.08) / 0.22);
                        var off = Hypot(spot.R - s.R, spot.D - s.D);
                        // 往网前扑，没有真人扑得比最大的上网步还远
                        var limit = Min(dive != 0 && grip != Grip.ForeNet && grip != Grip.BackNet ? Span : pose.Most, off + wide);
                        // 头顶球要站到球后面。低手的球照样朝该站的地方跑，不用跑到：骨盆离球够近就打得到，从哪边跨过去都行。
                        // 扑出去、跨到底的冲着球去，不刹车
                        if (dive != 0 && !high) stand = new Spot(s.R, Max(0.42, s.D));
                        var least = high ? TimeTo(b, spot, yaw, have, Max(0.1, limit - off)) : TimeNear(b, stand, yaw, have, s, limit, Behind);
                        if (least > have) continue;
                        stretch = Min(1, Max(0.12, (need - have) / 0.34));
                        spare = 0;
                    }
                    // 头顶球光赶到不够，还要有工夫停稳、转身、引拍：刚好赶到的，使不出全力。脚下慢的人停稳也慢
                    if (high && !steal) stretch = Max(stretch, 0.4 * (1 - spare / (0.17 / b.Agility)));
                    // 跳起来打要先站到球下面
                    if (p.Y > ReachTop && ((!steal && spare < 0.09) || grip == Grip.BackOver)) continue;
                    // 扑救：宁可等球再低一点，也不要人闪过去。真人扑出去每秒四米多
                    var rushed = dive != 0 ? Max(0, Hypot(spot.R - b.R, spot.D - b.D) / have - 4.2) * 0.4 : 0;
                    // 头顶高度的球，反手不如绕头顶；肩膀高度来不及的球只有反手，身前那种反手在后场是最后的办法
                    var shy = grip == Grip.BackOver ? (p.Y <= 1.95 ? 0 : !(b.Backhand > 0) ? 0.55 : s.R * b.Hand < -1.25 ? -0.12 : 0.25) : grip == Grip.Back && RearBackhand(b, p) ? 0.2 : 0;
                    var score = most - rushed - stretch * 1.15 - shy - (grip == Grip.Round ? 0.05 : 0);
                    if (score > top)
                    {
                        top = score;
                        found = true;
                        best.T = t;
                        best.P = p;
                        best.Incoming = Speed(here.V);
                        best.Grip = grip;
                        best.Spot = stand;
                        best.Stretch = steal ? Min(0.3, stretch) : stretch;
                        best.Spare = spare;
                        best.Cut = steal;
                    }
                }
            }
            return found ? best : (Contact?)null;
        }

        /// <summary>往边上打，离线留多少（米）</summary>
        public const double Edge = 0.3;

        /// <summary>
        /// 跳杀比站着杀强多少，0–1，看弹跳。中羽五级以下的人跳起来杀，力气和角度跟站着差不多，只是白费体力、落地慢；
        /// 顶尖的才靠它打死人
        /// </summary>
        public static double SpringOf(double jump) => Min(1, Max(0, (jump - 0.2) / 0.26));

        /// <summary>选落点：side −1…1（自己的左右），far −1 近 … 1 远。返回对方的坐标</summary>
        public static Spot SpotOf(Stroke stroke, double side, double far = 0)
        {
            Depth(stroke, out var span);
            return new Spot(-side * (Court.HalfSingles - Edge), Abs(far) < 0.3 ? span.Usual : far < 0 ? span.Near : span.Far);
        }

        /// <summary>发球的落点（对方的坐标）：斜对角的发球区里，左右、远近都能选。box = 自己站在哪一边</summary>
        public static Spot ServeSpot(double box, bool high, double side, double far = 0)
        {
            const double near = 0.35;
            const double wide = Court.HalfSingles - 0.4;
            var span = high ? new Span3(5.2, 6.1, 6.45) : new Span3(2.2, 2.2, 3.4);
            return new Spot(box * (near + (wide - near) * (0.5 + 0.5 * Max(-1, Min(1, -side * box)))), Abs(far) < 0.3 ? span.Usual : far < 0 ? span.Near : span.Far);
        }

        /// <summary>手上功夫，0–1：从落点散得多开倒推，控球 40 是 0，99 是 1</summary>
        public static double Hands(double spread) => Max(0, Min(1, (1.5 - spread) / 1.22));

        /// <summary>放网能搓成滚网的机会：控球 70 以上才有，100 的人点准了接近一半；人越勉强、越累越难</summary>
        public static double CordChance(double spread, double quality, double stretch, double tired = 0) =>
            0.52 * Pow(Max(0, (Hands(spread) - 0.5) / 0.5), 1.5) * (quality * quality) * (1 - 0.35 * Min(1, stretch)) * (1 - tired);

        /// <summary>正态分布的随机数：先取的是半径，后取的是角度</summary>
        internal static double Gauss(Func<double> random)
        {
            var u = Max(1e-6, random());
            return Sqrt(-2 * Log(u)) * Cos(2 * Pi * random());
        }

        /// <summary>在这个位置、这个高度，想打的球实际会是哪种打法</summary>
        public static Stroke StrokeFor(Intent intent, double y, double d, bool leap = false)
        {
            if (intent == Intent.Attack)
            {
                if (d < 2.3) return y > 1.72 ? Stroke.Kill : Stroke.Push;
                // 点早了打得高一点，不算跳杀：跳没跳看的是脚
                if (y >= 2.05) return leap ? Stroke.JumpSmash : Stroke.Smash;
                return y > 1.0 ? Stroke.Drive : Stroke.Push;
            }
            if (intent == Intent.Deep) return y >= 1.9 ? Stroke.Clear : Stroke.Lift;
            // 后场在身侧打的球，轻打是吊过去，不是借力挡
            if (d > 2.3 && (y >= 1.9 || (d > Rear && y >= 1))) return Stroke.Drop;
            return d < 2.9 ? Stroke.Net : Stroke.Block;
        }

        /// <summary>打得有多勉强：没打准时间、伸得太长、球太快，都算；累的时候更明显</summary>
        public static double Trouble(in Body b, in Contact c, double quality, double defence = 0.5) =>
            Min(1.6, ((1 - quality) * 0.85 + c.Stretch * 0.55 + Max(0, c.Incoming - 20) * (0.024 - 0.014 * defence)) * Wobble(b));

        /// <summary>舒舒服服打一拍，落点会散开多少（米）。手越稳越小；体力见底时谁都散</summary>
        public static double Scatter(in Body b, double spread, bool small = false) =>
            (small ? 0.04 + 0.06 * spread : 0.045 + 0.1 * spread) + Weary(b) * (small ? 0.3 : 0.62) * (0.4 + 0.6 * spread);

        /// <summary>落点圈的半径（米）：球就落在这个圈里的某一处。场上和小球场画的都是它，画多大就真的会散多大</summary>
        public static double Circle(in Body b, double spread, bool small = false) => 2 * Scatter(b, spread, small);

        /// <summary>杀球能使上几成：人到没到球后面、球是不是已经掉低了。1 = 站好了在最高点打，0 = 完全没到位，杀不下去</summary>
        public static double Ready(in Contact c) => (1 - Min(1, Max(0, c.Stretch - 0.08) / 0.45)) * (0.35 + 0.65 * Min(1, Max(0, c.P.Y - 2.05) / 0.35));

        /// <summary>人站到位了几成。踩着点刚好赶到（伸展 0.4 上下）算到位，被拉开了、扑着打的才往下掉</summary>
        public static double Settled(in Contact c) => 1 - Min(1, Max(0, c.Stretch - 0.45) / 0.45);

        /// <summary>最快的杀球，米/秒：550 公里</summary>
        const double Fastest = 549 / 3.6;

        /// <summary>点得完美、站得好，十次里有一次打得特别顺。力气越大越赚：力气 99 的跳起来能到 550 公里，新手几乎不加</summary>
        static double Lucky(in Request q, double set) =>
            q.Quality > 0.9 && set > 0.6 && q.Random() < 0.1 ? 1 + (0.06 + 0.11 * q.Random()) * Min(1, Max(0, (q.Smash - 72) / 51)) : 1;

        /// <summary>使得上几成力：人没到球后面、反手头顶、腿软，都打不远</summary>
        public static double Force(in Body b, in Contact c, double quality, double strength = 0.9) =>
            strength * (1 - 0.5 * c.Stretch) * (c.Spare < 0.06 ? 0.93 : 1) * (c.Grip == Grip.BackOver ? b.Backhand ?? 0.6 : c.Grip == Grip.Round ? 0.95 : 1) * (0.86 + 0.14 * b.Legs) * (0.74 + 0.26 * quality);

        /// <summary>落点能选的深浅：近、常用、远（离网多少米）</summary>
        public struct Span3
        {
            public double Near, Usual, Far;

            public Span3(double near, double usual, double far)
            {
                Near = near;
                Usual = usual;
                Far = far;
            }
        }

        /// <summary>每种打法落点能选的深浅。发球没有，返回 false</summary>
        public static bool Depth(Stroke stroke, out Span3 span)
        {
            switch (stroke)
            {
                case Stroke.Smash: span = new Span3(3.6, 5.4, 6.2); return true;
                case Stroke.JumpSmash: span = new Span3(3.4, 5.4, 6.2); return true;
                case Stroke.Kill: span = new Span3(2.4, 3.7, 5.2); return true;
                case Stroke.Drive: span = new Span3(4.0, 5.4, 6.2); return true;
                case Stroke.Push: span = new Span3(4.2, 5.7, 6.35); return true;
                case Stroke.Clear: span = new Span3(5.2, 6.2, 6.42); return true;
                case Stroke.Lift: span = new Span3(5.0, 6.1, 6.4); return true;
                case Stroke.Drop: span = new Span3(1.4, 2.1, 3.0); return true;
                case Stroke.Net: span = new Span3(0.35, 0.55, 1.4); return true;
                case Stroke.Block: span = new Span3(0.4, 0.75, 1.9); return true;
                default: span = default; return false;
            }
        }

        /// <summary>
        /// 停顿：架住拍子，把球多放一会儿再打。返回晚一点的击球点；没有那点余地就是 null。
        /// 头顶的球只能多等一眨眼，网前和低手的球能等得久
        /// </summary>
        public static Contact? Linger(in Body b, Flight flight, double now, in Contact c, double most = 0.26)
        {
            var high = c.P.Y > 1.95;
            for (var t = Min(c.T + (high ? Min(0.14, most) : most), flight.End - 0.09); t > c.T + 0.045; t -= 0.02)
            {
                var here = At(flight, t);
                var s = ToLocal(b.Side, here.P);
                if (s.D < 0.2 || here.P.Y < (high ? 2.12 : 0.36)) continue;
                var back = c.Grip == Grip.BackOver || c.Grip == Grip.Back || c.Grip == Grip.BackNet;
                var grip = high ? c.Grip : s.D < 2.35 ? (back ? Grip.BackNet : Grip.ForeNet) : c.Grip;
                var spot = SpotFor(b.Hand, b.Side, here.P, grip);
                if (TimeTo(b, spot, PoseOf(grip).Yaw, t - now, 0.14) > t - now) continue;
                var late = c;
                late.T = t;
                late.P = here.P;
                late.Grip = grip;
                late.Spot = spot;
                late.Incoming = Speed(here.V);
                late.Stretch = 0;
                late.Spare = Max(0.06, c.Spare);
                return late;
            }
            return null;
        }

        /// <summary>出手。球路写进 into，已经带上了误差，可能下网、可能出界</summary>
        public static Shot Hit(in Body b, in Contact c, in Request q, Flight into)
        {
            var from = c.P;
            var me = ToLocal(b.Side, from);
            var far = -b.Side;
            var stroke = StrokeFor(q.Intent, from.Y, me.D, c.Leap || c.Cut);
            var defence = q.Defence ?? 0.5;
            var skill = Hands(q.Spread);
            // 正在翻跟头的球（刚滚过网）拍面找不准，手上功夫好的影响小
            // 线和磅数：打得正不正（点得准、人也到位）决定赚还是亏
            var bed = q.Bed;
            var lively = bed != null ? StringRules.Gain(bed, q.Quality * (0.5 + 0.5 * Settled(c)), q.Strength ?? 0.9) : 1;
            var off = bed != null ? Min(1, (1 - q.Quality) * StringRules.Stray(bed)) : 1 - q.Quality;
            var spread = bed != null ? q.Spread * StringRules.Steady(bed) : q.Spread;
            var rough = Trouble(b, c, 1 - off, defence) + (q.Tumbling ? 0.5 - 0.3 * skill : 0);
            // 挡网是借力：拍面对上就行，人再狼狈也能挡得很近。挡得好不好，先看点得准不准，再看反应（来球不快就看手上）
            var calm = c.Incoming > 20 ? defence : Max(defence, skill);
            // 放网靠手：点得准、手上稳，人伸到底也能贴着网过；手生的人一勉强就冒高
            var bad = stroke == Stroke.Block ? Min(rough, 0.9 * off + rough * (0.34 - 0.24 * calm))
                : stroke == Stroke.Net ? Min(rough, off * (0.95 - 0.5 * skill) + rough * (0.42 - 0.3 * skill)) : rough;
            var pace = lively * (bed?.Pace ?? 1);
            var might = Force(b, c, q.Quality, q.Strength ?? 0.9) * pace;
            // 越勉强越往里打：谁都会给自己留余地
            var margin = Edge + Min(0.5, bad * 0.55);
            var wide = Court.HalfSingles - margin;
            // aim 是自己的左右，换到对方的坐标要反过来
            var r = -Max(-1, Min(1, q.Aim)) * wide;
            double d = 0;
            double cap = 60;
            var net = 0.12;
            double? up = null;
            // 压得下去的最近落点
            double least = 0;
            var smash = stroke == Stroke.Smash || stroke == Stroke.JumpSmash;
            switch (stroke)
            {
                case Stroke.Smash:
                case Stroke.JumpSmash:
                {
                    var lift = stroke == Stroke.JumpSmash ? 1 + 0.1 * q.Spring : 1;
                    cap = q.Smash * lift * Power(b) * (0.86 + 0.14 * q.Quality) * (0.72 + 0.28 * Pow(Min(1, Ready(c) / 0.45), 0.7)) * (c.Grip == Grip.BackOver ? b.Backhand ?? 0.5 : 1) * (0.97 + 0.03 * Min(1, (from.Y - 2) / 0.6)) * Lucky(q, Ready(c)) * lively * (bed?.Smash ?? 1);
                    cap = Min(cap, Fastest);
                    // 全力打还能过网的最陡角度：打点越高、离网越近，越陡
                    d = Max(3, Min(5.9, from.Y * me.D / Max(0.3, from.Y - 1.66) - me.D + 0.1));
                    // 人没到球后面，拍面压不下来：球又慢又平
                    d = Min(6.1, d + 1.5 * (1 - Ready(c)));
                    net = 0.05 + 0.08 * (1 - Ready(c));
                    break;
                }
                case Stroke.Kill:
                    // 球只比网高一点就压不下去，得平着往深处扑；硬往近处压反而慢，会被捡起来
                    cap = Min(q.Smash * 0.76, 52) * pace;
                    least = Min(5.5, from.Y * me.D / Max(0.05, from.Y - 1.58) - me.D);
                    d = Max(3.7, least);
                    net = 0.05;
                    break;
                case Stroke.Drive:
                    cap = Min(q.Smash * 0.56, 40) * pace;
                    d = 5.4;
                    net = 0.1;
                    break;
                case Stroke.Push:
                    cap = Min(q.Smash * 0.48, 34) * pace;
                    d = 5.7;
                    net = 0.16;
                    break;
                case Stroke.Clear:
                    // 有余地就打平一点，逼对方快跑；被动就打高，给自己时间。再平也要从对方拍子上面过去：
                    // 真人的头顶球平均在离网 5.2 米打到，从出手算起约 1.15 秒
                    up = 20 + 18 * Min(1, c.Stretch + (1 - b.Legs) * 0.4) + (q.Flat is double f1 ? 8 - 10 * f1 : 0);
                    cap = 84 * might;
                    d = Court.HalfLength - 0.3 - Min(2.2, bad * 1.7);
                    break;
                case Stroke.Lift:
                    // 后场来不及、在身侧打：挑不出又高又远的球，真人是抽平了快冲出去（量过：出手约十八度、每秒五十米上下）
                    up = (me.D < 2.6 ? 42 + 14 * c.Stretch : 35 + 16 * c.Stretch - SideArm(from.Y, me.D) * (17 + 8 * c.Stretch)) + (q.Flat is double f2 ? 8 - 10 * f2 : 0);
                    // 又快又重的球只能借力挑，挑不远
                    cap = 74 * (0.35 + 0.65 * might) * (1 - Min(0.5, Max(0, c.Incoming - 22) * (0.032 - 0.022 * defence)));
                    d = Court.HalfLength - 0.35 - Min(2.2, bad * 1.7);
                    break;
                case Stroke.Drop:
                    cap = 30;
                    d = 2.1;
                    net = 0.1;
                    break;
                case Stroke.Net:
                    d = 0.55 + bad * 0.6;
                    net = 0.045;
                    break;
                case Stroke.Block:
                    cap = 17;
                    d = 0.75 + bad * 0.6;
                    net = 0.07;
                    break;
            }

            // 自己指定了落点：在这种打法打得出来的范围里照着打
            if (q.Target is Spot want && Depth(stroke, out var span))
            {
                r = Max(-wide, Min(wide, want.R));
                d = Max(Max(span.Near, least), Min(span.Far - (stroke == Stroke.Clear || stroke == Stroke.Lift ? Min(1.2, bad) : 0), want.D)) + (stroke == Stroke.Net || stroke == Stroke.Block ? bad * 0.6 : 0);
            }

            // 误差：落点左右、深浅、过网高度
            var s = bad * spread;
            var small = stroke == Stroke.Net || stroke == Stroke.Drop || stroke == Stroke.Block;
            // 点得准、站得好，球落在圈里随便哪一处；点早点晚、伸着够的，还会再偏出去
            var round = 2 * Math.PI * q.Random();
            var astray = Circle(b, spread, small) * Sqrt(q.Random());
            r += astray * Cos(round) + Gauss(q.Random) * (small ? 0.28 : 0.42) * s;
            d += astray * Sin(round) + Gauss(q.Random) * (small ? 0.32 : 0.44) * s;
            // 过网高度：勉强的时候本能地打高一点，但也更飘。低了下网，高了给对方机会
            net += Min(0.34, bad * (small ? 0.26 : smash ? 0.05 : 0.14));
            var over = Gauss(q.Random) * (0.012 + 0.014 * spread + (stroke == Stroke.Net ? 0.09 : 0.13) * s + 0.07 * Weary(b));
            // 滚网：蹭着白带翻过去
            var cord = stroke == Stroke.Net && q.Random() < CordChance(q.Spread, q.Quality, c.Stretch, Weary(b));
            if (cord)
            {
                net = 0;
                over = 0;
                d = Min(d, 0.6);
            }
            d = Max(0.2, d);
            var target = new Spot(r, d);
            var to = ToWorld(far, target);

            Launch shot = default;
            var done = false;
            if (up is double steepest)
            {
                // 球贴着网往下掉时，只能更陡地挑起来才过得去
                var wall = Hypot(to.X - from.X, to.Z - from.Z) * (me.D / (me.D + d));
                // 想推平的，擦着网过去；想打高的，多留一点
                var low = q.Flat ?? 0.5;
                var steep = Atan2(NetHeight(from.X) + 0.34 - 0.2 * low - from.Y, wall) / Deg + 5 - 3 * low;
                var lift = Min(80, Max(steepest, steep) + Gauss(q.Random) * 3 * s);
                if (!Lob(from, to, lift * Deg, cap, into, out shot)) Strongest(from, to, lift * Deg, cap, into, out shot);
                done = true;
            }
            else if (stroke == Stroke.Net)
            {
                // 球贴着网快落地了：勾不到那么近，就勾远一点，先过去再说
                done = Flattest(from, to, into, out shot, 16, net + over, 14, 86)
                    || Flattest(from, ToWorld(far, new Spot(r, d + 0.6)), into, out shot, 16, net + over, 14, 86)
                    || Flattest(from, ToWorld(far, new Spot(r, d + 1.4)), into, out shot, 16, net + over, 14, 86);
            }
            else if (smash)
            {
                Down(from, far, target, Max(cap, 26), net + over, into, out shot);
                done = true;
            }
            else
            {
                // 平抽、推、吊、挡：够不到就落得近一点
                done = Flattest(from, to, into, out shot, cap, net + over);
                for (var x = d; !done && x > 0.8; x -= 0.5) done = Flattest(from, ToWorld(far, new Spot(r, x)), into, out shot, Max(cap, 30), net + over, -45, me.D > 2.3 ? 39 : 80);
            }
            if (!done && !Lob(from, to, 60 * Deg, 60, into, out shot)) Strongest(from, to, 50 * Deg, 60, into, out shot);

            return new Shot { Stroke = stroke, Intent = q.Intent, V = shot.V, Flight = into, Target = target, Cord = cord && (into.Clearance ?? 1) < 0.05 };
        }

        /// <summary>
        /// 往下压：力气够不到想打的地方，就落得近一点；离网太远、力气又小，就擦着网平平地过去。
        /// 杀球再没力气也不会往天上飞
        /// </summary>
        static void Down(in Vec from, int far, in Spot want, double cap, double margin, Flight into, out Launch shot)
        {
            // 杀球是一条往下的直线：先找全力打、刚好擦网的最陡那一条，落点只在它附近挪。再往深处打就得抬拍面，看着像吊球
            var line = ToWorld(far, want);
            double low = -45, high = 9;
            for (var i = 0; i < 9; i++)
            {
                var mid = (low + high) / 2;
                Strongest(from, line, mid * Deg, cap, into, out _);
                if ((into.Clearance ?? -1) >= margin) high = mid;
                else low = mid;
            }
            Strongest(from, line, high * Deg, cap, into, out shot);
            var steep = Abs(into.Land.Z);
            if (steep <= 6.5 && want.D <= steep + 0.05 && high < 3) return;
            var target = new Spot(want.R, Min(6.5, Max(steep, Min(steep + 0.5, want.D))));
            for (var d = target.D; d > 1.5; d -= 0.4)
            {
                // Flattest 最后修球路时会多给百分之二
                if (Flattest(from, ToWorld(far, new Spot(target.R, d)), into, out shot, Min(cap, Fastest / 1.02), margin, -45, 3)) return;
            }
            var to = ToWorld(far, target);
            // 力气有富余就收着打到想打的深度，不够才全力
            for (var e = 0; e <= 9; e++)
            {
                if (!Lob(from, to, e * Deg, cap, into, out shot)) Strongest(from, to, e * Deg, cap, into, out shot);
                if ((into.Clearance ?? -1) >= margin) return;
            }
        }

        /// <summary>力气不够打到底：用全力，能到哪算哪</summary>
        static void Strongest(in Vec from, in Vec to, double elevation, double cap, Flight into, out Launch shot)
        {
            var dx = to.X - from.X;
            var dz = to.Z - from.Z;
            var d = Hypot(dx, dz);
            if (d == 0) d = 1;
            var h = cap * Cos(elevation) / d;
            shot.V = new Vec(dx * h, cap * Sin(elevation), dz * h);
            shot.Speed = cap;
            shot.Elevation = elevation;
            Fly(from, shot.V, into);
        }

        /// <summary>发球：反手小球贴网落在前发球线后面，或者发高远球</summary>
        public static Shot Serve(in Body b, in Vec from, bool high, double aim, double spread, Func<double> random, Flight into, double deep = 0)
        {
            var far = -b.Side;
            // 发到斜对角的发球区：自己站右边，就发到对方的右边
            var box = Sign(b.R);
            var at = ServeSpot(box == 0 ? 1 : box, high, aim, deep);
            var r = at.R + Gauss(random) * 0.1 * spread;
            var d = at.D + Gauss(random) * (high ? 0.16 : 0.06) * spread;
            var target = new Spot(r, d);
            var to = ToWorld(far, target);
            Launch shot;
            var done = high ? Lob(from, to, 45 * Deg, 80, into, out shot) : Flattest(from, to, into, out shot, deep > 0.3 ? 20 : 14, 0.05 + Abs(Gauss(random)) * 0.05 * spread);
            if (!done) Strongest(from, to, 45 * Deg, 30, into, out shot);
            return new Shot { Stroke = high ? Stroke.ServeHigh : Stroke.ServeLow, Intent = high ? Intent.Deep : Intent.Soft, V = shot.V, Flight = into, Target = target };
        }

        /// <summary>多球：教练喂的一个球，想喂到哪就到哪，没有误差</summary>
        public static Shot Toss(in Vec from, in Toss t, Flight into)
        {
            var far = from.Z > 0 ? -1 : 1;
            var to = ToWorld(far, t.Target);
            Launch shot;
            var done = t.Intent == Intent.Deep ? Lob(from, to, (64 - 18 * t.Flat) * Deg, 90, into, out shot)
                : t.Intent == Intent.Soft ? Flattest(from, to, into, out shot, 16, 0.14)
                : Flattest(from, to, into, out shot, t.Speed, 0.06, -45, 6);
            if (!done && !Lob(from, to, 60 * Deg, 60, into, out shot)) Strongest(from, to, 50 * Deg, 60, into, out shot);
            return new Shot { Stroke = t.Intent == Intent.Deep ? Stroke.Lift : t.Intent == Intent.Soft ? Stroke.Net : Stroke.Smash, Intent = t.Intent, V = shot.V, Flight = into, Target = t.Target };
        }
    }
}
