// 一个人的骨架：每根骨头转了多少、每个关节在哪、拍子在哪，还有衣服头发怎么晃、衣服上的褶拉到哪。只算数，不画。
//
// 每根骨头直接存“从站姿转了多少”（世界朝向），位置从骨盆一路往外算，不套父子。
// 坐标是人自己的（x = 自己的左，z 朝前，站姿骨盆在原点上方），乘上 Root 那三样才到场地上；左手的人 RootScale.X 是负的，整个人左右镜像
//
// 对应网页版的 athlete.ts。每帧先由 Mover 摆好姿势，再调 Sway

using System;
using System.Collections.Generic;
using Badie.Rules;
using static Badie.Rules.JsMath;
using static Badie.Motion.MoreMath;

namespace Badie.Motion
{
    /// <summary>会动的 23 根骨头的编号</summary>
    public static class Bone
    {
        public const int Hips = 0, Spine1 = 1, Spine2 = 2, Chest = 3, Neck1 = 4, Neck2 = 5, Head = 6;
        public const int RightShoulder = 7, RightArm = 8, RightForeArm = 9, RightHand = 10, RightLeg = 11, RightShin = 12, RightFoot = 13, RightToeBase = 14;
        public const int LeftShoulder = 15, LeftArm = 16, LeftForeArm = 17, LeftHand = 18, LeftLeg = 19, LeftShin = 20, LeftFoot = 21, LeftToeBase = 22;
    }

    /// <summary>表情。画面层照这个画脸</summary>
    public enum Mood { Calm, Focus, Effort, Happy, Tired }

    /// <summary>分担扭转的骨头：手臂和腿各三段，拧的时候一段一段过渡，皮肤才不会像拧毛巾</summary>
    public struct Twist
    {
        /// <summary>位置和谁一样</summary>
        public int At;
        internal int From, Child, State;
        internal V3 Axis;
        internal double Part;
        internal bool Reverse, Lead;
    }

    /// <summary>站姿的骨架，两个人共用一份</summary>
    public sealed class Skeleton
    {
        /// <summary>先是会动的 23 根，后面是分担扭转的。模型的权重按这个次序</summary>
        public readonly string[] Names;
        public readonly int[] Parents;
        /// <summary>站姿时每根骨头在哪：动作都是这副标准身材的人录的</summary>
        public readonly V3[] At;
        /// <summary>模型自己的站姿。潮玩人物腿长头大，和录动作的人不一样；别的模型就是 At</summary>
        public readonly V3[] Own;
        /// <summary>潮玩人物</summary>
        public readonly bool Pop;
        /// <summary>脖子短了多少：看脸的镜头是照标准身材的头定的，要往上补这么多</summary>
        public double Neck => At[Bone.Head].Y - Own[Bone.Head].Y;
        /// <summary>挡头发的身体，写在模型文件里的；没有就用 Hair.cs 里那一套</summary>
        internal readonly Block[] Blocks;
        /// <summary>握拍点：在握拍手自己的坐标里</summary>
        public readonly V3 Grip;
        public readonly Twist[] Twists;
        /// <summary>裙骨从第几根开始（排在最后）；每条链子的末尾，也就是裙边在哪。没有裙骨就是空的</summary>
        public readonly int HemFirst;
        internal readonly V3[] Hem = new V3[0];
        internal readonly double[] HemRadius;
        internal readonly double HemSpeed, HemDamp, HemAir;
        /// <summary>体型数据；没有就人人一个身材</summary>
        public Shapes Shapes;
        /// <summary>潮玩人物的体型和衣橱</summary>
        public PopShapes PopShapes;
        public Closet Closet;
        /// <summary>按名字（front-…、back-…）拿一块头发，同一块给同一份；没有就都是光头</summary>
        public Func<string, Model> Hairs;

        /// <summary>athlete.bin，压着的、解开的都行。只读骨头</summary>
        public Skeleton(byte[] file)
        {
            var head = new Packed(file).Head;
            var list = head["bones"];
            if (head["moving"].Int != Figure.Count) throw new Exception("骨头的数目对不上：" + head["moving"].Int);
            Names = new string[list.Count];
            Parents = new int[list.Count];
            At = new V3[list.Count];
            for (var i = 0; i < Names.Length; i++)
            {
                Names[i] = list[i]["name"].Text;
                Parents[i] = list[i]["parent"].Int;
                At[i] = list[i]["at"].V3;
            }
            Own = At;
            Pop = head["pop"] != null;
            if (head["base"] != null)
            {
                At = new V3[list.Count];
                for (var i = 0; i < At.Length; i++) At[i] = head["base"][i < Figure.Count ? i : Parents[i]].V3;
            }
            if (head["blocks"] != null)
            {
                Blocks = new Block[head["blocks"].Count];
                for (var i = 0; i < Blocks.Length; i++)
                {
                    var b = head["blocks"][i];
                    Blocks[i] = new Block(Array.IndexOf(Names, b[0].Text), new V3(b[1].Number, b[2].Number, b[3].Number), Array.IndexOf(Names, b[4].Text), new V3(b[5].Number, b[6].Number, b[7].Number), b[8].Number);
                }
            }
            Grip = head["grip"].V3;
            HemFirst = Array.FindIndex(Names, n => n.StartsWith("Skirt", StringComparison.Ordinal));
            if (HemFirst < 0) HemFirst = Names.Length;
            else
            {
                var hem = head["skirt"];
                Hem = new V3[hem["ends"].Count];
                for (var i = 0; i < Hem.Length; i++) Hem[i] = hem["ends"][i].V3;
                HemRadius = new double[hem["radius"].Count];
                for (var i = 0; i < HemRadius.Length; i++) HemRadius[i] = hem["radius"][i].Number;
                (HemSpeed, HemDamp, HemAir) = (hem["speed"].Number, hem["damp"].Number, hem["air"].Number);
            }
            Twists = new Twist[HemFirst - Figure.Count];
            var states = new List<string>();
            for (var i = 0; i < Twists.Length; i++)
            {
                // 名字是“哪根骨头~第几段”
                var name = Names[Figure.Count + i].Split('~');
                var side = name[0].StartsWith("Right", StringComparison.Ordinal) ? "Right" : "Left";
                var kind = name[0].Substring(side.Length);
                var next = kind == "Arm" ? "ForeArm" : kind == "ForeArm" ? "Hand" : kind == "Leg" ? "Shin" : "Foot";
                var at = Parents[Figure.Count + i];
                var child = Array.IndexOf(Names, side + next);
                var reverse = kind == "Arm" || kind == "Leg";
                var f = (name[1][0] - '0') / 2.0;
                var part = reverse ? f - 1 + (f == 0 ? 0.12 : 0) : kind == "Shin" ? f * 0.6 : f;
                if (!states.Contains(name[0])) states.Add(name[0]);
                Twists[i] = new Twist { At = at, From = Parents[at], Child = child, State = states.IndexOf(name[0]), Axis = (Own[child] - Own[at]).Normalized, Part = part, Reverse = reverse, Lead = f == 0 };
            }
        }
    }

    public sealed class Figure
    {
        /// <summary>会动的骨头有几根</summary>
        public const int Count = 23;

        public readonly Skeleton Skeleton;
        /// <summary>每根骨头现在的朝向（相对站姿）和关节位置，人自己的坐标</summary>
        public readonly Quat[] Rot = new Quat[Count];
        public readonly V3[] Pos = new V3[Count];
        /// <summary>这个人的站姿：每根骨头长短都不一样。标准身材的在 Skeleton.At，动作都是那样的人录的</summary>
        public readonly V3[] Rest = new V3[Count];
        /// <summary>分担扭转的骨头的朝向，次序和 Skeleton.Twists 一样；位置就是 Pos[Twists[i].At]</summary>
        public readonly Quat[] TwistRot;
        readonly double[] angles;

        /// <summary>拍子：原点是握拍点，+y 指向拍头，+z 是拍面。人自己的坐标</summary>
        public V3 RacketAt;
        public Quat RacketRot = Quat.Identity;

        /// <summary>整个人放在场上哪、朝哪、多大</summary>
        public V3 RootAt;
        public V3 RootScale = new V3(1, 1, 1);
        public Quat RootRot { get; private set; } = Quat.Identity;
        double yaw;
        /// <summary>整个人转了多少（弧度，0 = 朝 +z）</summary>
        public double RootYaw
        {
            get => yaw;
            set
            {
                if (yaw == value) return;
                yaw = value;
                RootRot = Quat.Yaw(value);
            }
        }

        /// <summary>布和头发落后身体多少（人自己的坐标，米）：下摆、左袖、右袖、左裤腿、右裤腿、头发</summary>
        public readonly V3[] Swaying = new V3[6];
        /// <summary>动作拉出来的褶：转身（−1…1）、举左手、举右手、抬腿（0…1）</summary>
        public double PullTwist, PullLeft, PullRight, PullHip;

        public Mood Mood { get; private set; }
        /// <summary>眼睛睁开多少（0–1）；往哪边瞟（−1…1）</summary>
        public double EyesOpen { get; private set; } = 1;
        public double Gaze { get; private set; }

        /// <summary>身高（米）</summary>
        public double Height { get; private set; }
        /// <summary>体型，算好的；没有体型数据就是 null。每换一次 Shaped 加一：画面层看它要不要重做网格</summary>
        public readonly Form Form;
        public int Shaped { get; private set; }
        Shape shape;
        /// <summary>潮玩人物换过几身衣服：画面层看它要不要重做网格</summary>
        public int Clothed { get; private set; }
        /// <summary>比标准身材粗了多少（米）：躯干两侧、肚子、后背、大腿、小腿、上臂</summary>
        public readonly double[] Thick;
        /// <summary>头发；没有头发数据就是 null</summary>
        public readonly Hair Hair;
        /// <summary>裙子；没有裙骨就是 null</summary>
        public readonly Skirt Skirt;
        /// <summary>晃过没有：没有的话（拍小图）头发直接垂好</summary>
        bool moving;

        public Figure(Skeleton skeleton, Look look)
        {
            Skeleton = skeleton;
            TwistRot = new Quat[skeleton.Twists.Length];
            angles = new double[skeleton.Twists.Length];
            Array.Fill(Rot, Quat.Identity);
            Array.Fill(TwistRot, Quat.Identity);
            for (var i = 0; i < bobs.Length; i++) bobs[i].Fresh = true;
            Array.Copy(skeleton.Own, Rest, Count);
            if (skeleton.PopShapes != null) Form = new Form();
            else if (skeleton.Shapes != null) Form = new Form(skeleton.Shapes);
            Thick = Form?.Thick ?? new double[6];
            if (skeleton.Hairs != null) Hair = new Hair(this);
            if (skeleton.Hem.Length > 0 && skeleton.PopShapes != null) Skirt = new Skirt(this);
            Dress(look);
        }

        /// <summary>换一个人：身高、体型。衣服颜色归画面层管</summary>
        public void Dress(Look look)
        {
            // 换衣服：身上的零件换一套，再照这个人的身材变一遍
            var changing = Skeleton.Closet != null && Form.Wear(Skeleton.Closet.Get(look));
            if (changing) Clothed++;
            var reshaped = Reshape(look.Height, look.Shape, changing);
            Skirt?.Wear(look.Bottom);
            if (reshaped) Skirt?.Fit();
            if (Hair != null)
            {
                var changed = Hair.Wear(look);
                if (changed || reshaped) Hair.Fit();
                if (changed) Hair.Hang();
            }
            RootScale = new V3(1, 1, 1) * (look.Height / Shapes.Standard * Style.Size);
            Draw(Mood.Calm, 1, 0);
        }

        /// <summary>换体型：原地写，不要新内存。和上次一样就不算，返回 false</summary>
        bool Reshape(double height, in Shape next, bool anyway)
        {
            var same = !anyway && Shaped > 0 && height == Height && next.Same(shape);
            Height = height;
            if (Form == null || same) return false;
            shape = next;
            Shaped++;
            if (Skeleton.PopShapes != null) Skeleton.PopShapes.Build(height, next, Form);
            else Skeleton.Shapes.Build(height, next, Form);
            var rest = Form.Rest;
            for (var i = 0; i < Count; i++) Rest[i] = new V3(rest[i * 3], rest[i * 3 + 1], rest[i * 3 + 2]) + Skeleton.Own[i];
            return true;
        }

        /// <summary>站姿时长在标准的头上 at 那儿的东西，现在在哪（人自己的坐标）。头发、发带的骨头搁这儿，再放大 Form.Skull.Scale</summary>
        public V3 Crown(in V3 at) => ((Form?.Skull ?? Skull.Plain).Onto(at) - Rest[Bone.Head]).Turn(Rot[Bone.Head]) + Pos[Bone.Head];

        public void Draw(Mood mood, double open, double gaze)
        {
            Mood = mood;
            EyesOpen = open;
            Gaze = gaze;
        }

        /// <summary>从骨盆往外，算出每个关节在哪</summary>
        public void Chain() => Chain(Rest);

        /// <summary>同上，照别人的长短：标准身材是 Skeleton.At</summary>
        internal void Chain(V3[] from)
        {
            var parents = Skeleton.Parents;
            for (var i = 1; i < Count; i++)
            {
                var p = parents[i];
                Pos[i] = (from[i] - from[p]).Turn(Rot[p]) + Pos[p];
            }
        }

        /// <summary>标准身材的人摆这个姿势，两只脚踝在哪（0 右 1 左）</summary>
        public readonly V3[] Trod = new V3[2];
        /// <summary>标准身材的握拍手比自己的手多出去多少：击球前后补上，拍子才碰得到球</summary>
        public V3 Gap;
        static readonly int[] legs = { Bone.RightLeg, Bone.LeftLeg }, arms = { Bone.RightArm, Bone.LeftArm };

        /// <summary>代替 Chain()：动作是标准身材的人录的，换到自己身上。腿长骨盆就抬高，肚子大手臂就让开。swing：正在击球几成</summary>
        public void Fit(double swing = 0)
        {
            const int hand = Bone.RightHand;
            Chain(Skeleton.At);
            Trod[0] = Pos[Bone.RightFoot];
            Trod[1] = Pos[Bone.LeftFoot];
            // 厚底鞋：脚踝比标准身材高
            if (Skeleton.Pop) for (var k = 0; k < 2; k++) Trod[k].Y += Rest[legs[k] + 2].Y - Skeleton.At[legs[k] + 2].Y;
            Gap = Pos[hand];
            // 手肘、手各让开多少：右手的，左手的
            V3 elbow0 = Beside(Pos[Bone.RightForeArm], Thick[5]), hand0 = Beside(Pos[hand], 0);
            V3 elbow1 = Beside(Pos[Bone.LeftForeArm], Thick[5]), hand1 = Beside(Pos[Bone.LeftHand], 0);
            // 踩得低的那只脚说了算；两只脚差不多高就各算一半
            double sum = 0, up = 0;
            for (var k = 0; k < 2; k++)
            {
                int leg = legs[k], shin = leg + 1, foot = leg + 2;
                var w = Exp(-(Trod[k].Y - Min(Trod[0].Y, Trod[1].Y)) / 0.06);
                var y = (Rest[leg] - Rest[0]).Turn(Rot[0]).Y + (Rest[shin] - Rest[leg]).Turn(Rot[leg]).Y + (Rest[foot] - Rest[shin]).Turn(Rot[shin]).Y;
                up += w * (Trod[k].Y - Pos[0].Y - y);
                sum += w;
            }
            Pos[0].Y += up / sum;
            Chain();
            Give(arms[0], elbow0, hand0);
            Give(arms[1], elbow1, hand1);
            Gap -= Pos[hand];
            // 手臂短，伸直了也够不着：差的那截身子送过去
            var line = Pos[hand] + Gap - Pos[Bone.RightArm];
            var lack = line.Length - (V3.Distance(Rest[Bone.RightArm], Rest[Bone.RightForeArm]) + V3.Distance(Rest[Bone.RightForeArm], Rest[hand])) * 0.995;
            if (lack <= 0 || Gap.LengthSq < 1e-8) return;
            line = line.Normalized * Min(lack, Gap.Length);
            Gap -= line;
            line *= swing;
            for (var i = 0; i < Count; i++) Pos[i] += line;
        }

        /// <summary>这条手臂的手肘、手各往外让一点</summary>
        void Give(int arm, in V3 elbowBy, in V3 handBy)
        {
            if (elbowBy.LengthSq + handBy.LengthSq < 1e-8) return;
            int elbow = arm + 1, hand = arm + 2;
            var wrist = Pos[hand] + handBy;
            Aim(arm, elbow, Pos[elbow] + elbowBy);
            Pos[elbow] = (Rest[elbow] - Rest[arm]).Turn(Rot[arm]) + Pos[arm];
            Aim(elbow, hand, wrist);
            Pos[hand] = (Rest[hand] - Rest[elbow]).Turn(Rot[elbow]) + Pos[elbow];
        }

        /// <summary>转一转骨头 i，让它的下一节朝着 to</summary>
        void Aim(int i, int next, in V3 to) => Rot[i] = Quat.Between((Rest[next] - Rest[i]).Turn(Rot[i]).Normalized, (to - Pos[i]).Normalized) * Rot[i];

        /// <summary>标准身材的人手臂离躯干多近，自己就照样多近：躯干粗了多少，贴着的手臂就往外让多少，离得远的不用让</summary>
        V3 Beside(in V3 p, double own)
        {
            double side = Thick[0], front = Thick[1], back = Thick[2];
            if (side + own <= 0 && front <= 0) return default;
            var from = p - Pos[Bone.Chest];
            var low = Pos[Bone.Spine1] - Pos[Bone.Chest];
            var t = Min(1.9, Max(0, V3.Dot(from, low) / low.LengthSq));
            var off = (from + low * -t).Turn(Rot[Bone.Spine2].Inverse());
            off.Z += 0.02;
            var far = Hypot(off.X / 0.19, off.Z / (off.Z > 0 ? 0.13 : 0.15)) - 1;
            var near = 1 - Min(1, Max(0, far / 0.75));
            var w = near * near * (3 - 2 * near);
            var l = Hypot(off.X, off.Z);
            if (l == 0) l = 1;
            return new V3(off.X / l * Max(0, side + own) * w, 0, off.Z / l * Max(0, off.Z > 0 ? front : back) * w).Turn(Rot[Bone.Spine2]);
        }

        /// <summary>骨头都摆好以后：扭转分下去，算褶，拍子放到手里</summary>
        public void Apply()
        {
            var twists = Skeleton.Twists;
            for (var i = 0; i < twists.Length; i++)
            {
                ref readonly var t = ref twists[i];
                ref var angle = ref angles[t.State];
                if (t.Lead || double.IsNaN(angle))
                {
                    // 绕骨头自己拧了多少：上臂、大腿看相对肩和髋，小臂、小腿看手和脚
                    var q = Rot[t.Reverse ? t.From : t.At].Inverse() * Rot[t.Reverse ? t.At : t.Child];
                    var a = 2 * Atan2(q.X * t.Axis.X + q.Y * t.Axis.Y + q.Z * t.Axis.Z, q.W);
                    // 和上一帧接着转，不跳一整圈；拧过头了才翻回来
                    a -= Round((a - angle) / (2 * Pi)) * 2 * Pi;
                    if (Abs(a) > 4.2) a -= Sign(a) * 2 * Pi;
                    angle = a;
                }
                TwistRot[i] = Rot[t.At] * Quat.Around(t.Axis, angle * t.Part);
            }
            if (!moving)
            {
                Hair?.Hang();
                Skirt?.Hang();
            }
            Wrinkle();
            RacketAt = Skeleton.Grip.Turn(Rot[Bone.RightHand]) + Pos[Bone.RightHand];
        }

        /// <summary>骨头 at 现在指的方向，从 from 那根骨头看过去</summary>
        V3 Turned(int from, int at, int child) => (Rest[child] - Rest[at]).Normalized.Turn(Rot[at]).Turn(Rot[from].Inverse());

        void Wrinkle()
        {
            // 胸口的朝向相对骨盆转了多少
            var front = V3.Front.Turn(Rot[Bone.Chest]).Turn(Rot[Bone.Hips].Inverse());
            PullTwist = Max(-1, Min(1, Atan2(front.X, front.Z) / 0.62));
            PullLeft = Clamp01((Turned(Bone.Chest, Bone.LeftArm, Bone.LeftForeArm).Y + 0.25) / 0.95);
            PullRight = Clamp01((Turned(Bone.Chest, Bone.RightArm, Bone.RightForeArm).Y + 0.25) / 0.95);
            PullHip = Clamp01(Max(Turned(Bone.Hips, Bone.LeftLeg, Bone.LeftShin).Z, Turned(Bone.Hips, Bone.RightLeg, Bone.RightShin).Z) / 0.7);
        }

        /// <summary>拍子上离握拍点 reach 米的地方，人自己的坐标</summary>
        public V3 Sweet(double reach = 0.47) => new V3(0, reach, 0).Turn(RacketRot) + RacketAt;

        /// <summary>同上，换成场地坐标</summary>
        public V3 World(double reach) => Frame.Compose(RootAt, RootRot, RootScale).Apply(Sweet(reach / Style.Size));
        /// <summary>头在世界里的位置：拍半身像用</summary>
        public V3 HeadAt => Frame.Compose(RootAt, RootRot, RootScale).Apply(Pos[Bone.Head]);

        // ———— 布和头发：六个小弹簧，各追着身上的一个点

        struct Bob
        {
            public V3 P, V, To;
            public bool Fresh;
        }
        readonly Bob[] bobs = new Bob[6];

        struct Loose
        {
            public int At, To;
            public double Far, Speed, Most;
            /// <summary>挂在 at 到 to 的 far 处；跟得多快（弧度/秒）、最多落后多远（米）</summary>
            public Loose(int at, int to, double far, double speed, double most)
            {
                At = at;
                To = to;
                Far = far;
                Speed = speed;
                Most = most;
            }
        }
        static readonly Loose[] spots =
        {
            new Loose(Bone.Hips, Bone.Spine1, 0, 16, 0.06), new Loose(Bone.LeftArm, Bone.LeftForeArm, 0.6, 21, 0.032), new Loose(Bone.RightArm, Bone.RightForeArm, 0.6, 21, 0.032),
            new Loose(Bone.LeftLeg, Bone.LeftShin, 0.5, 19, 0.042), new Loose(Bone.RightLeg, Bone.RightShin, 0.5, 19, 0.042), new Loose(Bone.Head, Bone.Neck2, -1.4, 23, 0.034),
        };

        /// <summary>布和头发往前走 dt 秒。姿势和位置都定好以后调；一下子换了地方就从头来</summary>
        public void Sway(double dt)
        {
            if (dt <= 0) return;
            moving = true;
            var root = Frame.Compose(RootAt, RootRot, RootScale);
            var back = root.Inverse();
            var steps = (int)Min(8, Ceil(dt / 0.006));
            var h = Min(dt, 0.05) / steps;
            for (var i = 0; i < bobs.Length; i++)
            {
                ref var b = ref bobs[i];
                ref readonly var s = ref spots[i];
                var at = root.Apply(V3.Lerp(Pos[s.At], Pos[s.To], s.Far));
                if (b.Fresh || V3.DistanceSq(b.To, at) > 0.36)
                {
                    b.P = b.To = at;
                    b.V = default;
                    b.Fresh = false;
                }
                var v = (at - b.To) / dt;
                b.To = at;
                // 弹簧拉着；阻尼大半跟着身体走、一小半是空气，跑起来衣服才会往后飘
                for (var k = 0; k < steps; k++)
                {
                    var left = steps - 1 - k;
                    Pull(ref b.P.X, ref b.V.X, at.X, v.X, s.Speed, h, left);
                    Pull(ref b.P.Y, ref b.V.Y, at.Y, v.Y, s.Speed, h, left);
                    Pull(ref b.P.Z, ref b.V.Z, at.Z, v.Z, s.Speed, h, left);
                }
                var lag = b.P - b.To;
                Swaying[i] = back.ApplyFlat(lag * (s.Most / (s.Most + lag.Length)));
            }
            Hair?.Sway(dt);
            Skirt?.Sway(dt);
        }

        /// <summary>第 i 根骨头（照模型文件的次序）站姿时在哪</summary>
        public V3 Bound(int i) => i < Count ? Rest[i] : i < Skeleton.HemFirst ? Rest[Skeleton.Twists[i - Count].At] : Skirt.Rest[i - Skeleton.HemFirst];

        static void Pull(ref double p, ref double v, double to, double pace, double speed, double h, int left)
        {
            v += h * (speed * speed * (to - pace * h * left - p) - 0.8 * speed * (v - 0.8 * pace));
            p += h * v;
        }
    }
}
