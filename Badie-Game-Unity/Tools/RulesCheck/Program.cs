// 对照测试：读 golden.ts 从网页版跑出来的数据，让 C# 版照样再打一遍，逐项比。
//
//   dotnet run -c Release -- 数据文件.jsonl      比对，再量速度和内存
//   dotnet run -c Release                        用仓库里的小样（sample.jsonl）
//
// 文字、是非、整数必须一样；小数差不能过 1e-9。每一分结束还比指纹：指纹一样，说明每一帧的全部状态一位不差

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using Badie.Rules;

static class Program
{
    static int Main(string[] args)
    {
        Console.OutputEncoding = Encoding.UTF8;
        // 网页版在 node 里跑的是原来那套画风
        Badie.Rules.Style.Pop = false;
        var file = args.Length > 0 ? args[0] : Path.Combine(AppContext.BaseDirectory, "sample.jsonl");
        var units = new Tally("单个函数");
        var line = new Tally("传话筒");
        var games = new List<Replay>();
        uint[] states = null, beats = null;
        var learned = false;
        foreach (var text in File.ReadLines(file))
        {
            using var doc = JsonDocument.Parse(text);
            var root = doc.RootElement;
            var kind = root.GetProperty("kind").GetString();
            if (kind == "units") Units.Run(root.GetProperty("cases"), units);
            else if (kind == "self")
            {
                states = root.GetProperty("states").EnumerateArray().Select((x) => x.GetUInt32()).ToArray();
                beats = root.GetProperty("beats").EnumerateArray().Select((x) => x.GetUInt32()).ToArray();
            }
            else if (kind == "learn") learned = Learn.Run(root.GetProperty("runs"));
            else if (kind == "drills") learned &= Drills.Run(root.GetProperty("runs"));
            else if (kind == "line") Lines.Run(root.GetProperty("steps"), line);
            else games.Add(new Replay(root));
        }
        units.Report();
        line.Report();
        var bad = games.Where((g) => g.Tally.Bad > 0).ToList();
        var all = new Tally("比赛");
        foreach (var g in games) all.Merge(g.Tally);
        Console.WriteLine($"比赛 {games.Count} 场（联机 {games.Count((g) => g.Id.StartsWith("net"))} 边），{games.Sum((g) => g.Beats)} 拍，{games.Sum((g) => g.Points)} 分，{games.Sum((g) => (long)g.Frames)} 帧");
        all.Report();
        Console.WriteLine($"  逐拍一致 {games.Count - bad.Count} 场；指纹一位不差 {games.Count((g) => g.Exact)} 场");
        foreach (var g in bad.Take(10)) Console.WriteLine($"  不一致：{g.Id}，{g.Tally.First}");
        var checks = SelfCheck.States.SequenceEqual(states) && SelfCheck.Beats.SequenceEqual(beats);
        if (!checks) Console.WriteLine($"SelfCheck.cs 里的数要换成：States {string.Join(", ", states.Select((x) => x + "u"))}；Beats {string.Join(", ", beats.Select((x) => x + "u"))}");
        Console.WriteLine($"真机自检在这台电脑上：{SelfCheck.Run()}");
        checks &= SelfCheck.Run() == SelfCheck.Result.Same;
        var self = SelfPlay.Run();
        Speed.Run();
        return units.Bad + line.Bad + all.Bad == 0 && checks && self && learned ? 0 : 1;
    }
}

/// <summary>比了多少项、差多少</summary>
sealed class Tally
{
    readonly string name;
    public int Count, Bad, Loose;
    public double Worst;
    public string First;
    public Tally(string name) => this.name = name;

    public void Same(JsonElement want, object got, string where)
    {
        Count++;
        var ok = want.ValueKind switch
        {
            JsonValueKind.Null => got == null,
            JsonValueKind.String => got is string s && s == want.GetString(),
            JsonValueKind.Number => got is double d && Near(want.GetDouble(), d),
            _ => false,
        };
        if (ok) return;
        Bad++;
        First ??= $"{where}：应该是 {want.GetRawText()}，算出来 {(got is double x ? x.ToString("R") : got ?? "空")}";
    }

    bool Near(double a, double b)
    {
        if (a == b) return true;
        Loose++;
        var gap = Math.Abs(a - b);
        if (gap > Worst) Worst = gap;
        return gap <= 1e-9;
    }

    /// <summary>一行对一行</summary>
    public void Row(JsonElement want, List<object> got, string where, int skip = 0)
    {
        var n = want.GetArrayLength() - skip;
        if (n != got.Count)
        {
            Bad++;
            First ??= $"{where}：应该有 {n} 项，算出来 {got.Count} 项";
            return;
        }
        for (var i = 0; i < n; i++) Same(want[i + skip], got[i], $"{where} 第 {i} 项");
    }

    public void Merge(Tally o)
    {
        Count += o.Count;
        Bad += o.Bad;
        Loose += o.Loose;
        Worst = Math.Max(Worst, o.Worst);
        First ??= o.First;
    }

    public void Report() => Console.WriteLine($"{name}：比了 {Count} 项，不一致 {Bad}，末位有差 {Loose}（最大 {Worst:E1}）{(First == null ? "" : "；第一处 " + First)}");
}

static class Json
{
    public static double? Num(this JsonElement e) => e.ValueKind == JsonValueKind.Number ? e.GetDouble() : (double?)null;
    public static double Num(this JsonElement e, string key, double or = 0) => e.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.Number ? v.GetDouble() : or;
    public static double? Maybe(this JsonElement e, string key) => e.TryGetProperty(key, out var v) ? v.Num() : null;
    public static bool Flag(this JsonElement e) => e.ValueKind == JsonValueKind.True || (e.ValueKind == JsonValueKind.Number && e.GetDouble() != 0);
    public static bool Flag(this JsonElement e, string key) => e.TryGetProperty(key, out var v) && v.Flag();
    public static object Flag(bool b) => b ? 1.0 : 0.0;
    public static object Box(double? d) => d.HasValue ? d.Value : null;

    static T Find<T>(string key, Func<T, string> name) where T : struct, Enum
    {
        foreach (var x in Enum.GetValues<T>()) if (name(x) == key) return x;
        throw new Exception("没有这个名字：" + key);
    }
    public static Intent Intent(this JsonElement e) => Find<Intent>(e.GetString(), (x) => x.Key());
    public static Stroke Stroke(this JsonElement e) => Find<Stroke>(e.GetString(), (x) => x.Key());
    public static Reason Reason(this JsonElement e) => Find<Reason>(e.GetString(), (x) => x.Key());

    public static Ratings Ratings(this JsonElement e)
    {
        var r = new Ratings();
        for (var i = 0; i < Badie.Rules.Ratings.Count; i++) r[i] = e.Num(RatingsRules.Key(i));
        return r;
    }
    public static Ratings RatingsRow(this JsonElement e)
    {
        var r = new Ratings();
        for (var i = 0; i < Badie.Rules.Ratings.Count; i++) r[i] = e[i].GetDouble();
        return r;
    }

    public static Vec Vec(this JsonElement e) => new Vec(e.Num("x"), e.Num("y"), e.Num("z"));
    public static Spot Spot(this JsonElement e) => new Spot(e.Num("r"), e.Num("d"));

    /// <summary>网页发来的一条联机消息</summary>
    public static Wire Wire(this JsonElement e)
    {
        var w = new Wire();
        switch (e.GetProperty("k").GetString())
        {
            case "serve": w.K = WireKind.Serve; break;
            case "plan":
                w.K = WireKind.Plan;
                w.At = e.Maybe("at");
                w.Leap = e.Flag("leap");
                break;
            case "swing":
                w.K = WireKind.Swing;
                w.T = e.Num("t");
                w.At = e.Maybe("at");
                break;
            case "wish":
                w.K = WireKind.Wish;
                w.Spot = e.GetProperty("spot").Spot();
                break;
            case "point":
                w.K = WireKind.Point;
                w.Mine = e.Flag("mine");
                w.Reason = e.GetProperty("reason").Reason();
                w.Score = e.GetProperty("score")[0].GetInt32();
                w.Other = e.GetProperty("score")[1].GetInt32();
                break;
            default:
                w.K = WireKind.Hit;
                w.P = e.GetProperty("p").Vec();
                w.V = e.GetProperty("v").Vec();
                w.Stroke = e.GetProperty("stroke").Stroke();
                w.Intent = e.GetProperty("intent").Intent();
                w.Target = e.GetProperty("target").Spot();
                w.Quality = e.Num("quality");
                w.Stretch = e.Num("stretch");
                w.Dive = e.Flag("dive");
                w.Held = e.Flag("held");
                w.Off = e.Maybe("off");
                if (e.TryGetProperty("shown", out var s)) w.Shown = new Feint { Intent = s.GetProperty("intent").Intent(), Aim = s.Num("aim") };
                w.Spot = e.GetProperty("at").Spot();
                w.Seed = e.Num("seed");
                w.Cord = e.Flag("cord");
                if (e.TryGetProperty("ahead", out var early)) (w.Ahead, w.T, w.At) = (true, early.Num("t"), early.Num("at"));
                break;
        }
        return w;
    }

    /// <summary>摊平了好比对。两边都先过一遍这里</summary>
    public static List<object> Row(this Wire w)
    {
        var r = new List<object> { w.K.ToString() };
        void V(Vec v) => r.AddRange(new object[] { v.X, v.Y, v.Z });
        void S(Spot s) => r.AddRange(new object[] { s.R, s.D });
        switch (w.K)
        {
            case WireKind.Plan: r.AddRange(new[] { Box(w.At), Flag(w.Leap) }); break;
            case WireKind.Swing: r.AddRange(new[] { w.T, Box(w.At) }); break;
            case WireKind.Wish: S(w.Spot); break;
            case WireKind.Point: r.AddRange(new object[] { Flag(w.Mine), w.Reason.Key(), (double)w.Score, (double)w.Other }); break;
            case WireKind.Hit:
                V(w.P);
                V(w.V);
                S(w.Target);
                S(w.Spot);
                r.AddRange(new object[] { w.Stroke.Key(), w.Intent.Key(), w.Quality, w.Stretch, Flag(w.Dive), Flag(w.Held), Box(w.Off), w.Shown?.Intent.Key(), Box(w.Shown?.Aim), w.Seed, Flag(w.Cord), Flag(w.Ahead), w.T, Box(w.At) });
                break;
        }
        return r;
    }
}

/// <summary>照着记录再打一场</summary>
sealed class Replay
{
    public readonly string Id;
    public readonly Tally Tally;
    public readonly int Frames, Beats, Points;
    /// <summary>每一帧的全部状态一位不差</summary>
    public readonly bool Exact;

    public Replay(JsonElement g)
    {
        Id = g.GetProperty("id").GetString();
        Tally = new Tally(Id);
        var m = Open(g);
        var habit = new HabitLog();
        Tally.Row(g.GetProperty("skills"), Units.Skill(m.Me.Skill).Concat(Units.Skill(m.Foe.Skill)).ToList(), "本事");
        var events = g.GetProperty("events").EnumerateArray();
        var inputs = g.GetProperty("inputs").EnumerateArray();
        var wires = g.GetProperty("wires").EnumerateArray();
        var more = inputs.MoveNext();
        Frames = g.GetProperty("frames").GetInt32();
        var tick = new Seeded(unchecked((uint)((int)g.GetProperty("seed").GetUInt32() ^ 0x5bd1e995))).Next;
        double frame = g.Num("frame"), jitter = g.Num("jitter");
        var split = g.Flag("split");
        var h = 1u;
        Exact = true;
        for (var i = 0; i < Frames && Tally.Bad == 0; i++)
        {
            var dt = frame * (1 + jitter * (tick() - 0.5));
            var n = split ? (int)Math.Max(1, Math.Ceiling(dt * 120)) : 1;
            for (var k = 0; k < n; k++) m.Step(dt / n);
            h = SelfCheck.Print(h, m);
            foreach (var e in m.Take())
            {
                habit.Add(e);
                if (e.Kind == EventKind.Hit) Beats++;
                if (!events.MoveNext())
                {
                    Tally.Bad++;
                    Tally.First ??= $"第 {i} 帧多出一件事 {e.Kind}";
                    break;
                }
                var want = events.Current;
                var row = Row(m, e);
                row.Insert(0, (double)i);
                if (e.Kind == EventKind.Point)
                {
                    Points++;
                    // 指纹单独算：末位有一点差不算错，但要说出来
                    var last = want[want.GetArrayLength() - 1].GetUInt32();
                    if (last != h) Exact = false;
                    row.Add((double)last);
                }
                Tally.Row(want, row, $"第 {i} 帧 {want[1].GetString()}");
            }
            for (; more && inputs.Current[0].GetInt32() == i; more = inputs.MoveNext()) Act(m, inputs.Current, i, Tally);
            foreach (var w in m.Wires) Wired(ref wires, w, i);
            m.Wires.Clear();
        }
        if (Tally.Bad == 0 && (events.MoveNext() || wires.MoveNext() || more))
        {
            Tally.Bad++;
            Tally.First ??= "网页那边后面还有事";
        }
        Tally.Same(g.GetProperty("score")[0], (double)m.Score(1), "比分");
        Tally.Same(g.GetProperty("score")[1], (double)m.Score(-1), "比分");
        if (g.GetProperty("print").GetUInt32() != h) Exact = false;
        Tally.Row(g.GetProperty("habit"), Units.HabitRow(habit.Habit), "打法");
    }

    void Wired(ref JsonElement.ArrayEnumerator wires, in Wire w, int i)
    {
        if (!wires.MoveNext())
        {
            Tally.Bad++;
            Tally.First ??= $"第 {i} 帧多发一条 {w.K}";
            return;
        }
        List<object> want = wires.Current.Wire().Row(), got = w.Row();
        using var doc = JsonDocument.Parse(JsonSerializer.Serialize(want));
        Tally.Row(doc.RootElement, got, $"第 {i} 帧发出的 {w.K}");
    }

    public static Match Open(JsonElement g)
    {
        Rival foe;
        if (g.TryGetProperty("twin", out var t))
        {
            var habit = t.GetProperty("habit");
            foe = CloneRules.CloneOf(new Twin
            {
                Name = "x", Rating = t.Num("rating"), Level = 5, Outfit = Units.Outfit(t),
                Habit = new Habit
                {
                    Clear = habit.Maybe("clear"), Drop = habit.Maybe("drop"), Smash = habit.Maybe("smash"), Lift = habit.Maybe("lift"), Soft = habit.Maybe("soft"), Drive = habit.Maybe("drive"),
                    Jump = habit.Maybe("jump"), Cross = habit.Maybe("cross"), Body = habit.Maybe("body"), Hold = habit.Maybe("hold"), Good = habit.Maybe("good"),
                },
            });
        }
        else foe = ProgressRules.Ease(RosterRules.Opponents[(int)g.Num("foe")], (int)g.Num("losses"));
        var o = new Options { Random = new Seeded(g.GetProperty("seed").GetUInt32()).Next, Target = (int)g.Num("target") };
        if (g.TryGetProperty("demo", out var demo)) o.Demo = RosterRules.Opponents[demo.GetInt32()];
        if (g.TryGetProperty("me", out var me))
        {
            var outfit = Units.Outfit(me);
            var r = RosterRules.RatingsOf(outfit, me.GetProperty("trained").Ratings());
            o.Human = RosterRules.HumanSkill(me.Flag("even") ? RatingsRules.Level(r, CloneRules.Even) : r, outfit.Player, StringRules.BedOf(outfit));
            o.Hand = RosterRules.PlayerOf(outfit.Player).Hand;
        }
        if (g.TryGetProperty("first", out var first))
        {
            o.Online = true;
            o.First = first.GetBoolean();
        }
        return new Match(foe, o);
    }

    public static void Act(Match m, JsonElement a, int i, Tally tally)
    {
        var name = a[1].GetString();
        var where = $"第 {i} 帧 {name}";
        void Said(int at, bool got) => tally.Same(a[at], Json.Flag(got), where);
        switch (name)
        {
            case "press":
                Said(10, m.Press(a[2].Intent(), a[3].GetDouble(), a[4].Flag(), a[5].GetDouble(), a[6].Num() is double r ? new Spot(r, a[7].GetDouble()) : (Spot?)null, a[8].Num(), a[9].GetDouble()));
                break;
            case "jump": Said(2, m.Jump()); break;
            case "pause": Said(3, m.Pause(a[2].GetDouble())); break;
            case "skip": m.Skip(); break;
            case "hold": m.Hold(a[2].Flag()); break;
            case "show": m.Show(a[2].Intent(), a[3].GetDouble()); break;
            case "patient": m.Patient = a[2].Flag(); break;
            case "lag": m.Lag = a[2].GetDouble(); break;
            case "place": m.Place(a[2].Num() is double x ? new Spot(x, a[3].GetDouble()) : (Spot?)null); break;
            case "bound":
            {
                var s = m.Bound(m.Who(a[2].GetInt32()), a[3].GetDouble());
                tally.Same(a[4], s.R, where);
                tally.Same(a[5], s.D, where);
                break;
            }
            case "wire": m.Receive(a[2].Wire()); break;
            default: throw new Exception("不认识的操作：" + name);
        }
    }

    static List<object> Row(Match m, in GameEvent e)
    {
        var r = new List<object>();
        void N(params double[] list)
        {
            foreach (var x in list) r.Add(x);
        }
        double F(bool b) => b ? 1 : 0;
        var p = e.P;
        switch (e.Kind)
        {
            case EventKind.Hit:
            {
                var shot = e.Shot;
                var f = shot.Flight;
                r.AddRange(new object[] { "hit", (double)e.Side, shot.Stroke.Key(), shot.Intent.Key(), e.Grip.Key(), e.Clean.ToString().ToLowerInvariant(), F(e.Dive), F(e.Cut), F(e.Held), F(e.Late), F(shot.Cord), Json.Box(e.Off) });
                N(m.Clock, p.X, p.Y, p.Z, shot.V.X, shot.V.Y, shot.V.Z, e.Kmh, e.Quality, e.Stretch, e.Hard, shot.Target.R, shot.Target.D);
                r.Add(Json.Box(f.Clearance));
                r.Add(Json.Box(f.Crossing));
                N(f.End, f.Land.X, f.Land.Y, f.Land.Z, f.Count);
                foreach (var k in new[] { 0.2, 0.5, 0.8 })
                {
                    var s = PhysicsRules.At(f, f.End * k);
                    N(s.P.X, s.P.Y, s.P.Z, s.V.X, s.V.Y, s.V.Z);
                }
                N(m.Score(1), m.Score(-1), m.Me.Body.Legs, m.Foe.Body.Legs, m.Me.Body.R, m.Me.Body.D, m.Foe.Body.R, m.Foe.Body.D);
                break;
            }
            case EventKind.Swing: r.AddRange(new object[] { "swing", (double)e.Side, F(e.Miss), e.Why == Miss.None ? null : e.Why.ToString().ToLowerInvariant() }); break;
            case EventKind.Bet: r.AddRange(new object[] { "bet", F(e.Right) }); break;
            case EventKind.Tape: r.AddRange(new object[] { "tape", (double)e.Side, p.X, p.Y, p.Z, F(e.Over), F(e.Cord) }); break;
            case EventKind.Netted: r.AddRange(new object[] { "netted", p.X, p.Y, p.Z }); break;
            case EventKind.Bounce: r.AddRange(new object[] { "bounce", p.X, p.Y, p.Z, F(e.In), e.Near, e.Speed }); break;
            case EventKind.Point:
                r.AddRange(new object[] { "point", (double)e.Side, e.Reason.Key(), (double)e.Shots.Count });
                foreach (var s in e.Shots.Skip(Math.Max(0, e.Shots.Count - 3))) N(s.Aim, s.To.X, s.To.Z, s.Ran, s.Legs, s.Own, s.Spin, s.Height, F(s.Cut), F(s.Fooled));
                break;
            case EventKind.Serve: r.AddRange(new object[] { "serve", (double)e.Side }); break;
            case EventKind.Over: r.AddRange(new object[] { "over", (double)e.Side }); break;
        }
        return r;
    }
}

/// <summary>一个一个函数比</summary>
static class Units
{
    public static Outfit Outfit(JsonElement e) => new Outfit { Player = e.GetProperty("player").GetString(), Racket = e.GetProperty("racket").GetString(), String = e.GetProperty("string").GetString(), Tension = e.GetProperty("tension").GetInt32(), Shoes = e.GetProperty("shoes").GetString() };

    public static List<object> Skill(Skill s)
    {
        var r = new List<object>();
        for (var i = 0; i < Badie.Rules.Skill.Count; i++) r.Add(s[i]);
        r.AddRange(new[] { Json.Box(s.Backhand), Json.Box(s.Bed?.K), Json.Box(s.Bed?.Wide) });
        return r;
    }

    public static List<object> HabitRow(Habit? some) => some is Habit h
        ? new List<object> { Json.Box(h.Clear), Json.Box(h.Drop), Json.Box(h.Smash), Json.Box(h.Lift), Json.Box(h.Soft), Json.Box(h.Drive), Json.Box(h.Jump), Json.Box(h.Cross), Json.Box(h.Body), Json.Box(h.Hold), Json.Box(h.Good) }
        : new List<object>();

    static IEnumerable<object> Looks(Look l)
    {
        var r = new List<object> { l.Who, l.Name, l.Number, l.Eye, l.Skin, l.Hair, l.Cut, l.Shirt, l.Trim, l.Shorts, l.Shoes, l.Print, l.Dye, l.Accent, l.Gum, l.Height, l.Front, l.Back, l.Streak, FeaturesRules.HairOf(l).Front, FeaturesRules.HairOf(l).Back };
        for (var i = BodyPart.Weight; i <= BodyPart.Chin; i++) r.Add(l.Shape[i]);
        r.Add(l.Face?.Eyes);
        r.Add(l.Face?.Extra);
        return r;
    }

    static IEnumerable<object> Row(Ratings r) => Enumerable.Range(0, Ratings.Count).Select((i) => (object)r[i]);

    public static void Run(JsonElement cases, Tally tally)
    {
        foreach (var c in cases.EnumerateArray())
        {
            var name = c[0].GetString();
            tally.Row(c[2], Do(name, c[1]), $"{name} {c[1].GetRawText()}");
        }
    }

    static List<object> Do(string name, JsonElement a)
    {
        double N(int i) => a[i].GetDouble();
        string S(int i) => a[i].GetString();
        var r = new List<object>();
        switch (name)
        {
            case "sin": r.Add(JsMath.Sin(N(0))); break;
            case "cos": r.Add(JsMath.Cos(N(0))); break;
            case "exp": r.Add(JsMath.Exp(N(0))); break;
            case "log": r.Add(JsMath.Log(N(0))); break;
            case "pow": r.Add(JsMath.Pow(N(0), N(1))); break;
            case "atan2": r.Add(JsMath.Atan2(N(0), N(1))); break;
            case "hypot": r.Add(JsMath.Hypot(N(0), N(1), N(2))); break;
            case "round": r.Add(JsMath.Round(N(0))); break;
            case "opponent":
            {
                var o = RosterRules.Opponents[(int)N(0)];
                var t = o.Taste;
                r.AddRange(new object[] { (double)o.Level, o.Name, (double)o.Hand, o.Line, Json.Box(o.Style) });
                r.AddRange(Looks(o.Look));
                r.AddRange(Skill(o.Skill));
                foreach (var x in new[] { t.Clear, t.Smash, t.JumpSmash, t.Drop, t.Drive, t.Push, t.Kill, t.Lift, t.Net, t.Block, t.Cross, t.Body, t.Repeat }) r.Add(Json.Box(x));
                break;
            }
            case "player":
            {
                var p = RosterRules.Roster[(int)N(0)];
                r.AddRange(new object[] { p.Id, p.Name, p.Tier.ToString().ToLowerInvariant(), (double)p.Hand, p.Line, (double)p.Style, (double)p.Price, Json.Box(p.Backhand), RatingsRules.Overall(p.Ratings) });
                r.AddRange(Row(p.Ratings));
                r.AddRange(Looks(p.Look));
                break;
            }
            case "racket":
            {
                var x = KitRules.RacketOf(S(0));
                r.AddRange(new object[] { x.Name, x.Line, x.Frame, x.Accent, x.Grip, (double)x.Price });
                r.AddRange(Row(x.Add));
                break;
            }
            case "string":
            {
                var x = StringRules.CordOf(S(0));
                r.AddRange(new object[] { x.Name, x.Line, (double)x.Price, x.Gauge, x.Color, x.Smash, x.Pace, x.Spread, x.Miss });
                break;
            }
            case "bed":
            {
                var bed = StringRules.BedOf(S(0), (int)N(1));
                r.AddRange(new object[] { bed.K, bed.Wide, StringRules.Gain(bed, N(2), N(3)), StringRules.Stray(bed), StringRules.Steady(bed), StringRules.SweetSpot(bed), StringRules.PitchOf(S(0), (int)N(1)), (double)StringRules.SmashAt(new Skill { Smash = 100, Strength = 0.9, Bed = bed }, N(2)) });
                break;
            }
            case "cup":
            {
                var cup = CupRules.CupOf(S(0));
                var run = CupRules.Enter(cup, (int)N(1), (uint)N(2));
                r.AddRange(run.Draw.Select((l) => (object)(double)l));
                for (var i = 3; !CupRules.Ended(run); i += 2)
                {
                    r.Add((double)CupRules.Foe(run).Level);
                    var round = run.Rounds;
                    run = CupRules.Played(run, (int)N(i), (int)N(i + 1));
                    r.AddRange(CupRules.Field(run).Select((l) => (object)(double)l));
                    for (var k = 0; k < 4 >> round; k++) r.AddRange(new object[] { (double)run.Score(round, k).A, (double)run.Score(round, k).B });
                }
                var at = CupRules.Place(run);
                var shelf = new List<Trophy>();
                CupRules.Shelve(shelf, run);
                CupRules.Shelve(shelf, run);
                var won = CupRules.TrophyOf(shelf, cup.Id);
                var next = Array.IndexOf(CupRules.Cups, cup) + 1;
                r.AddRange(new object[] { (double)at, (double)CupRules.PurseOf(cup, at, run.Target), (double)won.Wins, (double)won.Best, Json.Flag(next < CupRules.Cups.Length && CupRules.Unlocked(CupRules.Cups[next].Id, shelf)) });
                if (!CupRules.Sound(run)) r.Add("坏的存档");
                break;
            }
            case "shoes":
            {
                var x = KitRules.ShoesOf(S(0));
                r.AddRange(new object[] { x.Name, x.Line, x.Color, x.Accent, x.Gum, (double)x.Price });
                r.AddRange(Row(x.Add));
                break;
            }
            case "shirt":
            {
                var x = KitRules.ShirtOf(S(0));
                r.AddRange(new object[] { x.Name, x.Colour, x.Dye, x.Print, x.Trim, x.Shorts, (double)x.Price });
                break;
            }
            case "stroke": r.Add(WordsRules.StrokeName(a[0].Stroke())); break;
            case "because":
            {
                var x = WordsRules.Because(a[0].Reason());
                r.AddRange(new object[] { x.First, x.Second });
                break;
            }
            case "skill":
            {
                var x = a.RatingsRow();
                r.AddRange(Skill(RatingsRules.SkillOf(x)));
                r.Add(RatingsRules.Overall(x));
                r.AddRange(Row(RatingsRules.Level(x, 82)));
                break;
            }
            case "look":
            {
                Func<double> dice = new Seeded((uint)N(0)).Next;
                var f = FeaturesRules.Shuffle(dice);
                if (N(4) != 0) f = FeaturesRules.ShuffleBody(f, dice);
                var face = FeaturesRules.Pack(f);
                var o = new Outfit { Player = S(1), Shoes = S(2), Shirt = S(3), Face = face };
                var l = RosterRules.LookOf(o);
                r.Add(face);
                r.AddRange(Looks(l));
                r.Add(RosterRules.Apart(l, l).Shirt);
                break;
            }
            case "hair":
            {
                var f = FeaturesRules.Unpack(S(0));
                var i = (int)N(1);
                var h = FeaturesRules.HairsOf(f);
                r.AddRange(new object[]
                {
                    (double)h.Front, (double)h.Back, FeaturesRules.Pack(FeaturesRules.WithFront(f, i % FeaturesRules.Fronts.Length)), FeaturesRules.Pack(FeaturesRules.WithBack(f, i % FeaturesRules.Backs.Length)),
                    FeaturesRules.Pack(FeaturesRules.WithBand(f, i % 2 == 0)), FeaturesRules.Pack(FeaturesRules.WithBuild(f, FeaturesRules.Builds[i % FeaturesRules.Builds.Length])),
                });
                break;
            }
            case "features":
            {
                foreach (var list in new[] { FeaturesRules.Fronts, FeaturesRules.FrontNames, FeaturesRules.Backs, FeaturesRules.BackNames, FeaturesRules.Streaks }) r.AddRange(list);
                string Lower(BodyPart p) => p.ToString().ToLowerInvariant();
                for (var i = BodyPart.Height; i <= BodyPart.Chin; i++) r.Add(Lower(i));
                r.AddRange(FeaturesRules.Builds.Select((b) => b.Name));
                foreach (var g in FeaturesRules.BodyGroups)
                {
                    r.Add(g.Name);
                    r.Add(g.View);
                    foreach (var (part, title) in g.Sliders)
                    {
                        r.Add(Lower(part));
                        r.Add(title);
                    }
                }
                break;
            }
            case "strength": r.AddRange(Skill(CloneRules.StrengthOf(N(0)))); break;
            case "kill":
                r.Add(MatchRules.KillChance(new Threat
                {
                    From = N(0), Jump = N(1) != 0, Spring = N(2), Quality = N(3), Speed = N(4), Wide = N(5), Defence = N(6), Away = N(7), Legs = N(8), Fooled = N(9) != 0, Close = N(10) != 0, Ready = N(11),
                }));
                break;
            case "timing":
            {
                var bed = StringRules.BedOf(S(3), (int)N(4));
                var w = MatchRules.WindowOf(N(1), N(2), bed);
                r.AddRange(new object[] { MatchRules.Timing(N(0), N(1), N(2), bed), w.Clean, w.Good, w.Early, w.Late });
                break;
            }
            case "earned": r.Add((double)KitRules.Earned(N(0), N(1) != 0, N(2), N(3), N(4))); break;
            case "cost": r.Add((double)RatingsRules.TrainCost((int)N(0), (int)N(1))); break;
            case "aim":
            {
                var pad = InputRules.PadAim(N(2), N(3));
                r.AddRange(new object[] { InputRules.AimOf(N(0), N(1)), pad.X, pad.Y });
                break;
            }
            case "cord":
            {
                var b = new Body { Legs = 1 - N(3) };
                r.AddRange(new object[] { StrokesRules.CordChance(N(0), N(1), N(2), N(3)), StrokesRules.Scatter(b, N(0)), StrokesRules.Scatter(b, N(0), true) });
                break;
            }
            case "serve":
            {
                var s = StrokesRules.ServeSpot(N(0), N(1) != 0, N(2), N(3));
                r.AddRange(new object[] { s.R, s.D });
                break;
            }
            case "lob":
            {
                var f = new Flight();
                if (PhysicsRules.Lob(new Vec(N(0), N(1), N(2)), new Vec(N(3), 0, N(4)), N(5), N(6), f, out var shot)) r.AddRange(new[] { shot.Speed, shot.V.X, shot.V.Y, shot.V.Z, f.End, Json.Box(f.Clearance) });
                break;
            }
            case "flat":
            {
                var f = new Flight();
                if (PhysicsRules.Flattest(new Vec(N(0), N(1), N(2)), new Vec(N(3), 0, N(4)), f, out var shot, N(5), N(6))) r.AddRange(new[] { shot.Speed, shot.Elevation, f.End, Json.Box(f.Clearance) });
                break;
            }
            case "fly":
            {
                var f = PhysicsRules.Fly(new Vec(N(0), N(1), N(2)), new Vec(N(3), N(4), N(5)), new Flight());
                r.AddRange(new[] { (double)f.Count, Json.Box(f.Clearance), Json.Box(f.Crossing), f.End, f.Land.X, f.Land.Z });
                break;
            }
            case "body":
            {
                var b = new Body { Side = 1, Hand = 1, Turned = 1, Agility = N(0), Stamina = N(1), R = N(2), D = N(3), Vr = N(4), Vd = N(5), Yaw = N(6), Hips = N(7), Legs = N(8) };
                var to = new Spot(N(9), N(10));
                var time = BodyRules.TimeTo(b, to, 72);
                for (var k = 0; k < 40; k++) BodyRules.Move(ref b, to, 72, 1.0 / 60);
                var i = (int)N(11);
                var home = BodyRules.Base((Intent)(1 + i % 3), b.R, i % 2 == 0);
                r.Add(double.IsInfinity(time) ? null : time);
                r.AddRange(new object[] { b.R, b.D, b.Vr, b.Vd, b.Yaw, b.Hips, b.Legs, b.Run, home.R, home.D });
                break;
            }
            case "face": r.Add(FeaturesRules.Pack(FeaturesRules.Unpack(S(0)))); break;
            default: throw new Exception("不认识的一题：" + name);
        }
        return r;
    }
}

/// <summary>传话筒照着记录走一遍</summary>
static class Lines
{
    struct Said
    {
        public bool Must;
        public int Id;
    }

    public static void Run(JsonElement steps, Tally tally)
    {
        double t = 0;
        var sent = new List<Sent<Said>>();
        var line = new Line<Said>(sent.Add, (m) => m.Must, () => t);
        var i = 0;
        foreach (var s in steps.EnumerateArray())
        {
            t = s[0].GetDouble();
            sent.Clear();
            var op = s[1];
            var got = new List<Said>();
            switch (op[0].GetString())
            {
                case "send": line.Send(new Said { Must = op[1].GetString() == "must", Id = op[2].GetInt32() }); break;
                case "nudge": line.Nudge(); break;
                case "ack": got = line.Hear(new Sent<Said> { Ack = true, N = op[1].GetInt32() }); break;
                case "small": got = line.Hear(new Sent<Said> { Message = new Said { Id = op[1].GetInt32() }, A = op[2].GetInt32() }); break;
                case "must": got = line.Hear(new Sent<Said> { Message = new Said { Must = true, Id = op[1].GetInt32() }, N = op[2].GetInt32() }); break;
            }
            var where = $"第 {i++} 步 {op.GetRawText()}";
            tally.Same(JsonDocument.Parse(s[2].GetArrayLength().ToString()).RootElement, (double)sent.Count, where);
            for (var k = 0; k < Math.Min(sent.Count, s[2].GetArrayLength()); k++)
                tally.Row(s[2][k], new List<object> { sent[k].Ack ? null : (double)sent[k].Message.Id, Json.Box(sent[k].N), Json.Box(sent[k].A) }, where);
            tally.Row(s[3], got.Select((x) => (object)(double)x.Id).ToList(), where);
        }
    }
}

/// <summary>两台 C# 隔着会丢会乱的网络打：两边的比分、每一分的结果要一样</summary>
/// <summary>新手关：同一个假新手在 C# 这边再学一遍，每一帧的状态都要和网页版一样</summary>
static class Learn
{
    public static bool Run(JsonElement runs)
    {
        var (all, ok) = (0, 0);
        foreach (var r in runs.EnumerateArray())
        {
            all++;
            var (seed, touch, clumsy) = (r.GetProperty("seed").GetUInt32(), r.GetProperty("touch").GetBoolean(), r.GetProperty("clumsy").GetBoolean());
            var (frames, steps, print) = Play(seed, touch, clumsy);
            var same = frames == r.GetProperty("frames").GetInt32() && steps.SequenceEqual(r.GetProperty("steps").EnumerateArray().Select((x) => x.GetInt32())) && print == r.GetProperty("print").GetUInt32();
            if (same) ok++;
            else Console.WriteLine($"  新手关不一致：{seed} touch {touch} clumsy {clumsy}，{frames} 帧，走到 {string.Join(",", steps)}");
        }
        Console.WriteLine($"新手关 {all} 遍，每一帧都一样 {ok} 遍");
        return ok == all;
    }

    static (int, List<int>, uint) Play(uint seed, bool touch, bool clumsy)
    {
        var o = new Outfit();
        var m = new Match(Course.Teacher(RosterRules.Opponents[seed % 5]), new Options { Random = new Seeded(seed).Next, Human = Course.Pupil(RosterRules.HumanSkill(RosterRules.RatingsOf(o, default), "you")) });
        var c = new Course(m, touch);
        m.Coach = c;
        var (h, frames, slip) = (1u, 0, clumsy);
        var steps = new List<int> { 0 };
        for (; frames < 60 * 300 && c.Step != Step.End; frames++)
        {
            var speed = c.Speed();
            m.Step(1.0 / 60 * speed);
            foreach (var e in m.Take()) c.Take(e);
            h = SelfCheck.Print(h, m);
            if (steps[^1] != c.At)
            {
                steps.Add(c.At);
                slip = clumsy;
            }
            if (c.Step == Step.Pick && speed == 0) c.Next();
            if (speed == 0 && m.Hitter == 1 && c.Move == Move.Stand)
            {
                m.Place(InputRules.StandAt(new Dir(0, 1)));
                c.Moved(new Dir(0, 1));
            }
            var ready = m.Phase == Phase.Ready && m.Server == 1 && m.Wait <= 0 && m.Serving == null;
            var waiting = m.Phase == Phase.Rally && m.Hitter == -1 && m.Me.Swing == null && m.Due != null;
            if (!ready && !(waiting && (m.Due < 0.07 || speed == 0))) continue;
            void Go(Intent intent, double x = 0, double y = 0, bool spot = false)
            {
                Spot? target = m.Phase == Phase.Rally && m.Choices is Choices s ? StrokesRules.SpotOf(s.Of(intent), x, y) : (Spot?)null;
                if (m.Press(intent, x, false, 0, target, 0.45, y)) c.Swung(x, spot);
            }
            if (slip && !ready)
            {
                slip = false;
                Go(c.Move == Move.Tap ? Intent.Deep : Intent.Soft);
            }
            else if (ready || c.Move == Move.Tap) Go(Intent.Soft);
            else if (c.Move == Move.Down) Go(Intent.Attack);
            else if (c.Move == Move.Left || c.Move == Move.Right) Go(Intent.Deep, c.Move == Move.Left ? -1 : 1);
            else if (c.Move == Move.Spot) Go(Intent.Deep, InputRules.PadAim(0.8, 0.2).X, InputRules.PadAim(0.8, 0.2).Y, true);
            else if (c.Move == Move.Hold) m.Pause();
            else if (c.Move == Move.Jump) m.Jump();
            else Go(Intent.Deep);
        }
        return (frames, steps, h);
    }
}

static class Drills
{
    public static bool Run(JsonElement runs)
    {
        var (all, ok) = (0, 0);
        foreach (var r in runs.EnumerateArray())
        {
            all++;
            var id = Enum.Parse<DrillId>(r.GetProperty("id").GetString(), true);
            var (level, seed) = (r.GetProperty("level").GetInt32(), r.GetProperty("seed").GetUInt32());
            var (frames, p, print) = Play(id, level, seed);
            var faults = p.Marks.Select((m) => m.Fault.ToString().ToLowerInvariant()).ToList();
            var same = frames == r.GetProperty("frames").GetInt32() && p.Hits == r.GetProperty("hits").GetInt32() && faults.SequenceEqual(r.GetProperty("faults").EnumerateArray().Select((x) => x.GetString())) && print == r.GetProperty("print").GetUInt32();
            if (same) ok++;
            else Console.WriteLine($"  训练不一致：{id} 第 {level} 档 {seed}，{frames} 帧（该是 {r.GetProperty("frames").GetInt32()}），{string.Join(",", faults)}（该是 {string.Join(",", r.GetProperty("faults").EnumerateArray().Select((x) => x.GetString()))}）");
        }
        Console.WriteLine($"训练 {all} 遍，每一帧都一样 {ok} 遍");
        return ok == all;
    }

    static (int, Practice, uint) Play(DrillId id, int level, uint seed)
    {
        Func<double> random = new Seeded(seed).Next, hand = new Seeded(seed + 77).Next;
        var m = new Match(DrillRules.Feeder(RosterRules.Opponents[seed % 5]), new Options { Random = random, Target = 99, Human = DrillRules.Trainee(RosterRules.HumanSkill(RosterRules.RatingsOf(new Outfit(), default), "you"), id) });
        var d = new Practice(m, id, level, random);
        m.Train(d);
        var (h, frames, ball, late) = (1u, 0, -1.0, 0.0);
        for (; frames < 60 * 90 && !d.Done; frames++)
        {
            m.Step(1.0 / 60);
            foreach (var e in m.Take()) d.Take(e);
            var z = d.Lit();
            h = SelfCheck.Print(h, m);
            foreach (var b in m.Loose) foreach (var x in new[] { b.P.X, b.P.Y, b.P.Z, b.V.X, b.V.Y, b.V.Z, b.Flight != null ? 1 : 0 }) SelfCheck.Stir(ref h, x);
            if (z is Zone q) foreach (var x in new[] { q.R0, q.R1, q.D0, q.D1 }) SelfCheck.Stir(ref h, x);
            if (m.Phase != Phase.Rally || m.Hitter != -1 || m.Me.Swing != null || m.Due == null) continue;
            if (ball != m.HitAt)
            {
                ball = m.HitAt;
                late = (hand() - 0.4) * 0.3;
                if (hand() < 0.08) late = -9;
            }
            if (id == DrillId.Leap && m.Me.Leap == 0 && m.CanJump) m.Jump();
            if (id == DrillId.Hold && !m.Me.Held && m.Due < 0.6 && m.Lingers) m.Pause();
            if (m.Due > 0.03 + late) continue;
            var intent = id == DrillId.Smash || id == DrillId.Leap ? Intent.Attack : id == DrillId.Net || id == DrillId.Block || (z is Zone near && near.D0 < 1) ? Intent.Soft : Intent.Deep;
            var mid = z is Zone a ? (a.R0 + a.R1) / 2 : 0;
            var side = Math.Abs(mid) > 0.2 ? -Math.Sign(mid) * 0.88 : 0;
            Spot? target = m.Choices is Choices s ? StrokesRules.SpotOf(s.Of(intent), side, 0) : (Spot?)null;
            m.Press(intent, side, false, 0, target, 0.45, 0);
        }
        return (frames, d, h);
    }
}

static class SelfPlay
{
    public static bool Run()
    {
        const int pairs = 20;
        var ok = 0;
        for (var i = 0; i < pairs; i++) if (Pair((uint)(100 + i), i % 2 == 0 ? 0 : 0.2, i % 2 == 0 ? 0.05 : 0.15)) ok++;
        Console.WriteLine($"C# 对 C# 联机 {pairs} 场（一半丢两成消息），两边结果一样 {ok} 场");
        return ok == pairs;
    }

    static bool Pair(uint seed, double loss, double slow)
    {
        var net = new Seeded(seed * 7919).Next;
        var hand = new Seeded(seed * 31).Next;
        var roster = RosterRules.Roster;
        var who = new[] { roster[seed % roster.Length], roster[seed * 5 % roster.Length] };
        var even = who.Select((p) => RatingsRules.Level(p.Ratings, 82)).ToArray();
        var games = Enumerable.Range(0, 2).Select((i) => new Match(new Rival { Hand = who[1 - i].Hand, Skill = RatingsRules.SkillOf(even[1 - i]) }, new Options
        {
            Target = 5, Random = new Seeded(seed + (uint)i * 997).Next, Human = RosterRules.HumanSkill(even[i], who[i].Id), Hand = who[i].Hand, Online = true, First = i == 0,
        })).ToArray();
        double t = 0;
        var mail = new List<(double At, int To, Sent<Wire> Wire)>();
        var lines = Enumerable.Range(0, 2).Select((i) => new Line<Wire>((m) =>
        {
            if (net() >= loss) mail.Add((t + slow + net() * slow, 1 - i, m));
        }, (w) => w.K == WireKind.Serve || w.K == WireKind.Hit || w.K == WireKind.Point, () => t)).ToArray();
        var said = new[] { new List<string>(), new List<string>() };
        var when = new double?[2];
        for (; t < 900 && games.Any((g) => g.Phase != Phase.Over); t += 1.0 / 60)
        {
            for (var i = 0; i < 2; i++)
            {
                var g = games[i];
                g.Step(1.0 / 60);
                foreach (var e in g.Take())
                {
                    if (e.Kind == EventKind.Hit) when[i] = null;
                    if (e.Kind == EventKind.Point) said[i].Add($"{(i == 0 ? e.Side : -e.Side)} {e.Reason} {e.Shots.Count}");
                }
                if (g.Phase == Phase.Ready && g.Server == 1 && g.Wait <= 0) g.Press(hand() < 0.5 ? Intent.Deep : Intent.Soft, hand() * 2 - 1);
                if (g.Phase == Phase.Rally && g.Hitter == -1 && g.Me.Swing == null && g.Me.Contact is Contact c)
                {
                    when[i] ??= c.T + (hand() - 0.5) * 0.2;
                    if (g.Since >= when[i]) g.Press(c.Incoming > 25 ? Intent.Soft : c.P.Y > 2.1 && c.P.Z < 5 ? Intent.Attack : g.Foe.Body.D > 3.4 ? Intent.Soft : Intent.Deep, g.Foe.Body.R > 0 ? 0.9 : -0.9);
                }
                foreach (var w in g.Wires) lines[i].Send(w);
                g.Wires.Clear();
                lines[i].Nudge();
            }
            for (var i = 0; i < mail.Count;)
            {
                if (mail[i].At > t)
                {
                    i++;
                    continue;
                }
                var m = mail[i];
                mail.RemoveAt(i);
                foreach (var w in lines[m.To].Hear(m.Wire)) games[m.To].Receive(w);
            }
        }
        return games.All((g) => g.Phase == Phase.Over) && said[0].SequenceEqual(said[1]) && games[0].Score(1) == games[1].Score(-1) && games[0].Score(-1) == games[1].Score(1);
    }
}

/// <summary>一场多久、每帧要多少新内存、最慢的一帧</summary>
static class Speed
{
    /// <summary>每一帧用了几毫秒</summary>
    static readonly double[] spent = new double[60 * 1500];

    public static void Run()
    {
        // 先热身：让即时编译的都编译好
        for (var i = 0; i < 3; i++) Game((uint)(900 + i), out _, out _);
        const int games = 20, again = 3;
        double total = 0, worst = 0;
        long frames = 0, bytes = 0, open = 0;
        var best = new double[spent.Length];
        for (var i = 0; i < games; i++)
        {
            // 同一场打三遍，每一帧取最快的一次：别的程序抢了一下的不算
            Array.Fill(best, double.PositiveInfinity);
            var n = 0;
            for (var k = 0; k < again; k++)
            {
                n = Game((uint)(1 + i), out var b, out var o);
                bytes += b;
                open += o;
                for (var j = 0; j < n; j++) best[j] = Math.Min(best[j], spent[j]);
            }
            frames += n;
            for (var j = 0; j < n; j++)
            {
                total += best[j];
                worst = Math.Max(worst, best[j]);
            }
        }
        Console.WriteLine($"速度：11 分一场 {total / games:F0} 毫秒（{frames / games} 帧，平均一帧 {total * 1000 / frames:F1} 微秒，最重的一帧 {worst:F2} 毫秒）");
        Console.WriteLine($"内存：开一场 {open / games / again / 1024} KB，打的时候 {frames * again} 帧一共新要了 {bytes} 字节");
    }

    static int Game(uint seed, out long bytes, out long open)
    {
        var before = GC.GetAllocatedBytesForCurrentThread();
        var opponents = RosterRules.Opponents;
        var m = new Match(opponents[seed * 7 % opponents.Length], new Options { Random = new Seeded(seed).Next, Demo = opponents[seed * 11 % opponents.Length] });
        open = GC.GetAllocatedBytesForCurrentThread() - before;
        var frames = 0;
        before = GC.GetAllocatedBytesForCurrentThread();
        var last = Stopwatch.GetTimestamp();
        while (m.Phase != Phase.Over && frames < spent.Length)
        {
            // 和网页一样：60 帧，每帧两小步
            m.Step(1.0 / 120);
            m.Step(1.0 / 120);
            foreach (var e in m.Take()) if (e.Kind == EventKind.Hit && e.Shot.Flight == null) throw new Exception();
            var now = Stopwatch.GetTimestamp();
            spent[frames++] = (now - last) * 1000.0 / Stopwatch.Frequency;
            last = now;
        }
        bytes = GC.GetAllocatedBytesForCurrentThread() - before;
        return frames;
    }
}
