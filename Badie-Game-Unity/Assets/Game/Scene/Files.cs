using System;
using System.IO;
using System.IO.Compression;
using System.Text;
using UnityEngine;
using UnityEngine.Rendering;

namespace Badie.Scene
{
    /// <summary>读打包好的数据文件：前 8 个字节是记号和头有多长，头是 JSON，后面是一块一块的数</summary>
    public sealed class Pack<T>
    {
        public readonly byte[] Bytes;
        public readonly T Head;
        public readonly int From;

        public Pack(byte[] zipped)
        {
            using var into = new MemoryStream(zipped.Length * 4);
            using (var zip = new GZipStream(new MemoryStream(zipped), CompressionMode.Decompress)) zip.CopyTo(into);
            Bytes = into.ToArray();
            var long_ = BitConverter.ToInt32(Bytes, 4);
            Head = JsonUtility.FromJson<T>(Encoding.UTF8.GetString(Bytes, 8, long_));
            From = 8 + long_;
        }

        public TV[] Take<TV>(int at, int count) where TV : struct
        {
            var out_ = new TV[count];
            Buffer.BlockCopy(Bytes, From + at, out_, 0, count * System.Runtime.InteropServices.Marshal.SizeOf<TV>());
            return out_;
        }
    }

    /// <summary>Tools/props.mjs 从网页版导出来的场馆、球拍、羽毛球</summary>
    public sealed class Props
    {
        [Serializable]
        public class MeshHead { public string name; public int verts, at, indices, from; public bool wide; }
        [Serializable]
        public class Head { public MeshHead[] meshes; public int fans, seats, tints; public float[] ambient; }

        readonly Pack<Head> pack;
        public Head Info => pack.Head;
        public Props(byte[] file) => pack = new Pack<Head>(file);

        static readonly VertexAttributeDescriptor[] Row =
        {
            new(VertexAttribute.Position, VertexAttributeFormat.Float32, 3),
            new(VertexAttribute.Normal, VertexAttributeFormat.SNorm8, 4),
            new(VertexAttribute.Color, VertexAttributeFormat.UNorm8, 4),
            new(VertexAttribute.TexCoord0, VertexAttributeFormat.Float32, 2),
        };

        /// <summary>round：粗黑边要的，棱和圆角上往一个方向推（Gear.Round）</summary>
        public Mesh Mesh(string name, bool round = false)
        {
            var h = Array.Find(pack.Head.meshes, m => m.name == name) ?? throw new ArgumentException(name);
            var mesh = new Mesh { name = name };
            mesh.SetVertexBufferParams(h.verts, Row);
            mesh.SetVertexBufferData(pack.Bytes, pack.From + h.at, 0, h.verts * 28);
            mesh.SetIndexBufferParams(h.indices, h.wide ? IndexFormat.UInt32 : IndexFormat.UInt16);
            mesh.SetIndexBufferData(pack.Bytes, pack.From + h.from, 0, h.indices * (h.wide ? 4 : 2));
            mesh.subMeshCount = 1;
            mesh.SetSubMesh(0, new SubMeshDescriptor(0, h.indices));
            // 不量一遍大小，镜头背对球场中心时整块看台、挡板都会被当成看不见
            mesh.RecalculateBounds();
            if (round) Gear.Round(mesh);
            mesh.UploadMeshData(true);
            return mesh;
        }

        public float[] Seats => pack.Take<float>(pack.Head.seats, pack.Head.fans * 5);
        public uint[] Tints => pack.Take<uint>(pack.Head.tints, pack.Head.fans * 3);
    }

    public static class Paint
    {
        /// <summary>#rrggbb → 着色器里用的线性颜色</summary>
        public static Color Of(string hex)
        {
            ColorUtility.TryParseHtmlString(hex, out var c);
            return c.linear;
        }
    }
}
