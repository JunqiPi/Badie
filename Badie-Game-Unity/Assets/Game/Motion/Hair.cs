// 头发：刘海一块、后发一块，随便搭，每块是一个小文件。短的跟着 Figure 里那根弹簧晃（着色器里动）；
// 长的有自己的骨头链，算法在 Strands.cs。这里管三件事：套到这个人的头上、身体挡在哪、算好的位置写进骨头。
//
// 对应网页版的 hair.ts，算法的部分逐位相同

using System;
using System.Collections.Generic;
using Badie.Rules;

namespace Badie.Motion
{
    /// <summary>头上的一块头发，和它自己的骨头。换过的留着，再换回来不用重新造</summary>
    public sealed class Lock
    {
        public readonly string Name;
        public readonly Model Model;
        /// <summary>每根骨头在哪、朝哪，人自己的坐标。0 号就是头，看 Figure.Crown，不写在这儿</summary>
        public readonly V3[] Pos;
        public readonly Quat[] Rot;
        internal readonly Chain[] Chains;

        internal Lock(string name, Model model, bool pop)
        {
            Name = name;
            Model = model;
            Pos = new V3[model.Bones.Length];
            Rot = new Quat[model.Bones.Length];
            Array.Fill(Rot, Quat.Identity);
            Chains = Array.ConvertAll(model.Links, (l) => new Chain(l, model, pop));
            foreach (var c in Chains)
            {
                if (!pop || c.Link.By < 0) continue;
                c.Strand.By = Chains[c.Link.By].Strand;
                c.Still.By = Chains[c.Link.By].Still;
            }
        }
    }

    /// <summary>一条链子：正在晃的一份，和站着不动时垂下来的一份</summary>
    internal sealed class Chain
    {
        public readonly Link Link;
        public readonly Strand Strand, Still;
        /// <summary>每一节站姿时朝哪；每个点站姿时在哪（标准的头）</summary>
        public readonly V3[] Rest, Spots;

        public readonly double[] Radius;

        public Chain(Link link, Model model, bool pop)
        {
            Link = link;
            var n = link.Bones.Length;
            Spots = new V3[n + 1];
            for (var i = 0; i < n; i++) Spots[i] = model.Bones[link.Bones[i]];
            Spots[n] = link.End;
            Rest = new V3[n];
            for (var i = 0; i < n; i++) Rest[i] = (Spots[i + 1] - Spots[i]).Normalized;
            Strand = new Strand(n + 1, link.Speed, link.Damp, link.Air);
            Still = new Strand(n + 1, link.Speed, link.Damp, link.Air);
            Radius = pop ? Bulk(model) : link.Radius;
        }

        /// <summary>每个点那里，发束朝身体那面鼓出来多少：照网格量，文件里写的只当下限</summary>
        double[] Bulk(Model model)
        {
            var into = (double[])Link.Radius.Clone();
            var all = Array.ConvertAll(into, _ => new List<double>());
            foreach (var p in model.Parts)
                for (var v = 0; v < p.Count; v++)
                {
                    var most = 0;
                    for (var k = 1; k < 4; k++) if (p.Weights[v * 4 + k] > p.Weights[v * 4 + most]) most = k;
                    var i = Array.IndexOf(Link.Bones, p.Joints[v * 4 + most]);
                    if (i < 0) continue;
                    var at = new V3(p.Spots[v * 3], p.Spots[v * 3 + 1], p.Spots[v * 3 + 2]);
                    V3 a = Spots[i], l = Spots[i + 1] - a;
                    var u = Math.Min(1, Math.Max(0, V3.Dot(at - a, l) / l.LengthSq));
                    var mid = a + l * u;
                    var inward = new V3(-mid.X * 0.5, 0, -0.03 - mid.Z).Normalized;
                    all[u < 0.5 ? i : i + 1].Add(V3.Dot(at - mid, inward));
                }
            for (var i = 1; i < into.Length; i++)
            {
                if (all[i].Count < 6) continue;
                all[i].Sort();
                into[i] = Math.Max(into[i], Math.Min(0.065, all[i][(int)((all[i].Count - 1) * 0.92)]));
            }
            return into;
        }
    }

    /// <summary>挡头发的身体的一节：从哪根骨头的哪儿到哪根骨头的哪儿、多粗。坐标是站姿时的（米）</summary>
    struct Block
    {
        public int A, B;
        public V3 From, To;
        public double Wide;
        public Block(int a, V3 from, int b, V3 to, double wide) => (A, From, B, To, Wide) = (a, from, b, to, wide);
        public static implicit operator Block((int A, V3 From, int B, V3 To, double Wide) b) => new Block(b.A, b.From, b.B, b.To, b.Wide);
    }

    public sealed class Hair
    {
        static readonly Block[] plain =
        {
            (Bone.Head, new V3(0, 1.712, -0.022), Bone.Head, new V3(0, 1.7, 0.01), 0.088),
            (Bone.Neck1, new V3(0, 1.44, -0.075), Bone.Neck2, new V3(0, 1.575, -0.022), 0.062),
            (Bone.LeftShoulder, new V3(0.145, 1.402, -0.062), Bone.Neck1, new V3(0.055, 1.452, -0.056), 0.057),
            (Bone.RightShoulder, new V3(-0.145, 1.402, -0.062), Bone.Neck1, new V3(-0.055, 1.452, -0.056), 0.057),
            (Bone.Chest, new V3(0.07, 1.375, -0.078), Bone.Spine2, new V3(0.06, 1.12, -0.066), 0.106),
            (Bone.Chest, new V3(-0.07, 1.375, -0.078), Bone.Spine2, new V3(-0.06, 1.12, -0.066), 0.106),
        };

        readonly Figure man;
        readonly Dictionary<string, Lock> known = new Dictionary<string, Lock>();
        readonly List<Lock> worn = new List<Lock>(2);
        /// <summary>潮玩人物的身体另有一套，写在模型文件里</summary>
        readonly Block[] blocks;
        readonly double[] caps;
        internal ReadOnlySpan<double> Capsules => caps;
        internal ReadOnlySpan<double> Thick => thick;
        /// <summary>每根胶囊两头离骨头多远；现在多粗，胖瘦不一样</summary>
        readonly V3[] from, to;
        readonly double[] thick;
        /// <summary>从第几根起是躯干</summary>
        readonly int Trunk;
        string front, back;

        /// <summary>现在头上的：没有、一块或两块</summary>
        public IReadOnlyList<Lock> Worn => worn;
        /// <summary>没有刘海：后发自己带的那片头顶（top）要画出来</summary>
        public bool Open { get; private set; }
        /// <summary>两边推光了多少：头皮上画青茬</summary>
        public double Shaved { get; private set; }
        /// <summary>每换一次发型加一</summary>
        public int Changed { get; private set; }

        internal Hair(Figure man)
        {
            this.man = man;
            blocks = man.Skeleton.Blocks ?? plain;
            // 潮玩骨架文件只有头、肩与手臂。给后发补上随脊柱折转的胸背、下背和腰。
            if (man.Skeleton.Pop)
            {
                var all = new List<Block>(blocks);
                Trunk = all.Count;
                foreach (var side in new[] { -1, 1 })
                {
                    all.Add((Bone.Neck1, new V3(side * 0.058, 1.34, -0.070), Bone.Chest, new V3(side * 0.070, 1.18, -0.072), 0.113));
                    all.Add((Bone.Chest, new V3(side * 0.070, 1.18, -0.072), Bone.Spine1, new V3(side * 0.054, 1.045, -0.070), 0.106));
                    all.Add((Bone.Spine1, new V3(side * 0.054, 1.045, -0.070), Bone.Hips, new V3(side * 0.062, 0.94, -0.059), 0.108));
                }
                blocks = all.ToArray();
            }
            caps = new double[blocks.Length * Strand.Capsule];
            from = new V3[blocks.Length];
            to = new V3[blocks.Length];
            thick = new double[blocks.Length];
        }

        /// <summary>换发型。和上次一样就不动，返回 false</summary>
        internal bool Wear(Look look)
        {
            var (a, b) = FeaturesRules.HairOf(look);
            if (a == front && b == back) return false;
            (front, back) = (a, b);
            worn.Clear();
            if (a != "") worn.Add(Get("front-", a));
            if (b != "") worn.Add(Get("back-", b));
            Open = a == "";
            // 只有刘海没有后发：两边算推光
            Shaved = a != "" && b == "" ? 1 : 0;
            foreach (var l in worn) Shaved = Math.Max(Shaved, l.Model.Shaved);
            Changed++;
            return true;
        }

        Lock Get(string kind, string name)
        {
            // 前后没有重名的，直接按短名字记
            if (!known.TryGetValue(name, out var l) || !l.Name.StartsWith(kind, StringComparison.Ordinal)) known[name] = l = new Lock(kind + name, man.Skeleton.Hairs(kind + name), man.Skeleton.Pop);
            return l;
        }

        /// <summary>头的大小、身子的胖瘦变了：发型套到新的头上，挡头发的身体也重新量一遍</summary>
        internal void Fit()
        {
            var skull = man.Form?.Skull ?? Skull.Plain;
            V3[] rest = man.Rest, still = man.Skeleton.Own;
            foreach (var l in worn)
                foreach (var c in l.Chains)
                {
                    for (var i = 0; i < c.Spots.Length; i++)
                    {
                        c.Strand.At[i] = c.Still.At[i] = skull.Onto(c.Spots[i]) - rest[Bone.Head];
                        c.Strand.Radius[i] = c.Still.Radius[i] = c.Radius[i] * skull.Scale;
                    }
                    c.Strand.Fresh = c.Still.Fresh = true;
                    c.Strand.Soft = c.Still.Soft = man.Skeleton.Pop;
                }
            for (var i = 0; i < blocks.Length; i++)
            {
                ref readonly var b = ref blocks[i];
                from[i] = i > 0 ? b.From - still[b.A] : skull.Onto(b.From) - rest[Bone.Head];
                to[i] = i > 0 ? b.To - still[b.B] : skull.Onto(b.To) - rest[Bone.Head];
                thick[i] = i > 0 ? b.Wide + (man.Form == null || blocks != plain ? 0 : More(b, rest[b.A], still[b.A])) : b.Wide * skull.Scale;
            }
            if (man.Skeleton.Pop && Long) Wrap();
        }

        static readonly List<double> near = new List<double>(), sides = new List<double>(), backs = new List<double>(), fronts = new List<double>();
        static double Most(List<double> all, double part)
        {
            all.Sort();
            return all[(int)((all.Count - 1) * part)];
        }

        /// <summary>
        /// 潮玩人物：挡头发的身体照身上现在的网格量，胖瘦、厚薄衣服都算进去。
        /// 手臂、肩膀量有多粗；躯干量这一截有多宽、前后多厚，两根胶囊并排把背铺满
        /// </summary>
        void Wrap()
        {
            var rest = man.Rest;
            var bones = man.Skeleton;
            for (var i = 1; i < blocks.Length; i++)
            {
                ref readonly var b = ref blocks[i];
                V3 a = from[i] + rest[b.A], l = to[i] + rest[b.B] - a;
                var size = l.LengthSq;
                var arm = i < Trunk;
                near.Clear();
                sides.Clear();
                backs.Clear();
                fronts.Clear();
                foreach (var p in man.Form.Parts)
                {
                    if (p.Part.Name == "head") continue;
                    var at = p.Spots;
                    for (var v = 0; v < p.Part.Count; v++)
                    {
                        double x = at[v * 3], y = at[v * 3 + 1], z = at[v * 3 + 2];
                        if (!arm && (y < a.Y + l.Y - 0.02 || y > a.Y + 0.02)) continue;
                        var on = Lead(p.Part, v);
                        if (on >= Figure.Count) on = bones.Parents[on];
                        if (arm)
                        {
                            var q = new V3(x, y, z) - a;
                            // 肩膀那根只看肩头上面那一层，别把整个胸口算进来
                            if (b.A == Bone.Chest)
                            {
                                if (on > Bone.Neck2 && on != Bone.LeftShoulder && on != Bone.RightShoulder || q.Y < 0 || q.Z > 0.02) continue;
                            }
                            else if (on != b.A && on != b.B) continue;
                            var u = V3.Dot(q, l) / size;
                            if (u >= 0 && u <= 1) near.Add((q - l * u).Length);
                        }
                        else if (on <= Bone.Neck2 || on == Bone.LeftShoulder || on == Bone.RightShoulder)
                        {
                            sides.Add(Math.Abs(x));
                            if (Math.Abs(x) > 0.1) continue;
                            if (z < a.Z) backs.Add(z);
                            else fronts.Add(z);
                        }
                    }
                }
                if (arm)
                {
                    if (near.Count > 8) thick[i] = Math.Max(thick[i], Math.Min(b.Wide * 3, Most(near, b.A == Bone.Chest ? 0.75 : 0.85)));
                    continue;
                }
                if (sides.Count < 8 || backs.Count < 8 || fronts.Count < 8) continue;
                double wide = Most(sides, 0.9), rear = Most(backs, 0.06), fore = Most(fronts, 0.9);
                var r = Math.Max(b.Wide, Math.Min(wide, (fore - rear) / 2));
                var out_ = Math.Sign(b.From.X) * Math.Max(0.03, Math.Min(r * 0.9, wide - r));
                thick[i] = r;
                from[i] = new V3(out_, a.Y, rear + r) - rest[b.A];
                to[i] = new V3(out_, a.Y + l.Y, rear + r) - rest[b.B];
            }
        }

        static int Lead(Part p, int v)
        {
            var most = 0;
            for (var k = 1; k < 4; k++) if (p.Weights[v * 4 + k] > p.Weights[v * 4 + most]) most = k;
            return p.Joints[v * 4 + most];
        }

        /// <summary>身上贴着这根胶囊的那些点，比标准身材往外挪了多少。挪得多的说话份量重，头发才不会陷进最鼓的那块</summary>
        double More(in Block block, in V3 rest, in V3 still)
        {
            var a = block.From;
            var l = block.To - a;
            var size = l.X * l.X + l.Y * l.Y + l.Z * l.Z;
            double sum = 0, all = 0;
            foreach (var name in Shapes.Torso)
            {
                var own = man.Form[name];
                if (own == null) continue;
                float[] was = own.Part.Spots, now = own.Spots;
                for (var p = 0; p < was.Length; p += 3)
                {
                    if (was[p + 1] < 1.1) continue;
                    double x = was[p], y = was[p + 1], z = was[p + 2];
                    var u = Math.Min(1, Math.Max(0, ((x - a.X) * l.X + (y - a.Y) * l.Y + (z - a.Z) * l.Z) / size));
                    var v = new V3(x - a.X - l.X * u, y - a.Y - l.Y * u, z - a.Z - l.Z * u);
                    var far = v.Length;
                    if (Math.Abs(far - block.Wide) > 0.015 || v.Z > 0) continue;
                    var more = V3.Dot(v, new V3(now[p] - x, now[p + 1] - y, now[p + 2] - z) - rest + still) / far;
                    sum += more * Math.Abs(more);
                    all += Math.Abs(more);
                }
            }
            return all != 0 ? sum / all : 0;
        }

        /// <summary>站着不动会垂成什么样，直接摆好：拍照用。不碰正在晃的那一份，拍完调 Place() 摆回来</summary>
        public void Hang()
        {
            if (!Long) return;
            Gauge(out var frame);
            foreach (var l in worn)
                foreach (var c in l.Chains)
                {
                    c.Still.Fresh = true;
                    c.Still.Swing(frame, caps, blocks.Length, 0);
                }
            Place(true);
        }

        /// <summary>往前走 dt 秒。人的姿势和位置都定好以后调</summary>
        internal void Sway(double dt)
        {
            if (!Long) return;
            Gauge(out var frame);
            foreach (var l in worn) foreach (var c in l.Chains) c.Strand.Swing(frame, caps, blocks.Length, dt);
            Place();
        }

        bool Long
        {
            get
            {
                foreach (var l in worn) if (l.Chains.Length > 0) return true;
                return false;
            }
        }

        Frame Root => Frame.Compose(man.RootAt, man.RootRot, man.RootScale);

        /// <summary>头和身体现在在哪，世界坐标</summary>
        void Gauge(out Frame frame)
        {
            var root = Root;
            frame = root * Frame.Compose(man.Pos[Bone.Head], man.Rot[Bone.Head], new V3(1, 1, 1));
            for (var i = 0; i < blocks.Length; i++)
            {
                var c = i * Strand.Capsule;
                var a = root.Apply(from[i].Turn(man.Rot[blocks[i].A]) + man.Pos[blocks[i].A]);
                var b = root.Apply(to[i].Turn(man.Rot[blocks[i].B]) + man.Pos[blocks[i].B]);
                (caps[c], caps[c + 1], caps[c + 2]) = (a.X, a.Y, a.Z);
                (caps[c + 3], caps[c + 4], caps[c + 5]) = (b.X, b.Y, b.Z);
                caps[c + 6] = thick[i] * man.RootScale.Y;
            }
        }

        /// <summary>算好的位置写进骨头</summary>
        public void Place(bool still = false)
        {
            var undo = Root.Undo(out var w);
            var head = man.Rot[Bone.Head];
            foreach (var l in worn)
                foreach (var c in l.Chains)
                {
                    var s = still ? c.Still : c.Strand;
                    if (s.Fresh) continue;
                    var at = undo.Apply(s.Where(0)) * w;
                    for (var i = 0; i < c.Rest.Length; i++)
                    {
                        var next = undo.Apply(s.Where(i + 1)) * w;
                        var bone = c.Link.Bones[i];
                        l.Pos[bone] = at;
                        // 这一节原来朝哪、现在朝哪，差的那一点转角加在头的朝向上
                        l.Rot[bone] = Quat.Between(c.Rest[i].Turn(head), (next - at).Normalized) * head;
                        at = next;
                    }
                }
        }
    }
}
