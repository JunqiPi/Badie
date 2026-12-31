// 潮玩人物的衣橱和体型。
// 衣橱：上衣一件、下装一件、腿上一件，用到才读，和鞋子拼成一块（画一次）。
// 体型：不用数据文件。每根骨头挪到哪、变粗多少直接算，模型上的点按自己跟哪几根骨头走来变。
//
// 对应网页版的 popwear.ts

using System;
using System.Collections.Generic;
using Badie.Rules;

namespace Badie.Motion
{
    public sealed class Closet
    {
        readonly Model body;
        readonly Func<string, Model> file;
        readonly Dictionary<string, Part[]> made = new Dictionary<string, Part[]>();

        /// <summary>file：按名字（top-…、bottom-…、legs-…）拿一件衣服</summary>
        public Closet(Model body, Func<string, Model> file) => (this.body, this.file) = (body, file);

        /// <summary>穿上这一身以后身上有哪几块：皮肤、头、衣服鞋子，有露出来的腿和肩膀就再加一块（用皮肤的颜色）</summary>
        public Part[] Get(Look look)
        {
            string top = look.Top ?? "zip", bottom = FeaturesRules.Cut(look.Bottom ?? "wide"), legs = FeaturesRules.LegsOf(look), key = top + "/" + bottom + "/" + legs;
            if (made.TryGetValue(key, out var parts)) return parts;
            Model a = file("top-" + top), b = file("bottom-" + bottom), c = legs == null ? null : file("legs-" + legs);
            var list = new List<Part> { body["skin"], body["head"], Join("wear", body["wear"], a["wear"], b["wear"], c?["wear"]) };
            // 没袖子的上衣露肩膀；下装带着短上衣底下露出来的腰，腿上那件带着露出来的腿
            var shoulders = top is "tank" or "vest" or "slouch" or "armlet" ? body["shoulders"] : null;
            // 长袖里面的手臂不画：袖子比小臂只大一点，弯起来会从里面顶出来
            var arms = top is "bomber" or "shell" or "slouch" or "puffer" or "jacket" ? null : body["arms"];
            if (shoulders != null || arms != null || b["legs"] != null || c?["legs"] != null) list.Add(Join("legs", shoulders, arms, b["legs"], c?["legs"]));
            return made[key] = list.ToArray();
        }

        /// <summary>几块拼成一块：点挨着放，三角形的编号往后挪。空的跳过</summary>
        static Part Join(string name, params Part[] some)
        {
            var list = Array.FindAll(some, (p) => p != null);
            T[] All<T>(Func<Part, T[]> of)
            {
                var size = 0;
                foreach (var p in list) size += of(p).Length;
                var into = new T[size];
                var at = 0;
                foreach (var p in list)
                {
                    of(p).CopyTo(into, at);
                    at += of(p).Length;
                }
                return into;
            }
            ushort[] Tris(Func<Part, ushort[]> of)
            {
                var into = All(of);
                int at = 0, first = 0;
                foreach (var p in list)
                {
                    for (var n = of(p).Length; n > 0; n--, at++) into[at] = (ushort)(into[at] + first);
                    first += p.Count;
                }
                return into;
            }
            var count = 0;
            foreach (var p in list) count += p.Count;
            return new Part
            {
                Name = name, Count = count, Spots = All((p) => p.Spots), Facing = All((p) => p.Facing), Ink = All((p) => p.Ink), Joints = All((p) => p.Joints), Weights = All((p) => p.Weights), Paint = All((p) => p.Paint),
                Full = Tris((p) => p.Full), Lite = Tris((p) => p.Lite ?? p.Full),
            };
        }
    }

    public sealed class PopShapes
    {
        /// <summary>每根骨头：原来在哪、现在在哪、朝哪，再加沿着骨头拉长多少、变粗多少、根上变粗多少</summary>
        struct Way
        {
            public V3 From, To, Axis;
            public double Long, Thick, Root;
            public bool Arm;
        }

        readonly Skeleton bones;
        readonly Way[] way;
        readonly V3[] now = new V3[Figure.Count];
        static readonly V3 pivot = new V3(0, 1.448, -0.056);
        static readonly int[] spine = { Bone.Hips, Bone.Spine1, Bone.Spine2, Bone.Chest, Bone.Neck1, Bone.Neck2, Bone.Head, Bone.LeftShoulder, Bone.RightShoulder };

        public PopShapes(Skeleton bones)
        {
            this.bones = bones;
            way = new Way[bones.Names.Length];
        }

        /// <summary>鞋比做好的大多少</summary>
        const double Shoe = 1.28;
        /// <summary>脖子缩短多少（米）</summary>
        const double Short = 0.030;
        /// <summary>手臂的皮肤离骨头多远（米）</summary>
        const double Skin = 0.044;

        static double Unit(double x) => JsMath.Clamp(x, -1, 1);
        /// <summary>往胖、往壮走得比往瘦走得远：比赛里人小，要一眼看出来</summary>
        static double Bold(double x) => Unit(x) * (x > 0 ? 1.5 : 1);
        static double Smooth(double t)
        {
            var x = Math.Min(1, Math.Max(0, t));
            return x * x * (3 - 2 * x);
        }

        /// <summary>照身高和滑杆算出一副身材：骨架、头、每一块的点和法线，都写进 into</summary>
        public void Build(double height, in Shape shape, Form into)
        {
            var at = bones.Own;
            var tall = Unit((height - Shapes.Standard) / 0.225);
            double fat = Bold(shape.Weight), big = Bold(shape.Muscle), legs = Unit(shape.Legs), reach = Unit(shape.Reach), shoulders = Unit(shape.Shoulders), hips = Unit(shape.Hips), waist = Unit(shape.Waist), chest = Unit(shape.Chest), neck = Unit(shape.Neck);
            double arms = Unit(shape.Arms), forearms = Unit(shape.Forearms), thighs = Unit(shape.Thighs), calves = Unit(shape.Calves);
            var leg = 1 + 0.12 * legs + 0.055 * tall;
            var arm = 1 + 0.08 * reach + 0.03 * tall;
            var trunk = 1 - 0.06 * legs;
            var up = (leg - 1) * (at[Bone.LeftLeg].Y - at[Bone.LeftFoot].Y);
            foreach (var i in spine) now[i] = new V3(at[i].X, at[Bone.Hips].Y + up + (at[i].Y - at[Bone.Hips].Y) * trunk, at[i].Z);
            // 脖子短一截：头大身子小，脖子一长就显得头是插在上面的
            now[Bone.Neck2] -= new V3(0, Short / 2, 0);
            now[Bone.Head] -= new V3(0, Short, 0);
            var wide = 0.010 + 0.05 * shoulders + 0.018 * big + 0.012 * fat;
            var hipWide = 0.014 * hips + 0.012 * fat;
            for (var side = 0; side < 2; side++)
            {
                int first = side == 0 ? Bone.LeftShoulder : Bone.RightShoulder, thigh = first + 4, x = side == 0 ? 1 : -1;
                void Go(int a, double k, double dx = 0) => now[a + 1] = now[a] + (at[a + 1] - at[a]) * k + new V3(x * dx, 0, 0);
                Go(first, 1, wide);
                Go(first + 1, arm);
                Go(first + 2, arm);
                now[thigh] = at[thigh] + new V3(x * hipWide, up, 0);
                Go(thigh, leg);
                Go(thigh + 1, leg);
                Go(thigh + 2, 1);
            }
            // 每一种骨头变粗多少、拉长多少
            (double Thick, double Long) Of(int bone)
            {
                var kind = bone >= Bone.LeftShoulder ? bone - 8 : bone;
                switch (kind)
                {
                    case Bone.Hips: return (1.05 + 0.22 * fat + 0.05 * big + 0.12 * hips, trunk);
                    case Bone.Spine1: return (1.18 + 0.33 * fat + 0.02 * big + 0.14 * waist, trunk);
                    case Bone.Spine2: return (1.19 + 0.32 * fat + 0.08 * big + 0.13 * waist, trunk);
                    case Bone.Chest: return (1.13 + 0.24 * fat + 0.20 * big + 0.13 * chest + 0.07 * shoulders, trunk);
                    case Bone.Neck1: case Bone.Neck2: return (1 + 0.10 * fat + 0.13 * big + 0.16 * neck, 1);
                    case Bone.RightShoulder: return (1 + 0.08 * fat + 0.10 * big, 1);
                    case Bone.RightArm: return (1.18 + 0.20 * fat + 0.50 * big + 0.34 * arms, arm);
                    case Bone.RightForeArm: return (1.22 + 0.15 * fat + 0.30 * big + 0.24 * forearms, arm);
                    case Bone.RightHand: return (1.10 + 0.05 * fat + 0.08 * big, 1);
                    case Bone.RightLeg: return (1.10 + 0.18 * fat + 0.13 * big + 0.14 * thighs, leg);
                    case Bone.RightShin: return (1.10 + 0.13 * fat + 0.15 * big + 0.16 * calves, leg);
                    case Bone.RightLeg + 2: case Bone.RightLeg + 3: return (Shoe, Shoe);
                    default: return (1, 1);
                }
            }
            for (var i = 0; i < way.Length; i++)
            {
                // 分担扭转的骨头跟着自己那一节
                var p = i < Figure.Count ? i : bones.Parents[i];
                var kind = p >= Bone.LeftShoulder ? p - 8 : p;
                var limb = kind == Bone.RightArm || kind == Bone.RightForeArm || kind == Bone.RightLeg || kind == Bone.RightShin;
                var (thick, longer) = Of(p);
                V3 from = at[p], to = now[p];
                // 肩膀宽了，衣服的肩头跟着出去，不和手臂脱开
                if (kind == Bone.RightShoulder) to += new V3(p == Bone.LeftShoulder ? wide : -wide, 0, 0);
                // 鞋从脚腕正下方的地面往外放大，鞋底还踩在地上
                if (kind == Bone.RightLeg + 2 || kind == Bone.RightLeg + 3)
                {
                    var foot = p - (kind - (Bone.RightLeg + 2));
                    (from, to) = (new V3(at[foot].X, 0, at[foot].Z), new V3(now[foot].X, 0, now[foot].Z));
                }
                way[i] = new Way { From = from, To = to, Root = kind == Bone.RightArm ? Math.Min(1, thick) : thick, Axis = limb ? (at[p + 1] - at[p]).Normalized : V3.Up, Long = longer, Thick = thick, Arm = kind == Bone.RightArm || kind == Bone.RightForeArm };
            }
            for (var i = 0; i < Figure.Count; i++)
            {
                var d = now[i] - at[i];
                into.Rest[i * 3] = (float)d.X;
                into.Rest[i * 3 + 1] = (float)d.Y;
                into.Rest[i * 3 + 2] = (float)d.Z;
            }
            var scale = 1 + 0.07 * Unit(shape.Head) - 0.035 * tall;
            into.Skull = new Skull { Scale = scale, At = pivot * (1 - scale) + (now[Bone.Head] - at[Bone.Head]) };
            double belly = Of(Bone.Spine1).Thick - 1, upper = Of(Bone.RightArm).Thick - 1;
            (into.Thick[0], into.Thick[1], into.Thick[2]) = (0.12 * belly, 0.1 * belly, 0.1 * belly);
            (into.Thick[3], into.Thick[4], into.Thick[5]) = (0.07 * (Of(Bone.RightLeg).Thick - 1), 0.05 * (Of(Bone.RightShin).Thick - 1), 0.04 * upper);
            // 裙子跟着胯放大
            if (bones.Hem.Length > 0)
            {
                int links = bones.HemLinks, rows = links + 1;
                into.Hem ??= new V3[bones.Hem.Length * rows];
                for (var i = 0; i < into.Hem.Length; i++) into.Hem[i] = Carry(Bone.Hips, i % rows == links ? bones.Hem[i / rows] : at[bones.HemFirst + i / rows * links + i % rows]);
                into.Thigh = 0.070 * Of(Bone.RightLeg).Thick;
            }
            double face = Unit(shape.Face), jaw = Unit(shape.Jaw), chin = Unit(shape.Chin);
            foreach (var p in into.Parts)
            {
                if (p.Part.Name == "head") Head(p, into.Skull, face, jaw, chin);
                else Carve(p);
            }
        }

        /// <summary>站姿时长在骨头 bone 上的一个点，换了身材以后在哪</summary>
        V3 Carry(int bone, in V3 p)
        {
            ref readonly var q = ref way[bone];
            var d = p - q.From;
            return q.To + d * q.Thick + q.Axis * (V3.Dot(d, q.Axis) * (q.Long - q.Thick));
        }

        static void Head(Fitted p, in Skull skull, double face, double jaw, double chin)
        {
            var still = p.Part.Spots;
            for (var i = 0; i < still.Length; i += 3)
            {
                double y = still[i + 1];
                // 脸宽管太阳穴往下，下颌管下巴两边，下巴管最底下那一截
                var x = still[i] * (1 + 0.06 * face * Smooth((1.78 - y) / 0.16) + 0.085 * jaw * Smooth((1.60 - y) / 0.1));
                var low = y - 0.016 * chin * Smooth((1.56 - y) / 0.1);
                p.Spots[i] = (float)(x * skull.Scale + skull.At.X);
                p.Spots[i + 1] = (float)(low * skull.Scale + skull.At.Y);
                // 鼻子的高低在 pop.py 里就捏好了，这里不再往回收
                p.Spots[i + 2] = (float)(still[i + 2] * skull.Scale + skull.At.Z);
            }
        }

        void Carve(Fitted into)
        {
            var part = into.Part;
            float[] still = part.Spots, spots = into.Spots;
            sbyte[] facing = part.Facing, normals = into.Facing;
            byte[] bone = part.Joints, weight = part.Weights;
            for (var v = 0; v < part.Count; v++)
            {
                int p = v * 3, o = v * 4;
                double x = 0, y = 0, z = 0, a = 0, b = 0, c = 0, sum = 0;
                double sx = still[p], sy = still[p + 1], sz = still[p + 2], fx = facing[p], fy = facing[p + 1], fz = facing[p + 2];
                for (var k = 0; k < 4; k++)
                {
                    double w = weight[o + k];
                    if (w == 0) continue;
                    ref readonly var q = ref way[bone[o + k]];
                    double dx = sx - q.From.X, dy = sy - q.From.Y, dz = sz - q.From.Z;
                    var along = dx * q.Axis.X + dy * q.Axis.Y + dz * q.Axis.Z;
                    // 手臂从肩头往下才粗起来，不从背心里顶出去
                    var thick = q.Root == q.Thick ? q.Thick : q.Root + (q.Thick - q.Root) * Smooth((along - 0.01) / 0.11);
                    // 袖子只跟着手臂往外让，不跟着放大：胖壮的人袖口才不会撑成尖角
                    if (thick > 1 && q.Arm)
                    {
                        var far = Math.Sqrt(Math.Max(0, dx * dx + dy * dy + dz * dz - along * along));
                        if (far > Skin) thick = 1 + (thick - 1) * Skin / far;
                    }
                    var t = along * (q.Long - thick);
                    x += w * (q.To.X + dx * thick + q.Axis.X * t);
                    y += w * (q.To.Y + dy * thick + q.Axis.Y * t);
                    z += w * (q.To.Z + dz * thick + q.Axis.Z * t);
                    var u = (fx * q.Axis.X + fy * q.Axis.Y + fz * q.Axis.Z) * (1 / q.Long - 1 / thick);
                    a += w * (fx / thick + q.Axis.X * u);
                    b += w * (fy / thick + q.Axis.Y * u);
                    c += w * (fz / thick + q.Axis.Z * u);
                    sum += w;
                }
                spots[p] = (float)(x / sum);
                spots[p + 1] = (float)(y / sum);
                spots[p + 2] = (float)(z / sum);
                var l = 127 / Math.Max(1e-6, Math.Sqrt(a * a + b * b + c * c));
                normals[p] = (sbyte)Math.Floor(a * l + 0.5);
                normals[p + 1] = (sbyte)Math.Floor(b * l + 0.5);
                normals[p + 2] = (sbyte)Math.Floor(c * l + 0.5);
            }
        }
    }
}
