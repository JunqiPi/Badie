// 声音的零件：骰子、滤波器、波形表、包络、换采样率。公式照 WebAudio 规范，才能和网页版听起来一样。
// 除了 Sound.cs，这个文件夹里都不碰 UnityEngine：不开 Unity 也能渲染出来对照（Tools/SoundCheck）

using System;
using System.Threading;

namespace Badie.Sound
{
    /// <summary>带种子的随机数，和对照用的网页那边同一个算法。能一次跳过很多个：掌声要用</summary>
    public struct Dice
    {
        const uint A = 1664525, C = 1013904223;
        public uint State;
        public Dice(uint seed) => State = seed;

        public double Next()
        {
            State = unchecked(State * A + C);
            return State / 4294967296.0;
        }

        /// <summary>跳过 n 个相当于乘一个数、加一个数</summary>
        public static (uint Times, uint Plus) Jump(int n)
        {
            uint times = 1, plus = 0;
            for (var i = 0; i < n; i++)
            {
                plus = unchecked(plus * A + C);
                times = unchecked(times * A);
            }
            return (times, plus);
        }

        public void Skip((uint Times, uint Plus) jump) => State = unchecked(State * jump.Times + jump.Plus);
    }

    public enum Pass { None, Low, High, Band }

    /// <summary>二阶滤波器。低通、高通的 q 是分贝，带通的 q 是倍数，规范就是这么定的</summary>
    public struct Biquad
    {
        double b0, b1, b2, a1, a2, x1, x2, y1, y2;

        public void Set(Pass pass, double hz, double q, double rate)
        {
            var w = 2 * Math.PI * Math.Min(hz, rate * 0.4999) / rate;
            double cos = Math.Cos(w), sin = Math.Sin(w);
            var alpha = sin / (2 * (pass == Pass.Band ? q : Math.Pow(10, q / 20)));
            var by = 1 / (1 + alpha);
            switch (pass)
            {
                case Pass.Low:
                    b1 = (1 - cos) * by;
                    b0 = b2 = b1 / 2;
                    break;
                case Pass.High:
                    b1 = -(1 + cos) * by;
                    b0 = b2 = -b1 / 2;
                    break;
                default:
                    b0 = alpha * by;
                    b1 = 0;
                    b2 = -b0;
                    break;
            }
            a1 = -2 * cos * by;
            a2 = (1 - alpha) * by;
        }

        public void Clear() => x1 = x2 = y1 = y2 = 0;

        public void Run(float[] x, int from, int to)
        {
            double p1 = x1, p2 = x2, q1 = y1, q2 = y2;
            for (var i = from; i < to; i++)
            {
                double p = x[i];
                var q = b0 * p + b1 * p1 + b2 * p2 - a1 * q1 - a2 * q2;
                p2 = p1;
                p1 = p;
                q2 = q1;
                q1 = q;
                x[i] = (float)q;
            }
            x1 = p1;
            x2 = p2;
            // 静下来以后留着极小的数，处理器算起来会慢几十倍
            y1 = Math.Abs(q1) < 1e-25 ? 0 : q1;
            y2 = Math.Abs(q2) < 1e-25 ? 0 : q2;
        }
    }

    public enum Shape { Sine, Triangle, Square, Saw }

    /// <summary>
    /// 三角波、方波、锯齿波：直接按公式画会有刺耳的假音，所以每隔三分之一个八度存一张表，表里只留放得下的泛音。
    /// 分几档、怎么在两档之间过渡、最高点归到 1，都照浏览器的做法
    /// </summary>
    public sealed class Wave
    {
        public const int Size = 4096;
        const int PerOctave = 3, Count = PerOctave * 12;
        static readonly Wave[] made = new Wave[4];
        readonly float[][] tables = new float[Count][];

        /// <summary>第一次用时算，几毫秒。声音线程里用到的要提前叫一次：算好了的直接拿，不等锁</summary>
        public static Wave Of(Shape shape)
        {
            if (Volatile.Read(ref made[(int)shape]) is { } w) return w;
            lock (made) return made[(int)shape] ??= new Wave(shape);
        }

        Wave(Shape shape)
        {
            var fft = new Fft(Size);
            var before = -1;
            var scale = 0f;
            for (var i = 0; i < Count; i++)
            {
                var keep = (int)(Size / 2 * Math.Pow(2, -(double)i / PerOctave));
                if (keep == before)
                {
                    tables[i] = tables[i - 1];
                    continue;
                }
                before = keep;
                float[] re = new float[Size], im = new float[Size];
                for (var n = 1; n <= Math.Min(keep, Size / 2 - 1); n++)
                {
                    var odd = n % 2 == 1;
                    var b = shape switch
                    {
                        Shape.Saw => 2 / (Math.PI * n) * (odd ? 1 : -1),
                        Shape.Square => odd ? 4 / (Math.PI * n) : 0,
                        Shape.Triangle => odd ? 8 / (Math.PI * Math.PI * n * n) * (n % 4 == 1 ? 1 : -1) : 0,
                        _ => n == 1 ? 1 : 0,
                    };
                    // b·sin：正频率放 −b/2，负频率放 b/2
                    im[n] = (float)(-b / 2);
                    im[Size - n] = (float)(b / 2);
                }
                fft.Inverse(re, im);
                var t = new float[Size + 1];
                Array.Copy(re, t, Size);
                t[Size] = t[0];
                if (i == 0) foreach (var x in t) scale = Math.Max(scale, Math.Abs(x));
                for (var k = 0; k <= Size; k++) t[k] /= scale;
                tables[i] = t;
            }
        }

        /// <summary>这个音高用哪两张表、两张之间靠哪边多少</summary>
        public float Pick(double hz, double rate, out float[] more, out float[] less)
        {
            var range = Math.Max(0, Math.Min(Count - 1, 1 + Math.Log(hz * Size / rate, 2) * PerOctave));
            var i = (int)range;
            more = tables[i];
            less = tables[Math.Min(Count - 1, i + 1)];
            return (float)(range - i);
        }
    }

    /// <summary>响度怎么起来、怎么落下去：Floor → Peak 用 Attack 秒，停 Hold 秒，再按 Fall 秒一档往下掉</summary>
    public struct Env
    {
        /// <summary>按比例起（指数），不是按差起（直线）</summary>
        public bool Curve;
        public float Floor, Peak, Attack, Hold, Fall;

        /// <summary>一直这么响</summary>
        public static Env Flat(float peak) => new Env { Peak = peak, Hold = 1e6f };
    }

    /// <summary>照着 Env 一格一格往下走</summary>
    struct Glide
    {
        Env e;
        double t, step, value, times, plus;
        int left, stage;

        /// <summary>late：头一格离起点多少秒（不到一格）</summary>
        public void Start(in Env env, double late, double rate)
        {
            e = env;
            t = late;
            step = 1 / rate;
            stage = -1;
            left = 0;
            Turn();
        }

        void Turn()
        {
            while (left <= 0 && stage < 2)
            {
                stage++;
                var end = stage == 0 ? e.Attack : stage == 1 ? (double)e.Attack + e.Hold : 1e9;
                left = (int)Math.Min(int.MaxValue / 2, Math.Ceiling((end - t) / step - 1e-6));
                if (left <= 0) continue;
                times = 1;
                plus = 0;
                if (stage == 0 && e.Curve)
                {
                    value = e.Floor * Math.Pow(e.Peak / (double)e.Floor, t / e.Attack);
                    times = Math.Pow(e.Peak / (double)e.Floor, step / e.Attack);
                }
                else if (stage == 0)
                {
                    value = e.Floor + (e.Peak - (double)e.Floor) * t / e.Attack;
                    plus = (e.Peak - (double)e.Floor) * step / e.Attack;
                }
                else if (stage == 1) value = e.Peak;
                else
                {
                    value = e.Peak * Math.Exp(-(t - e.Attack - e.Hold) / e.Fall);
                    times = Math.Exp(-step / e.Fall);
                }
            }
        }

        public void Run(float[] x, int from, int to)
        {
            while (from < to)
            {
                var n = Math.Min(to - from, left);
                if (stage == 1) for (var i = 0; i < n; i++) x[from + i] *= e.Peak;
                else for (var i = 0; i < n; i++)
                {
                    x[from + i] *= (float)value;
                    value = value * times + plus;
                }
                from += n;
                left -= n;
                t += n * step;
                if (left <= 0) Turn();
            }
        }

        /// <summary>已经轻到听不见了</summary>
        public bool Gone => stage == 2 && value < 1e-6;
    }

    /// <summary>一段声音素材</summary>
    public sealed class Tape
    {
        public readonly int Rate;
        public readonly float[] Left, Right;
        public int Length => Left.Length;
        public Tape(int rate, float[] left, float[] right = null) => (Rate, Left, Right) = (rate, left, right);

        /// <summary>读 16 位的 wav（Tools/sound.mjs 写的，头一律 44 个字节）</summary>
        public static Tape Read(byte[] file)
        {
            int channels = BitConverter.ToInt16(file, 22), rate = BitConverter.ToInt32(file, 24), n = (file.Length - 44) / 2 / channels;
            var sides = new float[channels][];
            for (var c = 0; c < channels; c++)
            {
                var d = sides[c] = new float[n];
                for (var i = 0; i < n; i++) d[i] = BitConverter.ToInt16(file, 44 + (i * channels + c) * 2) / 32768f;
            }
            return new Tape(rate, sides[0], channels > 1 ? sides[1] : null);
        }

        /// <summary>手机不是 48000 时先换好：打球时原样放，不用边放边换</summary>
        public Tape At(int rate)
        {
            if (rate == Rate) return this;
            var by = (double)Rate / rate;
            // 往低处换时，新的采样率放不下的高音要先去掉
            var cut = Math.Min(1, 1 / by) * 0.96;
            const int wide = 32;
            // 落在两格之间的位置就那么几种（48000 → 44100 是 147 种），每种的系数先算好
            int a = Rate, b = rate;
            while (b != 0) (a, b) = (b, a % b);
            int phases = rate / a, stride = Rate / a;
            var table = new float[phases][];
            for (var q = 0; q < phases; q++)
            {
                var t = table[q] = new float[wide * 2];
                for (var j = 0; j < t.Length; j++)
                {
                    var d = j - wide + 1 - q / (double)phases;
                    var w = Math.PI * d * cut;
                    var edge = Math.Cos(Math.PI * d / 2 / (wide + 1));
                    t[j] = (float)((Math.Abs(w) < 1e-9 ? 1 : Math.Sin(w) / w) * edge * edge * cut);
                }
            }
            float[] Turn(float[] x)
            {
                if (x == null) return null;
                var y = new float[(int)Math.Round(x.Length / by)];
                for (var i = 0; i < y.Length; i++)
                {
                    var p = (long)i * stride;
                    int k = (int)(p / phases) - wide + 1;
                    var t = table[p % phases];
                    float sum = 0;
                    for (int j = Math.Max(0, -k), end = Math.Min(t.Length, x.Length - k); j < end; j++) sum += x[k + j] * t[j];
                    y[i] = sum;
                }
                return y;
            }
            return new Tape(rate, Turn(Left), Turn(Right));
        }
    }
}
