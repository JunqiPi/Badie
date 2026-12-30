// 声音的对照测试：照 scenes.json 里的单子，用 C# 版离线渲染一遍，和网页版的比响度、起声、音色。
//
//   dotnet run -c Release -- 网页版的wav目录 [--out 目录] [--keep]    网页版的由 Tools/sound.mjs 渲染；--out 把 C# 版的也存下来听；--keep 更新 sample.json
//   dotnet run -c Release                                            没有网页版的 wav 时，比仓库里存的那份数（sample.json）
//
// 响度差不能过 0.5 分贝，起声差不能过 1 毫秒，每个三分之一倍频程差不能过 1 分贝（比最响的那一格低 45 分贝以上的听不见，不算；
// 一万六千赫兹以上人几乎听不到，换了线的击球声要变速，浏览器和我们插值的办法不一样，那几格放宽到 2 分贝）

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using Badie.Rules;
using Badie.Sound;

static class SoundCheck
{
    const int Block = Mixer.Block;
    static Tape hits, steps, hall;

    static int Main(string[] args)
    {
        Console.OutputEncoding = Encoding.UTF8;
        var list = args.ToList();
        var keep = list.Remove("--keep");
        string out_ = null;
        if (list.IndexOf("--out") is var o && o >= 0)
        {
            out_ = list[o + 1];
            list.RemoveRange(o, 2);
            Directory.CreateDirectory(out_);
        }
        var root = AppContext.BaseDirectory;
        while (!Directory.Exists(Path.Combine(root, "Assets/Game"))) root = Path.GetDirectoryName(root);
        Tape Load(string n) => Tape.Read(File.ReadAllBytes(Path.Combine(root, "Assets/Game/Resources/sound", n + ".bytes")));
        (hits, steps, hall) = (Load("hits"), Load("steps"), Load("hall"));

        var web = list.Count > 0 ? list[0] : null;
        var sample = web == null ? JsonDocument.Parse(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "sample.json"))).RootElement : default;
        var kept = new List<string>();
        using var scenes = JsonDocument.Parse(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "scenes.json")));
        double worstLoud = 0, worstOnset = 0, worstBand = 0;
        int count = 0, bad = 0;
        foreach (var scene in scenes.RootElement.EnumerateArray())
        {
            var name = scene.GetProperty("name").GetString();
            var mine = Render(scene);
            if (out_ != null) Ear.Write(Path.Combine(out_, name + ".wav"), mine);
            var theirs = web == null ? null : Ear.Read(Path.Combine(web, name + ".wav"));
            Console.WriteLine($"—— {name}");
            foreach (var (what, from, long_) in Cuts(scene))
            {
                var a = Ear.Hear(mine, from, long_);
                var id = $"{name}/{from / Block}";
                Heard b;
                if (theirs != null) b = Ear.Hear(theirs, from, long_);
                else
                {
                    var s = sample.GetProperty(id);
                    b = new Heard { Loud = s[0].GetDouble(), Onset = s[1].GetDouble(), Bands = s.EnumerateArray().Skip(2).Select(q => q.GetDouble()).ToArray() };
                }
                kept.Add($"\"{id}\": [{string.Join(", ", new[] { b.Loud, b.Onset }.Concat(b.Bands))}]");
                var top = b.Bands.Max();
                double most = 0;
                var over = false;
                var where = 0;
                for (var k = 0; k < b.Bands.Length; k++)
                {
                    if (b.Bands[k] < top - 45) continue;
                    over |= Math.Abs(a.Bands[k] - b.Bands[k]) > (Ear.Middle(k) > 16500 ? 2 : 1);
                    if (Math.Abs(a.Bands[k] - b.Bands[k]) <= Math.Abs(most)) continue;
                    most = a.Bands[k] - b.Bands[k];
                    where = k;
                }
                double loud = a.Loud - b.Loud, onset = a.Onset - b.Onset;
                var fine = Math.Abs(loud) <= 0.5 && Math.Abs(onset) <= 1 && !over;
                count++;
                if (!fine) bad++;
                worstLoud = Math.Max(worstLoud, Math.Abs(loud));
                worstOnset = Math.Max(worstOnset, Math.Abs(onset));
                worstBand = Math.Max(worstBand, Math.Abs(most));
                var rest = theirs == null ? "" : $"  相减剩 {Ear.Rest(mine, theirs, from, long_),6:F1}";
                Console.WriteLine($"{(fine ? "  " : "✗ ")}{what,-26} 响度 {b.Loud,6:F1} 差 {loud,5:F2}  起声 {b.Onset,7:F2} 差 {onset,6:F3}  音色最多差 {most,5:F2}（{Ear.Middle(where):F0} 赫兹）{rest}");
            }
        }
        Console.WriteLine($"{count} 段，过界 {bad} 段。最大差：响度 {worstLoud:F2} 分贝，起声 {worstOnset:F3} 毫秒，三分之一倍频程 {worstBand:F2} 分贝");
        if (keep) File.WriteAllText(Path.Combine(root, "Tools/SoundCheck/sample.json"), "{\n" + string.Join(",\n", kept) + "\n}\n");
        var ok = Join.Run(hits, steps, hall);
        // 音效按名字取：每个名字都要有，取到的要是自己那一条
        var wrong = Array.FindAll((Badie.Scene.Sfx[])Enum.GetValues(typeof(Badie.Scene.Sfx)), k => Desk.Named[(int)k].What != k || !(Desk.Named[(int)k].Cuts?.Length > 0));
        Console.WriteLine($"音效 {Desk.Named.Length} 声，放错或没有的 {wrong.Length} 声 {string.Join(" ", wrong)}");
        ok &= wrong.Length == 0;
        Speed.Run(hits, steps, hall);
        return bad == 0 && ok ? 0 : 1;
    }

    static float Num(JsonElement e, string key, double or = 0) => (float)(e.TryGetProperty(key, out var v) ? v.GetDouble() : or);
    static bool Yes(JsonElement e, string key) => e.TryGetProperty(key, out var v) && v.GetDouble() != 0;

    static Vec Spot(JsonElement e) => e.TryGetProperty("p", out var p) ? new Vec(p.GetProperty("x").GetDouble(), p.GetProperty("y").GetDouble(), p.GetProperty("z").GetDouble()) : default;

    static Stroke Named(JsonElement e)
    {
        var s = e.GetProperty("stroke").GetString();
        return (Stroke)Enum.Parse(typeof(Stroke), s.Replace("-", ""), true);
    }

    static void Fire(Desk desk, JsonElement e)
    {
        desk.Dice = new Dice((uint)Num(e, "seed", Num(e, "at") + 1));
        switch (e.GetProperty("do").GetString())
        {
            case "windup": desk.Windup(Named(e), Num(e, "wait") * Block / Ear.Rate, Spot(e), Yes(e, "mine")); break;
            case "hit": desk.Hit(Named(e), Spot(e), Yes(e, "mine"), Num(e, "kmh", 150), Num(e, "quality", 1)); break;
            case "whoosh": desk.Whoosh(); break;
            case "net": desk.Net(Yes(e, "tape"), Spot(e)); break;
            case "bounce": desk.Bounce(Spot(e), Num(e, "speed")); break;
            case "step": desk.Step(e.GetProperty("weight").GetDouble(), Num(e, "brake"), Spot(e), Yes(e, "mine"), Yes(e, "near")); break;
            case "crowd": desk.Crowd(Num(e, "amount"), Yes(e, "mine")); break;
            case "dip": desk.Dip(Num(e, "long")); break;
            case "dance":
                desk.Score(e.GetProperty("id").GetString(), e.GetProperty("beat").GetDouble()).Wait();
                desk.Dance(e.GetProperty("id").GetString(), e.GetProperty("beat").GetDouble(), Num(e, "loud", 1));
                break;
            case "hush": desk.Hush(); break;
            case "coins": desk.Coins(); break;
            case "tick": desk.Tick(Yes(e, "high")); break;
            case "breath": desk.Breath(Num(e, "tired"), 1 / 60.0); break;
            case "strings": desk.Strings(Num(e, "me", 1), Num(e, "foe", 1)); break;
            case "pluck": desk.Pluck(e.GetProperty("pitch").GetDouble(), e.GetProperty("long").GetDouble(), Num(e, "strength", 1)); break;
            case "zip": desk.Zip(e.GetProperty("pitch").GetDouble(), e.GetProperty("long").GetDouble()); break;
            case "mute": desk.Mute(Yes(e, "on")); break;
            default: throw new InvalidDataException(e.ToString());
        }
    }

    public static float[][] Render(JsonElement scene)
    {
        var desk = new Desk(Ear.Rate, hits, steps, hall, scene.GetProperty("seed").GetUInt32(), false);
        desk.Mixer.Offline = true;
        if (!Yes(scene, "bed")) desk.Mixer.Bed = 0;
        var blocks = scene.GetProperty("blocks").GetInt32();
        var x = new[] { new float[blocks * Block], new float[blocks * Block] };
        var data = new float[Block * 2];
        var events = scene.GetProperty("events").EnumerateArray().ToArray();
        for (int b = 0, next = 0; b < blocks; b++)
        {
            for (; next < events.Length && events[next].GetProperty("at").GetInt32() == b; next++) Fire(desk, events[next]);
            desk.Mixer.Render(data, 2);
            for (var i = 0; i < Block; i++)
            {
                x[0][b * Block + i] = data[i * 2];
                x[1][b * Block + i] = data[i * 2 + 1];
            }
        }
        return x;
    }

    /// <summary>怎么切开来比：一件事一段；一直有声音的（底噪、曲子、整段对打）一秒一段</summary>
    static IEnumerable<(string, int, int)> Cuts(JsonElement scene)
    {
        var blocks = scene.GetProperty("blocks").GetInt32();
        var events = scene.GetProperty("events").EnumerateArray().ToArray();
        if (Yes(scene, "bed") || events[0].GetProperty("at").GetInt32() == 0)
        {
            for (var b = 0; b + 375 <= blocks; b += 375) yield return ($"第 {b / 375 + 1} 秒", b * Block, 375 * Block);
            yield break;
        }
        for (var i = 0; i < events.Length;)
        {
            int at = events[i].GetProperty("at").GetInt32(), j = i + 1;
            while (j < events.Length && events[j].GetProperty("at").GetInt32() - at < 620) j++;
            var end = j < events.Length ? events[j].GetProperty("at").GetInt32() : blocks;
            var e = events[i];
            var what = e.GetProperty("do").GetString() + (e.TryGetProperty("stroke", out var s) ? " " + s.GetString() : "") + (Yes(e, "mine") ? " 近" : "");
            yield return (what, at * Block, (end - at) * Block);
            i = j;
        }
    }
}
