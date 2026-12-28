// 球馆的回声：把球馆里拍一下手录到的那一秒多（hall）叠到每个声音上。
// 分两层算：开头用小块，一点不晚；后面用大块，提前一点算好、摊到几次里做，不会突然忙一下

using System;

namespace Badie.Sound
{
    /// <summary>傅里叶变换，长度要是 2 的几次方。Inverse 不除以长度</summary>
    public sealed class Fft
    {
        readonly int size;
        readonly float[] cos, sin;
        readonly int[] flip;

        public Fft(int size)
        {
            this.size = size;
            cos = new float[size / 2];
            sin = new float[size / 2];
            flip = new int[size];
            for (var i = 0; i < size / 2; i++)
            {
                cos[i] = (float)Math.Cos(2 * Math.PI * i / size);
                sin[i] = (float)-Math.Sin(2 * Math.PI * i / size);
            }
            for (int i = 1, j = 0; i < size; i++)
            {
                var bit = size >> 1;
                for (; (j & bit) != 0; bit >>= 1) j ^= bit;
                j |= bit;
                flip[i] = j;
            }
        }

        /// <summary>实部、虚部对调着算就是反着变换</summary>
        public void Inverse(float[] re, float[] im) => Forward(im, re);

        public void Forward(float[] re, float[] im)
        {
            for (var i = 0; i < size; i++)
            {
                var j = flip[i];
                if (j <= i) continue;
                (re[i], re[j]) = (re[j], re[i]);
                (im[i], im[j]) = (im[j], im[i]);
            }
            // 头两层的系数只有 1 和 −i，合起来一次做完
            for (var i = 0; i < size; i += 4)
            {
                float ar = re[i] + re[i + 1], ai = im[i] + im[i + 1], br = re[i] - re[i + 1], bi = im[i] - im[i + 1];
                float cr = re[i + 2] + re[i + 3], ci = im[i + 2] + im[i + 3], dr = im[i + 2] - im[i + 3], di = re[i + 3] - re[i + 2];
                re[i] = ar + cr;
                im[i] = ai + ci;
                re[i + 1] = br + dr;
                im[i + 1] = bi + di;
                re[i + 2] = ar - cr;
                im[i + 2] = ai - ci;
                re[i + 3] = br - dr;
                im[i + 3] = bi - di;
            }
            for (int half = 4, stride = size / 8; half < size; half *= 2, stride /= 2)
            {
                for (var at = 0; at < size; at += half * 2)
                {
                    for (int k = at, w = 0; k < at + half; k++, w += stride)
                    {
                        float c = cos[w], s = sin[w], xr = re[k + half], xi = im[k + half];
                        float tr = xr * c - xi * s, ti = xr * s + xi * c;
                        re[k + half] = re[k] - tr;
                        im[k + half] = im[k] - ti;
                        re[k] += tr;
                        im[k] += ti;
                    }
                }
            }
        }
    }

    /// <summary>一层：把回声切成一样长的块，每来一块声音做一次变换、和每一块相乘、加起来</summary>
    sealed class Layer
    {
        public readonly int Block;
        readonly int parts, bins;
        readonly Fft fft;
        /// <summary>每一块回声、最近每一块声音的频谱：左实、左虚、右实、右虚</summary>
        readonly float[][][] echo, heard;
        readonly float[][] sum = new float[4][];
        readonly float[] lastL, lastR, re, im;
        int head;

        public Layer(float[] left, float[] right, int from, int to, int block, float gain)
        {
            Block = block;
            bins = block + 1;
            parts = Math.Max(0, (to - from + block - 1) / block);
            fft = new Fft(block * 2);
            lastL = new float[block];
            lastR = new float[block];
            re = new float[block * 2];
            im = new float[block * 2];
            echo = new float[parts][][];
            heard = new float[parts][][];
            for (var c = 0; c < 4; c++) sum[c] = new float[bins];
            for (var p = 0; p < parts; p++)
            {
                heard[p] = Four();
                echo[p] = Four();
                Array.Clear(re, 0, re.Length);
                Array.Clear(im, 0, im.Length);
                for (var i = 0; i < block && from + p * block + i < to; i++)
                {
                    // 反变换少除的那一下，提前除在这里
                    re[i] = left[from + p * block + i] * gain / (block * 2);
                    im[i] = right[from + p * block + i] * gain / (block * 2);
                }
                fft.Forward(re, im);
                Split(echo[p]);
            }
        }

        float[][] Four() => new[] { new float[bins], new float[bins], new float[bins], new float[bins] };

        /// <summary>左右两边是合成一次变换的（左当实部、右当虚部），在这里拆开</summary>
        void Split(float[][] into)
        {
            float[] lr = into[0], li = into[1], rr = into[2], ri = into[3];
            var mask = Block * 2 - 1;
            for (var k = 0; k < bins; k++)
            {
                var j = (Block * 2 - k) & mask;
                float ar = re[k], ai = im[k], br = re[j], bi = im[j];
                lr[k] = (ar + br) * 0.5f;
                li[k] = (ai - bi) * 0.5f;
                rr[k] = (ai + bi) * 0.5f;
                ri[k] = (br - ar) * 0.5f;
            }
        }

        /// <summary>进来一块</summary>
        public void Hear(float[] left, float[] right, int at)
        {
            if (parts == 0) return;
            Array.Copy(lastL, re, Block);
            Array.Copy(lastR, im, Block);
            Array.Copy(left, at, re, Block, Block);
            Array.Copy(right, at, im, Block, Block);
            Array.Copy(left, at, lastL, 0, Block);
            Array.Copy(right, at, lastR, 0, Block);
            fft.Forward(re, im);
            head = (head + parts - 1) % parts;
            Split(heard[head]);
            for (var c = 0; c < 4; c++) Array.Clear(sum[c], 0, bins);
        }

        /// <summary>做第 step 份乘法，一共分 of 份</summary>
        public void Work(int step, int of)
        {
            for (int p = parts * step / of, end = parts * (step + 1) / of; p < end; p++)
            {
                var x = heard[(head + p) % parts];
                var h = echo[p];
                Add(sum[0], sum[1], x[0], x[1], h[0], h[1]);
                Add(sum[2], sum[3], x[2], x[3], h[2], h[3]);
            }
        }

        static void Add(float[] yr, float[] yi, float[] xr, float[] xi, float[] hr, float[] hi)
        {
            var n = yr.Length;
            if (yi.Length < n || xr.Length < n || xi.Length < n || hr.Length < n || hi.Length < n) return;
            for (var k = 0; k < n; k++)
            {
                float a = xr[k], b = xi[k], c = hr[k], d = hi[k];
                yr[k] += a * c - b * d;
                yi[k] += a * d + b * c;
            }
        }

        /// <summary>变回声音，加到 left、right 上</summary>
        public void Give(float[] left, float[] right, bool add)
        {
            if (parts == 0) return;
            float[] lr = sum[0], li = sum[1], rr = sum[2], ri = sum[3];
            for (var k = 0; k < bins; k++)
            {
                re[k] = lr[k] - ri[k];
                im[k] = li[k] + rr[k];
                if (k == 0 || k == Block) continue;
                re[Block * 2 - k] = lr[k] + ri[k];
                im[Block * 2 - k] = rr[k] - li[k];
            }
            fft.Inverse(re, im);
            for (var i = 0; i < Block; i++)
            {
                left[i] = re[Block + i] + (add ? left[i] : 0);
                right[i] = im[Block + i] + (add ? right[i] : 0);
            }
        }
    }

    public sealed class Hall
    {
        const int Small = Mixer.Block, Times = 8, Big = Small * Times;
        readonly Layer near, far;
        readonly float[] bigL = new float[Big], bigR = new float[Big], outL = new float[Big], outR = new float[Big];
        readonly int tail;
        int step, quiet = int.MaxValue / 2;

        /// <summary>gain：整个回声放大多少</summary>
        public Hall(Tape echo, float gain)
        {
            var n = echo.Length;
            near = new Layer(echo.Left, echo.Right, 0, Math.Min(n, Big * 2), Small, gain);
            far = new Layer(echo.Left, echo.Right, Math.Min(n, Big * 2), n, Big, gain);
            tail = n + Big * 3;
        }

        /// <summary>规范里“归一化”那一档的系数：按回声的平均响度调。庆祝的曲子用这一档</summary>
        public static float Normal(Tape echo)
        {
            double power = 0;
            foreach (var x in echo.Left) power += x * (double)x;
            foreach (var x in echo.Right) power += x * (double)x;
            power = Math.Sqrt(power / (2.0 * echo.Length));
            if (double.IsNaN(power) || double.IsInfinity(power) || power < 0.000125) power = 0.000125;
            return (float)(1 / power * 0.00125 * 44100 / echo.Rate);
        }

        /// <summary>一次一小块：left、right 进来是干的，出去是回声。没有声音、余音也过了，就不算，直接返回 false</summary>
        public bool Run(float[] left, float[] right)
        {
            var silent = true;
            for (var i = 0; i < Small && silent; i++) silent = left[i] == 0 && right[i] == 0;
            quiet = silent ? Math.Min(quiet + Small, int.MaxValue / 2) : 0;
            // 停在一整圈的头上，下次接着算不会错位
            if (quiet > tail && step == 0) return false;

            // 大块：上一轮收齐的那一大块，摊到这一轮的八次里算，下一轮放出来
            Array.Copy(left, 0, bigL, step * Small, Small);
            Array.Copy(right, 0, bigR, step * Small, Small);
            near.Hear(left, right, 0);
            near.Work(0, 1);
            near.Give(left, right, false);
            for (int i = 0, at = step * Small; i < Small; i++)
            {
                left[i] += outL[at + i];
                right[i] += outR[at + i];
            }
            far.Work(step, Times);
            if (++step < Times) return true;
            step = 0;
            far.Give(outL, outR, false);
            far.Hear(bigL, bigR, 0);
            return true;
        }
    }
}
