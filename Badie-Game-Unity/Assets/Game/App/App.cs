using System;
using Badie.Rules;
using Badie.Scene;
using UnityEngine;
using UnityEngine.UIElements;
using static Badie.App.T;

namespace Badie.App
{
    /// <summary>整个 App：一个相机、一块界面，三维画面一直在后面，前面换页。场景里只有挂着它的一个空物体</summary>
    public sealed class App : MonoBehaviour
    {
        public static App One { get; private set; }

        public Save Save { get; private set; }
        public Rival Rival;
        public Stage Stage { get; private set; }
        public Bout Bout { get; private set; }
        public Hud Hud { get; private set; }
        public readonly Touches Touches = new();
        /// <summary>界面多大（点），安全区在哪（点，左上角是 0）</summary>
        public Vector2 Size { get; private set; }
        public Rect Safe { get; private set; }
        public bool Lying { get; private set; }

        /// <summary>测试用：三维画到 Paper、界面画到 Film 上，不看真的屏幕；存盘用别的名字；比赛的运气固定；每帧走固定的时间</summary>
        public static RenderTexture Paper, Film;
        public static float Step;
        public static float PaperScale = 3;
        public static Rect? PaperSafe;
        public static string Slot = "badie";
        public static uint? Seed;

        /// <summary>一个点几个像素</summary>
        public float Dense => scale;
        /// <summary>横屏的新流程、新界面。竖着拿、旧画风还是原来那一套</summary>
        public bool Fancy => Style.Pop && Lying;
        Slash slash;
        Blink blink;
        /// <summary>换一页。平时一眨眼就换好；big：进比赛、出成绩、升级这种大事才扫一片过去</summary>
        public void Sweep(Action middle, bool big = false)
        {
            if (!Fancy || slash.Busy && !big) middle();
            else if (big)
            {
                if (!slash.Busy) Stage.Sound?.Play(Sfx.Sweep);
                slash.Run(middle);
            }
            else blink.Run(middle);
        }
        Track tuned;
        /// <summary>现在该放哪首</summary>
        void Tune()
        {
            var now = Save.Quiet ? Track.None
                : mode == Mode.Play ? entering ? Track.Versus : Bout.Edge || Bout.First ? Track.Point : Track.Match
                : mode == Mode.Over ? page is null or Splash ? Track.None : page is Rise ? tuned : Track.Result
                : page is Title ? Track.Title : page is Maker ? Track.Maker : page is Draws or Odds or Reveal ? Track.Draw : Track.Lobby;
            if (now == tuned || Stage.Sound == null) return;
            tuned = now;
            Stage.Sound.Music(now, now is Track.None or Track.Point or Track.Versus ? 0.5f : 1.2f);
        }
        /// <summary>几级，还差多少：登录了听服务器的</summary>
        public int Rating =>
#if !BADIE_CN
            Net?.Mine?.Rating ??
#endif
            Save.Rating;
        Decider decider;
        /// <summary>看板娘正在说话；她在的时候，手指不打球</summary>
        Mascot talk;
        /// <summary>看板娘说一段，说完（或者跳过、说过了）接着 then。true = 这次真的说了</summary>
        public bool Speak(string id, Action then = null)
        {
            if (!Fancy || talk != null || !Mascot.Due(Save, id))
            {
                then?.Invoke();
                return false;
            }
            Save.Told.Add(id);
            Save.Keep();
            Touches.Reset();
            root.Add(talk = new Mascot(this, id, then));
            slash.BringToFront();
            return true;
        }
        /// <summary>说完了</summary>
        public void Heard(Mascot who)
        {
            who.RemoveFromHierarchy();
            if (talk == who) talk = null;
            Touches.Reset();
        }
        /// <summary>第一次走到这一页：介绍一句。等页面自己滑完</summary>
        void Introduce(Page here)
        {
            var id = here switch
            {
                Home => Save.Told.Contains("won") ? "lobby" : "hello",
                Locker => "locker", Gym => Save.Guest ? "guest" : "gym", Cups => "cups", Quests => "quests", Draws => "draws",
                _ => "",
            };
            // 刚打完第一球进大厅说的是 lobby；说过一种就不再说另一种
            // 没登录说过的，登录了不再说一遍
            if (id == "gym" && Save.Told.Contains("guest")) return;
            if (id == "" || id == "lobby" && Save.Told.Contains("hello") || id == "hello" && Save.Told.Contains("lobby") || !Mascot.Due(Save, id)) return;
            here.After(id is "lobby" or "hello" ? 0.7f : 0.45f, () =>
            {
                if (page == here && mode != Mode.Play) Speak(id);
            });
        }

        Camera eye;
        UIDocument sheet;
        PanelSettings panel;
        VisualElement root;
        Page page;
        float scale;
        Vector2Int pixels;
        Rect safePixels;
        /// <summary>正在演出场；打完了、赢的人在跳</summary>
        bool entering, curtain;
        float curtainLeft;
        string met = "";

        /// <summary>打开到现在多少秒，按帧走</summary>
        public static float Now { get; private set; }
        /// <summary>测试用：用哪种语言；现在在哪一页</summary>
        public static string Tongue;
        public string Where => page?.GetType().Name;
        public Page Page => page;
        public bool Playing => mode == Mode.Play;
        /// <summary>正在打的是锦标赛哪一次报名；null = 平常的比赛</summary>
        Run cup;
        /// <summary>正在打的是联机、和克隆体的一场；null = 不是</summary>
        Versus versus;
        public Online Net { get; private set; }
        /// <summary>上一次练的哪项、第几档</summary>
        public (DrillId Id, int Level) Last = (DrillId.Smash, 0);
        /// <summary>成绩卡上的数，转了方向要重排</summary>
        (int Hits, (int, int) Was, bool Record) scored;

        enum Mode { Menu, Play, Over }
        Mode mode;

        void Awake()
        {
            One = this;
            // 只给试玩对比用：比赛照真实时间走，人和球都不剪快
            if (Asked("-realtime")) PaceRules.Tempo = 1;
#if UNITY_STANDALONE && !UNITY_EDITOR
            // 电脑屏幕多少赫兹的都有：跟着屏幕刷新画。144 的屏上每秒只画 120 帧，就有二十几帧要多停一次，看着一顿一顿
            QualitySettings.vSyncCount = 1;
            Application.targetFrameRate = -1;
#else
            Application.targetFrameRate = 120;
            QualitySettings.vSyncCount = 0;
#endif
            Screen.sleepTimeout = SleepTimeout.NeverSleep;
            Input.multiTouchEnabled = true;
#if UNITY_ANDROID && !UNITY_EDITOR
            Droid.Smooth(Application.targetFrameRate);
#endif
            T.Load(Tongue ?? T.Phone());
            Save = new Save(Slot);
#if UNITY_STANDALONE && !UNITY_EDITOR && !BADIE_CN
            // 电脑版只用来试：没登录就用本机的测试账号，能买能练，每次打开点数补到十万。不碰服务器
            if (Save.Guest) Save.Who = "pilot";
            if (Save.Local && Save.Points < 100000)
            {
                Save.Points = 100000;
                Save.Keep();
            }
#endif
            Rival = RosterRules.Opponents[Mathf.Clamp(Save.Progress.Open, 1, ProgressRules.Last) - 1];

            eye = new GameObject("eye").AddComponent<Camera>();
            eye.targetTexture = Paper;
            Measure(true);
            Lettering.Local = Type.Own;
            Stage = new Stage(eye, n => Resources.Load<TextAsset>(n.StartsWith("props") ? "art/" + n : "game/" + n).bytes, n => Resources.Load<Texture2D>("art/" + n), Resources.Load<Font>("fonts/Nunito-Black"));
            Stage.CityName = c => Say(c);
            Stage.Rehearse(Resources.Load<TextAsset>("game/cheers").bytes);
            // 自动截图的时候不出声
            if (!Film && !Asked("-quiet")) Stage.Sound = Badie.Sound.Sound.Create(Save.Muted);
            Buzz.Ready();

            panel = Instantiate(Resources.Load<PanelSettings>("ui/Panel"));
            panel.scaleMode = PanelScaleMode.ConstantPixelSize;
            panel.scale = scale;
            panel.targetTexture = Film;
            panel.clearColor = Film;
            sheet = gameObject.AddComponent<UIDocument>();
            sheet.panelSettings = panel;
            root = sheet.rootVisualElement;
            root.pickingMode = PickingMode.Ignore;
            Hud = new Hud(() => Pause(true), Skip, () => Drilled(false));
            root.Add(Hud);
            Hud.Resize(Size, Safe, Lying);
            Hud.Show(false);
            Net = new Online(this);
            root.Add(Net.Side);
            Net.Side.Resize(Size, Safe, Lying);
            Apply();
            Backstage();
            root.Add(slash = new Slash());
            root.Add(blink = new Blink());
#if BADIE_CN
            // 实名认证过了才有首页
            RealName.Ask(Arrive);
#else
            Arrive();
#endif
            Stage.Warm();
            Sync.Wake(this);
            Shop.Wake();
            Net.Wake();
        }

        void Arrive()
        {
            if (Fancy) Go(new Title(this));
            else Go(new Home(this));
        }
        /// <summary>标题点了一下：第一次来先捏一个自己，别的直接到大厅</summary>
        public void Open()
        {
            if (Save.Drilled || Save.Progress.Last != "") Go(new Home(this));
            else Go(new Maker(this, true, Say("That’s me"), () => Sweep(First, true), null, 1));
        }

#if UNITY_STANDALONE && !UNITY_EDITOR
        // 电脑版只用来试：-quiet 不出声，-measure 不限帧数、每两秒记一次每帧多少毫秒、声音最响多少
        static bool Asked(string what) => Array.IndexOf(Environment.GetCommandLineArgs(), what) >= 0;
        float since, worst, loud;
        readonly float[] heard = new float[1024];
        int counted;
        void LateUpdate()
        {
            if (!Asked("-measure")) return;
            Application.targetFrameRate = -1;
            QualitySettings.vSyncCount = 0;
            var t = Time.unscaledDeltaTime;
            (since, worst, counted) = (since + t, Mathf.Max(worst, t), counted + 1);
            AudioListener.GetOutputData(heard, 0);
            foreach (var x in heard) loud = Mathf.Max(loud, Mathf.Abs(x));
            if (since < 2) return;
            Debug.Log($"BADIE {mode} {since / counted * 1000:0.0} 毫秒一帧，最慢 {worst * 1000:0.0}，声音 {loud:0.000}");
            (since, worst, counted, loud) = (0, 0, 0, 0);
        }
#else
        static bool Asked(string what) => false;
#endif

        void OnDestroy()
        {
            Net?.Sleep();
            Ui.Clear();
            Sync.Sleep();
            Stage?.Dispose();
            One = null;
        }

        /// <summary>屏幕多大、一个点几个像素。转了方向就重排</summary>
        void Measure(bool first = false)
        {
            var now = Paper ? new Vector2Int(Paper.width, Paper.height) : new Vector2Int(Screen.width, Screen.height);
            var safe = Paper ? PaperSafe ?? new Rect(0, 0, now.x, now.y) : Screen.safeArea;
            if (!first && now == pixels && safe == safePixels) return;
            (pixels, safePixels) = (now, safe);
            // 苹果手机：三倍屏 400 dpi 以上，别的都是两倍
            var density = Paper ? PaperScale : Screen.dpi > 380 ? 3f : Screen.dpi > 200 ? 2f : 1f;
            Stage.Density = density;
            // 平板上放大一点，别让按钮缩在角落里
            var big = Mathf.Clamp(Mathf.Min(now.x, now.y) / density / 430, 1, 1.5f);
            scale = density * big;
            Size = new Vector2(now.x, now.y) / scale;
            Safe = new Rect(safe.x / scale, (now.y - safe.yMax) / scale, safe.width / scale, safe.height / scale);
            Lying = now.x > now.y;
            if (first) return;
            panel.scale = scale;
            Hud.Resize(Size, Safe, Lying);
            Net.Side.Resize(Size, Safe, Lying);
            // 说到一半转了方向：停在同一句重排；竖过来就不说了
            if (talk != null && !Fancy) talk.End();
            else if (talk != null)
            {
                talk.RemoveFromHierarchy();
                root.Add(talk = (Mascot)talk.Again());
            }
#if !BADIE_CN
            if (page is NetPage net) Go(net.Again(), false);
            else if (page is Desk d) Go(d.Again(), false);
            else if (page is Till t) Go(t.Again(), false);
            else if (page is Receipts paid) Go(paid.Again(), false);
            else
#endif
            if (page is Act a) Go(a.Again(), false);
            else if (page is Ladder) Go(new Ladder(this), false);
            else if (page is Strings s) Go(s.Again(), false);
            else if (page is Cups c) Go(c.Again(), false);
            else if (page is Placed p) Go(p.Again(), false);
            else if (page is Over) Go(new Over(this, Bout, false), false);
            else if (page is Options) Go(new Options(this, mode == Mode.Play), false);
            else if (page is Gym) Go(new Gym(this, Last.Id, Last.Level), false);
            else if (page is Report) Go(new Report(this, Last.Id, Last.Level, scored.Hits, scored.Was, scored.Record, false), false);
        }

        /// <summary>设置改了</summary>
        public void Apply()
        {
            Buzz.Off = Save.Still;
            Stage.Sound?.Mute(Save.Muted);
            var view = Save.FirstPerson ? View.First : View.Behind;
            if (mode == Mode.Play && Stage.View != view) Stage.Show(view);
        }

        public static void Tap(Slab s)
        {
            Buzz.Tick(0.35f);
            One.Stage.Sound?.Play(s.Voice ?? (s.layout.height > 90 || s.layout.width > 260 ? Sfx.Tap : Sfx.Soft));
        }

        // ———— 换页

        public void Go(Page next, bool slide = true)
        {
#if !BADIE_CN
            // 在大厅里等人的时候去了别处：不等了
            if (Fancy && mode == Mode.Menu && page is Home && next is not (Home or Desk) && Net.Seeking) Net.Stop();
#endif
            page?.RemoveFromHierarchy();
            page = next;
            root.Add(next);
            talk?.BringToFront();
            blink.BringToFront();
            slash.BringToFront();
            if (next is not Maker) Stage.EndPreview();
            Stage.Lights = Fancy && next is Maker ? 0.12f : 1;
            // 刚弹出来的那句话留在最上面
            note?.BringToFront();
            if (!slide) Settle(next);
            if (next is not Strings) Stage.Stringing(null);
            if (slide) Introduce(next);
            if (mode == Mode.Play) return;
            Stage.MakeRoom(next.Cover);
            // 站着自己人的那几页
            var (bare, inside) = (next is Home, next is Home or Locker or Gym or Cups);
#if !BADIE_CN
            (bare, inside) = (bare || next is Arena, inside || next is Arena or Lobby);
#endif
            if (mode == Mode.Menu)
            {
                Stage.Shift = new Vector2(-next.Cover.x / 2, next.Cover.y / 2);
                if (bare) Undress();
            }
            else if (inside) Backstage();
#if !BADIE_CN
            if (next is Dossier card) Stage.Wear(card.Outfit);
#endif
            // 训练练的是自己那个人
            if (next is Gym) Stage.Wear(Mine);
        }
        /// <summary>自己的人，穿着现在的衣服</summary>
        Outfit Mine
        {
            get
            {
                var o = Shelf.Copy(Save.Outfit);
                o.Player = "you";
                return o;
            }
        }
        /// <summary>同一页里换个样子：不再滑一遍</summary>
        static void Settle(VisualElement e)
        {
            e.Still();
            e.style.translate = new Translate(0, 0);
            e.style.opacity = 1;
            foreach (var c in e.Children()) Settle(c);
        }
        /// <summary>账号里的点数、东西变了：显示着这些的页重排一遍</summary>
        public void Fresh()
        {
            if (mode == Mode.Menu && page is Home) Stage.Wear(Save.Outfit);
            // 当作转了一次方向，下一帧重排
            if (page is Home or Locker or Options or Quests) pixels = default;
#if !BADIE_CN
            if (page is Till or Passport) pixels = default;
#endif
        }
        void Close()
        {
            page?.RemoveFromHierarchy();
            page = null;
        }

        /// <summary>更衣室：三维画面里只留自己</summary>
        void Backstage()
        {
            mode = Mode.Menu;
            Bout = null;
            versus = null;
            Net?.Quit();
            curtain = entering = false;
            Hud.Fresh();
            Hud.Show(false);
            Stage.OnEvent = null;
            Stage.OnCut = null;
            Stage.Speed = 1;
            Stage.Play(new Match(Rival, new Badie.Rules.Options { Hand = RosterRules.PlayerOf(Save.Outfit.Player).Hand }), View.Locker, Say("You"), Save.Outfit);
            if (page != null) Stage.Shift = new Vector2(-page.Cover.x / 2, page.Cover.y / 2);
        }
        void Undress()
        {
            Stage.Audition(null);
            Stage.Detail = Detail.Player;
            Stage.Wear(Save.Outfit);
        }

        /// <summary>穿上看看</summary>
        public void Try(Outfit o, Shelf shelf)
        {
            Stage.Wear(o);
            Stage.Detail = shelf.Detail;
            Stage.Audition(shelf.Key == "win" ? o.Win : null);
        }
        public void Bought(Shelf shelf)
        {
            Coins();
            Stage.Wear(Save.Outfit);
            if (shelf.Key == "player") Stage.Audition(Save.Outfit.Win);
        }
        public void Spent() => Coins();
        /// <summary>点数到了、换到东西了</summary>
        public void Coins()
        {
            Buzz.Point(true);
            Stage.Sound?.Coins();
        }
        VisualElement note;
        /// <summary>说一句话，几秒后自己走</summary>
        public void Tell(string text)
        {
            var s = new Slab(Tone.Cream, 2, 4).Pad(22, 12);
            var l = Ui.Text(text, 16);
            l.style.maxWidth = 280;
            root.Add(note = new VisualElement { pickingMode = PickingMode.Ignore }.Pin(0, Safe.yMin + 60, 0).With(s.With(l)));
            s.parent.style.alignItems = Align.Center;
            s.Slide(0, -30);
            s.schedule.Execute(() => s.parent?.RemoveFromHierarchy()).StartingIn(4200);
        }

        // ———— 打球

        /// <summary>开打。没走过新手关的人先走一遍，随时能跳过</summary>
        public void Play()
        {
            (cup, versus) = (null, null);
            Play(!Fancy && !Save.Drilled);
        }
        /// <summary>第一球：十比十，赢下这一分就赢</summary>
        public void First()
        {
            (cup, versus) = (null, null);
            Rival = RosterRules.Opponents[0];
            Play(false, true);
        }
#if !BADIE_CN
        /// <summary>联机、和克隆体打一场</summary>
        public void Face(Versus v)
        {
            (cup, versus) = (null, v);
            Play(false);
        }
        /// <summary>打到一半对方没了：不等庆祝，直接出成绩单</summary>
        public void Broken()
        {
            (mode, met, curtain, entering) = (Mode.Over, "", false, false);
            Hud.Plate("", "", "", default, false);
            Hud.Show(false);
            Go(new Outcome(this, Bout));
        }
        /// <summary>点了朋友的链接：手上的先放下</summary>
        public void Drop()
        {
            if (mode != Mode.Play) return;
            (mode, met) = (Mode.Over, "");
            Hud.Show(false);
        }
#endif
        /// <summary>打锦标赛的下一场</summary>
        public void PlayCup(Run run)
        {
            (cup, versus) = (run, null);
            Play(false);
        }
        /// <summary>报名：抽一张新的对阵图</summary>
        public void Enter(Cup to)
        {
            Save.Put(CupRules.Enter(to, Save.Target, Seed ?? (uint)UnityEngine.Random.Range(0, int.MaxValue)));
            Save.Keep();
            if (mode == Mode.Play) mode = Mode.Over;
            Go(new Cups(this, to.Id));
        }
        /// <summary>不打了，回去看对阵图。这一场不算，还能再打</summary>
        public void Draw()
        {
            (mode, met) = (Mode.Over, "");
            Go(new Cups(this, cup.Cup));
        }
        /// <summary>再学一遍</summary>
        public void Learn()
        {
            (cup, versus) = (null, null);
            Play(true);
        }
        /// <summary>新手关学完了（或者跳过）：打第一场。学完的人，比赛里不再从头教</summary>
        public void Drilled(bool done)
        {
            Save.Drilled = true;
            if (done) (Save.Taught, Save.Tips, Save.Aimed) = (true, Math.Max(3, Save.Tips), 3);
            Save.Keep();
            Play(false);
        }

        /// <summary>训练：挑一项</summary>
        public void Train()
        {
            if (mode == Mode.Play) (mode, met) = (Mode.Over, "");
            Go(new Gym(this, Last.Id, Last.Level));
        }
        /// <summary>练一项</summary>
        public void Practise(DrillId id, int level)
        {
            Close();
            mode = Mode.Play;
            met = "";
            Last = (id, level);
            var o = Mine;
            Bout = new Bout(DrillRules.Coach(), Stage, Hud, Save, o, id, level, Practised, Seed);
            Touches.Reset();
            Stage.Play(Bout.Match, Save.FirstPerson ? View.First : View.Behind, Say("You"), o);
            Hud.Show(true);
            curtain = entering = false;
            Hud.Playing(true);
            Hud.Training(Bout.Practice);
        }
        /// <summary>十个打完了：能力直接涨在这台手机上</summary>
        void Practised(Bout b)
        {
            var (id, level, hits) = (b.Practice.Id, b.Practice.Level, b.Practice.Hits);
            var k = DrillRules.TrainsOf(id);
            var old = Save.Best(id)[level - 1];
            scored = (hits, ((int)Save.Own[k], Save.Reps[k]), old > 0 && hits > old);
            Save.Practised(id, level, hits);
            Dailies.Drilled();
            Sync.Practised(id, level, hits);
            Hud.Trained();
            Go(new Report(this, id, level, hits, scored.Was, scored.Record));
        }

        void Play(bool lesson, bool first = false)
        {
            Stage.Lights = 1;
            Close();
            mode = Mode.Play;
            var foe = versus?.Foe ?? (cup != null ? CupRules.Foe(cup) : Rival);
            Bout = new Bout(foe, Stage, Hud, Save, Finished, Seed, lesson, cup, versus, first);
            Stage.Best ??= new Badie.Scene.Shot { Once = true, Far = 5, Look = 0.56f, High = 1.3f, Turn = 10, Size = new Vector2Int((int)(780 * Size.y / 886 * scale), (int)(Size.y * scale)) };
            Touches.Reset();
            Stage.Play(Bout.Match, Save.FirstPerson ? View.First : View.Behind, Say("You"), Save.Outfit);
            Hud.Show(true);
            Hud.Board(true);
            curtain = false;
            if (lesson)
            {
                entering = false;
                Hud.Playing(true);
                Hud.Teaching(true);
                Speak("course");
                return;
            }
            // 同一个人再来一局就不再出场，断线回来的也不
            if (first || met == foe.Name || versus?.Now != null) (entering, met) = (false, foe.Name);
            if (first) root.Add(decider = new Decider(this, Bout));
            if (met == foe.Name)
            {
                Hud.Playing(true);
                if (first) Hud.Board(false);
                // 赛点那条滑进来以后她才开口；说完对面才发球
                if (Bout.Opener is { } opener && Fancy && Mascot.Due(Save, "first"))
                {
                    opener.Ready = false;
                    var it = Bout;
                    decider.After(1.5f, () =>
                    {
                        if (Bout == it) Speak("first", () => opener.Ready = true);
                    });
                }
            }
            else if (Fancy)
            {
                entering = true;
                Hud.Playing(false);
                Stage.Meet(Entry);
                var mine = Say("Overall {n}", ("n", (int)RatingsRules.Overall(versus?.Mine(Save) ?? RosterRules.RatingsOf(Save.Outfit, Save.Trained))));
                var theirs = cup != null ? Say(CupRules.CupOf(cup.Cup).Name) + " · " + Cups.RoundOf(cup) : versus != null && foe.City == "" ? versus.Way == Way.Friend ? "" : Say("Level {n}", ("n", foe.Level)) : foe.Level > 9 ? Say("World Tour") : Say(foe.City);
                Go(new Faceoff(this, Bout, mine, theirs));
            }
            else
            {
                entering = true;
                Hud.Playing(false);
                Stage.Enter(Entry);
            }
            // 第一球不算见过面：正式打的时候照样先看对阵
            met = first ? "" : foe.Name;
        }

        void Entry(int? shot)
        {
            entering = shot != null;
            if (shot is not { } n)
            {
                if (page is Faceoff) Close();
                Hud.Plate("", "", "", default, false);
                Hud.Playing(true);
                return;
            }
            if (Fancy) return;
            var (o, foe) = (Save.Outfit, Bout.Rival);
            if (n == 0 && versus != null && foe.City == "") Hud.Plate(foe.Name, versus.Way == Way.Friend ? "" : Say("Level {n}", ("n", foe.Level)), foe.Clone ? Say("Ghost") : Say(KitRules.RacketOf(foe.Racket).Name) + " · " + Say(StringRules.CordOf(foe.String).Name), Tone.Of(Bout.Shown.Look.Shirt), false);
            else if (n == 0) Hud.Plate(Bout.NameOf(foe.Name), foe.Level <= 9 ? Say("Level {n}", ("n", foe.Level)) : "", cup != null ? Say(CupRules.CupOf(cup.Cup).Name) + " · " + Cups.RoundOf(cup) : foe.Level > 9 ? Say("World Tour") : Say(foe.City), Tone.Of(Bout.Shown.Look.Shirt), false);
            else Hud.Plate(Bout.MyName(o), "", Say("Overall {n}", ("n", (int)RatingsRules.Overall(versus?.Mine(Save) ?? RosterRules.RatingsOf(o, Save.Trained)))), Tone.Of(RosterRules.LookOf(o).Shirt), true);
        }

        void Finished(Bout b)
        {
            if (!b.First) Sync.Finished(b);
            mode = Mode.Over;
            // 正开着菜单：对方打完了
            if (page is Options) Close();
            if (!b.First) Net.Done(b);
            Hud.Playing(false);
            Hud.Nothing();
            var champion = b.Cup != null && CupRules.Place(b.Cup) == 1;
            curtainLeft = Stage.Celebrate(b.Won ? 1 : -1, b.Cheer(b.Won), champion ? b.Cup.Cup : null);
            if (Fancy && b.First && Mascot.Due(Save, b.Won ? "won" : "lost"))
            {
                // 人在后面庆祝，她在前面说；说完才换页
                Sweep(() =>
                {
                    decider?.RemoveFromHierarchy();
                    decider = null;
                    Hud.Show(false);
                    Close();
                    root.schedule.Execute(() => Speak(b.Won ? "won" : "lost", () => Sweep(() => Go(b.Won ? new Gift(this) : new Lost(this, b)), true))).StartingIn(700);
                }, true);
                return;
            }
            if (Fancy)
            {
                Sweep(() =>
                {
                    decider?.RemoveFromHierarchy();
                    decider = null;
                    Hud.Show(false);
                    Go(b.First ? b.Won ? new Gift(this) : new Lost(this, b) : b.Won || b.Cup != null || b.Versus != null ? new Splash(this, b, () => Sweep(() => Score(b))) : new Lost(this, b));
                }, true);
                return;
            }
            curtain = true;
            Hud.Plate(champion ? Say("Champion") : b.Won ? Say("You win") : Say("{name} wins", ("name", Bout.NameOf(b.Rival.Name))), "", champion ? Say(CupRules.CupOf(b.Cup.Cup).Name) : b.Match.Score(1) + "–" + b.Match.Score(-1), b.Won ? Tone.Lime : Tone.Coral, b.Won, true);
        }

        /// <summary>成绩那一页</summary>
        void Score(Bout b)
        {
            if (b.Cup != null) Go(new Placed(this, b));
#if !BADIE_CN
            else if (b.Versus != null) Go(new Outcome(this, b));
#endif
            else if (Fancy) Go(new Result(this, b));
            else Go(new Over(this, b));
        }

        public void Skip()
        {
            if (entering && page is Faceoff) Sweep(Stage.Begin, true);
            else if (entering) Stage.Begin();
            else if (curtain) curtainLeft = 0;
        }

        public void Pause(bool on)
        {
            // 她在说话：场上本来就停着没发球
            if (talk != null) return;
            // 练完了，成绩卡已经在上面
            if (mode != Mode.Play || Bout == null || entering || page is Report) return;
            // 对面是真人：菜单开着，比赛照打
            if (!Bout.Live) Bout.Pause(on);
            if (on) Go(new Options(this, true));
            else Close();
        }
        public void Leave()
        {
            decider?.RemoveFromHierarchy();
            decider = null;
            mode = Mode.Over;
            met = "";
#if !BADIE_CN
            if (versus is { Way: not Way.Friend })
            {
                Go(new Arena(this));
                return;
            }
#endif
            Go(new Home(this));
        }
        /// <summary>安卓的返回键：打着就暂停，暂停着就接着打；菜单里退一层；首页就回桌面</summary>
        public void Back()
        {
            if (Native.Close()) return;
            if (talk != null)
            {
                talk.End();
                return;
            }
            if (entering || curtain) Skip();
            else if (mode == Mode.Play && page == null) Pause(true);
            else if (page?.Up is { } up) up();
            // 一局刚完、结算还没出来的那一下不算首页
            else if (page is Home || page == null && mode == Mode.Menu) Exit();
        }
        /// <summary>回桌面，游戏留在后台</summary>
        static void Exit()
        {
#if UNITY_ANDROID && !UNITY_EDITOR
            Droid.Home();
#else
            Debug.Log("BADIE 回桌面");
#endif
        }
        void OnApplicationPause(bool away)
        {
            if (!away) Shop.Back();
            Net?.Look(away);
            if (!away) Sync.Back();
            if (away && mode == Mode.Play && Bout is { Paused: false, Live: false }) Pause(true);
#if UNITY_ANDROID && !UNITY_EDITOR
            if (!away) Droid.Smooth(Application.targetFrameRate);
#endif
        }

        void Update()
        {
            Measure();
#if !UNITY_IOS
            // 安卓的返回键在 Unity 里就是 Esc
            if (Input.GetKeyDown(KeyCode.Escape)) Back();
#endif
            var real = Step > 0 ? Step : Mathf.Min(0.1f, Time.unscaledDeltaTime);
            Now += real;
            if (mode == Mode.Play)
            {
                if (Bout.Live && page != null) Bout.Pace(real);
                else if (!entering && !Bout.Paused)
                {
                    if (talk == null) Touches.Tick(Bout, scale, Size, Hud.Pad.Shown() ? Hud.Pad.worldBound : default, Hud.Leap.Shown() ? Hud.Leap.worldBound : default, Hud.Leap.Shown(), at => Net.Side.Blocks(at) || (Hud.Menu.Shown() && Grown(Hud.Menu.worldBound, 8).Contains(at)) || (Hud.Leave.Shown() && Grown(Hud.Leave.worldBound, 4).Contains(at)));
                    Bout.Pace(real);
                }
                else if (!entering) Bout.Pace(real);
            }
            Shop.Tick(real);
            Stage.Tick(real);
            Net.Tick(mode == Mode.Play && !entering, mode == Mode.Over && !curtain);
            if (mode == Mode.Play) Bout.Guide(real, entering, ToPanel);
            if (curtain && (curtainLeft -= real) <= 0)
            {
                curtain = false;
                Hud.Plate("", "", "", default, false);
                Hud.Show(false);
                Score(Bout);
            }
            (page as Act)?.Step(real);
            Ui.Tick(real);
            Tune();
        }
        static Rect Grown(Rect r, float by) => new(r.x - by, r.y - by, r.width + by * 2, r.height + by * 2);

        /// <summary>界面上的点 → 从镜头射出去的一条线</summary>
        public Ray Ray(Vector2 at) => eye.ViewportPointToRay(new Vector3(at.x / Size.x, 1 - at.y / Size.y));
        /// <summary>场上一点 → 界面上的点</summary>
        Vector2 ToPanel(Vector3 p)
        {
            var s = eye.WorldToViewportPoint(p);
            return new Vector2(s.x * Size.x, (1 - s.y) * Size.y);
        }
    }
}
