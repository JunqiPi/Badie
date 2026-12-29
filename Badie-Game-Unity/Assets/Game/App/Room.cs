using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using Badie.Rules;

namespace Badie.App
{
#if !BADIE_CN
    /// <summary>对面那个真人：报上来的名字和一身穿戴</summary>
    public sealed class Friend
    {
        public string Name = "";
        public Outfit Outfit = new();
    }

#endif

    /// <summary>打到哪了：自己几分、对方几分、该不该自己发球。N：和这个朋友打到第几场了，一场换一个人先发球</summary>
    public struct Going
    {
        public int Me, Foe, N;
        public bool Mine;
    }

#if !BADIE_CN
    /// <summary>正在打的这一场，存在手机里：App 被关掉，30 秒内再打开还能回来</summary>
    public sealed class Seat
    {
        public string Code = "", Id = "";
        public bool Host;
        /// <summary>最后一次还在的时候，从 1970 年起几秒</summary>
        public double At;
        /// <summary>配对打的那一场（排位、普通对战）；和朋友打是空的</summary>
        public string Duel = "", Name = "";
        public int Level;
        public bool Casual;

        public string Pack() => Json.Write(Json.Of(("code", Code), ("id", Id), ("host", Host), ("at", At), ("duel", Duel), ("name", Name), ("level", Level), ("casual", Casual)));
        /// <summary>刚才有没有一场没打完的。对方只等那么久，过了就算了</summary>
        public static Seat Unpack(string text)
        {
            var o = Json.Read(text);
            if (o == null || !Room.IsCode(o.Text("code"))) return null;
            var s = new Seat { Code = o.Text("code"), Id = o.Text("id"), Host = o.Flag("host"), At = o.Num("at"), Duel = o.Text("duel"), Name = o.Text("name"), Level = o.Int("level", 1), Casual = o.Flag("casual") };
            return Room.Today - s.At < Room.Patience ? s : null;
        }
    }

    public enum SaidKind { Unknown, Again, Say, Wire }
    /// <summary>编了号、丢了会补的那些话：球场上的事、再来一场、说一句</summary>
    public struct Said
    {
        public SaidKind K;
        /// <summary>说第几句</summary>
        public int Line;
        public Wire Wire;
    }

    /// <summary>房间里发生的事，都在主线程上叫</summary>
    public interface IRoom
    {
        /// <summary>对方进来了。target：打到几分，听开房间的人的</summary>
        void Joined(Friend friend, int target);
        /// <summary>连着的断了。me：是自己这边走开太久或者断了网</summary>
        void Left(bool me);
        /// <summary>房间里已经有两个人了</summary>
        void Full();
        void Failed();
        void Again();
        void Wire(in Wire w);
        void Lag(double seconds);
        /// <summary>对方说了第几句</summary>
        void Say(int n);
        /// <summary>对方断开又回来了，要接着打。fresh：刚回来（不是同一次又问一遍）。返回现在的比分；这边没在打就返回空</summary>
        Going? Back(bool fresh);
        /// <summary>自己回来了，对方告诉我打到哪</summary>
        void Resumed(Friend friend, int target, Going now);
        /// <summary>几秒没听到对方的动静了；0 = 正常</summary>
        void Quiet(int seconds);
        /// <summary>记住（或者忘掉）自己的位子；空的 = 忘掉</summary>
        void Sit(string seat);
    }

    /// <summary>
    /// 两个人的房间。对应网页的 online.ts，消息一个字段都不能差：手机和网页要能互相打。不碰 Unity。
    /// 切到后台 = 网页切走标签；App 被关掉再打开 = 网页刷新
    /// </summary>
    public sealed class Room
    {
        /// <summary>说到第几版：对方还是旧的，就别说他听不懂的话</summary>
        const int Version = 2;
        /// <summary>断了线等多久，秒。一场加起来最多等 75 秒，拖着不打的人占不到便宜</summary>
        public const double Patience = 30;
        const double Budget = 75;
        /// <summary>等了这么久，就可以自己决定不等了</summary>
        public const int Enough = 10;

        static readonly Stopwatch watch = Stopwatch.StartNew();
        static double Now => watch.Elapsed.TotalSeconds;
        /// <summary>手机睡着的时候秒表会停，走开多久要看日历上的钟</summary>
        public static double Today => (DateTime.UtcNow - DateTime.UnixEpoch).TotalSeconds;

        /// <summary>怎么连：(房间号, 收到的话, 连上了, 连不上)</summary>
        public delegate IPipe Connect(string code, Action<object> hear, Action up, Action down);

        const string letters = "abcdefghjkmnpqrstuvwxyz23456789";
        public static string NewCode()
        {
            var b = new byte[8];
            using (var r = RandomNumberGenerator.Create()) r.GetBytes(b);
            var s = new StringBuilder(8);
            foreach (var n in b) s.Append(letters[n % letters.Length]);
            return s.ToString();
        }
        public static bool IsCode(string s)
        {
            if (s is not { Length: 8 }) return false;
            foreach (var c in s) if (c is not (>= 'a' and <= 'z' or >= '2' and <= '9')) return false;
            return true;
        }

        public readonly string Code;
        public readonly bool Host;
        /// <summary>这一场还在打：打完了再走，就不用回来了</summary>
        public bool Playing;
        public bool Gone { get; private set; }

        readonly IPipe pipe;
        readonly string id;
        readonly IRoom on;
        readonly Friend me;
        readonly Seat duel;
        int target;
        string other;
        double heard, beat, nudged;
        Line<Said> line;
        int was;
        /// <summary>切到后台是什么时候；0 = 正看着</summary>
        double away;
        /// <summary>对方说到第几版</summary>
        int theirs = 1;
        /// <summary>这一场已经等了对方多少秒</summary>
        double waited;
        /// <summary>回来的：这一次的号。对方答了就空</summary>
        string back;
        string lastBack = "";
        double said = -9;

        /// <summary>seat：App 重新打开以后回来接着打；duel：配对的那一场，记在位子里</summary>
        public Room(string code, bool host, Friend me, int target, IRoom on, Connect connect, Seat seat = null, Seat duel = null)
        {
            (Code, Host, this.me, this.target, this.on) = (code, host, me, target, on);
            id = seat != null ? seat.Id : NewCode();
            back = seat != null ? NewCode() : null;
            this.duel = duel ?? (seat is { Duel: { Length: > 0 } } ? seat : null);
            line = Fresh();
            beat = nudged = Now;
            pipe = connect(code, Hear, () => Hello(false), () =>
            {
                if (other == null && !Gone) on.Failed();
            });
        }
        Line<Said> Fresh() => new(s => pipe.Send(Talk.Write(s)), s => s.K is SaidKind.Again or SaidKind.Say || (s.K == SaidKind.Wire && s.Wire.K is WireKind.Serve or WireKind.Hit or WireKind.Point), () => Now);

        /// <summary>每帧叫一次</summary>
        public void Tick()
        {
            // 走了以后还要叫几下，让“再见”之前到的话清掉
            pipe.Tick();
            if (Gone) return;
            if (Now - beat >= 2.5)
            {
                beat = Now;
                if (other == null)
                {
                    if (!Host || back != null) Hello(false);
                }
                else
                {
                    Mark();
                    pipe.Send(Json.Of(("k", "ping"), ("t", Now)));
                    if (Now - heard > Math.Max(6, Math.Min(Patience, Budget - waited))) Lost(!pipe.Open);
                }
            }
            if (Now - nudged >= 0.12)
            {
                nudged = Now;
                Nudge();
            }
        }

        void Mark() => on.Sit(!Playing ? "" : new Seat { Code = Code, Host = Host, Id = id, At = Today, Duel = duel?.Duel ?? "", Name = duel?.Name ?? "", Level = duel?.Level ?? 1, Casual = duel?.Casual ?? false }.Pack());

        /// <summary>切到后台、锁屏、来电话（true），回来（false）。走开得比对方肯等的还久，这一场已经没了</summary>
        public void Look(bool gone)
        {
            if (Gone) return;
            if (gone)
            {
                away = Today;
                if (other == null) return;
                // 系统可能从此不再叫醒我们：先把位子记下，马上告诉对方在等人
                Mark();
                if (theirs >= 2) pipe.Send(Json.Of(("k", "away")));
                return;
            }
            var long_ = away > 0 ? Today - away : 0;
            away = 0;
            if (other != null && long_ > Patience)
            {
                Lost(true);
                return;
            }
            heard = Now;
            // 睡了一会儿，旧的连接多半已经被系统掐了
            if (long_ > 2) pipe.Renew();
        }

        /// <summary>没说收到的再发一遍；对方太久没动静就说一声</summary>
        void Nudge()
        {
            if (other == null) return;
            line.Nudge();
            var still = Now - heard > 4 ? (int)Math.Floor(Now - heard) : 0;
            if (still == was) return;
            if (still == 0) waited += was;
            on.Quiet(was = still);
        }

        void Hello(bool answer)
        {
            if (Gone) return;
            var m = Json.Of(("k", "hello"), ("from", id), ("name", me.Name), ("outfit", Talk.Wear(me.Outfit)), ("target", target), ("answer", answer), ("v", Version));
            if (back != null) m["back"] = back;
            pipe.Send(m);
        }

        void Hear(object m)
        {
            if (Gone || m is not Dictionary<string, object> || !Talk.Finite(m)) return;
            var k = m.Text("k");
            var from = m.Text("from");
            switch (k)
            {
                case "hello":
                {
                    if (other != null && other != from)
                    {
                        if (Host) pipe.Send(Json.Of(("k", "full"), ("to", from)));
                        return;
                    }
                    theirs = Math.Max(1, m.Int("v", 1));
                    var again = m.Text("back");
                    if (again != "" && other != null)
                    {
                        Welcome(again);
                        return;
                    }
                    // 两个人同时断开了：谁也不知道打到哪，不接
                    if (again != "" || back != null) return;
                    heard = Now;
                    var first = other == null;
                    other = from;
                    if (!m.Flag("answer")) Hello(true);
                    if (!Host) target = Aim(m);
                    if (first) on.Joined(Who(m), target);
                    return;
                }
                case "full":
                    if (m.Text("to") == id) on.Full();
                    return;
                case "state":
                {
                    if (back == null) return;
                    back = null;
                    other = from;
                    theirs = Version;
                    heard = Now;
                    // 分数是说话的人在前
                    var s = m.List("score");
                    int At(int i) => i < s.Count && s[i] is double d ? (int)Math.Max(0, Math.Min(30, Math.Floor(d))) : 0;
                    var n = m.Has("n") ? Math.Max(0, (int)Math.Floor(m.Num("n", 1))) : 1;
                    target = Aim(m);
                    on.Resumed(Who(m), target, new Going { Me = At(1), Foe = At(0), Mine = !m.Flag("mine"), N = n == 0 ? 1 : n });
                    return;
                }
            }
            if (other == null) return;
            if (k == "away")
            {
                // 对方切走了或者关了：马上让这边知道在等，等的时间照算
                heard = Math.Min(heard, Now - 5);
                return;
            }
            heard = Now;
            switch (k)
            {
                case "ping":
                    pipe.Send(Json.Of(("k", "pong"), ("t", m.Num("t"))));
                    return;
                case "pong":
                    line.Time(Now - m.Num("t"));
                    on.Lag(line.Lag);
                    return;
                case "bye":
                    Lost();
                    return;
            }
            // 处理一条可能会换房间、换传话筒：先抄出来
            foreach (var x in line.Hear(Talk.Read(m)).ToArray())
            {
                if (x.K == SaidKind.Again) on.Again();
                else if (x.K == SaidKind.Say)
                {
                    // 刷屏的不理
                    if (Now - said > 0.8) on.Say(x.Line);
                    said = Now;
                }
                else if (x.K == SaidKind.Wire) on.Wire(x.Wire);
                if (Gone) return;
            }
        }
        static int Aim(object m) => m.Int("target") is var t and (5 or 11 or 21) ? t : 11;
        static Friend Who(object m)
        {
            var name = m.Text("name");
            return new Friend { Name = name.Length > 20 ? name.Substring(0, 20) : name, Outfit = Talk.Dress(m.At("outfit")) };
        }

        /// <summary>对方断开又回来了：把比分告诉他，两边都从下一个发球接着打。话从头编号</summary>
        void Welcome(string back)
        {
            if (on.Back(back != lastBack) is not { } now) return;
            lastBack = back;
            heard = Now;
            line = Fresh();
            pipe.Send(Json.Of(("k", "state"), ("from", id), ("name", me.Name), ("outfit", Talk.Wear(me.Outfit)), ("target", target), ("score", new[] { now.Me, now.Foe }), ("mine", now.Mine), ("n", now.N)));
        }

        /// <summary>不等了</summary>
        public void GiveUp() => Lost();

        /// <summary>说一句（第几句）</summary>
        public void Say(int n)
        {
            if (other != null && theirs >= 2) line.Send(new Said { K = SaidKind.Say, Line = n });
        }
        public bool Chatty => theirs >= 2;
        public void Again() => line.Send(new Said { K = SaidKind.Again });
        public void Send(in Wire w) => line.Send(new Said { K = SaidKind.Wire, Wire = w });

        void Lost(bool me = false)
        {
            if (Gone) return;
            Shut();
            on.Left(me);
        }
        /// <summary>自己走：告诉对方一声</summary>
        public void Quit()
        {
            if (Gone) return;
            pipe.Send(Json.Of(("k", "bye")));
            Shut();
        }
        void Shut()
        {
            Gone = true;
            on.Sit("");
            pipe.Close();
        }
    }

    /// <summary>房间里的话 ↔ JSON。字段名、省不省略都照网页的 match.ts 和 line.ts</summary>
    public static class Talk
    {
        /// <summary>JumpSmash ↔ 'jump-smash'</summary>
        sealed class Names<E> where E : struct, Enum
        {
            readonly Dictionary<string, E> read = new();
            readonly Dictionary<E, string> write = new();
            public Names()
            {
                foreach (E e in Enum.GetValues(typeof(E)))
                {
                    var b = new StringBuilder();
                    foreach (var c in e.ToString())
                    {
                        if (char.IsUpper(c) && b.Length > 0) b.Append('-');
                        b.Append(char.ToLowerInvariant(c));
                    }
                    read[b.ToString()] = e;
                    write[e] = b.ToString();
                }
            }
            public string this[E e] => write[e];
            public bool Read(object o, string key, out E e) => read.TryGetValue(o.Text(key), out e);
        }
        static readonly Names<Stroke> strokes = new();
        static readonly Names<Intent> intents = new();
        static readonly Names<Reason> reasons = new();

        /// <summary>对方发来的东西不能全信：数要是正常的数</summary>
        public static bool Finite(object o) => o switch
        {
            double d => Math.Abs(d) < 1e10,
            Dictionary<string, object> m => All(m.Values),
            List<object> a => All(a),
            _ => true,
        };
        static bool All(IEnumerable<object> all)
        {
            foreach (var x in all) if (!Finite(x)) return false;
            return true;
        }

        public static Dictionary<string, object> Wear(Outfit o) => Json.Of(("player", o.Player), ("racket", o.Racket), ("string", o.String), ("tension", o.Tension), ("shoes", o.Shoes), ("shirt", o.Shirt), ("win", o.Win), ("face", o.Face ?? ""));
        /// <summary>没有的球员和装备换成起步的。没写的也一样</summary>
        public static Outfit Dress(object o) => new()
        {
            Player = RosterRules.PlayerOf(o.Text("player", "you")).Id,
            Racket = KitRules.RacketOf(o.Text("racket")).Id,
            String = StringRules.CordOf(o.Text("string")).Id,
            Tension = o.Has("tension") ? StringRules.Pounds(o.Num("tension")) : StringRules.Usual,
            Shoes = KitRules.ShoesOf(o.Text("shoes")).Id,
            Shirt = KitRules.ShirtOf(o.Text("shirt")).Id,
            Win = KitRules.CheerOf(o.Text("win")).Id,
            Face = o.Text("face") == "" ? "" : FeaturesRules.Pack(FeaturesRules.Unpack(o.Text("face"))),
        };

        static Dictionary<string, object> Put(Vec v) => Json.Of(("x", v.X), ("y", v.Y), ("z", v.Z));
        static Dictionary<string, object> Put(Spot s) => Json.Of(("r", s.R), ("d", s.D));
        static Vec Vec(object o) => new(o.Num("x"), o.Num("y"), o.Num("z"));
        static Spot Spot(object o) => new(o.Num("r"), o.Num("d"));
        static double? Maybe(object o, string key) => o.At(key) is double d ? d : (double?)null;

        public static Dictionary<string, object> Write(in Sent<Said> s)
        {
            if (s.Ack) return Json.Of(("k", "ack"), ("n", s.N));
            var m = Write(s.Message);
            if (s.N is { } n) m["n"] = n;
            if (s.A is { } a) m["a"] = a;
            return m;
        }
        static Dictionary<string, object> Write(in Said s)
        {
            if (s.K == SaidKind.Again) return Json.Of(("k", "again"));
            if (s.K == SaidKind.Say) return Json.Of(("k", "say"), ("line", s.Line));
            var w = s.Wire;
            switch (w.K)
            {
                case WireKind.Serve: return Json.Of(("k", "serve"));
                case WireKind.Wish: return Json.Of(("k", "wish"), ("spot", Put(w.Spot)));
                case WireKind.Swing: return Json.Of(("k", "swing"), ("t", w.T), ("at", w.At));
                case WireKind.Point: return Json.Of(("k", "point"), ("mine", w.Mine), ("reason", reasons[w.Reason]), ("score", new[] { w.Score, w.Other }));
                case WireKind.Plan:
                {
                    var plan = Json.Of(("k", "plan"), ("at", w.At));
                    if (w.Leap) plan["leap"] = true;
                    return plan;
                }
            }
            var m = Json.Of(("k", "hit"), ("p", Put(w.P)), ("v", Put(w.V)), ("stroke", strokes[w.Stroke]), ("intent", intents[w.Intent]), ("target", Put(w.Target)), ("quality", w.Quality), ("stretch", w.Stretch),
                ("dive", w.Dive), ("held", w.Held), ("off", w.Off), ("at", Put(w.Spot)), ("seed", w.Seed));
            if (w.Shown is { } f) m["shown"] = Json.Of(("intent", intents[f.Intent]), ("aim", f.Aim));
            if (w.Cord) m["cord"] = true;
            if (w.Ahead) m["ahead"] = Json.Of(("t", w.T), ("at", w.At));
            return m;
        }

        public static Sent<Said> Read(object m)
        {
            int? N(string key) => m.At(key) is double d ? (int)d : (int?)null;
            if (m.Text("k") == "ack") return new Sent<Said> { Ack = true, N = N("n") };
            return new Sent<Said> { Message = Words(m), N = N("n"), A = N("a") };
        }
        /// <summary>看不懂的话也要占住它的号，不然后面的都等着它</summary>
        static Said Words(object m)
        {
            var k = m.Text("k");
            if (k == "again") return new Said { K = SaidKind.Again };
            if (k == "say") return new Said { K = SaidKind.Say, Line = m.Int("line", -1) };
            var w = new Wire();
            switch (k)
            {
                case "serve":
                    w.K = WireKind.Serve;
                    break;
                case "wish":
                    (w.K, w.Spot) = (WireKind.Wish, Spot(m.At("spot")));
                    break;
                case "swing":
                    (w.K, w.T, w.At) = (WireKind.Swing, m.Num("t"), Maybe(m, "at"));
                    break;
                case "plan":
                    (w.K, w.At, w.Leap) = (WireKind.Plan, Maybe(m, "at"), m.Flag("leap"));
                    break;
                case "point":
                {
                    if (!reasons.Read(m, "reason", out var why)) why = Reason.Winner;
                    var s = m.List("score");
                    int At(int i) => i < s.Count && s[i] is double d ? (int)d : 0;
                    (w.K, w.Mine, w.Reason, w.Score, w.Other) = (WireKind.Point, m.Flag("mine"), why, At(0), At(1));
                    break;
                }
                case "hit":
                {
                    if (!strokes.Read(m, "stroke", out w.Stroke) || !intents.Read(m, "intent", out w.Intent) || !m.Has("p") || !m.Has("v")) return default;
                    w.K = WireKind.Hit;
                    (w.P, w.V, w.Target, w.Spot) = (Vec(m.At("p")), Vec(m.At("v")), Spot(m.At("target")), Spot(m.At("at")));
                    (w.Quality, w.Stretch, w.Dive, w.Held, w.Off) = (m.Num("quality"), m.Num("stretch"), m.Flag("dive"), m.Flag("held"), Maybe(m, "off"));
                    (w.Seed, w.Cord) = (m.Num("seed"), m.Flag("cord"));
                    if (m.At("shown") is { } f && intents.Read(f, "intent", out var way)) w.Shown = new Feint { Intent = way, Aim = f.Num("aim") };
                    if (m.At("ahead") is { } ahead) (w.Ahead, w.T, w.At) = (true, ahead.Num("t"), ahead.Num("at"));
                    break;
                }
                default: return default;
            }
            return new Said { K = SaidKind.Wire, Wire = w };
        }
    }
#endif
}
