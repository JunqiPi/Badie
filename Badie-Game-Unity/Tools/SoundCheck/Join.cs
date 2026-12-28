// 网页版没有、手机上才有的几件事：碰球那一下提前排好；手机不是 48000 的时候；要的长短不是 128 的倍数；两个线程同时跑

using System;
using System.Diagnostics;
using System.Threading;
using Badie.Rules;
using Badie.Sound;

static class Join
{
    public static bool Run(Tape hits, Tape steps, Tape hall) => Early(hits, steps, hall) & Smash(hits, steps, hall) & Beat(hits, steps, hall) & Rates(hits, steps, hall) & Chunks(hits, steps, hall) & Threads(hits, steps, hall);

    /// <summary>提前排好的杀球，Hit 来了按真的球速改响度：和现放的一样响</summary>
    static bool Smash(Tape hits, Tape steps, Tape hall)
    {
        var both = new Heard[2];
        for (var early = 0; early < 2; early++)
        {
            var desk = new Desk(48000, hits, steps, hall, 5, false);
            desk.Mixer.Offline = true;
            desk.Mixer.Bed = 0;
            var x = new[] { new float[128 * 700], new float[128 * 700] };
            var data = new float[256];
            for (var b = 0; b < 700; b++)
            {
                if (b == 10 && early == 1) desk.Windup(Stroke.Smash, 0.15f, new Vec(1, 2, 4), true, 0.95f);
                if (b == 10 && early == 0) desk.Windup(Stroke.Smash, 0.15f, new Vec(1, 2, 4), true);
                if (b == (early == 1 ? 70 : 66)) desk.Hit(Stroke.Smash, new Vec(1, 2, 4), true, 430, 0.95);
                desk.Mixer.Render(data, 2);
                for (var i = 0; i < 128; i++) (x[0][b * 128 + i], x[1][b * 128 + i]) = (data[i * 2], data[i * 2 + 1]);
            }
            both[early] = Ear.Hear(x, 0, 128 * 700);
        }
        var off = both[1].Loud - both[0].Loud;
        Console.WriteLine($"{(Math.Abs(off) < 0.5 ? "  " : "✗ ")}提前排好的杀球，按真的球速补一下响度：和现放的差 {off:F2} 分贝");
        return Math.Abs(off) < 0.5;
    }

    /// <summary>舞跟着的那个拍子准不准</summary>
    static bool Beat(Tape hits, Tape steps, Tape hall)
    {
        var desk = new Desk(48000, hits, steps, hall, 5, false);
        desk.Mixer.Offline = true;
        var before = desk.Beat(0) == null;
        desk.Score("monkey", 0.5).Wait();
        desk.Dance("monkey", 0.5, 1);
        var data = new float[48000 * 2];
        for (var i = 0; i < 9; i++) desk.Mixer.Render(data, 2);
        // 放了 9 秒，头 0.04 秒还没开始；一拍半秒，转过一圈（16 拍）
        var want = (9 - 0.04) / 0.5 % 16;
        var got = desk.Beat(0) ?? -1;
        desk.Hush();
        var ok = before && Math.Abs(got - want) < 0.001 && desk.Beat(0) == null;
        Console.WriteLine($"{(ok ? "  " : "✗ ")}音乐的拍子：该是 {want:F3}，读到 {got:F3}");
        return ok;
    }

    static float[][] Some(Tape hits, Tape steps, Tape hall, int rate, int chunk)
    {
        var desk = new Desk(rate, hits, steps, hall, 9, false);
        desk.Mixer.Offline = true;
        desk.Mixer.Bed = 0;
        desk.Hit(Stroke.Smash, new Vec(1, 2, 4), true, 300, 1);
        desk.Step(0.8, 0, new Vec(-1, 0, 4), true, false);
        var n = rate * 3 / 2;
        var x = new[] { new float[n], new float[n] };
        var data = new float[chunk * 2];
        for (var i = 0; i < n;)
        {
            desk.Mixer.Render(data, 2);
            for (var k = 0; k < chunk && i < n; k++, i++) (x[0][i], x[1][i]) = (data[k * 2], data[k * 2 + 1]);
        }
        return x;
    }

    static bool Rates(Tape hits, Tape steps, Tape hall)
    {
        var fine = true;
        var right = Ear.Hear(Some(hits, steps, hall, 48000, 128), 0, 72000);
        foreach (var rate in new[] { 44100, 24000, 96000 })
        {
            var a = Ear.Hear(Some(hits, steps, hall, rate, 128), 0, rate * 3 / 2, rate);
            double most = 0;
            // 24000 的放不下 10000 赫兹以上的
            for (var k = 0; k < a.Bands.Length; k++) if (right.Bands[k] > -80 && Ear.Middle(k) < Math.Min(17000, rate * 0.38)) most = Math.Max(most, Math.Abs(a.Bands[k] - right.Bands[k]));
            var ok = most <= 1 && Math.Abs(a.Onset - right.Onset) < 0.1;
            fine &= ok;
            Console.WriteLine($"{(ok ? "  " : "✗ ")}手机是 {rate} 时：音色最多差 {most:F2} 分贝，起声差 {a.Onset - right.Onset:F3} 毫秒");
        }
        return fine;
    }

    static bool Chunks(Tape hits, Tape steps, Tape hall)
    {
        var right = Some(hits, steps, hall, 48000, 128);
        var fine = true;
        foreach (var chunk in new[] { 256, 441, 1024, 60 })
        {
            var x = Some(hits, steps, hall, 48000, chunk);
            for (var i = 0; i < x[0].Length; i++) fine &= x[0][i] == right[0][i] && x[1][i] == right[1][i];
        }
        Console.WriteLine($"{(fine ? "  " : "✗ ")}一次要 60、256、441、1024 格，出来的一位不差");
        return fine;
    }

    /// <summary>真的开一个声音线程，主线程照 60 帧叫：时钟匀不匀，有没有丢话</summary>
    static bool Threads(Tape hits, Tape steps, Tape hall)
    {
        var desk = new Desk(48000, hits, steps, hall, 9, false);
        var stop = false;
        var calls = 0;
        var sound = new Thread(() =>
        {
            var data = new float[512];
            var clock = Stopwatch.StartNew();
            var random = new Random(1);
            // 每次该来的时刻前后晃一两毫秒，像真的那样
            for (var next = 0.0; !Volatile.Read(ref stop); next += 256 / 48000.0, calls++)
            {
                while (clock.Elapsed.TotalSeconds < next + random.NextDouble() * 0.002) Thread.SpinWait(50);
                desk.Mixer.Render(data, 2);
            }
        }) { Priority = ThreadPriority.AboveNormal };
        sound.Start();
        var wall = Stopwatch.StartNew();
        double off = 0, low = double.MaxValue, high = double.MinValue;
        for (var f = 0; f < 150; f++)
        {
            while (wall.Elapsed.TotalSeconds < f / 60.0) Thread.Sleep(1);
            if (f % 20 == 0) desk.Windup(Stroke.Clear, 0.15f, default, true, 0.8f);
            if (f % 20 == 9) desk.Hit(Stroke.Clear, default, true, 100, 0.8);
            desk.Step(0.5, 0, default, true, false);
            // 混音器的钟和墙上的钟之差，晃得越小，排的时刻越准
            off = desk.Mixer.Now / 48.0 - wall.Elapsed.TotalMilliseconds;
            if (f < 40) continue;
            low = Math.Min(low, off);
            high = Math.Max(high, off);
        }
        Volatile.Write(ref stop, true);
        sound.Join();
        // 电脑忙的时候会被别的程序挤一下，放宽到 3 毫秒
        var ok = high - low < 3;
        Console.WriteLine($"{(ok ? "  " : "✗ ")}两个线程一起跑 {calls} 次：排时刻的钟前后晃 {high - low:F2} 毫秒（声音线程一次管 5.33 毫秒）");
        return ok;
    }

    static bool Early(Tape hits, Tape steps, Tape hall)
    {
        var fine = true;
        // 声像正中、不进回声的话，出来的应该就是素材本身乘一个数。限幅器过线会动，挑个不过线的：网前
        for (var side = 0; side < 2; side++)
        {
            var mixer = new Desk(48000, hits, steps, new Tape(48000, new float[2048], new float[2048]), 5, false);
            mixer.Mixer.Offline = true;
            mixer.Mixer.Bed = 0;
            var x = new float[128 * 2 * 240];
            var data = new float[256];
            // 画面 60 帧：碰球落在两帧中间，Hit 晚 7 块（18 毫秒）才来
            var wait = 0.1437f;
            var struck = (int)Math.Round(40 * 128 + wait * 48000);
            for (var b = 0; b < 240; b++)
            {
                if (b == 40) mixer.Windup(Stroke.Net, wait, default, side == 0, 0.8f);
                if (b == struck / 128 + 7) mixer.Hit(Stroke.Net, default, side == 0, 90, 0.8);
                mixer.Mixer.Render(data, 2);
                Array.Copy(data, 0, x, b * 256, 256);
            }
            // 出来的声音里，碰球该在 struck 那一格：找是素材里的哪一声，逐点比
            double best = double.MaxValue;
            foreach (var (_, hit, end) in Clips.Hits[(int)Clip.Net])
            {
                int at = (int)Math.Round(hit * 48000), n = (int)((end - hit) * 48000) - 2, before = 2400;
                double ab = 0, bb = 0, off = 0, all = 0;
                for (var i = -before; i < n; i++)
                {
                    double a = x[(struck + i) * 2], c = hits.Left[at + i];
                    ab += a * c;
                    bb += c * c;
                }
                for (var i = -before; i < n; i++)
                {
                    double a = x[(struck + i) * 2], d = a - hits.Left[at + i] * ab / bb;
                    off += d * d;
                    all += a * a;
                }
                best = Math.Min(best, 10 * Math.Log10(off / all));
            }
            if (best > -60) fine = false;
            Console.WriteLine($"{(best > -60 ? "✗ " : "  ")}提前排好的一拍（{(side == 0 ? "近" : "远")}）：碰球那一格不差，从风声到收尾和素材原样相减剩 {best:F0} 分贝");
        }
        return fine;
    }
}
