// 模型文件（athlete.bin、hair 里的每一个）拆成一块一块的数：点、法线、权重、三角形。不碰引擎，画面层拿去做网格。
//
// 对应网页版 athlete.ts 的 decode。坐标是网页的（右手系，脸朝 +z），单位米

using System;

namespace Badie.Motion
{
    /// <summary>模型里的一块。大家共用一份，别改里面的数</summary>
    public sealed class Part
    {
        public string Name;
        /// <summary>几个点</summary>
        public int Count;
        /// <summary>点和法线，三个数一组；法线 −127…127</summary>
        public float[] Spots;
        public sbyte[] Facing;
        /// <summary>墨线在这儿多粗，0–1</summary>
        public float[] Ink;
        /// <summary>四个一组：跟着哪几根骨头、各占几成；画在点上的四样（折痕、遮蔽、缝线、泛红）</summary>
        public byte[] Joints, Weights, Paint;
        /// <summary>三角形，和省面数的那一档（没有就是 null）。绕向是网页的</summary>
        public ushort[] Full, Lite;
        /// <summary>体型怎么带着它动：落在哪张粗网格的哪个三角形里。Shapes 填的</summary>
        internal Bound Bound;
    }

    /// <summary>会甩的一条头发：是第几根到第几根骨头，最后一根指到哪</summary>
    public sealed class Link
    {
        public int[] Bones;
        public V3 End;
        public double[] Radius;
        public double Speed, Damp, Air;
        /// <summary>和第几条连成一片（总排在自己前面），-1 是自己甩自己的</summary>
        public int By = -1;
    }

    public sealed class Model
    {
        public readonly Part[] Parts;
        /// <summary>站姿时每根骨头在哪</summary>
        public readonly V3[] Bones;
        /// <summary>脸上的眼睛、嘴在哪</summary>
        public readonly V3 Eye, Mouth;
        /// <summary>脸那张图一边对应头上多少米；衣服调色板每一格的名字。潮玩人物才有</summary>
        public readonly double Span;
        public readonly string[] Colours = new string[0];
        /// <summary>头发文件才有：会甩的几条，两边推没推光（1 = 头皮上画青茬）</summary>
        public readonly Link[] Links = new Link[0];
        public readonly double Shaved;

        /// <summary>压着的、解开的都行</summary>
        public Model(byte[] file)
        {
            var pack = new Packed(file);
            var h = pack.Head;
            if (h["version"] == null || h["version"].Int != 3) throw new Exception("模型不是第 3 版");
            Bones = new V3[h["bones"].Count];
            for (var i = 0; i < Bones.Length; i++) Bones[i] = h["bones"][i]["at"].V3;
            if (h["face"] != null)
            {
                Eye = h["face"]["eye"].V3;
                Mouth = h["face"]["mouth"].V3;
                if (h["face"]["span"] != null) Span = h["face"]["span"].Number;
            }
            if (h["colours"] != null)
            {
                Colours = new string[h["colours"].Count];
                for (var i = 0; i < Colours.Length; i++) Colours[i] = h["colours"][i].Text;
            }
            if (h["shaved"] != null) Shaved = h["shaved"].Number;
            if (h["links"] != null)
            {
                Links = new Link[h["links"].Count];
                for (var i = 0; i < Links.Length; i++)
                {
                    var o = h["links"][i];
                    var l = Links[i] = new Link { Bones = new int[o["bones"].Count], End = o["end"].V3, Radius = new double[o["radius"].Count], Speed = o["speed"].Number, Damp = o["damp"].Number, Air = o["air"].Number };
                    if (o["by"] != null) l.By = o["by"].Int;
                    for (var k = 0; k < l.Bones.Length; k++) l.Bones[k] = o["bones"][k].Int;
                    for (var k = 0; k < l.Radius.Length; k++) l.Radius[k] = o["radius"][k].Number;
                }
            }
            var lo = h["lo"].V3;
            var size = h["size"].Number;
            Parts = new Part[h["parts"].Count];
            for (var i = 0; i < Parts.Length; i++) Parts[i] = Read(pack, h["parts"][i], lo, size);
        }

        /// <summary>没有这一块就是 null</summary>
        public Part this[string name] => Array.Find(Parts, (p) => p.Name == name);

        static Part Read(Packed pack, Json o, in V3 lo, double size)
        {
            var n = o["count"].Int;
            var at = pack.Start + o["at"].Int;
            var p = new Part { Name = o["name"].Text, Count = n, Spots = new float[n * 3], Ink = new float[n] };
            var packed = Column(pack.Bytes, ref at, n, 4, 2);
            for (var i = 0; i < n; i++)
            {
                p.Spots[i * 3] = (float)(lo.X + packed[i * 4] / 65535.0 * size);
                p.Spots[i * 3 + 1] = (float)(lo.Y + packed[i * 4 + 1] / 65535.0 * size);
                p.Spots[i * 3 + 2] = (float)(lo.Z + packed[i * 4 + 2] / 65535.0 * size);
                p.Ink[i] = (float)(packed[i * 4 + 3] / 65535.0);
            }
            p.Facing = Array.ConvertAll(Column(pack.Bytes, ref at, n, 3, 1), (x) => unchecked((sbyte)x));
            p.Joints = Array.ConvertAll(Column(pack.Bytes, ref at, n, 4, 1), (x) => (byte)x);
            p.Weights = Array.ConvertAll(Column(pack.Bytes, ref at, n, 4, 1), (x) => (byte)x);
            p.Paint = Array.ConvertAll(Column(pack.Bytes, ref at, n, 4, 1), (x) => (byte)x);
            var full = o["indices"].Int;
            p.Full = Fans(pack.Bytes, at, full / 3);
            if (o["lite"] != null && o["lite"].Int > 0) p.Lite = Fans(pack.Bytes, at + full * 2, o["lite"].Int / 3);
            return p;
        }

        /// <summary>一列一列存的差值，加回来。两个字节的，低位、高位分开放</summary>
        static ushort[] Column(byte[] b, ref int at, int rows, int columns, int wide)
        {
            var into = new ushort[rows * columns];
            for (var k = 0; k < columns; k++)
            {
                var from = at + k * wide * rows;
                var sum = 0;
                for (var i = 0; i < rows; i++)
                {
                    sum = wide == 2 ? (sum + (b[from + i] | (b[from + rows + i] << 8))) & 0xffff : (sum + b[from + i]) & 0xff;
                    into[i * columns + k] = (ushort)sum;
                }
            }
            at += rows * columns * wide;
            return into;
        }

        /// <summary>三角形：第一个点记和上一行的差，另两个点记和第一个点的差</summary>
        static ushort[] Fans(byte[] b, int at, int rows)
        {
            var into = new ushort[rows * 3];
            var first = 0;
            for (var i = 0; i < rows; i++)
            {
                first = (first + (b[at + i] | (b[at + rows + i] << 8))) & 0xffff;
                into[i * 3] = (ushort)first;
                for (var k = 1; k < 3; k++) into[i * 3 + k] = (ushort)(first + (b[at + k * 2 * rows + i] | (b[at + (k * 2 + 1) * rows + i] << 8)));
            }
            return into;
        }
    }
}
