// 听：读写 wav，量一段声音多响、什么时候起、每个三分之一倍频程各多响

using System;
using System.IO;
using Badie.Sound;

/// <summary>一段声音量出来的数</summary>
sealed class Heard
{
    /// <summary>响度，分贝（A 计权）</summary>
    public double Loud;
    /// <summary>从这一段开头到起声，毫秒：头一次到最响处的十分之一</summary>
    public double Onset;
    /// <summary>25 赫兹到 20000 赫兹，每三分之一倍频程一格，分贝</summary>
    public double[] Bands;
}

static class Ear
{
    public const int Rate = 48000;
    const int First = -16, Count = 30;
    public static double Middle(int band) => 1000 * Math.Pow(2, (band + First) / 3.0);

    static double Weight(double f)
    {
        double a = f * f, b = 12194.0 * 12194;
        var r = b * a * a / ((a + 20.6 * 20.6) * Math.Sqrt((a + 107.7 * 107.7) * (a + 737.9 * 737.9)) * (a + b));
        return r * r * 1.5849;
    }

    static double Db(double power) => 10 * Math.Log10(power + 1e-20);

    /// <summary>从第 from 格起量 long_ 格，左右加在一起算</summary>
    public static Heard Hear(float[][] x, int from, int long_, int rate = Rate)
    {
        var size = 1024;
        while (size < long_) size *= 2;
        float[] re = new float[size], im = new float[size];
        float peak = 0;
        for (var i = 0; i < long_ && from + i < x[0].Length; i++)
        {
            re[i] = x[0][from + i];
            im[i] = x[1][from + i];
            peak = Math.Max(peak, Math.Max(Math.Abs(re[i]), Math.Abs(im[i])));
        }
        var onset = 0;
        while (onset < long_ && peak > 0 && Math.Max(Math.Abs(re[onset]), Math.Abs(im[onset])) < peak * 0.1f) onset++;
        new Fft(size).Forward(re, im);
        var bands = new double[Count];
        double all = 0;
        for (var k = 1; k < size; k++)
        {
            var f = Math.Min(k, size - k) * (double)rate / size;
            var p = (re[k] * (double)re[k] + im[k] * (double)im[k]) / size / long_;
            all += p * Weight(f);
            var b = (int)Math.Round(3 * Math.Log(f / 1000, 2)) - First;
            if (b >= 0 && b < Count) bands[b] += p;
        }
        for (var b = 0; b < Count; b++) bands[b] = Math.Round(Db(bands[b]), 2);
        return new Heard { Loud = Math.Round(Db(all), 2), Onset = Math.Round(onset * 1000.0 / rate, 3), Bands = bands };
    }

    /// <summary>两边差了多少（逐个采样点相减），比原来的声音低多少分贝</summary>
    public static double Rest(float[][] a, float[][] b, int from, int long_)
    {
        double off = 0, all = 0;
        for (var c = 0; c < 2; c++) for (var i = from; i < Math.Min(from + long_, Math.Min(a[c].Length, b[c].Length)); i++)
        {
            double d = a[c][i] - b[c][i];
            off += d * d;
            all += b[c][i] * (double)b[c][i];
        }
        return Db(off) - Db(all);
    }

    public static float[][] Read(string file)
    {
        var b = File.ReadAllBytes(file);
        var n = (b.Length - 44) / 8;
        var x = new[] { new float[n], new float[n] };
        for (var i = 0; i < n; i++) for (var c = 0; c < 2; c++) x[c][i] = BitConverter.ToSingle(b, 44 + (i * 2 + c) * 4);
        return x;
    }

    public static void Write(string file, float[][] x)
    {
        using var w = new BinaryWriter(File.Create(file));
        var bytes = x[0].Length * 8;
        w.Write(new[] { 'R', 'I', 'F', 'F' });
        w.Write(36 + bytes);
        w.Write("WAVEfmt ".ToCharArray());
        w.Write(16);
        w.Write((short)3);
        w.Write((short)2);
        w.Write(Rate);
        w.Write(Rate * 8);
        w.Write((short)8);
        w.Write((short)32);
        w.Write("data".ToCharArray());
        w.Write(bytes);
        for (var i = 0; i < x[0].Length; i++) for (var c = 0; c < 2; c++) w.Write(x[c][i]);
    }
}
