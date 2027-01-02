// 让球员动起来：不编动作，只从真实比赛里取。
//
// 动作库（moves.bin）里是一整段一整段的单打比赛动作。每一拍这样接：
//   对手出手 → 按“球在哪、多高、要跑多远、有多少时间”挑最像的一拍，从那一拍的对手出手处接上
//   → 跑过去、击球 → 同一段里继续收拍、回位 → 对手再出手，再挑下一拍。
// 真人那一拍和现在这一拍总有差别，这样补：
//   时间：挥拍前后保持原速，只伸缩跑动的部分；位置：落点差在跑动里一点点分摊；
//   脚：踩在地上的脚钉死不动，差出来的都在迈步时走掉，腿用两段反解；
//   接缝：换片段时，新旧姿势的差在四分之一秒里平滑消掉（inertialization）；
//   击球：手臂再微调一下，拍面正好在球上。
//
// 对应网页版的 mover.ts，改一边就要改另一边，改完跑 Tools/MotionCheck。
// 打球的时候不要新内存：片段、列表都是固定的几块轮着用。随机数取的次数和先后也要和网页一样

using System;
using System.Collections.Generic;
using Badie.Rules;
using static Badie.Rules.JsMath;
using static Badie.Motion.MoreMath;

namespace Badie.Motion
{
    /// <summary>踩实了的一步：脚步声用</summary>
    public struct Footstep
    {
        public double Weight;
        public Vec At;
        /// <summary>1 = 左脚，−1 = 右脚</summary>
        public int Side;
        /// <summary>急停有多狠</summary>
        public double Brake;
    }

    public sealed class Mover
    {
        /// <summary>出场每个人至少几秒</summary>
        const double ParadeLeast = 1.5;
        /// <summary>扑出去人在空中，比跑着能多过去一截</summary>
        const double Fly = 1.4;
        /// <summary>挑片段：骨盆要挪到的地方，比真人从对手出手起挪得到的远一米，算多贵</summary>
        const double Beyond = 4;
        /// <summary>换片段用多久消掉差异</summary>
        const double Blend = 0.26;
        const double Hop = MoveLibrary.HopTime;
        /// <summary>回位时挑脚下一直在动的：几乎不动的片段加多少价</summary>
        const double StillCost = 0.9;
        /// <summary>去接球的脚步：一段真人动作至少要这么长（秒），短了每秒加多少价；刚用过的那段再用一遍加多少价——免得同一小截来回放，步子迈不开、人却在平移</summary>
        const double Whole = 0.8, Chop = 6, Loop = 3;
        /// <summary>离该回的地方这么近就算到了</summary>
        const double Home = 0.5;
        /// <summary>回到位了还在动的片段加多少价；往回跑多快（米/秒）</summary>
        const double Calm = 1.5, Homing = 3.6;
        /// <summary>跑动最慢放到几成速度：再慢就像在水里走</summary>
        const double Slow = 0.82;
        /// <summary>高球：人到位、拍子举好了，多出来的时间都用在这一刻，放这么慢</summary>
        const double Creep = 0.12;
        /// <summary>举着拍等到只多出这么一点时间（秒）就放开：放开到原速要零点零几秒，正好用掉</summary>
        const double Release = 0.06;
        /// <summary>打完回位，拍子放在身前：举着拍子的脚步，每秒加多少价</summary>
        const double WaveCost = 10;
        /// <summary>玩家还没挥：停在击球前这么久的姿势（拍子已经架满）</summary>
        const double Loaded = 0.115;
        /// <summary>玩家按下去到拍子碰到球（秒），和规则里的一样</summary>
        const double Press = 0.05;
        /// <summary>身子最快多快（米/秒）、起动刹车最猛多猛（米/秒²）：动作库里的真人最快 5.5、最猛 40，再留一点余地</summary>
        double Fast => 5.2 / size;
        double Spring => 34 / size;
        /// <summary>上身探出去最快多快（米/秒）</summary>
        static double Lean => 5 / Rules.Style.Size;
        /// <summary>最近踩过地的是哪只脚</summary>
        int lead;
        /// <summary>跑得比这快（人身上的米/秒）才补跑步的步子；一步迈多久；身子过去多远就抬脚</summary>
        const double Running = 3, Swing = 0.18, Trail = 0.3;
        /// <summary>录像里马上就有一只脚要落地</summary>
        static bool Lands(Play p)
        {
            for (var t = 0.05; t < 0.21; t += 0.05) if (p.Step(0, p.Tau + t * p.Rate, out _) || p.Step(1, p.Tau + t * p.Rate, out _)) return true;
            return false;
        }
        /// <summary>脚钉在地上，身子已经多走了这么远：补一步（人身上的尺寸，米）</summary>
        const double Drift = 0.22;
        /// <summary>赶远路：最后这么久留给挥拍那一段；每秒要多拖多少米才值得先跑</summary>
        const double Last = 0.45, Dragged = 1;
        /// <summary>先跑的那一段走完了，离接挥拍不到这么久（秒）：不再塞一小段脚步</summary>
        const double Shred = 0.45;
        /// <summary>擦网以后接着用手上这一拍：剩下的动作至少有等球时间的这么多，不然要慢放得像定住</summary>
        const double Keep = 0.45;
        /// <summary>身子和这一拍开头差这么多（弧度）以上，才从半路接</summary>
        const double Askew = 0.4;
        /// <summary>去接球的脚步，起点的朝向和身子差一弧度算多贵（回位的脚步是 0.6）</summary>
        const double Facing = 1.6;
        /// <summary>离网这么远（米）以后不放鱼跃：后场真人几乎不扑，跨一大步去救</summary>
        const double Deep = 4.4;
        /// <summary>还在赶路的，对手出手前这么久才收脚：和规则层一样</summary>
        const double Brake = 0.13;
        /// <summary>手最多离开原来的动作多远去够球：贴身的球把手臂收回来打，远的球伸直</summary>
        const double Stretch = 0.8;
        /// <summary>手腕最多再弯多少（弧度）</summary>
        const double Wrist = 0.7;
        /// <summary>扑出去以后，骨盆回到这么高就算站起来了</summary>
        const double Risen = 0.74;
        /// <summary>蹲着的身子撑起来：最快每秒多少米、多久撑到这么快（米/秒²）。片段自己跳得更快就照片段</summary>
        const double Climb = 1.3, Heave = 20;
        /// <summary>落脚点最多比录像里再往前多少</summary>
        const double Ahead = 0.22;
        /// <summary>一步最快多久迈完</summary>
        const double Soon = 0.14;
        /// <summary>身子往下最快多快（米/秒）、多猛（米/秒²），落地屈膝多猛；起跳最快多快、蹬得多猛。往下的是动作库里真人的上限；往上的比库里最快的 2.97、38 高一点，再低高球就够不着了</summary>
        const double Plunge = 2.75, Weight = 30, Cushion = 38, Leap = 3.4, Thrust = 45;
        /// <summary>脚跟最多抬多少（弧度）</summary>
        const double Tiptoe = 0.9, Rise = 0.06, Heel = 70;
        /// <summary>腾空的脚离大腿根最近到腿长的几成：再近真人的腿折不过去，膝盖朝哪边也定不住；从多远开始让</summary>
        const double Tuck = 0.42, Give = 0.1;
        /// <summary>玩家等球：提前多久开始往前送、送掉几成</summary>
        const double Coil = 0.2, Brink = 0.5;
        /// <summary>离地、落地前后多久（秒）开始对准踩点</summary>
        const double Aloft = 0.24;
        /// <summary>抬起来的脚往新的落点挪得多快</summary>
        const double Settle = 14;
        /// <summary>迈出去的脚最多多猛（米/秒²）；换片段时一步最多多久</summary>
        const double Fling = 120, Wait = 0.28;
        /// <summary>借别人的脚步走，每秒最多多迈多少米</summary>
        const double Haul = 2;
        /// <summary>发球：碰到球前这么久，手才松开</summary>
        const double LetGo = 0.09;

        /// <summary>每种打法能用哪几类片段、多不情愿。NaN = 不能用</summary>
        static readonly double[][] wants = Wants();
        /// <summary>后场来不及、在身侧打：真人是蹬跨出去、手臂在肩到头的高度抡过去（库里归在头顶那一组，击球点在身侧）；左边是转身背对网的高位反手</summary>
        static readonly double[] rearFore = Want((Group.Fore, 0.3), (Group.ForeNet, 0.8)), rearBack = Want((Group.BackOver, 0), (Group.Back, 0.2), (Group.BackNet, 0.6));
        static readonly double[] diveFore = Want((Group.DiveFore, 0), (Group.Fore, 3.4), (Group.ForeNet, 3.4)), diveBack = Want((Group.DiveBack, 0), (Group.Back, 3.4), (Group.BackNet, 3.4));

        static double[] Want(params (Group Group, double Cost)[] list)
        {
            var w = new double[(int)Group.Other + 1];
            Array.Fill(w, double.NaN);
            foreach (var x in list) w[(int)x.Group] = x.Cost;
            return w;
        }

        static double[][] Wants()
        {
            var w = new double[(int)Grip.Under + 1][];
            w[(int)Grip.Over] = Want((Group.Over, 0));
            w[(int)Grip.Round] = Want((Group.Over, 0.1), (Group.BackOver, 1.6));
            w[(int)Grip.BackOver] = Want((Group.BackOver, 0), (Group.Over, 2.6));
            w[(int)Grip.Fore] = Want((Group.Fore, 0), (Group.ForeNet, 0.35));
            w[(int)Grip.Back] = Want((Group.Back, 0), (Group.BackNet, 0.35));
            w[(int)Grip.ForeNet] = Want((Group.ForeNet, 0), (Group.Fore, 0.5));
            w[(int)Grip.BackNet] = Want((Group.BackNet, 0), (Group.Back, 0.5));
            w[(int)Grip.Under] = Want((Group.Back, 0.1), (Group.BackNet, 0.1), (Group.Fore, 0.3), (Group.ForeNet, 0.3));
            return w;
        }

        /// <summary>胸口到头顶之间的球：自己的头顶拍、反手高点拍也算得上（只给 3 号用）。没有对应的是 Other，谁都不要它</summary>
        static Group High(Group g) => g == Group.Over ? Group.Fore : g == Group.BackOver ? Group.Back : Group.Other;

        /// <summary>拍子上的点：离握拍点多远、偏左右多少</summary>
        static readonly (double Reach, double Aside)[] probes = { (0.14, 0), (0.24, 0), (0.34, 0), (0.42, 0.075), (0.42, -0.075), (0.5, 0.09), (0.5, -0.09), (0.6, 0) };
        /// <summary>身体的胶囊：从哪个关节到哪个关节、半径、延长多少、胖瘦看 Figure.Thick 的第几个（−1 = 不看）</summary>
        static readonly (int From, int To, double Size, double More, int Thick)[] capsules =
        {
            (Bone.RightLeg, Bone.RightShin, 0.092, 1, 3), (Bone.LeftLeg, Bone.LeftShin, 0.092, 1, 3), (Bone.RightShin, Bone.RightFoot, 0.062, 1, 4), (Bone.LeftShin, Bone.LeftFoot, 0.062, 1, 4),
            (Bone.Hips, Bone.Chest, 0.15, 1, 1), (Bone.Chest, Bone.Neck1, 0.12, 1, -1), (Bone.Neck2, Bone.Head, 0.115, 2.2, -1),
        };

        static readonly int[] feetBones = { Bone.RightFoot, Bone.LeftFoot }, legBones = { Bone.RightLeg, Bone.LeftLeg }, shinBones = { Bone.RightShin, Bone.LeftShin }, toeBones = { Bone.RightToeBase, Bone.LeftToeBase };

        // ———— 给画面和声音看的

        public readonly Figure Figure;
        /// <summary>刚踩实的步子。画面层取走以后清空</summary>
        public readonly List<Footstep> Steps = new List<Footstep>(32);
        /// <summary>启动步刚落地：两脚中间的位置（场地坐标）。画面层拿去画一下就清成 null</summary>
        public Vec? Landed;
        /// <summary>眼睛的位置（场地坐标）</summary>
        public V3 Eye;
        /// <summary>骨盆在场地上的位置：镜头跟着它</summary>
        public V3 At;
        /// <summary>第一人称：看不见自己的脸，不算表情</summary>
        public bool Near;
        /// <summary>挑动作时偏向哪一位真实球员；null = 都行</summary>
        public int? Style;
        /// <summary>发球前球拿在手里：手指捏着的地方（场地坐标）；null = 手里没球</summary>
        public Vec? Held;
        /// <summary>1 = 捏着羽毛尖；0 = 已经到拍面上了</summary>
        public double Pinch = 1;
        /// <summary>碰球那一刻拍面离球多远（米）；还没碰过是 null。测试用</summary>
        public double? Miss;
        /// <summary>碰球那一刻拍面偏了多少（场地坐标）：画面上的球从拍面出发，再并回真正的球路</summary>
        public Vec Stray;

        // ———— 自己记的

        readonly MoveLibrary lib;
        readonly Func<double> random;
        readonly Cue[] cues;
        readonly Play[] plays = { new Play(), new Play(), new Play(), new Play() };
        int turn;
        Play play;
        readonly Posture pose = new Posture(), prior = new Posture();
        readonly Seam[] seams = new Seam[Figure.Count];
        double seamAt = 9;
        /// <summary>这一格刚换了片段，姿势还没摆：新片段放多快这时候才定，定了再算接缝</summary>
        bool open;
        double openFrom, openBlend, openRate = 1;
        bool openFirst = true;
        /// <summary>这一段是为什么接上的：检查动作时看</summary>
        string why = "";
        int wasAble;
        /// <summary>这次换片段混合多久：等待、走路的混合长，脚要等混完才算落地</summary>
        double mix;
        /// <summary>上两帧真正显示的姿势（反解之前），接缝要用</summary>
        Posture now = new Posture(), before = new Posture();
        double lastDt = 1.0 / 60;
        double dropBy, dropAt = 9;
        /// <summary>身子为了够球多移的那一截：换片段时接住，慢慢还回去</summary>
        V3 lent;
        V3 slip;
        /// <summary>换片段那一刻，身子原来的速度比新片段快多少：慢慢消掉，身子不顿</summary>
        V3 surge;
        /// <summary>哪一段已经挑过往哪回了，当时玩家选的站位</summary>
        int routed = -1;
        Spot? wish;
        /// <summary>上身探出去多少</summary>
        V3 tilt;
        /// <summary>身子还欠着多少没跟上；真正在哪、多快；上一帧该在哪</summary>
        V3 behind, was, gait, meant;
        struct Foot
        {
            /// <summary>换目标那一刻：脚离新目标多远、带着多快的速度；上一帧的目标</summary>
            public V3 From, Speed, Was;
            public double T, Long;
            /// <summary>刚换了目标；还没算出新目标自己走多快</summary>
            public bool Anew, Await;
            /// <summary>上一帧是不是踩实了</summary>
            public bool Firm;
            public bool Down;
            /// <summary>补了一步，踩在哪；是哪一段里补的，0 = 没补</summary>
            public V3 Again;
            public int Extra;
            /// <summary>半路改了主意，落脚的地方跟着变了：先记着差多少，踩着的脚不动，抬起来再慢慢还</summary>
            public V3 Loan, Repay;
            /// <summary>落脚的目标自己走得多快</summary>
            public V3 Pace;
            /// <summary>跑起来补的那一步：钉在场地上的这一点</summary>
            public V3 Pin;
            public bool Pinned;
            /// <summary>补的那一步脚掌放平朝哪，放平了几成</summary>
            public Quat Flat;
            public double Laid;
        }
        readonly Foot[] feet = { new Foot { T = 9, Long = 0.24, Down = true }, new Foot { T = 9, Long = 0.24, Down = true } };
        readonly V3[] ankle = new V3[2], goals = new V3[2], bases = new V3[2], stride = new V3[2], prints = new V3[2];
        readonly Quat[] raws = new Quat[2];
        readonly double[] soften = { 0.03, 0.03 }, heels = new double[2], hoist = new double[2];
        readonly Recent<Move> recent = new Recent<Move>(7), stepped = new Recent<Move>(5);
        /// <summary>刚走过的那几段，不连着重复</summary>
        readonly Recent<Rest> walked = new Recent<Rest>(6);
        double seen = -1;
        /// <summary>上次站好的是哪一场的哪一分</summary>
        Match stoodIn;
        int stood = -1;
        double idle, swayed;
        double aloft;
        /// <summary>上一帧脚是照哪一段、哪个计划踩的</summary>
        V3 plan0, plan1, plan2;
        int planned = -1;
        int side = 1, hand = 1;
        double size = 1;
        Mood mood = Mood.Calm;
        double moodUntil;
        double blink = 2;
        double lowered, sag;
        /// <summary>骨盆上一帧画在多高、往上走得多快；片段自己上一帧多高、是哪一段</summary>
        double stands, climbs, hangs, loose;
        /// <summary>身子还没掉到该在的地方，差多高</summary>
        double hover;
        int hung = -1;
        /// <summary>握拍的手到拍面中心多远（人身上的尺寸）：拍子一直是真的大小，不跟着人缩</summary>
        double Far => lib.Reach / Rules.Style.Size;
        /// <summary>手臂短的人击球时身子往前送了几成</summary>
        double reach;
        bool fresh = true;
        /// <summary>正在出场：放多快；0 = 没在出场</summary>
        double parading;
        bool dancing;
        Move next;
        /// <summary>这一帧正好是碰到球的那一刻</summary>
        bool settle, settled;
        V3 last;
        double owed;
        /// <summary>发球时两只手往上送了几成、一共送多少，手臂短的那一截</summary>
        double sent;
        V3 up, over;
        V3 pushed;
        /// <summary>去接高球：时间比一拍动作长，先用真人的脚步走一段，到 Until（这一球飞了多久）再接挥拍那一拍</summary>
        double leadBall = -1, leadUntil;
        V3 leadTo;
        Move leadMove;
        /// <summary>对手出手那一刻人在哪（是哪一拍的）：这一拍总共能挪多远，从这里量</summary>
        double fromBall = -1;
        V3 fromSpot;
        /// <summary>刚挑的这一拍要不要先跑一段</summary>
        bool leading;
        /// <summary>跑到位以后，从“举好拍”之前这么久接上（秒）</summary>
        const double Ready0 = 0.14;
        /// <summary>高球：小跑多快（米/秒）；照自己的步子跑，快过这么多、一步迈成原来的几倍就嫌贵；等着的时候身子不稳，每秒多贵；先跑一段要赶得很，多贵；刚用过的片段多贵</summary>
        const double Jog = 2.4, Trot = 3.4, Wide = 1.3, LooseCost = 0.2, Rush = 4, Again = 1.8;
        /// <summary>能用的等待动作，挑的时候临时用</summary>
        readonly Rest[] pool, longer, owns;

        /// <summary>random 不写就每次都不一样</summary>
        public Mover(Figure figure, MoveLibrary library, Func<double> random = null)
        {
            Figure = figure;
            lib = library;
            this.random = random ?? new Seeded((uint)Environment.TickCount).Next;
            cues = library.CuesOf(figure);
            for (var i = 0; i < seams.Length; i++) seams[i] = Seam.New;
            pool = new Rest[library.Rests.Length];
            longer = new Rest[library.Rests.Length];
            owns = new Rest[library.Rests.Length];
        }

        /// <summary>最近用过的几个，新的在前</summary>
        sealed class Recent<T> where T : class
        {
            readonly T[] list;
            int count;
            public Recent(int most) => list = new T[most];

            public int Find(T x)
            {
                for (var i = 0; i < count; i++) if (ReferenceEquals(list[i], x)) return i;
                return -1;
            }
            public void Add(T x)
            {
                if (count < list.Length) count++;
                for (var i = count - 1; i > 0; i--) list[i] = list[i - 1];
                list[0] = x;
            }
            public void Drop()
            {
                for (var i = 1; i < count; i++) list[i - 1] = list[i];
                count--;
            }
            public void Clear() => count = 0;
        }

        /// <summary>换一场、庆祝完：从头来</summary>
        public void Reset()
        {
            play = null;
            parading = 0;
            if (dancing)
            {
                Figure.RootScale = new V3(1, 1, 1) * size;
                dancing = false;
            }
            recent.Clear();
            fresh = true;
            Steps.Clear();
            mood = Mood.Calm;
            moodUntil = 0;
            lift = null;
        }

        /// <summary>捏脸时换了一样：冲你乐一下</summary>
        public void Grin(double clock)
        {
            mood = Mood.Happy;
            moodUntil = clock + 0.7;
        }

        readonly Posture rallyPose = new();
        Clip lift;
        double pointAt;
        public void React(bool won, double clock, CheerLibrary cheers = null)
        {
            lift = won ? cheers?.RallyLift : null;
            pointAt = clock;
            mood = won ? Mood.Happy : Mood.Tired;
            moodUntil = clock + 2.4;
        }

        /// <summary>这段动作不是自己的，要多花多少：先用自己的，不够再借。3 号（玩家那个人）和 4 号（女选手）的动作不借给别人</summary>
        double Strange(int clip, double cost)
        {
            var by = lib.Clips[clip].Who;
            if (by == 3 || by == 4) return Style == by ? 0 : 99;
            if (by == 5) return Style == 3 || Style == 4 ? cost : 0;
            return Style == null || by == Style ? 0 : cost;
        }

        /// <summary>玩家那个人，用的是他自己的动作</summary>
        bool Own(int clip) => Style == 3 && lib.Clips[clip].Who == 3;

        /// <summary>轮到的那一份，还没填</summary>
        Play Spare()
        {
            turn++;
            return plays[turn % plays.Length];
        }
        Play Start(Move m, double tau)
        {
            var p = Spare();
            p.Begin(turn, lib, m, tau);
            return p;
        }
        Play Start(Rest r, double tau)
        {
            var p = Spare();
            p.Begin(turn, lib, r, tau);
            p.Hit = true;
            return p;
        }

        // ———— 出场、庆祝

        /// <summary>出场：真人朝网走过来的那几段，走完正好停在自己的位置上。pick 换着用，两个人走得不一样。返回走几秒</summary>
        public double Parade(Fighter f, int pick)
        {
            Reset();
            var n = 0;
            foreach (var x in lib.Rests) if (Walks(x)) n++;
            pick %= n;
            Rest r = null;
            foreach (var x in lib.Rests)
            {
                if (!Walks(x) || pick-- > 0) continue;
                r = x;
                break;
            }
            // 有的一开头还在从弓步里站起来：从站直了的那一刻开始放
            var from = lib.Clips[r.S];
            from.Sample(r.To, pose);
            var up = pose.Hips.Y * 0.965;
            var t = r.From;
            for (; t < r.To - 1; t += 1.0 / 60)
            {
                from.Sample(t, pose);
                if (pose.Hips.Y > up) break;
            }
            var p = Start(r, t);
            side = f.Side;
            hand = f.Body.Hand;
            size = Abs(Figure.RootScale.Y);
            p.Clip.Sample(r.To, pose);
            p.D0 = p.D1 = p.D2 = (Spot(f.Home) - pose.Hips).Flat();
            Cut(p);
            fresh = false;
            // 走得短的放慢一点：来得及看清是谁
            var time = Max(ParadeLeast, r.To - t);
            parading = (r.To - t) / time;
            return time;
        }
        bool Walks(Rest r) => r.Kind == RestKind.After && Strange(r.S, 0) < 1 && r.GoZ > 0.9 && r.To - r.From > 1.5 && Abs(r.Yaw0) < 0.55 && Abs(r.Yaw1) < 0.55;

        /// <summary>
        /// 庆祝、落寞：姿势和脚步都照片段，站在 (x, z)（场地坐标）、面朝 yaw（弧度，0 = 朝 +z）。
        /// beat 是从开始到现在几拍；bob 是跟着拍子一伸一缩多少，动画片里的那种弹。表情由画面层自己画
        /// </summary>
        public void Cheer(CheerLibrary cheers, Dance d, double beat, double x, double z, double yaw, int hand, double bob = 0)
        {
            var a = Figure;
            dancing = true;
            size = a.Height / 1.775 * Rules.Style.Size;
            // 拍点上压低、变宽，拍子中间弹高
            var up = 1 - bob * Cos(2 * Pi * beat);
            var wide = Math.Sqrt(up);
            a.RootScale = new V3(size * hand / wide, size * up, size / wide);
            a.RootYaw = yaw;
            a.RootAt = new V3(x, 0, z);
            var turns = beat / d.Beats;
            cheers.Clips[d.S].Sample((turns - Floor(turns)) * d.Long, pose);
            Array.Copy(pose.Q, a.Rot, Figure.Count);
            a.Pos[0] = pose.Hips;
            a.Fit();
            for (var k = 0; k < 2; k++) Tread(k, a.Trod[k], 0);
            a.RacketRot = a.Rot[Bone.RightHand] * lib.Racket;
            a.Apply();
            double s = Sin(yaw), c = Cos(yaw);
            double px = pose.Hips.X * hand * size, pz = pose.Hips.Z * size;
            At = new V3(x + px * c + pz * s, pose.Hips.Y * size, z - px * s + pz * c);
        }

        // ———— 场地坐标 ↔ 人自己的坐标（x = 自己的左、z 朝网、网在 0；左手的人镜像）

        V3 Local(in Vec p) => new V3(-side * hand * p.X / size, p.Y / size, -side * p.Z / size);
        V3 Spot(in Spot s) => new V3(-s.R * hand / size, 0, -s.D / size);
        Vec Court(in V3 p) => new Vec(p.X * -side * hand * size, p.Y * size, p.Z * -side * size);

        // ———— 挑片段

        Move Choose(in V3 goal, double[] want, double have, in V3 here, double after, bool hard, double most, bool leap, bool glide, in V3 from = default, double whole = 0)
        {
            leading = false;
            Move best = null;
            var low = double.PositiveInfinity;
            foreach (var m in lib.Moves)
            {
                var own = Own(m.S);
                var kind = want[(int)m.Group];
                if (double.IsNaN(kind) && ReferenceEquals(want, rearFore) && m.Group == Group.Over && m.H <= 2.3 && m.At.X < -0.55) kind = 0;
                if (double.IsNaN(kind) && own)
                {
                    if (goal.Y > 1.7 && m.H - goal.Y < 0.45) kind = want[(int)High(m.Group)];
                    // 自己有一拍是往右前方跑、反手挑起来的：右边网前的低球也给它
                    else if (m.Group == Group.BackNet && m.GoX + m.At.X < -0.3 && goal.Y < 1) kind = want[(int)Group.ForeNet];
                }
                if (double.IsNaN(kind)) continue;
                var need = m.T1 - m.T0;
                var gx = goal.X - m.At.X - here.X;
                var gz = goal.Z - m.At.Z - here.Z;
                var tall = goal.Y - m.H;
                var miss = Hypot(gx - m.GoX, gz - m.GoZ);
                // 够高了往下补容易，不够高往上补难。自己站着打的那几拍量过：高二十厘米以内拍面都够得到球，再高就差得远
                var lift = m.Jump > 0.05 ? Max(0, tall - 0.1) * 2 : own ? Max(0, tall - 0.2) * 10 : Max(0, tall - 0.1) * 6;
                var cost = kind + Abs(tall) * 2.4 + lift + Max(0, tall - 0.55) * 8;
                // 一段放到底：要多挪多远（挪到头也够不着的，不挑）、时间合不合适。片段短、要多挪的又远，就会像被拖着走：超过每秒一米就很贵
                var chase = miss * 1.05 + Max(0, miss - most * (m.Dive ? Fly : 1)) * 5 + Max(0, miss / Max(0.15, Min(have, need / Slow)) - 1) * 0.9;
                chase += m.Loose < 9 && have > need ? (have - need) * m.Loose * LooseCost : Abs(Log(need / Max(0.25, have))) * 0.9;
                var ahead = false;
                if (glide && m.Loose < 9)
                {
                    // 高球：先借别人的脚步跑到球底下，再接这一段举着拍等。只看等得稳不稳，不看它自己跑了多远
                    var tail = m.T1 - m.Hold + Ready0;
                    var way = Hypot(gx, gz);
                    var time = have - tail;
                    if (time > 0.3)
                    {
                        var walk = 0.45 + Max(0, time - way / Jog - 0.2) * m.Loose * LooseCost + Max(0, way / time - 2.6) * Rush;
                        // 自己的步子要跑得很赶、迈得很大才到得了，也算贵
                        var pace = Pacing(lib.Clips[m.S], Max(m.T0, m.T1 - have * 1.32), m.Hold, way, out var wide);
                        chase += Max(0, wide - Wide) * 2 + Max(0, pace - Max(Trot, way / time)) * 0.6;
                        ahead = walk < chase;
                        if (ahead) chase = walk;
                    }
                }
                cost += chase;
                if (whole > 0)
                {
                    // 从对手出手那一刻算，真人这点时间挪不了这么远：这一拍够得不够长，宁可换够得长的
                    double ax = goal.X - m.At.X - from.X, az = goal.Z - m.At.Z - from.Z, all = Hypot(ax, az);
                    cost += Max(0, all - Ground(whole, all > 0.01 ? az / all : 0)) * Beyond;
                }
                cost += Abs(m.PosZ + m.GoZ + m.At.Z - goal.Z) * 0.08;
                if (after > 0) cost += (m.T2 > 0 ? Abs(Log((m.T2 - m.T1) / after)) : 1.6) * 0.25;
                // 挑启动步看得清的
                cost += 0.4 * (1 - Min(1, m.Hop / 0.14)) + 0.4 * (1 - Min(1, m.NextHop / 0.16));
                if (hard && m.Flick) cost += 0.4;
                // 跳不跳是定好的：要跳就挑跳得明显的，不跳就挑脚下稳的
                if (goal.Y > 1.95) cost += leap ? Max(0, 0.25 - m.Jump) * 6 : Max(0, m.Jump - 0.1) * 4;
                // 进攻型和控制型的人，动作不一样
                cost += Strange(m.S, 1);
                var used = recent.Find(m);
                // 自己的就那么几拍，轮着来，别老是同一拍
                if (used >= 0) cost += own || m.Loose < 9 ? Again - used * Again * 0.1 : 0.55 - used * 0.06;
                if (cost < low)
                {
                    low = cost;
                    best = m;
                    leading = ahead;
                }
            }
            if (best != null) recent.Add(best);
            return best;
        }

        /// <summary>不去够球的话，碰球那一刻拍面在哪。先把 pose 摆到碰球那一刻</summary>
        void Face(Play p)
        {
            p.Sweet = new V3(pose.Hips.X + p.Move.At.X, p.Move.H, pose.Hips.Z + p.Move.At.Z) + p.D1;
            // 人缩小了、拍子没缩：拍面比动作里远一截
            if (Rules.Style.Size != 1) p.Sweet += new V3(0, Far - lib.Reach, 0).Turn(pose.Q[Bone.RightHand] * lib.Racket);
        }

        /// <summary>换片段的这一格才知道新片段要放多快（赶时间就快、到位等就慢）：速度差按定下来的快慢重算。
        /// 以前新片段先照原速接上，再在零点零几秒里变到该有的快慢，每回换片段都一顿</summary>
        void Rejoin(Play p)
        {
            var from = openFrom;
            var blend = openBlend;
            p.Clip.Sample(from - lastDt * p.Rate, prior);
            p.Clip.Sample(from, pose);
            for (var i = 0; i < Figure.Count; i++)
            {
                var back = pose.Q[i].Inverse();
                seams[i].Set(now.Q[i] * back, before.Q[i] * prior.Q[i].Inverse(), lastDt, blend, i >= Bone.LeftLeg || (i >= Bone.RightLeg && i <= Bone.RightToeBase) ? blend : Max(blend, 0.45));
            }
            var d = p.Shift(from);
            double x = pose.Hips.X + d.X, z = pose.Hips.Z + d.Z;
            p.Clip.Sample(from + 0.03, pose);
            var e = p.Shift(from + 0.03);
            surge = new V3((now.Hips.X - before.Hips.X) / lastDt - ((pose.Hips.X + e.X - x) / 0.03) * p.Rate, 0, (now.Hips.Z - before.Hips.Z) / lastDt - ((pose.Hips.Z + e.Z - z) / 0.03) * p.Rate).ClampLength(0, 3);
        }

        /// <summary>换到另一拍：现在的姿势和新姿势的差记下来，慢慢消掉</summary>
        void Cut(Play p, double blend = Blend)
        {
            var first = fresh || play == null;
            play = p;
            mix = p.Move.Group == Group.Rest ? blend : 0;
            // 新片段在这一格之前是什么样：两边的速度都要算进去，接上那一刻才不会顿
            p.Clip.Sample(p.Tau - lastDt * p.Rate, prior);
            p.Clip.Sample(p.Tau, pose);
            seamAt = 0;
            open = true;
            openFrom = p.Tau;
            openBlend = blend;
            openRate = p.Rate;
            openFirst = first;
            for (var i = 0; i < Figure.Count; i++)
            {
                if (first) seams[i].Clear();
                else
                {
                    var back = pose.Q[i].Inverse();
                    seams[i].Set(now.Q[i] * back, before.Q[i] * prior.Q[i].Inverse(), lastDt, blend, i >= Bone.LeftLeg || (i >= Bone.RightLeg && i <= Bone.RightToeBase) ? blend : Max(blend, 0.45));
                }
            }
            dropBy = first ? 0 : now.Hips.Y - pose.Hips.Y;
            dropAt = first ? 9 : 0;
            if (first) slip = surge = default;
            else
            {
                var d = p.Shift(p.Tau);
                double x = pose.Hips.X + d.X, z = pose.Hips.Z + d.Z;
                slip = new V3(now.Hips.X - x, 0, now.Hips.Z - z) + lent;
                p.Clip.Sample(p.Tau + 0.03, pose);
                var e = p.Shift(p.Tau + 0.03);
                surge = new V3((now.Hips.X - before.Hips.X) / lastDt - (pose.Hips.X + e.X - x) / 0.03, 0, (now.Hips.Z - before.Hips.Z) / lastDt - (pose.Hips.Z + e.Z - z) / 0.03).ClampLength(0, 3);
                p.Clip.Sample(p.Tau, pose);
            }
            tilt = default;
            for (var i = 0; i < 2; i++)
            {
                feet[i].T = first ? 9 : 0;
                feet[i].Anew = !first;
                if (first) (feet[i].Pinned, feet[i].Extra, feet[i].Laid) = (false, 0, 0);
            }
        }

        // ———— 每一帧

        public void Update(double dt, Match match, Fighter f)
        {
            side = f.Side;
            hand = f.Body.Hand;
            size = Abs(Figure.RootScale.Y);
            Figure.RootScale.X = size * hand;
            Figure.RootYaw = f.Side == 1 ? Math.PI : 0;
            Figure.RootAt = default;

            if (parading != 0) play.Tau = Min(play.Until, play.Tau + dt * parading);
            else
            {
                Direct(match, f);
                if (!settle) Pace(dt, match, f);
            }
            Compose(dt, match, f);
            Express(dt, match, f);
            lastDt = dt > 0 ? dt : lastDt;
        }

        /// <summary>正在演哪一段、放多快：检查动作时看</summary>
        public string Playing => play == null ? "" : $"{play.Move.Group}/{play.Move.Kind}-{play.Clip.Id} ×{play.Rate:F1} 换了{seamAt:F2} 到{play.Tau - play.Move.T1:F2}/{play.Until - play.Move.T1:F2} 因{why}";

        /// <summary>这一段比真人多拖了多快（米/秒）：跑去、回位。没在打球是 false。检查动作时看</summary>
        public bool Drag(out int clip, out double go, out double back)
        {
            clip = 0;
            go = back = 0;
            var p = play;
            if (p == null || p.Move.Group == Group.Rest) return false;
            clip = p.Move.S;
            var tc = p.Move.T1;
            go = p.Move.Group == Group.Home ? 0 : V3.Distance(p.D1, p.D0) / Max(0.1, tc - p.From);
            back = V3.Distance(p.D2, p.D1) / Max(0.1, p.Until - tc);
            return true;
        }

        /// <summary>现在放映的快慢</summary>
        public double Speed => play == null ? 1 : play.Rate;
        /// <summary>手上这一段放到离碰球还差多少秒（片段里的时间，负的是还没碰到）。检查动作时看：Speed 是名义上的快慢，架着拍等的时候片段其实停着</summary>
        public double ToHit => play == null ? double.NaN : play.Tau - play.Move.T1;

        /// <summary>离这一拍的击球还有（负）/ 过了（正）多久，秒</summary>
        public double SinceHit => play == null ? 9 : play.Tau - play.Move.T1 + (play.Move.Group == Group.Home ? 1 : 0);

        /// <summary>这只脚现在踩实了没有。0 = 右脚，1 = 左脚</summary>
        public bool Planted(int k) => feet[k].Down && feet[k].T > feet[k].Long;

        /// <summary>该演哪一段</summary>
        void Direct(Match match, Fighter f)
        {
            var receiving = match.Phase == Phase.Rally && match.Hitter != f.Side;
            if (match.Phase == Phase.Ready)
            {
                Ready(match, f);
                return;
            }
            if (match.Phase != Phase.Rally || !receiving) Relax(match);
            // 跑到一半决定起跳，也要重新挑
            var ball = match.HitAt + (f.Leap != 0 ? 0.0005 : 0);
            if (!receiving || seen == ball) return;
            var here = now.Hips;
            // 电脑一起跑就想好了怎么打，那不算在挥：离碰球还早，接着跑
            var free = f.Swing == null || f.Swing.Value.T - match.Since > Last;
            if (leadBall == ball && f.Contact != null && free && match.Since < leadUntil)
            {
                if (play.Tau < play.Until - 0.02) return;
                // 这一段走完了，还没到时候：再走一段。只差一点就不塞碎步了，直接接挥拍，多出来的时间在举拍等球里用掉
                var more = leadUntil - match.Since;
                if (more > Shred)
                {
                    why = "续走";
                    Walk(leadTo, more, false);
                    return;
                }
                leadUntil = match.Since;
            }
            var first = leadBall != ball;
            var turned = Abs(ball - seen) < 0.001 ? "变" : wasAble == 0 ? "" : (f.Contact != null) == (wasAble > 0) ? "重" : "改";
            wasAble = f.Contact != null ? 1 : -1;
            seen = ball;
            // 对手出手了：挑一拍
            var able = f.Contact != null;
            var c = f.Contact.GetValueOrDefault();
            var flight = match.Flight;
            var t = able ? c.T : Max(0.3, flight.End - 0.06);
            var p = able ? c.P : PhysicsRules.At(flight, t).P;
            var goal = Local(p);
            var have = Max(0.2, t - match.Since - (match.Demo == null && f.Side == 1 ? 0.06 : 0));
            // 够不着的杀球也会扑一下
            var left = goal.X > here.X;
            var lunge = Abs(p.Z) > Deep ? false : able ? f.Dive && p.Y < 1.05 : Hypot(match.ShuttleV.X, match.ShuttleV.Z) > 24 && Abs(goal.X - here.X) > 0.7;
            // 发球和接发不鱼跃
            if (match.Shots.Count <= 2) lunge = false;
            var rear = able && Abs(p.Z) > Deep && p.Y < 1.95;
            var want = lunge ? (left ? diveBack : diveFore) : rear && c.Grip == Grip.Fore && p.Y >= 1.2 ? rearFore : rear && c.Grip == Grip.Back && p.Y >= 1.5 ? rearBack : wants[(int)(able ? c.Grip : p.Y > 1.9 ? Grip.Over : left ? Grip.Back : Grip.Fore)];
            // 片段本来就在跑，这是在它上面再多挪多少：扑出去、咬牙追的时候步子更大
            var most = (able ? (f.Dive ? 3.6 : 2.4 + 1.2 * Clamp01(f.Burst - 1)) : 0.5) * Min(1.6, have) * Clamp(have / 0.35, 0.5, 1) / Rules.Style.Size;
            // 擦网：球换了路线，可人已经在挥了。接着用手上这一拍去够，不从头换一个动作
            var old = play;
            var same = match.Tumbling && able && old != null && !old.Hit && !old.Move.Dive && old.Move.Group != Group.Rest && old.Move.Group != Group.Home && old.Move.Group != Group.Serve && old.Move.T1 - old.Tau > have * Keep && (first || leadMove == null);
            if (same) leading = false;
            if (fromBall != match.HitAt)
            {
                fromBall = match.HitAt;
                fromSpot = here.Flat();
            }
            var whole = match.Since + have;
            var m = same ? old.Move : first || leadMove == null ? Choose(goal, want, have, here, 1, able && c.Incoming > 30, most, f.Leap > 0, first && able && free, fromSpot, able ? whole : 0) : leadMove;
            var high = m.Loose < 9 && able;
            // 骨盆要到哪：球减去这一拍的击球点。从对手出手那一刻算，真人挪不了那么远的，就停在真人到得了的地方，手去够
            double dx = goal.X - m.At.X, dz = goal.Z - m.At.Z;
            if (able)
            {
                double ax = dx - fromSpot.X, az = dz - fromSpot.Z, all = Hypot(ax, az);
                var reach = Ground(whole, all > 0.01 ? az / all : 0);
                if (all > reach)
                {
                    dx = fromSpot.X + ax * (reach / all);
                    dz = fromSpot.Z + az * (reach / all);
                }
            }
            // 要跑一段的球，不放录像里站着没动的那个开头。先跑过一段的，直接接举拍等球
            var set0 = !first && leadMove != null ? m.Hold - Ready0 : same ? old.Tau : Turned(m, Hypot(dx - here.X, dz - here.Z) > 0.7 ? Stir(m) : m.T0);
            leadMove = null;
            var need = m.T1 - set0;
            var spare = have - need / 0.9;
            // 离得远：这一段自己走得太少，全靠拖就成了一步滑过去。先借真人跑动的步子赶一段，最后这点时间再接挥拍
            if (leading && free)
            {
                // 高球：一口气跑到球底下，剩下的时间举着拍等
                lib.Clips[m.S].Walk(m.Hold, out var hx, out var hz);
                lib.Clips[m.S].Walk(m.T1, out var tx, out var tz);
                var under = new V3(dx, 0, dz) - new V3(tx - hx, 0, tz - hz).ClampLength(0, Play.Step0);
                var way = (under - here).Flat().Length;
                var tail = m.T1 - m.Hold + Ready0;
                // 已经跑到了：时间不多就直接架拍等，不再垂着拍子倒脚步。还要等很久的也只接一段，不一小段一小段地换
                var wait = have - tail;
                var there = !first && way <= 0.35;
                if (wait > (first ? 0.3 : there ? 0.9 : 0.6))
                {
                    var run = there ? wait - 0.5 : Clamp(way / Jog + 0.2, 0.3, wait);
                    why = first ? "高球先跑" : "高球再等";
                    if (Walk(under, run, false))
                    {
                        leadMove = m;
                        seen = -1;
                        leadBall = ball;
                        leadUntil = match.Since + run;
                        leadTo = under;
                        return;
                    }
                }
            }
            if (first && !same && able && free && !m.Dive && have > Last + 0.3)
            {
                double gx = dx - here.X, gz = dz - here.Z;
                if (Hypot(gx - m.GoX, gz - m.GoZ) > Dragged * have)
                {
                    var from = Max(set0, m.T1 - Last);
                    var clip = lib.Clips[m.S];
                    clip.Walk(from, out var ax, out var az);
                    clip.Walk(m.T1, out var bx, out var bz);
                    var to = Toward(here, dx, dz, Hypot(bx - ax, bz - az));
                    why = "远先走";
                    if (Walk(to, have - Last, false))
                    {
                        recent.Drop();
                        seen = -1;
                        leadBall = ball;
                        leadUntil = match.Since + have - Last;
                        leadTo = to;
                        return;
                    }
                }
            }
            if (first && !same && able && free && !m.Dive && !high && spare > 0.26)
            {
                // 球飞得高：不慢放，先走过去一部分，剩下的留给挥拍那一拍自己走
                recent.Drop();
                seen = -1;
                leadBall = ball;
                leadUntil = match.Since + spare;
                leadTo = Toward(here, dx, dz, Hypot(m.GoX, m.GoZ));
                why = "有空先走";
                Walk(leadTo, spare, false);
                return;
            }
            // 时间不够就从中间接，时间多就晚点起动
            var skip = Max(0, need - have * 1.32);
            why = (same ? "擦网接着挥" : first ? "挥拍" : "接挥拍") + turned + (f.Leap != 0 ? "跳" : "") + (able ? "" : "够不着") + (lunge ? "扑" : "");
            var q = Start(m, set0 + skip);
            q.Clip.Sample(q.Tau, pose);
            q.D0 = (here - pose.Hips).Flat();
            q.Clip.Sample(m.T1, pose);
            q.Target = goal;
            q.D1 = new V3(dx - pose.Hips.X, 0, dz - pose.Hips.Z);
            // 够不到的球：尽力追，但不滑过去。这么点时间里真人最多能挪多远，就挪多远
            var go = (pose.Hips + q.D1 - here).Flat();
            var far = Ground(match.Since + have, go.Length > 0.01 ? go.Z / go.Length : 0) * (able ? 1 : 0.8);
            if (go.Length > far) q.D1 += go * (far / go.Length - 1);
            Face(q);
            q.D2 = q.D1;
            // 刚从地上爬起来：接得慢一点
            Cut(q, here.Y < 0.55 ? 0.34 : have < 0.45 ? 0.17 : Blend);
        }

        /// <summary>借这一段从 a 到 b 的步子走 way 米：跑得最急的那一截有多快（米/秒）；wide = 一步要迈成原来的几倍</summary>
        static double Pacing(Clip clip, double a, double b, double way, out double wide)
        {
            const int n = 20;
            clip.Walk(a, out var px, out var pz);
            double all = 0, most = 0;
            double p1 = 0, p2 = 0, p3 = 0;
            for (var i = 1; i <= n; i++)
            {
                clip.Walk(a + (b - a) * i / n, out var x, out var z);
                var d = Hypot(x - px, z - pz);
                (px, pz) = (x, z);
                all += d;
                most = Max(most, d + p1 + p2 + p3);
                (p3, p2, p1) = (p2, p1, d);
            }
            wide = way / Max(0.35, all);
            return most / Max(0.01, all) * way / Max(0.01, (b - a) * 4 / n);
        }

        /// <summary>这一拍录像里的人从什么时候开始真的动了</summary>
        /// <summary>人已经侧过身了（比如接发球的站姿）：这一拍开头那段“从正面转成侧身”不放，从朝向对得上的那一刻接。不然会先转回正面、再转一次</summary>
        double Turned(Move m, double set)
        {
            var end = m.Hold - Ready0;
            if (m.Loose >= 9 || end < set + 0.1) return set;
            var clip = lib.Clips[m.S];
            var yaw = MoveLibrary.YawOf(now.Q[0]);
            clip.Sample(set, pose);
            var y0 = MoveLibrary.YawOf(pose.Q[0]);
            var off = Atan2(Sin(yaw - y0), Cos(yaw - y0));
            if (Abs(off) < Askew) return set;
            for (var t = set + 0.05; t < end; t += 0.05)
            {
                clip.Sample(t, pose);
                var y = MoveLibrary.YawOf(pose.Q[0]);
                var d = Atan2(Sin(yaw - y), Cos(yaw - y));
                if (d * off <= 0 || Abs(d) < 0.15) return t;
            }
            return set;
        }

        double Stir(Move m)
        {
            var clip = lib.Clips[m.S];
            clip.Walk(m.T0, out var x, out var z);
            var t = m.T0;
            for (; t < m.T1 - 0.6; t += 1.0 / 30)
            {
                clip.Walk(t + 0.1, out var ax, out var az);
                if (Hypot(ax - x, az - z) > 0.12) break;
            }
            return t;
        }

        /// <summary>先走一段走到哪：在人和击球站位的直线上，离站位还剩 rest。本来就这么近就原地等，不为了凑那一拍自己的跑动先往反方向走</summary>
        static V3 Toward(in V3 here, double x, double z, double rest)
        {
            double dx = here.X - x, dz = here.Z - z;
            var far = Hypot(dx, dz);
            // 离得远就不能干站着：再怎么也先走掉一截
            var k = Min(far > 0.7 ? 0.55 : 1, rest / Max(1e-6, far));
            return new V3(x + dx * k, 0, z + dz * k);
        }

        /// <summary>对手出手后 t 秒碰球，这一路身子最多挪多远：真人最快挪多远，就是多远。way = 1 往网前，−1 往后退</summary>
        double Ground(double t, double way)
        {
            double front = Real(RealFront, t, 3.6), back = Real(RealBack, t, 2.4);
            return (back + (front - back) * (0.5 + 0.5 * way)) / size;
        }

        /// <summary>
        /// 真人最快：从对手出手起，骨盆最多挪了多远（米），每 0.2 秒一个数。动作库里顶尖男单最快的几拍：
        /// 往网前一条、往后退一条，横着走在两者中间；表以外照最后的速度接着走
        /// </summary>
        static readonly double[] RealFront = { 0, 0.61, 1.2, 1.98, 2.73, 3.35 };
        static readonly double[] RealBack = { 0, 0.44, 0.97, 1.44, 1.99, 2.58, 3, 3.39 };

        static double Real(double[] line, double t, double more)
        {
            var i = t / 0.2;
            var n = line.Length - 1;
            if (i >= n) return line[n] + (t - n * 0.2) * more;
            var k = (int)Floor(i);
            return line[k] + (line[k + 1] - line[k]) * (i - k);
        }

        /// <summary>发球前：站好，等着，要发了就接到发球（或者接发的起跳）</summary>
        void Ready(Match match, Fighter f)
        {
            // 每一分都要重新站位：发球直接得分时，发球的人这一分没接过球，光看 seen 会以为已经站好了。
            // 网页认的是规则层每一分新给的那个站位，这里没有对象可认，认第几场、第几分
            var rally = match.Score(1) + match.Score(-1);
            if (fresh || seen != -2 || stood != rally || !ReferenceEquals(stoodIn, match))
            {
                seen = -2;
                stood = rally;
                stoodIn = match;
                fresh = true;
                var home = Spot(f.Home);
                var serving = match.Server == f.Side;
                // 站着等的那一段，后面要接得上发球或接发的起跳；长的更像在等
                int n = 0, many = 0, mine = 0;
                foreach (var x in lib.Rests)
                {
                    if (!(Strange(x.S, 0) < 1) || x.Next == null || x.Kind != (serving ? RestKind.Serve : RestKind.Wait) || (serving && !(x.Next.H < 1.25 && x.Next.Hand < 0.3))) continue;
                    pool[n++] = x;
                    if (x.To - x.From > 2) longer[many++] = x;
                    if (Own(x.S)) owns[mine++] = x;
                }
                // 是自己的动作就多用自己的
                var r = mine > 0 && random() < 0.7 ? Pick(owns, mine) : many > 0 && random() < 0.8 ? Pick(longer, many) : Pick(pool, n);
                var q = Start(r, r.From);
                q.Clip.Sample(q.Tau, pose);
                q.D0 = (home - pose.Hips).Flat();
                if (serving)
                {
                    var m = r.Next;
                    q.Clip.Sample(m.T1, pose);
                    q.Target = Local(match.ShuttleP);
                    q.D0 = new V3(q.Target.X - m.At.X - pose.Hips.X, 0, q.Target.Z - m.At.Z - pose.Hips.Z);
                }
                q.D1 = q.D2 = q.D0;
                next = r.Next;
                idle = random() * (r.To - r.From);
                Cut(q);
                fresh = false;
            }
            var p = play;
            if (match.Serving is Serving s && p.Move.Group == Group.Rest && next != null)
            {
                // 要发球了：从等待接到发球动作（对方接到起跳前），同一段比赛里接着往下放
                var m = next;
                var left = Max(0.05, s.At - match.Clock);
                var q = Start(m, m.Group == Group.Serve ? m.T1 - left : Max(p.Clip.T0, m.T0 - left));
                q.D0 = q.D1 = q.D2 = p.D0;
                q.Target = p.Target;
                if (Rules.Style.Size != 1 && m.Group == Group.Serve)
                {
                    q.Clip.Sample(m.T1, pose);
                    Face(q);
                }
                Cut(q, 0.16);
            }
        }

        Rest Pick(Rest[] list, int n) => list[(int)Floor(random() * n)];

        /// <summary>这一分结束了：把手上的动作做完，再像真人一样转身走开，不停在原地</summary>
        void Relax(Match match)
        {
            var p = play;
            if (p == null || (match.Phase != Phase.Dead && match.Phase != Phase.Over)) return;
            var tc = p.Move.T1;
            if (p.Move.Group == Group.Rest ? p.Tau < p.Until - 0.06 : p.Move.Dive ? p.Tau < p.Until - 0.05 && (p.Hit || p.Tau < tc) : p.Hit && p.Tau < Min(tc + 0.45, p.Until - 0.08)) return;
            Stroll();
        }

        /// <summary>
        /// 收完拍了，离对手出手还有 left 秒：还差多远、还剩多久、现在什么姿势，照这三样挑一段真人的脚步接上。
        /// 一段走不完就再接一段；到位了也接着小步调整，不会站住
        /// </summary>
        void Recover(Match match, Fighter f, double left)
        {
            var to = Spot(match.Bound(f, left));
            var time = left - Hop;
            // 离得远：先赶路，一直跑到对手快出手，不站住等启动步
            var run = left > Brake + 0.12 && (to - now.Hips).Flat().Length > 2.4 * Max(0, time);
            if (!run && time < 0.12) return;
            routed = play.Id;
            wish = f.Wish;
            why = run ? "回位跑" : "回位";
            Walk(to, run ? left - Brake : time, true, run);
        }
        static bool Same(in Spot? a, in Spot? b) => a.HasValue == b.HasValue && (!a.HasValue || (a.Value.R == b.Value.R && a.Value.D == b.Value.D));

        /// <summary>这一段脚步合不合适：go = 它走了多远，length = 它有多长</summary>
        static double Fit(double needX, double needZ, double goX, double goZ, double length, bool hop, bool home, double T, double quick)
        {
            var end = (hop || !home) && T - length < 0.2;
            var time = end ? T : length;
            var rate = length / time;
            if ((!end && T - length < 0.14) || rate > 1.35) return double.PositiveInfinity;
            var part = Min(1, time / quick);
            var drag = Hypot(needX * part - goX, needZ * part - goZ) / time;
            return drag * 1.1 + Max(0, drag - 0.7) * 4 + (end ? Abs(Log(rate)) * 0.9 : 0) + (end ? home ? 0 : Max(0, Min(T, Whole) - length) * Chop : 0.12 + (home ? Max(0, 0.45 - length) * 1.2 : Max(0, Whole - length) * Chop));
        }

        /// <summary>用真人的脚步走到 to，一共有 T 秒。home = 回位：最后要接上启动步；run = 离得远，来不及做启动步，一直跑</summary>
        bool Walk(in V3 to, double T, bool home, bool run = false)
        {
            var p = play;
            var here = now.Hips;
            var need = (to - here).Flat();
            var a = Figure;
            var dt = Max(1e-3, lastDt);
            var yaw = MoveLibrary.YawOf(now.Q[0]);
            double vx = (here.X - before.Hips.X) / dt, vz = (here.Z - before.Hips.Z) / dt;
            V3 right = Off(a, Bone.RightFoot), left = Off(a, Bone.LeftFoot), grip = Off(a, Bone.RightHand);
            // 真人打完是马上跑回去，不会匀着时间慢慢挪
            var distance = need.Length;
            var quick = home ? Min(T, Max(0.3, distance / Homing)) : T;
            Move best = null;
            double bestT = 0, bestEnd = 0, bestX = 0, bestZ = 0;
            var bestHop = false;
            var low = double.PositiveInfinity;
            if (home && !run && p.Tau < p.Until - Hop - 0.1 && p.Move.T2 > 0)
            {
                // 就用同一段接着放，不用换
                p.Clip.Sample(p.Until - Hop, pose);
                double ex = pose.Hips.X, ez = pose.Hips.Z;
                p.Clip.Sample(p.Tau, pose);
                bestX = ex - pose.Hips.X;
                bestZ = ez - pose.Hips.Z;
                double still = 0, wave = p.Move.Group == Group.Serve ? p.Move.Wave : 0;
                for (var i = p.Move.CueFrom; i < p.Move.CueTo; i++)
                {
                    if (!(cues[i].T >= p.Tau - 0.03)) continue;
                    still = cues[i].Still;
                    wave = cues[i].Wave;
                    break;
                }
                low = Fit(need.X, need.Z, bestX, bestZ, p.Until - Hop - p.Tau, true, home, T, quick) - 0.15 + (distance > Home ? still * StillCost : (1 - still) * Calm) + wave * WaveCost;
                // 发球那段录像的后半截是真人扑下去接下一拍，这里没有那一拍，别跟着趴下去
                if (a.Skeleton.Pop && p.Move.Group == Group.Serve)
                {
                    var least = here.Y;
                    for (var t = p.Tau; t < p.Until - Hop; t += 0.04)
                    {
                        p.Clip.Sample(t, pose);
                        least = Min(least, pose.Hips.Y);
                    }
                    low += Max(0, here.Y - least - 0.08) * 9;
                }
                best = p.Move;
                bestT = p.Tau;
                bestEnd = p.Until - Hop;
                bestHop = true;
            }
            for (var i = 0; i < cues.Length; i++)
            {
                ref readonly var q = ref cues[i];
                // 跑出去接球的那几步，只有要赶远路时才借
                if (home && q.Away && !run && distance < 1.2) continue;
                var cost = Fit(need.X, need.Z, q.GoX, q.GoZ, q.End - q.T, q.Hop, home && !run, T, quick);
                if (home && q.Away) cost += 0.2;
                if (cost >= low) continue;
                // 站着回位的人不接中途扑下去的那种脚步：不然刚发完球会先塌下去再站起来
                if (a.Skeleton.Pop) cost += Max(0, here.Y - q.Dip - 0.14) * 9;
                var gap = q.Yaw - yaw;
                // 去接球的路上身子朝哪就接朝哪的脚步：不然已经侧过身了，又被掰回正面再转一次
                cost += Abs(q.Hip - here.Y) * 1.4 + Abs(Atan2(Sin(gap), Cos(gap))) * (home ? 0.6 : Facing) + Hypot(q.Vx - vx, q.Vz - vz) * 0.24;
                // 往下只加不减：已经比不过的不用算完
                if (cost >= low) continue;
                cost += Hypot(q.RightX - right.X, (q.RightY - right.Y) * 1.3, q.RightZ - right.Z) * 0.9;
                cost += Hypot(q.LeftX - left.X, (q.LeftY - left.Y) * 1.3, q.LeftZ - left.Z) * 0.9;
                cost += Hypot(q.HandX - grip.X, (q.HandY - grip.Y) * 1.3, q.HandZ - grip.Z) * 0.35;
                // 离得远挑脚下一直在动的；已经到了就站稳等着，不加小碎步
                if (home) cost += (distance > Home ? q.Still * StillCost : (1 - q.Still) * Calm);
                cost += q.Wave * WaveCost;
                var used = stepped.Find(q.M);
                if (used >= 0) cost += home ? 0.5 - used * 0.08 : Loop - used * 0.2 * Loop;
                cost += Strange(q.M.S, 0.3);
                if (cost < low)
                {
                    low = cost;
                    best = q.M;
                    bestT = q.T;
                    bestEnd = q.End;
                    bestHop = q.Hop;
                    bestX = q.GoX;
                    bestZ = q.GoZ;
                }
            }
            if (best == null) return false;
            // 临时拼的那一拍不在动作库里，记个空位就行
            stepped.Add(best.Group == Group.Home ? null : best);
            var walk = Spare();
            // 一路跑的时候不带启动步：带着的话，这一段会停在起跳前等
            bestHop = bestHop && home && !run;
            walk.Begin(turn, lib, best, bestT, bestEnd, bestHop, bestX, bestZ);
            walk.Hit = true;
            walk.Run = run;
            walk.Rate = !home ? 1 : run ? Max(1, p.Rate) : p.Rate;
            if (bestHop)
            {
                // 启动步自己也会挪一点：算进去，对手出手时正好在该在的地方
                walk.Clip.Walk(bestEnd, out var ax, out var az);
                walk.Clip.Walk(walk.Until, out var bx, out var bz);
                bestX += bx - ax;
                bestZ += bz - az;
            }
            walk.Clip.Sample(walk.Tau, pose);
            walk.D0 = walk.D1 = (here - pose.Hips).Flat();
            var length = bestEnd - bestT;
            var time = (bestHop || !home || run) && T - length < 0.2 ? T : length;
            var part = Min(1, time / quick);
            // 差的那一点分摊到步子里
            walk.D2 = walk.D0 + new V3(need.X * part - bestX, 0, need.Z * part - bestZ).ClampLength(0, Haul * time);
            swayed = 0;
            Cut(walk, 0.24);
            routed = walk.Id;
            return true;
        }
        static V3 Off(Figure a, int b) => new V3(a.Pos[b].X - a.Pos[0].X, a.Pos[b].Y, a.Pos[b].Z - a.Pos[0].Z);

        /// <summary>转身走开</summary>
        void Stroll()
        {
            var here = now.Hips;
            var z = V3.Front.Turn(now.Q[0]);
            var yaw = Atan2(z.X, z.Z);
            Rest best = null;
            var low = double.PositiveInfinity;
            foreach (var r in lib.Rests)
            {
                if (r.Kind != RestKind.After) continue;
                var x = here.X + r.GoX;
                var d = -(here.Z + r.GoZ);
                // 别走出场地、别穿过网
                var outside = Max(0, Abs(x) - 3) + Max(0, 1.1 - d) * 3 + Max(0, d - 7.6);
                var gap = r.Yaw0 - yaw;
                var turned = Abs(Atan2(Sin(gap), Cos(gap)));
                var used = walked.Find(r);
                var cost = turned * 0.9 + outside * 1.6 + (used >= 0 ? 1.2 - used * 0.1 : 0) + random() * 0.35 - Min(2.4, r.To - r.From) * 0.12 + Strange(r.S, 0.3);
                if (cost < low)
                {
                    low = cost;
                    best = r;
                }
            }
            if (best == null) return;
            walked.Add(best);
            var p = Start(best, best.From);
            p.Clip.Sample(p.Tau, pose);
            p.D0 = p.D1 = p.D2 = (here - pose.Hips).Flat();
            Cut(p, 0.42);
        }

        /// <summary>走多快：击球前后原速，跑动的部分伸缩</summary>
        void Pace(double dt, Match match, Fighter f)
        {
            var p = play;
            if (dt == 0) return;
            var tc = p.Move.T1;
            if (match.Phase == Phase.Ready)
            {
                idle += dt;
                if (match.Serving is Serving s && match.Server == f.Side)
                {
                    var until = s.At - match.Clock;
                    p.Tau += Clamp((tc - p.Tau) / Max(dt, until), 0, 4) * dt;
                    return;
                }
                if (match.Serving is Serving o && p.Move.Group != Group.Rest)
                {
                    // 对方开始发球了：起跳，落地正好起动
                    p.Tau += Clamp((p.Move.T0 - p.Tau) / Max(dt, o.At - match.Clock), 0, 3) * dt;
                    return;
                }
                // 等着：真人站着等的那一段来回放，几乎是原速
                double a = p.Move.T0, b = p.Move.T3;
                p.Tau = b - (b - a) * (0.5 - 0.5 * Cos(idle * 2.2 / Max(0.6, b - a)));
                return;
            }
            if (p.Move.Group == Group.Rest)
            {
                p.Rate += (1 - p.Rate) * Min(1, dt * 8);
                p.Tau = Min(p.Until, p.Tau + p.Rate * dt);
                return;
            }
            if (!p.Hit && p.Tau < tc)
            {
                Approach(dt, match, f, p, tc);
                return;
            }
            if (p.Move.Group == Group.Home && match.Phase == Phase.Rally && match.Hitter != f.Side)
            {
                p.Rate += (1 - p.Rate) * (open ? 1 : Min(1, dt * 12));
                p.Tau = Min(p.Until, p.Tau + p.Rate * dt);
                return;
            }
            // 收拍、回位
            p.Hit = true;
            var end = p.Until;
            var other = f.Side == 1 ? match.Foe : match.Me;
            var mine = match.Phase == Phase.Rally && match.Hitter == f.Side;
            var known = mine && other.Contact != null;
            var left = known ? (other.Swing?.T ?? other.Contact.Value.T) - match.Since : 0;
            // 有启动步的片段：先回到起跳前，等对手要打了再原速跳
            var over = match.Phase == Phase.Dead || match.Phase == Phase.Over;
            var hop = p.Move.T2 > 0;
            var home = p.Move.Group == Group.Home;
            // 有的片段对手回得很快，击球完马上就要起跳：时间够就先把拍子收完
            var wait = hop && !over ? Max(end - Hop, home ? 0 : Min(end, tc + 0.22)) : end - 0.03;
            if (known && left <= Hop && hop)
            {
                p.Rate += (Clamp((end - p.Tau) / Max(dt, left), 0, 1.4) - p.Rate) * Min(1, dt * 26);
                p.Tau = Min(end, p.Tau + p.Rate * dt);
                swayed = 0;
                return;
            }
            if (mine)
            {
                // 扑完：人一站起来就走，不把录像里站着喘气的那一段放完；录像到头了人还蹲着，也得走
                var free = p.Move.Dive && !home ? p.Tau > Min(tc + 0.5, wait - 0.02) && (now.Hips.Y > Risen || p.Tau > wait - 0.02)
                    : home ? p.Tau > wait - 0.012
                    : p.Tau > Min(tc + 0.2, wait - 0.012) && routed != p.Id && (feet[0].Down || feet[1].Down || p.Tau > Min(tc + 0.3, wait - 0.012));
                // 玩家改了站位：收完拍就掉头往那边去，不等这一段走完。不然人往一边走，规则里的他早到另一边了
                if (p.Tau > tc + (home ? 0 : 0.2) && routed == p.Id && !Same(f.Wish, wish) && (feet[0].Down || feet[1].Down)) free = true;
                var time = known ? left : match.Flight != null ? match.Flight.End - match.Since : 0;
                // 已经回到位了：站稳等着，不再一段接一段地倒小碎步。手上这一段不带启动步的，等对手快出手了再接一段带的
                if (free && home && Same(f.Wish, wish) && !(hop ? false : known && time < Hop + 0.4) && (Spot(match.Bound(f, time)) - now.Hips).Flat().Length < Home) free = false;
                if (free && time > Brake + 0.12)
                {
                    Recover(match, f, time);
                    if (play != p)
                    {
                        Pace(dt, match, f);
                        return;
                    }
                }
            }
            double k = 1;
            if (known && (p.Tau > tc + 0.22 || home))
            {
                k = (wait - p.Tau) / Max(0.05, left - (p.Run ? Brake : Hop));
                // 这一段只是路上的一截，后面还要接着走：别放慢
                k = home && !hop && k < 0.72 ? 1 : Clamp(k, 0.72, p.Move.Dive ? 1.9 : 1.35);
            }
            p.Rate += (k - p.Rate) * (open ? 1 : Min(1, dt * 10));
            if (p.Tau < wait)
            {
                p.Tau = Min(wait, p.Tau + p.Rate * dt * Clamp((wait - p.Tau) / 0.1, 0.3, 1));
                swayed = 0;
            }
            else if (p.Tau > wait + 0.02 && hop)
            {
                // 对方停顿了：已经跳起来的，落下来钉住
                p.Rate += (0.35 - p.Rate) * Min(1, dt * 20);
                p.Tau = Min(end, p.Tau + dt * p.Rate);
            }
            else
            {
                // 重心轻轻起伏
                swayed += dt;
                var a = Min(0.24, (wait - tc) * 0.35);
                p.Tau = wait - a * (0.5 - 0.5 * Cos(swayed * Min(4.8, 2 / Max(0.1, a))));
            }
        }

        /// <summary>跑过去、挥拍</summary>
        void Approach(double dt, Match match, Fighter f, Play p, double tc)
        {
            if (!(match.Phase == Phase.Rally && match.Hitter != f.Side && f.Contact is Contact c))
            {
                if (p.Move.Dive)
                {
                    // 扑出去就收不住：扑空也要落地
                    p.Rate += (1 - p.Rate) * Min(1, dt * 14);
                    p.Tau = Min(tc, p.Tau + p.Rate * dt);
                    return;
                }
                // 够不到或者这一分已经结束：收住
                var floor = tc - 0.16;
                var slow = p.Tau < floor ? Clamp((floor - p.Tau) / 0.25, 0.4, 1) : 0;
                p.Rate += (slow - p.Rate) * Min(1, dt * 9);
                p.Tau = Min(tc, p.Tau + p.Rate * dt);
                // 追到头了球还没落地：不追了，走开
                if (p.Tau >= floor - 0.01) Stroll();
                return;
            }
            var human = match.Demo == null && f.Side == 1;
            var swinging = f.Swing != null;
            // 玩家还没按：照“按得正好”排（正好的那一下比球到的点晚一点点）。这样按准了，最后这一截就是真人的原速；
            // 以前是提前冲到球跟前定住，等按下去再用四五成的速度挥完，每一拍都一顿
            // 球越快，晚碰的余地越小（和规则里算的一样）
            var slip = 0.3 / Max(1, c.Incoming);
            var late = human ? Min(Press * 0.3, slip) : 0;
            // 停在哪儿等：头顶球停在满弓，低手球要等弓步跨到位
            var set = (p.Move.H > 1.75 ? Loaded : Loaded * 0.48) * (human ? 0.8 : 1);
            var at = swinging ? f.Swing.Value.T : Max(c.T + late, match.Since + set * 0.75);
            var left = Max(dt * 0.5, at - match.Since);
            var rest = tc - p.Tau;
            // 动作还停在上一格：要走的时间是“剩下的”再加这一格，不然越近算得越快，最后一格会猛冲
            var k = rest / (Max(0, at - match.Since) + dt);
            if (left > 0.4 && rest > 0.36)
            {
                k = Clamp((rest - 0.34) / (left + dt - 0.34), Slow, 1.7);
                // 高球：照真人的速度跑到位，多出来的时间举着拍等，到点了再原速打
                if (p.Move.Loose < 9 && k < 1)
                {
                    var spare = left + dt - rest;
                    var way = p.Move.Hold - 0.06 - p.Tau;
                    // 举着拍等，到点了一下子照原速挥出去：真人是从架好的姿势爆发的。以前快到点时慢慢放开，挥拍的头半截只有五到九成速度，看着像慢动作
                    k = way > 0 ? Clamp(way / (way + spare * 0.4), Slow, 1) : spare > Release ? Creep : 1;
                }
            }
            // 最后这一下挥拍照真人的原速：早了晚了都在架满拍之前找回来，不把挥拍放慢放快
            // 电脑把球放一放（停顿）、碰球的时间往后挪了：拍子定住等，到点照原速挥。真人的停顿是停住，不是慢慢挥
            else if (!human) k = left + dt - rest > Release * (left > 0.25 ? 1 : 0.5) ? Creep : Max(0.85, rest > set + 0.02 && left > set + 0.02 ? Min(1.9, (rest - set) / (left + dt - set)) : k);
            else if (rest > set + 0.02 && left > set + 0.02) k = Clamp((rest - set) / (left + dt - set), 0.45, 1.9);
            if (swinging && human) k = Clamp(k, 0.3, 5);
            p.Rate += (k - p.Rate) * (swinging || open ? 1 : Min(1, dt * Max(14, 5 / left)));
            var to = p.Tau + p.Rate * dt;
            // 还没决定挥：拍子架满，等着
            // 球越来越近，肘和身子先往前送：真按下去的时候只差最后那一截，不用一下子放完整个挥拍
            // 玩家按晚了才会停：停的地方离碰球至少留够按下去的那一点时间，按了以后还是原速
            // 停在“现在按下去，正好原速挥到球”的那一点
            if (!swinging) to = Min(to, Max(p.Tau, tc - (human ? Max(Max(0.02, Min(Press, c.T + slip - match.Since)) + dt, set * (1 - Brink * Smooth(1 - (c.T - match.Since) / Coil))) : set)));
            p.Tau = Min(tc, to);
            // 玩家打早打晚，球不在原来说好的地方：身子和手跟过去
            // 多球的教练打的是手里的下一个，不是场上飞着的那个
            // 还没挥的时候等在说好的那一点：杀过来的球百分之几秒就是一两米，看早了身子会往前冲
            if (swinging || left < 0.12) p.Target = V3.Lerp(p.Target, Local(match.Multi && f.Side == -1 ? c.P : PhysicsRules.At(match.Flight, Min(match.Flight.End - 0.02, swinging ? at : Max(c.T, at))).P), 1 - Exp(-dt * 30));
        }

        /// <summary>碰到球了。p = 球在哪（场地坐标）</summary>
        public void Struck(in Vec p, double clock)
        {
            if (play == null) return;
            play.Target = Local(p);
            var gap = play.Move.T1 - play.Tau;
            play.Tau = Max(play.Tau, play.Move.T1);
            // 打早了，动作还没挥到：跳过去的那一截要顺着接上，不能一帧就换了地方
            if (gap > 0.035)
            {
                Cut(play, 0.12);
                open = false;
            }
            play.Hit = true;
            // 挥得多快就带着多快收，慢慢回到原速：碰球那一下手臂不会突然刹住
            play.Rate = Clamp(play.Rate, 0.6, 1.9);
            mood = Mood.Effort;
            moodUntil = clock + 0.4;
            settle = true;
        }

        /// <summary>打完往哪回</summary>
        void Homeward(Match match, Fighter f)
        {
            var p = play;
            p.Clip.Sample(p.Until, pose);
            var other = f.Side == 1 ? match.Foe : match.Me;
            var left = match.Phase == Phase.Rally && match.Hitter == f.Side && other.Contact is Contact c ? (other.Swing?.T ?? c.T) - match.Since : 9;
            p.D2 = (Spot(left < 9 ? match.Bound(f, left) : BodyRules.Base(f.Last, f.Shuttle)) - pose.Hips).Flat();
            var extra = p.D2 - p.D1;
            var most = Max(0.2, p.Free) / Rules.Style.Size;
            if (extra.Length > most) p.D2 = p.D1 + extra.Normalized * most;
        }

        // ———— 拼出这一帧

        /// <summary>片段原本的脚印在哪：混合、探身子都不动它，不然踩着的脚会跟着漂</summary>
        void Prints()
        {
            var a = Figure;
            var at = a.Skeleton.At;
            for (var k = 0; k < 2; k++)
            {
                int foot = feetBones[k], leg = legBones[k], shin = shinBones[k];
                prints[k] = pose.Hips + (at[leg] - at[0]).Turn(pose.Q[0]) + (at[shin] - at[leg]).Turn(pose.Q[leg]) + (at[foot] - at[shin]).Turn(pose.Q[shin]);
                if (a.Skeleton.Pop) prints[k].Y += a.Rest[foot].Y - at[foot].Y;
                raws[k] = pose.Q[foot];
            }
        }

        void Compose(double dt, Match match, Fighter f)
        {
            var p = play;
            var a = Figure;
            if (settle)
            {
                settle = false;
                settled = true;
                Homeward(match, f);
            }
            if (open)
            {
                open = false;
                if (!openFirst && play == p && p.Rate != openRate) Rejoin(p);
            }
            p.Clip.Sample(p.Tau, pose);
            Prints();
            seamAt += dt;
            dropAt += dt;
            for (var i = 0; i < Figure.Count; i++) pose.Q[i] = seams[i].At(seamAt) * pose.Q[i];
            var moved = p.Shift(p.Tau);
            pose.Hips.X += moved.X;
            pose.Hips.Z += moved.Z;
            pose.Hips.Y += dropBy * (1 - Smooth(dropAt / 0.24));
            // 记下反解之前的姿势
            var old = before;
            before = now;
            now = old;
            now.CopyFrom(pose);

            // 击球前后：差的那一点，身子高低先补一些，剩下的手臂补
            var x = p.Tau - p.Move.T1;
            var group = p.Move.Group;
            // 缩小了的人发球，两只手要往上送（见 Aim）：离碰球只剩零点二秒才切进来，从切进来那一刻起慢慢送
            var serve = Rules.Style.Size != 1 && group == Group.Serve;
            var swing = group == Group.Rest || group == Group.Home ? 0 : x < 0 ? Smooth(1 + x / (serve ? Min(0.28, p.Move.T1 - p.From) : 0.28)) : 1 - Smooth(x / 0.3);
            var w = group == Group.Serve ? 0 : swing;
            var off = p.Target - p.Sweet;
            // 跳起来打的可以跳得更高一点；站着打的最多踮脚
            // 球掉得比动作里低：先蹲一半，差得越多蹲得越多
            var dip = off.Y > 0 ? off.Y * 0.9 : off.Y * 0.5 + Min(0, off.Y + 0.2) * 0.5;
            lowered = (x > 0 && w != 0 ? 1 - Smooth(x / p.Land) : w) * Clamp(dip, -0.4, p.Move.Jump > 0.05 ? 0.3 + (1 - Rules.Style.Size) * 1.6 : 0.07);
            // 低球的片段本身已深蹲，不让球拍对位再把髋部压到脚边。每一拍都管：只管接发的话，对手一还击就会突然塌下去
            if (a.Skeleton.Pop && !p.Move.Dive && lowered < 0)
                lowered = Max(lowered, Min(0, 0.48 - pose.Hips.Y));
            var flat = Hypot(off.X, off.Z);
            var lean = flat > 0 ? w * Min((f.Dive ? 0.46 : 0.32) / (Rules.Style.Size * Rules.Style.Size), Max(0, flat - 0.08) * 0.7) / flat : 0;
            // 按晚了，球已经过去一截：身子也是一步一步探过去的，不在一帧里跳过去
            var further = new V3(off.X * lean, 0, off.Z * lean) - tilt;
            tilt += further * (fresh ? 1 : Min(1, Lean * dt / Max(1e-6, further.Length)));

            Array.Copy(pose.Q, a.Rot, Figure.Count);
            var owe = seamAt < 0.3 ? 1 - Smooth(seamAt / 0.3) : 0;
            lent = new V3(tilt.X, lowered, tilt.Z) + slip * owe + surge * Seam.Quintic(0, 1, 0.3, seamAt);
            a.Pos[0] = pose.Hips + lent;
            // 打完就换到别的片段时，送出去的身子也是一点点收回来的，不在一帧里弹回去
            reach = fresh ? swing : Max(swing, reach - dt * 5.5);
            // 得分后等挥拍收完。只混入真人举杯片段的空手侧，保留走步、持拍和胸口朝向。
            if (match.Phase != Phase.Dead) lift = null;
            var elapsed = match.Clock - pointAt - 0.32;
            if (lift != null && elapsed > 0 && elapsed < 1.48 && !Near)
            {
                lift.Sample(5.8 + elapsed, rallyPose);
                var mix = Smooth(elapsed / 0.36) * Smooth((1.48 - elapsed) / 0.36);
                var turn = a.Rot[Bone.Chest] * rallyPose.Q[Bone.Chest].Inverse();
                for (int j = Bone.LeftShoulder; j <= Bone.LeftHand; j++)
                    a.Rot[j] = Quat.Slerp(a.Rot[j], turn * rallyPose.Q[j], mix);
            }
            a.Fit(reach);
            behind = Follow(dt, a.Pos[0].Flat(), fresh || match.Phase == Phase.Ready);
            for (var i = 0; i < a.Pos.Length; i++) a.Pos[i] += behind;

            Stand(dt, p);
            Aim(dt, p, off, w, swing, serve);
            if (a.Skeleton.Pop && a.Skeleton.Blocks is { Length: > 0 })
            {
                // 头大致是上下两个球：脑壳，和脸颊下巴
                V3 top = a.Skeleton.Blocks[0].From, jaw = top + new V3(0, -0.095, 0.015);
                // 手臂粗的人要让得更开
                var radius = 0.205 * (a.Form?.Skull.Scale ?? 1) + 0.05 + Max(0, a.Thick[5]) * 1.1;
                V3 Close(int arm)
                {
                    V3 u = a.Crown(top), v = a.Crown(jaw);
                    return Beside(a, arm, u, out _) <= Beside(a, arm, v, out _) ? u : v;
                }
                // 肩峰已经贴进头里时，单独移动手肘没有用。在颈根做小幅避让，手和拍留在击球点。
                var bow = Quat.Identity;
                V3 neck1 = a.Pos[Bone.Neck1], neck2 = a.Pos[Bone.Neck2], head0 = a.Pos[Bone.Head];
                Quat turn1 = a.Rot[Bone.Neck1], turn2 = a.Rot[Bone.Neck2], turn3 = a.Rot[Bone.Head];
                for (int pass = 0; pass < 3; pass++)
                {
                    var delta = default(V3);
                    var skull = a.Crown(top);
                    foreach (int arm in armRoots)
                    {
                        var at = Close(arm);
                        var near = Beside(a, arm, at, out var spot);
                        if (near < radius) delta += (at - spot).Normalized * (radius - near);
                    }
                    if (delta.LengthSq < 1e-8) break;
                    var pivot = a.Pos[Bone.Neck1];
                    var line = skull - pivot;
                    var q = Quat.Between(line.Normalized, (line + delta.ClampLength(0, 0.028)).Normalized);
                    for (int j = Bone.Neck1; j <= Bone.Head; j++)
                    {
                        a.Rot[j] = q * a.Rot[j];
                        a.Pos[j] = pivot + (a.Pos[j] - pivot).Turn(q);
                    }
                    bow = q * bow;
                }
                bow = duck.To(bow, dt, Yield, fresh);
                (a.Rot[Bone.Neck1], a.Rot[Bone.Neck2], a.Rot[Bone.Head]) = (bow * turn1, bow * turn2, bow * turn3);
                a.Pos[Bone.Neck2] = neck1 + (neck2 - neck1).Turn(bow);
                a.Pos[Bone.Head] = neck1 + (head0 - neck1).Turn(bow);
                foreach (int arm in armRoots)
                {
                    Shrug(a, arm, Close(arm), radius);
                    // 再转手肘：肩和手都不动，拍面还在球上
                    Swivel(a, arm, Close(arm), radius, ref elbows[arm == Bone.LeftArm ? 0 : 1], dt);
                    // 还差的绕肩让开。击球点锁定时不挪拍头，前后逐渐交回动捕。
                    var weight = arm == Bone.LeftArm ? 1 : settled ? 0 : swing > 0 ? Smooth(Abs(x) / 0.10) : 1;
                    V3 root = a.Pos[arm], elbow = a.Pos[arm + 1], wrist = a.Pos[arm + 2];
                    Quat upper = a.Rot[arm], fore = a.Rot[arm + 1];
                    ClearHead(a, arm, Close(arm), radius, 1);
                    // 让开也是慢慢让，不在一帧里把手臂弹到另一边
                    var aside = asides[arm == Bone.LeftArm ? 0 : 1].To(a.Rot[arm] * upper.Inverse(), dt, Yield, fresh, weight);
                    (a.Rot[arm], a.Rot[arm + 1]) = (aside * upper, aside * fore);
                    a.Pos[arm + 1] = root + (elbow - root).Turn(aside);
                    a.Pos[arm + 2] = root + (wrist - root).Turn(aside);
                }
            }
            a.Apply();
            if (settled)
            {
                var gap = a.Sweet(Far) - p.Target;
                Miss = gap.Length * size;
                Stray = Court(gap);
                settled = false;
            }
            At = new V3(a.Pos[0].X * -side * hand, a.Pos[0].Y, a.Pos[0].Z * -side) * size;
            Carry(p);
            var eye = new V3(0, 0.09, 0.1).Turn(a.Rot[Bone.Head]) + a.Pos[Bone.Head];
            Eye = new V3(eye.X * -side * hand, eye.Y, eye.Z * -side) * size;
        }

        /// <summary>
        /// 人有重量：该去 to，真正能到哪，看现在多快、蹬得多猛。跟得上就一步不差，跟不上先欠着，再像真人那样加速追回来。
        /// 返回欠多少
        /// </summary>
        V3 Follow(double dt, in V3 to, bool jump)
        {
            if (jump || dt <= 0)
            {
                if (jump)
                {
                    gait = dt > 0 ? ((to - was) * (1 / dt)).ClampLength(0, Fast) : default;
                    was = to;
                }
                meant = to;
                return was - to;
            }
            var v = (to - was) * (1 / dt);
            if (v.Length > Fast || (v - gait).Length > Spring * dt)
            {
                // 追：本来该多快，再加上补欠账的那一份，追上时正好能收住
                var owes = meant - was;
                var gap = owes.Length;
                v = (to - meant) * (1 / dt);
                if (gap > 1e-6) v += owes * (Min(gap / 0.05, Math.Sqrt(Spring * gap)) / gap);
                v = gait + (v.ClampLength(0, Fast) - gait).ClampLength(0, Spring * dt);
            }
            gait = v;
            was += v * dt;
            meant = to;
            return was - to;
        }

        /// <summary>头大，举手时上臂根会埋进脸里：锁骨带着肩头往外让一点，手还在原来的地方</summary>
        static void Shrug(Figure a, int arm, in V3 head, double radius)
        {
            V3 root = a.Pos[arm], pivot = a.Pos[arm - 1], hand = a.Pos[arm + 2];
            var away = root - head;
            var need = radius - Min(away.Length, Gap(root, a.Pos[arm + 1], head));
            if (need <= 0) return;
            var bone = root - pivot;
            var to = bone + away.Normalized * Min(0.075, need);
            var q = Quat.Between(bone.Normalized, to.Normalized);
            a.Rot[arm - 1] = q * a.Rot[arm - 1];
            var shift = pivot + bone.Turn(q) - root;
            for (var j = arm; j <= arm + 2; j++) a.Pos[j] += shift;
            Limb.Reach(a, arm, arm + 1, arm + 2, hand, default);
        }

        /// <summary>脖子、两只手臂为了不埋进头里，让开了多少</summary>
        Ease duck;
        readonly Ease[] asides = new Ease[2];
        const double Yield = 40;

        /// <summary>两只手肘绕着“肩到手”那条线让开了多少弧度</summary>
        readonly double[] elbows = new double[2];
        /// <summary>手肘绕着肩和手的连线转开，让出头来。从不动开始往两边找，找到够开的最小角度；都不够就用最开的那个</summary>
        void Swivel(Figure a, int arm, in V3 head, double radius, ref double was, double dt)
        {
            V3 root = a.Pos[arm], elbow = a.Pos[arm + 1], hand = a.Pos[arm + 2];
            var axis = (hand - root).Normalized;
            double Room(double turn, in V3 at)
            {
                var e = root + (elbow - root).Turn(Quat.Around(axis, turn));
                return Min(Gap(root, e, at), Gap(e, hand, at));
            }
            double goal = 0, best = Room(0, head);
            if (best < radius)
            {
                // 上次往哪边让，这次先看哪边，不左右跳
                var first = was < 0 ? -1 : 1;
                var most = best;
                for (var k = 1; k <= 24 && most < radius; k++)
                    for (var s = 0; s < 2; s++)
                    {
                        var turn = (s == 0 ? first : -first) * k * 0.075;
                        var room = Room(turn, head);
                        if (room > most + 0.002) (most, goal) = (room, turn);
                        if (most >= radius) break;
                    }
            }
            was += (goal - was) * (1 - Exp(-dt * (Abs(goal) > Abs(was) ? 38 : 14)));
            if (Abs(was) < 0.002) return;
            var q = Quat.Around(axis, was);
            a.Rot[arm] = q * a.Rot[arm];
            a.Pos[arm + 1] = root + (elbow - root).Turn(q);
            a.Rot[arm + 1] = q * a.Rot[arm + 1];
        }
        /// <summary>一点离一段线多远</summary>
        static double Gap(in V3 a, in V3 b, in V3 at)
        {
            var l = b - a;
            return V3.Distance(at, a + l * Clamp01(V3.Dot(at - a, l) / Max(1e-9, l.LengthSq)));
        }

        /// <summary>手臂上这一节到哪为止；手掌没有下一节，照手的朝向量出去</summary>
        static V3 Tip(Figure a, int arm, int i) => i < arm + 2 ? a.Pos[i + 1] : a.Pos[i] + (a.Rest[i] - a.Rest[i - 1]).Normalized.Turn(a.Rot[i]) * 0.1;
        static readonly int[] armRoots = { Bone.RightArm, Bone.LeftArm };
        /// <summary>整条手臂（上臂、小臂、手掌）离 at 最近多远，最近的那一点在哪</summary>
        static double Beside(Figure a, int arm, in V3 at, out V3 spot)
        {
            var best = double.PositiveInfinity;
            spot = default;
            for (int i = arm; i <= arm + 2; i++)
            {
                var line = Tip(a, arm, i) - a.Pos[i];
                var on = a.Pos[i] + line * Clamp01(V3.Dot(at - a.Pos[i], line) / Max(1e-9, line.LengthSq));
                var d = V3.Distance(on, at);
                if (d < best) (best, spot) = (d, on);
            }
            return best;
        }
        // 绕肩旋转躲开头部，保持骨长和握拍方向。
        static void ClearHead(Figure a, int arm, in V3 head, double radius, double weight)
        {
            if (weight <= 0) return;
            var origin = a.Pos[arm];
            for (int pass = 0; pass < 3; pass++)
            {
                var best = Beside(a, arm, head, out var closest);
                if (best >= radius - 0.0001 || best < 1e-7) return;
                var from = closest - origin;
                if (from.LengthSq < 0.0001) return;
                var to = from + (closest - head) * ((radius - best) * weight / best);
                var q = Quat.Between(from.Normalized, to.Normalized);
                for (int j = arm; j <= arm + 1; j++)
                {
                    a.Rot[j] = q * a.Rot[j];
                    a.Pos[j + 1] = origin + (a.Pos[j + 1] - origin).Turn(q);
                }
            }
        }

        /// <summary>脚：踩着的钉住，迈着的抬起来，腿跟着弯</summary>
        void Stand(double dt, Play p)
        {
            var a = Figure;
            double pull = 0;
            for (var k = 0; k < 2; k++)
            {
                int foot = feetBones[k], leg = legBones[k], shin = shinBones[k];
                ref var state = ref feet[k];
                var down = p.Step(k, p.Tau, out var shift);
                var moved = p.Shift(p.Tau);
                // 真的踩实了：不是正在换目标的那一步
                var firm = down && state.Down && state.T >= state.Long && !state.Anew;
                if (firm && planned == p.Id && state.Extra == 0 && !state.Pinned && (p.D0 - plan0).LengthSq + (p.D1 - plan1).LengthSq + (p.D2 - plan2).LengthSq > 0)
                {
                    V3 d0 = p.D0, d1 = p.D1, d2 = p.D2;
                    (p.D0, p.D1, p.D2) = (plan0, plan1, plan2);
                    p.Step(k, p.Tau, out var old);
                    (p.D0, p.D1, p.D2) = (d0, d1, d2);
                    state.Loan += old - shift;
                    state.Was += shift - old;
                }
                if (state.Extra != 0)
                {
                    if (down && state.Extra == p.Id) shift = state.Again;
                    else
                    {
                        // 该迈的那一步到了：从补的那个地方接着走
                        if (state.Extra == p.Id)
                        {
                            state.Loan += state.Again - shift;
                            state.Was += shift - state.Again;
                        }
                        state.Extra = 0;
                    }
                }
                // 身子跑得比录像里快，录像里的落脚点会远到够不着：落在身子跟前
                var front = (shift - moved).Flat();
                if (state.Extra == 0 && (!down || !state.Down || planned != p.Id) && V3.Dot(front, gait) > 0 && front.Length > Ahead)
                {
                    shift += front * (Ahead / front.Length - 1);
                    if (down) (state.Extra, state.Again) = (p.Id, shift);
                }
                // 身子超过这只脚多远了：跑着的时候只看往前的那一截，脚还在身子前面的不算
                var late = (moved - shift - state.Loan).Flat();
                var trail = gait.LengthSq > 0.25 ? V3.Dot(late, gait) / gait.Length : late.Length;
                // 身子要比录像里多走一大截，这只脚还钉在后面：补一步跟上，不拖着滑过去。两只脚轮着来
                if (down && state.T >= state.Long && feet[1 - k].T >= feet[1 - k].Long && Abs(p.Tau - p.Move.T1) > 0.08 && trail > Drift && p.Step(k, Min(p.Until, p.Tau + 0.1 * p.Rate), out _))
                {
                    state.Extra = p.Id;
                    state.Again = shift = p.Shift(Min(p.Until, p.Tau + 0.3 * p.Rate));
                    (state.Anew, state.T) = (true, 0);
                }
                // 钉在地上的是前掌，不是脚踝：换片段时脚掌还在慢慢转，脚踝绕着前掌让
                var g = prints[k] + ((a.Rest[toeBones[k]] - a.Rest[foot]).Turn(raws[k]) - (a.Rest[toeBones[k]] - a.Rest[foot]).Turn(a.Rot[foot])) + shift;
                // 跑得比录像里快，两只脚又都离着地：没有人能这样飘着跑，落一步、蹬一步
                var pace = gait.Length;
                if (state.Pinned)
                {
                    var past = V3.Dot(a.Pos[0].Flat() - state.Pin.Flat(), gait) / Max(0.1, pace);
                    // 腿伸到头了就得抬脚，不拖着走
                    var tall = a.Pos[leg].Y - sag - state.Pin.Y;
                    var all = (V3.Distance(a.Rest[leg], a.Rest[shin]) + V3.Distance(a.Rest[shin], a.Rest[foot])) * 0.96;
                    if (down || (past > 0 && Hypot(a.Pos[leg].X - state.Pin.X, a.Pos[leg].Z - state.Pin.Z) > Math.Sqrt(Max(0, all * all - tall * tall))) || past > Trail || state.T > state.Long + 0.3 || pace < 1)
                    {
                        state.Pinned = false;
                        (state.Anew, state.T) = (true, 0);
                    }
                }
                else if (!down && Rules.Style.Size != 1 && pace > Running && aloft > 0.03 && lead != k && !feet[1 - k].Pinned && !p.Move.Dive && p.Move.T1 - p.Tau is < 0 or > 0.22
                    && V3.Distance(p.Shift(p.Tau + 0.1), moved) > 0.1 * Running * 0.35 && !Lands(p))
                {
                    var wide = a.Trod[k] - a.Pos[0];
                    var ahead = gait * (1 / pace);
                    var aside = wide.Flat() - ahead * V3.Dot(wide.Flat(), ahead);
                    state.Pinned = true;
                    state.Pin = a.Pos[0].Flat() + gait * (Swing + 0.05) + aside.ClampLength(0, 0.14) + new V3(0, a.Rest[foot].Y, 0);
                    (state.Anew, state.T, state.Long) = (true, 0, Swing);
                    var toes = V3.Front.Turn(a.Rot[foot]);
                    state.Flat = Quat.Around(V3.Up, Atan2(toes.X, toes.Z));
                }
                // 落地前把脚掌放平，踩着的时候不转；抬起来再慢慢跟回录像
                state.Laid = fresh ? 0 : state.Pinned ? Max(state.Laid, Smooth(Min(1, (state.T + dt) / state.Long))) : Max(0, state.Laid - dt * 9);
                if (state.Laid > 0)
                {
                    a.Rot[foot] = Quat.Slerp(a.Rot[foot], state.Flat, Smooth(state.Laid));
                    a.Rot[toeBones[k]] = Quat.Slerp(a.Rot[toeBones[k]], state.Flat, Smooth(state.Laid));
                }
                if (state.Pinned)
                {
                    g = state.Pin;
                    down = state.T + dt >= state.Long;
                }
                // 腾在空中的腿照录像自己摆，只有刚离地、快落地才对准踩点
                if (!down && !state.Pinned && Rules.Style.Size != 1)
                {
                    var free = a.Pos[foot];
                    free.Y -= sag;
                    g = V3.Lerp(free, g, p.Near(k, p.Tau, Aloft));
                }
                if (down) lead = k;
                // 跳得比录像里高：腾空的脚跟着身子上去
                if (!state.Pinned && !down && lent.Y > 0 && p.Move.Jump > 0.05) g.Y += lent.Y;
                // 接到等待、走路的片段：混合还没完，脚就还没落地
                if (state.Anew)
                {
                    state.Loan = state.Repay = default;
                    if (!state.Pinned)
                    {
                        state.Long = Max(mix, Clamp(Hypot(ankle[k].X - g.X, ankle[k].Z - g.Z) / 3.4, 0.22, 0.36));
                        // 迈这一步的时间对准录像里下一次落地，不然脚还在半空，该踩的那一下已经过去了
                        if (mix == 0)
                        {
                            var next = p.Next(k, p.Tau, Soon * p.Rate) / Max(0.3, p.Rate);
                            if (next >= 0 && next < state.Long) state.Long = Max(Soon, next);
                        }
                    }
                    // 摆到一半的脚接着往前摆，不会一帧停住再从头走
                    state.From = ankle[k] + stride[k] * dt - g;
                    state.Speed = stride[k];
                    (state.Anew, state.Await) = (false, true);
                }
                else if (state.Await && dt > 0)
                {
                    state.Pace = (g - state.Was) * (1 / dt);
                    state.Speed -= state.Pace;
                    state.Await = false;
                    // 脚摆得快、离得远，就多给一点时间收住
                    if (!state.Pinned) state.Long = Max(state.Long, Min(Wait, Max(Math.Sqrt(5.8 * state.From.Length / Fling), 4.5 * state.Speed.Length / Fling)));
                }
                else if (fresh || planned != p.Id)
                {
                    // 新的一分重新站好：以前欠的都不算
                    state.Loan = state.Repay = state.Pace = default;
                }
                else if (dt > 0)
                {
                    // 落点一帧挪开的：脚跟不了那么猛，先欠着
                    var jolt = (g - state.Was) * (1 / dt) - state.Pace;
                    var over = jolt.Length;
                    if (over > Fling * dt)
                    {
                        jolt *= 1 - Fling * dt / over;
                        state.Loan -= jolt * dt;
                        state.Pace = (g - state.Was) * (1 / dt) - jolt;
                    }
                    else state.Pace = (g - state.Was) * (1 / dt);
                    // 刚踩实、刚抬起来：从脚真正在的地方算
                    if (firm != state.Firm && Rules.Style.Size != 1)
                    {
                        var real = bases[k] - state.Was;
                        state.Loan = new V3(real.X, firm ? state.Loan.Y : real.Y, real.Z);
                    }
                    // 踩着的脚不动，抬起来再慢慢还
                    if (firm) state.Repay = default;
                    else
                    {
                        var t = (state.Repay + state.Loan * Settle) * dt;
                        var e = Exp(-Settle * dt);
                        state.Loan = (state.Loan + t) * e;
                        state.Repay = (state.Repay - t * Settle) * e;
                    }
                }
                state.Was = g;
                state.Firm = firm;
                g += state.Loan;
                state.T += dt;
                if (state.T < state.Long)
                {
                    // 换片段时脚的位置不一样：抬起来挪过去，不在地上蹭
                    var u = Smooth(state.T / state.Long);
                    double t = Max(0, state.T - lastDt), whole = Max(0.02, state.Long - lastDt);
                    var v = state.Await ? default : state.Speed;
                    g += new V3(Seam.Quintic(state.From.X, v.X, whole, t), Seam.Quintic(state.From.Y, v.Y, whole, t), Seam.Quintic(state.From.Z, v.Z, whole, t));
                    g.Y += Min(0.09, Hypot(state.From.X, state.From.Z) * 0.4) * Sin(Math.PI * u);
                }
                // 身子还没落下来，脚够不着地：跟着身子在空中
                if (hover > 0.02 && Rules.Style.Size != 1)
                {
                    var all = V3.Distance(a.Rest[leg], a.Rest[shin]) + V3.Distance(a.Rest[shin], a.Rest[foot]);
                    var up = a.Pos[leg].Y + hover - sag - all - g.Y;
                    if (up > 0)
                    {
                        g.Y += up;
                        down = false;
                    }
                }
                // 脚掌不进地
                var sole = Sole(k, g);
                if (sole < 0) g.Y -= sole;
                goals[k] = g;
                if (down && dt > 0 && (!state.Down || (state.Extra != 0 && state.T >= state.Long && state.T - dt < state.Long))) Print(k, g);
                state.Down = down;
                var most = (V3.Distance(a.Rest[leg], a.Rest[shin]) + V3.Distance(a.Rest[shin], a.Rest[foot])) * 0.995;
                var flat = Hypot(a.Pos[leg].X - g.X, a.Pos[leg].Z - g.Z);
                var high = Math.Sqrt(Max(0, most * most - flat * flat));
                // 踩着地的脚才把重心往下拉；腾空的脚够不着就算了
                if (down) pull = Max(pull, (a.Pos[leg].Y - g.Y - high) * Smooth(state.T / state.Long));
            }
            (planned, plan0, plan1, plan2) = (p.Id, p.D0, p.D1, p.D2);
            // 启动步：对手出手前后两脚都离过地，再一落地
            if (feet[0].Down || feet[1].Down)
            {
                if (aloft > 0.09 && dt > 0)
                {
                    var at = (ankle[0] + ankle[1]) * 0.5;
                    Landed = new Vec(at.X * -side * hand * size, 0, at.Z * -side * size);
                }
                aloft = 0;
            }
            else aloft += dt;
            // 腿不够长：重心低一点，慢慢低、慢慢起
            var sunk = sag;
            sag += (Min(pull, 0.2) - sag) * (dt > 0 ? 1 - Exp(-dt * 22) : 0);
            // 脚一松、低球一打完，身子是腿撑起来的，不是弹起来的
            var film = pose.Hips.Y - dropBy * (1 - Smooth(dropAt / 0.24));
            double hipped = a.Pos[0].Y, own = p.Id == hung ? Max(0, (film - hangs) / Max(1, p.Rate)) : 0;
            hover = 0;
            if (dt > 0 && !fresh)
            {
                own /= dt;
                double rise;
                if (p.Move.Jump > 0.05 && p.Tau < p.Move.T1)
                {
                    // 起跳时身子照录像上去，只有往下拽的那一截慢慢松；为了够球多跳的，也不超过真人能蹬出来的
                    loose = Min(Climb, loose + Heave * dt);
                    sag = Max(sag, sunk - loose * dt);
                    rise = Max(own, Min(Leap, Max(0, climbs) + Thrust * dt));
                }
                else
                {
                    // 正往上蹬着的，慢下来也得一点点慢
                    loose = 0;
                    rise = Max(own, Max(climbs - Heave * dt, Min(Climb, Max(0, climbs) + Heave * dt)));
                }
                // 正往下掉的，先屈膝把劲吃掉，才能往上
                if (climbs < 0) rise = Min(rise, climbs + Cushion * dt);
                sag = Max(sag, hipped - stands - rise * dt);
                // 人是掉下来的，不是被拽下来的；快到底了一点点停住
                var due = hipped - sag;
                hover = Max(0, stands + Max(Max(-Plunge, -Math.Sqrt(2 * Cushion * Max(0, stands - due))), climbs - Weight * dt) * dt - due);
                climbs = (due + hover - stands) / dt;
            }
            else climbs = loose = 0;
            (stands, hangs, hung) = (hipped - sag + hover, film, p.Id);
            for (var i = 0; i < a.Pos.Length; i++) a.Pos[i].Y += hover - sag;
            for (var k = 0; k < 2; k++) Tread(k, goals[k], dt);
        }

        /// <summary>这条腿踩到 at</summary>
        void Tread(int k, V3 at, double dt)
        {
            // 踩实的脚尽量不挪；迈在空中的脚离伸直远一点就开始收，膝盖不会一下子弹直
            var held = feet[k].Firm;
            soften[k] = fresh || held ? 0.03 : Min(0.10, soften[k] + dt * 0.6);
            var a = Figure;
            int foot = feetBones[k], toe = toeBones[k], leg = legBones[k], shin = shinBones[k];
            var level = (a.Rest[toe] - a.Rest[foot]).Turn(a.Rot[foot]);
            if (Rules.Style.Size != 1)
            {
                // 缩小了的人腿短，常常伸到头：最后这一截慢慢停，不然膝盖一帧弹直、下一帧又弯
                var all = V3.Distance(a.Rest[leg], a.Rest[shin]) + V3.Distance(a.Rest[shin], a.Rest[foot]);
                var soft = all * soften[k];
                var from = all - soft;
                // 踩着又够不到：脚尖不动，脚跟抬起来
                double lift = 0;
                var tip = at + (a.Rest[toe] - a.Rest[foot]).Turn(a.Rot[foot]);
                V3 heel = at - tip, up = a.Pos[leg] - tip;
                var axis = new V3(heel.Y * up.Z - heel.Z * up.Y, heel.Z * up.X - heel.X * up.Z, heel.X * up.Y - heel.Y * up.X);
                var sharp = axis.Length;
                var far = V3.Distance(at, a.Pos[leg]);
                var ease = all * Rise;
                if (held && sharp > 1e-6 && far > all - ease)
                {
                    // 快伸直就开始抬，一点点来，不等到够不着
                    var want = all - ease * Exp((all - ease - far) / ease);
                    double long1 = heel.Length, long2 = up.Length;
                    var open = Atan2(sharp, V3.Dot(heel, up));
                    lift = Clamp(open - Acos(Clamp((long1 * long1 + long2 * long2 - want * want) / (2 * long1 * long2), -1, 1)), 0, Tiptoe);
                }
                if (fresh) (heels[k], hoist[k]) = (0, 0);
                else if (dt > 0)
                {
                    var gap = heels[k] - lift;
                    var t = (hoist[k] + gap * Heel) * dt;
                    var e = Exp(-Heel * dt);
                    heels[k] = lift + (gap + t) * e;
                    hoist[k] = (hoist[k] - t * Heel) * e;
                }
                if (heels[k] > 1e-4 && sharp > 1e-6)
                {
                    var q = Quat.Around(axis * (1 / sharp), heels[k]);
                    a.Rot[foot] = q * a.Rot[foot];
                    if (held) at = tip + heel.Turn(q);
                }
                var line = at - a.Pos[leg];
                var d = Math.Sqrt(line.LengthSq);
                if (d > from) at = a.Pos[leg] + line * ((all - soft * Exp((from - d) / soft)) / d);
                else if (!held && d < all * (Tuck + Give))
                {
                    // 换片段的那一下，腾空的脚会贴到大腿根：往下让，跟着胯走
                    var want = all * (Tuck + Give * Exp((d / all - Tuck - Give) / Give));
                    var floor = Min(at.Y, a.Rest[foot].Y);
                    line = new V3(line.X, line.Y - (want - d) * 2, line.Z);
                    at = a.Pos[leg] + line * (want / Math.Sqrt(line.LengthSq));
                    if (at.Y < floor) at = new V3(at.X, floor, at.Z);
                }
            }
            // 骨盆朝前、腿往哪边迈，膝盖就跟着朝那边
            var hips = a.Rot[Bone.Hips];
            var swung = Quat.Between(new V3(0, -1, 0).Turn(hips), (at - a.Pos[leg]).Normalized);
            Limb.Reach(a, leg, shin, foot, at, V3.Front.Turn(a.Rot[foot]), V3.Front.Turn(hips).Turn(swung));
            a.Pos[toe] = (a.Rest[toe] - a.Rest[foot]).Turn(a.Rot[foot]) + a.Pos[foot];
            if (fresh) stride[k] = default;
            else if (dt > 0) stride[k] = ((a.Pos[foot] - ankle[k]) * (1 / dt)).ClampLength(0, 9);
            ankle[k] = a.Pos[foot];
            bases[k] = a.Pos[toe] - level;
        }

        /// <summary>手臂：把拍面对到球上，再从身体里让出来</summary>
        void Aim(double dt, Play p, in V3 off, double w, double swing, bool serve)
        {
            var a = Figure;
            a.RacketRot = a.Rot[Bone.RightHand] * lib.Racket;
            // 手臂长短和标准身材不一样：击球前后把差的补上，拍面还在球上
            var move = a.Gap * swing;
            // 发球是照标准身材录的，不用对球。缩小了的人够不到那么高：拍面和捏球的手一起往上送。换到下一段动作了，慢慢放回去
            var arm = serve ? swing : w;
            if (serve)
            {
                sent = swing;
                up = off;
                over = a.Gap;
            }
            else if (sent > 0)
            {
                sent = fresh || sent < 0.002 ? 0 : sent * Exp(-dt * 14);
                move += (up + over) * sent;
            }
            if (sent > 0) Limb.Reach(a, Bone.LeftArm, Bone.LeftForeArm, Bone.LeftHand, a.Pos[Bone.LeftHand] + up * sent, new V3(0.5, -0.7, -0.4).Turn(a.Rot[Bone.Chest]) * sent);
            if (arm > 0)
            {
                if (settled)
                {
                    // 碰球这一帧：按现在真正画出来的拍面算，一次对准
                    move = (Handle() + new V3(0, Far, 0).Turn(a.RacketRot)) * -1 + p.Target;
                }
                else
                {
                    move += off * arm;
                    move.X -= tilt.X + behind.X;
                    move.Z -= tilt.Z + behind.Z;
                    move.Y -= lowered;
                    // 碰球那帧多补的一点，慢慢还回去
                    owed *= Exp(-dt * 16);
                    if (p.Hit) move += last * owed;
                }
                var l = move.Length;
                if (l > Stretch) move *= Stretch / l;
                if (settled)
                {
                    last = move - ((off + a.Gap) * arm - new V3(tilt.X, lowered, tilt.Z));
                    owed = 1;
                }
            }
            if (!settled) Clear(ref move, dt);
            if (move.LengthSq <= 1e-8) return;
            var want = a.Pos[Bone.RightHand] + move;
            Limb.Reach(a, Bone.RightArm, Bone.RightForeArm, Bone.RightHand, want, new V3(-0.5, -0.7, -0.4).Turn(a.Rot[Bone.Chest]) * (sent > 0 && w == 0 ? sent : 1));
            // 手臂伸到头了还差一截：手腕带着拍子往球那边送
            var lack = want - a.Pos[Bone.RightHand];
            if (arm <= 0 || lack.LengthSq < 1e-6) return;
            var shaft = V3.Up.Turn(a.RacketRot);
            var tip = (shaft * Far + lack).Normalized;
            var angle = Acos(Clamp(V3.Dot(shaft, tip), -1, 1));
            if (angle < 1e-4) return;
            var bend = Quat.Slerp(Quat.Identity, Quat.Between(shaft, tip), Min(1, Wrist / angle));
            a.Rot[Bone.RightHand] = bend * a.Rot[Bone.RightHand];
            a.RacketRot = bend * a.RacketRot;
        }

        /// <summary>发球前：球捏在左手指尖上，碰球前一瞬间才松手，落到拍面上</summary>
        void Carry(Play p)
        {
            var serve = p.Move.Group == Group.Serve;
            if (serve ? p.Hit : !p.Serving)
            {
                Held = null;
                return;
            }
            // 拇指尖和食指尖中间
            var at = new V3(0.03, -0.108, 0.122).Turn(Figure.Rot[Bone.LeftHand]) + Figure.Pos[Bone.LeftHand];
            Pinch = serve ? 1 - Smooth(1 + (p.Tau - p.Move.T1) / LetGo) : 1;
            Held = Court(V3.Lerp(at, p.Target, 1 - Pinch));
        }

        /// <summary>握拍点现在在哪</summary>
        V3 Handle() => Figure.Skeleton.Grip.Turn(Figure.Rot[Bone.RightHand]) + Figure.Pos[Bone.RightHand];

        /// <summary>拍子不穿过身体：拍杆、拍头上取几个点，碰到腿、躯干、头就把手往外推</summary>
        void Clear(ref V3 move, double dt)
        {
            var a = Figure;
            V3 push = default;
            var g = Handle() + move;
            var up = V3.Up.Turn(a.RacketRot);
            var wide = V3.Side.Turn(a.RacketRot);
            for (var pass = 0; pass < 2; pass++)
            {
                for (var i = 0; i < probes.Length; i++)
                {
                    var q = g + up * probes[i].Reach + wide * probes[i].Aside + push;
                    for (var j = 0; j < capsules.Length; j++)
                    {
                        ref readonly var c = ref capsules[j];
                        var thick = c.Thick < 0 ? c.Size : c.Size + Max(0, a.Thick[c.Thick]);
                        ref readonly var p0 = ref a.Pos[c.From];
                        var axis = (a.Pos[c.To] - p0) * c.More;
                        var from = q - p0;
                        var near = from + axis * -Clamp01(V3.Dot(from, axis) / axis.LengthSq);
                        var d = near.Length;
                        if (d < thick && d > 1e-4) push += near * ((thick - d) / d);
                    }
                }
            }
            if (push.Length > 0.22) push = push.Normalized * 0.22;
            pushed = V3.Lerp(pushed, push, dt > 0 ? 1 - Exp(-dt * (push.LengthSq > pushed.LengthSq ? 32 : 12)) : 1);
            move += pushed;
        }

        /// <summary>这只脚最低的地方离地多高（负的 = 进地了）</summary>
        double Sole(int k, in V3 at)
        {
            var a = Figure;
            int foot = feetBones[k], toe = toeBones[k];
            var tall = -a.Rest[foot].Y;
            var heel = new V3(0, tall, -0.055).Turn(a.Rot[foot]).Y + at.Y;
            var ball = a.Rest[toe] - a.Rest[foot];
            ball.Y = tall;
            return Min(heel, ball.Turn(a.Rot[foot]).Y + at.Y);
        }

        /// <summary>踩实了一步：记下来给声音用</summary>
        void Print(int k, in V3 at)
        {
            var v = lastDt > 0 ? Hypot(now.Hips.X - before.Hips.X, now.Hips.Z - before.Hips.Z) / lastDt : 0;
            Steps.Add(new Footstep { Weight = Clamp01(0.3 + v * 0.16), Side = k == 1 ? 1 : -1, Brake = Clamp01((v - 1.6) / 2), At = new Vec(at.X * -side * hand * size, 0, at.Z * -side * size) });
        }

        /// <summary>表情：眨眼，累了喘，打球时盯着</summary>
        void Express(double dt, Match match, Fighter f)
        {
            if (Near) return;
            blink -= dt;
            if (blink < -0.12) blink = 1.6 + random() * 3.2;
            Figure.Draw(match.Clock < moodUntil ? mood : match.Phase != Phase.Rally ? Mood.Calm : f.Body.Legs < 0.4 ? Mood.Tired : Mood.Focus, blink < 0 ? 0 : 1, 0);
        }
    }
}
