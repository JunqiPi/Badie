// 动作的对照测试：读 motion.ts 从网页版跑出来的数据，让 C# 版照样再演一遍，逐项比。
//
//   dotnet run -c Release -- 网页的game目录 数据文件.jsonl……   比对，再量速度和内存
//   dotnet run -c Release                                      用仓库里的小样（sample.jsonl）和 web/public/game
//
// 角度差不能过 1e-6 弧度，位置差不能过 1e-6 米。指纹一样，说明每一步的全部数字一位不差。
// 体型那几行：同一组滑杆，每个点差不能过 0.01 毫米

using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Badie.Motion;
using Badie.Rules;

static class MotionCheck
{
    public static Skeleton Bones;
    public static Model Body;
    public static MoveLibrary Moves;
    public static CheerLibrary Cheers;

    static int Main(string[] args)
    {
        Console.OutputEncoding = Encoding.UTF8;
        // 网页版在 node 里跑的是原来那套画风
        Badie.Rules.Style.Pop = false;
        var folder = args.Length > 0 ? args[0] : Web();
        var clock = Stopwatch.StartNew();
        var athlete = File.ReadAllBytes(Path.Combine(folder, "athlete.bin"));
        Bones = new Skeleton(athlete);
        Body = new Model(athlete);
        Bones.Shapes = new Shapes(File.ReadAllBytes(Path.Combine(folder, "shape.bin")), Body);
        var hairs = new ConcurrentDictionary<string, Model>();
        Bones.Hairs = (name) => hairs.GetOrAdd(name, (n) => new Model(File.ReadAllBytes(Path.Combine(folder, "hair", n + ".bin"))));
        Moves = new MoveLibrary(File.ReadAllBytes(Path.Combine(folder, "moves.bin")));
        Cheers = new CheerLibrary(File.ReadAllBytes(Path.Combine(folder, "cheers.bin")));
        CheckStanding(folder);
        var read = clock.Elapsed.TotalMilliseconds;
        // 脚步表整个库只算一次：先算好，后面几场才能一起跑
        _ = new Mover(new Figure(Bones, RosterRules.LookOf(new Outfit())), Moves);
        Console.WriteLine($"读四个文件 {read:F0} 毫秒，切脚步 {clock.Elapsed.TotalMilliseconds - read:F0} 毫秒");

        var files = args.Length > 1 ? args.Skip(1).ToArray() : new[] { Path.Combine(AppContext.BaseDirectory, "sample.jsonl") };
        var all = new Gaps();
        var bodies = new Bodies();
        var gate = new object();
        int games = 0, exact = 0;
        // 几场一起比，但别把电脑跑满
        Parallel.ForEach(files.SelectMany(File.ReadLines), new ParallelOptions { MaxDegreeOfParallelism = 4 }, (text) =>
        {
            using var doc = JsonDocument.Parse(text);
            if (doc.RootElement.TryGetProperty("thick", out _))
            {
                lock (gate) bodies.Row(doc.RootElement);
                return;
            }
            var g = new Stage(doc.RootElement);
            lock (gate)
            {
                games++;
                if (g.Exact) exact++;
                all.Merge(g.Gaps);
                if (g.Gaps.Bad > 0) Console.WriteLine($"{g.Id}：{g.Gaps.First}");
                else if (!g.Exact) Console.WriteLine($"{g.Id}：从第 {g.Broke} 步前后开始末位不一样");
            }
        });
        Console.WriteLine($"{games} 场，{all.Steps} 步（每步两个人），逐项比了 {all.Samples} 份姿势、{all.Count} 个数；每一步都一位不差的 {exact} 场");
        Console.WriteLine($"最大差：角度 {all.Angle:E1} 弧度，位置 {all.Place:E1} 米，别的数 {all.Other:E1}；过界的 {all.Bad} 处");
        bodies.Say();
        if (games == 0) return 1;
        if (Environment.GetEnvironmentVariable("QUICK") == null) Pace.Run();
        CheckRallies(folder);
        return all.Bad + bodies.Bad == 0 ? 0 : 1;
    }

    // 用同一场的两份动作比较：得分时允许空手侧动，持拍手、步法和丢分者必须一致。
    static void CheckLongHair(Skeleton sk)
    {
        var samples = 0;
        foreach (var dance in Cheers.Dances)
        {
            var a = new Figure(sk, new Look { Top = "jacket", Bottom = "skirt", Front = "none", Back = "long", Cut = "short", Height = 1.775 });
            var player = new Mover(a, Moves, new Seeded(42).Next);
            for (int i = 0; i < dance.Long * 60; i++)
            {
                player.Cheer(Cheers, dance, i / 60.0 / dance.Long * dance.Beats, 0, 0, 0, 1);
                a.Sway(1.0 / 60);
                var caps = a.Hair.Capsules;
                int start = sk.Blocks.Length * Strand.Capsule;
                if (caps.Length <= start) throw new InvalidDataException("缺少躯干碰撞体");
                foreach (var piece in a.Hair.Worn)
                    foreach (var chain in piece.Chains)
                        for (int j = 1; j < chain.Spots.Length; j++)
                        {
                            var p = chain.Strand.Where(j);
                            samples++;
                            for (int k = start; k < caps.Length; k += Strand.Capsule)
                            {
                                var u = new V3(caps[k], caps[k + 1], caps[k + 2]);
                                var v = new V3(caps[k + 3], caps[k + 4], caps[k + 5]) - u;
                                var t = Math.Clamp(V3.Dot(p - u, v) / Math.Max(1e-10, v.LengthSq), 0, 1);
                                if (!((p - u - v * t).Length >= caps[k + 6] - 0.001))
                                    throw new InvalidDataException($"{dance.Id} 第 {i} 帧长发穿过躯干");
                            }
                        }
            }
        }
        if (samples == 0) throw new InvalidDataException("没有长发骨骼采样");
        Console.WriteLine($"长发 {Cheers.Dances.Length} 段动作，{samples} 个发束骨骼采样");
    }

    static void CheckRallies(string folder)
    {
        if (Cheers.RallyLift == null) throw new InvalidDataException("得分动捕缺失");
        Badie.Rules.Style.Pop = true;
        try
        {
            byte[] Read(string name) => File.ReadAllBytes(Path.Combine(folder,"pop",name+".bin"));
            var body = Read("athlete");
            var sk = new Skeleton(body);
            sk.PopShapes = new PopShapes(sk);
            sk.Closet = new Closet(new Model(body), name => new Model(Read("wear/" + name)));
            sk.Hairs = name => new Model(Read("hair/" + name));
            CheckLongHair(sk);
            sk.Hairs = null;
            var skins = new[] { ("tank", "skirt"), ("jacket", "puff"), ("vest", "pufftall"), ("jacket", "skirt"), ("jersey", "widepad") };
            foreach (var (top, bottom) in skins)
            {
                var match = new Match(RosterRules.Opponents[3], new Options { Demo = RosterRules.Opponents[5], Random = new Seeded(77).Next });
                Mover Actor(uint seed) => new Mover(new Figure(sk, new Look { Height = 1.775, Top = top, Bottom = bottom }), Moves, new Seeded(seed).Next);
                var live = new[] { Actor(1), Actor(2) };
                var reference = new[] { Actor(1), Actor(2) };
                var tape = new Reel();
                var frames = 0;
                var points = 0;
                var winner = 0;
                double high = 0, drift = 0, maxSway = 0, replay = 0;
                while (frames < 7200 && match.Phase != Phase.Over && points < 5)
                {
                    frames++;
                    match.Step(1.0/120);
                    match.Step(1.0/120);
                    foreach (var e in match.Take())
                    {
                        var k = e.Side == 1 ? 0 : 1;
                        if (e.Kind == EventKind.Hit)
                        {
                            live[k].Struck(e.P, match.Clock);
                            reference[k].Struck(e.P, match.Clock);
                            tape.Struck(match.Clock, e.P, e.Side);
                        }
                        if (e.Kind != EventKind.Point) continue;
                        winner = e.Side;
                        points++;
                        for (var j = 0; j < 2; j++)
                        {
                            live[j].React(j == k, match.Clock, Cheers);
                            reference[j].React(j == k, match.Clock);
                        }
                        if (replay == 0 && tape.Start(match.Clock, true))
                        {
                            var a = Actor(3).Figure;
                            var b = Actor(4).Figure;
                            var hits = 0;
                            while (tape.Playing && replay < 3)
                            {
                                if (tape.Play(1.0/60, a, b)) hits++;
                                replay += 1.0/60;
                            }
                            if (hits != 1 || replay > 2) throw new InvalidDataException("短回放击球次数或时长错误");
                            if (!tape.Start(match.Clock, true)) throw new InvalidDataException("短回放启动失败");
                            tape.Stop();
                            if (tape.Playing) throw new InvalidDataException("无法跳过短回放");
                        }
                    }
                    for (var j = 0; j < 2; j++)
                    {
                        var f = j == 0 ? match.Me : match.Foe;
                        if (match.Phase == Phase.Rally && match.Shots.Count <= 2 && f.Dive)
                            throw new InvalidDataException("接发阶段误触发鱼跃");
                        var won = match.Phase == Phase.Dead && winner == f.Side;
                        live[j].Update(1.0/60, match, f);
                        reference[j].Update(1.0/60, match, f);
                        var a = live[j].Figure;
                        var b = reference[j].Figure;
                        a.Sway(1.0/60);
                        foreach (var v in a.Swaying) maxSway = Math.Max(maxSway, v.Length);
                        live[j].Steps.Clear();
                        reference[j].Steps.Clear();
                        for (int i = 0; i < Figure.Count; i++)
                        {
                            // 举手那侧和让开手臂的头颈不比
                            if (won && (i >= Bone.LeftShoulder && i <= Bone.LeftHand || i >= Bone.Neck1 && i <= Bone.Head)) continue;
                            var apart = (a.Pos[i] - b.Pos[i]).Length;
                            // 头歪开一点，持拍手要让的也跟着差一点：几厘米以内算对
                            if (won && i >= Bone.RightArm && i <= Bone.RightHand && apart < 0.04) continue;
                            drift = Math.Max(drift, apart);
                        }
                        if (won) high = Math.Max(high, a.Pos[Bone.LeftHand].Y - b.Pos[Bone.LeftHand].Y);
                    }
                    tape.Record(match.Clock,live[0].Figure,live[1].Figure,match.ShuttleP);
                }
                Console.WriteLine($"{top}/{bottom} {frames} 帧 {points} 分，抬手 {high:F3}m，其他骨骼差 {drift:E1}m，摆动 {maxSway:F3}m，测试回放 {replay:F2}s");
                if (!(drift < 1e-6 && high > 0.1 && maxSway < 0.5 && points >= 2 && replay > 0))
                    throw new InvalidDataException("得分反馈或服装异常");
            }
        }
        finally { Badie.Rules.Style.Pop = false; }
    }

    // 相对胸口量左右肩，避免把身体侧倾误判成耸肩。
    static void CheckStanding(string folder)
    {
        var stand = Array.Find(Cheers.Dances, d => d.Id == "stand") ?? throw new InvalidDataException("缺少大厅站姿");
        var bones = new Skeleton(File.ReadAllBytes(Path.Combine(folder, "pop", "athlete.bin")));
        var pose = new Posture();
        var frames = (int)Math.Ceiling(stand.Long * 60);
        for (var frame = 0; frame <= frames; frame++)
        {
            Cheers.Clips[stand.S].Sample(stand.Long * frame / frames, pose);
            foreach (var joint in new[] { Bone.LeftShoulder, Bone.RightShoulder })
            {
                var rest = bones.Own[joint + 1] - bones.Own[joint];
                var now = rest.Turn(pose.Q[joint]).Turn(pose.Q[Bone.Chest].Inverse());
                if (!double.IsFinite(now.Y) || Math.Abs(now.Y - rest.Y) > 0.02)
                    throw new InvalidDataException($"站姿第 {frame} 帧 {bones.Names[joint]} 肩高偏离放松姿势超过 2 厘米");
            }
        }
    }

    /// <summary>从编译出来的地方往上找仓库里的网页目录</summary>
    static string Web()
    {
        for (var d = new DirectoryInfo(AppContext.BaseDirectory); d != null; d = d.Parent)
        {
            var folder = Path.Combine(d.FullName, "web", "public", "game");
            if (Directory.Exists(folder)) return folder;
        }
        throw new Exception("找不到 web/public/game，请在命令行里写上");
    }
}

/// <summary>差多少</summary>
sealed class Gaps
{
    public int Bad, Samples;
    public long Count, Steps;
    public double Angle, Place, Other;
    public string First;
    const double Limit = 1e-6;

    void Mark(bool ok, string where, double want, double got)
    {
        Count++;
        if (ok) return;
        Bad++;
        First ??= $"{where}：应该是 {want:R}，算出来 {got:R}";
    }

    /// <summary>两个朝向差几弧度：四个数差出来的长度乘二，差得小的时候就是转角</summary>
    public void Turn(double[] want, double[] got, int i, string where)
    {
        double plus = 0, minus = 0;
        for (var k = 0; k < 4; k++)
        {
            plus += (want[i + k] - got[i + k]) * (want[i + k] - got[i + k]);
            minus += (want[i + k] + got[i + k]) * (want[i + k] + got[i + k]);
        }
        var gap = 2 * Math.Sqrt(Math.Min(plus, minus));
        Angle = Math.Max(Angle, gap);
        Mark(gap <= Limit, where, 0, gap);
    }
    public void Spot(double[] want, double[] got, int i, string where)
    {
        var gap = Math.Sqrt(Math.Pow(want[i] - got[i], 2) + Math.Pow(want[i + 1] - got[i + 1], 2) + Math.Pow(want[i + 2] - got[i + 2], 2));
        Place = Math.Max(Place, gap);
        Mark(gap <= Limit, where, 0, gap);
    }
    public void Number(double want, double got, string where)
    {
        var gap = Math.Abs(want - got);
        Other = Math.Max(Other, gap);
        Mark(gap <= Limit, where, want, got);
    }
    public void Merge(Gaps o)
    {
        Bad += o.Bad;
        Samples += o.Samples;
        Count += o.Count;
        Steps += o.Steps;
        Angle = Math.Max(Angle, o.Angle);
        Place = Math.Max(Place, o.Place);
        Other = Math.Max(Other, o.Other);
        First ??= o.First;
    }
}

/// <summary>体型：同一组滑杆，骨架、每个点、法线、切下来的手臂都要和网页一样</summary>
sealed class Bodies
{
    public int Bad;
    int people, spots, off;
    long corners;
    double far;
    readonly Form form = new Form(MotionCheck.Bones.Shapes);
    string first;

    public static Shape Shape(JsonElement e)
    {
        var s = new Shape();
        foreach (var p in e.EnumerateObject()) s[(BodyPart)Enum.Parse(typeof(BodyPart), p.Name, true)] = p.Value.GetDouble();
        return s;
    }

    /// <summary>一个数差多少（米）；off 数的是有多少个数不是一位不差</summary>
    void Spot(double want, double got, string where)
    {
        var gap = Math.Abs(want - got);
        if (BitConverter.DoubleToInt64Bits(want + 0.0) != BitConverter.DoubleToInt64Bits(got + 0.0)) off++;
        far = Math.Max(far, gap);
        if (gap <= 1e-5) return;
        Bad++;
        first ??= $"{where}：应该是 {want:R}，算出来 {got:R}";
    }
    void Same(int want, int got, string where)
    {
        if (want == got) return;
        off++;
        Bad++;
        first ??= $"{where}：应该是 {want}，算出来 {got}";
    }
    static float[] Floats(JsonElement e)
    {
        var b = e.GetBytesFromBase64();
        var f = new float[b.Length / 4];
        Buffer.BlockCopy(b, 0, f, 0, b.Length);
        return f;
    }

    public void Row(JsonElement e)
    {
        var shapes = MotionCheck.Bones.Shapes;
        var id = $"第 {people++} 副身材";
        shapes.Build(e.GetProperty("height").GetDouble(), Shape(e.GetProperty("shape")), form);
        var rest = new V3[MotionCheck.Bones.At.Length];
        var own = e.GetProperty("rest").EnumerateArray().Select((x) => x.GetDouble()).ToArray();
        for (var i = 0; i < Figure.Count; i++)
        {
            rest[i] = new V3(form.Rest[i * 3], form.Rest[i * 3 + 1], form.Rest[i * 3 + 2]) + MotionCheck.Bones.At[i];
            for (var k = 0; k < 3; k++) Spot(own[i * 3 + k], k == 0 ? rest[i].X : k == 1 ? rest[i].Y : rest[i].Z, $"{id} 第 {i} 根骨头");
        }
        var skull = e.GetProperty("skull").EnumerateArray().Select((x) => x.GetDouble()).ToArray();
        var mine = new[] { form.Skull.Scale, form.Skull.At.X, form.Skull.At.Y, form.Skull.At.Z };
        for (var i = 0; i < 4; i++) Spot(skull[i], mine[i], id + " 的头");
        var thick = e.GetProperty("thick").EnumerateArray().Select((x) => x.GetDouble()).ToArray();
        for (var i = 0; i < 6; i++) Spot(thick[i], form.Thick[i], id + " 的粗细");

        var every = e.GetProperty("every").GetInt32();
        foreach (var p in e.GetProperty("parts").EnumerateArray())
        {
            var name = p.GetProperty("name").GetString();
            float[] at = form[name].Spots, want = Floats(p.GetProperty("spots"));
            var facing = form[name].Facing;
            var turned = p.GetProperty("facing").GetBytesFromBase64();
            for (var i = 0; i < want.Length; i++)
            {
                var k = i / 3 * every * 3 + i % 3;
                Spot(want[i], at[k], $"{id} {name} 第 {k / 3} 个点");
                Same((sbyte)turned[i], facing[k], $"{id} {name} 第 {k / 3} 个点的法线");
            }
            spots += want.Length / 3;
        }
        var skin = form["skin"];
        var (hands, bands) = Arms.Cut(skin, rest, MotionCheck.Bones.Names);
        foreach (var p in e.GetProperty("arms").EnumerateArray())
        {
            var name = p.GetProperty("name").GetString();
            var band = name == "wrist";
            var cut = band ? bands : hands;
            Same(p.GetProperty("corners").GetInt32(), cut.Index.Count, $"{id} {name} 有几个角");
            float[] want = Floats(p.GetProperty("spots")), line = Floats(p.GetProperty("line")), flat = band ? Floats(p.GetProperty("facing")) : null;
            byte[] turned = p.GetProperty("facing").GetBytesFromBase64(), joints = p.GetProperty("joints").GetBytesFromBase64();
            for (var i = 0; i < line.Length; i++)
            {
                if (i * every >= cut.Index.Count) break;
                var v = cut.Index[i * every];
                var where = $"{id} {name} 第 {i * every} 个角";
                var q = cut.Spots[v];
                var f = cut.Flat[v];
                Spot(want[i * 3], (float)q.X, where);
                Spot(want[i * 3 + 1], (float)q.Y, where);
                Spot(want[i * 3 + 2], (float)q.Z, where);
                Spot(line[i], band ? 1 : skin.Part.Ink[cut.From[v]], where + " 的墨线");
                for (var k = 0; k < 3; k++)
                    if (band) Spot(flat[i * 3 + k], (float)(k == 0 ? f.X : k == 1 ? f.Y : f.Z), where + " 的法线");
                    else Same((sbyte)turned[i * 3 + k], skin.Facing[cut.From[v] * 3 + k], where + " 的法线");
                for (var k = 0; k < 4; k++) Same(joints[i * 4 + k], skin.Part.Joints[cut.From[v] * 4 + k], where + " 的骨头");
            }
            corners += line.Length;
        }
    }

    public void Say()
    {
        if (people == 0) return;
        Console.WriteLine($"体型：{people} 副身材，{spots} 个点、手臂上 {corners} 个角；最大差 {far * 1000:E1} 毫米，不是一位不差的数 {off} 个，过界的 {Bad} 处{(first == null ? "" : "。" + first)}");
        // 换一个人要多久、要不要新内存：两个人都穿过一次以后再量，头发的骨头头一回要造
        Look a = RosterRules.LookOf(new Outfit()), b = RosterRules.Roster[3].Look.Copy();
        b.Shape = default;
        b.Shape[BodyPart.Weight] = 1;
        b.Back = "long";
        a.Back = "braids";
        var man = new Figure(MotionCheck.Bones, a);
        man.Dress(b);
        var best = double.PositiveInfinity;
        long bytes = 0;
        for (var i = 0; i < 60; i++)
        {
            var before = GC.GetAllocatedBytesForCurrentThread();
            var from = Stopwatch.GetTimestamp();
            man.Dress(i % 2 == 0 ? a : b);
            best = Math.Min(best, (Stopwatch.GetTimestamp() - from) * 1000.0 / Stopwatch.Frequency);
            bytes += GC.GetAllocatedBytesForCurrentThread() - before;
        }
        Console.WriteLine($"换一个人（{man.Form.Parts.Sum((p) => p.Part.Count)} 个点、骨架、头发）{best:F2} 毫秒；换 60 次一共新要了 {bytes} 字节");
    }
}

/// <summary>照着记录再演一场。先后和 motion.ts 的 perform 一样</summary>
sealed class Stage
{
    public readonly string Id;
    public readonly Gaps Gaps = new Gaps();
    public readonly bool Exact;
    /// <summary>指纹从第几步开始不一样</summary>
    public long Broke = -1;

    readonly Mover[] people = new Mover[2];
    readonly double[][] tallies = { new double[9], new double[9] };
    readonly double[] row = new double[1024];
    readonly double[] want;
    readonly double[] samples;
    readonly uint[] prints;
    readonly int every;
    int count, at, sample;
    uint h = 1;

    public Stage(JsonElement g)
    {
        Id = g.GetProperty("id").GetString();
        var scene = g.GetProperty("scene");
        every = scene.GetProperty("every").GetInt32();
        prints = g.GetProperty("prints").EnumerateArray().Select((x) => x.GetUInt32()).ToArray();
        var bytes = g.GetProperty("samples").GetBytesFromBase64();
        samples = new double[bytes.Length / 8];
        Buffer.BlockCopy(bytes, 0, samples, 0, bytes.Length);
        want = new double[row.Length];

        var seed = g.GetProperty("seed").GetUInt32();
        var random = new Seeded(seed ^ 0x2545f491).Next;
        for (var i = 0; i < 2; i++)
        {
            var man = new Figure(MotionCheck.Bones, RosterRules.LookOf(new Outfit()));
            man.Fit();
            man.Apply();
            people[i] = new Mover(man, MotionCheck.Moves, random);
        }
        Mover me = people[0], foe = people[1];
        var outfit = g.TryGetProperty("me", out var own) ? Units.Outfit(own) : new Outfit();
        var near = scene.Flag("near");
        JsonElement builds = scene.GetProperty("builds"), tails = scene.GetProperty("tails");
        Look Worn(Look look, int i)
        {
            var l = look.Copy();
            l.Back = tails[i].GetString() ?? l.Back;
            if (builds[i].ValueKind == JsonValueKind.Null) return l;
            l.Height = builds[i].GetProperty("height").GetDouble();
            l.Shape = builds[i].TryGetProperty("shape", out var s) ? Bodies.Shape(s) : default;
            return l;
        }
        void Seat(Match m)
        {
            foe.Figure.Dress(Worn(m.Rival.Look, 1));
            foe.Style = m.Rival.Style;
            me.Figure.Dress(Worn(m.Demo != null ? m.Demo.Look : RosterRules.LookOf(outfit), 0));
            me.Style = m.Demo != null ? m.Demo.Style : RosterRules.PlayerOf(outfit.Player).Style;
            me.Near = near;
            me.Reset();
            foe.Reset();
        }

        var match = Replay.Open(g);
        Seat(match);
        var walk = scene.GetProperty("walk");
        if (walk.ValueKind == JsonValueKind.Array)
        {
            for (var i = 1; i >= 0; i--)
            {
                var f = i == 1 ? match.Foe : match.Me;
                var time = people[i].Parade(f, walk[i].GetInt32());
                if (i == 0) me.Grin(match.Clock);
                for (double x = 0; x < time; x += 1.0 / 60)
                {
                    people[i].Update(1.0 / 60, match, f);
                    Mark();
                }
            }
            me.Reset();
            foe.Reset();
        }

        var tally = new Tally(Id);
        var reel = new Reel();
        var tick = new Seeded(seed ^ 0x5bd1e995).Next;
        var luck = new Seeded(seed + 7).Next;
        double frame = g.Num("frame"), jitter = g.Num("jitter"), often = scene.Num("often");
        bool split = g.Flag("split"), tall = scene.Flag("tall");
        var frames = g.GetProperty("frames").GetInt32();
        var stop = scene.GetProperty("stop").GetInt32();
        var inputs = g.GetProperty("inputs").EnumerateArray();
        var more = inputs.MoveNext();
        var played = false;
        var last = new List<double>();
        for (var i = 0; i < frames; i++)
        {
            var dt = frame * (1 + jitter * (tick() - 0.5));
            var n = split ? (int)Math.Max(1, Math.Ceiling(dt * 120)) : 1;
            for (var k = 0; k < n; k++) match.Step(dt / n);
            var hit = false;
            foreach (var e in match.Take())
            {
                if (e.Kind == EventKind.Hit)
                {
                    people[e.Side == 1 ? 0 : 1].Struck(e.P, match.Clock);
                    reel.Struck(match.Clock, e.P, e.Side);
                    hit = true;
                }
                else if (e.Kind == EventKind.Point) for (var k = 0; k < 2; k++) people[k].React(e.Side == (k == 1 ? -1 : 1), match.Clock);
            }
            for (; more && inputs.Current[0].GetInt32() == i; more = inputs.MoveNext()) Replay.Act(match, inputs.Current, i, tally);
            match.Wires.Clear();
            Update(dt, match);
            if (match.Phase != Phase.Ready) reel.Record(match.Clock, me.Figure, foe.Figure, match.ShuttleP);
            Mark();
            if (hit && luck() < often)
                for (var k = 0; k < stop; k++)
                {
                    Update(0, match);
                    Mark();
                }
            if (match.Phase == Phase.Dead && match.Wait < 1.5 && match.Done && !played)
            {
                played = true;
                if (!reel.Start(match.Clock - (3 - match.Wait))) continue;
                while (reel.Playing)
                {
                    var now = reel.Play(1.0 / 60, me.Figure, foe.Figure);
                    var lens = reel.Camera(tall);
                    last.Clear();
                    foreach (var v in new[] { lens.At, lens.Look, reel.Ball, reel.Heading }) last.AddRange(new[] { v.X, v.Y, v.Z });
                    last.AddRange(new[] { lens.Fov, lens.Tilt, now ? 1 : 0, reel.Playing ? 1 : 0 });
                    Mark(last);
                }
            }
        }
        if (tally.Bad > 0)
        {
            Gaps.Bad += tally.Bad;
            Gaps.First ??= "规则层就不一样了，先跑 RulesCheck：" + tally.First;
        }
        var party = scene.GetProperty("party").GetInt32();
        if (party > 0)
        {
            me.Reset();
            foe.Reset();
            Dance dance = MotionCheck.Cheers.Win(scene.GetProperty("dance").GetString()), sulk = MotionCheck.Cheers.Lose;
            var way = match.Score(1) > match.Score(-1) ? 1 : -1;
            Mover a = way == 1 ? me : foe, b = way == 1 ? foe : me;
            for (var i = 0; i < party; i++)
            {
                var t = i / 20.0;
                a.Cheer(MotionCheck.Cheers, dance, t / dance.Long * dance.Beats, 0, way * 3.4, way == 1 ? 0 : Math.PI, match.Who(way).Body.Hand, 0.03);
                b.Cheer(MotionCheck.Cheers, sulk, t / sulk.Long * sulk.Beats, 0, -way * 1.9, 0, match.Who(-way).Body.Hand);
                me.Figure.Sway(1.0 / 60);
                foe.Figure.Sway(1.0 / 60);
                Mark();
            }
        }
        using var next = JsonDocument.Parse("{" + string.Join(",", g.EnumerateObject().Where((p) => p.Name != "samples" && p.Name != "inputs").Select((p) => $"\"{p.Name}\":{(p.Name == "seed" ? unchecked(seed + 1).ToString() : p.Value.GetRawText())}")) + "}");
        var again = Replay.Open(next.RootElement);
        Seat(again);
        var encore = scene.GetProperty("encore").GetInt32();
        for (var i = 0; i < encore; i++)
        {
            again.Step(1.0 / 60);
            foreach (var e in again.Take()) if (e.Kind == EventKind.Hit) people[e.Side == 1 ? 0 : 1].Struck(e.P, again.Clock);
            if (again.Phase == Phase.Ready && again.Server == 1 && again.Wait <= 0) again.Press(Intent.Deep, 0);
            again.Wires.Clear();
            if (again.Phase == Phase.Rally && i % 97 == 50) foreach (var x in people) x.Struck(again.ShuttleP, again.Clock);
            Update(1.0 / 60, again);
            Mark();
        }
        if (count != g.GetProperty("steps").GetInt32())
        {
            Gaps.Bad++;
            Gaps.First ??= $"应该有 {g.GetProperty("steps").GetInt32()} 步，演了 {count} 步";
        }
        Exact = h == g.GetProperty("print").GetUInt32() && Broke < 0;
        Gaps.Steps = count;
    }

    /// <summary>把一个数的六十四位搅进指纹。和 motion.ts 的 stir 一样</summary>
    void Stir(double x)
    {
        var bits = BitConverter.DoubleToInt64Bits(x + 0.0);
        unchecked
        {
            h = (h ^ (uint)bits) * 0x9e3779b1u;
            h = (h ^ (h >> 15) ^ (uint)(bits >> 32)) * 0x9e3779b1u;
            h ^= h >> 13;
        }
    }

    void Update(double dt, Match m)
    {
        people[0].Update(dt, m, m.Me);
        people[1].Update(dt, m, m.Foe);
        people[0].Figure.Sway(dt);
        people[1].Figure.Sway(dt);
    }

    void Mark(List<double> extra = null)
    {
        at = 0;
        for (var i = 0; i < 2; i++)
        {
            var m = people[i];
            var t = tallies[i];
            foreach (var s in m.Steps)
            {
                t[0]++;
                t[1] += s.Weight;
                t[2] += s.At.X;
                t[3] += s.At.Z;
                t[4] += s.Side;
                t[5] += s.Brake;
            }
            m.Steps.Clear();
            if (m.Landed is Vec p)
            {
                t[6]++;
                t[7] += p.X;
                t[8] += p.Z;
            }
            m.Landed = null;
            Show(m, t);
        }
        if (extra != null) foreach (var x in extra) row[at++] = x;
        while (at % 16 != 0) row[at++] = 0;
        for (var i = 0; i < at; i++) Stir(row[i]);
        if (count++ % every != 0) return;
        Compare(extra != null);
    }

    void Put(in Quat q)
    {
        row[at++] = q.X;
        row[at++] = q.Y;
        row[at++] = q.Z;
        row[at++] = q.W;
    }
    void Put(in V3 p)
    {
        row[at++] = p.X;
        row[at++] = p.Y;
        row[at++] = p.Z;
    }

    const int Turns = Figure.Count + 24 + 2, Spots = Figure.Count + 4 + 6 + 4;

    void Show(Mover m, double[] tally)
    {
        var a = m.Figure;
        foreach (var q in a.Rot) Put(q);
        foreach (var q in a.TwistRot) Put(q);
        Put(a.RacketRot);
        Put(a.RootRot);
        foreach (var p in a.Pos) Put(p);
        Put(a.RacketAt);
        Put(a.RootAt);
        Put(a.RootScale);
        Put(a.World(0.6));
        foreach (var p in a.Swaying) Put(p);
        Put(m.Eye);
        Put(m.At);
        Put(V3.From(m.Held ?? default));
        Put(V3.From(m.Stray));
        foreach (var x in new[] { a.PullTwist, a.PullLeft, a.PullRight, a.PullHip, m.Held.HasValue ? 1 : 0, m.Pinch, m.Miss ?? -1, m.Speed, m.SinceHit, m.Planted(0) ? 1 : 0, m.Planted(1) ? 1 : 0, (int)a.Mood, a.EyesOpen, a.Gaze }) row[at++] = x;
        foreach (var x in tally) row[at++] = x;
        // 长头发的每一节：最多十节，短头发的全是 0
        var n = 0;
        foreach (var l in a.Hair.Worn)
            foreach (var link in l.Model.Links)
                foreach (var bone in link.Bones)
                {
                    Put(l.Rot[bone]);
                    Put(l.Pos[bone]);
                    n++;
                }
        for (; n < Links; n++)
        {
            Put(default(Quat));
            Put(default(V3));
        }
    }
    const int Links = 10;

    void Compare(bool replay)
    {
        var where = $"第 {count - 1} 步";
        if (sample >= samples.Length)
        {
            Gaps.Bad++;
            Gaps.First ??= where + "：网页那边没有这一步";
            return;
        }
        var n = (int)samples[sample++];
        if (n != at)
        {
            Gaps.Bad++;
            Gaps.First ??= $"{where}：应该有 {n} 个数，算出来 {at} 个";
            sample = samples.Length;
            return;
        }
        Array.Copy(samples, sample, want, 0, n);
        sample += n;
        if (Broke < 0 && prints[Gaps.Samples] != h) Broke = count - 1;
        Gaps.Samples++;
        var i = 0;
        for (var man = 0; man < 2; man++)
        {
            for (var k = 0; k < Turns; k++, i += 4) Gaps.Turn(want, row, i, $"{where} {(man == 0 ? "我" : "他")} 第 {k} 个朝向");
            for (var k = 0; k < Spots; k++, i += 3) Gaps.Spot(want, row, i, $"{where} {(man == 0 ? "我" : "他")} 第 {k} 个位置");
            for (var k = 0; k < 23; k++, i++) Gaps.Number(want[i], row[i], $"{where} {(man == 0 ? "我" : "他")} 第 {k} 个数");
            for (var k = 0; k < Links; k++, i += 7)
            {
                Gaps.Turn(want, row, i, $"{where} {(man == 0 ? "我" : "他")} 第 {k} 节头发的朝向");
                Gaps.Spot(want, row, i + 4, $"{where} {(man == 0 ? "我" : "他")} 第 {k} 节头发");
            }
        }
        for (; i < n; i++) Gaps.Number(want[i], row[i], $"{where} 回放 {i}");
    }
}

/// <summary>两个人一帧要多久、要不要新内存</summary>
static class Pace
{
    static readonly double[] spent = new double[60 * 1500];

    public static void Run()
    {
        for (var i = 0; i < 2; i++) Game((uint)(900 + i), out _);
        const int games = 12, again = 3;
        var best = new double[spent.Length];
        var all = new List<double>();
        long bytes = 0;
        for (var i = 0; i < games; i++)
        {
            // 同一场打三遍，每一帧取最快的一次：别的程序抢了一下的不算
            Array.Fill(best, double.PositiveInfinity);
            var n = 0;
            var least = long.MaxValue;
            for (var k = 0; k < again; k++)
            {
                n = Game((uint)(1 + i), out var b);
                // 记数的单位是一整块，别的线程一回收就会多算不到 8 KB。真要了内存的，三遍都会有
                least = Math.Min(least, b);
                for (var j = 0; j < n; j++) best[j] = Math.Min(best[j], spent[j]);
            }
            bytes += least;
            all.AddRange(best.Take(n));
        }
        all.Sort();
        Console.WriteLine($"速度：两个人一帧平均 {all.Average() * 1000:F0} 微秒，百分之九十九的帧在 {all[(int)(all.Count * 0.99)] * 1000:F0} 微秒以内，最重的一帧 {all[^1] * 1000:F0} 微秒（{all.Count} 帧，打球、回放、庆祝；动作和布都算上，不含规则）");
        Console.WriteLine($"内存：这些帧一共新要了 {bytes} 字节");
    }

    static double Since(long from) => (Stopwatch.GetTimestamp() - from) * 1000.0 / Stopwatch.Frequency;

    static int Game(uint seed, out long bytes)
    {
        var opponents = RosterRules.Opponents;
        Rival a = opponents[seed * 11 % opponents.Length], b = opponents[seed * 7 % opponents.Length];
        var match = new Match(b, new Options { Random = new Seeded(seed).Next, Demo = a });
        var random = new Seeded(seed + 1).Next;
        // 一半的场次用玩家自己那套动作（3 号），挑动作走的是另一条路
        Mover me = new Mover(new Figure(MotionCheck.Bones, a.Look), MotionCheck.Moves, random) { Style = seed % 2 == 0 ? 3 : a.Style }, foe = new Mover(new Figure(MotionCheck.Bones, b.Look), MotionCheck.Moves, random) { Style = b.Style };
        var reel = new Reel();
        var frames = 0;
        var before = GC.GetAllocatedBytesForCurrentThread();
        while (match.Phase != Phase.Over && frames < spent.Length)
        {
            match.Step(1.0 / 120);
            match.Step(1.0 / 120);
            var from = Stopwatch.GetTimestamp();
            foreach (var e in match.Take())
            {
                if (e.Kind == EventKind.Hit)
                {
                    (e.Side == 1 ? me : foe).Struck(e.P, match.Clock);
                    reel.Struck(match.Clock, e.P, e.Side);
                }
                else if (e.Kind == EventKind.Point)
                {
                    me.React(e.Side == 1, match.Clock);
                    foe.React(e.Side == -1, match.Clock);
                }
            }
            me.Update(1.0 / 60, match, match.Me);
            foe.Update(1.0 / 60, match, match.Foe);
            me.Figure.Sway(1.0 / 60);
            foe.Figure.Sway(1.0 / 60);
            if (match.Phase != Phase.Ready) reel.Record(match.Clock, me.Figure, foe.Figure, match.ShuttleP);
            me.Steps.Clear();
            foe.Steps.Clear();
            spent[frames++] = Since(from);
        }
        // 打完接着放录像、庆祝二十秒
        if (reel.Start(match.Clock - 6))
            while (reel.Playing && frames < spent.Length)
            {
                var from = Stopwatch.GetTimestamp();
                reel.Play(1.0 / 60, me.Figure, foe.Figure);
                reel.Camera(true);
                spent[frames++] = Since(from);
            }
        me.Reset();
        foe.Reset();
        Dance dance = MotionCheck.Cheers.Win(null), sulk = MotionCheck.Cheers.Lose;
        for (var i = 0; i < 1200 && frames < spent.Length; i++)
        {
            var from = Stopwatch.GetTimestamp();
            me.Cheer(MotionCheck.Cheers, dance, i / 60.0 / dance.Long * dance.Beats, 0, 3.4, 0, 1, 0.03);
            foe.Cheer(MotionCheck.Cheers, sulk, i / 60.0 / sulk.Long * sulk.Beats, 0, -1.9, 0, 1);
            me.Figure.Sway(1.0 / 60);
            foe.Figure.Sway(1.0 / 60);
            spent[frames++] = Since(from);
        }
        bytes = GC.GetAllocatedBytesForCurrentThread() - before;
        return frames;
    }
}
