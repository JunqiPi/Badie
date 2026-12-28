using System;
using System.Collections.Generic;
using Badie.Motion;
using UnityEngine;
using UnityEngine.Rendering;

namespace Badie.Scene
{
    /// <summary>人的模型文件（网页版同一个 athlete.bin）：身体合成一个网格，每种布一段；头发和发带各是一个</summary>
    public sealed class Skin
    {
        [Serializable]
        class BoneHead { public string name; public int parent; public float[] at; }
        [Serializable]
        class FaceHead { public float[] eye, mouth, centre; }
        [Serializable]
        class PartHead { public string name; public int at, count, indices, lite; }
        [Serializable]
        class Head { public BoneHead[] bones; public int moving; public float[] lo; public float size; public FaceHead face; public PartHead[] parts; public int version; }

        public static readonly string[] Body = { "skin", "head", "shirt", "trim", "shorts", "shortsTrim", "sock", "upper", "sole", "lace" };
        public readonly Mesh Whole, Light;
        public readonly Dictionary<string, (Mesh whole, Mesh light)> Extra = new();
        public readonly Vector3 Eye, Mouth;
        public readonly int Bones;

        public Skin(byte[] file)
        {
            var pack = new Pack<Head>(file);
            var h = pack.Head;
            if (h.version != 3) throw new Exception("athlete.bin 不是第 3 版");
            Eye = new Vector3(h.face.eye[0], h.face.eye[1], h.face.eye[2]);
            Mouth = new Vector3(h.face.mouth[0], h.face.mouth[1], h.face.mouth[2]);
            Bones = h.bones.Length;
            var bind = new Matrix4x4[Bones];
            for (var i = 0; i < Bones; i++) bind[i] = Matrix4x4.Translate(new Vector3(-h.bones[i].at[0], -h.bones[i].at[1], h.bones[i].at[2]));
            (Whole, Light) = Build("body", Array.ConvertAll(Body, n => Array.Find(h.parts, p => p.name == n)), pack, h, bind);
            foreach (var p in h.parts) if (Array.IndexOf(Body, p.name) < 0) Extra[p.name] = Build(p.name, new[] { p }, pack, h, bind);
        }

        static (Mesh, Mesh) Build(string name, PartHead[] parts, Pack<Head> pack, Head h, Matrix4x4[] bind)
        {
            var n = 0;
            foreach (var p in parts) n += p.count;
            var at = new Vector3[n];
            var normal = new Vector3[n];
            var paint = new Color32[n];
            var rest = new Vector4[n];
            var weights = new BoneWeight[n];
            var full = new List<int[]>();
            var lite = new List<int[]>();
            var from = 0;
            foreach (var p in parts)
            {
                var o = pack.From + p.at;
                var c = p.count;
                var spot = new int[c * 4];
                Column(pack.Bytes, ref o, c, 4, 2, spot);
                var nor = new int[c * 3];
                Column(pack.Bytes, ref o, c, 3, 1, nor);
                var joint = new int[c * 4];
                Column(pack.Bytes, ref o, c, 4, 1, joint);
                var weight = new int[c * 4];
                Column(pack.Bytes, ref o, c, 4, 1, weight);
                var tint = new int[c * 4];
                Column(pack.Bytes, ref o, c, 4, 1, tint);
                for (var i = 0; i < c; i++)
                {
                    float S(int k) => h.lo[k] + spot[i * 4 + k] / 65535f * h.size;
                    var (x, y, z) = (S(0), S(1), S(2));
                    var v = from + i;
                    at[v] = new Vector3(x, y, -z);
                    normal[v] = new Vector3((sbyte)nor[i * 3], (sbyte)nor[i * 3 + 1], -(sbyte)nor[i * 3 + 2]).normalized;
                    rest[v] = new Vector4(x, y, z, spot[i * 4 + 3] / 65535f);
                    paint[v] = new Color32((byte)tint[i * 4], (byte)tint[i * 4 + 1], (byte)tint[i * 4 + 2], (byte)tint[i * 4 + 3]);
                    weights[v] = Sorted(joint, weight, i * 4);
                }
                full.Add(Fans(pack.Bytes, o, p.indices / 3, from));
                lite.Add(p.lite > 0 ? Fans(pack.Bytes, o + p.indices * 2, p.lite / 3, from) : full[^1]);
                from += c;
            }
            Mesh Make(List<int[]> index, string tail)
            {
                var m = new Mesh { name = name + tail, indexFormat = n > 65535 ? IndexFormat.UInt32 : IndexFormat.UInt16 };
                m.vertices = at;
                m.normals = normal;
                m.colors32 = paint;
                m.SetUVs(0, rest);
                m.boneWeights = weights;
                m.bindposes = bind;
                m.subMeshCount = index.Count;
                for (var i = 0; i < index.Count; i++) m.SetTriangles(index[i], i, false);
                m.bounds = new Bounds(Vector3.zero, Vector3.one * 100);
                m.UploadMeshData(true);
                return m;
            }
            return (Make(full, ""), Make(lite, "-lite"));
        }

        /// <summary>一列一列存的差值，加回来</summary>
        static void Column(byte[] b, ref int at, int rows, int columns, int wide, int[] into)
        {
            for (var k = 0; k < columns; k++)
            {
                var from = at + k * wide * rows;
                var sum = 0;
                for (var i = 0; i < rows; i++)
                {
                    sum = wide == 2 ? (sum + (b[from + i] | (b[from + rows + i] << 8))) & 0xffff : (sum + b[from + i]) & 0xff;
                    into[i * columns + k] = sum;
                }
            }
            at += rows * columns * wide;
        }

        /// <summary>三角形：第一个点记和上一行的差，另两个点记和第一个点的差。左手系里绕向要反过来</summary>
        static int[] Fans(byte[] b, int at, int rows, int from)
        {
            var into = new int[rows * 3];
            var first = 0;
            for (var i = 0; i < rows; i++)
            {
                first = (first + (b[at + i] | (b[at + rows + i] << 8))) & 0xffff;
                into[i * 3] = from + first;
                into[i * 3 + 2] = from + ((first + (b[at + 2 * rows + i] | (b[at + 3 * rows + i] << 8))) & 0xffff);
                into[i * 3 + 1] = from + ((first + (b[at + 4 * rows + i] | (b[at + 5 * rows + i] << 8))) & 0xffff);
            }
            return into;
        }

        /// <summary>Unity 要权重从大到小排、加起来是 1</summary>
        static BoneWeight Sorted(int[] joint, int[] weight, int o)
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
    }
}
