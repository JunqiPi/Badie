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
        /// <summary>站姿时每根骨头在哪</summary>
        public readonly V3[] At;
        /// <summary>握拍点：在握拍手自己的坐标里</summary>
        public readonly V3 Grip;
        public readonly Twist[] Twists;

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
            Grip = head["grip"].V3;
            Twists = new Twist[Names.Length - Figure.Count];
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
                Twists[i] = new Twist { At = at, From = Parents[at], Child = child, State = states.IndexOf(name[0]), Axis = (At[child] - At[at]).Normalized, Part = part, Reverse = reverse, Lead = f == 0 };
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
        /// <summary>这个人的站姿：肩宽不一样，手臂的位置就不一样</summary>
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

        /// <summary>身高（米）；全身厚薄（米，正的更壮）</summary>
        public double Height { get; private set; }
        public double Thick { get; private set; }

        public Figure(Skeleton skeleton, Look look)
        {
            Skeleton = skeleton;
            TwistRot = new Quat[skeleton.Twists.Length];
            angles = new double[skeleton.Twists.Length];
            Array.Fill(Rot, Quat.Identity);
            Array.Fill(TwistRot, Quat.Identity);
            for (var i = 0; i < bobs.Length; i++) bobs[i].Fresh = true;
            Dress(look);
        }

        /// <summary>换一个人：身高、身板。衣服颜色归画面层管</summary>
        public void Dress(Look look) => Build(look.Height, look.Thick, look.Shoulder);

        public void Build(double height, double thick, double shoulder)
        {
            Height = height;
            Thick = thick;
            for (var i = 0; i < Count; i++)
            {
                Rest[i] = Skeleton.At[i];
                // 肩宽：两条手臂整条往外（往里）挪，锁骨跟着挪一小半
                var clavicle = i == Bone.LeftShoulder || i == Bone.RightShoulder;
                if (clavicle || (i >= Bone.RightArm && i <= Bone.RightHand) || (i >= Bone.LeftArm && i <= Bone.LeftHand)) Rest[i].X += Sign(Rest[i].X) * shoulder * (clavicle ? 0.35 : 1);
            }
            RootScale = new V3(1, 1, 1) * (height / 1.775);
            Draw(Mood.Calm, 1, 0);
        }

        public void Draw(Mood mood, double open, double gaze)
        {
            Mood = mood;
            EyesOpen = open;
            Gaze = gaze;
        }

        /// <summary>从骨盆往外，算出每个关节在哪</summary>
        public void Chain()
        {
            var parents = Skeleton.Parents;
            for (var i = 1; i < Count; i++)
            {
                var p = parents[i];
                Pos[i] = (Rest[i] - Rest[p]).Turn(Rot[p]) + Pos[p];
            }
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
        public V3 World(double reach) => Frame.Compose(RootAt, RootRot, RootScale).Apply(Sweet(reach));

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
        }

        static void Pull(ref double p, ref double v, double to, double pace, double speed, double h, int left)
        {
            v += h * (speed * speed * (to - pace * h * left - p) - 0.8 * speed * (v - 0.8 * pace));
            p += h * v;
        }
    }
}
