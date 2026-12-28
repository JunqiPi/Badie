// 压缩器：太响的地方按比例压下来。规范只写了大概，具体怎么收、怎么放照浏览器里真正跑的那一套，参数一样听起来就一样

using System;

namespace Badie.Sound
{
    public sealed class Press
    {
        const float Half = (float)(Math.PI / 2);
        /// <summary>声音晚 6 毫秒出去：先看到响的，再压，来得及</summary>
        public static int Ahead(int rate) => (int)(0.006 * rate);
        /// <summary>每 32 个采样点重新想一次该收还是该放</summary>
        const int Step = 32;

        readonly float line, k, bend, bendDb, bendTo, slope, post, attack, letGo;
        readonly float a, b, c, d, e;
        readonly float[] left, right;
        readonly int mask, ahead;
        int at;
        float average, gain = 1, most = -1;

        /// <summary>threshold、knee 是分贝，attack、release 是秒</summary>
        public Press(float threshold, float knee, float ratio, float attack, float release, int rate)
        {
            line = Ratio(threshold);
            slope = 1 / ratio;
            k = Bend(threshold + knee, slope);
            bendDb = threshold + knee;
            bend = Ratio(bendDb);
            bendTo = Db(Knee(bend, k));
            // 压完以后整体抬回来一点
            post = MathF.Pow(1 / Curve(1), 0.6f);
            this.attack = Math.Max(0.001f, attack) * rate;
            letGo = 0.0025f * rate;
            // 压得越多放得越快：四个点上的快慢，中间用一条四次曲线连起来
            float r = release * rate, y1 = r * 0.09f, y2 = r * 0.16f, y3 = r * 0.42f, y4 = r * 0.98f;
            a = 0.9999999999999998f * y1 + 1.8432219684323923e-16f * y2 - 1.9373394351676423e-16f * y3 + 8.824516011816245e-18f * y4;
            b = -1.5788320352845888f * y1 + 2.3305837032074286f * y2 - 0.9141194204840429f * y3 + 0.1623677525612032f * y4;
            c = 0.5334142869106424f * y1 - 1.272736789213631f * y2 + 0.9258856042207512f * y3 - 0.18656310191776226f * y4;
            d = 0.08783463138207234f * y1 - 0.1694162967925622f * y2 + 0.08588057951595272f * y3 - 0.00429891410546283f * y4;
            e = -0.042416883008123074f * y1 + 0.1115693827987602f * y2 - 0.09764676325265872f * y3 + 0.028494263462021576f * y4;
            ahead = Ahead(rate);
            var size = 1;
            while (size < ahead + 1) size *= 2;
            mask = size - 1;
            left = new float[size];
            right = new float[size];
        }

        static float Ratio(float db) => MathF.Pow(10, 0.05f * db);
        static float Db(float x) => 20 * MathF.Log10(x);
        float Knee(float x, float k) => x < line ? x : line + (1 - MathF.Exp(-k * (x - line))) / k;

        /// <summary>找一个 k，让拐弯结束的地方斜率正好是压缩比</summary>
        float Bend(float db, float want)
        {
            float x = Ratio(db), x2 = x * 1.001f, low = 0.1f, high = 10000, k = 5;
            for (var i = 0; i < 15; i++)
            {
                var m = x < line ? 1 : (Db(Knee(x2, k)) - Db(Knee(x, k))) / (Db(x2) - Db(x));
                if (m < want) high = k;
                else low = k;
                k = MathF.Sqrt(low * high);
            }
            return k;
        }

        float Curve(float x) => x < bend ? Knee(x, k) : Ratio(bendTo + slope * (Db(x) - bendDb));

        /// <summary>n 要是 32 的倍数</summary>
        public void Run(float[] l, float[] r, int n)
        {
            var idle = Ratio(2 / letGo) - 1;
            for (var from = 0; from < n; from += Step)
            {
                var want = MathF.Asin(average) / Half;
                float rate;
                var releasing = want > gain;
                var gap = want == 0 ? 1 : Db(gain / want);
                if (releasing)
                {
                    most = -1;
                    var x = 0.25f * (Math.Min(0, Math.Max(-12, gap)) + 12);
                    var x2 = x * x;
                    rate = Ratio(5 / (a + b * x + c * x2 + d * x2 * x + e * x2 * x2));
                }
                else
                {
                    if (most == -1 || most < gap) most = gap;
                    rate = 1 - MathF.Pow(0.25f / Math.Max(0.5f, most), 1 / attack);
                }
                for (var i = from; i < from + Step; i++)
                {
                    float inL = l[i], inR = r[i];
                    left[at] = inL;
                    right[at] = inR;
                    var loud = Math.Max(Math.Abs(inL), Math.Abs(inR));
                    // 没过线就是 1，不用算对数：大多数时候都走这边
                    var keep = loud <= line || loud <= 0.0001f ? 1 : Curve(loud) / loud;
                    if (keep > average)
                    {
                        var db = keep == 1 ? 0 : -Db(keep);
                        average = Math.Min(1, average + (keep - average) * (db <= 2 ? idle : Ratio(db / letGo) - 1));
                    }
                    else average = keep;
                    if (rate < 1) gain += (want - gain) * rate;
                    else gain = Math.Min(1, gain * rate);
                    var total = post * (gain == 1 ? 1 : MathF.Sin(Half * gain));
                    var past = (at - ahead) & mask;
                    l[i] = left[past] * total;
                    r[i] = right[past] * total;
                    at = (at + 1) & mask;
                }
            }
        }
    }
}
