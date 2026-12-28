// 最简单的 PNG 读写：只认 8 位的 RGB、RGBA，不隔行

using System;
using System.IO;
using System.IO.Compression;
using System.Text;

static class Png
{
    static uint Word(byte[] b, int at) => (uint)(b[at] << 24 | b[at + 1] << 16 | b[at + 2] << 8 | b[at + 3]);

    /// <summary>读成不预乘的 RGBA</summary>
    public static byte[] Read(string file, out int w, out int h)
    {
        var b = File.ReadAllBytes(file);
        w = h = 0;
        var step = 4;
        using var packed = new MemoryStream();
        for (var at = 8; at < b.Length;)
        {
            var n = (int)Word(b, at);
            var kind = Encoding.ASCII.GetString(b, at + 4, 4);
            if (kind == "IHDR")
            {
                w = (int)Word(b, at + 8);
                h = (int)Word(b, at + 12);
                if (b[at + 16] != 8 || b[at + 20] != 0 || b[at + 17] != 6 && b[at + 17] != 2) throw new InvalidDataException($"{file}：不认识的 PNG");
                step = b[at + 17] == 6 ? 4 : 3;
            }
            else if (kind == "IDAT") packed.Write(b, at + 8, n);
            at += n + 12;
        }
        packed.Position = 0;
        using var open = new ZLibStream(packed, CompressionMode.Decompress);
        var line = w * step;
        var raw = new byte[(line + 1) * h];
        open.ReadExactly(raw);
        var up = new byte[line];
        var to = new byte[w * h * 4];
        for (var y = 0; y < h; y++)
        {
            var from = y * (line + 1);
            var filter = raw[from++];
            var now = new byte[line];
            for (var x = 0; x < line; x++)
            {
                int a = x >= step ? now[x - step] : 0, c = x >= step ? up[x - step] : 0, u = up[x];
                now[x] = (byte)(raw[from + x] + (filter == 0 ? 0 : filter == 1 ? a : filter == 2 ? u : filter == 3 ? (a + u) / 2 : Paeth(a, u, c)));
            }
            for (var x = 0; x < w; x++)
                for (var k = 0; k < 4; k++) to[(y * w + x) * 4 + k] = k < step ? now[x * step + k] : (byte)255;
            up = now;
        }
        return to;
    }

    static int Paeth(int a, int b, int c)
    {
        int p = a + b - c, pa = Math.Abs(p - a), pb = Math.Abs(p - b), pc = Math.Abs(p - c);
        return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
    }

    public static void Write(string file, byte[] rgba, int w, int h)
    {
        using var f = File.Create(file);
        f.Write(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 });
        var head = new byte[13];
        Put(head, 0, w);
        Put(head, 4, h);
        head[8] = 8;
        head[9] = 6;
        Chunk(f, "IHDR", head);
        using var body = new MemoryStream();
        using (var z = new ZLibStream(body, CompressionLevel.Optimal, true))
            for (var y = 0; y < h; y++)
            {
                z.WriteByte(0);
                z.Write(rgba, y * w * 4, w * 4);
            }
        Chunk(f, "IDAT", body.ToArray());
        Chunk(f, "IEND", Array.Empty<byte>());
    }

    static void Put(byte[] b, int at, int v)
    {
        for (var i = 0; i < 4; i++) b[at + i] = (byte)(v >> (24 - i * 8));
    }

    static void Chunk(Stream f, string kind, byte[] data)
    {
        var b = new byte[data.Length + 12];
        Put(b, 0, data.Length);
        Encoding.ASCII.GetBytes(kind).CopyTo(b, 4);
        data.CopyTo(b, 8);
        var crc = 0xffffffffu;
        for (var i = 4; i < data.Length + 8; i++)
        {
            crc ^= b[i];
            for (var k = 0; k < 8; k++) crc = (crc & 1) != 0 ? 0xedb88320u ^ (crc >> 1) : crc >> 1;
        }
        Put(b, data.Length + 8, (int)~crc);
        f.Write(b);
    }
}
