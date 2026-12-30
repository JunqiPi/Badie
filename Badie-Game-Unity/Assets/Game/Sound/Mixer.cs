// 混音器：跑在声音线程里。主线程把要做的事放进队列，这里一块一块取出来做，两边不用等对方，打球时不分配内存。
//
//   声部 ─┬─ 干 ────────────┬─ 总音量 ─ 限幅 ─ 出去
//         └─ 回声 ─ Hall ───┤
//   场馆底噪、庆祝的曲子 ────┘

using System;
using System.Diagnostics;
using System.Threading;

namespace Badie.Sound
{
    /// <summary>主线程交代的一件事</summary>
    public enum Job { Voice, Firm, Drop, Claps, Master, Dip, Air, Play, Hush, Track, Under }

    public struct Order
    {
        public Job Job;
        /// <summary>Voice：放什么。Firm、Drop 只看 Tag</summary>
        public Cue Cue;
        /// <summary>
        /// Firm：响度几倍、回声几倍。Claps：A = 多响。Master：A = 目标，B = 多快。Dip：A = 收几秒。
        /// Air：A = 呼吸多响，B = 哪个音。Play：A = 多响。Hush：A = 几秒收完。
        /// Track：背景音乐换成 Song（空的 = 停），A = 多响，B = 几秒换完。Under：背景音乐让到 A 倍，B 秒以后再回来
        /// </summary>
        public float A, B;
        public Song Song;
        public Claps Claps;
    }

    /// <summary>一堆散开的拍手：什么时候、多响、多亮，还有各自的骰子。主线程填好，声音线程放完以后还回来</summary>
    public sealed class Claps
    {
        public const int Most = 210;
        public readonly int[][] At = { new int[Most], new int[Most] };
        public readonly float[][] Loud = { new float[Most], new float[Most] }, Bright = { new float[Most], new float[Most] };
        public readonly uint[][] Seed = { new uint[Most], new uint[Most] };
        public int Count, Long;
        public volatile bool Busy;

        // 下面的只有声音线程碰
        internal readonly double[][] Last = { new double[Most], new double[Most] };
        internal long From;
        internal float Gain;
        internal Biquad L, R;
    }

    /// <summary>合成好的一首，从头到尾能接上</summary>
    public sealed class Song
    {
        public string Id;
        public int Rate;
        public float[] Left, Right;
        /// <summary>每拍几秒</summary>
        public double Beat;
        /// <summary>声音线程从第几个采样点开始放的；−1 = 还没开始</summary>
        internal long From = -1;
    }

    public sealed class Mixer
    {
        /// <summary>一次算多少格。和浏览器一样</summary>
        public const int Block = 128;
        /// <summary>hall 存的时候放大了多少，放的时候除回来</summary>
        const float HallGain = 0.01590f;
        /// <summary>平时的总音量</summary>
        public const float Full = 0.9f;
        /// <summary>一下拍手最多响多少格</summary>
        public const int Clap = 700;

        public readonly int Rate;
        readonly Tape hits, steps, noise;
        readonly Hall hall;
        readonly Press press;
        readonly Voice[] voices = new Voice[48];
        readonly Claps[] claps = new Claps[3];
        readonly float[] x = new float[Block], dryL = new float[Block], dryR = new float[Block], wetL = new float[Block], wetR = new float[Block];
        readonly float[] die = new float[Clap];

        public Mixer(int rate, Tape hits, Tape steps, Tape echo, uint seed)
        {
            Rate = rate;
            this.hits = hits.At(rate);
            this.steps = steps.At(rate);
            hall = new Hall(echo.At(rate), HallGain * echo.Rate / rate);
            press = new Press(-1.5f, 0, 20, 0.002f, 0.08f, rate);
            for (var i = 0; i < voices.Length; i++) voices[i] = new Voice();
            Wave.Of(Shape.Triangle);
            // 两秒白噪声，大家共用
            var dice = new Dice(seed);
            var n = new float[rate * 2];
            for (var i = 0; i < n.Length; i++) n[i] = (float)(dice.Next() * 2 - 1);
            noise = new Tape(rate, n);
            bed = Start(dice.Next());
            breath = Start(dice.Next());
            murmur.Set(Pass.Band, 420, 0.5, rate);
            for (var i = 0; i < Clap; i++) die[i] = (float)Math.Exp(-i / 110.0 * 48000 / rate);
        }

        int Start(double u) => (int)Math.Round(u * 2 * Rate) % (Rate * 2);

        // ———— 两个线程之间

        readonly Order[] line = new Order[256];
        int wrote, read;

        /// <summary>主线程用。队列满了就丢掉（声音线程停住的时候才会这样）</summary>
        public void Post(in Order order)
        {
            var at = wrote;
            if (at - Volatile.Read(ref read) >= line.Length) return;
            line[at & (line.Length - 1)] = order;
            Volatile.Write(ref wrote, at + 1);
        }

        /// <summary>已经算好了多少格 = 下一块从哪一格开始</summary>
        long done;
        /// <summary>格子数减去墙上的钟，慢慢平均出来的（按 double 的二进制存）；0 = 还没响过</summary>
        long lag;
        /// <summary>切到后台：不出声，时间也停住</summary>
        public volatile bool Paused;
        /// <summary>不按墙上的钟走，算到哪就是哪（离线渲染用）</summary>
        public bool Offline;

        double Clock => Stopwatch.GetTimestamp() * (Rate / (double)Stopwatch.Frequency);

        /// <summary>现在是第几格。声音线程一次要好几毫秒的量，中间的靠钟补上，主线程看到的才是匀速的</summary>
        public double Now
        {
            get
            {
                var at = Interlocked.Read(ref done);
                var l = Interlocked.Read(ref lag);
                if (Offline || Paused || l == 0) return at;
                // 声音线程停了（来电话）就别一直往前走
                return Math.Max(at - Rate * 0.05, Math.Min(at + Rate * 0.05, Clock + BitConverter.Int64BitsToDouble(l)));
            }
        }

        void Stamp()
        {
            var off = done - Clock;
            var old = BitConverter.Int64BitsToDouble(lag);
            var next = lag == 0 || Math.Abs(off - old) > Rate * 0.03 ? off : old + (off - old) * 0.04;
            Interlocked.Exchange(ref lag, BitConverter.DoubleToInt64Bits(next));
        }

        // ———— 声音线程

        readonly float[] outL = new float[Block], outR = new float[Block];
        int used = Block;

        /// <summary>出过什么错；空的 = 没有。Broken = 已经不出声了，主线程看到就换一个新的混音器</summary>
        public volatile string Trouble;
        public volatile bool Broken;
        /// <summary>一共算了几格：一直不动 = 手机没来要声音</summary>
        public long Done => Interlocked.Read(ref done);

        /// <summary>要多少给多少。要的不是 128 的倍数时，多算出来的留着下次用</summary>
        public void Render(float[] data, int channels)
        {
            if (Broken)
            {
                Array.Clear(data, 0, data.Length);
                return;
            }
            try
            {
                Fill(data, channels);
                // 混进一个“不是数”，后面就永远是它了
                if (float.IsNaN(data[0]) || float.IsInfinity(data[0])) throw new NotFiniteNumberException();
            }
            catch (Exception e)
            {
                Trouble = e.GetType().Name;
                Broken = true;
                Array.Clear(data, 0, data.Length);
            }
        }

        void Fill(float[] data, int channels)
        {
            if (Paused)
            {
                Array.Clear(data, 0, data.Length);
                return;
            }
            Stamp();
            for (int i = 0, n = data.Length / channels; i < n;)
            {
                if (used == Block)
                {
                    Next();
                    used = 0;
                }
                var many = Math.Min(n - i, Block - used);
                if (channels == 1) for (var k = 0; k < many; k++) data[i + k] = (outL[used + k] + outR[used + k]) * 0.5f;
                else for (var k = 0; k < many; k++)
                {
                    var o = (i + k) * channels;
                    data[o] = outL[used + k];
                    data[o + 1] = outR[used + k];
                    for (var c = 2; c < channels; c++) data[o + c] = 0;
                }
                i += many;
                used += many;
            }
        }

        void Next()
        {
            for (var stop = Volatile.Read(ref wrote); read != stop;)
            {
                ref var o = ref line[read & (line.Length - 1)];
                // 做不了的那一件跳过去：卡在队头的话，后面的全都不响
                try { Take(o); }
                catch (Exception e) { Trouble = e.GetType().Name + " " + o.Job; }
                o.Song = null;
                o.Cue.Tape = null;
                o.Claps = null;
                Volatile.Write(ref read, read + 1);
            }
            Array.Clear(dryL, 0, Block);
            Array.Clear(dryR, 0, Block);
            Array.Clear(wetL, 0, Block);
            Array.Clear(wetR, 0, Block);
            foreach (var v in voices) if (v.Busy) v.Run(done, Rate, x, dryL, dryR, wetL, wetR);
            for (var i = 0; i < claps.Length; i++) if (claps[i] != null) Clapping(ref claps[i]);
            Breathe();
            var echo = hall.Run(wetL, wetR);
            Murmur();
            for (var i = 0; i < Block; i++)
            {
                outL[i] = dryL[i] + x[i];
                outR[i] = dryR[i] + x[i];
            }
            if (echo) for (var i = 0; i < Block; i++)
            {
                outL[i] += wetL[i];
                outR[i] += wetR[i];
            }
            Music(ref playing);
            Music(ref leaving);
            Backdrop();
            Volume();
            press.Run(outL, outR, Block);
            Interlocked.Exchange(ref done, done + Block);
        }

        void Take(in Order o)
        {
            switch (o.Job)
            {
                case Job.Voice:
                    Free().Start(o.Cue, done, Rate, o.Cue.Source switch { Source.Hits => hits, Source.Steps => steps, Source.Noise => noise, Source.Own => o.Cue.Tape, _ => null });
                    break;
                case Job.Firm:
                    foreach (var v in voices)
                    {
                        if (!v.Busy || v.Cue.Tag != o.Cue.Tag) continue;
                        v.Push(o.A);
                        v.Cue.Send *= o.B;
                    }
                    break;
                case Job.Drop:
                    foreach (var v in voices) if (v.Busy && v.Cue.Tag == o.Cue.Tag && v.First >= done) v.Busy = false;
                    break;
                case Job.Claps:
                    o.Claps.From = done + (long)Math.Round(0.12 * Rate);
                    o.Claps.Gain = o.A;
                    o.Claps.L.Clear();
                    o.Claps.R.Clear();
                    o.Claps.L.Set(Pass.High, 700, 0.7, Rate);
                    o.Claps.R.Set(Pass.High, 700, 0.7, Rate);
                    foreach (var d in o.Claps.Last) Array.Clear(d, 0, d.Length);
                    // 一共就三份，还回来的才会再发出去：一定有空位
                    claps[Array.IndexOf(claps, null)] = o.Claps;
                    break;
                case Job.Master:
                    (goal, pace, dipEnd) = (o.A, o.B, -1);
                    break;
                case Job.Dip:
                    // 特写定格的那一下全场收声，再放开：后面那一拍才显得响
                    (goal, pace, dipEnd) = (0.12f, 0.018f, done + (long)Math.Round(o.A * (double)Rate));
                    break;
                case Job.Air:
                    airGoal = o.A;
                    toneGoal = o.B;
                    break;
                case Job.Play:
                    playing = new Deck { Song = o.Song, Loud = o.A, Goal = o.A, End = long.MaxValue, From = done + (long)Math.Round(0.04 * Rate) };
                    Volatile.Write(ref o.Song.From, playing.From);
                    break;
                case Job.Hush:
                    if (playing.Song == null) break;
                    leaving = playing;
                    leaving.Goal = 0;
                    leaving.Pace = o.A / 3;
                    leaving.End = done + (long)(o.A * 1.5 * Rate);
                    playing = default;
                    break;
                case Job.Track:
                    // 换下来的接着淡出去；一下子换好几次时，顶掉最轻的那个
                    if (tune.Song != null)
                    {
                        var k = 0;
                        for (var i = 1; i < fading.Length; i++) if (fading[i].Song == null || fading[k].Song != null && fading[i].Loud < fading[k].Loud) k = i;
                        fading[k] = tune;
                        fading[k].Goal = 0;
                        fading[k].Pace = o.B / 3;
                        fading[k].End = done + (long)(o.B * 1.6 * Rate);
                    }
                    if (o.Song == null) tune = default;
                    // 同一首的另一种编法：从同一个地方接着放，拍子不断
                    else tune = new Deck { Song = o.Song, Goal = o.A, Pace = o.B / 3, End = long.MaxValue, From = tune.Song != null && tune.Song.Id == o.Song.Id && tune.Song.Left.Length == o.Song.Left.Length ? tune.From : done };
                    break;
                case Job.Under:
                    (low, lowEnd) = (o.A, Math.Max(lowEnd, done + (long)(o.B * (double)Rate)));
                    break;
            }
        }

        /// <summary>找个空的声部。都占着就顶掉快放完的那个</summary>
        Voice Free()
        {
            var best = voices[0];
            foreach (var v in voices)
            {
                if (!v.Busy) return v;
                if (v.Last < best.Last) best = v;
            }
            return best;
        }

        void Clapping(ref Claps c)
        {
            var from = (int)(done - c.From);
            if (from > c.Long)
            {
                c.Busy = false;
                c = null;
                return;
            }
            if (from <= -Block) return;
            for (var side = 0; side < 2; side++)
            {
                Array.Clear(x, 0, Block);
                int[] at = c.At[side];
                float[] loud = c.Loud[side], bright = c.Bright[side];
                var seed = c.Seed[side];
                var last = c.Last[side];
                for (var i = 0; i < c.Count; i++)
                {
                    var k = from - at[i];
                    if (k >= Clap || k <= -Block) continue;
                    var dice = new Dice(seed[i]);
                    var y = last[i];
                    double b = bright[i], l = loud[i];
                    for (int j = Math.Max(0, -k), end = Math.Min(Block, Clap - k); j < end; j++)
                    {
                        y += (dice.Next() * 2 - 1 - y) * b;
                        x[j] += (float)(y * l * die[k + j]);
                    }
                    seed[i] = dice.State;
                    last[i] = y;
                }
                if (side == 0) c.L.Run(x, 0, Block);
                else c.R.Run(x, 0, Block);
                float[] dry = side == 0 ? dryL : dryR, wet = side == 0 ? wetL : wetR;
                for (var i = 0; i < Block; i++)
                {
                    var v = x[i] * 0.34f * c.Gain;
                    dry[i] += v;
                    wet[i] += v;
                }
            }
        }

        // ———— 场馆底噪：很轻的人声嗡嗡。自己的呼吸：腿越没劲越听得到

        Biquad murmur, air;
        int bed, breath;
        float bedLoud, airLoud, airGoal, tone = 1100, toneGoal = 1100;
        /// <summary>底噪多响。对照时关掉</summary>
        public float Bed = 0.016f;

        void Noise(ref int at)
        {
            var n = noise.Left;
            for (var i = 0; i < Block; i++)
            {
                x[i] = n[at];
                if (++at == n.Length) at = 0;
            }
        }

        void Murmur()
        {
            Noise(ref bed);
            murmur.Run(x, 0, Block);
            var by = Toward(1.5f);
            for (var i = 0; i < Block; i++)
            {
                x[i] *= bedLoud;
                bedLoud += (Bed - bedLoud) * by;
            }
        }

        void Breathe()
        {
            Noise(ref breath);
            if (airGoal == 0 && airLoud < 1e-6f) airLoud = 0;
            var turn = 1 - (float)Math.Exp(-16 / (0.08 * Rate));
            for (var i = 0; i < Block; i += 16)
            {
                if (airLoud > 0 || airGoal > 0)
                {
                    air.Set(Pass.Band, tone, 1.1, Rate);
                    air.Run(x, i, i + 16);
                }
                tone += (toneGoal - tone) * turn;
            }
            if (airLoud == 0 && airGoal == 0) return;
            var by = Toward(0.04f);
            for (var i = 0; i < Block; i++)
            {
                var v = x[i] * airLoud;
                dryL[i] += v;
                dryR[i] += v;
                airLoud += (airGoal - airLoud) * by;
            }
        }

        /// <summary>每一格往目标走几分之几，tau 秒走完六成多</summary>
        float Toward(float tau) => 1 - (float)Math.Exp(-1 / ((double)tau * Rate));

        // ———— 曲子

        struct Deck
        {
            public Song Song;
            public float Loud, Goal, Pace;
            public long From, End;
        }
        /// <summary>正在放的、正在收的</summary>
        Deck playing, leaving;

        void Music(ref Deck d) => Music(ref d, outL, outR);
        void Music(ref Deck d, float[] outL, float[] outR)
        {
            if (d.Song == null) return;
            // 空的曲子：放不了，也不能连累别的声音
            if (done >= d.End || d.Song.Left == null || d.Song.Left.Length == 0)
            {
                d = default;
                return;
            }
            float[] l = d.Song.Left, r = d.Song.Right;
            var by = d.Goal == d.Loud ? 0 : Toward(d.Pace);
            var step = d.Song.Rate / (double)Rate;
            var at = (done - d.From) * step;
            if (at >= 0) at %= l.Length;
            for (var i = 0; i < Block; i++, at += step)
            {
                if (at < 0) continue;
                if (at >= l.Length) at -= l.Length;
                var k = (int)at;
                var u = (float)(at - k);
                var n = k + 1 == l.Length ? 0 : k + 1;
                outL[i] += (l[k] + (l[n] - l[k]) * u) * d.Loud;
                outR[i] += (r[k] + (r[n] - r[k]) * u) * d.Loud;
                d.Loud += (d.Goal - d.Loud) * by;
            }
        }

        // ———— 背景音乐：和庆祝的曲子分开。大声音来了就让一让

        Deck tune;
        readonly Deck[] fading = new Deck[3];
        float under = 1, low = 1;
        long lowEnd;
        readonly float[] backL = new float[Block], backR = new float[Block];

        void Backdrop()
        {
            var on = tune.Song != null;
            foreach (var d in fading) on |= d.Song != null;
            if (!on) return;
            Array.Clear(backL, 0, Block);
            Array.Clear(backR, 0, Block);
            Music(ref tune, backL, backR);
            for (var i = 0; i < fading.Length; i++) Music(ref fading[i], backL, backR);
            var down = done < lowEnd;
            var by = Toward(down ? 0.03f : 0.35f);
            for (var i = 0; i < Block; i++)
            {
                under += ((down ? low : 1) - under) * by;
                outL[i] += backL[i] * under;
                outR[i] += backR[i] * under;
            }
        }

        // ———— 总音量

        float master = Full, goal = Full, pace = 0.03f;
        long dipEnd = -1;

        void Volume()
        {
            var by = Toward(pace);
            for (var i = 0; i < Block; i++)
            {
                if (done + i == dipEnd)
                {
                    (goal, pace) = (Full, 0.012f);
                    by = Toward(pace);
                }
                outL[i] = Cap(outL[i] * master);
                outR[i] = Cap(outR[i] * master);
                master += (goal - master) * by;
            }
        }

        /// <summary>几样大声音撞在一起会超过喇叭的顶，超过八成的慢慢压住，不会破音</summary>
        static float Cap(float v)
        {
            const float knee = 0.8f, room = 1 - knee;
            var a = MathF.Abs(v);
            return a <= knee ? v : (v < 0 ? -1 : 1) * (knee + room * MathF.Tanh((a - knee) / room));
        }

        /// <summary>还没开始就先定好音量（一开始就是静音的）</summary>
        public void Begin(float volume) => master = goal = volume;
    }
}
