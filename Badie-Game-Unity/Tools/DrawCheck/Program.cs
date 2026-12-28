// 对照测试：读 draw.mjs 从浏览器画出来的图，让 C# 版照同样的参数画，逐像素比；再量速度和内存。
//
//   dotnet run -c Release -- 图的目录 [--plain 目录] [--out 目录]
//   dotnet run -c Release                 用仓库里的小样（sample/）
//
//   图的目录：draw.mjs --sharp 画的，边缘准，当标准。--plain：平常大小画的那一套，一起比，顺便量浏览器自己离标准多远
//   --out：把差得最多的几张并排存下来（浏览器 | C# | 差别 ×8）
//
// 比的是预乘以后的四个通道：几乎透明的地方，不预乘的颜色只剩一两位，比了没有意义。
// 过关：平均差 < 0.6、99.9% 的像素差 < 12（满分 255）；写的字、位置、字号、颜色必须一样。
// 平常大小那一套只要求平均差：浏览器的曲线边缘自己就差二三十（原因写在 draw.mjs 开头）

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using Badie.Draw;
using Badie.Rules;

/// <summary>不画，只记</summary>
sealed class Notes : ITextPainter
{
    public readonly List<TextCall> Calls = new List<TextCall>();
    public void Paint(Canvas canvas, in TextCall call) => Calls.Add(call);
}

sealed class Score
{
    public string Kind, Name;
    public double Mean, Inside;
    /// <summary>99.9% 的像素差不超过多少；最大差多少</summary>
    public int Most, Worst;
    public bool Good => Mean < 0.6 && Most < 12;
}

static class Program
{
    static int Main(string[] args)
    {
        Console.OutputEncoding = Encoding.UTF8;
        string After(string name) => Array.IndexOf(args, name) is var i && i >= 0 ? args[i + 1] : null;
        var keep = After("--out");
        var plain = After("--plain");
        var dir = args.Length > 0 && !args[0].StartsWith("--") ? args[0] : Path.Combine(AppContext.BaseDirectory, "sample");
        var scores = new List<Score>();
        var rough = new List<Score>();
        var self = new List<Score>();
        var words = 0;
        var wrong = 0;
        foreach (var list in Directory.GetFiles(dir, "list*.json"))
        {
            using var doc = JsonDocument.Parse(File.ReadAllText(list));
            foreach (var c in doc.RootElement.EnumerateArray())
            {
                var notes = new Notes();
                var canvas = Cases.Draw(c, notes);
                var want = Png.Read(Path.Combine(dir, c.GetProperty("name").GetString() + ".png"), out var w, out var h);
                if (canvas.Width != w || canvas.Height != h) throw new InvalidDataException($"{c.GetProperty("name")}：大小不一样，{w}×{h} 和 {canvas.Width}×{canvas.Height}");
                scores.Add(Compare(c, canvas.Pixels, want));
                if (plain != null)
                {
                    var usual = Png.Read(Path.Combine(plain, c.GetProperty("name").GetString() + ".png"), out _, out _);
                    rough.Add(Compare(c, canvas.Pixels, usual));
                    for (var i = 0; i < usual.Length; i += 4)
                        for (var k = 0; k < 3; k++) usual[i + k] = (byte)Mul(usual[i + k], usual[i + 3]);
                    self.Add(Compare(c, usual, want));
                }
                words += notes.Calls.Count;
                var said = Cases.Words(c, notes);
                if (said == null) continue;
                wrong++;
                Console.WriteLine($"字不一样：{c.GetProperty("name")}，{said}");
            }
        }
        Table("C# 和标准（放大画再缩回来的）", scores, (s) => s.Good);
        if (plain != null)
        {
            Table("C# 和平常大小的浏览器", rough, (s) => s.Mean < 0.6);
            Table("平常大小的浏览器和标准：它自己差多少", self, (s) => true);
        }
        Console.WriteLine($"写的字 {words} 处，不一样 {wrong} 张");
        if (keep != null) Keep(dir, keep, scores);
        var fine = scores.All((s) => s.Good) && rough.All((s) => s.Mean < 0.6) && wrong == 0;
        fine &= Blink.Run();
        Speed.Run();
        return fine ? 0 : 1;
    }

    static void Table(string title, List<Score> scores, Func<Score, bool> good)
    {
        Console.WriteLine($"———— {title}");
        foreach (var g in scores.GroupBy((s) => s.Kind))
        {
            var worst = g.OrderByDescending((s) => s.Most).ThenByDescending((s) => s.Mean).First();
            Console.WriteLine($"{(g.All(good) ? "过" : "不过")} {g.Key,-8} {g.Count(),3} 张  平均差 {g.Average((s) => s.Mean):0.000}（最多 {g.Max((s) => s.Mean):0.000}；只算画到的地方 {g.Max((s) => s.Inside):0.000}） 99.9% 以内 {g.Max((s) => s.Most)} 最大 {g.Max((s) => s.Worst)}  最差的是 {worst.Name}");
        }
    }

    static int Mul(int c, int a) => (c * a + 127) / 255;

    static Score Compare(JsonElement c, byte[] got, byte[] want)
    {
        var count = new int[256];
        long sum = 0;
        var inside = 0;
        for (var i = 0; i < want.Length; i += 4)
        {
            int a = want[i + 3], most = Math.Abs(a - got[i + 3]);
            var all = most;
            for (var k = 0; k < 3; k++)
            {
                var d = Math.Abs(Mul(want[i + k], a) - got[i + k]);
                all += d;
                most = Math.Max(most, d);
            }
            sum += all;
            count[most]++;
            if (a != 0 || got[i + 3] != 0) inside++;
        }
        var n = want.Length / 4;
        var s = new Score { Kind = c.GetProperty("kind").GetString(), Name = c.GetProperty("name").GetString(), Mean = sum / 4.0 / n, Inside = sum / 4.0 / Math.Max(1, inside) };
        // 从最差的往回数，数到千分之一
        var left = n / 1000;
        for (var i = 255; i >= 0; i--)
        {
            if (count[i] > 0 && s.Worst == 0) s.Worst = i;
            left -= count[i];
            if (left >= 0) continue;
            s.Most = i;
            break;
        }
        return s;
    }

    static void Keep(string dir, string to, List<Score> scores)
    {
        Directory.CreateDirectory(to);
        var cases = Directory.GetFiles(dir, "list*.json").SelectMany((f) => JsonDocument.Parse(File.ReadAllText(f)).RootElement.EnumerateArray()).ToDictionary((c) => c.GetProperty("name").GetString());
        var picked = scores.OrderByDescending((s) => s.Most).ThenByDescending((s) => s.Mean).Take(3).Concat(scores.GroupBy((s) => s.Kind).Select((g) => g.OrderByDescending((s) => s.Most).First())).Distinct();
        foreach (var s in picked)
        {
            var canvas = Cases.Draw(cases[s.Name], new Notes());
            var want = Png.Read(Path.Combine(dir, s.Name + ".png"), out var w, out var h);
            var wide = new byte[w * 3 * h * 4];
            for (var y = 0; y < h; y++)
                for (var x = 0; x < w; x++)
                {
                    int i = (y * w + x) * 4, a = want[i + 3];
                    for (var k = 0; k < 4; k++)
                    {
                        // 垫一层浅灰，白色的也看得见
                        int one = k == 3 ? 255 : Mul(want[i + k], a) + Mul(200, 255 - a), two = k == 3 ? 255 : canvas.Pixels[i + k] + Mul(200, 255 - canvas.Pixels[i + 3]);
                        wide[(y * w * 3 + x) * 4 + k] = (byte)one;
                        wide[(y * w * 3 + x + w) * 4 + k] = (byte)two;
                        wide[(y * w * 3 + x + w * 2) * 4 + k] = (byte)(k == 3 ? 255 : Math.Min(255, Math.Abs(one - two) * 8));
                    }
                }
            Png.Write(Path.Combine(to, s.Name + ".png"), wide, w * 3, h);
        }
        Console.WriteLine($"并排图在 {to}");
    }
}

static class Cases
{
    static string Str(JsonElement e, string k) => e.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;

    public static Look LookOf(JsonElement e)
    {
        var look = new Look { Skin = Str(e, "skin"), Hair = Str(e, "hair"), Eye = Str(e, "eye") };
        var f = e.GetProperty("face");
        if (f.ValueKind == JsonValueKind.Object) look.Face = new Drawn { Eyes = Str(f, "eyes"), Brows = Str(f, "brows"), Mouth = Str(f, "mouth"), Extra = Str(f, "extra") };
        return look;
    }

    static T Of<T>(JsonElement c, string key) where T : struct => (T)Enum.Parse(typeof(T), c.GetProperty(key).GetString(), true);

    public static Canvas Draw(JsonElement c, ITextPainter text)
    {
        switch (c.GetProperty("kind").GetString())
        {
            case "face":
            {
                var spot = c.GetProperty("spot");
                var f = new Face(LookOf(c.GetProperty("look")), spot.GetProperty("eye")[0].GetDouble(), spot.GetProperty("eye")[1].GetDouble(), spot.GetProperty("mouth")[1].GetDouble());
                f.Draw(Of<Mood>(c, "mood"), c.GetProperty("open").GetDouble(), c.GetProperty("gaze").GetDouble());
                return f.Canvas;
            }
            case "canvas": return Odd();
            case "word": return Sheets.FloorWord(text);
            case "net": return Sheets.NetMesh();
            case "strings": return Sheets.Strings();
            case "folds": return Folds.Cloth();
            case "lines": return Folds.Collar();
            case "spot": return Sprites.Spot();
            case "beam": return Sprites.Beam();
            case "plate":
            {
                var p = new Plate(text);
                p.Draw(c.GetProperty("text")[0].GetString(), c.GetProperty("text")[1].GetString());
                return p.Canvas;
            }
            case "board":
            {
                var strip = Board.Strips[c.GetProperty("index").GetInt32()];
                var b = new Board(strip, text);
                b.Draw(strip.Type ?? Str(c, "accent"));
                if (Str(c, "then") == null) return b.Canvas;
                ((Notes)text).Calls.Clear();
                b.Draw(Str(c, "then"));
                return b.Canvas;
            }
            case "banner":
            {
                var b = new Banner(text);
                b.Draw(Str(c, "text"), Str(c, "fill"));
                return b.Canvas;
            }
            case "pennant": return Sheets.Pennant(c.GetProperty("index").GetInt32(), c.GetProperty("level").GetInt32(), Str(c, "city"), text);
            case "screen":
            {
                var s = c.GetProperty("show");
                var b = new Scoreboard(text);
                b.Draw(s[0].GetString(), s[1].GetString(), s[2].GetString(), s[3].ValueKind == JsonValueKind.Null ? -1 : s[3].GetInt32(), s[4].GetInt32(), s[5].GetString(), s[6].GetInt32());
                return b.Canvas;
            }
            case "burst": return Sprites.Burst(Of<Pop>(c, "pop"));
            case "ring": return Sprites.Ring(Of<RingKind>(c, "ring"));
            case "marker": return Sprites.Marker(c.GetProperty("cross").GetBoolean());
            default: throw new InvalidDataException(c.ToString());
        }
    }

    /// <summary>贴图用不全的功能，和 draw.mjs 里的 canvas 那张一行对一行</summary>
    static Canvas Odd()
    {
        var c = new Canvas(512, 512);
        void Zig(double x, double y)
        {
            c.BeginPath();
            c.MoveTo(x, y);
            c.LineTo(x + 40, y + 50);
            c.LineTo(x + 60, y);
            c.LineTo(x + 110, y + 20);
        }
        for (var i = 0; i < 3; i++)
        {
            c.LineJoin = new[] { Join.Miter, Join.Round, Join.Bevel }[i];
            c.LineCap = new[] { Cap.Butt, Cap.Round, Cap.Square }[i];
            c.LineWidth = 13;
            c.StrokeStyle = new Rgba(40, 90, 200, 0.6);
            Zig(20 + i * 160, 20);
            c.Stroke();
            c.LineWidth = 5;
            c.StrokeStyle = "#17140f";
            Zig(20 + i * 160, 90);
            c.ClosePath();
            c.Stroke();
        }
        c.Save();
        c.Translate(120, 230);
        c.Rotate(0.4);
        c.Scale(2.2, 0.7);
        c.LineWidth = 9;
        c.StrokeStyle = "#d22f35";
        c.BeginPath();
        c.Arc(0, 0, 34, 0.5, 5);
        c.Stroke();
        c.FillStyle = new Rgba(212, 243, 63, 0.7);
        c.BeginPath();
        c.MoveTo(-20, -10);
        c.BezierCurveTo(30, -60, -40, 60, 25, 12);
        c.Fill();
        c.Stroke();
        c.Restore();
        c.Save();
        c.BeginPath();
        c.Arc(370, 250, 80, 0, 7);
        c.Clip();
        c.Rotate(0.2);
        c.BeginPath();
        c.Rect(340, 100, 130, 110);
        c.Clip();
        c.FillStyle = new Gradient().Linear(340, 100, 470, 210).Stop(0, new Rgba(255, 0, 0)).Stop(0.3, new Rgba(0, 255, 0, 0.2)).Stop(1, new Rgba(0, 0, 255, 0.9));
        c.FillRect(300, 80, 200, 200);
        c.CompositeOperation = Blend.Lighter;
        c.GlobalAlpha = 0.5;
        c.FillStyle = "#808020";
        c.FillRect(380, 100, 40.5, 200);
        c.Restore();
        c.CompositeOperation = Blend.DestinationOver;
        c.FillStyle = new Rgba(200, 190, 255, 0.5);
        c.BeginPath();
        c.RoundRect(250.3, 170.6, 230, 170, 10, 40, 0, 200);
        c.Fill();
        c.CompositeOperation = Blend.SourceOver;
        c.FillStyle = new Rgba(23, 20, 15, 0.8);
        c.BeginPath();
        for (var i = 0; i < 5; i++) c.LineTo(100 + 90 * Math.Sin(i * Math.PI * 0.8), 420 - 90 * Math.Cos(i * Math.PI * 0.8));
        c.Fill();
        c.FillStyle = new Gradient().Radial(400, 440, 20, 90).Stop(0, "#ffe36e").Stop(1, new Rgba(255, 125, 107, 0.3));
        c.BeginPath();
        c.MoveTo(-60, 380);
        c.QuadraticCurveTo(300, 300, 600, 470);
        c.LineTo(500, 600);
        c.LineTo(-40, 700);
        c.ClosePath();
        c.Fill();
        c.ClearRect(300.5, 400.25, 60, 40.5);
        return c;
    }

    /// <summary>写的字和网页那边一样不一样；一样是 null</summary>
    public static string Words(JsonElement c, Notes notes)
    {
        var want = c.GetProperty("texts");
        if (want.GetArrayLength() != notes.Calls.Count) return $"应该 {want.GetArrayLength()} 处，写了 {notes.Calls.Count} 处";
        for (var i = 0; i < notes.Calls.Count; i++)
        {
            var w = want[i];
            var g = notes.Calls[i];
            if (w.GetProperty("text").GetString() != g.Text) return $"“{w.GetProperty("text")}”写成了“{g.Text}”";
            var m = w.GetProperty("matrix");
            var ink = Rgba.Hex(w.GetProperty("fill").GetString());
            // 浏览器把字号写回字符串时只留六位有效数字
            var near = new (string what, double a, double b, double most)[]
            {
                ("x", w.GetProperty("x").GetDouble(), g.X, 1e-6), ("y", w.GetProperty("y").GetDouble(), g.Y, 1e-6),
                ("最宽", w.GetProperty("max").ValueKind == JsonValueKind.Null ? 1e9 : w.GetProperty("max").GetDouble(), Math.Min(1e9, g.MaxWidth), 1e-6),
                ("字号", w.GetProperty("px").GetDouble(), g.Size, 1e-3), ("粗细", w.GetProperty("weight").GetInt32(), g.Weight, 0), ("字距", w.GetProperty("spacing").GetDouble(), g.Spacing, 0),
                ("红", ink.R, g.Color.R, 0), ("绿", ink.G, g.Color.G, 0), ("蓝", ink.B, g.Color.B, 0), ("透明度", 1, g.Color.A, 1e-9),
                ("a", m[0].GetDouble(), g.A, 1e-6), ("b", m[1].GetDouble(), g.B, 1e-6), ("c", m[2].GetDouble(), g.C, 1e-6), ("d", m[3].GetDouble(), g.D, 1e-6), ("e", m[4].GetDouble(), g.E, 1e-6), ("f", m[5].GetDouble(), g.F, 1e-6),
            };
            foreach (var (what, a, b, most) in near)
                if (Math.Abs(a - b) > most) return $"“{g.Text}”的{what}应该是 {a}，写成了 {b}";
            if (w.GetProperty("align").GetString() != g.Align.ToString().ToLowerInvariant() || w.GetProperty("baseline").GetString() != "middle") return $"“{g.Text}”的对齐不一样";
        }
        return null;
    }
}

static class Faces
{
    public static Look Any(Random r)
    {
        var look = new Look { Skin = "#e6b48c", Hair = "#4a3021" };
        if (r.Next(5) == 0) return look;
        var f = FeaturesRules.Shuffle(r.NextDouble);
        return FeaturesRules.WithFace(look, f);
    }

    public static Face New(Look look, int size, bool upward = false) => new Face(look, 0.0351, 1.6634, 1.5865, size, upward);
}

/// <summary>眨眼、转眼珠时只重画眼睛那一条：结果必须和整张重画一个像素不差。倒着存的也一样</summary>
static class Blink
{
    public static bool Run()
    {
        var r = new Random(5);
        int tries = 0, bad = 0;
        // 每种眼睛 × 每种表情 × 睁眼 7 档 × 看的方向 9 档，别的五官随便配。用 512 的，快一点
        const int size = 512;
        var flat = new byte[size * size * 4];
        foreach (var eyes in FeaturesRules.Eyes)
            for (var mood = Mood.Calm; mood <= Mood.Tired; mood++)
            {
                var look = Faces.Any(r);
                var kind = look.Face ?? new Drawn { Brows = "plain", Mouth = "plain", Extra = "none" };
                kind.Eyes = eyes;
                look.Face = kind;
                Face part = Faces.New(look, size), all = Faces.New(look, size, true);
                part.Draw(mood, 1, 0);
                for (var i = 0; i < 63; i++)
                {
                    double open = i % 7 / 6.0, gaze = i % 9 / 4.0 - 1;
                    if (!part.Draw(mood, open, gaze)) continue;
                    // 先换个表情，逼它整张重画
                    all.Draw(mood == Mood.Calm ? Mood.Happy : Mood.Calm, 1, 0);
                    all.Draw(mood, open, gaze);
                    all.Canvas.CopyTo(flat, false, false);
                    tries++;
                    if (!part.Canvas.Pixels.AsSpan().SequenceEqual(flat)) bad++;
                }
            }
        Console.WriteLine($"{(bad == 0 ? "过" : "不过")} 只重画眼睛：{tries} 次，和整张重画不一样的 {bad} 次");
        return bad == 0;
    }
}

static class Speed
{
    public static void Run()
    {
        foreach (var size in new[] { 1024, 512 })
        {
            var r = new Random(3);
            var faces = Enumerable.Range(0, 40).Select((_) => (f: Faces.New(Faces.Any(r), size), mood: (Mood)r.Next(5))).ToArray();
            // 先跑热：编译好、缓冲长到够大
            for (var k = 0; k < 40; k++)
                foreach (var (f, mood) in faces) Whole(f, mood, k);
            var clock = Stopwatch.StartNew();
            var before = GC.GetAllocatedBytesForCurrentThread();
            var n = 0;
            var worst = 0.0;
            for (var k = 0; k < 20; k++)
                foreach (var (f, mood) in faces)
                {
                    var at = clock.Elapsed.TotalMilliseconds;
                    Whole(f, mood, k);
                    worst = Math.Max(worst, clock.Elapsed.TotalMilliseconds - at);
                    n++;
                }
            var whole = clock.Elapsed.TotalMilliseconds / n;
            var trash = GC.GetAllocatedBytesForCurrentThread() - before;
            foreach (var (f, mood) in faces) f.Draw(mood, 1, 0);
            before = GC.GetAllocatedBytesForCurrentThread();
            clock.Restart();
            n = 0;
            for (var k = 0; k < 40; k++)
                foreach (var (f, mood) in faces)
                    if (f.Draw(mood, k % 2 == 0 ? 0 : 1, k % 3 - 1)) n++;
            var blink = clock.Elapsed.TotalMilliseconds / n;
            var more = GC.GetAllocatedBytesForCurrentThread() - before;
            Console.WriteLine($"{size} 的脸：整张重画平均 {whole:0.00} 毫秒（最慢 {worst:0.00}），分配 {trash} 字节；只重画眼睛 {blink:0.00} 毫秒，分配 {more} 字节");
        }
        foreach (var (name, make) in new (string, Func<Canvas>)[] { ("衣服褶", () => Folds.Cloth()), ("拍线", () => Sheets.Strings()), ("杀球爆花", () => Sprites.Burst(Pop.Smash)) })
        {
            make();
            var clock = Stopwatch.StartNew();
            for (var i = 0; i < 5; i++) make();
            Console.WriteLine($"{name}：{clock.Elapsed.TotalMilliseconds / 5:0.0} 毫秒（开场一次）");
        }
        var board = new Scoreboard(null);
        for (var i = 0; i < 40; i++) board.Draw("Tokyo", "A", "B", i % 30, 3, "#d4f33f", 1);
        var watch = Stopwatch.StartNew();
        var was = GC.GetAllocatedBytesForCurrentThread();
        for (var i = 0; i < 100; i++) board.Draw("Tokyo", "A", "B", i % 30, 4, "#d4f33f", 1);
        Console.WriteLine($"大屏幕：{watch.Elapsed.TotalMilliseconds / 100:0.00} 毫秒，分配 {GC.GetAllocatedBytesForCurrentThread() - was} 字节");
    }

    /// <summary>换一下发色，逼它整张重画</summary>
    static void Whole(Face f, Mood mood, int k)
    {
        f.Look.Hair = k % 2 == 0 ? "#4a3021" : "#1c1512";
        f.Draw(mood, 1, k % 3 - 1);
    }
}
