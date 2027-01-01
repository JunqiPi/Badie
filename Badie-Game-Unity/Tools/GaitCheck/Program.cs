// 跑动像不像真人：不开画面打很多局，把画面上那个人每一帧在哪、多快、脚踩在哪都记下来，和动作库里的真人比。
//
//   dotnet run -c Release -- 局数 [明细.csv] [游戏里用的另一份 moves.bin]
//   dotnet run -c Release -p:Code=改之前的Assets/Game -- 局数 …          同样的种子，改之前的代码
//
// 真人的上限不是拍脑袋定的：同一套量法先量动作库里的真人比赛，再量游戏里的人。
// 一拍该是：等待 → 启动步 → 步伐 → 到位 → 架拍 → 等好的击球点 → 击球 → 回位

using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using Badie.Motion;
using Badie.Rules;

/// <summary>一段连着的动作，每秒 60 格</summary>
sealed class Track
{
    public const double Hz = 60;
    public string Id;
    public readonly List<double> X = new(), Z = new(), Y = new(), Hand = new(), Chest = new();
    public readonly List<double>[] FootX = { new(), new() }, FootZ = { new(), new() }, FootY = { new(), new() };
    public readonly List<bool>[] Down = { new(), new() };
    public readonly List<Quat[]> Rot = new();
    public readonly List<string> Note = new();
    public readonly List<double> Clock = new();
    /// <summary>片段放多快</summary>
    public readonly List<double> Rate = new();
    /// <summary>片段放到离碰球还差多少秒</summary>
    public readonly List<double> Ahead = new();
    /// <summary>比赛的时间放多快（规则里剪快、收慢的那个数）</summary>
    public readonly List<double> Pace = new();
    /// <summary>规则里的那个人在哪</summary>
    public readonly List<double> BodyX = new(), BodyZ = new();
    public int Count => X.Count;
    /// <summary>全身的关节、拍面、球：只在 GAIT_DUMP 时给要看的那几场记</summary>
    public readonly List<float[]> Body = new();

    public void Add(double clock, V3 hips, V3 right, V3 left, bool a, bool b, double hand, double chest, Quat[] rot, string note = null, double bx = 0, double bz = 0)
    {
        Clock.Add(clock);
        X.Add(hips.X);
        Y.Add(hips.Y);
        Z.Add(hips.Z);
        FootX[0].Add(right.X);
        FootZ[0].Add(right.Z);
        FootX[1].Add(left.X);
        FootZ[1].Add(left.Z);
        FootY[0].Add(right.Y);
        FootY[1].Add(left.Y);
        Down[0].Add(a);
        Down[1].Add(b);
        Hand.Add(hand);
        Chest.Add(chest);
        Rot.Add((Quat[])rot.Clone());
        Note.Add(note);
        BodyX.Add(bx);
        BodyZ.Add(bz);
    }

    /// <summary>拍头多高：握拍的手加上拍杆</summary>
    public static Quat Racket;
    public static double Reach;
    public double Tip(int i) => Hand[i] + new V3(0, Reach, 0).Turn(Rot[i][Bone.RightHand] * Racket).Y;

    public double Apart(int i, int j) => Math.Sqrt((X[i] - X[j]) * (X[i] - X[j]) + (Z[i] - Z[j]) * (Z[i] - Z[j]));
    /// <summary>身子多快，米/秒：前后各看两格</summary>
    public double Speed(int i) => i < 2 || i + 2 >= Count ? 0 : Apart(i + 2, i - 2) * Hz / 4;
    public double Raw(int i) => i < 1 ? 0 : Apart(i, i - 1) * Hz;
    /// <summary>这个人的一米是球场上的多少米</summary>
    public double Size = 1;
    /// <summary>蹲着往上起得多快，米/秒（按这个人自己的一米）；不在蹲着就是 0</summary>
    public double Rise(int i) => i < 3 || i + 3 >= Count || Y[i] / Size > 0.7 ? 0 : (Y[i + 3] - Y[i - 3]) * Hz / 6 / Size;
    /// <summary>身子上下多快（米/秒）、上下变得多猛（米/秒²）</summary>
    public double Lift(int i) => (Y[i + 1] - Y[i - 1]) * Hz / 2 / Size;
    /// <summary>脚踝离胯最近有多近（按这个人自己的一米）：腿折得比真人还狠，膝盖就会翻</summary>
    public double Tuck(int i)
    {
        var near = double.MaxValue;
        for (var k = 0; k < 2; k++)
        {
            double dx = FootX[k][i] - X[i], dy = FootY[k][i] - Y[i], dz = FootZ[k][i] - Z[i];
            near = Math.Min(near, Math.Sqrt(dx * dx + dy * dy + dz * dz));
        }
        return near / Size;
    }
    public double Heft(int i) => (Y[i + 2] - 2 * Y[i] + Y[i - 2]) * Hz * Hz / 4 / Size;
    public double Push(int i)
    {
        if (i < 3 || i + 3 >= Count) return 0;
        double ax = X[i + 3] - 2 * X[i] + X[i - 3], az = Z[i + 3] - 2 * Z[i] + Z[i - 3];
        return Math.Sqrt(ax * ax + az * az) * Hz * Hz / 9;
    }
    double floor = -1;
    /// <summary>脚是不是踩稳了：前掌贴着地、几乎不动。真人和游戏里的人用同一个量法</summary>
    public bool Firm(int k, int i)
    {
        if (i < 1 || i + 1 >= Count) return false;
        if (floor < 0)
        {
            var low = FootY[0].Concat(FootY[1]).OrderBy((y) => y).ToList();
            floor = low[low.Count / 20];
        }
        double x = FootX[k][i + 1] - FootX[k][i - 1], z = FootZ[k][i + 1] - FootZ[k][i - 1];
        return FootY[k][i] < floor + 0.04 && Math.Sqrt(x * x + z * z) * Hz / 2 < 0.9;
    }
    /// <summary>踩着的脚蹭了多快</summary>
    public double Slide(int k, int i)
    {
        if (i < 2 || !Down[k][i] || !Down[k][i - 1] || !Down[k][i - 2]) return 0;
        double x = FootX[k][i] - FootX[k][i - 1], z = FootZ[k][i] - FootZ[k][i - 1];
        return Math.Sqrt(x * x + z * z) * Hz;
    }
    /// <summary>骨头转得多快，和一格之内变了多少，弧度/秒</summary>
    public double Spin(int bone, int i) => i < 1 ? 0 : 2 * Math.Acos(Math.Min(1, Math.Abs(Quat.Dot(Rot[i][bone], Rot[i - 1][bone])))) * Hz;
    public double Jerk(int bone, int i)
    {
        if (i < 2) return 0;
        var a = Rot[i][bone] * Rot[i - 1][bone].Inverse();
        var b = Rot[i - 1][bone] * Rot[i - 2][bone].Inverse();
        return 2 * Math.Acos(Math.Min(1, Math.Abs(Quat.Dot(a, b)))) * Hz;
    }
}

/// <summary>接一拍：对手出手 → 自己碰到球 → 对手再出手</summary>
sealed class Take
{
    public Track Track;
    public int From, Hit, Next;
    public string Who = "", Kind = "";
    public bool Fooled, Dive, Human;
    public double Burst = 1, React, Spare, Have, Stretch;
    /// <summary>规则里的人要跑多远</summary>
    public double Planned;

    // 量出来的
    /// <summary>从对手出手到碰球，身子挪了多远</summary>
    public double Far;
    /// <summary>多久以后开始往那边去（秒）</summary>
    public double Late;
    /// <summary>起动以后又离落点远了多少（米）</summary>
    public double Astray;
    /// <summary>偏得最远是哪一帧</summary>
    public int AstrayAt;
    /// <summary>最后 0.3 秒平均多快、在那之前跑动时平均多快</summary>
    public double Rush, Before;
    /// <summary>最快多快、最猛的加速；最猛的那一下离碰球多久（秒，负的 = 碰球前）</summary>
    public double Top, Push, PushAt;
    /// <summary>离落点还远（八十厘米以上）却站住了多久（秒）</summary>
    public double Stall;
    /// <summary>赶路最赶的时候，剩下的路除以剩下的时间；一开始是多少（米/秒）</summary>
    public double Ask, AskFirst;
    /// <summary>对手出手那一刻，画面上的人和规则里的人差多远；刚选过站位没有</summary>
    public double Split;
    public bool Wish;
    /// <summary>碰球的地方离他多远（对手出手那一刻，画面上的人）、多高</summary>
    public double BallX, BallZ, High, Ball;
    /// <summary>上一次自己打完到现在多久；那时在哪：看回位落后多少</summary>
    public int Since = -1;
    public double Rest, Behind;
    /// <summary>碰球那一刻拍面离球多远（米）</summary>
    public double Miss;
    /// <summary>规则里够不着：落点离他多远</summary>
    public bool Lost;
    public double Away;
    /// <summary>到位以后等了多久才打（秒）</summary>
    public double Set;
    /// <summary>拍子举好了多久才打（秒）：只看头顶球</summary>
    public double Raised = -1;
    /// <summary>落地几次；两次落地之间身子最多挪了多远</summary>
    public int Steps;
    public double Stride;
    public int StrideAt;
    /// <summary>打完以后：多久开始挪、一共挪了多远、离该回的地方还差多远</summary>
    public double Leave = -1, Back = -1;
    /// <summary>对手出手前后两脚一起离地多久</summary>
    public double Hop;
    /// <summary>打完收了拍（0.45 秒以后）到对手出手：握拍的手举过胸口多久（秒）；身子走的路比直着走多多少（米）；落地几次</summary>
    public double Waved = -1, Roam = -1;
    /// <summary>同一段时间里，拍头竖得比胸口高出三十厘米（到下巴）以上多久</summary>
    public double Upright;
    public int After;
    /// <summary>对手出手 0.3 秒以后，离击球的站位还有三十厘米以上却慢过每秒 0.9 米：一共多久（秒）；举起拍子又放下：多久（秒）</summary>
    public double Halt, Fake;
    /// <summary>往后（正的 = 离网更远）、往持拍手那边挪了多少（米）</summary>
    public double Retreat, Across;
    /// <summary>跑去接球的路上换了几次片段；两次换片段最近隔了多久（秒，没换两次 = 9）</summary>
    public int Cuts;
    public double Flick = 9;
    /// <summary>胯的朝向来回拧了几次（每次至少 20 度）；两脚都没踩着地、人却在平移：一共多远（米）</summary>
    public int Turns;
    public double Skate;
    /// <summary>一路上放了哪几段、各多久</summary>
    public string Seq = "";
    public double Seconds => (Hit - From) / Track.Hz;

    public void Measure()
    {
        var t = Track;
        Far = t.Apart(Hit, From);
        if (Hit < t.Count)
        {
            (Retreat, Across) = (t.Z[From] - t.Z[Hit], t.X[Hit] - t.X[From]);
            static string Clip(string n) => string.IsNullOrEmpty(n) ? "" : n.Split(' ')[0];
            var last0 = -1;
            var since = From;
            var seq = new StringBuilder();
            for (var i = From + 1; i <= Hit; i++)
                if (i == Hit || Clip(t.Note[i]) != Clip(t.Note[i - 1]))
                {
                    var n0 = t.Note[i - 1] ?? "";
                    seq.Append($"{(n0.Contains(" 因") ? n0.Substring(n0.LastIndexOf(" 因") + 2) : "")}:{Clip(n0)} {(i - since) / Track.Hz:F2}秒 挪{t.Apart(i - 1, since):F1} → ");
                    since = i;
                    if (i == Hit) break;
                    Cuts++;
                    if (last0 >= 0) Flick = Math.Min(Flick, (i - last0) / Track.Hz);
                    last0 = i;
                }
            Seq = seq.ToString();
            double Yaw(int i)
            {
                var f = V3.Front.Turn(t.Rot[i][0]);
                return Math.Atan2(f.X, f.Z);
            }
            double yaw = Yaw(From), was = yaw, top = yaw, low = yaw;
            var way = 0;
            for (var i = From + 1; i <= Hit; i++)
            {
                var d = Yaw(i) - was;
                was += d;
                yaw += d - 2 * Math.PI * Math.Round(d / (2 * Math.PI));
                (top, low) = (Math.Max(top, yaw), Math.Min(low, yaw));
                if (way <= 0 && yaw - low > 0.35) { if (way < 0) Turns++; (way, top) = (1, yaw); }
                else if (way >= 0 && top - yaw > 0.35) { if (way > 0) Turns++; (way, low) = (-1, yaw); }
            }
            for (var i = From + 1; i <= Hit; i++) if (!t.Firm(0, i) && !t.Firm(1, i)) Skate += t.Apart(i, i - 1);
        }
        Late = Seconds;
        Ball = Math.Sqrt((t.X[From] - BallX) * (t.X[From] - BallX) + (t.Z[From] - BallZ) * (t.Z[From] - BallZ));
        Split = Math.Sqrt((t.X[From] - t.BodyX[From]) * (t.X[From] - t.BodyX[From]) + (t.Z[From] - t.BodyZ[From]) * (t.Z[From] - t.BodyZ[From]));
        if (Since >= 0 && Since < From)
        {
            Rest = (From - Since) / Track.Hz;
            double hx = t.X[Since] - t.BodyX[From], hz = t.Z[Since] - t.BodyZ[From], d = Math.Sqrt(hx * hx + hz * hz);
            Behind = ((t.X[From] - t.BodyX[From]) * hx + (t.Z[From] - t.BodyZ[From]) * hz) / Math.Max(0.05, d);
        }
        double gx = t.X[Hit], gz = t.Z[Hit];
        double To(int i) => Math.Sqrt((gx - t.X[i]) * (gx - t.X[i]) + (gz - t.Z[i]) * (gz - t.Z[i]));
        for (var i = From; i < Hit; i++)
        {
            if (i + 2 >= t.Count || i < 2) continue;
            // 往落点靠近得有多快
            if ((To(i - 2) - To(i + 2)) * Track.Hz / 4 < 0.5) continue;
            Late = (i - From) / Track.Hz;
            break;
        }
        var near = double.PositiveInfinity;
        for (var i = From + (int)(0.2 * Track.Hz); i <= Hit; i++)
        {
            near = Math.Min(near, To(i));
            if (To(i) - near > Astray) (Astray, AstrayAt) = (To(i) - near, i);
        }
        var last = Math.Max(From, Hit - (int)(0.3 * Track.Hz));
        Rush = To(last) / Math.Max(0.05, (Hit - last) / Track.Hz);
        var start = From + (int)(0.2 * Track.Hz);
        Before = last > start ? (To(start) - To(last)) / ((last - start) / Track.Hz) : -1;
        for (var i = From; i <= Hit; i++)
        {
            Top = Math.Max(Top, t.Speed(i));
            if (t.Push(i) > Push) (Push, PushAt) = (t.Push(i), (i - Hit) / Track.Hz);
        }
        var still = 0;
        for (var i = start; i < Hit; i++)
        {
            still = t.Speed(i) < 0.35 && To(i) > 0.8 ? still + 1 : 0;
            Stall = Math.Max(Stall, still / Track.Hz);
            var left = (Hit - i) / Track.Hz;
            if (left < 0.2) continue;
            if (i == start) AskFirst = To(i) / left;
            Ask = Math.Max(Ask, To(i) / left);
        }
        var arrive = Hit;
        while (arrive > From && To(arrive) < 0.35) arrive--;
        Set = (Hit - arrive) / Track.Hz;
        if (Kind == "over")
        {
            var up = Hit;
            while (up > From && t.Hand[up] > t.Chest[up] - 0.05) up--;
            Raised = (Hit - up) / Track.Hz;
        }
        var land = From;
        for (var i = From + 1; i <= Hit; i++)
        {
            if (!(t.Firm(0, i) && !t.Firm(0, i - 1)) && !(t.Firm(1, i) && !t.Firm(1, i - 1)) && i != Hit) continue;
            if (i != Hit) Steps++;
            if (t.Apart(i, land) > Stride) (Stride, StrideAt) = (t.Apart(i, land), i);
            land = i;
        }
        for (var i = From + (int)(0.3 * Track.Hz); i < Hit; i++) if (To(i) > 0.3 && t.Speed(i) < 0.9) Halt += 1 / Track.Hz;
        var final = Hit;
        while (final > From && t.Hand[final] > t.Chest[final]) final--;
        for (var i = From; i < final; i++) if (t.Hand[i] > t.Chest[i] + (Kind == "over" ? 0 : 0.12)) Fake += 1 / Track.Hz;
        for (var i = Math.Max(0, From - 6); i <= Math.Min(t.Count - 1, From + 15); i++) if (!t.Firm(0, i) && !t.Firm(1, i)) Hop += 1 / Track.Hz;
        var calm = Hit + (int)(0.45 * Track.Hz);
        if (Next > calm + 0.3 * Track.Hz && Next <= t.Count)
        {
            Waved = Roam = 0;
            for (var i = calm; i < Next; i++)
            {
                if (t.Hand[i] > t.Chest[i]) Waved += 1 / Track.Hz;
                if (t.Tip(i) > t.Chest[i] + 0.3) Upright += 1 / Track.Hz;
                Roam += t.Apart(i, i - 1);
                if ((t.Firm(0, i) && !t.Firm(0, i - 1)) || (t.Firm(1, i) && !t.Firm(1, i - 1))) After++;
            }
            Roam -= t.Apart(calm, Next - 1);
        }
        if (Next > Hit)
        {
            Back = 0;
            Leave = (Next - Hit) / Track.Hz;
            for (var i = Hit; i <= Next && i < t.Count; i++)
            {
                Back = Math.Max(Back, t.Apart(i, Hit));
                if (Leave == (Next - Hit) / Track.Hz && t.Apart(i, Hit) > 0.3) Leave = (i - Hit) / Track.Hz;
            }
        }
    }
}

static class GaitCheck
{
    static Skeleton bones;
    static MoveLibrary moves;
    static Closet closet;

    static int Main(string[] args)
    {
        Console.OutputEncoding = Encoding.UTF8;
        CultureInfo.CurrentCulture = CultureInfo.InvariantCulture;
        Badie.Rules.Style.Pop = true;
        var games = args.Length > 0 ? int.Parse(args[0]) : 6;
        var folder = Web();
        byte[] Pop(string n) => File.ReadAllBytes(Path.Combine(folder, "pop", n + ".bin"));
        var body = Pop("athlete");
        bones = new Skeleton(body);
        bones.PopShapes = new PopShapes(bones);
        bones.Closet = closet = new Closet(new Model(body), (n) => new Model(Pop("wear/" + n)));
        moves = new MoveLibrary(File.ReadAllBytes(Path.Combine(folder, "moves.bin")));
        (Track.Racket, Track.Reach) = (moves.Racket, moves.Reach);
        _ = new Mover(new Figure(bones, Dress(null)), moves);

        var real = Real();
        if (Environment.GetEnvironmentVariable("GAIT_MOVES") != null)
        {
            foreach (var m in moves.Moves)
            {
                if (m.Group == Group.Serve || m.Group == Group.Other) continue;
                var c = moves.Clips[m.S];
                c.Walk(m.T1, out var x1, out var z1);
                var t = m.T1;
                for (; t > m.T0; t -= 0.02) { c.Walk(t, out var x, out var z); if (Math.Sqrt((x - x1) * (x - x1) + (z - z1) * (z - z1)) > 0.35) break; }
                Console.WriteLine($"MOVE {m.Group} {m.Kind} {c.Id} 长 {m.T1 - m.T0:F2} 走 {Math.Sqrt(m.GoX * m.GoX + m.GoZ * m.GoZ):F2} 到位后 {m.T1 - t:F2} 松 {m.Loose:F2} 等 {m.Hold - m.T1:F2} 跳 {m.Jump:F2} 回 {(m.T2 > 0 ? m.T2 - m.T1 : -1):F2}");
            }
            return 0;
        }
        var limit = new Limits(real);
        limit.Say();
        if (args.Length > 2)
        {
            moves = new MoveLibrary(File.ReadAllBytes(args[2]));
            _ = new Mover(new Figure(bones, Dress(null)), moves);
        }
        var all = new List<Take>();
        var frames = new Dictionary<string, Bad>();
        var gate = new object();
        var jobs = new List<(string Name, int Seed, double Rate, double Noise, double Miss, double Place, double Trick, int[] Foes)>();
        foreach (var (name, rate, noise, miss, place, trick, foes) in Levels)
            for (var i = 0; i < games; i++) jobs.Add((name, i, rate, noise, miss, place, trick, foes));
        Parallel.ForEach(jobs, new ParallelOptions { MaxDegreeOfParallelism = Environment.GetEnvironmentVariable("GAIT_ONE") == null ? 4 : 1 }, (j) =>
        {
            var (takes, bad) = Play(j.Name, (uint)(1 + j.Seed), j.Rate, j.Noise, j.Miss, j.Place, j.Trick, j.Foes[j.Seed % j.Foes.Length], limit);
            lock (gate)
            {
                all.AddRange(takes);
                foreach (var (who, b) in bad)
                {
                    if (!frames.TryGetValue(who, out var sum)) frames[who] = sum = new Bad();
                    sum.Add(b);
                }
            }
        });
        // 几场一起跑，先后不定：排好了再看，两次跑出来才一样
        all = all.OrderBy((t) => t.Track.Id, StringComparer.Ordinal).ThenBy((t) => t.From).ToList();
        Report("真人", real.Takes, limit);
        foreach (var g in all.GroupBy((t) => t.Who).OrderBy((g) => g.Key, StringComparer.Ordinal)) Report(g.Key, g.ToList(), limit);
        Report("全部", all, limit);
        Console.WriteLine();
        Console.WriteLine("每一万帧里有几帧不像人：");
        Console.WriteLine($"  {"",-14}{"帧数",8}{"太快",8}{"太猛",8}{"跳一下",8}{"蹭脚",8}{"关节跳",8}{"跳得狠",8}{"弹起来",8}{"拽下去",8}{"窜上去",8}{"折腿",8}");
        foreach (var (who, b) in frames.OrderBy((x) => x.Key, StringComparer.Ordinal)) b.Say(who);
        real.Frames.Say("真人");
        var whole = new Bad();
        foreach (var b in frames.Values) whole.Add(b);
        if (whole.Shown > 0)
        {
            foreach (var side in new[] { "我", "对手" })
            {
                var hit = new long[5];
                foreach (var (who, b) in frames) if (who.EndsWith(side)) for (var i = 0; i < 5; i++) hit[i] += b.Strike[i];
                var sum = Math.Max(1, hit.Sum());
                Console.WriteLine($"碰球前 0.05 秒片段放多快·{side}：<0.6 {hit[0] * 100 / sum}%  0.6–0.85 {hit[1] * 100 / sum}%  0.85–1.2 {hit[2] * 100 / sum}%  1.2–1.6 {hit[3] * 100 / sum}%  >1.6 {hit[4] * 100 / sum}%");
                var swing = new long[5];
                foreach (var (who, b) in frames) if (who.EndsWith(side)) for (var i = 0; i < 5; i++) swing[i] += b.Swing[i];
                var swings = Math.Max(1, swing.Sum());
                Console.WriteLine($"挥拍最后一截放开后是真人的几成速度·{side}：<0.6 {swing[0] * 100 / swings}%  0.6–0.85 {swing[1] * 100 / swings}%  0.85–1.15 {swing[2] * 100 / swings}%  1.15–1.5 {swing[3] * 100 / swings}%  >1.5 {swing[4] * 100 / swings}%（{swings} 拍）");
                var kinds = new Dictionary<string, (long All, long Slow)>();
                foreach (var (who, b) in frames) if (who.EndsWith(side)) foreach (var (k, n) in b.SwingOf) kinds[k] = kinds.TryGetValue(k, out var had) ? (had.All + n.All, had.Slow + n.Slow) : n;
                Console.WriteLine($"  其中慢的（不到八成五）·{side}：" + string.Join("  ", kinds.OrderBy((x) => x.Key, StringComparer.Ordinal).Select((x) => $"{x.Key} {x.Value.Slow}/{x.Value.All}")));
            }
            string Row(double[] x) => string.Join("  ", new[] { "<0.7", "0.7–0.9", "0.9–1.1", "1.1–1.3", "1.3–1.5", "1.5–1.8", ">1.8" }.Select((name, i) => $"{name} {x[i] * 100 / whole.Shown:F0}%"));
            Console.WriteLine($"屏幕上的动作是真人的几倍速（按屏幕上的时间）：{Row(whole.Fast)}");
            Console.WriteLine($"  其中片段自己放多快：{Row(whole.Clip)}");
            Console.WriteLine($"  其中比赛时间放多快：{Row(whole.Tempo)}");
            Console.WriteLine($"  0.1 秒里快慢变了四分之一以上：屏幕上每 10 秒 {whole.Jolts / (whole.Shown / Track.Hz) * 10:F1} 回（片段自己变的 {whole.ClipJolts / (whole.Shown / Track.Hz) * 10:F1}，比赛时间变的 {whole.TempoJolts / (whole.Shown / Track.Hz) * 10:F1}）");
        }
        foreach (var kind in new[] { "蹭脚", "关节", "很猛", "骨头", "起身" , "滑片", "折腿", "折片", "变速" })
            Console.WriteLine($"{kind}都在哪：" + string.Join("，", whole.Where.Where((x) => x.Key.StartsWith(kind)).OrderByDescending((x) => x.Value).ThenBy((x) => x.Key, StringComparer.Ordinal).Take(10).Select((x) => $"{x.Key.Substring(3)} {x.Value * 1e4 / whole.Frames:F1}")));
        // 环境变量 GAIT_SHOW="顶尖-7-我 174.82"：把那一拍前后每三帧打出来
        if (dump != null && show != null)
            File.WriteAllText(dump, "[" + string.Join(",", all.Where((t) => show.Split(';').Contains($"{t.Track.Id} {t.Track.Clock[t.From]:F2}")).Select((t) =>
            {
                int a = Math.Max(0, t.From - 24), b = Math.Min(t.Track.Body.Count - 1, t.Hit + 30);
                return $"{{\"id\":\"{t.Track.Id} {t.Track.Clock[t.From]:F2}\",\"kind\":\"{t.Kind}\",\"from\":{t.From - a},\"hit\":{t.Hit - a},\"miss\":{t.Miss:F3},\"frames\":[{string.Join(",", Enumerable.Range(a, b - a + 1).Select((i) => "[" + string.Join(",", t.Track.Body[i].Select((x) => x.ToString("F3"))) + "]"))}]}}";
            })) + "]");
        if (show != null)
            foreach (var t in all.Where((t) => show.Split(';').Contains($"{t.Track.Id} {t.Track.Clock[t.From]:F2}")))
            {
                Console.WriteLine($"—— {t.Track.Id} {t.Kind} 球在 ({t.BallX:F2}, {t.BallZ:F2}) 高 {t.High:F2}，飞 {t.Have:F2} 秒，拼 {t.Burst:F2}，拍面离球 {t.Miss:F2}");
                var from = Math.Max(0, t.Since >= 0 ? t.Since : t.From - 30);
                for (var i = from; i <= Math.Min(t.Track.Count - 1, t.Hit + 3); i += Environment.GetEnvironmentVariable("GAIT_STEP") is string gs ? int.Parse(gs) : 3)
                    Console.WriteLine($"  {(i - t.From) / Track.Hz,6:F2}{(i <= t.From && i > t.From - 3 ? "*" : i <= t.Hit && i > t.Hit - 3 ? "!" : " ")} 人 ({t.Track.X[i],5:F2},{t.Track.Z[i],5:F2}) 规则 ({t.Track.BodyX[i],5:F2},{t.Track.BodyZ[i],5:F2}) 差 {Math.Sqrt(Math.Pow(t.Track.X[i] - t.Track.BodyX[i], 2) + Math.Pow(t.Track.Z[i] - t.Track.BodyZ[i], 2)):F2} 速 {t.Track.Speed(i),4:F1} 手 {t.Track.Hand[i] - t.Track.Chest[i],5:F2} 踩 {(t.Track.Firm(0, i) ? "右" : "·")}{(t.Track.Firm(1, i) ? "左" : "·")} {t.Track.Note[i]}");
            }
        if (args.Length > 1) Dump(args[1], all.Concat(real.Takes), limit);
        return 0;
    }

    /// <summary>要细看哪几拍；关节存到哪</summary>
    static readonly string show = Environment.GetEnvironmentVariable("GAIT_SHOW"), dump = Environment.GetEnvironmentVariable("GAIT_DUMP");

    /// <summary>名字、能力、按早按晚、漏掉不按、用 WASD 选站位、起跳停顿假动作、对手（Opponents 里第几个）</summary>
    static readonly (string, double, double, double, double, double, int[])[] Levels =
    {
        ("新手", 48, 0.22, 0.12, 0.15, 0, new[] { 0, 1, 2 }),
        ("中等", 70, 0.12, 0.04, 0.5, 0.3, new[] { 3, 4, 5, 6 }),
        ("顶尖", 93, 0.06, 0.01, 0.8, 0.5, new[] { 8, 9, 10, 11, 12, 13, 14 }),
        ("电脑打电脑", 0, 0, 0, 0, 0, new[] { 2, 5, 8, 11, 14 }),
    };

    static Look Dress(Look from) => new Look { Height = from?.Height ?? 1.775, Shape = from?.Shape ?? default, Top = "jersey", Bottom = "widepad" };

    // ———— 真人

    sealed class Human
    {
        public readonly List<Track> Tracks = new();
        public readonly List<Take> Takes = new();
        public readonly Bad Frames = new();
    }

    static Human Real()
    {
        var h = new Human();
        var a = new Figure(bones, Dress(null));
        var pose = new Posture();
        for (var s = 0; s < moves.Clips.Length; s++)
        {
            var c = moves.Clips[s];
            var t = new Track { Id = c.Id };
            var end = c.T0 + c.Times[c.Count - 1] / 240.0;
            for (var x = c.T0; x <= end; x += 1 / Track.Hz)
            {
                c.Sample(x, pose);
                Array.Copy(pose.Q, a.Rot, Figure.Count);
                a.Pos[0] = pose.Hips;
                a.Chain(a.Skeleton.At);
                bool On(int k)
                {
                    for (var i = 0; i < c.Plants[k].Length; i += 2) if (x >= c.Plants[k][i] && x <= c.Plants[k][i + 1]) return true;
                    return false;
                }
                // 游戏里会放到的那几截才算数
                var used = false;
                foreach (var m in moves.Moves) used |= m.S == s && x >= m.T0 - 0.1 && x <= (m.T2 > 0 ? m.T2 : m.T3);
                foreach (var r in moves.Rests) used |= r.S == s && x >= r.From && x <= r.To;
                // 脚踩实了钉的是前掌
                t.Add(x, pose.Hips, a.Pos[Bone.RightToeBase], a.Pos[Bone.LeftToeBase], On(0), On(1), a.Pos[Bone.RightHand].Y, a.Pos[Bone.Chest].Y, pose.Q, used ? "" : null);
            }
            h.Tracks.Add(t);
            foreach (var m in moves.Moves)
            {
                if (m.S != s || m.Group == Group.Serve || m.Group == Group.Other) continue;
                int I(double x) => Math.Clamp((int)Math.Round((x - c.T0) * Track.Hz), 0, t.Count - 1);
                var k = new Take { Track = t, Who = "真人", From = I(m.T0), Hit = I(m.T1), Next = m.T2 > 0 ? I(m.T2) : 0, Kind = KindOf(m.Group), Dive = m.Dive, Have = m.T1 - m.T0 };
                k.Measure();
                h.Takes.Add(k);
            }
        }
        return h;
    }
    static string KindOf(Group g) => g == Group.Over || g == Group.BackOver ? "over" : g == Group.ForeNet || g == Group.BackNet ? "net" : g == Group.DiveBack || g == Group.DiveFore ? "dive" : "mid";
    static string KindOf(Grip g) => g == Grip.Over || g == Grip.Round || g == Grip.BackOver ? "over" : g == Grip.ForeNet || g == Grip.BackNet ? "net" : "mid";

    static double At(List<double> sorted, double p) => sorted.Count == 0 ? 0 : sorted[Math.Clamp((int)Math.Floor(p * (sorted.Count - 1) + 0.5), 0, sorted.Count - 1)];
    static double At(IEnumerable<double> list, double p)
    {
        var l = list.ToList();
        l.Sort();
        return At(l, p);
    }

    /// <summary>真人最多到哪。每一条都是从动作库量的</summary>
    sealed class Limits
    {
        public readonly double Speed, Push, Raw, Slide, Late, Astray, Rush, Stride, Leave, Stall, Ask, Rise, Down, Drop, Up, Kick, Tuck;
        public readonly double[] Jerk = new double[Figure.Count];

        public Limits(Human h)
        {
            var speed = new List<double>();
            var push = new List<double>();
            var raw = new List<double>();
            var slide = new List<double>();
            var rise = new List<double>();
            var lift = new List<double>();
            var heft = new List<double>();
            var tuck = new List<double>();
            var jerk = Enumerable.Range(0, Figure.Count).Select((_) => new List<double>()).ToArray();
            foreach (var t in h.Tracks)
                for (var i = 3; i < t.Count - 3; i++)
                {
                    if (t.Note[i] == null) continue;
                    speed.Add(t.Speed(i));
                    push.Add(t.Push(i));
                    if (t.Rise(i) > 0) rise.Add(t.Rise(i));
                    raw.Add(t.Raw(i));
                    lift.Add(t.Lift(i));
                    heft.Add(t.Heft(i));
                    tuck.Add(t.Tuck(i));
                    for (var k = 0; k < 2; k++) if (t.Slide(k, i) > 0) slide.Add(t.Slide(k, i));
                    for (var b = 0; b < Figure.Count; b++) jerk[b].Add(t.Jerk(b, i));
                }
            foreach (var l in new[] { speed, push, raw, slide, rise, lift, heft, tuck }) l.Sort();
            Tuck = At(tuck, 0.0001);
            // 一万帧里最多只有一帧超过的
            Speed = At(speed, 0.9999);
            Push = At(push, 0.9999);
            Raw = At(raw, 0.9999);
            Slide = At(slide, 0.999);
            Rise = At(rise, 0.999);
            (Down, Up) = (At(lift, 0.0001), At(lift, 0.9999));
            (Drop, Kick) = (At(heft, 0.0001), At(heft, 0.9999));
            for (var b = 0; b < Figure.Count; b++)
            {
                jerk[b].Sort();
                Jerk[b] = At(jerk[b], 0.9999);
            }
            // 一拍一拍的：一百拍里最多一拍
            var far = h.Takes.Where((t) => t.Far > 1 && !t.Dive).ToList();
            Late = At(far.Select((t) => t.Late), 0.99);
            Astray = At(h.Takes.Where((t) => !t.Dive).Select((t) => t.Astray), 0.99);
            Rush = At(far.Where((t) => t.Before >= 0).Select((t) => t.Rush - t.Before), 0.99);
            Stall = At(far.Select((t) => t.Stall), 0.99);
            Ask = At(far.Where((t) => t.AskFirst > 0).Select((t) => t.Ask - t.AskFirst), 0.99);
            Stride = At(h.Takes.Where((t) => !t.Dive).Select((t) => t.Stride), 0.99);
            Leave = At(h.Takes.Where((t) => t.Next > 0 && !t.Dive && (t.Next - t.Hit) / Track.Hz > 0.9).Select((t) => t.Leave), 0.99);
            Console.WriteLine($"真人 {h.Tracks.Count} 段、{h.Takes.Count} 拍、{speed.Count} 帧");
            foreach (var t in h.Tracks) h.Frames.Count(t, this, 0, t.Count);
        }

        public void Say() => Console.WriteLine($"腿最多折到脚踝离胯 {Tuck:F2} 米；真人的上限：最快 {Speed:F2} 米/秒，最猛 {Push:F1} 米/秒²，一帧 {Raw:F2} 米/秒，踩着的脚 {Slide:F3} 米/秒，蹲着起身 {Rise:F2} 米/秒，往下 {Down:F2} 米/秒、{Drop:F0} 米/秒²，往上 {Up:F2} 米/秒、{Kick:F0} 米/秒²；起动最晚 {Late:F2} 秒，走反最多 {Astray:F2} 米，最后 0.3 秒比前面快 {Rush:F2} 米/秒，一步最多 {Stride:F2} 米，半路站住最多 {Stall:F2} 秒，越拖越赶最多 {Ask:F2} 米/秒，打完最晚 {Leave:F2} 秒离开");
    }

    /// <summary>不像人的帧</summary>
    sealed class Bad
    {
        public long Frames, Speed, Push, Raw, Slide, Joint, Hard, Up, Yank, Dart, Fold;
        /// <summary>屏幕上看到的动作是真人的几倍速：按屏幕上的时间分档；一共多少；0.1 秒里快慢变了四分之一以上的有几回</summary>
        public readonly double[] Fast = new double[7], Clip = new double[7], Tempo = new double[7];
        public double Shown, Jolts, ClipJolts, TempoJolts;
        /// <summary>碰球前那 0.05 秒片段放多快：<0.6、0.6–0.85、0.85–1.2、1.2–1.6、>1.6</summary>
        public readonly long[] Strike = new long[5];
        /// <summary>挥拍的最后一截（片段里的时间，默认 0.3 秒）放开以后在屏幕上是真人的几成速度：举着拍等的那几格不算</summary>
        public readonly long[] Swing = new long[5];
        /// <summary>各类球：挥了几拍、其中放开后不到真人八成五速度的几拍</summary>
        public readonly Dictionary<string, (long All, long Slow)> SwingOf = new();
        static int Band(double x) => x < 0.7 ? 0 : x < 0.9 ? 1 : x < 1.1 ? 2 : x < 1.3 ? 3 : x < 1.5 ? 4 : x < 1.8 ? 5 : 6;
        /// <summary>哪根骨头跳的、在什么时候；蹭脚在什么时候</summary>
        public readonly Dictionary<string, long> Where = new();
        void Mark(string key)
        {
            Where.TryGetValue(key, out var n);
            Where[key] = n + 1;
        }
        static string When(Track t, int i)
        {
            var note = t.Note[i];
            if (note.Length == 0) return "";
            var m = System.Text.RegularExpressions.Regex.Match(note, @"^(\w*).*换了([\d.]+) 到(-?[\d.]+)/");
            if (!m.Success) return "";
            double cut = double.Parse(m.Groups[2].Value), at = double.Parse(m.Groups[3].Value);
            var kind = m.Groups[1].Value is "Home" or "Rest" ? m.Groups[1].Value : "挥拍";
            return kind == "挥拍" && Math.Abs(at) < 0.13 ? (at < -0.02 ? "碰球前" : at < 0.025 ? "碰球" : "碰球后") : cut < 0.05 ? "刚换片段" : cut < 0.3 ? "混合中" : (kind != "挥拍" ? kind + "途中" : at < 0 ? "去接球" : "收拍回位") + (Math.Abs(t.Rate[i] - t.Rate[i - 1]) > 0.12 || Math.Abs(t.Rate[i - 1] - t.Rate[i - 2]) > 0.12 ? "·变速" : "");
        }

        public void Count(Track t, Limits o, int from, int to)
        {
            // GAIT_SWING=0.5 GAIT_SWING_OF=Over：改成看头顶球的最后 0.5 秒
            var swingLong = double.TryParse(Environment.GetEnvironmentVariable("GAIT_SWING"), out var asked) ? asked : 0.3;
            var swingOf = Environment.GetEnvironmentVariable("GAIT_SWING_OF") ?? "";
            double swingFrom = 0, swingSum = 0;
            var swingMoved = 0;
            var swingGroup = "";
            var swingRun = 0;
            for (var i = Math.Max(3, from); i < Math.Min(to, t.Count - 3); i++)
            {
                if (t.Note[i] == null) continue;
                Frames++;
                {
                    var near = System.Text.RegularExpressions.Regex.Match(t.Note[i], @"^(?!Home|Rest)\w+/.*到(-?[\d.]+)/") is { Success: true } hit && double.Parse(hit.Groups[1].Value) is < -0.001 and var rel && rel >= -swingLong && t.Note[i].StartsWith(swingOf) ? rel : 1;
                    if (near < 0)
                    {
                        if (swingRun == 0) (swingFrom, swingMoved, swingSum, swingGroup) = (near, 0, 0, t.Note[i][..t.Note[i].IndexOf('/')]);
                        swingRun++;
                        // 举着拍等的那几格不算：只看放开以后挥得多快
                        var went = t.Ahead.Count > i && swingRun > 1 ? (t.Ahead[i] - t.Ahead[i - 1]) * Track.Hz : 0;
                        if (went >= 0.25)
                        {
                            swingMoved++;
                            swingSum += went * (t.Pace.Count > i ? t.Pace[i] : 1);
                        }
                    }
                    else if (swingRun > 0)
                    {
                        if (swingFrom <= -swingLong * 0.67)
                        {
                            var v = swingMoved > 0 ? swingSum / swingMoved : 0;
                            Swing[v < 0.6 ? 0 : v < 0.85 ? 1 : v < 1.15 ? 2 : v < 1.5 ? 3 : 4]++;
                            var of = swingGroup;
                            SwingOf[of] = SwingOf.TryGetValue(of, out var had) ? (had.All + 1, had.Slow + (v < 0.85 ? 1 : 0)) : (1, v < 0.85 ? 1 : 0);
                        }
                        swingRun = 0;
                    }
                }
                // GAIT_FRAMES="顶尖-1-我 16.4 17.3"：这一段每帧打一行，片段放到哪、多快
                if (Environment.GetEnvironmentVariable("GAIT_FRAMES") is { } ask && t.Rate.Count > i && ask.StartsWith(t.Id + " ") && ask.Split(' ') is { Length: 3 } span && t.Clock[i] >= double.Parse(span[1]) && t.Clock[i] <= double.Parse(span[2]))
                    lock (o) Console.WriteLine($"T {t.Clock[i]:F3} ×{t.Rate[i]:F2} 人速 {(i > 0 ? t.Apart(i, i - 1) * Track.Hz : 0):F1} 手高 {t.Hand[i] / t.Size:F2} {t.Note[i]}");
                if (t.Pace.Count > i && t.Rate.Count > i && i >= 7)
                {
                    double Real(int j) => Math.Max(0.05, t.Rate[j]) * t.Pace[j];
                    var w = 1 / Math.Max(0.1, t.Pace[i]);
                    Shown += w;
                    Fast[Band(Real(i))] += w;
                    Clip[Band(Math.Max(0.05, t.Rate[i]))] += w;
                    Tempo[Band(t.Pace[i])] += w;
                    if (System.Text.RegularExpressions.Regex.Match(t.Note[i], @"^(?!Home|Rest)\w+/.*到(-0\.0[0-5])/") is { Success: true }) Strike[t.Rate[i] < 0.6 ? 0 : t.Rate[i] < 0.85 ? 1 : t.Rate[i] < 1.2 ? 2 : t.Rate[i] < 1.6 ? 3 : 4]++;
                    // 换片段的那一下有衔接把速度差接住，不算：只比同一段里相隔 0.1 秒的两格
                    bool Same(int j) => !(System.Text.RegularExpressions.Regex.Match(t.Note[j] ?? "", @"换了([\d.]+)") is { Success: true } age) || double.Parse(age.Groups[1].Value) >= 0.095;
                    bool Jolt(int j) => Same(j) && Math.Abs(Real(j) / Real(j - 6) - 1) > 0.25;
                    if (Jolt(i) && !Jolt(i - 1)) Jolts++;
                    bool Cut(int j) => Same(j) && Math.Abs(Math.Max(0.05, t.Rate[j]) / Math.Max(0.05, t.Rate[j - 6]) - 1) > 0.25;
                    if (Cut(i) && !Cut(i - 1))
                    {
                        ClipJolts++;
                        Mark("变速 " + When(t, i));
                        // GAIT_RATE=1：每回变速打一行，从多快变到多快、在放哪一段
                        if (Environment.GetEnvironmentVariable("GAIT_RATE") != null) lock (o) Console.WriteLine($"R {t.Id} {t.Clock[i]:F2} {t.Rate[i - 6]:F2}→{t.Rate[i]:F2} {When(t, i)} 前 {(t.Note[i - 6] ?? "").Split('｜')[0]} 后 {t.Note[i]}");
                    }
                    bool Warp(int j) => Math.Abs(t.Pace[j] / t.Pace[j - 6] - 1) > 0.25;
                    if (Warp(i) && !Warp(i - 1)) TempoJolts++;
                }
                if (t.Speed(i) > o.Speed) Speed++;
                if (t.Push(i) > o.Push) Push++;
                if (t.Raw(i) > o.Raw) Raw++;
                if (t.Lift(i) < o.Down || t.Heft(i) < o.Drop) Yank++;
                if (t.Lift(i) > o.Up || t.Heft(i) > o.Kick) Dart++;
                // 开场那一秒人还没站好，不算
                if (t.Clock[i] > 1 && t.Tuck(i) < o.Tuck)
                {
                    Fold++;
                    Mark("折腿 " + When(t, i));
                    Mark("折片 " + (t.Note[i] ?? "").Split(' ')[0]);
                    if (Environment.GetEnvironmentVariable("GAIT_FOLD") != null && t.Rate.Count > i) lock (o) Console.WriteLine($"F {t.Id} {t.Clock[i]:F2} {t.Tuck(i):F2}/{o.Tuck:F2} 胯高 {t.Y[i] / t.Size:F2} 右脚 {(t.FootX[0][i] - t.X[i]) / t.Size:F2} {t.FootY[0][i] / t.Size:F2} {(t.FootZ[0][i] - t.Z[i]) / t.Size:F2} {(t.Down[0][i] ? '踩' : '空')} 左脚 {(t.FootX[1][i] - t.X[i]) / t.Size:F2} {t.FootY[1][i] / t.Size:F2} {(t.FootZ[1][i] - t.Z[i]) / t.Size:F2} {(t.Down[1][i] ? '踩' : '空')} {When(t, i)} {t.Note[i]}");
                }
                if (t.Rise(i) > o.Rise)
                {
                    Up++;
                    Mark("起身 " + When(t, i));
                    if (t.Rate.Count > i && Environment.GetEnvironmentVariable("GAIT_UP") != null) lock (o) Console.WriteLine($"U {t.Id} {t.Clock[i]:F2} {t.Rise(i):F2} 高 {t.Y[i] / t.Size:F2} {When(t, i)} ×{t.Rate[i]:F2} {t.Note[i]}");
                }
                if (t.Slide(0, i) > o.Slide || t.Slide(1, i) > o.Slide)
                {
                    Slide++;
                    Mark("蹭脚 " + When(t, i));
                    Mark("滑片 " + (t.Note[i] ?? "").Split(' ')[0]);
                }
                // 比真人最猛的还猛一倍：肉眼看得出来的那种
                for (var b = 0; b < Figure.Count; b++)
                    if (t.Jerk(b, i) > o.Jerk[b] * 2)
                    {
                        Hard++;
                        Mark("很猛 " + When(t, i));
                        if (Environment.GetEnvironmentVariable("GAIT_HARD") != null && t.Rate.Count > i)
                            lock (o) Console.WriteLine($"J {t.Id} {t.Clock[i]:F2} {bones.Names[b]} {t.Jerk(b, i):F1}/{o.Jerk[b]:F1} {When(t, i)} {t.Rate[i - 2]:F2} {t.Rate[i - 1]:F2} {t.Rate[i]:F2} {t.Note[i]}");
                        break;
                    }
                for (var b = 0; b < Figure.Count; b++)
                    if (t.Jerk(b, i) > o.Jerk[b])
                    {
                        Joint++;
                        Mark("关节 " + When(t, i));
                        for (; b < Figure.Count; b++) if (t.Jerk(b, i) > o.Jerk[b]) { Mark("骨头 " + bones.Names[b]); if (Environment.GetEnvironmentVariable("GAIT_JERK") == bones.Names[b] && t.Rate.Count > i) lock (o) Console.WriteLine($"J {t.Id} {t.Clock[i]:F2} {t.Jerk(b, i):F1}/{o.Jerk[b]:F1} {When(t, i)} {t.Rate[i-2]:F2} {t.Rate[i-1]:F2} {t.Rate[i]:F2} {t.Note[i]}"); }
                        break;
                    }
            }
        }
        public void Add(Bad b)
        {
            (Frames, Speed, Push, Raw, Slide, Joint, Hard, Up, Yank, Dart, Fold) = (Frames + b.Frames, Speed + b.Speed, Push + b.Push, Raw + b.Raw, Slide + b.Slide, Joint + b.Joint, Hard + b.Hard, Up + b.Up, Yank + b.Yank, Dart + b.Dart, Fold + b.Fold);
            for (var i = 0; i < Fast.Length; i++) (Fast[i], Clip[i], Tempo[i]) = (Fast[i] + b.Fast[i], Clip[i] + b.Clip[i], Tempo[i] + b.Tempo[i]);
            (Shown, Jolts, ClipJolts, TempoJolts) = (Shown + b.Shown, Jolts + b.Jolts, ClipJolts + b.ClipJolts, TempoJolts + b.TempoJolts);
            for (var i = 0; i < Strike.Length; i++) (Strike[i], Swing[i]) = (Strike[i] + b.Strike[i], Swing[i] + b.Swing[i]);
            foreach (var (k, n) in b.SwingOf) SwingOf[k] = SwingOf.TryGetValue(k, out var had) ? (had.All + n.All, had.Slow + n.Slow) : n;
            foreach (var (k, n) in b.Where)
            {
                Where.TryGetValue(k, out var m);
                Where[k] = m + n;
            }
        }
        public void Say(string who)
        {
            string P(long n) => (n * 1e4 / Math.Max(1, Frames)).ToString("F1").PadLeft(8);
            Console.WriteLine($"  {who,-14}{Frames,8}{P(Speed)}{P(Push)}{P(Raw)}{P(Slide)}{P(Joint)}{P(Hard)}{P(Up)}{P(Yank)}{P(Dart)}{P(Fold)}");
        }
    }

    // ———— 一拍一拍地看

    static readonly (string Name, Func<Take, Limits, bool> Counts, Func<Take, Limits, bool> Bad)[] Checks =
    {
        ("站着不动，过了反应时间才起动", (t, o) => t.Far > 1 && !t.Fooled, (t, o) => t.Late > o.Late),
        ("离落点还远却站住了", (t, o) => t.Far > 1, (t, o) => t.Stall > o.Stall),
        ("越拖越赶：剩下的路要比一开始快得多", (t, o) => t.Far > 1 && t.AskFirst > 0, (t, o) => t.Ask - t.AskFirst > o.Ask),
        ("往反方向走（没被晃）", (t, o) => !t.Fooled && !t.Dive, (t, o) => t.Astray > o.Astray),
        ("前面磨蹭、最后 0.3 秒冲过去", (t, o) => t.Far > 1 && t.Before >= 0, (t, o) => t.Rush - t.Before > o.Rush),
        ("跑得比真人快", (t, o) => true, (t, o) => t.Top > o.Speed),
        ("加速比真人猛", (t, o) => true, (t, o) => t.Push > o.Push),
        ("人平移、脚没迈步", (t, o) => !t.Dive, (t, o) => t.Stride > o.Stride),
        ("来得及却没先到位", (t, o) => t.Spare > 0.12 && t.Far > 0.6, (t, o) => t.Set < 0.1),
        ("头顶球没先架拍", (t, o) => t.Kind == "over", (t, o) => t.Raised < 0.12),
        ("打完不走", (t, o) => t.Next > 0 && !t.Dive && (t.Next - t.Hit) / Track.Hz > 0.9 && t.Planned > 0.8, (t, o) => t.Leave > o.Leave),
    };

    static void Report(string who, List<Take> takes, Limits o)
    {
        var lost = takes.Where((t) => t.Lost).ToList();
        takes = takes.Where((t) => !t.Lost).ToList();
        Console.WriteLine();
        Console.WriteLine($"{who}：{takes.Count} 拍");
        var far = lost.Where((t) => t.Kind == "lost" && t.Away > 1.6).ToList();
        if (far.Count > 0) Console.WriteLine($"  够不着的球（离落点一米六以上）：{far.Count} 个，身子只挪了不到半米的 {far.Count((t) => t.Far < 0.5)} 个（{100.0 * far.Count((t) => t.Far < 0.5) / far.Count:F1}%）");
        foreach (var (name, counts, bad) in Checks)
        {
            var list = takes.Where((t) => counts(t, o)).ToList();
            var n = list.Count((t) => bad(t, o));
            if (list.Count > 0) Console.WriteLine($"  {name}：{n}/{list.Count}（{100.0 * n / list.Count:F1}%）");
        }
        string M(Func<Take, bool> which, Func<Take, double> what)
        {
            var l = takes.Where(which).Select(what).ToList();
            l.Sort();
            return $"{At(l, 0.5):F2}/{At(l, 0.9):F2}/{At(l, 0.99):F2}";
        }
        double Share(Func<Take, bool> which, Func<Take, bool> bad) => 100.0 * takes.Count((t) => which(t) && bad(t)) / Math.Max(1, takes.Count(which));
        Console.WriteLine($"  打完以后（收了拍到对手出手）：手举过胸口 {M((t) => t.Waved >= 0 && !t.Dive, (t) => t.Waved)} 秒，举过 0.15 秒以上的 {Share((t) => t.Waved >= 0 && !t.Dive, (t) => t.Waved > 0.15):F1}%；拍头竖过下巴 {M((t) => t.Waved >= 0 && !t.Dive, (t) => t.Upright)} 秒，0.15 秒以上的 {Share((t) => t.Waved >= 0 && !t.Dive, (t) => t.Upright > 0.15):F1}%；多走 {M((t) => t.Waved >= 0 && !t.Dive, (t) => t.Roam)} 米；落脚 {M((t) => t.Waved >= 0 && !t.Dive, (t) => t.After)} 次");
        foreach (var (what, which) in new (string, Func<Take, bool>)[] { ("飞了 0.9 秒以上的头顶球", (t) => t.Kind == "over" && t.Seconds > 0.9), ("飞了 0.9 秒以上的低球", (t) => !t.Dive && t.Kind != "over" && t.Seconds > 0.9) })
            Console.WriteLine($"  {what} {takes.Count(which)}：没到位却磨蹭 {M(which, (t) => t.Halt)} 秒，0.25 秒以上的 {Share(which, (t) => t.Halt > 0.25):F1}%；到位等 {M(which, (t) => t.Set)} 秒，举着拍等 {M(which, (t) => t.Raised)} 秒；举了又放下 0.1 秒以上的 {Share(which, (t) => t.Fake > 0.1):F1}%");
        if (who == "全部")
        {
            var n = 0;
            var shapes = new Dictionary<string, int>();
            foreach (var t in takes.Where((t) => t.Far > 1))
            {
                var key = System.Text.RegularExpressions.Regex.Replace(t.Seq, @":[^→]*", "");
                shapes.TryGetValue(key, out var c);
                shapes[key] = c + 1;
            }
            foreach (var (k, c) in shapes.OrderByDescending((x) => x.Value).Take(24)) Console.WriteLine($"    形 {c,4} {k}");
            foreach (var g in takes.Where((t) => t.Far > 1).GroupBy((t) => System.Text.RegularExpressions.Regex.Replace(t.Seq, @":[^→]*", "")).Where((g) => g.Count() >= 20).OrderByDescending((g) => g.Count((t) => t.Turns > 1)).Take(8))
                Console.WriteLine($"    拧 {g.Count((t) => t.Turns > 1),4}/{g.Count(),4} {g.Key}");
            if (Environment.GetEnvironmentVariable("GAIT_TURN") != null)
            {
                var want = Environment.GetEnvironmentVariable("GAIT_TURN");
                foreach (var t in takes.Where((t) => t.Far > 1 && t.Turns > 1 && System.Text.RegularExpressions.Regex.Replace(t.Seq, @":[^→]*", "").Trim() == want).Take(8))
                {
                    Console.WriteLine($"    拧例 {t.Who} {t.Track.Id} {t.Track.Clock[t.From]:F2} {t.Kind} 有{t.Seconds:F2}秒 退{t.Retreat:F1} 横{t.Across:F1} 拧{t.Turns}：{t.Seq}");
                    var line = new System.Text.StringBuilder("      朝向");
                    string was = null;
                    var next = t.Track.Clock[t.From];
                    for (var i = t.From; i <= t.Hit; i++)
                    {
                        var word = (t.Track.Note[i] ?? "").Split(' ')[0];
                        if (word != was) { line.Append($" [{word}]"); was = word; }
                        if (t.Track.Clock[i] < next) continue;
                        next += 0.1;
                        var f = V3.Front.Turn(t.Track.Rot[i][0]);
                        line.Append($" {Math.Atan2(f.X, f.Z) * 180 / Math.PI:F0}");
                    }
                    Console.WriteLine(line);
                }
            }
            var shape = Environment.GetEnvironmentVariable("GAIT_SHAPE");
            if (shape != null)
                foreach (var t in takes.Where((t) => t.Far > 1 && System.Text.RegularExpressions.Regex.Replace(t.Seq, @":[^→]*", "").Trim() == shape).Take(14))
                    Console.WriteLine($"    样 {t.Who} {t.Track.Id} {t.Track.Clock[t.From]:F2} {t.Kind} 有{t.Seconds:F2}秒 退{t.Retreat:F1} 横{t.Across:F1}：{t.Seq}");
            foreach (var t in takes.Where((t) => t.Retreat > 1 && t.Cuts >= 2).OrderBy((t) => t.Flick))
            {
                if (n++ >= 12) break;
                Console.WriteLine($"    例 {t.Who} {t.Track.Id} {t.Track.Clock[t.From]:F2} {t.Kind} 有{t.Seconds:F2}秒 退{t.Retreat:F1} 横{t.Across:F1} 拧{t.Turns}：{t.Seq}");
            }
        }
        var dives = takes.Where((t) => t.Dive && t.Hit < t.Track.Count).ToList();
        var flown = takes.Where((t) => t.Seq.Contains(":Dive") && t.Hit < t.Track.Count).ToList();
        if (flown.Count > 0) Console.WriteLine($"  放了鱼跃动作的 {flown.Count}（占 {100.0 * flown.Count / Math.Max(1, takes.Count):F1}%）：离网 4.4 米以外的 {flown.Count((t) => -t.Track.Z[t.Hit] > 4.4)}，3.4–4.4 米的 {flown.Count((t) => -t.Track.Z[t.Hit] > 3.4 && -t.Track.Z[t.Hit] <= 4.4)}，更靠前的 {flown.Count((t) => -t.Track.Z[t.Hit] <= 3.4)}");
        if (dives.Count > 0) Console.WriteLine($"  鱼跃 {dives.Count}（占 {100.0 * dives.Count / Math.Max(1, takes.Count):F1}%）：离网 4.4 米以外的 {dives.Count((t) => -t.Track.Z[t.Hit] > 4.4)}，3.4–4.4 米的 {dives.Count((t) => -t.Track.Z[t.Hit] > 3.4 && -t.Track.Z[t.Hit] <= 4.4)}，更靠前的 {dives.Count((t) => -t.Track.Z[t.Hit] <= 3.4)}");
        foreach (var (what, which) in new (string, Func<Take, bool>)[] { ("退到左后", (t) => t.Retreat > 1 && t.Across > 0.4), ("退到右后", (t) => t.Retreat > 1 && t.Across < -0.4), ("直着退", (t) => t.Retreat > 1 && Math.Abs(t.Across) <= 0.4), ("往网前", (t) => t.Retreat < -1) })
            Console.WriteLine($"  {what} {takes.Count(which)}：换片段 {takes.Where(which).Select((t) => (double)t.Cuts).DefaultIfEmpty().Average():F2} 次，两次以上 {Share(which, (t) => t.Cuts > 1):F1}%，0.3 秒里连换 {Share(which, (t) => t.Flick < 0.3):F1}%；胯来回拧 {takes.Where(which).Select((t) => (double)t.Turns).DefaultIfEmpty().Average():F2} 次，两次以上 {Share(which, (t) => t.Turns > 1):F1}%；一步最多挪 {M(which, (t) => t.Stride)}；没踩着地平移 {M(which, (t) => t.Skate)}；最快 {M(which, (t) => t.Top)}；均速 {M(which, (t) => t.Far / Math.Max(0.1, t.Seconds))}");
        Console.WriteLine($"  跑一米以上的（中位/九成/最差一成里的一成）：起动 {M((t) => t.Far > 1, (t) => t.Late)} 秒，最快 {M((t) => t.Far > 1, (t) => t.Top)}，最后 0.3 秒 {M((t) => t.Far > 1, (t) => t.Rush)}，之前 {M((t) => t.Far > 1 && t.Before >= 0, (t) => t.Before)}，到位等 {M((t) => t.Far > 1, (t) => t.Set)} 秒，和规则里的人差 {M((t) => t.Far > 1, (t) => t.Split)} 米，步数 {M((t) => t.Far > 1, (t) => t.Steps)}，启动步腾空 {M((t) => true, (t) => t.Hop)} 秒，走反 {M((t) => true, (t) => t.Astray)} 米，拍面离球 {M((t) => true, (t) => t.Miss * 100)} 厘米");
    }

    static void Dump(string file, IEnumerable<Take> takes, Limits o)
    {
        using var w = new StreamWriter(file, false, new UTF8Encoding(true));
        w.WriteLine("who,game,clock,kind,human,have,far,planned,late,astray,rush,before,top,push,pushat,stall,ask,askfirst,lost,away,miss,rest,behind,split,wish,ball,high,set,raised,steps,stride,leave,back,hop,burst,react,spare,stretch,dive,fooled,waved,roam,after,halt,fake,hx,hz,fx,fz,flags,ruled,rulegap,note");
        foreach (var t in takes)
        {
            var flags = string.Join("|", Checks.Select((c, i) => (c, i)).Where((x) => x.c.Counts(t, o) && x.c.Bad(t, o)).Select((x) => x.i));
            w.WriteLine(string.Join(",", t.Who, t.Track.Id, $"{t.Track.Clock[t.From]:F2}", t.Kind, t.Human ? 1 : 0, $"{t.Seconds:F2}", $"{t.Far:F2}", $"{t.Planned:F2}", $"{t.Late:F2}", $"{t.Astray:F2}", $"{t.Rush:F2}", $"{t.Before:F2}", $"{t.Top:F2}", $"{t.Push:F1}", $"{t.PushAt:F2}", $"{t.Stall:F2}", $"{t.Ask:F2}", $"{t.AskFirst:F2}", t.Lost ? 1 : 0, $"{t.Away:F2}", $"{t.Miss:F3}", $"{t.Rest:F2}", $"{t.Behind:F2}", $"{t.Split:F2}", t.Wish ? 1 : 0, $"{t.Ball:F2}", $"{t.High:F2}", $"{t.Set:F2}", $"{t.Raised:F2}", t.Steps, $"{t.Stride:F2}", $"{t.Leave:F2}", $"{t.Back:F2}", $"{t.Hop:F2}", $"{t.Burst:F2}", $"{t.React:F2}", $"{t.Spare:F2}", $"{t.Stretch:F2}", t.Dive ? 1 : 0, t.Fooled ? 1 : 0, $"{t.Waved:F2}", $"{t.Roam:F2}", t.After, $"{t.Halt:F2}", $"{t.Fake:F2}", $"{(t.Hit < t.Track.Count ? t.Track.X[t.Hit] : 0):F2}", $"{(t.Hit < t.Track.Count ? t.Track.Z[t.Hit] : 0):F2}", $"{t.Track.X[t.From]:F2}", $"{t.Track.Z[t.From]:F2}", flags, $"{Math.Sqrt(Math.Pow(t.Track.BodyX[Math.Min(t.Hit, t.Track.Count - 1)] - t.Track.BodyX[t.From], 2) + Math.Pow(t.Track.BodyZ[Math.Min(t.Hit, t.Track.Count - 1)] - t.Track.BodyZ[t.From], 2)):F2}", $"{Math.Sqrt(Math.Pow(t.Track.BodyX[Math.Min(t.Hit, t.Track.Count - 1)] - t.BallX, 2) + Math.Pow(t.Track.BodyZ[Math.Min(t.Hit, t.Track.Count - 1)] - t.BallZ, 2)):F2}", (t.Track.Note[Math.Max(t.From, t.Hit - 1)] + $"｜步 {(t.Hit - t.StrideAt) / Track.Hz:F2} " + t.Track.Note[Math.Max(t.From, Math.Min(t.StrideAt, t.Hit - 1))]).Replace(',', ' ')));
        }
    }

    // ———— 打一场

    static Match Open(string level, uint seed, double rate, int foe, out Look mine, out int? style)
    {
        var o = RosterRules.Opponents;
        var random = new Seeded(seed * 7919 + (uint)foe).Next;
        if (rate == 0)
        {
            var a = o[(foe + 3 + seed) % o.Length];
            mine = a.Look;
            style = a.Style;
            return new Match(o[foe], new Options { Random = random, Demo = a, Target = 7 });
        }
        var p = RosterRules.Roster[seed % 2 == 0 ? 0 : (int)(seed % (uint)RosterRules.Roster.Length)];
        mine = p.Look;
        style = p.Style;
        return new Match(o[foe], new Options { Random = random, Target = 7, Hand = p.Hand, Human = RosterRules.HumanSkill(RatingsRules.Level(p.Ratings, rate), p.Id) });
    }

    static (List<Take>, Dictionary<string, Bad>) Play(string level, uint seed, double rate, double noise, double miss, double place, double trick, int foe, Limits limit)
    {
        var m = Open(level, seed, rate, foe, out var mine, out var style);
        // GAIT_STYLE：两边都按这个风格挑动作，新加一位球员的动作时拿来量
        var forced = int.TryParse(Environment.GetEnvironmentVariable("GAIT_STYLE"), out var fs) ? fs : (int?)null;
        var tag = $"{level}-{seed}";
        var dice = new Seeded(seed * 31 + 5).Next;
        var people = new[]
        {
            new Mover(new Figure(bones, Dress(mine)), moves, new Seeded(seed + 100).Next) { Style = forced ?? style },
            new Mover(new Figure(bones, Dress(m.Rival.Look)), moves, new Seeded(seed + 200).Next) { Style = forced ?? m.Rival.Style },
        };
        var tracks = new[] { new Track { Id = tag + "-我" }, new Track { Id = tag + "-对手" } };
        var takes = new List<Take>();
        var open = new Take[2];
        var struck = new Take[2];
        var bad = new Dictionary<string, Bad>();
        var start = new[] { 0, 0 };
        var hits = new[] { -1, -1 };
        var pilot = new Pilot(dice, noise, miss, place, trick);
        Phase was = Phase.Ready;

        Fighter F(int i) => i == 0 ? m.Me : m.Foe;
        string Who(int i) => rate == 0 ? level : level + (i == 0 ? "·我" : "·对手");
        void Record(int i)
        {
            var a = people[i].Figure;
            var f = F(i);
            var size = Math.Abs(a.RootScale.Y);
            V3 Court(in V3 p) => new V3(p.X * -f.Side * f.Body.Hand * size, p.Y * size, p.Z * -f.Side * size);
            tracks[i].Rate.Add(people[i].Speed);
            tracks[i].Ahead.Add(people[i].ToHit);
            tracks[i].Pace.Add(PaceRules.Pace(m));
            tracks[i].Size = size;
            tracks[i].Add(m.Clock, Court(a.Pos[0]), Court(a.Pos[Bone.RightToeBase]), Court(a.Pos[Bone.LeftToeBase]), people[i].Planted(0), people[i].Planted(1), a.Pos[Bone.RightHand].Y * size, a.Pos[Bone.Chest].Y * size, a.Rot, people[i].Playing ?? "", f.Body.R * f.Side, f.Body.D * f.Side);
            if (dump == null || show == null || !show.Contains(tracks[i].Id + " ")) return;
            var all = new List<float>();
            void Put(in V3 p) => all.AddRange(new[] { (float)p.X, (float)p.Y, (float)p.Z });
            foreach (var p in a.Pos) Put(Court(p));
            Put(Court(a.Sweet(moves.Reach / Style.Size)));
            Put(new V3(m.ShuttleP.X, m.ShuttleP.Y, m.ShuttleP.Z));
            tracks[i].Body.Add(all.ToArray());
        }
        void Cut(int i)
        {
            var who = Who(i);
            if (!bad.TryGetValue(who, out var b)) bad[who] = b = new Bad();
            b.Count(tracks[i], limit, start[i], tracks[i].Count);
        }

        for (var n = 0; n < 60 * 1200 && m.Phase != Phase.Over; n++)
        {
            m.Step(1.0 / 120);
            m.Step(1.0 / 120);
            foreach (var e in m.Take())
            {
                // 落地了还没碰到：没接着的那一拍
                if (e.Kind == EventKind.Bounce && open[e.Side == 1 ? 1 : 0] is Take gone)
                {
                    var k = e.Side == 1 ? 1 : 0;
                    open[k] = null;
                    gone.Hit = tracks[k].Count;
                    gone.Lost = true;
                    if (gone.Hit - gone.From > 12) takes.Add(gone);
                }
                if (e.Kind != EventKind.Hit) continue;
                var i = e.Side == 1 ? 0 : 1;
                people[i].Struck(e.P, m.Clock);
                hits[i] = tracks[i].Count;
                // 打的人：这一拍接完了；上一次打完的那个人，回位也到头了
                if (open[i] != null)
                {
                    open[i].Hit = tracks[i].Count;
                    takes.Add(open[i]);
                    struck[i] = open[i];
                    open[i] = null;
                }
                var j = 1 - i;
                if (struck[j] != null)
                {
                    struck[j].Next = tracks[j].Count;
                    struck[j] = null;
                }
                var f = F(j);
                var wished = rate > 0 && j == 0 && pilot.Chosen;
                var land = BodyRules.ToLocal(f.Side, m.Flight.Land);
                var away = Math.Sqrt((land.R - f.Body.R) * (land.R - f.Body.R) + (land.D - f.Body.D) * (land.D - f.Body.D));
                open[j] = f.Contact == null ? new Take { Track = tracks[j], From = tracks[j].Count, Who = Who(j), Kind = "lost", Fooled = f.Fooled || f.Decoy != null || f.Bet < 0, React = f.React, Away = away } : null;
                if (f.Contact is Contact c)
                    open[j] = new Take
                    {
                        Since = hits[j], Wish = wished, BallX = c.P.X, BallZ = c.P.Z, High = c.P.Y,
                        Track = tracks[j], From = tracks[j].Count, Who = Who(j), Kind = f.Dive ? "dive" : KindOf(c.Grip), Human = j == 0 && rate > 0, Dive = f.Dive, Fooled = f.Fooled || f.Decoy != null || f.Bet < 0,
                        Burst = f.Burst, React = f.React, Have = c.T, Away = away, Spare = c.Spare, Stretch = c.Stretch, Planned = Math.Sqrt((c.Spot.R - f.Body.R) * (c.Spot.R - f.Body.R) + (c.Spot.D - f.Body.D) * (c.Spot.D - f.Body.D)),
                    };
            }
            if (rate > 0) pilot.Act(m);
            // 两分之间切镜头，不算
            if (m.Phase == Phase.Ready && was != Phase.Ready)
                for (var i = 0; i < 2; i++)
                {
                    Cut(i);
                    tracks[i] = new Track { Id = tracks[i].Id };
                    start[i] = 0;
                    hits[i] = -1;
                    open[i] = struck[i] = null;
                }
            was = m.Phase;
            for (var i = 0; i < 2; i++)
            {
                people[i].Update(1.0 / 60, m, F(i));
                people[i].Steps.Clear();
                if (struck[i] != null && struck[i].Hit == tracks[i].Count) struck[i].Miss = people[i].Miss ?? 0;
                Record(i);
            }
        }
        for (var i = 0; i < 2; i++) Cut(i);
        foreach (var t in takes) t.Measure();
        return (takes, bad);
    }

    /// <summary>假人：看着球按，差几十毫秒；有时忘了按、选站位、起跳、停顿</summary>
    sealed class Pilot
    {
        readonly Func<double> r;
        readonly double noise, miss, place, trick;
        double seen = -1, off;
        bool skip, jump, pause, chose;
        /// <summary>这一回合选了站位</summary>
        public bool Chosen;
        int wait;

        public Pilot(Func<double> r, double noise, double miss, double place, double trick) => (this.r, this.noise, this.miss, this.place, this.trick) = (r, noise, miss, place, trick);

        public void Act(Match m)
        {
            if (m.Phase == Phase.Ready)
            {
                if (m.Server != 1 || m.Serving != null || m.Wait > 0.3 || wait++ < 30) return;
                wait = 0;
                m.Press(r() < 0.6 ? Intent.Soft : Intent.Deep, r() * 2 - 1);
                return;
            }
            if (m.Phase != Phase.Rally) return;
            if (m.Hitter == 1)
            {
                if (m.Since < 0.25) chose = Chosen = false;
                else if (!chose)
                {
                    chose = true;
                    if (Chosen = r() < place) m.Place(InputRules.StandAt(new Dir(Math.Floor(r() * 3) - 1, Math.Floor(r() * 3) - 1)));
                }
                return;
            }
            if (seen != m.HitAt)
            {
                seen = m.HitAt;
                off = (r() + r() - 1) * noise;
                skip = r() < miss;
                jump = r() < trick;
                pause = r() < trick * 0.4;
            }
            if (m.Me.Swing != null || m.Me.Contact is not Contact c || skip) return;
            if (jump && m.CanJump)
            {
                jump = false;
                m.Jump();
                return;
            }
            var left = c.T - m.Since;
            if (pause && left < 0.16 && m.CanPause)
            {
                pause = false;
                m.Pause(r() < 0.5 ? -0.9 : 0.9);
                return;
            }
            if (left > 0.02 - off) return;
            var roll = r();
            var intent = c.P.Y > 2.05 ? (roll < 0.5 || c.Leap ? Intent.Attack : roll < 0.75 ? Intent.Soft : Intent.Deep) : roll < 0.45 ? Intent.Soft : roll < 0.9 ? Intent.Deep : Intent.Attack;
            m.Press(intent, m.Foe.Body.R > 0.25 ? 0.8 : m.Foe.Body.R < -0.25 ? -0.8 : r() * 2 - 1);
        }
    }

    static string Web()
    {
        for (var d = new DirectoryInfo(AppContext.BaseDirectory); d != null; d = d.Parent)
        {
            var folder = Path.Combine(d.FullName, "web", "public", "game");
            if (Directory.Exists(folder)) return folder;
        }
        throw new Exception("找不到 web/public/game");
    }
}
