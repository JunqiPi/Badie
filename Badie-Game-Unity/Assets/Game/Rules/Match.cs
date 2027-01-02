// 一场单打：发球、来回、判线、计分。纯逻辑，画面和声音只读它的状态和事件，测试可以不开画面跑几百场。
//
// 玩家（side 1）只管“什么时候挥、想打什么、往哪边”。跑位、侧身、起跳、救球都是身体自己来
//
// 对应网页版的 match.ts。两条规矩：
// - 随机数取的次数和先后要和网页一样，差一次后面全不一样；
// - 每帧不要新的内存：球路、事件、拍子的记录都放在固定的几块地方轮着用。要留到以后的，自己复制一份

using System;
using System.Collections.Generic;
using static Badie.Rules.JsMath;
using static Badie.Rules.PhysicsRules;
using static Badie.Rules.BodyRules;
using static Badie.Rules.StrokesRules;
using static Badie.Rules.MatchRules;

namespace Badie.Rules
{
    public enum Clean { Clean, Good, Rough }

    /// <summary>这一分为什么这样结束：一句话教一点真羽毛球</summary>
    public enum Reason
    {
        Ace, WrongFoot, LongRun, Tired, Smash, JumpSmash, Kill, Drop, Body, Winner,
        IntoNet, Out, Spent, Landing, Whiff, ShortClear, Stretched, Cut, Fooled,
    }

    public struct LoggedShot
    {
        public int Side;
        public Stroke Stroke;
        public Intent Intent;
        public double Aim;
        public Vec From;
        /// <summary>被接到的地方，或者落地的地方</summary>
        public Vec To;
        public int Kmh;
        public double Quality;
        public double Stretch;
        /// <summary>打这一拍前，接球的人腿还剩多少、刚往哪边转过髋（Spin）</summary>
        public double Legs;
        /// <summary>出手的人自己还剩多少体力</summary>
        public double Own;
        public double Spin;
        public double Height;
        /// <summary>接这拍时，跑了多远</summary>
        public double Ran;
        /// <summary>封网截下来的</summary>
        public bool Cut;
        /// <summary>接球的人跑反了</summary>
        public bool Fooled;
    }

    public enum EventKind
    {
        Hit, Swing,
        /// <summary>自己选的站位押对了没有</summary>
        Bet,
        /// <summary>擦网。Side = 谁打的；Cord = 搓出来的滚网，不是碰巧</summary>
        Tape,
        Netted, Bounce, Point, Serve, Over,
    }

    public enum Miss { None, Early, Late }

    /// <summary>发生了什么。哪些格子有用看 Kind</summary>
    public struct GameEvent
    {
        public EventKind Kind;
        /// <summary>Hit、Swing、Tape、Serve：谁；Bounce：谁打的；Point：谁得分；Over：谁赢</summary>
        public int Side;
        public Vec P;

        // Hit。Shot.Flight 是轮着用的，再打五拍就被盖掉
        public Shot Shot;
        public Grip Grip;
        public int Kmh;
        public Clean Clean;
        public double Quality, Stretch;
        public bool Dive, Cut, Held;
        public double? Off;
        /// <summary>杀球时人没站到球后面</summary>
        public bool Late;
        /// <summary>这一拍本来有多难接</summary>
        public double Hard;

        // Swing
        public bool Miss;
        public Miss Why;

        /// <summary>Bet：押对了</summary>
        public bool Right;

        // Tape
        public bool Over, Cord;

        // Bounce
        public bool In;
        public double Near, Speed;

        // Point。Shots 是轮着用的，下下一分开始就被盖掉
        public Reason Reason;
        public List<LoggedShot> Shots;
    }

    public enum WireKind
    {
        Serve,
        /// <summary>打算在球飞到第几秒时接；At 是 null = 够不到</summary>
        Plan,
        /// <summary>挥拍了：T 秒以后、球飞到第 At 秒时碰到</summary>
        Swing,
        Hit, Point, Wish,
    }

    /// <summary>联机时发给对方的话。坐标都是发的人自己的场地坐标，收到的人转 180 度</summary>
    public struct Wire
    {
        public WireKind K;
        /// <summary>Swing</summary>
        public double T;
        /// <summary>Plan、Swing</summary>
        public double? At;
        public bool Leap;

        // Hit
        public Vec P, V;
        public Stroke Stroke;
        public Intent Intent;
        public Spot Target;
        public double Quality, Stretch;
        public bool Dive, Held;
        public double? Off;
        public Feint? Shown;
        /// <summary>Hit：出手的人站在哪（网页那边的消息里叫 at）；Wish：想站哪</summary>
        public Spot Spot;
        /// <summary>擦网、落地的运气</summary>
        public double Seed;
        public bool Cord;
        /// <summary>Hit：刚挥、还没碰到。T 秒以后、球飞到第 At 秒时碰到</summary>
        public bool Ahead;

        // Point
        public bool Mine;
        public Reason Reason;
        /// <summary>发的人几分、收的人几分</summary>
        public int Score, Other;
    }

    public enum Phase { Ready, Rally, Dead, Over }

    /// <summary>出手前晃的那一下：先做出来的方向</summary>
    public struct Feint
    {
        public Intent Intent;
        public double Aim;
    }

    public struct Swing
    {
        /// <summary>真正碰到球的时刻（从对方出手算）</summary>
        public double T;
        public Intent Intent;
        public double Aim;
        public double Quality;
        public bool Held;
        public double Off;
        /// <summary>具体想打到哪（对方的坐标）</summary>
        public Spot? Target;
        /// <summary>高远、挑球打多平</summary>
        public double? Flat;
        public Feint? Shown;
        /// <summary>联机：挥的那一刻就算好这一拍，先告诉对方，把网络的时间抢回来</summary>
        public Prepared Ready;
    }

    /// <summary>已经算好、还没碰到球的一拍</summary>
    public sealed class Prepared
    {
        public Shot Shot;
        public Contact Contact;
        public double Seed;
    }

    /// <summary>被骗了：先往 Spot 动，到 Until 才发现</summary>
    public struct Decoy
    {
        public Spot Spot;
        public double Until;
    }

    /// <summary>电脑接杀：这一拍接得到还是接不到</summary>
    public enum Fate { None, Save, Lost }

    public sealed class Fighter
    {
        public readonly int Side;
        public Body Body;
        public readonly Skill Skill;
        /// <summary>爱打什么球，只有电脑用</summary>
        public readonly Taste Taste;
        public Contact? Contact;
        /// <summary>得扑出去才够得到</summary>
        public bool Dive;
        public Swing? Swing;
        /// <summary>出手后收不回来的时间</summary>
        public double Stuck;
        /// <summary>从对方出手算起，什么时候能起动</summary>
        public double React = 0.17;
        public Intent Last;
        /// <summary>上一拍的球落在自己的哪一边，用来回位</summary>
        public double Shuttle;
        /// <summary>离地高度，起跳用</summary>
        public double Air;
        public double Up;
        /// <summary>正在瞄的球（给动画：架拍、引拍）</summary>
        public bool Hold;
        /// <summary>发球、接发球站的地方</summary>
        public Spot Home = new Spot(0, 3.4);
        /// <summary>自己定的等球位置；null = 按常理站</summary>
        public Spot? Wish;
        public Decoy? Decoy;
        /// <summary>上一拍网前球搓得贴不贴</summary>
        public bool Tight;
        /// <summary>这一拍有多难接，0–1：时机圈收多快、能差多少都看它</summary>
        public double Hard;
        /// <summary>这一拍决定跳起来打：能跳多高（米）。0 = 脚不离地</summary>
        public double Leap;
        /// <summary>上一拍跳起击球，按实际剩余滞空时间和落地缓冲计算下一步</summary>
        public bool Landing;
        /// <summary>接杀有多重，0–1：看 WindowOf</summary>
        public double Heavy;
        /// <summary>拼一把：这一趟脚下比平时快多少倍</summary>
        public double Burst = 1;
        /// <summary>这一拍停顿过了</summary>
        public bool Held;
        /// <summary>被停顿骗过几次：骗多了就不灵了</summary>
        public double Wary;
        /// <summary>选的站位押对（1）、押反（−1）、没押（0）</summary>
        public int Bet;
        /// <summary>跑反了</summary>
        public bool Fooled;
        public Fate Fate;
        /// <summary>封网时能多跳多少去截</summary>
        public double Cut;

        public Fighter(int side, int hand, Skill skill, Taste taste)
        {
            Side = side;
            Skill = skill;
            Taste = taste ?? new Taste();
            Body = NewBody(side, hand, skill.Agility, skill.Stamina);
            Body.Backhand = skill.Backhand;
        }
    }

    /// <summary>杀过来的这一拍</summary>
    public struct Threat
    {
        /// <summary>从离网几米的地方杀的</summary>
        public double From;
        public bool Jump;
        /// <summary>跳杀的本事，0–1。顶尖是 1</summary>
        public double Spring;
        /// <summary>0–1，0.9 以上就是完美杀球</summary>
        public double Quality;
        /// <summary>出手速度，米/秒</summary>
        public double Speed;
        /// <summary>球从接球的人身边多远过去，米</summary>
        public double Wide;
        public double Defence;
        /// <summary>接球的人离该站的地方多远，米</summary>
        public double Away;
        public double Legs;
        public bool Fooled;
        /// <summary>网前扑球、封网截杀</summary>
        public bool Close;
        /// <summary>杀的人站到球后面没有，1 = 站好了。没到位的杀球没有威胁</summary>
        public double Ready;
    }

    /// <summary>打正要在多少秒以内</summary>
    public struct Window
    {
        public double Clean, Good, Early, Late;
    }

    public sealed class Options
    {
        /// <summary>不写就随便来一串，每场都不一样</summary>
        public Func<double> Random;
        /// <summary>两边都由电脑打（没开始玩时的背景）</summary>
        public Rival Demo;
        public int Target = MatchRules.Target;
        /// <summary>不写就是名单上的第一位</summary>
        public Skill Human;
        public int Hand = 1;
        /// <summary>对面是真人：每个人只算自己这边，结果发给对方。First = 我先发球</summary>
        public bool Online, First;
    }

    /// <summary>新手关里教练打的一拍</summary>
    public struct Feed
    {
        public Intent Intent;
        public double Aim;
        /// <summary>想落到哪（接球的人的坐标）；不写就照平常的打</summary>
        public Spot? Target;
        /// <summary>发球：−1 近、0 平常、1 深</summary>
        public double Deep;
    }

    /// <summary>多球：教练手里的下一个球</summary>
    public struct Toss
    {
        /// <summary>Deep 往后场挑，Soft 放网前，Attack 杀过来</summary>
        public Intent Intent;
        public Spot Target;
        /// <summary>挑多平：0 又高又慢，1 又平又快</summary>
        public double Flat;
        /// <summary>杀多快，米/秒</summary>
        public double Speed;
        /// <summary>对面打完以后隔几秒出手</summary>
        public double Gap;
    }

    /// <summary>飞着没人管的、落在地上的球：多球的时候一地都是</summary>
    public struct Loose
    {
        public Vec P, V;
        /// <summary>还在飞；null = 落地了</summary>
        public Flight Flight;
        public double From;
        public int Side;
        /// <summary>打在网上掉下来的</summary>
        public bool Netted;
    }

    /// <summary>教练：不算分，球照单子喂到你手里（新手关 Course.cs，训练 Drills.cs）</summary>
    public interface ICoach
    {
        /// <summary>这一球谁发</summary>
        int Serves { get; }
        /// <summary>at：教练要在哪碰球；发球是 null。不给 = 这个球不接</summary>
        Feed? Feed(Vec? at);
        /// <summary>多球：站在 Stand 一个接一个地喂，不等上一个落地</summary>
        bool Multi { get; }
        /// <summary>多球的下一个。不给 = 喂完了</summary>
        Toss? Toss();
        Spot Stand { get; }
        /// <summary>两球之间缓多少力气</summary>
        double Rest { get; }
        /// <summary>照常计分（第一次打开打的那一分）。练习不计</summary>
        bool Counts { get; }
    }

    /// <summary>三种打法各会打出什么球</summary>
    public struct Choices
    {
        public Stroke Deep, Attack, Soft;
        public Stroke Of(Intent intent) => intent == Intent.Deep ? Deep : intent == Intent.Attack ? Attack : Soft;
    }

    /// <summary>正在发球：拍子已经动了，At 那一刻碰到球</summary>
    public struct Serving
    {
        public bool High;
        public double Aim, Quality, At, Deep;
    }

    /// <summary>给个种子就出同一串数。网页版的测试用的也是这一串</summary>
    public sealed class Seeded
    {
        uint s;
        public readonly Func<double> Next;

        public Seeded(uint seed)
        {
            s = seed;
            Next = Roll;
        }

        double Roll()
        {
            s = unchecked(s * 1664525u + 1013904223u);
            return s / 4294967296.0;
        }
    }

    public static class MatchRules
    {
        /// <summary>
        /// 挥拍时机：比最佳时刻早 / 晚多少秒。
        /// hard（0–1）= 这一拍有多难接：越难，能差的越少。
        /// heavy（0–1）= 接杀有多重：杀过来的球不能提前乱划，早了晚了都碰不到。对方杀得越好越窄，自己反应越快、押对了边越宽
        /// </summary>
        public static Window WindowOf(double hard, double heavy = 0, Bed bed = null)
        {
            // 高磅的甜区小：点得差一点就不算打准；够不够得着和线没关系。重杀本来就只有一瞬间，再缩就没法接了
            var wide = bed != null ? 1 + (bed.Wide - 1) * (1 - 0.8 * heavy) : 1;
            return new Window
            {
                Clean = Mix(0.065 - 0.021 * hard, 0.018, heavy) * wide,
                Good = Mix(0.142 - 0.053 * hard, 0.03, heavy) * wide,
                Early = Mix(0.5 - 0.236 * hard, 0.045, heavy),
                Late = Mix(0.295 - 0.195 * hard, 0.04, heavy),
            };
        }
        static double Mix(double a, double b, double heavy) => a * Pow(b / a, heavy);

        /// <summary>从对方出手到自己起动，秒。会接杀的人看对方架拍就准备好了；杀过来的球只有零点三四秒，谁都得提前半拍</summary>
        public static double ReactTo(Skill s, bool smash) => s.Reaction * (smash ? 0.84 - 0.3 * s.Defence : 1);

        public const int Target = 11;
        /// <summary>领先两分才算赢，最多打到这么多（21 分制封顶 30）</summary>
        internal static int CapOf(int target) => target >= 21 ? 30 : target >= 11 ? 15 : target + 2;

        /// <summary>没选球员时，玩家就是名单上的第一位</summary>
        public static readonly Skill Human = RosterRules.HumanSkill(RosterRules.Roster[0].Ratings);

        static readonly double[] KillFrom = { 2.6, 3.6, 4.3, 4.8, 5.4, 7 }, KillOdds = { 0.82, 0.62, 0.52, 0.26, 0.16, 0.12 };

        /// <summary>
        /// 杀死的把握。中场七成、中后场三四成、底线要跳起来杀才有四成；
        /// 时机打得完美、打在边上，把握大；打在身上、离得近，对方就接得到
        /// </summary>
        public static double KillChance(in Threat o)
        {
            var k = 0;
            while (k < KillFrom.Length - 2 && o.From > KillFrom[k + 1]) k++;
            var p = KillOdds[k] + (KillOdds[k + 1] - KillOdds[k]) * Clamp((o.From - KillFrom[k]) / (KillFrom[k + 1] - KillFrom[k]), 0, 1);
            if (o.Close) p = 0.86;
            else
            {
                // 跳不高的人，跳了和没跳一样
                var flat = -0.22 * Clamp((o.From - 4.9) / 0.7, 0, 1);
                p += flat + (o.Jump ? (0.05 + 0.08 * Clamp((o.From - 4.6) / 0.8, 0, 1) - flat) * o.Spring : 0);
            }
            p += o.Quality > 0.9 ? 0.14 : o.Quality > 0.6 ? 0 : -0.22;
            p += o.Wide < 0.45 ? -0.26 : o.Wide < 0.9 ? -0.08 : o.Wide < 1.6 ? 0.03 : 0.08;
            // 杀得多快、接的人反应多快，差别很大：球馆里的杀球顶尖球员随手就挡回去，反过来就看不清
            p += Clamp((o.Speed - 97) / 29, o.Close ? 0 : -1, 1) * 0.14;
            if (!o.Close) p -= 0.24 * (1 - o.Ready);
            p += (0.6 - o.Defence) * 0.34 + 0.16 * Clamp((o.Away - 0.7) / 1.5, 0, 1) + 0.12 * (1 - o.Legs) + (o.Fooled ? 0.16 : 0);
            return Clamp(p, 0.03, 0.96);
        }

        public static double PoseYaw(in Contact c) => PoseOf(c.Grip).Yaw;

        /// <summary>时机 → 击球质量</summary>
        public static double Timing(double off, double hard = 0, double heavy = 0, Bed bed = null)
        {
            var w = WindowOf(hard, heavy, bed);
            var early = off < 0;
            var a = Abs(off);
            if (a <= w.Clean) return 1;
            if (a <= w.Good) return 1 - 0.3 * (a - w.Clean) / (w.Good - w.Clean);
            var end = early ? w.Early : w.Late;
            return Max(0.12, 0.7 - 0.58 * (a - w.Good) / Max(0.01, end - w.Good));
        }

        internal static bool IsSmash(Stroke s) => s == Stroke.Smash || s == Stroke.JumpSmash;

        static readonly string[] ReasonKeys =
        {
            "ace", "wrong-foot", "long-run", "tired", "smash", "jump-smash", "kill", "drop", "body", "winner",
            "into-net", "out", "spent", "landing", "whiff", "short-clear", "stretched", "cut", "fooled",
        };
        /// <summary>网页版里的名字：联机的消息用</summary>
        public static string Key(this Reason r) => ReasonKeys[(int)r];

        /// <summary>赢或输的那一句</summary>
        internal static Reason Why(List<LoggedShot> shots, int to, bool good, bool netted, Fighter me, Fighter foe)
        {
            if (shots.Count == 0) return Reason.Winner;
            var last = shots[shots.Count - 1];
            var paired = shots.Count > 1;
            var before = paired ? shots[shots.Count - 2] : default;
            if (netted) return last.Stretch > 0.35 ? Reason.Stretched : Reason.IntoNet;
            if (!good) return last.Stretch > 0.35 ? Reason.Stretched : last.Own < 0.35 ? Reason.Spent : Reason.Out;
            var loser = to == 1 ? foe : me;
            if (!paired) return Reason.Ace;
            if (before.Stroke == Stroke.JumpSmash && loser.Landing && loser.Contact == null && Abs(last.To.Z) < 3) return Reason.Landing;
            if (to != 1 && loser.Contact != null && !IsSmash(last.Stroke) && last.Stroke != Stroke.Kill) return Reason.Whiff;
            // 赢的人的上一拍
            var twice = false;
            LoggedShot prior = default;
            for (int i = shots.Count - 1, n = 0; i >= 0; i--)
            {
                if (shots[i].Side != to || ++n < 2) continue;
                twice = true;
                prior = shots[i];
                break;
            }
            if (last.Cut) return Reason.Cut;
            if (last.Stroke == Stroke.Kill) return Reason.Kill;
            if (last.Stroke == Stroke.JumpSmash) return Reason.JumpSmash;
            if (last.Fooled) return Reason.Fooled;
            if (last.Stroke == Stroke.Smash) return (before.Stroke == Stroke.Clear || before.Stroke == Stroke.Lift) && Abs(last.From.Z) < 4.9 ? Reason.ShortClear : Reason.Smash;
            if (twice && Abs(prior.To.X - last.To.X) < 1.1 && Abs(prior.To.Z - last.To.Z) < 1.8) return Reason.WrongFoot;
            if (last.Legs < 0.45) return Reason.Tired;
            if (last.Spin > 0.45) return Reason.WrongFoot;
            if (twice && Hypot(prior.To.X - last.To.X, prior.To.Z - last.To.Z) > 4.4) return Reason.LongRun;
            if (last.Stroke == Stroke.Drop || last.Stroke == Stroke.Net || last.Stroke == Stroke.Block) return Reason.Drop;
            if (Abs(last.To.X) < 0.7 && last.Intent == Intent.Attack) return Reason.Body;
            return Reason.Winner;
        }
    }

    public sealed class Match
    {
        /// <summary>手指划出去到拍子碰到球的那一点时间</summary>
        const double SwingTime = 0.05;
        /// <summary>最后一搏也得先从地上起来：该趴多久，最多省掉一半</summary>
        const double Rise = 0.5;
        /// <summary>启动步：还没看出球往哪去，身上的速度每秒收掉多少</summary>
        const double Hop = 4;
        /// <summary>发球：从动拍到碰到球</summary>
        const double ServeSwing = 0.22;
        /// <summary>大跨步比平常的弓步多够到多远（米）。比这还远的才要鱼跃</summary>
        const double Stride = 0.75;
        static readonly Func<double> AlwaysOne = () => 1;

        public Phase Phase = Phase.Ready;
        public double Clock;
        int mine, theirs;
        public int Server = 1;
        public readonly Fighter Me, Foe;
        public Flight Flight;
        /// <summary>这一拍什么时候出手的</summary>
        public double HitAt;
        public int Hitter = 1;
        public List<LoggedShot> Shots = new List<LoggedShot>(128);
        List<LoggedShot> spareShots = new List<LoggedShot>(128);
        List<GameEvent> events = new List<GameEvent>(16), spareEvents = new List<GameEvent>(16);
        /// <summary>球现在的位置和速度</summary>
        public Vec ShuttleP, ShuttleV;
        /// <summary>发球前 / 一分之后等多久</summary>
        public double Wait;
        public readonly Rival Rival;
        public readonly Rival Demo;
        public readonly int Target;
        /// <summary>连着打正了几拍</summary>
        public int Streak;
        /// <summary>你最近爱往哪打（对手的记性）</summary>
        public double HabitDeep, HabitSoft, HabitRight;
        readonly Func<double> random;
        bool taped;
        Spot myStart = new Spot(0, 3.4), foeStart = new Spot(0, 3.4);
        double lastPress = -9;
        /// <summary>上一次划得太早是什么时候：拍子挥空了要收回来才能再挥</summary>
        double wasted = -9;
        bool settled;
        /// <summary>这一拍是搓出来的滚网</summary>
        bool cord;
        /// <summary>球刚滚过网，还在翻跟头</summary>
        public bool Tumbling;
        /// <summary>对面是真人</summary>
        public readonly bool Online;
        /// <summary>新手关：对面是教练</summary>
        public ICoach Coach;
        /// <summary>多球：上一个还没落地的，和落了一地的</summary>
        public readonly List<Loose> Loose = new List<Loose>(16);
        /// <summary>多球：手上这个球已经落地了，等教练喂下一个</summary>
        bool down;
        Toss? loaded;
        /// <summary>还没发出去的话。发完要清空</summary>
        public readonly List<Wire> Wires = new List<Wire>(16);
        /// <summary>一来一回的网络时间，秒：藏在自己的球飞过去的那段里</summary>
        public double Lag = 0.08;
        /// <summary>擦网、翻网的运气两边得一样：打球的人定种子</summary>
        double luck = 1;

        /// <summary>球路轮着用这几块：正在飞的、事件里还有人在看的，不会马上被盖掉</summary>
        readonly Flight[] flights = { new Flight(), new Flight(), new Flight(), new Flight(), new Flight(), new Flight(), new Flight(), new Flight(), new Flight(), new Flight() };
        int turn;
        /// <summary>电脑想象一拍用的</summary>
        readonly Flight dream = new Flight();

        public Match(Rival rival, Options options = null)
        {
            options = options ?? new Options();
            Rival = rival;
            Demo = options.Demo;
            random = options.Random ?? new Seeded((uint)Environment.TickCount).Next;
            Target = options.Target;
            Me = Demo != null ? new Fighter(1, Demo.Hand, Demo.Skill, Demo.Taste) : new Fighter(1, options.Hand, options.Human ?? Human, null);
            Foe = new Fighter(-1, rival.Hand, rival.Skill, rival.Taste);
            Online = options.Online;
            if (options.Online && !options.First) Server = -1;
            SetUp();
        }

        /// <summary>换成训练：教练先站好，从他开始</summary>
        public void Train(ICoach coach)
        {
            Coach = coach;
            Server = -1;
            SetUp();
        }
        public bool Multi => Coach != null && Coach.Multi;

        public Fighter Who(int side) => side == 1 ? Me : Foe;
        public int Score(int side) => side == 1 ? mine : theirs;

        bool Auto(int side) => (side == -1 && !Online) || Demo != null;

        Flight NextFlight()
        {
            turn = (turn + 1) % flights.Length;
            return flights[turn];
        }

        /// <summary>从对方出手算起过了多久</summary>
        public double Since => Clock - HitAt;

        /// <summary>轮到你打的这一拍，离最佳时刻还有几秒（负的 = 已经过了）；不该你打就是 null</summary>
        public double? Due => Phase != Phase.Rally || Hitter == 1 || Me.Contact == null || Me.Swing != null ? (double?)null : Me.Contact.Value.T - Since;

        // ———— 发球

        /// <summary>这一分该站哪：发球方得分是双数站右半场，接发球的人在斜对角的发球区里</summary>
        public Spot StandFor(int side)
        {
            if (Multi) return side == 1 ? new Spot(0, 3.6) : Coach.Stand;
            var right = Score(Server) % 2 == 0 ? 1 : -1;
            return side == Server ? new Spot(right * 0.95, 2.9) : new Spot(right * 1.2, 3.6);
        }

        void SetUp()
        {
            Phase = Phase.Ready;
            Flight = null;
            // 上一分的记录可能还有人在看：换另一块写
            var old = Shots;
            Shots = spareShots;
            spareShots = old;
            Shots.Clear();
            taped = false;
            settled = false;
            cord = Tumbling = false;
            for (var i = 0; i < 2; i++)
            {
                var f = i == 0 ? Me : Foe;
                f.Contact = null;
                f.Swing = null;
                f.Dive = false;
                f.Stuck = 0;
                f.Last = Intent.None;
                f.Hold = false;
                f.Shuttle = 0;
                f.Wish = null;
                f.Decoy = null;
                f.Tight = false;
                f.Hard = f.Heavy = f.Cut = f.Leap = 0;
                f.Bet = 0;
                f.Landing = false;
                f.Burst = 1;
                f.Held = f.Fooled = false;
                f.Fate = Fate.None;
                f.Wary *= 0.6;
                f.Body.Agility = f.Skill.Agility;
                f.Home = StandFor(f.Side);
                // 分与分之间像转播一样切镜头：直接在发球位置站好
                f.Body.R = f.Home.R;
                f.Body.D = f.Home.D;
                f.Body.Vr = 0;
                f.Body.Vd = 0;
                f.Body.Yaw = 0;
            }
            Hitter = Server;
            Serving = null;
            Wait = Auto(Server) ? 1.1 : 0.35;
            verdict = null;
            ShuttleP = ServeFrom();
            ShuttleV = default;
            events.Add(new GameEvent { Kind = EventKind.Serve, Side = Server });
        }

        public Serving? Serving;

        Vec ServeFrom()
        {
            ref var b = ref Who(Server).Body;
            return ToWorld(Server, new Spot(b.R - b.Hand * 0.06, b.D - 0.56), 1.04);
        }

        void LaunchServe(bool high, double aim, double quality, double deep = 0)
        {
            var f = Who(Server);
            var p = ServeFrom();
            var shot = Serve(f.Body, p, high, aim, f.Skill.Spread * (1.7 - quality), random, NextFlight(), deep);
            Fire(f, shot, p, quality, 0, false, false, null, null);
        }

        // ———— 玩家的输入

        /// <summary>手指按下 / 抬起：早早架好拍子、等一下再打，对手会被骗住</summary>
        public void Hold(bool on)
        {
            Me.Hold = on;
            shown = null;
            if (on) faked = null;
        }

        struct Seen
        {
            public Feint Feint;
            public double At;
        }

        /// <summary>正在瞄哪：对手看得见你拍子朝哪边。最后一刻改主意，就是假动作</summary>
        Seen? shown;
        Seen? faked;
        public void Show(Intent intent, double aim)
        {
            // 记的是“晃”的那个方向：停住超过 0.18 秒才算做出来给人看了
            if (shown is Seen s)
            {
                if (s.Feint.Intent == intent && !(Abs(s.Feint.Aim - aim) > 0.5)) return;
                if (Clock - s.At > 0.18) faked = new Seen { Feint = s.Feint, At = Clock };
            }
            shown = new Seen { Feint = new Feint { Intent = intent, Aim = aim }, At = Clock };
        }

        /// <summary>自己定回位点（自己的坐标）；null = 交回给身体按常理站</summary>
        public void Place(Spot? spot)
        {
            Me.Wish = spot is Spot s ? new Spot(Clamp(s.R, -2, 2), Clamp(s.D, 1.5, 5.6)) : (Spot?)null;
            if (Online && Me.Wish is Spot wish && Clock - wishAt > 0.15)
            {
                wishAt = Clock;
                Wires.Add(new Wire { K = WireKind.Wish, Spot = wish });
            }
        }

        /// <summary>教学把球停在面前等你：什么时候按都算正好。不然重杀的窗口比停住的那一刻还窄，怎么按都是“太早”，时间又不走，就卡死了</summary>
        public bool Patient;

        /// <summary>挥拍。ago：手指其实是多久以前动的（轻点要等抬手才认得出来，补回这段）。返回有没有用上</summary>
        public bool Press(Intent intent, double aim, bool held = false, double ago = 0, Spot? target = null, double? flat = null, double deep = 0)
        {
            if (Demo != null) return false;
            if (Phase == Phase.Ready)
            {
                if (Server != 1 || Wait > 0.3 || Serving != null) return false;
                Serving = new Serving { High = intent != Intent.Soft, Aim = aim, Deep = deep, Quality = 0.95, At = Clock + Max(0, Wait) + ServeSwing };
                if (Online) Wires.Add(new Wire { K = WireKind.Serve });
                return true;
            }
            var f = Me;
            if (Phase != Phase.Rally || Hitter == 1 || f.Swing != null || (!Patient && Clock - wasted < 0.24)) return false;
            var again = Clock - lastPress < 0.4;
            if (!(f.Contact is Contact c))
            {
                if (!again && Since > 0.3) events.Add(new GameEvent { Kind = EventKind.Swing, Side = 1, Miss = true });
                lastPress = Clock;
                return false;
            }
            var off = Patient ? 0 : Since - ago - c.T + SwingTime * 0.4;
            var w = WindowOf(f.Hard, f.Heavy);
            // 拍子够得着的就身前那一小截：球越快，早晚能差的时间越短。不然杀球晚三十毫秒，就成了在身后两米碰到球
            var slip = 0.3 / Max(1, c.Incoming);
            if (off < -w.Early || off > w.Late)
            {
                // 太早、太晚都说一声
                if (!again && off > -0.7) events.Add(new GameEvent { Kind = EventKind.Swing, Side = 1, Miss = off > 0, Why = off < 0 ? Miss.Early : Miss.Late });
                if (off > 0) lastPress = Clock;
                else if (f.Heavy > 0.2 && off > -0.5) wasted = Clock;
                return false;
            }
            var swing = new Swing
            {
                Intent = intent, Aim = aim, Off = off, Held = f.Held || (held && c.Spare > 0.05), Quality = Timing(off, f.Hard, f.Heavy, f.Skill.Bed) * (f.Dive ? 0.62 : 1),
                T = Max(Since + 0.02, Clamp(Since + SwingTime, c.T - Min(0.05, slip), c.T + Min(w.Late, slip))), Target = target, Flat = flat,
            };
            if (faked is Seen fake && Clock - fake.At < 0.3) swing.Shown = fake.Feint;
            else if (f.Held && Abs(tell - aim) > 0.5) swing.Shown = new Feint { Intent = intent, Aim = tell };
            faked = null;
            events.Add(new GameEvent { Kind = EventKind.Swing, Side = 1, Miss = false });
            // 球已经下网了，这一下只是挥给自己看的
            if (Online && !settled) Ahead(f, ref swing);
            f.Swing = swing;
            return true;
        }

        /// <summary>现在起跳还来得及吗：来的是高球、人到得了、腿上有劲</summary>
        public bool CanJump
        {
            get
            {
                var f = Me;
                if (Demo != null || Phase != Phase.Rally || Hitter != -1 || !(f.Contact is Contact c) || f.Swing != null || f.Leap != 0 || f.Held || f.Dive || f.Burst > 1 || c.Cut || f.Body.Legs <= 0.3) return false;
                if (!RatingsRules.CanLeap(f.Skill) || c.T - Since < 0.36 || c.P.Y < 2.05) return false;
                if (highAt != HitAt)
                {
                    highAt = HitAt;
                    highYes = Aloft(f) != null;
                }
                return highYes;
            }
        }
        double highAt = -1;
        bool highYes;

        /// <summary>决定跳起来打：击球点更高、更早。落地要时间，跳得好的人落地也快</summary>
        public bool Jump()
        {
            var f = Me;
            if (!CanJump || !(Aloft(f) is Contact c)) return false;
            f.Leap = Max(0.12, f.Skill.Jump);
            f.Contact = c;
            if (Online) Wires.Add(new Wire { K = WireKind.Plan, At = c.T, Leap = true });
            return true;
        }

        /// <summary>跳起来在哪打得到；够不着、来不及就是 null</summary>
        Contact? Aloft(Fighter f)
        {
            if (Flight == null) return null;
            var wait = Max(Max(0, f.React - Since), f.Stuck);
            for (var i = 0; i < 3; i++)
            {
                var eager = i == 0 ? f.Skill.Eager : i == 1 ? 1 : 1.6;
                if (Plan(f.Body, Flight, Since, wait, eager, Max(0.12, f.Skill.Jump)) is Contact c && Airborne(c.P.Y) && ToLocal(f.Side, c.P).D > 2.3 && c.T - Since > 0.3)
                {
                    c.Leap = true;
                    return c;
                }
            }
            return null;
        }

        /// <summary>停顿：架住拍子，晚一点再打。对手会被钉在原地；停的时候换个方向，他就往反的那边跑。没有余地就停不了</summary>
        public bool Pause(double aim = 0)
        {
            var f = Me;
            if (!CanPause || !(f.Contact is Contact c)) return false;
            if (!(Linger(f.Body, Flight, Since, c) is Contact late)) return false;
            f.Contact = late;
            f.Held = f.Hold = true;
            shown = faked = null;
            tell = aim;
            if (Online) Wires.Add(new Wire { K = WireKind.Plan, At = late.T });
            return true;
        }
        /// <summary>停顿的那一刻，拍子朝着哪边</summary>
        double tell;
        public bool CanPause
        {
            get
            {
                var f = Me;
                return Phase == Phase.Rally && Hitter == -1 && f.Contact is Contact c && f.Swing == null && !f.Held && f.Leap == 0 && !f.Dive && !c.Cut && c.Spare > 0.03 && c.T - Since > 0.03;
            }
        }

        /// <summary>真的停得住：架着拍子等一下，球还在够得到的地方</summary>
        public bool Lingers => CanPause && Linger(Me.Body, Flight, Since, Me.Contact.Value) != null;

        /// <summary>现在三种打法各会打出什么球；不该你打就是 null</summary>
        public Choices? Choices
        {
            get
            {
                if (Demo != null) return null;
                if (Phase == Phase.Ready) return Server == 1 && Serving == null && Wait <= 0.3 ? new Choices { Deep = Stroke.ServeHigh, Attack = Stroke.ServeHigh, Soft = Stroke.ServeLow } : (Choices?)null;
                var f = Me;
                if (Phase != Phase.Rally || Hitter == 1 || !(f.Contact is Contact c) || f.Swing != null) return null;
                var d = ToLocal(1, c.P).D;
                return new Choices { Deep = StrokeFor(Intent.Deep, c.P.Y, d), Attack = StrokeFor(Intent.Attack, c.P.Y, d, c.Leap || c.Cut), Soft = StrokeFor(Intent.Soft, c.P.Y, d) };
            }
        }

        /// <summary>连着打正的火候，0–3：杀球重一点点</summary>
        public int Hot => Math.Min(3, Streak / 3);

        // ———— 时间往前走

        double wishAt = -9;
        /// <summary>对方说这一分结束了（等球在这边也落地再算）</summary>
        Wire? verdict;

        /// <summary>对方那边发来的</summary>
        public void Receive(in Wire w)
        {
            var f = Foe;
            switch (w.K)
            {
                case WireKind.Wish:
                    f.Wish = w.Spot;
                    break;
                case WireKind.Swing:
                {
                    if (Phase != Phase.Rally || Hitter != 1) return;
                    var at = w.At ?? 0;
                    meet = true;
                    meetAt = at;
                    meetLeft = Max(0.01, w.T);
                    if (f.Contact != null) f.Swing = new Swing { Intent = Intent.Soft, Aim = 0, Quality = 1, Held = false, Off = 0, T = at };
                    break;
                }
                case WireKind.Plan:
                    if (Phase == Phase.Rally && Hitter == 1)
                    {
                        // 够不着了：一直飞到落地
                        expect = w.At ?? Flight.End;
                        if (w.Leap && Aloft(f) is Contact c)
                        {
                            f.Leap = Max(0.12, f.Skill.Jump);
                            f.Contact = c;
                        }
                    }
                    break;
                case WireKind.Serve:
                    // 对方已经看完上一分了
                    if (Phase == Phase.Dead && !Done) Next();
                    if (Phase == Phase.Ready && Server == -1) Serving = new Serving { High = false, Aim = 0, Quality = 1, At = Clock + ServeSwing };
                    break;
                case WireKind.Hit:
                {
                    if (Phase == Phase.Dead && !Done) Next();
                    if (Phase == Phase.Over || (Phase == Phase.Rally && (Hitter == -1 || settled))) return;
                    if (!w.Ahead || Phase != Phase.Rally)
                    {
                        Struck(w);
                        return;
                    }
                    // 他刚挥，拍子还没碰到球：把球带到那一点，正好在那一刻打出来。网络慢的把赶路的时间扣掉，但不让球突然窜一下
                    var there = w.At ?? 0;
                    meet = true;
                    meetAt = there;
                    meetLeft = Max(Max(0.03, w.T - Lag / 2), (there - Since) / 1.3);
                    coming = w;
                    if (f.Contact != null) f.Swing = new Swing { Intent = w.Intent, Aim = 0, Quality = 1, Held = false, Off = 0, T = there };
                    break;
                }
                case WireKind.Point:
                    verdict = w;
                    // 球在这边还没落地：看着它落完再算
                    if (Phase != Phase.Rally) Settle();
                    break;
            }
        }

        /// <summary>对方先发过来、还没到时候的那一拍</summary>
        Wire? coming;
        /// <summary>对方这一拍打出来了</summary>
        void Struck(in Wire w)
        {
            // 对方的坐标转 180 度
            var p = new Vec(-w.P.X, w.P.Y, -w.P.Z);
            var v = new Vec(-w.V.X, w.V.Y, -w.V.Z);
            Foe.Body.R = w.Spot.R;
            Foe.Body.D = w.Spot.D;
            Serving = null;
            luck = w.Seed;
            var shot = new Shot { Stroke = w.Stroke, Intent = w.Intent, Target = w.Target, V = v, Flight = Fly(p, v, NextFlight()), Cord = w.Cord };
            Fire(Foe, shot, p, w.Quality, w.Stretch, w.Dive, w.Held, w.Off, w.Shown);
        }

        /// <summary>对方说球飞到第几秒时接</summary>
        double? expect;
        /// <summary>对方已经挥拍了：球飞到第 meetAt 秒时碰到，还有 meetLeft 秒</summary>
        bool meet;
        double meetAt, meetLeft;

        /// <summary>照对方说的记分</summary>
        void Settle()
        {
            if (!(verdict is Wire w) || Phase == Phase.Dead || Phase == Phase.Over) return;
            verdict = null;
            Point(w.Mine ? -1 : 1, false, w.Reason);
            mine = w.Other;
            theirs = w.Score;
        }

        double tempo = 1;
        /// <summary>这一拍飞过去，已经比原速多花了几秒</summary>
        double spent;
        /// <summary>已经告诉对方这一拍没了</summary>
        bool gave;
        /// <summary>联机时球飞过去：开头这一段照原速</summary>
        const double Hold0 = 0.15;

        /// <summary>
        /// 球往真人对手那边飞：把网络来回的时间补上。出手那一下照原来的速度（杀球还是那么快），
        /// 之后越飞越慢，像球自己被空气拖住；到了该打的时候还没消息也不急刹，接着慢下去
        /// </summary>
        double Glide(double real)
        {
            var f = Flight;
            if (!Online || Phase != Phase.Rally || Hitter != 1 || f == null || settled) return tempo = 1;
            if (verdict != null) return tempo = Min(1.15, tempo + real * 8);
            // 对方已经挥了：两边的球在同一刻飞到同一点
            if (meet) return tempo = meetLeft > 0.004 ? Clamp((meetAt - Since) / meetLeft, 0.05, 2.5) : 0.05;
            var t = Max(0.2, expect ?? (Foe.Contact is Contact c ? c.T : f.End));
            var x = Clamp((Since / t - Hold0) / (1 - Hold0), 0, 1);
            if (x >= 1) return tempo = Max(0.1, tempo * Exp(-real * 7));
            // 还差多少秒没补：已经慢下来的算在里面
            var owed = Max(0, Lag - spent);
            var drag = Min(6, 2 * owed / (t * (1 - Hold0) * (1 - x * x)));
            var want = 1 / (1 + drag * x);
            return tempo += (want - tempo) * Min(1, real * 30);
        }

        /// <summary>联机断过线：照这个比分、这个人发球，从头开始这一分</summary>
        public void Restore(int me, int foe, int server)
        {
            (mine, theirs, Server) = (me, foe, server);
            verdict = coming = null;
            meet = false;
            expect = null;
            Serving = null;
            Wires.Clear();
            tempo = 1;
            spent = 0;
            gave = false;
            foreach (var f in new[] { Me, Foe })
            {
                f.Leap = f.Air = 0;
                f.Hold = f.Held = false;
            }
            SetUp();
            // 断线之前这一局已经打完了
            if (Done)
            {
                Phase = Phase.Dead;
                Wait = 0.4;
            }
            else Wait = Max(Wait, 1.6);
        }

        /// <summary>打到网上、落地弹起来的运气</summary>
        double Roll()
        {
            if (!Online) return random();
            var next = unchecked((uint)((int)(long)luck * 48271)) % 2147483647u;
            luck = next == 0 ? 1 : next;
            return luck / 2147483647;
        }

        public void Step(double real)
        {
            var dt = real * Glide(real);
            spent += real - dt;
            Clock += dt;
            if (meet) meetLeft -= real;
            if (coming is Wire early && (!meet || meetLeft <= 0))
            {
                Struck(early);
                return;
            }
            if (Phase == Phase.Over)
            {
                Drift(dt);
                return;
            }
            if (Phase == Phase.Ready)
            {
                var there = Walk(dt);
                Wait = there ? Wait - dt : Max(Wait, 0.2);
                ShuttleP = ServeFrom();
                if (Multi)
                {
                    if (Wait > 0) return;
                    Phase = Phase.Rally;
                    Flight = Fly(ShuttleP, default, NextFlight());
                    Hitter = 1;
                    HitAt = Clock;
                    down = taped = true;
                    Load(0.5);
                    return;
                }
                if (Online && Server == -1)
                {
                    // 等对方的球发过来
                    if (Serving is Serving coming && Clock > coming.At + 1.5) Serving = null;
                    return;
                }
                if (Wait <= 0 && Auto(Server) && Serving == null)
                {
                    var server = Who(Server);
                    var ask = Coach?.Feed(null);
                    // 练完了，不发了
                    if (Coach != null && ask == null) return;
                    var high = random() < (server.Skill.Sense > 0.5 ? 0.3 : 0.72);
                    if (ask is Feed feed)
                    {
                        Serving = new Serving { High = feed.Intent != Intent.Soft, Aim = feed.Aim, Deep = feed.Deep, Quality = 1, At = Clock + ServeSwing };
                        return;
                    }
                    var aim = random() * 2 - 1;
                    Serving = new Serving { High = high, Aim = aim, Quality = Clamp(server.Skill.Touch + 0.1, 0, 1), At = Clock + ServeSwing };
                }
                if (Serving is Serving s && Clock >= s.At)
                {
                    Serving = null;
                    LaunchServe(s.High, s.Aim, s.Quality, s.Deep);
                }
                return;
            }
            if (Phase == Phase.Dead)
            {
                Wait -= dt;
                Drift(dt);
                if (Wait <= 0) Next();
                return;
            }
            var f = Flight;
            var t = Since;
            if (Multi)
            {
                Tumble(dt);
                if (Hitter == 1 && Foe.Swing is Swing next && t >= next.T)
                {
                    FeedOne();
                    return;
                }
                if (down)
                {
                    RollOn(ref ShuttleP, ref ShuttleV, dt);
                    Run(dt);
                    return;
                }
            }

            // 过网那一下：下网、擦网
            if (!taped && f.Crossing is double crossing && t >= crossing && f.Clearance is double clearance && (cord || clearance < 0.012))
            {
                taped = true;
                var p = At(f, crossing).P;
                if (cord || clearance > -0.03)
                {
                    var over = Roll() < 0.5 + clearance * 12 || cord;
                    events.Add(new GameEvent { Kind = EventKind.Tape, Side = Hitter, P = p, Over = over, Cord = cord });
                    Deflect(p, over);
                    if (!over) settled = true;
                }
                else
                {
                    events.Add(new GameEvent { Kind = EventKind.Netted, P = p });
                    Deflect(p, false);
                    settled = true;
                }
                return;
            }

            var receiver = Who(-Hitter);
            // 已经挥了：再低也在落地前碰到，不让“我明明挥了”落空
            if (t >= f.End && !settled && receiver.Swing is Swing low && !(Multi && Hitter == 1) && !(Online && receiver.Side == -1))
            {
                Strike(receiver, low);
                return;
            }
            if (t >= f.End)
            {
                // 有没有接到、界内界外，都由接球的人那边说了算
                if (Online && Hitter == 1)
                {
                    if (verdict != null) Land();
                    else Run(dt);
                    return;
                }
                if (Multi) Drop();
                else Land();
                return;
            }
            var now = At(f, t);
            ShuttleP = now.P;
            ShuttleV = now.V;
            // 过了能打的时候还没挥：早点告诉对方这一拍没了，他那边的球不用再等
            if (Online && Hitter == -1 && !gave && Me.Swing == null && Me.Contact is Contact gone && t > gone.T + WindowOf(Me.Hard, Me.Heavy).Late + 0.02)
            {
                gave = true;
                Wires.Add(new Wire { K = WireKind.Plan, At = null });
            }

            if (!settled && !(Multi && Hitter == 1))
            {
                if (Auto(receiver.Side)) Think(receiver);
                if (receiver.Swing is Swing swing && !(Online && receiver.Side == -1) && (t >= swing.T || t >= f.End - 0.012))
                {
                    Strike(receiver, swing);
                    return;
                }
            }
            Run(dt);
        }

        // ———— 多球

        /// <summary>教练拿起下一个球，wait 秒以后打。等自己这一拍过了网再出手</summary>
        void Load(double? wait = null)
        {
            Foe.Contact = null;
            Foe.Swing = null;
            loaded = Coach.Toss();
            if (!(loaded is Toss toss)) return;
            var grip = toss.Intent == Intent.Attack ? Grip.Over : Grip.Fore;
            var stand = Coach.Stand;
            ref readonly var pose = ref PoseOf(grip);
            var p = ToWorld(-1, new Spot(stand.R + Foe.Body.Hand * pose.Lr, stand.D - pose.Ld), toss.Intent == Intent.Attack ? 2.5 : 0.95);
            var t = Max(wait ?? toss.Gap, down ? 0 : (Flight?.Crossing ?? 0) + 0.06);
            Foe.React = 0.1;
            Foe.Contact = new Contact { T = t, P = p, Grip = grip, Spot = stand, Spare = 0.3 };
            Foe.Swing = new Swing { Intent = toss.Intent, Quality = 1, T = t };
        }

        /// <summary>教练出手：场上那个球随它去</summary>
        void FeedOne()
        {
            var p = Foe.Contact.Value.P;
            if (Flight != null) Loose.Add(new Loose { P = ShuttleP, V = ShuttleV, Flight = down ? null : Flight, From = HitAt, Side = Hitter, Netted = settled });
            if (Loose.Count > 14) Loose.RemoveAt(0);
            down = settled = false;
            Rest(ref Me.Body, Coach.Rest);
            Fire(Foe, StrokesRules.Toss(p, loaded.Value, NextFlight()), p, 1, 0, false, false, null, null);
        }

        /// <summary>手上这个球落地了。没接到的：教练接着喂</summary>
        void Drop()
        {
            var f = Flight;
            Touch(f, Hitter, settled);
            Bounce(f.Land, f.Samples[f.Count - 1].V);
            down = true;
            if (Hitter == 1) return;
            Hitter = 1;
            HitAt = Clock;
            Streak = 0;
            Me.Contact = null;
            Me.Swing = null;
            Me.Dive = false;
            Me.Last = Intent.None;
            Me.Wish = null;
            // 这一球漏了：早就落地了，停顿也作废，别带到下一个球
            Me.Landing = Me.Held = false;
            taped = true;
            Load();
        }

        void Touch(Flight f, int side, bool netted)
        {
            var p = f.Land;
            var near = Min(Abs(Court.HalfSingles - Abs(p.X)), Abs(Court.HalfLength - Abs(p.Z)));
            events.Add(new GameEvent { Kind = EventKind.Bounce, Side = side, P = p, In = !netted && Inside(p, -side), Near = near, Speed = Speed(f.Samples[f.Count - 1].V) });
        }

        /// <summary>场上没人管的那些球</summary>
        void Tumble(double dt)
        {
            for (var i = 0; i < Loose.Count; i++)
            {
                var b = Loose[i];
                if (b.Flight == null) RollOn(ref b.P, ref b.V, dt);
                else if (Clock - b.From >= b.Flight.End)
                {
                    Touch(b.Flight, b.Side, b.Netted);
                    Landed(b.Flight.Land, b.Flight.Samples[b.Flight.Count - 1].V, out b.P, out b.V);
                    b.Flight = null;
                }
                else
                {
                    var now = At(b.Flight, Clock - b.From);
                    b.P = now.P;
                    b.V = now.V;
                }
                Loose[i] = b;
            }
        }

        /// <summary>走到发球、接发球的位置。都站好了返回 true</summary>
        bool Walk(double dt)
        {
            var there = true;
            for (var i = 0; i < 2; i++)
            {
                var f = i == 0 ? Me : Foe;
                var to = f.Home;
                var far = Hypot(to.R - f.Body.R, to.D - f.Body.D);
                if (far > 0.12) there = false;
                var calm = f.Body;
                calm.Agility = 0.62;
                calm.Legs = 1;
                Move(ref calm, to, 0, dt, false);
                f.Body.R = calm.R;
                f.Body.D = calm.D;
                f.Body.Vr = calm.Vr;
                f.Body.Vd = calm.Vd;
                f.Body.Yaw = calm.Yaw;
            }
            return there;
        }

        /// <summary>两个人的脚</summary>
        void Run(double dt)
        {
            var t = Since;
            for (var i = 0; i < 2; i++)
            {
                var f = i == 0 ? Me : Foe;
                LeapUp(f, dt);
                if (f.Stuck > 0)
                {
                    f.Stuck = Idle(f, ref f.Body, f.Stuck, null, t, dt);
                    continue;
                }
                var receiving = f.Side != Hitter && Phase == Phase.Rally && !settled;
                if (!receiving && Phase == Phase.Rally && !settled)
                {
                    // 对方要出手了：不管回没回到位，都得先停下来做启动步。对方停顿的时候，人就钉在这儿
                    var other = Who(-f.Side);
                    var left = other.Contact is Contact c ? (other.Swing is Swing sw ? sw.T : c.T) - t : 9;
                    if (left < Freeze(other))
                    {
                        // 离该站的地方还远：启动步是边走边垫的一小步，不刹死。真人打完吊球、杀球也是跟着往前压
                        var home = Stance(f);
                        Slide(ref f.Body, Exp(-dt * (!other.Held && Hypot(home.R - f.Body.R, home.D - f.Body.D) > 1.2 ? 2.5 : 9)), dt);
                        continue;
                    }
                }
                if (receiving && t >= f.React && !(f.Decoy is Decoy decoy && t < decoy.Until))
                {
                    if (f.Contact is Contact c) Move(ref f.Body, c.Spot, PoseYaw(c), dt);
                    else Move(ref f.Body, Chase(f), 0, dt);
                }
                else if (receiving) Idle(f, ref f.Body, 0, f.Decoy, t, dt);
                else Move(ref f.Body, Stance(f), 0, dt);
            }
        }

        /// <summary>
        /// 起动之前的一步：没收住就顺着滑；被骗了先往错的那边走；还没看出球往哪去，就垫着启动步，不往别处跑。
        /// 返回还要收多久
        /// </summary>
        static double Idle(Fighter f, ref Body b, double stuck, Decoy? decoy, double t, double dt)
        {
            if (stuck > 0)
            {
                Slide(ref b, Exp(-dt * 7), dt);
                return stuck - dt;
            }
            if (decoy is Decoy d && t < d.Until)
            {
                if (t > f.Skill.Reaction * 0.6) Move(ref b, d.Spot, 0, dt);
            }
            else Slide(ref b, Exp(-dt * Hop), dt);
            return stuck;
        }

        /// <summary>
        /// 起动那一刻人在哪、多快：照 Idle 把身子往后推 wait 秒。Read 用它算够不够得着——
        /// 不然算的时候人站在原地，走的时候人已经往别处去了，碰球那一刻身子根本不在球旁边
        /// </summary>
        static Body Poised(Fighter f, Body b, double wait, double stuck, Decoy? decoy, double t0)
        {
            const double dt = 1.0 / 60;
            for (var i = 0; i * dt < wait - 1e-9; i++) stuck = Idle(f, ref b, stuck, decoy, t0 + i * dt, dt);
            return b;
        }

        static void Slide(ref Body b, double k, double dt)
        {
            b.Vr *= k;
            b.Vd *= k;
            b.R += b.Vr * dt;
            b.D += b.Vd * dt;
        }

        void LeapUp(Fighter f, double dt)
        {
            // 起跳：击球点比站着够得到的还高
            if (f.Air == 0 && f.Contact is Contact c && c.P.Y > ReachTop && f.Side != Hitter)
            {
                var left = c.T - Since;
                var need = Max(c.P.Y - ReachTop + 0.04, f.Leap * 0.8);
                var v = Sqrt(2 * 9.81 * need);
                if (left <= v / 9.81) f.Up = v;
            }
            if (f.Up != 0 || f.Air != 0)
            {
                f.Air = Max(0, f.Air + f.Up * dt);
                f.Up = f.Air > 0 ? f.Up - 9.81 * dt : 0;
            }
        }

        /// <summary>对方出手前多久，这边的人就得停下来。对方停顿，要早早钉住</summary>
        double Freeze(Fighter other) => other.Held && !Online ? 0.36 : 0.13;

        /// <summary>过这么久（秒），打完的这个人会回到哪：画面上的人照着跑，规则和画面才是同一个人</summary>
        public Spot Bound(Fighter f, double left)
        {
            var b = f.Body;
            var go = Max(0, left - Freeze(Who(-f.Side)));
            var n = Min(60, Ceil(go * 30));
            var stuck = f.Stuck;
            for (var i = 0; i < n; i++, stuck -= go / n)
            {
                if (stuck > 0)
                {
                    var k = Exp(-7 * go / n);
                    b.Vr *= k;
                    b.Vd *= k;
                    b.R += b.Vr * go / n;
                    b.D += b.Vd * go / n;
                }
                else Move(ref b, Stance(f), 0, go / n, false);
            }
            return new Spot(b.R + b.Vr * 0.08, b.D + b.Vd * 0.08);
        }

        /// <summary>回位点。高手会往你常打的那边多靠一点</summary>
        Spot Stance(Fighter f)
        {
            if (f.Wish is Spot wish) return wish;
            var s = Base(f.Last, f.Shuttle, f.Tight);
            var reads = f.Skill.Reads;
            if (f.Side == -1 && reads != 0 && Demo == null)
            {
                s.R = Clamp(s.R - HabitRight * 0.55 * reads, -0.8, 0.8);
                s.D += (HabitDeep - HabitSoft) * 0.5 * reads;
            }
            return s;
        }

        /// <summary>够不到也往那边追</summary>
        Spot Chase(Fighter f)
        {
            var land = ToLocal(f.Side, Flight.Land);
            return new Spot(Clamp(land.R, -3.2, 3.2), Clamp(land.D + 0.5, 0.6, 7.4));
        }

        /// <summary>联机：这一拍现在就能算准（球不会再碰网），算好了马上告诉对方；算不准就先说一声要挥了</summary>
        void Ahead(Fighter f, ref Swing sw)
        {
            var fl = Flight;
            double t = sw.T - Since, at = sw.T;
            if (!taped && fl.Crossing != null && (cord || (fl.Clearance ?? 1) < 0.012))
            {
                Wires.Add(new Wire { K = WireKind.Swing, T = t, At = at });
                return;
            }
            var shot = Resolve(f, sw, Min(sw.T, fl.End - 0.012), out var contact);
            sw.Ready = new Prepared { Shot = shot, Contact = contact, Seed = 1 + Floor(random() * 2147483000) };
            var c = f.Contact.Value;
            Wires.Add(new Wire
            {
                K = WireKind.Hit, P = contact.P, V = shot.V, Stroke = shot.Stroke, Intent = shot.Intent, Target = shot.Target, Quality = sw.Quality, Stretch = c.Stretch, Dive = f.Dive, Held = sw.Held, Off = sw.Off,
                Shown = sw.Shown, Spot = c.Spot, Seed = sw.Ready.Seed, Cord = shot.Cord, Ahead = true, T = t, At = at,
            });
        }

        /// <summary>球飞到第 t 秒时打，打成什么样</summary>
        Shot Resolve(Fighter f, in Swing sw, double t, out Contact contact, Flight into = null)
        {
            var s = At(Flight, t);
            contact = f.Contact.Value;
            contact.P = s.P;
            contact.Incoming = Speed(s.V);
            return Hit(f.Body, contact, new Request
            {
                Intent = sw.Intent, Aim = sw.Aim, Quality = sw.Quality, Smash = f.Skill.Smash * (f.Side == 1 ? 1 + 0.025 * Hot : 1), Spread = f.Skill.Spread, Strength = f.Skill.Strength,
                Defence = f.Skill.Defence, Spring = SpringOf(f.Skill.Jump), Target = sw.Target, Flat = sw.Flat, Tumbling = Tumbling, Bed = f.Skill.Bed, Random = random,
            }, into ?? NextFlight());
        }

        void Strike(Fighter f, in Swing sw)
        {
            var c = f.Contact.Value;
            var spring = SpringOf(f.Skill.Jump);
            Contact contact;
            Shot shot;
            var when = Min(Since, Flight.End - 0.012);
            if (sw.Ready is Prepared done) (shot, contact) = (done.Shot, done.Contact);
            else shot = Resolve(f, sw, when, out contact);
            // 电脑打向真人：扑出去也够不到的，落点往他那边收一点。每一球都有机会
            var other = Who(-f.Side);
            if (Auto(f.Side) && !Auto(other.Side) && Coach == null)
            {
                var aim = shot.Target;
                for (var k = 0.15; k < 1 && !Gettable(other, shot); k += 0.15)
                {
                    var again = sw;
                    again.Target = new Spot(aim.R + (other.Body.R - aim.R) * k, aim.D + (other.Body.D - aim.D) * k);
                    shot = Resolve(f, again, when, out contact, shot.Flight);
                }
                // 这种球的落点只有那么一段深浅，怎么收人都到不了：换一种打到他够得着的地方
                if (!Gettable(other, shot))
                {
                    var again = sw;
                    again.Target = new Spot(other.Body.R, other.Body.D);
                    Flight into = null;
                    for (var i = sw.Intent == Intent.Deep ? 1 : 0; i < 2; i++)
                    {
                        again.Intent = i == 0 ? Intent.Deep : Intent.Soft;
                        var tried = Resolve(f, again, when, out var struck, into);
                        if (!Gettable(other, tried))
                        {
                            into = tried.Flight;
                            continue;
                        }
                        shot = tried;
                        contact = struck;
                        break;
                    }
                }
            }
            f.Body.Agility = f.Skill.Agility;
            f.Burst = 1;
            Tire(ref f.Body, Cost(shot.Stroke));
            if (f.Dive) Tire(ref f.Body, CostDive);
            else if (contact.P.Y < 0.9) Tire(ref f.Body, CostLunge * (0.6 + 0.8 * c.Stretch));
            // 打完要先落地、收住、再蹬回来：越勉强越久，腿软了更久
            var high = contact.P.Y > 1.9;
            var settle = f.Dive ? 0.95 : high ? 0.24 + (IsSmash(shot.Stroke) ? 0.08 : 0) + 0.22 * c.Stretch : contact.P.Y < 1 ? 0.18 + 0.2 * c.Stretch : 0.1 + 0.16 * c.Stretch;
            f.Stuck = settle * (1.25 - 0.25 * f.Body.Legs) / Max(0.6, f.Body.Agility);
            f.Landing = f.Leap != 0;
            if (f.Landing && !f.Dive)
            {
                // 击球时已在空中，按剩余高度和竖直速度算落地时间，只给蹬地恢复乘脚力系数。
                var down = (f.Up + Sqrt(f.Up * f.Up + 19.62 * f.Air)) / 9.81;
                var brace = (0.095 + 0.08 * (1 - spring) + 0.08 * c.Stretch) * (1.25 - 0.25 * f.Body.Legs);
                f.Stuck = down + brace / Max(0.6, f.Body.Agility);
            }
            f.Tight = shot.Stroke == Stroke.Net && (shot.Flight.Clearance ?? 1) < 0.2;
            Fire(f, shot, contact.P, sw.Quality, c.Stretch, f.Dive, sw.Held, sw.Off, sw.Shown);
        }

        /// <summary>豁出去扑，够不够得到这一球。条件和 Read 里最后一搏一样；不进场的球不用管</summary>
        bool Gettable(Fighter f, in Shot shot)
        {
            var flight = shot.Flight;
            var stuck = f.Stuck;
            if ((flight.Clearance ?? -1) < 0 || !Inside(flight.Land, f.Side, 0)) return true;
            var lunge = 0.45 + 0.35 * f.Skill.Defence;
            // 还没落地的人只能等落了地再动
            var air = f.Landing && stuck > 0;
            var wait = air ? Max(ReactTo(f.Skill, shot.Intent == Intent.Attack && Speed(shot.V) > 24), stuck) : Max(0.05, stuck * Rise);
            var body = f.Body;
            body.Agility = f.Skill.Agility * (air ? 1.35 : 3);
            body = Poised(f, body, wait, Min(stuck, wait), null, 0);
            return Plan(body, flight, 0, wait, 0.2, 0, air ? lunge : lunge + 1.4) != null || (!air && Plan(body, flight, 0, wait, f.Skill.Eager) != null);
        }

        /// <summary>豁出去：看见球就动，趴着的也提早起来。说了早动，脚下就真的早动</summary>
        double Early(Fighter f, double wait)
        {
            wait = Max(Min(wait, 0.05), f.Stuck * Rise);
            f.Stuck = Min(f.Stuck, wait);
            f.React = Min(f.React, Since + wait);
            f.Decoy = null;
            return wait;
        }

        /// <summary>球出手：记下来，对面开始判断</summary>
        void Fire(Fighter f, in Shot shot, Vec p, double quality, double stretch, bool dive, bool held, double? off, Feint? shown)
        {
            if (Online && f.Side == 1)
            {
                var early = f.Swing?.Ready;
                luck = early?.Seed ?? 1 + Floor(random() * 2147483000);
                if (early == null) Wires.Add(new Wire
                {
                    K = WireKind.Hit, P = p, V = shot.V, Stroke = shot.Stroke, Intent = shot.Intent, Target = shot.Target, Quality = quality, Stretch = stretch, Dive = dive, Held = held, Off = off,
                    Shown = shown, Spot = new Spot(f.Body.R, f.Body.D), Seed = luck, Cord = shot.Cord,
                });
            }
            var other = Who(-f.Side);
            if (Shots.Count > 0)
            {
                var previous = Shots[Shots.Count - 1];
                var start = f.Side == 1 ? myStart : foeStart;
                previous.To = p;
                previous.Ran = Hypot(f.Body.R - start.R, f.Body.D - start.D);
                Shots[Shots.Count - 1] = previous;
            }
            var there = new Spot(other.Body.R, other.Body.D);
            if (other.Side == 1) myStart = there;
            else foeStart = there;
            var speed = Speed(shot.V);
            var kmh = Kmh(speed);
            var cut = f.Contact is Contact was && was.Cut;
            var hard = f.Hard;
            var land = shot.Flight.Land;
            if (f.Side == 1 && Shots.Count > 0) Streak = quality > 0.9 ? Streak + 1 : 0;
            Shots.Add(new LoggedShot
            {
                Side = f.Side, Stroke = shot.Stroke, Intent = shot.Intent, Aim = ToLocal(f.Side, land).R / Court.HalfSingles, From = p, To = land,
                Kmh = kmh, Quality = quality, Stretch = stretch, Legs = other.Body.Legs, Own = f.Body.Legs, Spin = other.Body.Hips, Height = p.Y, Ran = 0, Cut = cut, Fooled = false,
            });
            if (f.Side == 1 && Demo == null)
            {
                const double k = 0.8;
                HabitDeep = HabitDeep * k + (shot.Intent == Intent.Deep ? 1 - k : 0);
                HabitSoft = HabitSoft * k + (shot.Intent == Intent.Soft ? 1 - k : 0);
                HabitRight = HabitRight * k + (1 - k) * Clamp(land.X / 2, -1, 1);
            }
            Phase = Phase.Rally;
            Flight = shot.Flight;
            HitAt = Clock;
            Hitter = f.Side;
            ShuttleP = p;
            ShuttleV = shot.V;
            taped = false;
            cord = shot.Cord;
            Tumbling = false;
            var grip = f.Contact is Contact held1 ? held1.Grip : Grip.Under;
            // 出手时站到位了几成。要在下面清掉 Contact 之前记下来
            var set = f.Contact is Contact held2 ? Settled(held2) : 1;
            f.Swing = null;
            f.Contact = null;
            f.Dive = false;
            expect = null;
            coming = null;
            meet = false;
            spent = 0;
            gave = false;
            f.Last = shot.Intent;
            f.Wish = null;
            f.Hold = f.Held = f.Fooled = false;
            f.Fate = Fate.None;
            f.Hard = f.Heavy = f.Cut = f.Leap = 0;
            f.Bet = 0;
            // 自己的直线那边：球到对面哪一侧，自己就往那一侧偏一点
            f.Shuttle = ToLocal(f.Side, land).R;
            events.Add(new GameEvent
            {
                Kind = EventKind.Hit, Side = f.Side, Shot = shot, Grip = grip, P = p, Kmh = kmh, Clean = quality > 0.9 ? Clean.Clean : quality > 0.6 ? Clean.Good : Clean.Rough, Quality = quality, Stretch = stretch,
                Dive = dive, Off = off, Cut = cut, Held = held, Hard = hard, Late = (shot.Stroke == Stroke.Smash || shot.Stroke == Stroke.JumpSmash) && set < 0.25,
            });
            if (Multi && other == Foe)
            {
                Load();
                return;
            }
            Guess(other, shot, held, shown, new Threat { From = ToLocal(f.Side, p).D, Jump = shot.Stroke == Stroke.JumpSmash, Spring = SpringOf(f.Skill.Jump), Quality = quality, Ready = set, Speed = speed, Close = cut || shot.Stroke == Stroke.Kill });
            Read(other);
            var latest = Shots[Shots.Count - 1];
            latest.Fooled = other.Fooled;
            Shots[Shots.Count - 1] = latest;
        }

        /// <summary>球飞到他站的那条线上时，离他左右差多少（自己的右为正）</summary>
        static double Beside(Fighter f, Flight flight)
        {
            for (var i = 0; i < flight.Count; i++)
            {
                var q = ToLocal(f.Side, flight.Samples[i].P);
                if (q.D >= f.Body.D - 0.5 || i == flight.Count - 1) return q.R - f.Body.R;
            }
            return 0;
        }

        /// <summary>接球的人什么时候动、先往哪动：猜对了几乎同时起动，猜错了多花一倍；被停顿、假动作骗了先走反</summary>
        void Guess(Fighter f, in Shot shot, bool held, Feint? shown, Threat threat)
        {
            var land = ToLocal(f.Side, shot.Flight.Land);
            var fast = shot.Intent == Intent.Attack && threat.Speed > 24;
            double reads = f.Skill.Reads, defence = f.Skill.Defence;
            var r = ReactTo(f.Skill, fast);
            f.React = r;
            f.Decoy = null;
            f.Fate = Fate.None;
            f.Fooled = false;
            f.Bet = 0;
            var side = Beside(f, shot.Flight);
            var auto = Auto(f.Side);
            if (auto)
            {
                if (fast && random() < 0.25 + 0.6 * reads)
                {
                    // 赌一边：看得懂的人猜对的多
                    f.Bet = random() < 0.5 + 0.28 * reads + 0.06 * Max(0, threat.From - 4.6) - (held ? 0.12 : 0) ? 1 : -1;
                    f.React = f.Bet > 0 ? r * 0.3 : r + 0.14;
                    if (f.Bet < 0 && Abs(side) > 0.5) f.Decoy = new Decoy { Spot = new Spot(f.Body.R - Sign(side) * 0.8, f.Body.D), Until = r + 0.1 };
                }
            }
            else if (f.Wish is Spot wish)
            {
                // 你提前往一边靠、往前压、往后退：押中了起动快，押反了慢
                var from = Base(f.Last, f.Shuttle);
                var lean = wish.R - from.R;
                var front = from.D - wish.D;
                if (Abs(lean) > 0.35 && (fast || Abs(land.R) > 0.9)) f.Bet = Sign(lean) == Sign(fast ? land.R - from.R : land.R) || (fast && Abs(side) < 0.45) ? 1 : -1;
                if (!fast && Abs(front) > 0.5) f.Bet = front > 0 == land.D < 3.4 ? 1 : f.Bet > 0 ? 0 : -1;
                if (f.Bet != 0) f.React = f.Bet > 0 ? r * 0.35 : r + 0.11;
            }
            // 停顿：脚钉在原地，起动晚一截。老用就不灵了
            var fresh = 1 / (1 + 0.6 * f.Wary);
            if (held)
            {
                f.React += 0.12 * (1 - 0.4 * reads) * fresh;
                f.Wary += 1;
            }
            // 停的时候换了方向：先往晃的那边走
            var feint = shown ?? default;
            var turned = shown != null && (Abs(feint.Aim - shot.Target.R * -0.45) > 0.5 || feint.Intent == Intent.Soft != (shot.Intent == Intent.Soft));
            if (turned && random() < (0.9 - 0.5 * reads) * fresh)
            {
                var until = r + 0.2 - 0.08 * reads;
                f.Decoy = new Decoy { Spot = new Spot(-feint.Aim * 1.6, feint.Intent == Intent.Soft ? 2.2 : feint.Intent == Intent.Deep ? 5 : 3.8), Until = until };
                f.React = until + 0.04;
                f.Fooled = auto || f.Bet < 0;
            }
            else if (held && f.Bet < 0) f.Fooled = true;
            else if (held && auto && random() < (0.42 - 0.3 * reads) * fresh)
            {
                // 没看出来是停顿，提前动了
                f.Fooled = true;
                f.Decoy = new Decoy { Spot = new Spot(f.Body.R - Sign(land.R - f.Body.R) * 0.9, f.Body.D + (land.D < 3 ? 0.7 : -0.7)), Until = r + 0.12 };
                f.React = r + 0.18;
            }

            // 杀过来的球：先算这一拍有几成把握打死
            f.Hard = f.Heavy = 0;
            if (!fast) return;
            var home = Stance(f);
            threat.Wide = Abs(side);
            threat.Defence = defence;
            threat.Away = Hypot(f.Body.R - home.R, f.Body.D - home.D);
            threat.Legs = f.Body.Legs;
            threat.Fooled = f.Fooled || f.Bet < 0;
            var odds = KillChance(threat);
            if (auto) f.Fate = random() < odds * (f.Bet > 0 ? 0.82 : 1) ? Fate.Lost : Fate.Save;
            else
            {
                f.Hard = Clamp(0.3 + 0.75 * odds + (f.Bet > 0 ? -0.34 : f.Bet < 0 ? 0.16 : 0), 0.1, 1);
                f.Heavy = Pow(Clamp((odds * (f.Bet > 0 ? 0.5 : 1) - 0.03) / 0.8, 0, 1), 0.75);
            }
        }

        /// <summary>怎么去够：脚下快几倍、扑出去多远、是不是只跨一大步</summary>
        struct Try
        {
            public double Burst, Dive;
            public bool Stride;
        }

        readonly Try[] tries = new Try[12];
        int tried;

        void Add(double burst, double dive, bool stride = false)
        {
            tries[tried].Burst = burst;
            tries[tried].Dive = dive;
            tries[tried].Stride = stride;
            tried++;
        }

        /// <summary>接球的人看清球路，决定在哪打</summary>
        void Read(Fighter f)
        {
            var flight = Flight;
            f.Swing = null;
            f.Dive = false;
            f.Burst = 1;
            thinking = false;
            var skill = f.Skill;
            var auto = Auto(f.Side);
            // 上一拍还没落地、没收住，脚就动不了
            var wait = Max(Max(0, f.React - Since), f.Stuck);
            f.Leap = 0;
            // 守在网前、拍子举着：平着过来的球跳起来截
            var near = f.Body.D < 3.35;
            f.Cut = !near || (auto && Coach != null) ? 0 : auto ? (f.Last == Intent.Soft && random() < 0.15 + 0.55 * skill.Reads ? 0.3 : 0) : f.Wish is Spot wish && wish.D < 2.75 ? 0.42 : 0;
            // 差得不远：最后一步跨到底就够到了，不用扑
            var wide = false;
            f.Contact = null;
            var quick = Speed(At(flight, 0).V) > 24;
            var lunge = 0.45 + 0.35 * skill.Defence;
            // 能多拼：先正常跑；不行就咬牙多蹬两步；再不行扑出去。快球扑，慢球追
            tried = 0;
            if (!auto)
            {
                if (f.Fooled)
                {
                    Add(1, 0);
                    Add(1.15, 0);
                }
                else if (f.Landing)
                {
                    Add(1, 0);
                    Add(1.15, 0);
                    Add(1.3, Stride, true);
                    Add(1.35, lunge);
                }
                else if (quick)
                {
                    Add(1, 0);
                    Add(1.3, 0);
                    Add(1.15, Stride, true);
                    Add(1, lunge);
                    Add(1.35, lunge);
                    Add(1.7, lunge + 0.35);
                    Add(2.2, lunge + 0.6);
                }
                else
                {
                    Add(1, 0);
                    Add(1.15, 0);
                    Add(1.4, 0);
                    Add(1.8, 0);
                    Add(1.3, Stride, true);
                    Add(1.8, Stride, true);
                    Add(1.4, lunge + 0.15);
                    Add(1.8, lunge + 0.35);
                    Add(2.3, lunge + 0.6);
                }
            }
            else if (f.Fate == Fate.Save)
            {
                Add(1, 0);
                Add(1.25, 0);
                Add(1.15, Stride, true);
                Add(1.1, lunge);
                Add(1.5, lunge + 0.2);
                Add(2, lunge + 0.5);
            }
            else if (f.Fate == Fate.Lost)
            {
                if (random() < 0.3) Add(1, 0);
            }
            else
            {
                Add(1, 0);
                if (f.Body.Legs > 0.12)
                {
                    // 杀完被挡到网前：脚下好的人一大步跨上去捞起来，慢的人只能看着
                    var grit = Clamp((skill.Agility - 0.7) / 0.35, 0, 1.2);
                    var far = ToLocal(f.Side, flight.Land).D < 3 ? grit : 0;
                    // 够不着就咬牙多蹬两步：起动更猛，顶速还是人的顶速。脚下差的人拼不出多少
                    var push = 0.45 + 0.55 * Min(1, grit);
                    if (!quick)
                    {
                        Add(1 + 0.3 * push, 0);
                        Add(1 + 0.7 * push, 0);
                        Add(1 + 1.2 * push, 0);
                    }
                    if (quick) Add(1, Stride, true);
                    else if (far > 0)
                    {
                        Add(1 + 0.1 * far, Stride * far, true);
                        Add(1 + far, Stride * far, true);
                    }
                    if (quick || random() < 0.12) Add(1, lunge);
                }
            }
            var got = false;
            for (var i = 0; i < tried && !got; i++) got = Go(f, flight, wait, tries[i], ref wide);
            if (!got && !auto && f.Landing && flight.Clearance >= 0 && Inside(flight.Land, f.Side, 0))
            {
                // 以落地前最后一次能伸拍的距离为准，含已经跑出的步子。保留落地和受骗的等待时间。
                var t = flight.End - 0.055;
                var left = t - Max(Since + wait, f.Decoy?.Until ?? 0);
                var last = At(flight, t);
                var target = ToLocal(f.Side, last.P);
                f.Body.Agility = skill.Agility;
                if (left >= 0.045 && target.D >= 0.12 && last.P.Y is >= 0.08 and <= 0.95 &&
                    (Hypot(target.R - f.Body.R, target.D - f.Body.D) <= 1.65 || TimeTo(f.Body, target, 0, left, 1.45) <= left))
                {
                    f.Contact = new Contact { T = t, P = last.P, Incoming = Speed(last.V), Spot = Chase(f), Grip = Grip.Under, Stretch = 1 };
                    wide = got = true;
                    f.Hard = 1;
                }
            }
            // 电脑够不着的慢球：看得懂的人早就看出来了，球一出手就动
            if (!got && auto && f.Fate == Fate.None && !quick && !f.Fooled && f.Body.Legs > 0.12 && random() < 0.12 + 0.6 * skill.Reads)
            {
                wait = Early(f, wait);
                got = Go(f, flight, wait, new Try { Burst = 2.4 }, ref wide) || Go(f, flight, wait, new Try { Burst = 2.4, Dive = Stride, Stride = true }, ref wide);
            }
            if (!got && (auto ? f.Fate == Fate.Save : !f.Fooled && !f.Landing && tried > 2))
            {
                // 最后一搏：看见球就扑，圈只闪一下。条件改了，Gettable 也要改
                wait = Early(f, wait);
                if (!Go(f, flight, wait, new Try { Burst = 2.6, Dive = lunge + 1 }, ref wide) && !Go(f, flight, wait, new Try { Burst = 3, Dive = lunge + 1.4 }, ref wide)) Go(f, flight, wait, new Try { Burst = 3 }, ref wide); // 冲着身上来的：站着下意识挡一下
                // 有机会，但只有一瞬间
                if (!auto && f.Contact != null) f.Heavy = Max(f.Heavy, 0.85);
            }
            if (f.Contact == null)
            {
                f.Body.Agility = skill.Agility;
                f.Dive = false;
            }
            // 电脑要不要跳：跳得好的人常跳，五级以下基本不跳，腿软了也不跳
            if (auto && Coach == null && f.Contact is Contact high && !f.Dive && f.Cut == 0)
            {
                var spring = SpringOf(skill.Jump);
                var like = f.Taste.JumpSmash ?? 1;
                if (RatingsRules.CanLeap(skill) && high.P.Y > 2.05 && f.Body.Legs > 0.4 && random() < (skill.Woman ? 1 : 1.8) * (0.1 + 0.58 * spring) * f.Body.Legs * Min(1.25, 0.6 + 0.4 * like) && Aloft(f) is Contact up)
                {
                    f.Contact = up;
                    f.Leap = skill.Jump;
                }
            }
            if (!auto && f.Contact is Contact c)
            {
                var late = Clamp((0.62 - (c.T - Since)) / 0.45, 0, 1);
                var reach = 0.05 + 0.34 * c.Stretch + 0.45 * (f.Burst - 1) + (f.Dive ? 0.22 : wide ? 0.1 : 0) + 0.3 * late + 0.18 * Clamp((c.Incoming - 16) / 24, 0, 1);
                // 被停住过、跑反了：圈收得更快。对方打得太高太慢：圈宽一点
                var upset = (Who(-f.Side).Held ? 0.1 : 0) + (f.Bet < 0 ? 0.16 : f.Bet > 0 ? -0.12 : 0) + (f.Decoy != null ? 0.14 : 0);
                f.Hard = Clamp(f.Hard != 0 ? Max(f.Hard, reach * 0.8) : reach + upset, 0, 1);
                if (c.Cut) f.Hard = 0.45;
                if (f.Fooled) f.Hard = 1;
            }
            if (f.Bet != 0 && !auto) events.Add(new GameEvent { Kind = EventKind.Bet, Right = f.Bet > 0 });
            if (Online && f.Side == 1) Wires.Add(new Wire { K = WireKind.Plan, At = f.Contact is Contact c1 ? c1.T : (double?)null });
            if (auto && f.Contact is Contact c2)
            {
                thinking = true;
                ListOptions(f, c2);
                leave = Coach == null && Leaves(f);
            }
        }

        bool Go(Fighter f, Flight flight, double wait, in Try way, ref bool wide)
        {
            f.Body.Agility = f.Skill.Agility * way.Burst;
            if (!(Plan(Poised(f, f.Body, wait, f.Stuck, f.Decoy, Since), flight, Since, wait, way.Dive != 0 ? 0.2 : f.Skill.Eager, 0, way.Dive, f.Cut) is Contact c)) return false;
            f.Burst = way.Burst;
            wide = way.Stride && !c.Cut;
            // 接发和第三拍用跨步过渡，低球不直接切到整段鱼跃。
            if (way.Dive > 0 && Shots.Count <= 2 && !c.Cut) wide = true;
            f.Dive = way.Dive > 0 && !wide && !c.Cut;
            // 头顶球要抢着跑才够得到：人到了，球已经在身后，杀不下去
            var late = c.P.Y > 1.9 && !c.Cut && way.Burst > 1 ? 0.4 + (way.Burst - 1) : 0;
            if (f.Dive || wide || late != 0 || way.Burst > 1.2)
            {
                c.Stretch = f.Dive ? 1 : Max(c.Stretch, wide ? 0.8 : late != 0 ? late : 0.55);
                c.Spare = 0;
            }
            f.Contact = c;
            return true;
        }

        /// <summary>明显要出界的球放掉</summary>
        bool Leaves(Fighter f)
        {
            var l = Flight.Land;
            if (Inside(l, f.Side, 0)) return false;
            var over = Max(Abs(l.X) - Court.HalfSingles, Abs(l.Z) - Court.HalfLength);
            return over > 0.12 + (1 - f.Skill.Sense) * 0.45 * random();
        }

        // ———— 电脑选球

        struct Option
        {
            public Intent Intent;
            public double Aim, Taste, Value, Weight;
        }

        /// <summary>正在想这一拍打什么；九种打法一帧想一种</summary>
        bool thinking;
        readonly Option[] list = new Option[9];
        /// <summary>一共几种、想过几种</summary>
        int listed, weighed;
        bool leave;

        void ListOptions(Fighter f, in Contact c)
        {
            listed = weighed = 0;
            var here = ToLocal(f.Side, c.P);
            var side = SideArm(c.P.Y, here.D);
            for (var intent = Intent.Deep; intent <= Intent.Soft; intent++)
            {
                // 低球往下压不现实，电脑不这么打
                if (intent == Intent.Attack && c.P.Y < 1.15) continue;
                for (var i = 0; i < 3; i++)
                {
                    var aim = i == 0 ? -0.95 : i == 1 ? 0 : 0.95;
                    var y = c.P.Y;
                    var name = intent == Intent.Attack && here.D >= 2.3 && y < 2.05 ? Stroke.Drive : StrokeFor(intent, y, here.D);
                    var w = f.Taste.Of(name) ?? 1;
                    // 都跳起来了，多半是要杀
                    if (name == Stroke.Smash)
                    {
                        var set = Ready(c);
                        w *= (f.Leap != 0 ? 3.4 : 2.2) * (set * set);
                    }
                    if (aim == 0) w *= 0.5 * (f.Taste.Body ?? 1);
                    else if (Sign(aim) != Sign(here.R)) w *= f.Taste.Cross ?? 1;
                    // 后场来不及、在身侧打：量过职业比赛，大多抽平，其次是又平又快的后场球，很少吊
                    if (y < 1.95 && c.Grip != Grip.Over && c.Grip != Grip.Round) w *= 1 + side * (intent == Intent.Attack ? 1.5 : intent == Intent.Soft ? -0.93 : 0);
                    list[listed++] = new Option { Intent = intent, Aim = aim, Taste = Max(0.02, w) };
                }
            }
        }

        /// <summary>电脑选球：把能打的几种各想象一遍，看对方多难受、自己多冒险，再按口味和清醒程度挑</summary>
        void Think(Fighter f)
        {
            if (!thinking || !(f.Contact is Contact c) || f.Swing != null || leave) return;
            if (Coach != null)
            {
                if (Since < c.T - 0.16 || !(Coach.Feed(c.P) is Feed ask)) return;
                f.Swing = new Swing { Intent = ask.Intent, Aim = ask.Aim, Target = ask.Target, Quality = 1, T = c.T, Flat = 0 };
                return;
            }
            if (weighed < listed)
            {
                ref var next = ref list[weighed++];
                next.Value = Imagine(f, c, next.Intent, next.Aim);
                if (Since < c.T - 0.16) return;
            }
            if (weighed < listed && Since < c.T - 0.2) return;
            var s = f.Skill;
            // 清醒程度低 → 差不多随手挑
            var heat = 0.09 + (1 - s.Sense) * 0.7;
            double total = 0;
            for (var i = 0; i < weighed; i++)
            {
                list[i].Weight = Exp(list[i].Value / heat) * list[i].Taste;
                total += list[i].Weight;
            }
            var pick = random() * total;
            var chosen = list[0];
            for (var i = 0; i < weighed; i++)
            {
                pick -= list[i].Weight;
                if (!(pick <= 0)) continue;
                chosen = list[i];
                break;
            }
            // 失误：手不稳、伸得远、球太快、腿没劲了，都更容易打坏
            var shaky = (1 - s.Touch) * (1 + 1.3 * c.Stretch + Max(0, c.Incoming - 20) * (0.09 - 0.05 * s.Defence) + 0.8 * (1 - f.Body.Legs));
            // 接起来的杀球多半是勉强的，常常冒高、给人再打一拍的机会
            var saved = f.Fate == Fate.Save;
            var quality = saved ? Clamp(0.52 + 0.3 * s.Defence + 0.12 * Gauss(random), 0.3, 0.9) : Clamp(1 - Abs(Gauss(random)) * shaky * 1.25, 0.05, 1) * (f.Dive ? 0.5 : 1);
            var slip = f.Fate == Fate.Lost || (!saved && random() < shaky * 0.16 + (f.Dive ? 0.45 : 0));
            if (slip && random() < 0.5)
            {
                // 完全没碰到
                leave = true;
                return;
            }
            // 停顿：真的把球多放一会儿
            var late = !slip && !c.Cut && c.Spare > 0.08 && random() < s.Hold ? Linger(f.Body, Flight, Since, c, 0.2) : null;
            var held = late != null;
            if (held) f.Contact = late;
            f.Hold = f.Held = held;
            var swing = new Swing { Intent = chosen.Intent, Aim = chosen.Aim, Quality = slip ? quality * 0.3 : quality, Off = 0, Held = held, T = (late ?? c).T, Flat = Arc(f) };
            // 会骗人的：架着拍先往另一边晃
            if (held && random() < s.Sense * 0.5) swing.Shown = new Feint { Intent = chosen.Intent == Intent.Soft ? Intent.Deep : Intent.Soft, Aim = -chosen.Aim };
            f.Swing = swing;
        }

        /// <summary>挑球挑多平。看见对方压在网前还挑平的，就会被截</summary>
        double Arc(Fighter f)
        {
            var guarded = Who(-f.Side).Body.D < 2.95;
            var flat = random() < (guarded ? 0.62 - 0.45 * f.Skill.Sense : 0.5);
            return flat ? 0.65 + 0.35 * random() : 0.25 * random();
        }

        double Imagine(Fighter f, in Contact c, Intent intent, double aim)
        {
            var shot = Hit(f.Body, c, new Request { Intent = intent, Aim = aim, Quality = 0.95, Smash = f.Skill.Smash, Spread = 0, Strength = f.Skill.Strength, Defence = f.Skill.Defence, Spring = SpringOf(f.Skill.Jump), Bed = f.Skill.Bed, Random = AlwaysOne }, dream);
            var rival = Who(-f.Side);
            // 对方到时候会站在哪：正在往回位点跑
            var ghost = rival.Body;
            var steps = Max(1, Round((c.T - Since) * 30));
            var home = Stance(rival);
            for (var i = 0; i < steps; i++) Move(ref ghost, home, 0, 1.0 / 30, false);
            if ((dream.Clearance ?? -1) < 0) return -1;
            double value, time;
            if (!(Plan(ghost, dream, 0, rival.Skill.Reaction, 0.5) is Contact answer))
            {
                value = 1.5;
                time = dream.End;
            }
            else
            {
                // 对方打得到高点才危险；在底线打到高点也没那么可怕，杀过来已经慢了
                var high = Clamp((answer.P.Y - 0.4) / 2.1, 0, 1) * (1 - 0.8 * Clamp((ToLocal(rival.Side, answer.P).D - 3.4) / 2.6, 0, 1));
                // 让对方跑，比打得漂亮更管用；接球点越低越被动
                var run = Hypot(answer.Spot.R - ghost.R, answer.Spot.D - ghost.D);
                value = 0.3 - 0.4 * high + 0.65 * answer.Stretch - 0.16 * Min(1.2, answer.Spare) + 0.13 * run + 0.16 * ghost.Hips + 0.12 * (1 - ghost.Legs);
                time = answer.T;
            }
            // 冒险：越勉强越别打贴网、贴线的球
            var bad = Trouble(f.Body, c, f.Skill.Touch, f.Skill.Defence) * f.Skill.Spread;
            var risk = shot.Stroke == Stroke.Net ? 0.34 : IsSmash(shot.Stroke) ? 0.42 : shot.Stroke == Stroke.Drop ? 0.4 : shot.Stroke == Stroke.Kill ? 0.2 : 0.16;
            value -= bad * risk * (1 + 0.5 * Abs(aim));
            // 老打一样的，对方就等着了
            for (var i = Shots.Count - 1; i >= 0; i--)
            {
                if (Shots[i].Side != f.Side) continue;
                if (Shots[i].Stroke == shot.Stroke) value -= 0.14;
                break;
            }
            // 杀远了没用，还费腿
            if (IsSmash(shot.Stroke)) value -= Max(0, ToLocal(f.Side, c.P).D - 4.7) * 0.3 + (1 - f.Body.Legs) * 0.35;
            // 自己来不来得及回位
            var self = f.Body;
            self.R = c.Spot.R;
            self.D = c.Spot.D;
            self.Vr = 0;
            self.Vd = 0;
            self.Yaw = PoseYaw(c);
            var back = TimeTo(self, Base(intent, 0), 0, 1.6, 0.6) + (c.P.Y > 1.9 ? (intent == Intent.Attack ? 0.4 : 0.28) : 0.18);
            value -= Clamp(back - time, 0, 1) * 0.55;
            return value;
        }

        // ———— 落地、记分

        void Deflect(in Vec p, bool over)
        {
            var dir = -Hitter;
            var gone = Since;
            // 擦网翻过去：几乎没有前进速度，贴着网掉；没过去：贴着网滑下来
            var v = over ? new Vec((Roll() - 0.5) * 0.7, 0.9 + Roll() * 0.5, dir * (0.75 + Roll() * 0.5)) : new Vec((Roll() - 0.5) * 0.4, -0.2, -dir * 0.45);
            // 联机两边的场地差 180 度：横着偏的那一下也要反过来，两边才落在同一点
            if (Online) v.X *= Hitter;
            var from = new Vec(p.X, over ? Max(p.Y, 1.55) : p.Y, over ? dir * 0.03 : -dir * 0.04);
            Flight = Fly(from, v, NextFlight());
            Flight.Clearance = 1;
            Flight.Crossing = 0;
            HitAt = Clock;
            ShuttleP = from;
            ShuttleV = v;
            Tumbling = over;
            if (Multi && Hitter == 1)
            {
                if (Foe.Contact is Contact c && Foe.Swing is Swing s)
                {
                    c.T = s.T = Max(0.2, s.T - gone);
                    Foe.Contact = c;
                    Foe.Swing = s;
                }
                return;
            }
            if (over)
            {
                var receiver = Who(-Hitter);
                receiver.React = 0.12;
                Read(receiver);
            }
        }

        void Land()
        {
            var f = Flight;
            var p = f.Land;
            var far = -Hitter;
            var good = !settled && Inside(p, far);
            if (Shots.Count > 0)
            {
                var last = Shots[Shots.Count - 1];
                last.To = p;
                Shots[Shots.Count - 1] = last;
            }
            Touch(f, Hitter, settled);
            Bounce(p, f.Samples[f.Count - 1].V);
            if (Online && Hitter == 1)
            {
                Settle();
                return;
            }
            Point(good ? Hitter : far, good, null);
        }

        void Bounce(in Vec p, in Vec v) => Landed(p, v, out ShuttleP, out ShuttleV);

        /// <summary>球托先着地：弹起来一点点，滚两下</summary>
        static void Landed(Vec p, Vec v, out Vec at, out Vec go)
        {
            at = new Vec(p.X, 0.03, p.Z);
            go = new Vec(v.X * 0.22, Min(1.5, Abs(v.Y) * 0.24), v.Z * 0.22);
        }

        static void RollOn(ref Vec p, ref Vec v, double dt)
        {
            if (p.Y > 0.03 || v.Y > 0.2)
            {
                v.Y -= 9.81 * dt;
                p.X += v.X * dt;
                p.Y += v.Y * dt;
                p.Z += v.Z * dt;
                if (p.Y < 0.03)
                {
                    p.Y = 0.03;
                    v.Y = Abs(v.Y) * 0.3;
                    v.X *= 0.5;
                    v.Z *= 0.5;
                    if (v.Y < 0.35) v.Y = 0;
                }
            }
            else
            {
                var k = Exp(-dt * 6);
                v.X *= k;
                v.Z *= k;
                p.X += v.X * dt;
                p.Z += v.Z * dt;
            }
        }

        void Drift(double dt)
        {
            RollOn(ref ShuttleP, ref ShuttleV, dt);
            for (var i = 0; i < 2; i++)
            {
                var f = i == 0 ? Me : Foe;
                LeapUp(f, dt);
                f.Stuck = Max(0, f.Stuck - dt);
                Slide(ref f.Body, Exp(-dt * 4), dt);
                f.Body.Yaw *= Exp(-dt * 3);
            }
        }

        void Point(int to, bool good, Reason? said)
        {
            if (Coach == null || Coach.Counts)
            {
                if (to == 1) mine++;
                else theirs++;
            }
            var reason = said ?? Why(Shots, to, good, settled, Me, Foe);
            if (Online && said == null) Wires.Add(new Wire { K = WireKind.Point, Mine = to == 1, Reason = reason, Score = mine, Other = theirs });
            Server = to;
            Phase = Phase.Dead;
            // 练习：捡起来接着来，不看回放
            Wait = Coach != null && !Coach.Counts ? 1.1 : 3;
            Me.Swing = Foe.Swing = null;
            Me.Hold = Foe.Hold = false;
            events.Add(new GameEvent { Kind = EventKind.Point, Side = to, Reason = reason, Shots = Shots });
        }

        /// <summary>看完回放，直接下一分</summary>
        public void Skip()
        {
            if (Phase == Phase.Dead) Wait = Min(Wait, 0);
        }

        /// <summary>这一局打完了</summary>
        public bool Done
        {
            get
            {
                var high = Math.Max(mine, theirs);
                return (high >= Target && Math.Abs(mine - theirs) >= 2) || high >= CapOf(Target);
            }
        }

        void Next()
        {
            if (Done)
            {
                Phase = Phase.Over;
                events.Add(new GameEvent { Kind = EventKind.Over, Side = mine > theirs ? 1 : -1 });
                return;
            }
            // 21 分制打到 11 分，照规则歇一分钟
            var pause = Target >= 21 && Math.Max(mine, theirs) == 11 && Server == (mine > theirs ? 1 : -1) && Math.Min(mine, theirs) < 11;
            var part = pause ? 2.5 : Coach != null ? Coach.Rest : 1;
            Rest(ref Me.Body, part);
            Rest(ref Foe.Body, part);
            if (Coach != null) Server = Coach.Serves;
            SetUp();
        }

        /// <summary>下一分输赢就定了吗：谁的赛点，没有是 0</summary>
        public int MatchPoint
        {
            get
            {
                for (var side = 1; side >= -1; side -= 2)
                {
                    int a = Score(side) + 1, b = Score(-side);
                    if ((a >= Target && a - b >= 2) || a >= CapOf(Target)) return side;
                }
                return 0;
            }
        }

        /// <summary>取走攒下的事件。返回的列表用到下一次取为止</summary>
        public List<GameEvent> Take()
        {
            var got = events;
            events = spareEvents;
            events.Clear();
            spareEvents = got;
            return got;
        }
    }
}
