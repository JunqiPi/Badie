using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using Badie.Rules;
using UnityEngine;
using UnityEngine.UIElements;
using static Badie.App.T;
#if UNITY_IOS && !UNITY_EDITOR
using System.Runtime.InteropServices;
#endif

namespace Badie.App
{
    /// <summary>和谁打：朋友、随机配的（不算分）、排位；None = 和名片上那个人的克隆体打着玩</summary>
    public enum Way { None, Friend, Casual, Ranked }

    /// <summary>不是平常那十五个对手的一场：两边总评拉平。Live = 对面是真人</summary>
    public sealed class Versus
    {
        public Rival Foe;
        public Way Way;
        public bool Live, First = true;
        public int Target = 11;
        /// <summary>断线回来的：从这个比分接着打</summary>
        public Going? Now;

        /// <summary>自己这边上场的能力。对面是真人时不算练的：他那边不知道我练了多少</summary>
        public Ratings Mine(Save s) => RatingsRules.Level(Live ? RosterRules.RatingsOf(s.Outfit) : RosterRules.RatingsOf(s.Outfit, s.Trained), CloneRules.Even);
    }

#if !BADIE_CN
    /// <summary>排位分：100 分一级，九级以上不封顶</summary>
    public sealed class Standing
    {
        public int Rating, Level = 1, Wins, Losses, Rank;
        public static Standing Read(object o) => new() { Rating = o.Int("rating"), Level = Mathf.Clamp(o.Int("level", 1), 1, 9), Wins = o.Int("wins"), Losses = o.Int("losses"), Rank = o.Int("rank") };
        public float Next => Level >= 9 ? 1 : Rating % 100 / 100f;
    }

    /// <summary>名片：榜上的一个人</summary>
    public sealed class Card
    {
        public string Name = "";
        public bool Me;
        public Standing Standing;
        public Outfit Outfit;
        public Ratings Trained;
        public Habit Habit;
        public int Medals;
        public readonly List<bool> Form = new();

        static readonly string[] able = { "power", "speed", "stamina", "touch", "defence", "craft", "jump" };
        public static Card Read(object o)
        {
            var c = new Card { Name = o.Text("name"), Me = o.Flag("me"), Standing = Standing.Read(o), Outfit = Talk.Dress(o.At("outfit")), Medals = o.Int("medals") };
            for (var i = 0; i < Ratings.Count; i++) c.Trained[i] = o.At("trained").Num(able[i]);
            var h = o.At("habit");
            double? Part(string key) => h.At(key) is double d ? d : (double?)null;
            c.Habit = new Habit
            {
                Clear = Part("clear"), Drop = Part("drop"), Smash = Part("smash"), Lift = Part("lift"), Soft = Part("soft"), Drive = Part("drive"),
                Jump = Part("jump"), Cross = Part("cross"), Body = Part("body"), Hold = Part("hold"), Good = Part("good"),
            };
            foreach (var w in o.List("form")) c.Form.Add(w is true);
            return c;
        }
        public Rival Clone() => CloneRules.CloneOf(new Twin { Name = Name, Level = Standing.Level, Rating = Standing.Rating, Outfit = Outfit, Trained = Trained, Habit = Habit });

        /// <summary>他平时怎么打：挑最突出的两样</summary>
        public List<string> Habits()
        {
            var h = Habit;
            var all = new List<(double N, string Text)>
            {
                ((h.Smash ?? 0) / 0.42, "Smashes a lot"), ((h.Drop ?? 0) / 0.42, "Drops a lot"), ((h.Clear ?? 0) / 0.5, "Clears a lot"), ((h.Jump ?? 0) / 0.5, "Jumps to smash"),
                ((h.Soft ?? 0) / 0.5, "Plays the net"), ((h.Drive ?? 0) / 0.35, "Drives it flat"), ((h.Cross ?? 0) / 0.55, "Goes cross-court"), ((h.Body ?? 0) / 0.4, "Aims at the body"), ((h.Hold ?? 0) / 0.2, "Holds the shot"),
            };
            all.RemoveAll(x => x.N < 1);
            all.Sort((a, b) => b.N.CompareTo(a.N));
            return all.GetRange(0, Math.Min(2, all.Count)).ConvertAll(x => x.Text);
        }
    }

    /// <summary>
    /// 联机的那一头：找对手、开房间、断了线等人、报比分、排行榜。规则都在数据库里，这里只负责问。
    /// 对应网页的 standings.ts 和 CourtGame.tsx 里联机的那几段。什么都没在发生的时候不占网络
    /// </summary>
    public sealed class Online : IRoom
    {
        public enum Link { None, Waiting, Joining, Playing, Full, Failed, Left, Away }

        /// <summary>服务器配的一场</summary>
        public sealed class Duel
        {
            public string Id, Name;
            public Way Way;
            public int Level;
            /// <summary>报过比分了</summary>
            public bool Ended;
            /// <summary>没有真人，和克隆体或者电脑打</summary>
            public bool Bot;
        }

        readonly App app;
        Save Save => app.Save;
        public readonly Aside Side;
        public Online(App app)
        {
            this.app = app;
            Side = new Aside(this);
            Cloud.Changed += Signed;
        }

        // ———— 现在怎么样

        public Room Room { get; private set; }
        public Link State { get; private set; }
        public Duel Now { get; private set; }
        public string Code { get; private set; } = "";
        /// <summary>再来一场：0 都没说，1 我说了，2 对方说了</summary>
        public int Again { get; private set; }
        /// <summary>几秒没听到对方的动静了</summary>
        public int Quiet { get; private set; }
        /// <summary>信号几格</summary>
        public int Bars { get; private set; } = 3;
        /// <summary>不想看对方说的话</summary>
        public bool Deaf;

        /// <summary>正在找、或者上一次找的是哪一种</summary>
        public Way Way { get; private set; } = Way.Casual;
        public bool Seeking { get; private set; }
        public int Sought => Seeking ? (int)(App.Now - sought) : 0;
        /// <summary>配上的人：正在等两边连上</summary>
        public string Found { get; private set; } = "";
        /// <summary>刚重新打开 App，正在回到没打完的那一场</summary>
        public bool Returning { get; private set; }
        public string Wrong { get; private set; } = "";
        float sought;
        int asking, missed;
        bool resume;

        public Standing Mine
        {
            get => mine;
            private set
            {
                mine = value;
                if (value != null) app.Save.Rating = value.Rating;
            }
        }
        Standing mine;
        /// <summary>这一场加减了多少；空 = 还没定</summary>
        public int? Change { get; private set; }
        /// <summary>这一场升了一级</summary>
        public bool Rose { get; private set; }
        /// <summary>上周的奖：第几名、几点。说过一次就不再说</summary>
        public (int Place, int Points)? Prize { get; private set; }

        bool dirty;
        /// <summary>有变化：正开着联机的页就重排一遍</summary>
        void Touch() => dirty = true;

        // ———— 每帧

        readonly List<(float At, Action Do)> later = new();
        void After(float seconds, Action go) => later.Add((App.Now + seconds, go));
        Task Wait(float seconds)
        {
            var t = new TaskCompletionSource<bool>();
            After(seconds, () => t.SetResult(true));
            return t.Task;
        }

        public void Tick(bool playing, bool over)
        {
            if (link != "")
            {
                var url = link;
                link = "";
                Follow(url);
            }
            for (var i = 0; i < later.Count; i++)
            {
                if (later[i].At > App.Now) continue;
                var go = later[i].Do;
                later.RemoveAt(i--);
                go();
            }
            Room?.Tick();
            var m = app.Bout is { Live: true } b ? b.Match : null;
            if (m != null)
            {
                foreach (var w in m.Wires) Room?.Send(w);
                m.Wires.Clear();
            }
            Side.Tick(m, playing, over);
            if (!dirty) return;
            dirty = false;
            // 好友页不显示这里的状态：重排只会收掉键盘、重新拉名单
            if (app.Page is NetPage p and not Partners) app.Go(p.Again(), false);
            else if (app.Fancy && app.Page is Home h) app.Go(h.Again(), false);
        }

        /// <summary>切到后台、锁屏、来电话；回来</summary>
        public void Look(bool away)
        {
            Room?.Look(away);
            // 后台里问不了服务器：先不找了，回来接着找
            if (away && Seeking)
            {
                resume = true;
                Stop();
            }
            else if (!away && resume)
            {
                resume = false;
                if (app.Page is Arena or Home) Seek(Way);
            }
        }

        // ———— 打开 App、点了朋友的链接

        string link = "";
        static string Slot => App.Slot + "-seat";
        public void Wake()
        {
            Application.deepLinkActivated += Linked;
            if (Cloud.In) Refresh();
            var seat = Seat.Unpack(PlayerPrefs.GetString(Slot, ""));
            PlayerPrefs.DeleteKey(Slot);
            // 没打完就被关掉了：先回那一场
            if (seat is { Duel: { Length: > 0 } }) Pair(Json.Of(("duel", seat.Duel), ("room", seat.Code), ("host", seat.Host), ("name", seat.Name), ("casual", seat.Casual), ("theirs", Json.Of(("level", (double)seat.Level)))), seat);
            else if (seat != null) Meet(seat.Code, seat);
            else if (!string.IsNullOrEmpty(Application.absoluteURL)) Linked(Application.absoluteURL);
        }
        public void Sleep()
        {
            Application.deepLinkActivated -= Linked;
            Cloud.Changed -= Signed;
            // 退出 App：对方要等我回来，所以不说再见
            Room = null;
        }
        void Linked(string url) => link = url;
        /// <summary>只认 ?room=八个字母数字</summary>
        public static string RoomOf(string url)
        {
            var at = url.IndexOf('?');
            if (at < 0) return "";
            foreach (var part in url[(at + 1)..].Split('#')[0].Split('&'))
                if (part.StartsWith("room=") && Room.IsCode(part[5..])) return part[5..];
            return "";
        }
        void Follow(string url)
        {
            var code = RoomOf(url);
            // 正和真人打着：不能因为点了个链接就扔下对方
            if (code == "" || code == Code || State == Link.Playing) return;
            app.Drop();
            Meet(code);
        }
        public static string LinkOf(string code) => "https://badie.rsvp/arena/?room=" + code;

        void Signed()
        {
            boards.Clear();
            (Mine, Prize) = (null, null);
            if (Cloud.In) Refresh();
            Touch();
        }

        // ———— 房间

        static IPipe Connect(string code, Action<object> hear, Action up, Action down) =>
            Cloud.Fake != null ? new Loop(code, hear, up) : new Realtime(Cloud.Url, Cloud.Key, "arena:" + code, hear, up, down);

        Rival friend;
        int friendly, round;
        bool meAgain, themAgain;

        /// <summary>开房间（code 空），或者进朋友的房间</summary>
        public string Invited { get; private set; } = "";
        public async void Invite(string id, string name)
        {
            if (!Cloud.In || State == Link.Playing) return;
            Meet();
            var room = Room;
            Invited = name;
            Touch();
            var answer = await Cloud.Rpc("send_message", ("p_kind", "dm"), ("p_id", id),
                ("p_body", Say("Play badminton with me") + " · " + Code + "\n" + LinkOf(Code)));
            if (Room != room || State != Link.Waiting || answer.Ok) return;
            Invited = "";
            Touch();
            app.Tell(Say("Couldn’t send invite. Share the room code instead."));
        }

        public void Meet(string code = "", Seat seat = null)
        {
            // 从打球、成绩单过来的：先回更衣室，那一下会把旧的房间收掉
            if (app.Bout != null) app.Go(new Arena(app), false);
            Quit();
            Invited = "";
            Way = Way.Friend;
            (Code, State, Again, Deaf, round, friend) = (code == "" ? Room.NewCode() : code, code == "" ? Link.Waiting : Link.Joining, 0, false, 0, null);
            app.Go(new Lobby(app));
            var r = Room = new Room(Code, seat?.Host ?? code == "", new Friend { Name = Save.Nick, Outfit = Save.Outfit }, Save.Target, this, Connect, seat);
            // 自己重新打开回来，那边已经不等了
            if (seat != null) After(9, () =>
            {
                if (Room != r || State == Link.Playing) return;
                r.Quit();
                State = Link.Left;
                Touch();
            });
        }

        /// <summary>对面的真人：总评拉平，球员、装备、线都是他自己的</summary>
        static Rival RivalOf(Friend f, int level)
        {
            var p = RosterRules.PlayerOf(f.Outfit.Player);
            var o = f.Outfit;
            return new Rival
            {
                Level = level, Name = f.Name == "" ? Say("Your friend") : f.Name, City = "", Country = "", Path = "", Hand = p.Hand, Line = "", Skill = RosterRules.SkillFor(o.Player, RatingsRules.Level(RosterRules.RatingsOf(o), CloneRules.Even), StringRules.BedOf(o)),
                Taste = new Taste(), Look = RosterRules.LookOf(o), Style = p.Style, Racket = o.Racket, String = o.String, Tension = o.Tension, Win = o.Win,
            };
        }

        void Start(Rival foe, bool first, int target, Going? now)
        {
            (State, Again, Quiet, Bars, Found, Returning) = (Link.Playing, 0, 0, 3, "", false);
            Room.Playing = true;
            Side.Fresh(foe.Name);
            app.Face(new Versus { Foe = foe, Way = Way, Live = true, First = first, Target = target, Now = now });
        }
        void Friendly()
        {
            meAgain = themAgain = false;
            // 一场换一个人先发球
            Start(friend, (round++ % 2 == 0) == Room.Host, friendly, null);
        }

        /// <summary>服务器给了一场。真人：两边进同一个房间；没有真人：克隆体或者电脑，马上开打</summary>
        void Pair(object d, Seat seat = null)
        {
            var old = Room;
            Room = null;
            old?.Quit();
            Way = d.Flag("casual") ? Way.Casual : Way.Ranked;
            (Deaf, Again, Quiet, State, Code, Change, Rose) = (false, 0, 0, Link.None, d.Text("room"), null, false);
            var theirs = Standing.Read(d.At("theirs"));
            var me = new Duel { Id = d.Text("duel"), Name = d.Text("name"), Way = Way, Level = theirs.Level, Bot = d.Text("room") == "" };
            if (me.Bot)
            {
                var foe = RosterRules.Opponents[Mathf.Clamp(d.Int("house", 1), 1, RosterRules.Opponents.Length) - 1];
                if (d.At("clone") is Dictionary<string, object> twin)
                {
                    var c = Card.Read(twin);
                    (c.Name, c.Standing) = (me.Name, theirs);
                    foe = c.Clone();
                }
                Now = me;
                app.Face(new Versus { Foe = foe, Way = Way });
                return;
            }
            Now = null;
            app.Go(new Arena(app));
            (Now, Found, Returning, Wrong) = (me, me.Name, seat != null, "");
            Touch();
            var r = Room = new Room(Code, d.Flag("host"), new Friend { Outfit = Save.Outfit }, 11, this, Connect, seat, new Seat { Duel = me.Id, Name = me.Name, Level = me.Level, Casual = Way == Way.Casual });
            // 十二秒没连上：对方走了。不算输赢，接着找。自己重新打开回来的，那边已经不等了，算自己走的
            After(seat != null ? 9 : 12, () =>
            {
                if (Room != r || State == Link.Playing || Now != me) return;
                Room = null;
                r.Quit();
                (Now, Found, Returning) = (null, "", false);
                Drop(me.Id, seat != null ? "i_left" : "they_left");
                if (seat == null) Seek(me.Way);
                else Wrong = Say("{name} is no longer in the match.", ("name", me.Name));
                Touch();
            });
        }

        void IRoom.Joined(Friend f, int target)
        {
            if (Now != null) Start(RivalOf(new Friend { Name = Now.Name, Outfit = f.Outfit }, Now.Level), Room.Host, 11, null);
            else
            {
                (friend, friendly) = (RivalOf(f, 6), target);
                Friendly();
            }
        }
        void IRoom.Resumed(Friend f, int target, Going now)
        {
            if (Now != null) Start(RivalOf(new Friend { Name = Now.Name, Outfit = f.Outfit }, Now.Level), Room.Host, 11, now);
            else
            {
                (friend, friendly, round) = (RivalOf(f, 6), target, now.N);
                Start(friend, now.Mine, target, now);
            }
        }
        void IRoom.Left(bool me)
        {
            Quiet = 0;
            State = me ? Link.Away : Link.Left;
            Touch();
            if (Now == null || Now.Ended) return;
            // 打到一半没了：马上出成绩单，报给服务器
            Now.Ended = true;
            var m = app.Bout?.Match;
            Report(Now.Id, me ? "i_left" : "they_left", m?.Score(1) ?? 0, m?.Score(-1) ?? 0);
            if (app.Bout is { Live: true }) app.Broken();
        }
        void IRoom.Full() => Set(Link.Full);
        void IRoom.Failed()
        {
            if (Now == null) Set(Link.Failed);
        }
        void Set(Link to)
        {
            State = to;
            Touch();
        }
        void IRoom.Again()
        {
            if (Now != null) Again = Again == 1 ? 1 : 2;
            else
            {
                themAgain = true;
                if (meAgain) Friendly();
                else Again = 2;
            }
            Touch();
        }
        void IRoom.Wire(in Wire w)
        {
            if (app.Bout is { Live: true } b) b.Match.Receive(w);
        }
        void IRoom.Lag(double seconds)
        {
            if (app.Bout is { Live: true } b) b.Match.Lag = seconds;
            Bars = seconds < 0.14 ? 3 : seconds < 0.28 ? 2 : 1;
        }
        void IRoom.Say(int n)
        {
            if (!Deaf && n >= 0 && n < Aside.Lines.Length) Side.Said(false, Say(Aside.Lines[n]));
        }
        Going? IRoom.Back(bool fresh)
        {
            if (app.Bout is not { Live: true } b || b.Match.Phase == Phase.Over) return null;
            var now = b.Back(fresh);
            Quiet = 0;
            now.N = Math.Max(1, round);
            return now;
        }
        void IRoom.Quiet(int seconds) => Quiet = seconds;
        void IRoom.Sit(string seat)
        {
            if (seat == "" && !PlayerPrefs.HasKey(Slot)) return;
            if (seat == "") PlayerPrefs.DeleteKey(Slot);
            else PlayerPrefs.SetString(Slot, seat);
            PlayerPrefs.Save();
        }

        // ———— 打完了、再来一场、走了

        /// <summary>一场打完：报比分。平常的对手也报一声：赢了能把排位升到 5 级</summary>
        public void Done(Bout b)
        {
            if (Room != null) Room.Playing = false;
            var (mine, theirs) = (b.Match.Score(1), b.Match.Score(-1));
            if (b.Versus == null) Climb(b.Rival.Level, mine, theirs, b.Match.Target);
            else if (Now is { Ended: false })
            {
                Now.Ended = true;
                Report(Now.Id, "done", mine, theirs);
            }
        }

        public async void More()
        {
            if (Again == 1 || Room == null) return;
            Room.Again();
            if (Now == null)
            {
                meAgain = true;
                if (themAgain) Friendly();
                else Again = 1;
                Touch();
                return;
            }
            Again = 1;
            Touch();
            var was = Now;
            for (var i = 0; i < 24 && Now == was; i++)
            {
                var a = await Cloud.Rpc("game_again", ("p_duel", was.Id));
                if (Now != was) return;
                if (a.Data.Text("duel") != "")
                {
                    Pair(a.Data);
                    return;
                }
                // 比分还没报上去的时候也会说没有这一场，头几次接着问
                if (!a.Ok && !a.Offline && i > 3) break;
                await Wait(1.5f);
            }
            if (Now != was) return;
            Again = 0;
            Touch();
            app.Tell(Say("{name} didn’t answer.", ("name", was.Name)));
        }

        /// <summary>走了：找到一半就不找了，打到一半马上判负，不让对方干等</summary>
        public void Quit()
        {
            Stop();
            if (Now is { Ended: false }) Drop(Now.Id, "i_left");
            var r = Room;
            (Room, Now, Again, Quiet, Found, Returning, Wrong, State, Code) = (null, null, 0, 0, "", false, "", Link.None, "");
            r?.Quit();
        }

        public void Speak(int n)
        {
            Room?.Say(n);
            Side.Said(true, Say(Aside.Lines[n]));
        }

        // ———— 找对手

        public void Seek(Way way)
        {
            Quit();
            // 新界面在大厅里等
            if (app.Fancy && app.Page is not Home) app.Go(new Home(app));
            else if (!app.Fancy && app.Page is not Arena) app.Go(new Arena(app));
            (Way, Seeking, sought, missed) = (way, true, App.Now, 0);
            Next(++asking);
            Touch();
        }
        /// <summary>每 2 秒问一次有没有人，满 8 秒服务器就给一个克隆体或电脑对手</summary>
        async void Next(int mine)
        {
            if (asking != mine) return;
            var a = Way == Way.Casual ? await Cloud.Rpc("game_seek", ("p_bot", true), ("p_casual", true)) : await Cloud.Rpc("game_seek", ("p_bot", true));
            var id = a.Data.Text("duel");
            if (asking != mine)
            {
                // 刚按了取消就配上了：马上退掉，不算输赢，也不让对方干等
                if (id != "") Drop(id, "i_left");
                return;
            }
            if (a.Ok) missed = 0;
            else if (++missed > 3)
            {
                (Seeking, Wrong) = (false, Problem);
                asking++;
                Touch();
                return;
            }
            if (id == "")
            {
                After(2, () => Next(mine));
                return;
            }
            asking++;
            Seeking = false;
            Pair(a.Data);
        }
        static string Problem => Say("Couldn’t connect. Check your network and try again.");
        public void Stop()
        {
            if (!Seeking) return;
            asking++;
            Seeking = false;
            _ = Cloud.Rpc("game_unseek");
            Touch();
        }

        // ———— 分数

        int reports;
        async void Report(string duel, string how, int mine, int theirs)
        {
            var turn = ++reports;
            var (before, level) = (Mine?.Rating ?? 0, Mine?.Level ?? 1);
            (Change, Rose) = (null, false);
            Touch();
            void Set(int n)
            {
                if (turn != reports) return;
                (Change, Rose) = (n, n > 0 && (Mine?.Level ?? 1) > level);
                Touch();
            }
            // 断网了隔一会儿再报：没报上去的，服务器会当成走了
            Answer a = null;
            foreach (var wait in new[] { 2, 6, 20, 60, 0 })
            {
                a = await Cloud.Rpc("game_duel_end", ("p_duel", duel), ("p_how", how), ("p_mine", mine), ("p_theirs", theirs));
                if (a.Ok || (!a.Offline && a.Status < 500) || wait == 0) break;
                await Wait(wait);
            }
            if (a.Ok && a.Data.Has("rating"))
            {
                Mine = Standing.Read(a.Data);
                Touch();
                if (a.Data.Has("change"))
                {
                    Set(a.Data.Int("change"));
                    return;
                }
            }
            // 对方还没报：过一会儿再问
            foreach (var wait in new[] { 2, 6, 54, 8 })
            {
                await Wait(wait);
                if (turn != reports) return;
                await Ask();
                if (Mine == null || Mine.Rating == before) continue;
                Set(Mine.Rating - before);
                return;
            }
            Set(0);
        }
        /// <summary>只报一声，不等结果</summary>
        async void Drop(string duel, string how)
        {
            await Cloud.Rpc("game_duel_end", ("p_duel", duel), ("p_how", how), ("p_mine", 0), ("p_theirs", 0));
            await Ask();
        }
        async void Climb(int level, int mine, int theirs, int target)
        {
            if (!Cloud.In || Mine == null) return;
            var was = Mine.Level;
            var a = await Cloud.Rpc("game_climb", ("p_level", level), ("p_mine", mine), ("p_theirs", theirs), ("p_target", target));
            if (!a.Ok || !a.Data.Has("rating")) return;
            Mine = Standing.Read(a.Data);
            if (Mine.Level > was && !app.Fancy) app.Tell(Say("Level up: {n}", ("n", Mine.Level)));
        }
        public async void Refresh() => await Ask();
        async Task Ask()
        {
            if (!Cloud.In) return;
            var a = await Cloud.Rpc("game_standing");
            if (!a.Ok || !a.Data.Has("rating")) return;
            Mine = Standing.Read(a.Data);
            var won = a.Data.At("prize");
            var key = App.Slot + "-prize";
            if (won.Text("week") != "" && PlayerPrefs.GetString(key, "") != won.Text("week"))
            {
                PlayerPrefs.SetString(key, won.Text("week"));
                PlayerPrefs.Save();
                Prize = (Mathf.Clamp(won.Int("place", 3), 1, 3), won.Int("points"));
            }
            Touch();
        }

        // ———— 榜、名片、战绩

        /// <summary>榜上的一行</summary>
        public sealed class Row
        {
            public int Rank, Level, Rating, Week, Medal;
            public string Name, Card;
            public bool Me;
        }
        public sealed class Board
        {
            public readonly List<Row> Rows = new(), Near = new();
            public int Days = 7;
            public float At;
        }
        public static readonly (string Kind, string Name)[] Kinds = { ("week", "Weekly"), ("all", "All-time"), ("friends", "Friends") };
        readonly Dictionary<string, Board> boards = new();
        /// <summary>正看着哪张榜</summary>
        public string Kind = "week";
        readonly HashSet<string> loading = new();
        /// <summary>没拿到之前是空。每次进来重新拿，旧的先顶着</summary>
        public Board Table
        {
            get
            {
                boards.TryGetValue(Kind, out var b);
                if ((b == null || App.Now - b.At > 20) && !loading.Contains(Kind)) Load(Kind);
                return b;
            }
        }
        async void Load(string kind)
        {
            loading.Add(kind);
            var a = await Cloud.Rpc("game_board", ("p_kind", kind));
            if (a.Ok && a.Data != null)
            {
                var b = new Board { At = App.Now };
                foreach (var (key, list) in new[] { ("rows", b.Rows), ("near", b.Near) })
                    foreach (var r in a.Data.List(key))
                        list.Add(new Row { Rank = r.Int("rank"), Name = r.Text("name"), Level = Mathf.Clamp(r.Int("level", 1), 1, 9), Rating = r.Int("rating"), Week = r.Int("week"), Card = r.Text("card"), Me = r.Flag("me"), Medal = r.Int("medal") });
                if (DateTime.TryParse(a.Data.Text("ends"), null, System.Globalization.DateTimeStyles.AdjustToUniversal, out var ends)) b.Days = Math.Max(1, (int)Math.Ceiling((ends - DateTime.UtcNow).TotalDays));
                boards[kind] = b;
                loading.Remove(kind);
                Touch();
            }
            // 没拿到：过一会儿再问，不要一帧问一次
            else After(6, () =>
            {
                loading.Remove(kind);
                Touch();
            });
        }
        public async void Open(string card)
        {
            var a = await Cloud.Rpc("game_card", ("p_card", card));
            if (a.Data.Text("name") != "" && app.Page is Arena && !Seeking) app.Go(new Dossier(app, Card.Read(a.Data)));
            else if (!a.Ok) app.Tell(Problem);
        }
        /// <summary>打过的一场排位</summary>
        public sealed class Past
        {
            public string Name;
            public bool Clone, Won;
            public int? Mine, Theirs;
            public int Change;
        }
        public List<Past> History { get; private set; }
        public async void Recall()
        {
            var a = await Cloud.Rpc("game_history");
            if (!a.Ok) return;
            var all = new List<Past>();
            foreach (var p in a.Data as List<object> ?? new List<object>())
            {
                int? N(string key) => p.Has(key) ? p.Int(key) : (int?)null;
                all.Add(new Past
                {
                    Name = N("house") is { } h ? Bout.NameOf(RosterRules.Opponents[Mathf.Clamp(h, 1, RosterRules.Opponents.Length) - 1].Name) : p.Text("name", "–"),
                    Clone = p.Flag("clone"), Won = p.Flag("won"), Mine = N("mine"), Theirs = N("theirs"), Change = p.Int("change"),
                });
            }
            History = all;
            Touch();
        }
    }

    /// <summary>把链接发给朋友：系统的分享面板；电脑上复制</summary>
    static class Sharing
    {
#if UNITY_IOS && !UNITY_EDITOR
        [DllImport("__Internal")] static extern void badieShare(string text, string url);
        public static void Send(string text, string url) => badieShare(text, url);
#elif UNITY_ANDROID && !UNITY_EDITOR
        public static void Send(string text, string url) => new AndroidJavaClass("rsvp.badie.play.Net").CallStatic("share", Droid.Activity, text, url);
#else
        public static void Send(string text, string url)
        {
            GUIUtility.systemCopyBuffer = url;
            App.One.Tell(Say("Copied"));
        }
#endif
    }

    // ———— 打球时贴在边上的：信号、说一句、等人

    /// <summary>联机时才有。都贴着比分和菜单，不进球场中间</summary>
    public sealed class Aside : VisualElement
    {
        /// <summary>顺序不能改：传过去的是第几句，和网页一样</summary>
        public static readonly string[] Lines = { "Nice shot", "Good game", "Wow", "Close one", "My bad", "One more?" };
        readonly Online net;
        readonly Slab talk;
        readonly VisualElement menu = new(), said = Ui.Column();
        readonly Slab wait;
        readonly Label waiting;
        readonly Slab stop;
        readonly Sketch bars;
        string foe = "", note = "";
        int shown = -1;
        bool lying, flipped;
        float close;

        public Aside(Online net)
        {
            this.net = net;
            pickingMode = PickingMode.Ignore;
            bars = new Sketch(22, 18, p =>
            {
                for (var i = 0; i < 3; i++)
                {
                    p.BeginPath();
                    var (x, h) = (2 + i * 7f, 6 + i * 5f);
                    p.MoveTo(new Vector2(x, 17));
                    p.LineTo(new Vector2(x, 17 - h));
                    p.LineTo(new Vector2(x + 5, 17 - h));
                    p.LineTo(new Vector2(x + 5, 17));
                    p.ClosePath();
                    p.fillColor = i < shown ? shown == 1 ? Tone.Coral : Color.white : new Color(1, 1, 1, 0.3f);
                    p.strokeColor = Tone.Ink;
                    p.lineWidth = 1.5f;
                    p.Fill();
                    p.Stroke();
                }
            });
            talk = new Slab(Tone.White, 2, 3).Size(50, 44).With(new Icon("chat", 20)).Press(() => Menu(!menu.Shown()));
            menu.pickingMode = PickingMode.Ignore;
            waiting = Ui.Word("", 15);
            stop = new Slab(Tone.Lime, 2).Size(null, 44).Pad(14, 0).Gap(12).With(Ui.Word("", 15)).Press(Stopped);
            wait = new Slab(Tone.Cream, 2, 4).Pad(18, 6).With(waiting, stop);
            var line = new VisualElement { pickingMode = PickingMode.Ignore }.With(wait);
            line.style.alignItems = Align.Center;
            Add(bars);
            Add(talk);
            Add(said);
            Add(line);
            Add(menu);
            wait.Show(false);
            this.Show(false);
        }
        public void Resize(Vector2 size, Rect safe, bool lying)
        {
            (this.lying, flipped) = (lying, false);
            const float edge = 14;
            this.Pin(Mathf.Max(edge, safe.xMin), Mathf.Max(edge, safe.yMin), Mathf.Max(edge, size.x - safe.xMax), Mathf.Max(edge, size.y - safe.yMax));
            bars.Pin(206, 66);
            talk.Pin(right: 58, top: 0);
            menu.Pin(right: 4, top: 52).Size(300);
            wait.parent.Pin(0, lying ? 6 : 112, 0);
        }
        /// <summary>和新的人打：上一个人说的话、等人的牌子都收掉</summary>
        public void Fresh(string name)
        {
            (foe, note) = (name, "");
            said.Clear();
            mine = theirs = null;
            Menu(false);
        }

        void Menu(bool on)
        {
            menu.Show(on);
            menu.Clear();
            if (!on) return;
            close = App.Now + 6;
            var grid = Ui.Row();
            grid.style.flexWrap = Wrap.Wrap;
            for (var i = 0; i < Lines.Length; i++)
            {
                var n = i;
                var text = Say(Lines[i]);
                grid.Add(new Slab(Tone.White, 2).Size(150, 44).With(Ui.Word(text, Ui.Fit(text, 15, 118))).Press(() =>
                {
                    Menu(false);
                    net.Speak(n);
                }));
            }
            var quiet = net.Deaf ? Say("Unmute {name}", ("name", foe)) : Say("Mute {name}", ("name", foe));
            grid.Add(new Slab(Tone.Pale, 2).Size(300, 44).With(Ui.Word(quiet, Ui.Fit(quiet, 14, 260))).Press(() =>
            {
                net.Deaf = !net.Deaf;
                Menu(false);
            }));
            menu.Add(grid);
            grid.Slide(0, -12, 0.16f);
        }

        void Stopped()
        {
            if (net.State is Online.Link.Left or Online.Link.Away) App.One.Leave();
            else net.Room?.GiveUp();
        }

        // 说的话：球在飞的时候先不出来
        string mine, theirs;
        public void Said(bool me, string text)
        {
            if (me) mine = text;
            else theirs = text;
        }
        void Pop(ref string text, bool me)
        {
            if (text == null) return;
            var s = new Slab(me ? Tone.Lime : Tone.Coral, 2, 3).Pad(16, 5).Gap(bottom: 5).With(Ui.Word(me ? text : foe + ": " + text, 15));
            s.style.alignSelf = Align.FlexStart;
            text = null;
            said.Add(s);
            s.Slide(-24, 0, 0.2f);
            s.schedule.Execute(s.RemoveFromHierarchy).StartingIn(2600);
        }

        public void Tick(Match m, bool playing, bool over)
        {
            var live = net.Room != null && net.State == Online.Link.Playing;
            var gone = net.State is Online.Link.Left or Online.Link.Away;
            var on = m != null && (playing || over);
            this.Show(on);
            if (!on) return;
            bars.Show(playing && live);
            talk.Show(live && net.Room.Chatty);
            if (menu.Shown() && (!talk.Shown() || App.Now > close)) Menu(false);
            var strength = net.Quiet > 0 ? 1 : net.Bars;
            if (strength != shown)
            {
                shown = strength;
                bars.MarkDirtyRepaint();
            }
            // 横着拿看成绩单：右边是成绩，说话的按钮挪到左边
            var left = lying && !playing;
            if (left != flipped)
            {
                flipped = left;
                talk.Pin(left ? 0 : (float?)null, 0, left ? (float?)null : 58);
                menu.Pin(left ? 0 : (float?)null, 52, left ? (float?)null : 4);
            }
            said.Pin(left ? 62 : 0, playing ? 108 : left ? 4 : 0);
            if (m.Phase != Phase.Rally)
            {
                Pop(ref mine, true);
                Pop(ref theirs, false);
            }
            var key = !playing ? "" : gone ? "gone" + net.State : net.Quiet > 0 ? "quiet" + net.Quiet : "";
            if (key == note) return;
            var first = note == "";
            note = key;
            wait.Show(key != "");
            if (key == "") return;
            waiting.text = gone ? net.State == Online.Link.Away ? Say("You were away for too long.") : Say("Your friend has left.") : Say("Waiting for {name}…", ("name", foe)) + " " + net.Quiet;
            stop.Show(gone || net.Quiet >= Room.Enough);
            ((Label)stop[0]).text = gone ? Say("Back") : Say("Cancel");
            if (first) wait.Slide(0, -16, 0.2f);
        }

        /// <summary>手指落在这几样上不算打球</summary>
        public bool Blocks(Vector2 at)
        {
            if (!this.Shown()) return false;
            bool In(VisualElement e, float by) => e.Shown() && e.worldBound is var r && new Rect(r.x - by, r.y - by, r.width + by * 2, r.height + by * 2).Contains(at);
            return In(talk, 6) || In(menu, 6) || (In(wait, 4) && stop.Shown());
        }
    }

    // ———— 页

    /// <summary>联机的页：有新消息、转了方向就照现在的样子重排</summary>
    public abstract class NetPage : Page
    {
        protected readonly Online Net;
        protected NetPage(App app) : base(app) => Net = app.Net;
        public abstract Page Again();

        /// <summary>一到九级的颜色：越往上越亮，九级是墨底荧光字</summary>
        static readonly string[] tint = { "#ffffff", "#9fe8c3", "#a8d8ff", "#c8beff", "#ffb3cf", "#ffc98f", "#ffe36e", "#d4f33f", "#17140f" };
        static readonly string[] metal = { "#ffd34d", "#dfe3ea", "#f0a56b" };
        protected static Slab Badge(int level, float size) => new Slab(Tone.Of(tint[level - 1]), 2).Size(size * 1.2f, size).With(Ui.Word(level.ToString(), size * 0.58f, level == 9 ? Tone.Lime : Tone.Ink));
        /// <summary>上周前三名</summary>
        protected static Slab Medal(int place, float size) => new Slab(Tone.Of(metal[Mathf.Clamp(place, 1, 3) - 1]), 2).Size(size * 1.2f, size).With(Ui.Word(place.ToString(), size * 0.6f));

        /// <summary>我几级，离下一级还差多少</summary>
        protected static Slab Climb(Standing s, int? change = null, bool rose = false)
        {
            var from = change is > 0 && !rose ? Mathf.Max(0, s.Next - change.Value / 100f) : s.Next;
            var u = 0f;
            var bar = Locker.Bar(() => (from, Mathf.Lerp(from, s.Next, u), true));
            if (change is > 0 && !rose) bar.Play(0.9f, x =>
            {
                u = Ui.Out(x);
                bar.MarkDirtyRepaint();
            });
            else u = 1;
            var badge = Badge(s.Level, 40);
            if (rose) badge.Pop(2.2f, 0.4f);
            var text = rose ? Say("Level up: {n}", ("n", s.Level)) : Say("Level {n}", ("n", s.Level));
            return new Slab(rose ? Tone.Lime : Tone.Cream, 2, 3).Size(null, 58).Pad(16, 0).With(badge.Gap(right: 12), Ui.Column(
                Ui.Row(Ui.Word(text, 17).Grow(), change is { } n && n != 0 ? new Slab(n > 0 ? Tone.Lime : Tone.Peach, 1.5f).Pad(9, 0).Gap(right: 7).With(Ui.Word(n > 0 ? "+" + n : "−" + -n, 14)) : null, Ui.Word(s.Level >= 9 ? s.Rating.ToString() : s.Rating % 100 + "/100", 13, Tone.Soft)),
                bar.Gap(top: 5)).Grow());
        }
        /// <summary>转圈</summary>
        public static VisualElement Spin(float size = 18)
        {
            var e = new Sketch(size, size, p =>
            {
                p.BeginPath();
                p.Arc(new Vector2(size / 2, size / 2), size / 2 - 2, 0, 270);
                p.strokeColor = Tone.Ink;
                p.lineWidth = 3;
                p.lineCap = LineCap.Round;
                p.Stroke();
            });
            e.schedule.Execute(() => e.style.rotate = new Rotate(App.Now * 400 % 360)).Every(16);
            return e;
        }
        protected static Slab Notice(string text, bool busy, Color? tone = null) => new Slab(tone ?? Tone.Cream, 2, 3).Size(null, 58).Pad(18, 0).With(busy ? Spin().Gap(right: 10) : null, Ui.Text(text, 16, null, true).Grow());
        protected static Label Small(string text, Color? color = null)
        {
            var l = Ui.Text(text, 13, color ?? Color.white);
            return l;
        }
        /// <summary>名单后面压暗，人和观众不抢字</summary>
        protected void Dim()
        {
            var dim = new VisualElement { pickingMode = PickingMode.Ignore }.Pin(-200, -200, -200, -200);
            dim.Shade();
            Add(dim);
        }
        protected static void Clip(Label l)
        {
            l.style.whiteSpace = WhiteSpace.NoWrap;
            l.style.overflow = Overflow.Hidden;
            l.style.textOverflow = TextOverflow.Ellipsis;
            l.style.flexShrink = 1;
        }
    }

    /// <summary>联机：普通对战、排位、和朋友打，下面是榜</summary>
    public sealed class Arena : NetPage
    {
        /// <summary>重排以后榜还停在刚才看的地方</summary>
        static float scrolled;
        public Arena(App app) : base(app)
        {
            var busy = Net.Seeking || Net.Found != "";
            // 找人的时候只有下面几行，让自己的人露出来
            if (!busy) Dim();
            Add(Round("chevronLeft", () =>
            {
                Net.Quit();
                app.Go(new Home(app));
            }).Pin(0, 0));
            Add(Named(busy ? Say(Net.Way == Way.Casual ? "Quick match" : "Ranked") : Say("Online"), 34, 300).Pin(64, 0));

            var top = Ui.Column();
            if (Net.Prize is { } won && !busy) top.Add(new Slab(Tone.Butter, 2, 3).Size(null, 50).Pad(16, 0).Gap(bottom: 8, right: 3).With(Medal(won.Place, 28).Gap(right: 10), Ui.Word(Say("Last week: {n}", ("n", won.Place)), 15).Grow(), new Icon("coins", 16).Gap(right: 4), Ui.Word("+" + won.Points, 16)));
            if (Cloud.In && Net.Mine != null && !(busy && Net.Way == Way.Casual)) top.Add(Climb(Net.Mine).Gap(bottom: 8, right: 3));
            if (Net.Found != "") top.Add(Notice(Net.Returning ? Say("Reconnecting…", ("name", Net.Found)) : Say("Found {name}. Connecting…", ("name", Net.Found)), true, Tone.Lime).Gap(right: 3));
            else if (Net.Seeking)
            {
                var clock = Ui.Word("", 16);
                void Show() => clock.text = Net.Sought / 60 + ":" + (Net.Sought % 60).ToString("00");
                Show();
                clock.schedule.Execute(Show).Every(200);
                top.Add(Notice(Say("Searching for opponent"), true).Gap(right: 3).With(clock));
                top.Add(Small(Say("If no one is online, you’ll play a ghost (AI).")).Gap(4, 10, 4, 10));
                top.Add(Plain(Say("Cancel"), Net.Stop).Gap(right: 3));
            }
            else
            {
                if (Net.Wrong != "") top.Add(Notice(Net.Wrong, false, Tone.Peach).Gap(bottom: 8, right: 3));
                var friend = Half(Say("Play a friend"), () => app.Go(new Partners(app))).Grow();
                if (Cloud.In)
                {
                    var quick = Say("Quick match");
                    // 榜上、对面都要看得到名字：没起昵称的先起一个
                    top.Add(Main(quick, "bolt", () => Account.Ask(app, () => Net.Seek(Way.Casual), true), Ui.Fit(quick, 26, 220)).Size(null, Lying ? 58 : 70).Gap(right: 5));
                    var ranked = Half(Say("Ranked"), () => Account.Ask(app, () => Net.Seek(Way.Ranked), true)).Grow();
                    ranked.Fill = Tone.Butter;
                    top.Add(Ui.Row(ranked, friend.Gap(4)).Gap(top: 10, right: 3));
                    top.Add(Small(Say("First to 11. Not ranked.")).Gap(4, 8, 4));
                }
                else
                {
                    var sign = Say("Sign in to play online");
                    top.Add(Main(sign, "", () => Account.Ask(app, () => app.Go(new Arena(app)), true), Ui.Fit(sign, 24, 280)).Size(null, Lying ? 58 : 70).Gap(right: 5));
                    top.Add(Ui.Row(friend).Gap(top: 10, right: 3));
                }
            }

            var list = busy ? null : Table();
            if (Lying)
            {
                var half = Mathf.Min(360, app.Size.x * 0.42f);
                Add(busy ? top.Size(half).Pin(right: 2, bottom: 6) : top.Size(half).Pin(0, 56));
                if (list != null) Add(list.Pin(half + 18, 0, 0, 0));
            }
            else
            {
                Add(busy ? top.Pin(0, null, 0, 8) : Ui.Column(top, list?.Grow().Gap(top: 14)).Pin(0, 58, 0, 0));
            }
            top.Slide(-50, 0, 0.32f, 0.04f);
            list?.Slide(50, 0, 0.32f, 0.08f);
            Cover = Lying ? new Vector2(0.5f, 0) : new Vector2(0, busy ? 0.24f : 0.5f);
        }
        public override Page Again() => new Arena(App);

        VisualElement Table()
        {
            var b = Net.Table;
            var box = Ui.Column();
            box.style.flexShrink = 1;
            box.style.minHeight = 0;
            var tabs = Ui.Row();
            var size = Ui.Even(Array.ConvertAll(Online.Kinds, x => Say(x.Item2)), 15, Mathf.Min(App.Size.x - 28, 380));
            foreach (var (kind, name) in Online.Kinds)
            {
                var on = Net.Kind == kind;
                tabs.Add(new Slab(on ? Tone.Ink : Tone.White, 2).Size(null, 44).Tab().Gap(kind == "week" ? 0 : -3).With(Ui.Word(Say(name), size, on ? Tone.Lime : Tone.Ink)).Press(() =>
                {
                    Net.Kind = kind;
                    scrolled = 0;
                    App.Go(new Arena(App), false);
                }));
            }
            box.Add(tabs);
            var me = b?.Rows.Find(r => r.Me) ?? b?.Near.Find(r => r.Me);
            box.Add(Ui.Row(Small(Net.Kind == "week" ? Say("Resets in {n} day|Resets in {n} days", ("n", b?.Days ?? 7)) : "").Grow(), me == null ? null : Ui.Word(Say("Your rank: {n}", ("n", me.Rank)), 14, Color.white)).Gap(4, 7, 4, 5));
            if (b == null) return box;
            if (b.Rows.Count == 0)
            {
                if (Net.Kind == "friends" && !Cloud.In) box.Add(Plain(Say("Sign in to see your friends"), () => Account.Ask(App, () => App.Go(new Arena(App)))));
                else
                {
                    var l = Ui.Text(Net.Kind == "week" ? Say("Top 3 win 600, 400 and 200 points") : Net.Kind == "all" ? Say("No one on the board yet") : Say("None of your friends have played yet."), 15, Tone.Ink);
                    box.Add(new Slab(Tone.Cream, 2).Pad(26, 14).With(l.Grow()));
                }
                return box;
            }
            var list = Ui.Scroll(ScrollViewMode.Vertical);
            foreach (var r in b.Rows) list.Add(Line(r));
            if (b.Near.Count > 0)
            {
                var dots = White("···", 16);
                dots.style.alignSelf = Align.Center;
                list.Add(dots);
                foreach (var r in b.Near) list.Add(Line(r));
            }
            list.style.flexShrink = 1;
            list.style.flexGrow = 1;
            box.Add(list);
            var was = scrolled;
            list.schedule.Execute(() =>
            {
                list.scrollOffset = new Vector2(0, was);
                list.verticalScroller.valueChanged += v => scrolled = v;
            });
            return box;
        }
        Slab Line(Online.Row r)
        {
            var name = Ui.Word(r.Name, 17);
            Clip(name);
            var rank = Ui.Word(r.Rank.ToString(), 15).Size(28);
            rank.style.unityTextAlign = TextAnchor.MiddleCenter;
            return new Slab(r.Me ? Tone.Lime : Tone.Cream, 2).Size(null, 48).Pad(12, 0).Gap(0, 0, 2, 4).With(rank, Badge(r.Level, 28).Gap(6, 0, 10), name.Grow(),
                r.Medal > 0 ? Medal(r.Medal, 24).Gap(6) : null, Ui.Word(Net.Kind == "week" ? "+" + r.Week : r.Rating.ToString(), 15).Gap(10, 0, 4)).Press(() => Net.Open(r.Card));
        }
    }

    /// <summary>名片：画面里站着那个人，下面是他几级、怎么打。自己的那张下面是战绩</summary>
    public sealed class Dossier : NetPage
    {
        readonly Card card;
        public Outfit Outfit => card.Outfit;
        public Dossier(App app, Card card, bool ask = true) : base(app)
        {
            this.card = card;
            if (card.Me && ask) Net.Recall();
            Add(Round("chevronLeft", () => app.Go(new Arena(app))).Pin(0, 0));
            var s = card.Standing;
            var name = Ui.Word(card.Name, 22);
            Clip(name);
            var facts = new List<string>();
            if (s.Rank > 0) facts.Add("#" + s.Rank);
            facts.Add(s.Rating.ToString());
            if (card.Medals > 0) facts.Add(Say("{n} medal|{n} medals", ("n", card.Medals)));
            var sheet = Ui.Column(new Slab(Tone.Cream, 2, 3).Size(null, 68).Pad(18, 0).Gap(right: 3).With(Badge(s.Level, 44).Gap(right: 14), Ui.Column(name, Ui.Word(string.Join(" · ", facts), 14, Tone.Soft)).Grow()));
            if (s.Wins + s.Losses > 0)
            {
                var form = Ui.Row();
                foreach (var won in card.Form)
                {
                    var w = won;
                    form.Add(new Slab(w ? Tone.Lime : Tone.Pale, 2).Size(18, 16).Gap(3));
                }
                sheet.Add(new Slab(Tone.White, 2).Size(null, 46).Pad(20, 0).Gap(right: 3, top: 6).With(Ui.Word(Say("{n} won, {m} lost", ("n", s.Wins), ("m", s.Losses)), 16).Grow(), form));
            }
            var chips = Ui.Row().Gap(top: 6);
            chips.style.flexWrap = Wrap.Wrap;
            void Chip(string text, Color tone) => chips.Add(new Slab(tone, 2).Pad(14, 4).Gap(0, 0, 2, 4).With(Ui.Word(text, 14)));
            Chip(Say(KitRules.RacketOf(card.Outfit.Racket).Name), Tone.White);
            Chip(Say(StringRules.CordOf(card.Outfit.String).Name) + " · " + Say("{n} lb", ("n", card.Outfit.Tension)), Tone.White);
            foreach (var h in card.Habits()) Chip(Say(h), Tone.Of("#c8beff"));
            sheet.Add(chips);
            if (!card.Me)
            {
                var play = Say("Play ghost");
                sheet.Add(Main(play, "bolt", () => app.Face(new Versus { Foe = card.Clone() }), Ui.Fit(play, 24, 240)).Size(null, Lying ? 58 : 66).Gap(top: 6, right: 5));
                sheet.Add(Small(Say("AI opponent. Not ranked.")).Gap(4, 10, 4));
            }
            else if (Net.History is { } all) sheet.Add(Past(all));
            if (Lying) Add(sheet.Size(Mathf.Min(400, app.Size.x * 0.48f)).Pin(right: 0, bottom: 2));
            else Add(sheet.Pin(0, null, 0, 6));
            sheet.Slide(0, 60);
            Cover = Lying ? new Vector2(0.5f, 0) : new Vector2(0, card.Me ? 0.52f : 0.4f);
        }
        public override Page Again() => new Dossier(App, card, false);

        VisualElement Past(List<Online.Past> all)
        {
            if (all.Count == 0) return new Slab(Tone.Cream, 2).Pad(26, 14).Gap(top: 4, right: 3).With(Ui.Text(Say("Your ranked matches will show up here."), 15).Grow());
            var list = Ui.Scroll(ScrollViewMode.Vertical);
            list.style.maxHeight = Lying ? 130 : 232;
            foreach (var p in all)
            {
                var name = Ui.Word(p.Name + (p.Clone ? " · " + Say("Ghost") : ""), 15);
                Clip(name);
                var change = Ui.Word(p.Change > 0 ? "+" + p.Change : p.Change < 0 ? "−" + -p.Change : "0", 14, p.Change < 0 ? Tone.Soft : Tone.Ink).Size(38);
                change.style.unityTextAlign = TextAnchor.MiddleRight;
                list.Add(new Slab(Tone.White, 2).Size(null, 40).Pad(16, 0).Gap(0, 0, 3, 3).With(new Slab(p.Won ? Tone.Lime : Tone.Pale, 2).Size(18, 16).Gap(right: 10), name.Grow(),
                    p.Mine is { } a && p.Theirs is { } b ? Ui.Word(a + "–" + b, 14).Gap(8) : null, change));
            }
            return Ui.Column(White(Say("Recent matches"), 16).Gap(4, 4, 0, 4), list);
        }
    }

    /// <summary>和朋友打：发链接，等他进来</summary>
    public sealed class Partners : NetPage
    {
        readonly ScrollView list = Ui.Scroll(ScrollViewMode.Vertical);
        readonly TextField entry;
        public Partners(App app, string typed = "") : base(app)
        {
            Dim();
            Add(Round("chevronLeft", () => app.Go(new Home(app))).Pin(0, 0));
            Add(Named(Say("Play a friend"), 30, app.Size.x - 108).Pin(64, 0));
            var width = Mathf.Min(430, app.Size.x - 32);
            var sheet = Ui.Column().Size(width).Pin((app.Size.x - width) / 2, 56, null, 8);
            Add(sheet);
            sheet.Add(list.Grow());
            list.contentContainer.Pad(4, 4);
            if (Cloud.In)
            {
                list.Add(Spin());
                schedule.Execute(Load);
            }
            else list.Add(Plain(Say("Sign in to see your friends"), () => Account.Ask(app, () => app.Go(new Partners(app)))));
            TextField field = null;
            Slab box;
            (box, field) = Desk.Input(Say("Room code"), typed, TouchScreenKeyboardType.ASCIICapable, false, Join);
            entry = field;
            void Join()
            {
                var input = field.value.Trim().ToLowerInvariant();
                var code = Room.IsCode(input) ? input : Online.RoomOf(input);
                if (code == "") app.Tell(Say("Invalid room code"));
                else Net.Meet(code);
            }
            sheet.Add(Ui.Row(box.Grow(), Plain(Say("Join"), Join).Gap(6, 4)).Gap(top: 6, right: 4));
            sheet.Add(Plain(Say("Create room"), () => Net.Meet()).Gap(top: 8, right: 4));
        }
        async void Load()
        {
            var user = Cloud.User;
            var a = await Cloud.Rpc("my_friends");
            if (App.Page != this || Cloud.User != user) return;
            list.Clear();
            if (!a.Ok)
            {
                list.Add(Plain(Say("Try again"), () => { list.Clear(); list.Add(Spin()); Load(); }));
                return;
            }
            var invites = new Dictionary<string, string>();
            if (a.Data.List("friends").Count > 0)
            {
                var inbox = await Cloud.Rpc("my_threads");
                if (App.Page != this || Cloud.User != user) return;
                if (inbox.Ok && inbox.Data is List<object> threads)
                    foreach (var thread in threads)
                    {
                        var last = thread.At("last");
                        if (thread.Text("kind") != "dm" || last == null || last.Flag("mine")) continue;
                        var body = last.Text("body");
                        var url = body.Substring(body.LastIndexOf('\n') + 1);
                        var code = Online.RoomOf(url);
                        if (code == "" || url != Online.LinkOf(code) || !DateTimeOffset.TryParse(last.Text("created_at"), out var sent)
                            || DateTimeOffset.UtcNow - sent > TimeSpan.FromMinutes(5)) continue;
                        invites[thread.Text("id")] = code;
                    }
            }
            foreach (var f in a.Data.List("friends"))
            {
                var id = f.Text("id");
                var name = f.Text("nickname");
                if (id == "") continue;
                var label = Ui.Word(name, 16);
                Clip(label);
                var invited = invites.TryGetValue(id, out var room);
                var invite = Plain(invited ? Say("Join") : Say("Invite"), () =>
                {
                    if (App.Page != this || user != Cloud.User) return;
                    if (invited) Net.Meet(room);
                    else Net.Invite(id, name);
                });
                list.Add(new Slab(Tone.Cream, 2).Pad(12, 6).With(label.Grow(), invite).Gap(bottom: 6));
            }
            if (list.contentContainer.childCount == 0) list.Add(Notice(Say("No friends yet"), false));
        }
        // 转了方向：打了一半的房间码留着
        public override Page Again() => new Partners(App, entry.value);
    }

    public sealed class Lobby : NetPage
    {
        public Lobby(App app) : base(app)
        {
            void Back()
            {
                Net.Quit();
                app.Go(new Partners(app));
            }
            Add(Round("chevronLeft", Back).Pin(0, 0));
            var title = Say("Play a friend");
            Add(Named(title, 34, app.Size.x - 110).Pin(64, 0));
            var sheet = Ui.Column();
            switch (Net.State)
            {
                case Online.Link.Waiting:
                {
                    sheet.Add(new Slab(Tone.Cream, 2, 3).Pad(18, 12).Gap(right: 3).With(Ui.Word(Say("Room code"), 16).Grow(), Ui.Word(Net.Code, 23)));
                    if (Net.Invited != "") sheet.Add(Notice(Net.Invited, false).Gap(top: 6, right: 3));
                    var send = Say("Invite friends");
                    sheet.Add(Main(send, "share", () => Sharing.Send(Say("Play badminton with me") + " · " + Net.Code, Online.LinkOf(Net.Code)), Ui.Fit(send, 26, 230)).Gap(top: 8, right: 5));
                    var row = Ui.Row(Spin(16), Ui.Word(Say("Waiting for your friend to join"), 15).Gap(9));
                    sheet.Add(new Slab(Tone.White, 2).Size(null, 44).Gap(top: 10, right: 3).With(row));
                    break;
                }
                case Online.Link.Joining:
                    sheet.Add(Notice(Say("Joining match"), true).Gap(right: 3));
                    break;
                default:
                    sheet.Add(Notice(Net.State == Online.Link.Full ? Say("Two people are already playing here.") : Net.State == Online.Link.Failed ? Say("Couldn’t connect. Check your network and try again.") : Net.State == Online.Link.Away ? Say("You were away for too long.") : Say("Your friend has left."), false, Tone.Peach).Gap(right: 3));
                    sheet.Add(Plain(Say("Back"), Back).Gap(top: 8, right: 3));
                    break;
            }
            var small = Small(Say("Same overall for both players"));
            sheet.Add(small.Gap(4, 10, 4));
            if (Lying) Add(sheet.Size(Mathf.Min(380, app.Size.x * 0.46f)).Pin(right: 4, bottom: 6));
            else Add(sheet.Pin(0, null, 4, 8));
            sheet.Slide(0, 60);
            Cover = Lying ? new Vector2(0.5f, 0) : new Vector2(0, 0.3f);
        }
        public override Page Again() => new Lobby(App);
    }

    /// <summary>联机、和克隆体打完：谁赢、几比几、升降多少分，再来一场或者找下一个</summary>
    public sealed class Outcome : NetPage
    {
        readonly Bout bout;
        public Outcome(App app, Bout bout, bool slide = true) : base(app)
        {
            this.bout = bout;
            var v = bout.Versus;
            var foe = Bout.NameOf(bout.Rival.Name);
            var paired = v.Way is Way.Casual or Way.Ranked;
            var here = v.Live && Net.State == Online.Link.Playing;
            // 打到一半没了的
            var broken = bout.Match.Phase != Phase.Over;
            // 没打完就没有收场的镜头，场地还在后面：压暗，不和人叠在一起
            if (broken) this.Shade();
            var wide = Lying ? Mathf.Min(400, app.Size.x * 0.48f) : app.Size.x - 32;
            var (box, gap) = Lying ? (new Vector2(70, 54), 7) : (new Vector2(92, 74), 10);
            var says = broken ? Net.State == Online.Link.Away ? Say("You were away for too long.") : Say("{name} left the match", ("name", foe)) : bout.Won ? Say("You beat {name}", ("name", foe)) : Say("{name} wins", ("name", foe));
            var title = new Big(Ui.Fit(says, Lying ? 28 : 38, wide - (Lying ? box.x * 2 + 10 : 0)), bout.Won || broken ? Tone.Lime : Color.white) { Text = says };
            var font = Lying ? 34 : 46;
            var score = Ui.Row(new Slab(Tone.Lime, 3, 5).Size(box.x, box.y).With(Ui.Word(bout.Match.Score(1).ToString(), font)), new Slab(Tone.Coral, 3, 5).Size(box.x, box.y).Gap(-6).With(Ui.Word(bout.Match.Score(-1).ToString(), font)));
            var sheet = Ui.Column(Lying ? Ui.Row(title.Grow(), score) : title, Lying ? null : score.Gap(top: 2));
            if (!Lying) title.style.alignSelf = score.style.alignSelf = Align.FlexStart;

            if (v.Way == Way.Ranked && Net.Mine != null)
            {
                sheet.Add(Climb(Net.Mine, Net.Change, Net.Rose).Gap(top: gap, right: 4));
                if (v.Live && Net.Change == null) sheet.Add(Small(broken ? Say("If they don’t come back within a minute, the win is yours.") : Say("Waiting for {name}’s result", ("name", foe))).Gap(4, 5, 4));
            }
            else if (v.Way == Way.Casual) sheet.Add(Small(Say("Not ranked")).Gap(4, gap, 4));

            if (!broken)
            {
                var half = (wide - 4 - (Lying ? 76 : 0)) / 2;
                sheet.Add(Ui.Row(Stat(Say("Fastest smash"), bout.Smash > 0 ? Say("{n} km/h", ("n", bout.Smash)) : "–", bout.NewSmash, half), Stat(Say("Longest rally"), Say("{n} shot|{n} shots", ("n", bout.Rally)), bout.NewRally, half), Lying ? new Slab(Tone.Butter, 2).Size(null, 50).Pad(14, 0).With(new Icon("coins", 16).Gap(right: 5), Ui.Word("+" + bout.Earned, 17)) : null).Gap(top: gap));
                // 横着拿矮：点数和上面两个放一行
                if (!Lying) sheet.Add(new Slab(Tone.Butter, 2, 3).Size(null, 44).Pad(18, 0).Gap(top: 6, right: 4).With(new Icon("coins", 20).Gap(right: 8), Ui.Word("+" + bout.Earned, 20).Grow(), Ui.Word(Say("{n} points", ("n", Count(Save.Points))), 14, Tone.Soft)));
            }

            void Home()
            {
                Net.Quit();
                app.Go(new Home(app));
            }
            Slab Go(string text, string icon, Action on) => Main(text, icon, on, Ui.Fit(text, 23, wide - (icon == "" ? 70 : 110))).Size(null, Lying ? 56 : 68).Gap(top: gap, right: 5);
            var next = Say("Find match");
            Slab side = null;
            // 真人还在，可以再来一场
            if (here)
            {
                var go = Go(Net.Again == 1 ? Say("Waiting for {name}…", ("name", foe)) : Net.Again == 2 ? Say("{name} wants to play again", ("name", foe)) : Say("Play again"), Net.Again == 1 ? "" : "play", Net.More);
                go.SetEnabled(Net.Again != 1);
                sheet.Add(go);
                if (paired) side = Plain(next, () => Net.Seek(v.Way), Ui.Fit(next, 17, wide - 190));
            }
            else if (paired) sheet.Add(Go(next, "bolt", () => Net.Seek(v.Way)));
            else if (v.Live) sheet.Add(Notice(Net.State == Online.Link.Away ? Say("You were away for too long.") : Say("Your friend has left."), false, Tone.Peach).Gap(top: gap, right: 4));
            else sheet.Add(Go(Say("Play again"), "play", () => app.Face(new Versus { Foe = v.Foe })));
            side ??= Half(Say("Leaderboard"), () =>
            {
                Net.Quit();
                app.Go(new Arena(app));
            });
            sheet.Add(Ui.Row(Plain(Say("Back"), Up = Home).Gap(right: 5), side.Grow()).Gap(top: gap, right: 4));
            if (slide)
            {
                var i = 0;
                foreach (var e in sheet.Children()) e.Slide(i % 2 == 0 ? -60 : 60, 0, 0.34f, 0.06f * i++);
                if (!broken) app.Coins();
            }
            if (Lying)
            {
                Add(sheet.Size(wide).Pin(right: 4, bottom: 4));
                Cover = new Vector2(0.5f, 0);
            }
            else
            {
                Add(sheet.Pin(0, null, 4, 6));
                Cover = new Vector2(0, 0.52f);
            }
        }
        public override Page Again() => new Outcome(App, bout, false);
    }
#endif
}
