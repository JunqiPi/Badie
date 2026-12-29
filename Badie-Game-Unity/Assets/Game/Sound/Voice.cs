// 一个声部：声源 → 滤波 → 响度起落 → 左右。击球、脚步、噪声、鼓、旋律都是它，只是参数不同

using System;

namespace Badie.Sound
{
    public enum Source { Hits, Steps, Noise, Own, Sine, Triangle, Square, Saw }

    /// <summary>什么时候、放什么、怎么放。时间除了 At 都是秒</summary>
    public struct Cue
    {
        /// <summary>第几个采样点开始，可以带小数。负数 = 越快越好。Wait = 再等几秒</summary>
        public double At, Wait;
        public float Long;
        public Source Source;

        /// <summary>Source.Own：放这一段现算出来的</summary>
        public Tape Tape;

        /// <summary>素材从第几秒放起，放多快。没填快慢 = 原速</summary>
        public float From, Speed;
        public bool Loop;

        /// <summary>音高：F0 用 Slide 秒滑到 F1；Wobble = 颤音抖多宽（赫兹），0.28 秒里慢慢抖开</summary>
        public float F0, F1, Slide, Wobble;

        /// <summary>滤波：C0 用 Sweep 秒到 C1，再到第 Sweep2 秒时到 C2。Early = 从开始之前多少秒就在变了；Even = 头一段按差变，不按比例</summary>
        public Pass Pass;
        public float C0, C1, C2, Sweep, Sweep2, Early, Q;
        public bool Even;

        public Env Env, Over;
        /// <summary>左右各多响，另外往回声里送多少</summary>
        public float Left, Right, Send;
        /// <summary>送到哪一路（只有合成曲子时分路）</summary>
        public int Bus;
        /// <summary>有号的，开始之前可以改、可以取消</summary>
        public int Tag;
        /// <summary>来晚了就跳过前面那一截，收尾的时刻不变</summary>
        public bool Hold;
    }

    sealed class Voice
    {
        public bool Busy;
        public Cue Cue;
        /// <summary>第一格、最后一格之后</summary>
        public long First, Last;
        /// <summary>声部里 0.0 秒对应的采样点</summary>
        double zero;
        double spot, step, turn;
        Biquad filter;
        Glide env, over;
        bool moving, second, exact;
        Tape tape;
        Wave wave;
        int end;
        /// <summary>中途改响度：这一格还差多少、每格走多少</summary>
        float push = 1, pushTo = 1;

        /// <summary>音高、滤波隔几格重算一次</summary>
        const int Often = 8;

        public void Start(in Cue cue, long now, int rate, Tape from)
        {
            Cue = cue;
            Busy = true;
            push = pushTo = 1;
            var at = (cue.At < 0 ? now : cue.At) + cue.Wait * rate;
            if (at < now)
            {
                if (cue.Hold)
                {
                    var late = (float)((now - at) / rate);
                    Cue.From += late;
                    Cue.Long -= late;
                }
                at = now;
            }
            zero = at;
            First = (long)Math.Ceiling(at - 1e-6);
            var part = First - at;
            tape = from;
            step = cue.Speed == 0 ? 1 : cue.Speed;
            // 长短是单精度的，差百分之一格以内不算多一格
            Last = (long)Math.Ceiling(at + (double)Cue.Long * rate / step - 0.01);
            wave = cue.Source >= Source.Triangle ? Wave.Of(cue.Source == Source.Triangle ? Shape.Triangle : cue.Source == Source.Square ? Shape.Square : Shape.Saw) : null;
            if (tape != null)
            {
                end = tape.Length;
                spot = Math.Round(Cue.From * (double)rate) + part * step;
                exact = step == 1 && Math.Abs(part) < 1e-6;
                if (exact) spot = Math.Round(spot);
            }
            else
            {
                turn = part * Pitch(0) / rate;
                turn -= Math.Floor(turn);
            }
            filter.Clear();
            moving = cue.Pass != Pass.None && cue.Sweep > 0;
            second = cue.Sweep2 > 0;
            if (cue.Pass != Pass.None) filter.Set(cue.Pass, moving ? Cut(part / rate) : cue.C0, cue.Q, rate);
            env.Start(cue.Env, part / rate, rate);
            if (cue.Over.Peak > 0) over.Start(cue.Over, part / rate, rate);
        }

        double Cut(double t)
        {
            var c = Cue;
            if (t < c.Sweep)
            {
                var u = (t + c.Early) / (c.Sweep + c.Early);
                return c.Even ? c.C0 + (c.C1 - c.C0) * u : c.C0 * Math.Pow(c.C1 / (double)c.C0, u);
            }
            if (!second) return c.C1;
            return t < c.Sweep2 ? c.C1 * Math.Pow(c.C2 / (double)c.C1, (t - c.Sweep) / (c.Sweep2 - c.Sweep)) : c.C2;
        }

        double Pitch(double t)
        {
            var c = Cue;
            var f = c.Slide <= 0 || t >= c.Slide ? c.F1 : c.F0 * Math.Pow(c.F1 / (double)c.F0, t / c.Slide);
            return c.Wobble == 0 ? f : f + c.Wobble * Math.Min(1, t / 0.28) * Math.Sin(2 * Math.PI * 5.6 * t);
        }

        /// <summary>响度改到原来的几倍：0.7 毫秒走完，听不出接缝</summary>
        public void Push(float to) => pushTo = to;

        /// <summary>这一块（now 起 Mixer.Block 格）加到 left、right 上；往回声里送的加到 wetL、wetR 上</summary>
        public void Run(long now, int rate, float[] x, float[] left, float[] right, float[] wetL, float[] wetR)
        {
            const int block = Mixer.Block;
            if (First >= now + block) return;
            int from = (int)Math.Max(0, First - now), to = (int)Math.Min(block, Last - now);
            if (to <= from)
            {
                Busy = false;
                return;
            }
            if (tape != null) to = Read(x, from, to);
            else Sing(x, from, to, now, rate);
            if (moving)
            {
                for (var i = from; i < to; i += Often)
                {
                    var t = (now + i - zero) / rate;
                    filter.Set(Cue.Pass, Cut(t), Cue.Q, rate);
                    if (t >= (second ? Cue.Sweep2 : Cue.Sweep))
                    {
                        moving = false;
                        filter.Run(x, i, to);
                        break;
                    }
                    filter.Run(x, i, Math.Min(to, i + Often));
                }
            }
            else if (Cue.Pass != Pass.None) filter.Run(x, from, to);
            env.Run(x, from, to);
            if (Cue.Over.Peak > 0) over.Run(x, from, to);
            if (push != pushTo || push != 1)
            {
                for (var i = from; i < to; i++)
                {
                    push += Math.Max(-0.03f, Math.Min(0.03f, pushTo - push));
                    x[i] *= push;
                }
            }
            float l = Cue.Left, r = Cue.Right, sl = l * Cue.Send, sr = r * Cue.Send;
            for (var i = from; i < to; i++)
            {
                left[i] += x[i] * l;
                right[i] += x[i] * r;
            }
            if (Cue.Send > 0 && wetL != null) for (var i = from; i < to; i++)
            {
                wetL[i] += x[i] * sl;
                wetR[i] += x[i] * sr;
            }
            if (now + to >= Last || to < block || env.Gone) Busy = false;
        }

        /// <summary>放素材。返回写到哪一格（素材放完了会提前停）</summary>
        int Read(float[] x, int from, int to)
        {
            var d = tape.Left;
            if (exact && !Cue.Loop)
            {
                var at = (int)spot;
                var n = Math.Min(to - from, end - at);
                if (n <= 0) return from;
                Array.Copy(d, at, x, from, n);
                spot += n;
                return from + n;
            }
            for (var i = from; i < to; i++)
            {
                if (spot >= end)
                {
                    if (!Cue.Loop) return i;
                    spot -= end;
                }
                var k = (int)spot;
                var u = (float)(spot - k);
                var next = k + 1 < end ? d[k + 1] : Cue.Loop ? d[0] : 0;
                x[i] = d[k] + (next - d[k]) * u;
                spot += step;
            }
            return to;
        }

        void Sing(float[] x, int from, int to, long now, int rate)
        {
            float[] more = null, less = null;
            float mix = 0;
            var by = 0.0;
            var still = Cue.Slide <= 0 && Cue.Wobble == 0;
            for (var i = from; i < to; i++)
            {
                if (i == from || (!still && (i - from) % Often == 0))
                {
                    var hz = Pitch((now + i - zero) / rate);
                    by = hz / rate;
                    if (wave != null) mix = wave.Pick(hz, rate, out more, out less);
                }
                if (wave == null) x[i] = (float)Math.Sin(2 * Math.PI * turn);
                else
                {
                    var p = turn * Wave.Size;
                    var k = (int)p;
                    var u = (float)(p - k);
                    var a = more[k] + (more[k + 1] - more[k]) * u;
                    var b = less[k] + (less[k + 1] - less[k]) * u;
                    x[i] = a + (b - a) * mix;
                }
                turn += by;
                if (turn >= 1) turn -= 1;
            }
        }
    }
}
