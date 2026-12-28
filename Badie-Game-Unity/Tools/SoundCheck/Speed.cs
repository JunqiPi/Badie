// 量速度：混一秒声音要算多久，打球时分不分配内存

using System;
using System.Diagnostics;
using Badie.Rules;
using Badie.Sound;

static class Speed
{
    public static void Run(Tape hits, Tape steps, Tape hall)
    {
        var clock = Stopwatch.StartNew();
        var desk = new Desk(48000, hits, steps, hall, 3, false);
        desk.Mixer.Offline = true;
        Console.WriteLine($"搭好混音器 {clock.Elapsed.TotalMilliseconds:F0} 毫秒");
        foreach (var id in new[] { "monkey", "trophy", "dino", "strut" })
        {
            clock.Restart();
            Tunes.Compose(id, 0.5, hits, steps, hall);
            Console.WriteLine($"合成一首 {id} {clock.Elapsed.TotalMilliseconds:F0} 毫秒");
        }
        var data = new float[512];
        foreach (var (name, busy) in new[] { ("没人打，只有底噪", 0), ("正常对打", 1), ("最忙：每秒 6 拍、30 步，观众和曲子一直响", 2) })
        {
            if (busy == 2)
            {
                desk.Score("dino", 0.45).Wait();
                desk.Dance("dino", 0.45, 1);
            }
            const int seconds = 30;
            double all = 0, worst = 0;
            long mainBytes = 0, soundBytes = 0;
            for (var warm = 0; warm < 2; warm++)
            {
                all = worst = 0;
                mainBytes = soundBytes = 0;
                for (var b = 0; b < seconds * 48000 / 256; b++)
                {
                    var before = GC.GetAllocatedBytesForCurrentThread();
                    var p = new Vec(b % 7 - 3, 2, 4);
                    if (busy > 0)
                    {
                        desk.Breath(0.8f, 0.005);
                        var gap = busy == 1 ? 150 : 31;
                        if (b % gap == 0) desk.Windup((Stroke)(b / gap % 12), 0.15f, p, b / gap % 2 == 0, 0.8f);
                        if (b % gap == 28) desk.Hit((Stroke)(b / gap % 12), p, b / gap % 2 == 0, 200, 0.8);
                        if (b % (busy == 1 ? 24 : 6) == 0) desk.Step(0.3 + b % 5 * 0.15, b % 3 * 0.2, p, b % 4 < 2, false);
                        if (b % 280 == 0) desk.Crowd(busy == 1 ? 0.4f : 1, true);
                        if (b % 280 == 0) desk.Bounce(p, 20);
                    }
                    var middle = GC.GetAllocatedBytesForCurrentThread();
                    var from = Stopwatch.GetTimestamp();
                    desk.Mixer.Render(data, 2);
                    var spent = (Stopwatch.GetTimestamp() - from) / (double)Stopwatch.Frequency;
                    all += spent;
                    worst = Math.Max(worst, spent);
                    mainBytes += middle - before;
                    soundBytes += GC.GetAllocatedBytesForCurrentThread() - middle;
                }
            }
            Console.WriteLine($"{name}：占实时的 {all / seconds * 100:F2}%，最慢的一次 {worst * 1000:F2} 毫秒（一次管 5.33 毫秒）；分配内存 主线程 {mainBytes} 字节、声音线程 {soundBytes} 字节");
        }
    }
}
