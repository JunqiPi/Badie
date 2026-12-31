// 裙子：腰上一圈链子，每条两节。跑起来往后飘，停下来晃一两下，抬腿的时候被大腿顶开。
// 一条链子怎么甩和长头发一样（Strands.cs），头换成骨盆，身体换成两条大腿。
//
// 对应网页版的 skirt.ts，算法的部分逐位相同

using System;
using Badie.Rules;
using static Badie.Rules.JsMath;

namespace Badie.Motion
{
    public sealed class Skirt
    {
        /// <summary>每条链子几节</summary>
        const int Links = 2;
        /// <summary>旁边两条各带动自己几成：布是连着的，一条被顶起来，两边也跟着起来一点</summary>
        const double Share = 0.28;
        /// <summary>大腿多粗，连里面的裤子和布的余量：根上、到膝盖少多少。都是标准身材的几倍</summary>
        const double ThighTop = 1.36, ThighDrop = 0.24;

        readonly Figure man;
        readonly Skeleton bones;
        readonly int many;
        readonly Strand[] loose, still;
        /// <summary>第几条第几节，站姿时朝哪、现在相对骨盆转了多少</summary>
        readonly V3[] way;
        readonly Quat[] turn;
        readonly double[] caps = new double[2 * Strand.Capsule];
        /// <summary>每条链子往外掀的轴（相对骨盆），这一刻至少要掀多少（弧度）</summary>
        readonly V3[] hinge;
        readonly double[] need, lift;
        /// <summary>站着的时候本来就贴着腿的地方，按站着的时候算：不然一动不动裙子也被撑开</summary>
        const int Spots = 4;
        readonly double[] rest;
        double thick;

        /// <summary>裙骨现在在哪、朝哪（人自己的坐标），次序和模型文件里一样；站姿时在哪</summary>
        public readonly V3[] Pos, Rest;
        public readonly Quat[] Rot;
        /// <summary>穿着会晃的下装</summary>
        public bool On { get; private set; }

        internal Skirt(Figure man)
        {
            this.man = man;
            bones = man.Skeleton;
            many = bones.Hem.Length;
            Pos = new V3[many * Links];
            Rest = new V3[many * Links];
            Rot = new Quat[many * Links];
            way = new V3[many * Links];
            turn = new Quat[many * Links];
            hinge = new V3[many];
            need = new double[many];
            lift = new double[many];
            rest = new double[many * 2 * Spots];
            Array.Fill(Rot, Quat.Identity);
            Strand[] Make()
            {
                var all = new Strand[many];
                for (var k = 0; k < many; k++)
                {
                    all[k] = new Strand(Links + 1, bones.HemSpeed, bones.HemDamp, bones.HemAir);
                    if (k > 0) all[k].By = all[k - 1];
                }
                return all;
            }
            loose = Make();
            still = Make();
        }

        internal void Wear(string bottom) => On = bottom is "skirt" or "swing" or "bubble";

        /// <summary>身材变了：裙子套到新的胯上，大腿重新量一遍</summary>
        internal void Fit()
        {
            var at = man.Form.Hem;
            for (var k = 0; k < many; k++)
            {
                for (var i = 0; i <= Links; i++)
                {
                    var p = at[k * (Links + 1) + i];
                    loose[k].At[i] = still[k].At[i] = p - man.Rest[Bone.Hips];
                    loose[k].Radius[i] = still[k].Radius[i] = bones.HemRadius[i];
                    if (i < Links) Rest[k * Links + i] = p;
                    if (i > 0) way[k * Links + i - 1] = (p - at[k * (Links + 1) + i - 1]).Normalized;
                }
                // 绕着裙子这一处的切线往外掀
                var out_ = at[k * (Links + 1) + 1] - man.Rest[Bone.Hips];
                hinge[k] = new V3(-out_.Z, 0, out_.X).Normalized;
                loose[k].Fresh = still[k].Fresh = true;
            }
            thick = man.Form.Thigh;
            for (var i = 0; i < rest.Length; i++)
            {
                int k = i / Spots / 2, leg = i / Spots % 2 == 0 ? Bone.LeftLeg : Bone.RightLeg, n = k * (Links + 1);
                rest[i] = Math.Min(0, Clear(Spot(i % Spots, at[n], at[n + 1] - at[n], at[n + 2] - at[n + 1]), man.Rest[leg], man.Rest[leg + 1]));
            }
        }

        Frame Root => Frame.Compose(man.RootAt, man.RootRot, man.RootScale);

        void Gauge(out Frame frame)
        {
            var root = Root;
            frame = root * Frame.Compose(man.Pos[Bone.Hips], man.Rot[Bone.Hips], new V3(1, 1, 1));
            for (var side = 0; side < 2; side++)
            {
                int leg = side == 0 ? Bone.LeftLeg : Bone.RightLeg, c = side * Strand.Capsule;
                V3 a = root.Apply(V3.Lerp(man.Pos[leg], man.Pos[leg + 1], 0.12)), b = root.Apply(man.Pos[leg + 1]);
                (caps[c], caps[c + 1], caps[c + 2]) = (a.X, a.Y, a.Z);
                (caps[c + 3], caps[c + 4], caps[c + 5]) = (b.X, b.Y, b.Z);
                caps[c + 6] = thick * man.RootScale.Y;
            }
        }

        /// <summary>站着不动会垂成什么样，直接摆好：拍照用</summary>
        public void Hang()
        {
            if (!On) return;
            Gauge(out var frame);
            foreach (var s in still)
            {
                s.Fresh = true;
                s.Swing(frame, caps, 2, 0);
            }
            Place(still);
        }

        /// <summary>往前走 dt 秒。人的姿势和位置都定好以后调</summary>
        internal void Sway(double dt)
        {
            if (!On) return;
            Gauge(out var frame);
            foreach (var s in loose) s.Swing(frame, caps, 2, dt);
            Place(loose);
        }

        /// <summary>离大腿表面多远（算上里面的裤子和布的余量），都是相对骨盆的</summary>
        double Clear(V3 p, V3 a, V3 b)
        {
            var l = b - a;
            var u = Math.Min(1, Math.Max(0, V3.Dot(p - a, l) / l.LengthSq));
            return V3.Distance(p, a + l * u) - thick * (ThighTop - ThighDrop * u);
        }

        /// <summary>一条链子上查四处：上半截偏下、第一节末尾、第二节中间、裙边</summary>
        static V3 Spot(int i, V3 joint, V3 one, V3 two) => joint + (i == 0 ? one * 0.6 : i == 1 ? one : one + two * (i == 2 ? 0.5 : 1));

        /// <summary>
        /// 大腿抬起来，这一条至少要往外掀多少才在大腿外面。物理那一步追不上抬得快的腿，
        /// 也只看两个点；布不能插在腿里，所以最后再照这个数保一次底
        /// </summary>
        double Lift(int k, int side, V3 joint, V3 one, V3 two, V3 a, V3 b)
        {
            double Worst(double angle)
            {
                var q = Quat.Around(hinge[k], angle);
                V3 u = one.Turn(q), w = two.Turn(q);
                var least = 1.0;
                for (var i = 0; i < Spots; i++) least = Math.Min(least, Clear(Spot(i, joint, u, w), a, b) - rest[(k * 2 + side) * Spots + i]);
                return least;
            }
            if (Worst(0) >= -1e-9) return 0;
            const double stride = 0.14;
            for (var i = 1; i <= 14; i++)
            {
                if (Worst(i * stride) < 0 && i < 14) continue;
                double low = (i - 1) * stride, high = i * stride;
                for (var j = 0; j < 5; j++)
                {
                    var half = (low + high) / 2;
                    if (Worst(half) < 0) low = half;
                    else high = half;
                }
                return high;
            }
            return 0;
        }

        /// <summary>过了 knee 就越来越推不动，最多到 most</summary>
        static double Ease(double x, double knee, double most) => x <= knee ? x : knee + (most - knee) * (1 - 1 / (1 + (x - knee) / (most - knee)));

        /// <summary>
        /// 布有自己的硬挺：往外最多掀到 most，往里只让一点，往两边歪一点点。
        /// 不拦着的话，跳起来往下落、扑在地上，整圈裙子会翻过去皱成一团
        /// </summary>
        static V3 Kept(in V3 side, in V3 rest, in V3 now, double most)
        {
            var out_ = new V3(side.Z, 0, -side.X);
            double was = Atan2(V3.Dot(rest, out_), -rest.Y), angle = Atan2(V3.Dot(now, out_), -now.Y) - was;
            // 翻过头顶的算往外翻的
            if (angle < -1.8) angle += 2 * Math.PI;
            angle = was + (angle > 0 ? Ease(angle, most * 0.5, most) : -Ease(-angle, 0.06, 0.16));
            double lean = V3.Dot(now, side), sway = lean > 0 ? Ease(lean, 0.10, 0.26) : -Ease(-lean, 0.10, 0.26), flat = Math.Sqrt(1 - sway * sway);
            return side * sway + out_ * (flat * Sin(angle)) - new V3(0, flat * Cos(angle), 0);
        }

        void Place(Strand[] from)
        {
            var undo = Root.Undo(out var w);
            var hips = man.Rot[Bone.Hips];
            var back = hips.Inverse();
            for (var k = 0; k < many; k++)
            {
                var at = undo.Apply(from[k].Where(0)) * w;
                for (var i = 0; i < Links; i++)
                {
                    var next = undo.Apply(from[k].Where(i + 1)) * w;
                    turn[k * Links + i] = Quat.Between(way[k * Links + i], Kept(hinge[k], way[k * Links + i], (next - at).Normalized.Turn(back), i == 0 ? 0.62 : 0.86));
                    at = next;
                }
            }
            // 旁边的也带上几成：布是连着的
            for (var k = 0; k < many; k++)
            {
                int left = (k + many - 1) % many, right = (k + 1) % many;
                for (var i = 0; i < Links; i++)
                {
                    var n = k * Links + i;
                    Quat q = turn[n], a = turn[left * Links + i], b = turn[right * Links + i];
                    Rot[n] = new Quat(q.X + Share * (a.X + b.X), q.Y + Share * (a.Y + b.Y), q.Z + Share * (a.Z + b.Z), q.W + Share * (a.W + b.W)).Normalized;
                }
                need[k] = 0;
            }
            for (var side = 0; side < 2; side++)
            {
                var leg = side == 0 ? Bone.LeftLeg : Bone.RightLeg;
                V3 a = (man.Pos[leg] - man.Pos[Bone.Hips]).Turn(back), b = (man.Pos[leg + 1] - man.Pos[Bone.Hips]).Turn(back);
                for (var k = 0; k < many; k++)
                {
                    var n = k * Links;
                    var more = Lift(k, side, Rest[n] - man.Rest[Bone.Hips], (Rest[n + 1] - Rest[n]).Turn(Rot[n]), (from[k].At[Links] - from[k].At[Links - 1]).Turn(Rot[n + 1]), a, b);
                    if (more > need[k]) need[k] = more;
                }
            }
            for (var k = 0; k < many; k++)
            {
                double left = need[(k + many - 1) % many], right = need[(k + 1) % many];
                lift[k] = Math.Max(need[k], Math.Max(Math.Max(left, right) * 0.72, (left + right) * 0.5));
            }
            for (var k = 0; k < many; k++)
            {
                var up = lift[k] > 0 ? Quat.Around(hinge[k], lift[k]) : Quat.Identity;
                var joint = (Rest[k * Links] - man.Rest[Bone.Hips]).Turn(hips) + man.Pos[Bone.Hips];
                for (var i = 0; i < Links; i++)
                {
                    var n = k * Links + i;
                    Rot[n] = hips * (up * Rot[n]);
                    Pos[n] = joint;
                    if (i + 1 < Links) joint += (Rest[n + 1] - Rest[n]).Turn(Rot[n]);
                }
            }
        }
    }
}
