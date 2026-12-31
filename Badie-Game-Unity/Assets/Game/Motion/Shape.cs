// 体型：身高和滑杆 → 模型上每个点挪到哪、每根骨头站在哪。只做加减乘除，不碰引擎。
//
// shape.bin 里有三张粗网格：身体、上衣、短裤，只存左半边。每根滑杆的两头各存“粗网格上每个点挪多少”；
// 模型上的点记着自己落在哪个粗三角形里，按那三个点插值。右边的点照镜子过去。
//
// 十八项的意思（−1…1，0 是标准；Height 是米）：
//   Height 身高（高的人腿长头小，不是整个放大）  Weight 整个人的胖瘦（肚子、脸、脖子一起变）  Muscle 肌肉（倒三角、三角肌、小腿肚）
//   Shoulders 肩宽  Chest 胸围  Waist 腰围  Hips 胯宽  Arms 上臂粗细  Forearms 小臂粗细  Thighs 大腿  Calves 小腿
//   Legs 腿长（总高不变）  Reach 手臂长  Neck 脖子粗细  Head 头大小  Face 脸宽  Jaw 下颌方不方  Chin 下巴长短
//
// 对应网页版的 shape.ts，和它逐位相同：哪儿存成三十二位、先乘哪个后乘哪个都不能动。换人时不要新内存

using System;
using Badie.Rules;

namespace Badie.Motion
{
    /// <summary>头整个怎么变：新位置 = 原位置 × Scale + At，站姿坐标，米。头发、发带照这个套</summary>
    public struct Skull
    {
        public double Scale;
        public V3 At;
        public static readonly Skull Plain = new Skull { Scale = 1 };
        public V3 Onto(in V3 p) => new V3(p.X * Scale + At.X, p.Y * Scale + At.Y, p.Z * Scale + At.Z);
    }

    /// <summary>一块模型落在哪张粗网格上</summary>
    sealed class Bound
    {
        public int Cage;
        /// <summary>每个点在第几个粗三角形里</summary>
        public ushort[] Tri;
        /// <summary>在三角形里的位置：第二、第三个角各占几成</summary>
        public float[] At;
    }

    /// <summary>身上的一块，变成这个人的体型以后。和 Part 里的一样三个数一组</summary>
    public sealed class Fitted
    {
        public readonly Part Part;
        public readonly float[] Spots;
        public readonly sbyte[] Facing;

        internal Fitted(Part part)
        {
            Part = part;
            Spots = (float[])part.Spots.Clone();
            Facing = (sbyte[])part.Facing.Clone();
        }
    }

    /// <summary>一个人的体型，算好的。每人一份，换身材时原地重写</summary>
    public sealed class Form
    {
        /// <summary>每根骨头比标准站姿挪了多少，x y z 挨着放</summary>
        public readonly float[] Rest;
        public Skull Skull = Skull.Plain;
        /// <summary>比标准体型粗了多少（米）：躯干两侧、肚子、后背、大腿、小腿、上臂。手臂和拍子照这个让开</summary>
        public readonly double[] Thick = new double[6];
        /// <summary>裙子一圈的点（腰、中间、裙边挨着放）；大腿多粗。潮玩人物才有</summary>
        internal V3[] Hem;
        internal double Thigh;
        /// <summary>身上的每一块，次序照 Shapes.Names；潮玩人物的照 Closet.Get</summary>
        public Fitted[] Parts { get; private set; }
        /// <summary>粗网格上每个点挪多少、法线转多少</summary>
        internal readonly float[][] Move, Turn;
        /// <summary>算的时候借用的格子</summary>
        internal readonly float[] Use;
        internal readonly float[][] One, Two;

        public Form(Shapes shapes)
        {
            Rest = new float[Figure.Count * 3];
            Parts = Array.ConvertAll(shapes.Parts, (p) => new Fitted(p));
            Use = new float[shapes.Stored];
            Move = Array.ConvertAll(shapes.Cages, (c) => new float[c.Points.Length]);
            Turn = Array.ConvertAll(shapes.Cages, (c) => new float[c.Points.Length]);
            One = Array.ConvertAll(shapes.Cages, (c) => new float[c.Points.Length]);
            Two = Array.ConvertAll(shapes.Cages, (c) => new float[c.Points.Length]);
        }

        /// <summary>潮玩人物：先空着，穿了衣服才有零件</summary>
        internal Form()
        {
            Rest = new float[Figure.Count * 3];
            Parts = new Fitted[0];
        }

        /// <summary>换一套零件。和身上的一样就不动，返回 false</summary>
        internal bool Wear(Part[] parts)
        {
            var same = parts.Length == Parts.Length;
            for (var i = 0; same && i < parts.Length; i++) same = Parts[i].Part == parts[i];
            if (same) return false;
            Parts = Array.ConvertAll(parts, (p) => Array.Find(Parts, (x) => x.Part == p) ?? new Fitted(p));
            return true;
        }

        /// <summary>没有这一块就是 null</summary>
        public Fitted this[string name]
        {
            get
            {
                foreach (var p in Parts) if (p.Part.Name == name) return p;
                return null;
            }
        }
    }

    /// <summary>体型文件，两个人共用一份</summary>
    public sealed class Shapes
    {
        /// <summary>模型本身多高（米）</summary>
        public const double Standard = 1.775;
        /// <summary>每人各有一份的零件：身体、衣服、鞋。发带、头发大家共用，跟着头放大就行</summary>
        public static readonly string[] Names = { "skin", "head", "shirt", "trim", "shorts", "shortsTrim", "sock", "upper", "sole", "lace" };
        /// <summary>长头发会碰到的那几块</summary>
        internal static readonly string[] Torso = { "shirt", "skin" };

        struct Field
        {
            /// <summary>哪根滑杆、往哪头</summary>
            public BodyPart Part;
            public int Sign;
            /// <summary>数据在第几份、乘多少（两头对称的只存一份）</summary>
            public int Of;
            public double Gain;
            /// <summary>头跟着放大多少</summary>
            public double Head;
            /// <summary>六处粗了多少，见 Form.Thick</summary>
            public double[] Thick;
            /// <summary>只管一处粗细的滑杆：和 Weight、Muscle 叠在一起时要收着点</summary>
            public bool Local;
        }

        internal sealed class Cage
        {
            public float[] Points;
            public ushort[] Tris;
            /// <summary>标准体型的法线（没归一，长度是面积）</summary>
            public float[] Normals;
            /// <summary>每个点挨着几个三角形，乘二</summary>
            public float[] Near;
        }

        readonly Field[] fields;
        readonly V3 centre;
        readonly double step;
        internal readonly Part[] Parts;
        internal readonly Cage[] Cages;
        /// <summary>每一份：三张粗网格各一段，再加骨头</summary>
        readonly short[][][] moves;
        readonly short[][] joints;
        internal int Stored => joints.Length;

        /// <summary>shape.bin，压着的、解开的都行。body 里哪几块跟着体型变，顺手记在它身上</summary>
        public Shapes(byte[] file, Model body)
        {
            var pack = new Packed(file);
            var h = pack.Head;
            var at = pack.Start;
            if (h["bones"].Count != Figure.Count) throw new Exception("骨头的数目对不上：" + h["bones"].Count);
            Parts = Array.ConvertAll(Names, (n) => body[n] ?? throw new Exception("模型里没有 " + n));
            centre = h["skull"].V3;
            step = h["step"].Number;
            fields = new Field[h["fields"].Count];
            for (var i = 0; i < fields.Length; i++)
            {
                var o = h["fields"][i];
                var name = o["k"].Text;
                var part = name == "tall" ? BodyPart.Height : (BodyPart)Enum.Parse(typeof(BodyPart), name, true);
                var f = fields[i] = new Field { Part = part, Sign = o["s"].Int, Of = o["of"].Int, Gain = o["gain"].Number, Head = o["head"].Number, Thick = new double[6] };
                for (var k = 0; k < 6; k++) f.Thick[k] = o["thick"][k].Number;
                fields[i].Local = (part >= BodyPart.Chest && part <= BodyPart.Calves) || part == BodyPart.Neck;
            }
            var layers = h["layers"];
            Cages = new Cage[layers.Count];
            for (var i = 0; i < Cages.Length; i++)
            {
                var c = Cages[i] = new Cage { Points = Array.ConvertAll(Column(pack.Bytes, ref at, layers[i]["points"].Int, 3), (x) => (float)(x * 1e-4)) };
                c.Tris = Array.ConvertAll(Column(pack.Bytes, ref at, layers[i]["tris"].Int, 3), (x) => unchecked((ushort)x));
                c.Normals = new float[c.Points.Length];
                c.Near = new float[c.Points.Length / 3];
                Facing(c.Points, c.Tris, c.Normals);
                foreach (var p in c.Tris) c.Near[p] += 2;
            }
            for (var i = 0; i < Cages.Length; i++)
            {
                var parts = layers[i]["parts"];
                for (var k = 0; k < parts.Count; k++)
                {
                    var n = parts[k]["count"].Int;
                    var tri = Array.ConvertAll(Column(pack.Bytes, ref at, n, 1), (x) => unchecked((ushort)x));
                    var p = body[parts[k]["name"].Text];
                    if (p == null || p.Count != n) continue;
                    p.Bound = new Bound { Cage = i, Tri = tri, At = Settle(p.Spots, tri, Cages[i]) };
                }
            }
            moves = new short[h["stored"].Int][][];
            joints = new short[moves.Length][];
            for (var i = 0; i < moves.Length; i++)
            {
                moves[i] = new short[Cages.Length][];
                for (var l = 0; l < Cages.Length; l++) moves[i][l] = Column(pack.Bytes, ref at, Cages[l].Points.Length / 3, 3);
                joints[i] = Column(pack.Bytes, ref at, Figure.Count, 3);
            }
        }

        /// <summary>一列一列存的差值，高低字节分开；加回来</summary>
        static short[] Column(byte[] b, ref int at, int rows, int columns)
        {
            var into = new short[rows * columns];
            for (var k = 0; k < columns; k++, at += rows * 2)
            {
                var sum = 0;
                for (var i = 0; i < rows; i++)
                {
                    sum += b[at + i] | (b[at + rows + i] << 8);
                    into[i * columns + k] = unchecked((short)sum);
                }
            }
            return into;
        }

        /// <summary>每一份数据用几成</summary>
        void Mix(double height, in Shape shape, Form into, out double head)
        {
            var use = into.Use;
            var thick = into.Thick;
            Array.Clear(use, 0, use.Length);
            Array.Clear(thick, 0, thick.Length);
            head = 0;
            double fat = JsMath.Clamp(shape.Weight, -1, 1), big = JsMath.Clamp(shape.Muscle, -1, 1);
            for (var i = 0; i < fields.Length; i++)
            {
                ref readonly var f = ref fields[i];
                var v = JsMath.Clamp(f.Part == BodyPart.Height ? (height - Standard) / 0.225 : shape[f.Part], -1, 1);
                var w = Math.Max(0, v * f.Sign);
                if (w == 0) continue;
                // 几样都往一头拉：越往后加的越少，瘦的不会瘦成棍子，壮的不会撑成球
                if (f.Part == BodyPart.Muscle) w *= 1 - (f.Sign > 0 ? 0.3 : 0.6) * Math.Max(0, fat * f.Sign);
                else if (f.Local) w *= 1 - (f.Sign > 0 ? 0.5 : 0.75) * (0.6 * Math.Max(0, fat * f.Sign) + 0.4 * Math.Max(0, big * f.Sign));
                use[f.Of] = (float)(use[f.Of] + w * f.Gain);
                head += w * f.Head;
                for (var k = 0; k < 6; k++) thick[k] += w * f.Thick[k];
            }
        }

        /// <summary>照身高和滑杆算出一副身材：骨架、头、每一块的点和法线，都写进 into</summary>
        public void Build(double height, in Shape shape, Form into)
        {
            Mix(height, shape, into, out var head);
            var rest = into.Rest;
            Array.Clear(rest, 0, rest.Length);
            foreach (var m in into.Move) Array.Clear(m, 0, m.Length);
            for (var i = 0; i < into.Use.Length; i++)
            {
                double w = into.Use[i];
                if (w == 0) continue;
                var j = joints[i];
                for (var k = 0; k < rest.Length; k++) rest[k] = (float)(rest[k] + j[k] * w * 1e-5);
                for (var l = 0; l < Cages.Length; l++)
                {
                    var from = moves[i][l];
                    var to = into.Move[l];
                    var k = w * step;
                    for (var n = 0; n < to.Length; n++) to[n] = (float)(to[n] + from[n] * k);
                }
            }
            for (var l = 0; l < Cages.Length; l++)
            {
                var c = Cages[l];
                float[] now = into.One[l], normals = into.Two[l], move = into.Move[l];
                for (var n = 0; n < now.Length; n++) now[n] = (float)((double)c.Points[n] + move[n]);
                Array.Clear(normals, 0, normals.Length);
                Facing(now, c.Tris, normals);
                Swing(c.Normals, normals, into.Turn[l]);
                Even(into.Turn[l], into.One[l], into.Two[l], c);
            }
            into.Skull = new Skull { Scale = 1 + head, At = new V3(-head * centre.X, -head * centre.Y, -head * centre.Z) };
            foreach (var p in into.Parts)
            {
                if (p.Part.Bound != null) Carve(p.Part, into, p.Spots, p.Facing);
                else Shift(p.Part, into, p.Spots);
            }
        }

        /// <summary>把一块变成这个体型</summary>
        void Carve(Part part, Form form, float[] spots, sbyte[] facing)
        {
            var bound = part.Bound;
            var tris = Cages[bound.Cage].Tris;
            float[] still = part.Spots, move = form.Move[bound.Cage], turn = form.Turn[bound.Cage], at = bound.At;
            var from = part.Facing;
            for (var i = 0; i < part.Count; i++)
            {
                var t = bound.Tri[i] * 3;
                int a = tris[t] * 3, b = tris[t + 1] * 3, c = tris[t + 2] * 3;
                double v = at[i * 2], w = at[i * 2 + 1], u = 1 - v - w;
                var p = i * 3;
                double x0 = still[p];
                var side = x0 < 0 ? -1 : 1;
                // 胖的人两条大腿会挤到一起：各自留在自己那一边
                var x = Math.Max(x0 * side + u * move[a] + v * move[b] + w * move[c], Math.Min(x0 * side, 0.003));
                spots[p] = (float)(x * side);
                spots[p + 1] = (float)(still[p + 1] + u * move[a + 1] + v * move[b + 1] + w * move[c + 1]);
                spots[p + 2] = (float)(still[p + 2] + u * move[a + 2] + v * move[b + 2] + w * move[c + 2]);
                // 法线跟着这一片皮肤一起转
                var gx = u * turn[a] + v * turn[b] + w * turn[c];
                var gy = u * turn[a + 1] + v * turn[b + 1] + w * turn[c + 1];
                var gz = u * turn[a + 2] + v * turn[b + 2] + w * turn[c + 2];
                double nx = from[p] * side, ny = from[p + 1], nz = from[p + 2];
                var k = 2 / (1 + gx * gx + gy * gy + gz * gz);
                var cx = gy * nz - gz * ny + nx;
                var cy = gz * nx - gx * nz + ny;
                var cz = gx * ny - gy * nx + nz;
                // n + k · g × (n + g × n)
                facing[p] = Byte((nx + k * (gy * cz - gz * cy)) * side);
                facing[p + 1] = Byte(ny + k * (gz * cx - gx * cz));
                facing[p + 2] = Byte(nz + k * (gx * cy - gy * cx));
            }
        }

        /// <summary>鞋不变形，整只跟着脚踝挪：不在粗网格上的都这么算</summary>
        static void Shift(Part part, Form form, float[] spots)
        {
            const int k = Bone.LeftFoot * 3;
            var still = part.Spots;
            for (var p = 0; p < still.Length; p += 3)
            {
                spots[p] = (float)((double)still[p] + (double)form.Rest[k] * (still[p] < 0 ? -1 : 1));
                spots[p + 1] = (float)((double)still[p + 1] + form.Rest[k + 1]);
                spots[p + 2] = (float)((double)still[p + 2] + form.Rest[k + 2]);
            }
        }

        /// <summary>四舍五入成一个字节：过了头照网页那样绕回去</summary>
        static sbyte Byte(double x) => unchecked((sbyte)(int)Math.Floor(x + 0.5));

        /// <summary>每个点的法线：周围三角形的加起来，大的说话算数。中缝上的点左右对称，x 是 0</summary>
        static void Facing(float[] points, ushort[] tris, float[] into)
        {
            for (var i = 0; i < tris.Length; i += 3)
            {
                int a = tris[i] * 3, b = tris[i + 1] * 3, c = tris[i + 2] * 3;
                double ax = points[a], ay = points[a + 1], az = points[a + 2];
                double ux = points[b] - ax, uy = points[b + 1] - ay, uz = points[b + 2] - az;
                double vx = points[c] - ax, vy = points[c + 1] - ay, vz = points[c + 2] - az;
                double x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
                Add(into, a, x, y, z);
                Add(into, b, x, y, z);
                Add(into, c, x, y, z);
            }
            for (var p = 0; p < into.Length; p += 3) if (points[p] == 0) into[p] = 0;
        }
        static void Add(float[] into, int p, double x, double y, double z)
        {
            into[p] = (float)(into[p] + x);
            into[p + 1] = (float)(into[p + 1] + y);
            into[p + 2] = (float)(into[p + 2] + z);
        }

        /// <summary>从 a 转到 b：方向是转轴，长短是半角的正切。能直接插值</summary>
        static void Swing(float[] a, float[] b, float[] into)
        {
            for (var p = 0; p < a.Length; p += 3)
            {
                double ax = a[p], ay = a[p + 1], az = a[p + 2], bx = b[p], by = b[p + 1], bz = b[p + 2];
                var size = Math.Sqrt((ax * ax + ay * ay + az * az) * (bx * bx + by * by + bz * bz));
                var k = 1 / Math.Max(size + ax * bx + ay * by + az * bz, 1e-12);
                into[p] = (float)((ay * bz - az * by) * k);
                into[p + 1] = (float)((az * bx - ax * bz) * k);
                into[p + 2] = (float)((ax * by - ay * bx) * k);
            }
        }

        /// <summary>抹匀三遍：粗网格一格一格的，平涂的明暗分界会跟着起毛边。算完还放在 turn 里</summary>
        static void Even(float[] turn, float[] one, float[] two, Cage cage)
        {
            Even(turn, one, cage);
            Even(one, two, cage);
            Even(two, turn, cage);
        }
        static void Even(float[] from, float[] to, Cage cage)
        {
            Array.Clear(to, 0, to.Length);
            var tris = cage.Tris;
            for (var i = 0; i < tris.Length; i += 3)
            {
                int a = tris[i] * 3, b = tris[i + 1] * 3, c = tris[i + 2] * 3;
                for (var n = 0; n < 3; n++)
                {
                    double x = from[a + n], y = from[b + n], z = from[c + n], sum = x + y + z;
                    to[a + n] = (float)(to[a + n] + (sum - x));
                    to[b + n] = (float)(to[b + n] + (sum - y));
                    to[c + n] = (float)(to[c + n] + (sum - z));
                }
            }
            for (var p = 0; p < to.Length; p++) to[p] = (float)(0.4 * from[p] + 0.6 * to[p] / Math.Max(1, cage.Near[p / 3]));
        }

        /// <summary>每个点落在粗三角形的哪儿（最近的那一点，第二、第三个角各占几成）</summary>
        static float[] Settle(float[] still, ushort[] tri, Cage cage)
        {
            var into = new float[tri.Length * 2];
            for (var i = 0; i < tri.Length; i++)
            {
                V3 Corner(int k)
                {
                    var p = cage.Tris[tri[i] * 3 + k] * 3;
                    return new V3(cage.Points[p], cage.Points[p + 1], cage.Points[p + 2]);
                }
                var a = Corner(0);
                V3 u = Corner(1) - a, v = Corner(2) - a, q = new V3(Math.Abs(still[i * 3]), still[i * 3 + 1], still[i * 3 + 2]) - a;
                double d00 = V3.Dot(u, u), d01 = V3.Dot(u, v), d11 = V3.Dot(v, v), d20 = V3.Dot(q, u), d21 = V3.Dot(q, v);
                var all = Math.Max(d00 * d11 - d01 * d01, 1e-18);
                var s = (d11 * d20 - d01 * d21) / all;
                var t = (d00 * d21 - d01 * d20) / all;
                if (s < 0 || t < 0 || s + t > 1)
                {
                    // 在三角形外面：落到最近的那条边上
                    var best = double.PositiveInfinity;
                    Edge(q, default, u, 0, 0, 1, 0, ref best, ref s, ref t);
                    Edge(q, u, v - u, 1, 0, 0, 1, ref best, ref s, ref t);
                    Edge(q, v, new V3(-v.X, -v.Y, -v.Z), 0, 1, 0, 0, ref best, ref s, ref t);
                }
                into[i * 2] = (float)s;
                into[i * 2 + 1] = (float)t;
            }
            return into;
        }
        static void Edge(in V3 q, in V3 from, in V3 along, double s0, double t0, double s1, double t1, ref double best, ref double s, ref double t)
        {
            var k = Math.Min(1, Math.Max(0, V3.Dot(q - from, along) / Math.Max(V3.Dot(along, along), 1e-18)));
            var far = V3.DistanceSq(new V3(from.X + along.X * k, from.Y + along.Y * k, from.Z + along.Z * k), q);
            if (far >= best) return;
            best = far;
            s = s0 + (s1 - s0) * k;
            t = t0 + (t1 - t0) * k;
        }
    }
}
