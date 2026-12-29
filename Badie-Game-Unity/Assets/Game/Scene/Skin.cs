using System;
using System.Collections.Generic;
using Badie.Motion;
using Badie.Rules;
using UnityEngine;
using UnityEngine.Rendering;

namespace Badie.Scene
{
    /// <summary>
    /// 人的模型：网页版的 athlete.bin、shape.bin、hair 里的每一个。数由动作层拆好、算好（Motion/Model.cs、Shape.cs），这里只管变成网格。
    /// 身体每人一份（Suit），换身材时原地改；发带和头发大家共用，靠骨头放大。
    /// 潮玩人物是另一套文件（pop/athlete.bin、pop/wear、pop/hair），衣服按这个人穿什么拼
    /// </summary>
    public sealed class Skin : IDisposable
    {
        public readonly Skeleton Skeleton;
        public readonly Model Model;
        public readonly Piece Band;
        /// <summary>几块零件拼成的一张网格，完整的和省面数的。Kinds：每个子网格是哪种料子</summary>
        public struct Piece
        {
            public Mesh Whole, Light;
            public string[] Kinds;
        }
        public readonly bool Pop = Style.Pop;
        readonly Dictionary<(string, bool, bool), Piece> locks = new();

        /// <summary>file：按名字拿数据文件</summary>
        public Skin(Func<string, byte[]> file)
        {
            var folder = Pop ? "pop/" : "";
            var body = file(folder + "athlete");
            Model = new Model(body);
            Skeleton = new Skeleton(body);
            var known = new Dictionary<string, Model>();
            Skeleton.Hairs = name => known.TryGetValue(name, out var m) ? m : known[name] = new Model(file(folder + "hair/" + name));
            if (Pop)
            {
                Skeleton.PopShapes = new PopShapes(Skeleton);
                Skeleton.Closet = new Closet(Model, name => new Model(file("pop/wear/" + name)));
                // 边缘的光：左边品红、右边紫
                Shader.SetGlobalVector("_RimLeft", Paint.Of("#ff4fd8"));
                Shader.SetGlobalVector("_RimRight", Paint.Of("#9a5bff"));
                return;
            }
            Skeleton.Shapes = new Shapes(file("shape"), Model);
            Band = Both("band", Skeleton.At, new[] { Model["band"] }, false);
        }

        /// <summary>一块头发的网格。open：没有刘海，连头顶那片一起；band：戴了发带，搭在额头上的垫高一点，盖在发带外面</summary>
        public Piece Lock(Lock l, bool open, bool band)
        {
            var key = (l.Name, open, band);
            if (locks.TryGetValue(key, out var made)) return made;
            return locks[key] = Both(l.Name, l.Model.Bones, Array.FindAll(l.Model.Parts, p => p.Name != "top" || open), band);
        }

        Piece Both(string name, V3[] bones, Part[] parts, bool band)
        {
            // 潮玩人物的发梢、发圈、发卡、推短的两边各是各的颜色，头发本身和头顶那片是一种
            string Kind(Part p) => Pop && p.Name != "top" ? p.Name : "hair";
            var kinds = new List<string>();
            foreach (var p in parts) if (!kinds.Contains(Kind(p))) kinds.Add(Kind(p));
            var d = new Draft(parts, band);
            var bind = Array.ConvertAll(bones, Bind);
            Mesh Make(string tail, Func<Part, ushort[]> index)
            {
                var m = d.Make(name + tail, bind);
                m.subMeshCount = kinds.Count;
                for (var k = 0; k < kinds.Count; k++)
                {
                    var all = new List<ushort>();
                    for (var i = 0; i < parts.Length; i++) if (Kind(parts[i]) == kinds[k]) Turned(index(parts[i]), d.From[i], all);
                    m.SetTriangles(all, k, false);
                }
                m.UploadMeshData(true);
                return m;
            }
            return new Piece { Whole = Make("", p => p.Full), Light = Make("-lite", p => p.Lite ?? p.Full), Kinds = kinds.ToArray() };
        }

        internal static Matrix4x4 Bind(V3 at) => Matrix4x4.Translate(-World.Of(at));
        internal static Vector3 Of(float[] p, int i) => new(p[i * 3], p[i * 3 + 1], -p[i * 3 + 2]);
        internal static Vector3 Of(sbyte[] p, int i) => new Vector3(p[i * 3], p[i * 3 + 1], -p[i * 3 + 2]) / 127f;

        /// <summary>左手系里三角形的绕向要反过来</summary>
        internal static void Turned(IReadOnlyList<ushort> index, int from, List<ushort> into)
        {
            for (var i = 0; i < index.Count; i += 3)
            {
                into.Add((ushort)(from + index[i]));
                into.Add((ushort)(from + index[i + 2]));
                into.Add((ushort)(from + index[i + 1]));
            }
        }

        public void Dispose()
        {
            foreach (var m in new List<Piece>(locks.Values) { Band })
            {
                UnityEngine.Object.DestroyImmediate(m.Whole);
                UnityEngine.Object.DestroyImmediate(m.Light);
            }
        }
    }

    /// <summary>几块零件拼成一张网格：点上的数都摆好</summary>
    sealed class Draft
    {
        public readonly Vector3[] At, Normal;
        /// <summary>标准站姿时的位置（网页的坐标，花纹、褶皱都按它对）和墨线粗细</summary>
        public readonly Vector4[] Rest;
        /// <summary>头：点在脸上的哪儿，头放大、挪动都除回去了。头发：这个点有几成跟着头（剩下的跟着骨头链甩）</summary>
        public readonly Vector2[] More;
        public readonly Color32[] Paint;
        public readonly BoneWeight[] Weights;
        /// <summary>每一块从第几个点开始</summary>
        public readonly int[] From;

        public Draft(int n)
        {
            At = new Vector3[n];
            Normal = new Vector3[n];
            Rest = new Vector4[n];
            More = new Vector2[n];
            Paint = new Color32[n];
            Weights = new BoneWeight[n];
        }

        public Draft(Part[] parts, bool band) : this(Total(parts))
        {
            From = new int[parts.Length];
            for (int i = 0, v = 0; i < parts.Length; i++)
            {
                var p = parts[i];
                From[i] = v;
                for (var k = 0; k < p.Count; k++, v++)
                {
                    Put(v, p, k, k);
                    At[v] = Skin.Of(p.Spots, k) + (band ? Lift(p, k) : default);
                    Normal[v] = Skin.Of(p.Facing, k);
                    var root = 0;
                    for (var j = 0; j < 4; j++) if (p.Joints[k * 4 + j] == 0) root += p.Weights[k * 4 + j];
                    More[v] = new Vector2(root / 255f, 0);
                }
            }
        }

        static int Total(Part[] parts)
        {
            var n = 0;
            foreach (var p in parts) n += p.Count;
            return n;
        }

        /// <summary>第 v 个点：花纹、折痕抄这一块的第 from 个，骨头抄第 ride 个</summary>
        public void Put(int v, Part p, int from, int ride)
        {
            Rest[v] = new Vector4(p.Spots[from * 3], p.Spots[from * 3 + 1], p.Spots[from * 3 + 2], p.Ink[from]);
            Paint[v] = new Color32(p.Paint[from * 4], p.Paint[from * 4 + 1], p.Paint[from * 4 + 2], p.Paint[from * 4 + 3]);
            Weights[v] = Sorted(p.Joints, p.Weights, ride * 4);
        }

        static readonly Vector3 crown = new(0, 1.7131f, -0.0058f);
        /// <summary>戴发带的人，额头上那一圈头发往外垫多少</summary>
        static Vector3 Lift(Part p, int k)
        {
            var up = (new Vector3(p.Spots[k * 3], p.Spots[k * 3 + 1], p.Spots[k * 3 + 2]) - crown).normalized;
            var tall = Vector3.Dot(up, new Vector3(0, 0.9806f, 0.1961f));
            var by = 0.007f * Step(0.12f, 0.24f, tall) * (1 - Step(0.46f, 0.60f, tall)) * Step(0.25f, 0.5f, p.Paint[k * 4 + 3] / 255f);
            return new Vector3(up.x, up.y, -up.z) * by;
        }
        static float Step(float a, float b, float x)
        {
            x = Mathf.Clamp01((x - a) / (b - a));
            return x * x * (3 - 2 * x);
        }

        /// <summary>Unity 要权重从大到小排、加起来是 1</summary>
        static BoneWeight Sorted(byte[] joint, byte[] weight, int o)
        {
            Span<int> order = stackalloc int[] { 0, 1, 2, 3 };
            for (var i = 1; i < 4; i++) for (var j = i; j > 0 && weight[o + order[j]] > weight[o + order[j - 1]]; j--) (order[j], order[j - 1]) = (order[j - 1], order[j]);
            float sum = Mathf.Max(1, weight[o] + weight[o + 1] + weight[o + 2] + weight[o + 3]);
            return new BoneWeight
            {
                boneIndex0 = joint[o + order[0]], weight0 = weight[o + order[0]] / sum,
                boneIndex1 = joint[o + order[1]], weight1 = weight[o + order[1]] / sum,
                boneIndex2 = joint[o + order[2]], weight2 = weight[o + order[2]] / sum,
                boneIndex3 = joint[o + order[3]], weight3 = weight[o + order[3]] / sum,
            };
        }

        public Mesh Make(string name, Matrix4x4[] bind)
        {
            var m = new Mesh { name = name, indexFormat = IndexFormat.UInt16, hideFlags = HideFlags.DontSave };
            Write(m, bind);
            return m;
        }
        public void Write(Mesh m, Matrix4x4[] bind)
        {
            m.vertices = At;
            m.normals = Normal;
            m.colors32 = Paint;
            m.SetUVs(0, Rest);
            m.SetUVs(1, More);
            m.boneWeights = Weights;
            m.bindposes = bind;
            // 骨头跑到哪都画，不按大小剔除
            m.bounds = new Bounds(Vector3.zero, Vector3.one * 100);
        }
    }

    /// <summary>一个人自己的身体：每种布一段，换身材时点、法线、骨头原地改。还有第一视角用的两只手</summary>
    public sealed class Suit : IDisposable
    {
        public readonly Mesh Body = new() { name = "body", indexFormat = IndexFormat.UInt16, hideFlags = HideFlags.DontSave };
        /// <summary>Body 的每个子网格是哪一块；潮玩人物换了衣服会变</summary>
        public string[] Parts { get; private set; }
        /// <summary>第一视角的两只手：手、腕带两段。用到才切</summary>
        public readonly Mesh Arms = new() { name = "arms", hideFlags = HideFlags.DontSave };
        public static readonly string[] ArmParts = { "skin", "wrist" };

        readonly Figure figure;
        Draft draft;
        readonly Matrix4x4[] bind;
        SubMeshDescriptor[] full, lite;
        int shaped, clothed, cut;
        bool saving;

        public Suit(Figure figure)
        {
            this.figure = figure;
            bind = new Matrix4x4[figure.Skeleton.At.Length];
            Build();
        }

        void Build()
        {
            var parts = Array.ConvertAll(figure.Form.Parts, p => p.Part);
            Parts = Array.ConvertAll(parts, p => p.Name);
            draft = new Draft(parts, false);
            Shape();
            Body.Clear();
            draft.Write(Body, bind);
            // 省面数的那一档接在后面，换的时候只换从哪画到哪
            var index = new List<ushort>();
            SubMeshDescriptor[] Rows(Func<Part, ushort[]> of) => Array.ConvertAll(parts, p =>
            {
                var from = index.Count;
                Skin.Turned(of(p), draft.From[Array.IndexOf(parts, p)], index);
                return new SubMeshDescriptor(from, index.Count - from) { firstVertex = draft.From[Array.IndexOf(parts, p)], vertexCount = p.Count, bounds = Body.bounds };
            });
            full = Rows(p => p.Full);
            lite = Rows(p => p.Lite ?? p.Full);
            Body.SetIndexBufferParams(index.Count, IndexFormat.UInt16);
            Body.SetIndexBufferData(index, 0, 0, index.Count);
            Body.subMeshCount = parts.Length;
            Lite = saving;
            (shaped, clothed) = (figure.Shaped, figure.Clothed);
        }

        const MeshUpdateFlags Quiet = MeshUpdateFlags.DontRecalculateBounds | MeshUpdateFlags.DontValidateIndices;
        public bool Lite { set => Body.SetSubMeshes((saving = value) ? lite : full, Quiet); }

        void Shape()
        {
            var form = figure.Form;
            var skull = form.Skull;
            var v = 0;
            foreach (var p in form.Parts)
            {
                var head = p.Part.Name == "head";
                for (var k = 0; k < p.Part.Count; k++, v++)
                {
                    draft.At[v] = Skin.Of(p.Spots, k);
                    draft.Normal[v] = Skin.Of(p.Facing, k);
                    if (head) draft.More[v] = new Vector2((float)((p.Spots[k * 3] - skull.At.X) / skull.Scale), (float)((p.Spots[k * 3 + 1] - skull.At.Y) / skull.Scale));
                }
            }
            for (var i = 0; i < bind.Length; i++) bind[i] = Skin.Bind(figure.Rest[i < Figure.Count ? i : figure.Skeleton.Twists[i - Figure.Count].At]);
        }

        /// <summary>这个人换过身材就照新的改；换过衣服整张重做，返回 true</summary>
        public bool Fit()
        {
            if (clothed != figure.Clothed)
            {
                Build();
                return true;
            }
            if (shaped == figure.Shaped) return false;
            shaped = figure.Shaped;
            Shape();
            Body.SetVertices(draft.At, 0, draft.At.Length, Quiet);
            Body.SetNormals(draft.Normal, 0, draft.Normal.Length, Quiet);
            Body.SetUVs(1, draft.More, 0, draft.More.Length, Quiet);
            Body.bindposes = bind;
            return false;
        }

        /// <summary>照现在的身材切一次手；切过了就不切</summary>
        public void Cut()
        {
            if (cut == figure.Shaped) return;
            cut = figure.Shaped;
            var own = figure.Form["skin"];
            var (hands, bands) = Motion.Arms.Cut(own, figure.Rest, figure.Skeleton.Names);
            var pieces = new[] { hands, bands };
            var d = new Draft(hands.From.Count + bands.From.Count);
            var index = new List<ushort>[pieces.Length];
            var v = 0;
            for (var i = 0; i < pieces.Length; i++)
            {
                var p = pieces[i];
                Skin.Turned(p.Index.ConvertAll(x => (ushort)x), v, index[i] = new List<ushort>());
                for (var k = 0; k < p.From.Count; k++, v++)
                {
                    d.Put(v, own.Part, p.From[k], p.From[k]);
                    d.At[v] = World.Of(p.Spots[k]);
                    d.Normal[v] = i == 1 ? World.Of(p.Flat[k]) : Skin.Of(own.Facing, p.From[k]);
                    if (i == 1) d.Rest[v].w = 1;
                }
            }
            Arms.Clear();
            d.Write(Arms, bind);
            Arms.subMeshCount = pieces.Length;
            for (var i = 0; i < pieces.Length; i++) Arms.SetTriangles(index[i], i, false);
        }

        public void Dispose()
        {
            UnityEngine.Object.DestroyImmediate(Body);
            UnityEngine.Object.DestroyImmediate(Arms);
        }
    }
}
