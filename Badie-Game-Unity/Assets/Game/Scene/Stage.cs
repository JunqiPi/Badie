using System;
using System.Collections.Generic;
using Badie.Draw;
using Badie.Motion;
using Badie.Rules;
using UnityEngine;

namespace Badie.Scene
{
    /// <summary>Locker = 更衣室：镜头绕到网前看自己选的球员</summary>
    public enum View { First, Behind, Watch, Locker }
    /// <summary>更衣室里在挑什么，镜头就凑近看什么</summary>
    public enum Detail { Player, Racket, String, Shoes, Shirt, Legs, Face, Hair, Back, Win }

    public struct Cut
    {
        public CutKind Kind;
        public bool Mine;
        public Stroke Stroke;
        public int Kmh;
        public float Long;
        public CutShape Shape;
    }

    /// <summary>
    /// 舞台：把规则、动作、人物、场馆、相机、声音接到一起，每帧走一次。界面只管给它输入、听它的事件。对应网页版的 stage.ts
    /// </summary>
    public sealed class Stage : IDisposable
    {
        public Match Match { get; private set; }
        public View View { get; private set; } = View.Watch;
        public double Speed = 1;
        public readonly Camera Camera;
        public readonly Hall Hall;
        public ISound Sound;
        /// <summary>减少动态：不震、不冲、镜头更稳</summary>
        public bool Calm;
        public Action<GameEvent> OnEvent;
        public Action<Cut> OnCut;
        /// <summary>城市名翻成界面语言</summary>
        public Func<string, string> CityName = c => c;

        sealed class Side
        {
            public Person Person;
            public Mover Mover;
            public readonly Fx.Swoosh Swoosh = new();
            public readonly Fx.Gauge Gauge = new();
            /// <summary>球拍自带的杀球特效，空的是普通的</summary>
            public string Burst = "";
            public Vector3 At => World.Of(Mover.At);
        }
        readonly Side me = new(), foe = new();

        /// <summary>检查动作时看：这个人现在在放哪一段、放到哪儿了</summary>
        public string Playing(bool mine) => (mine ? me : foe).Mover?.Playing ?? "";
        /// <summary>查问题用：这一格比赛时钟走多快、定了多久、慢放还剩多久、对手离出手还有多久</summary>
        public string Clocking => $"钟{PaceRules.Pace(Match):F2} 停{Math.Max(0, stop):F2} 缓{Math.Max(0, linger):F2} 手{(Match.Phase == Phase.Rally ? Match.Hitter : 0)} 过{Match.Since:F2}";
        public Person Me => me.Person;
        public Person Foe => foe.Person;
        public Vector3 MeAt => me.At;

        // ———— 照相棚：菜单、对阵、赢了那几页贴在纸片上的人

        readonly Booth booth = new();
        /// <summary>现在有哪几张要拍</summary>
        public readonly List<Shot> Shots = new();
        /// <summary>这一场杀得最快的那一下，成绩那页用。空的 = 不留</summary>
        public Shot Best;
        int bestKmh;
        bool snap;
        bool away;
        void Photos()
        {
            if (snap && Best != null)
            {
                away = true;
                Best.Done = false;
                var f = me.Person.Figure;
                var hip = me.Person.Root.transform.TransformPoint(World.Of(f.Pos[0]));
                booth.Take(Best, me.Person, hip, (float)(me.Person.Look.Height * Style.Size), 1, hip.y);
            }
            snap = false;
            foreach (var x in Shots)
            {
                var s = x.Mine ? me : foe;
                // 庆祝的时候赢的人背对球网，输的人在网那边来回走
                var front = party != null ? -party.Win : x.Mine ? 1 : -1;
                booth.Take(x, s.Person, s.At, (float)(s.Person.Look.Height * Style.Size), front);
            }
            if (Shots.Count == 0 && !away) return;
            away = Shots.Count > 0;
            foreach (var s in new[] { me, foe }) s.Person.Layer(away ? Booth.Away : CourtPipeline.Shiny);
        }

        readonly Lettering text;
        readonly Gear gear;
        readonly Fx fx;
        /// <summary>带火的球拍单独一套；老画风没有</summary>
        readonly Fire fire;
        readonly Hits hits;
        readonly CutIn cut;
        readonly Signs signs;
        readonly Skin skin;
        readonly GameObject shuttle, net, tape;
        readonly Material feather;
        readonly Reel reel = new();
        readonly bool strong;

        /// <summary>对面场上：按着方向要打的那一块</summary>
        public readonly Fx.Marker Target = new(1.5f, true);
        readonly Fx.Marker stand = new(0.8f, false);
        /// <summary>训练用的东西，第一次练才做出来</summary>
        Training kit;
        readonly Props props;
        Prize prize;
        /// <summary>穿线机：第一次打开才做</summary>
        public Bench Bench { get; private set; }
        bool Drilling => Match?.Coach is Practice;
        /// <summary>训练里亮着的那一块</summary>
        public Zone? Lane { set => kit?.Light(value); }
        /// <summary>打进去了：地上炸一圈，那一块闪一下</summary>
        public void Scored(Vec? at)
        {
            kit?.Hit();
            if (at is { } p) fx.Shock(World.Of(p));
        }
        readonly Fx.Trail trail = new();

        // 特写：看过的那一次挥拍；这一分切过没有；上一次是什么时候；切过的那一拍什么时候碰球
        Swing? swung;
        bool cutUsed;
        double cutAt = -99, cutHit = -1;

        bool replayed, smashPoint;
        double pointClock;
        /// <summary>完美杀球还在飞：拖尾加粗，落地炸一圈</summary>
        bool blast;
        /// <summary>杀出去还没落地的球：用哪一套特效（Fx.Kinds 里第几个），-1 是没有；多快，0–1</summary>
        int struck = -1;
        float power;
        /// <summary>这一拍重杀带特效：特效在拍子上，球后面只留一道细白线</summary>
        bool slim;
        static float Power(int kmh) => Mathf.InverseLerp(180, 430, kmh);
        float stop, linger;
        /// <summary>震动的能量，0–1：画面抖多少按它的平方算，小击轻轻一动，完美杀球才明显</summary>
        float trauma, kick;
        Vector3 look = new(0, 1.3f, 4), eye = new(0, 1.6f, -4);
        double pitch, yaw, turnYaw, turnPitch;
        float clock, spin;
        Vector3 dir = Vector3.down;
        string you = "";

        static double Now => Time.realtimeSinceStartupAsDouble;
        static float Smooth(float dt, float speed) => 1 - Mathf.Exp(-dt * speed);

        /// <summary>file：按名字拿数据文件；strong：机器够不够强</summary>
        public Stage(Camera camera, Func<string, byte[]> file, Func<string, Texture2D> picture, Font font, bool strong = true)
        {
            Camera = camera;
            this.strong = strong;
            camera.nearClipPlane = 0.06f;
            camera.farClipPlane = 90;
            camera.clearFlags = CameraClearFlags.SolidColor;
            camera.backgroundColor = Style.Pop ? new Color32(0x15, 0x08, 0x33, 255) : new Color32(0x0d, 0x0a, 0x18, 255);
            camera.cullingMask &= ~(1 << 10 | 1 << Booth.Away);
            props = new Props(file(Style.Pop ? "props-pop" : "props"));
            Hall = new Hall(props, picture);
            text = new Lettering(font);
            signs = new Signs(props, text);
            gear = new Gear(props);
            fx = new Fx();
            if (Style.Pop) (fire, hits) = (new Fire(), new Hits());
            cut = new CutIn();
            net = GameObject.Find("Hall/net");
            tape = GameObject.Find("Hall/tape");
            skin = new Skin(file);
            var moves = new MoveLibrary(file("moves"));
            foreach (var s in new[] { me, foe })
            {
                s.Person = new Person(skin, Style.Pop ? (s == me ? CrewRules.Girl : CrewRules.Boy) : RosterRules.LookOf(new Outfit()), gear, text);
                s.Mover = new Mover(s.Person.Figure, moves);
            }
            me.Person.Root.name = "me";
            foe.Person.Root.name = "foe";
            feather = new Material(Shader.Find("Badie/Shuttle")) { hideFlags = HideFlags.DontSave };
            shuttle = Gear.Put("shuttle", gear.Shuttle, feather, null);
            shuttle.transform.localScale = Vector3.one * 1.35f;
            fx.Paper(strong ? 220 : 130);
        }

        /// <summary>开场先把特写画一次，打起来第一次用的时候不会卡</summary>
        public void Warm() => cut.Warm(me.Person, Camera);

        // ———— 换一场

        public void Play(Match match, View view, string you, Outfit outfit)
        {
            Match = match;
            var rival = match.Rival;
            Look Worn(Rival r)
            {
                var l = r.Look.Copy();
                l.Name ??= r.Name;
                l.Number ??= r.Level.ToString();
                return Style.Pop ? CrewRules.Toy(l) : l;
            }
            foe.Person.Dress(Worn(rival));
            foe.Mover.Style = rival.Style;
            // 朋友用的是自己选的拍子；电脑对手的拍子跟着球衣配色
            var (shirt, trim, dye) = (rival.Look.Shirt, rival.Look.Trim, rival.Look.Dye);
            var dark = shirt == "#17140f";
            foe.Burst = "";
            if (rival.Racket != null) Hold(foe, rival.Racket, rival.String);
            else foe.Person.Racket.Paint(dark ? trim : shirt, !string.IsNullOrEmpty(dye) ? dye : dark ? "#ffffff" : trim, "#fbfaf4", dark ? "#ffffff" : "#17140f");
            if (match.Demo != null)
            {
                me.Person.Dress(Worn(match.Demo));
                me.Mover.Style = match.Demo.Style;
            }
            else Wear(outfit);
            Target.Set(null);
            stand.Set(null);
            cut.Stop();
            cutUsed = false;
            cutHit = -1;
            stop = linger = trauma = 0;
            if (party != null || trial != null) Sound?.Hush();
            entry = null;
            party = trial = null;
            aside = 0;
            cover = default;
            fx.Sweep();
            prize?.Hide();
            Hall.Groove(null);
            if (house < 1) house = 0.99f;
            me.Person.Visible = true;
            blast = false;
            struck = -1;
            show = null;
            fire?.Calm();
            hits?.Calm();
            me.Mover.Reset();
            foe.Mover.Reset();
            // 训练馆里没有观众
            Hall.Fill(Drilling ? 0 : match.Demo != null ? 0.8f : 0.22f + rival.Level * 0.085f);
            if (Drilling) kit ??= new Training(gear, feather, fx);
            kit?.Show(Drilling);
            Hall.Rival(Array.FindIndex(RivalsRules.Rivals, r => r.Name == rival.Name));
            this.you = you;
            (bestKmh, snap) = (0, false);
            if (Best != null) Best.Done = false;
            replayed = smashPoint = false;
            reel.Clear();
            trail.Clear();
            me.Swoosh.Clear();
            foe.Swoosh.Clear();
            Show(view);
        }

        /// <summary>这支拍穿上这种线是什么颜色</summary>
        static void Hold(Side s, string racket, string cord)
        {
            var r = KitRules.RacketOf(racket);
            s.Burst = r.Burst;
            s.Person.Racket.Paint(r, StringRules.CordOf(cord).Color);
        }

        /// <summary>自己换衣服、换拍子</summary>
        public void Wear(Outfit o)
        {
            var look = RosterRules.LookOf(o);
            me.Person.Dress(Style.Pop ? CrewRules.Toy(look, o.Shirt != "own", o.Shoes != "court") : look);
            me.Mover.Style = RosterRules.PlayerOf(o.Player).Style;
            Hold(me, o.Racket, o.String);
        }

        /// <summary>自己的头像。换了样子才重拍；人还没画出来就是 null</summary>
        public Texture Selfie()
        {
            var look = me.Person.Look;
            if (look == null) return null;
            if (selfie == null || !ReferenceEquals(look, faced)) selfie = cut.Snap(me.Person, Camera, UnityEngine.ColorUtility.TryParseHtmlString(look.Accent ?? "#fc4f90", out var c) ? c : Color.magenta);
            faced = look;
            return selfie;
        }
        Texture selfie;
        Look faced;

        /// <summary>把穿线机推到人前面，球拍夹上去；传空就收走</summary>
        public void Stringing(Outfit o)
        {
            if (o != null && Bench == null) Bench = new Bench(props, gear, text);
            if (Bench == null || (o == null && !Bench.Root.activeSelf)) return;
            Bench.Root.SetActive(o != null);
            me.Person.Visible = o == null;
            Detail = o != null ? Detail.String : Detail.Racket;
            var b = me.At;
            if (o == null)
            {
                Shine(new Vector3(b.x - 2.2f, 3.1f, b.z + 6), new Vector3(b.x, 0.9f, b.z));
                return;
            }
            Bench.Set(KitRules.RacketOf(o.Racket), StringRules.CordOf(o.String), o.Tension);
            // 机器的正面朝镜头，拍柄朝人
            Bench.Root.transform.SetPositionAndRotation(new Vector3(b.x, 0, b.z + 0.92f), Quaternion.Euler(0, 180, 0));
            // 台面是平的，灯要高一点，不然影子擦着台面全是细纹
            Shine(new Vector3(b.x - 2, 5.2f, b.z + 2.4f), new Vector3(b.x, 0.9f, b.z + 0.92f));
        }

        // ———— 出场：场馆暗下来，追光照着对手走进来，再换到你，然后灯全亮、镜头升起来开打

        sealed class Entry { public double From; public float T, Long; public int Shot = -1; public Action<int?> On; public bool Both; }
        Entry entry;
        /// <summary>场馆的灯开了多少：0 = 只有追光</summary>
        float house = 1;
        /// <summary>菜单里灯开多少：捏人的时候暗下来，光只照着人</summary>
        public float Lights = 1;
        int walkOn;

        public void Enter(Action<int?> on) => entry = new Entry { From = Now, On = on };
        /// <summary>两个人站在自己那边，拍下来贴在对阵那一页上。什么时候开打由那一页说了算</summary>
        public void Meet(Action<int?> on) => entry = new Entry { From = Now, On = on, Both = true };

        /// <summary>不看出场了，直接开打</summary>
        public void Begin()
        {
            var e = entry;
            if (e == null) return;
            entry = null;
            me.Person.Visible = true;
            me.Mover.Reset();
            foe.Mover.Reset();
            Show(View);
            // 从高处落到转播机位
            if (View == View.Behind) eye += new Vector3(0, 2.4f, 2.6f);
            e.On?.Invoke(null);
        }

        /// <summary>返回 true：这一帧是出场，比赛还没开始走</summary>
        bool Parade(float real)
        {
            var e = entry;
            var m = Match;
            if (e.Both)
            {
                // 联机时对方已经发球了，不能再等
                if (Now - e.From > 9 || m.Phase != Phase.Ready || m.Serving != null)
                {
                    Begin();
                    return false;
                }
                if (e.Shot < 0)
                {
                    e.Shot = 0;
                    foreach (var s in new[] { me, foe })
                    {
                        // 走出来的那几段都低着头；用等发球的样子：站定了，抬头看着对面
                        s.Mover.Reset();
                        s.Person.Headless = false;
                        s.Person.Visible = true;
                    }
                    Props(false, false);
                    Target.Set(null);
                    stand.Set(null);
                    house = 0;
                    if (!Hall.Plain) Sound?.Crowd(0.85f, true);
                    e.On?.Invoke(0);
                }
                clock += real;
                e.T += real;
                me.Mover.Update(real, m, m.Me);
                foe.Mover.Update(real, m, m.Foe);
                me.Person.Figure.Sway(real);
                foe.Person.Figure.Sway(real);
                fx.Look(Camera);
                Hall.Step(real);
                Lamps();
                return true;
            }
            var next = e.T >= e.Long;
            var shot = next ? e.Shot + 1 : e.Shot;
            // 联机时对方已经发球了，不能再等
            if (shot > 1 || Now - e.From > 6 || m.Phase != Phase.Ready || m.Serving != null)
            {
                Begin();
                return false;
            }
            var (who, f, other) = shot == 1 ? (me, m.Me, foe) : (foe, m.Foe, me);
            if (next)
            {
                e.Shot = shot;
                e.T = 0;
                e.Long = (float)who.Mover.Parade(f, shot + walkOn);
                if (shot == 1) walkOn++;
                who.Person.Headless = false;
                who.Person.Visible = true;
                other.Person.Visible = false;
                Props(false, false);
                Target.Set(null);
                stand.Set(null);
                house = 0;
                if (!Hall.Plain) Sound?.Crowd(shot == 1 ? 0.85f : 0.3f, shot == 1);
                e.On?.Invoke(shot);
            }
            clock += real;
            e.T += real;
            who.Mover.Update(real, m, f);
            // 换了地方，头发和布从头来，不能留着更衣室里的样子
            who.Person.Figure.Sway(real);
            var u = Mathf.Clamp01(e.T / e.Long);
            var p = who.At;
            // 脸朝哪边（网页的 z 方向）
            var way = shot == 1 ? -1 : 1;
            Shine(new Vector3(p.x + 1.6f, 4.6f, p.z - way * 4.2f), new Vector3(p.x, 0.9f, p.z));
            var tall = Camera.aspect < 0.9f;
            var h = (float)(who.Person.Look.Height * Style.Size);
            // 低机位，跟着人往后退，慢慢推近
            var far = (tall ? 3.9f : 3.6f) - 0.7f * u;
            var side = (shot == 1 ? 1 : -1) * (0.75f - 0.5f * u);
            eye = new Vector3(p.x + side, 0.62f + 0.4f * u, p.z - way * far);
            look = new Vector3(p.x + (tall ? 0 : way * -0.34f), h * (tall ? 0.5f : 0.52f), p.z);
            Aim(eye, look, tall ? 50 : 38);
            fx.Look(Camera);
            fx.Beam(p, way, Warmth, 1, 1, 1);
            Hall.Step(real);
            Lamps();
            return true;
        }
        static readonly Color Warmth = Paint.Of("#fff2d1"), Cold = Paint.Of("#b9c8ff");

        void Props(bool ball, bool netting)
        {
            if (shuttle.activeSelf != ball) shuttle.SetActive(ball);
            if (net.activeSelf != netting) net.SetActive(netting);
            if (tape.activeSelf != netting) tape.SetActive(netting);
        }

        // ———— 一场打完：赢的人在镜头前跳，输的人在网那边垂头丧气地来回走，一直演到你点下一场

        sealed class Party { public int Win; public Dance Dance, Sulk; public double Beat, T; public int Bar = -1; public string Shot = ""; public float Side = 1; }
        CheerLibrary cheers;
        Party party, trial;
        /// <summary>试跳站在哪</summary>
        V3? floor;

        public void Rehearse(byte[] file)
        {
            cheers ??= new CheerLibrary(file);
            Still = Array.Find(cheers.Dances, d => d.Id == "stand");
        }
        /// <summary>站着的那一圈，和站到第几拍了</summary>
        Dance Still;
        double idle;
        public bool Dancing => party != null;

        /// <summary>跳到第几拍：音乐在放就跟着音乐，没有就自己数</summary>
        void Keep(Party p, float real)
        {
            p.Beat += real * p.Dance.Beats / p.Dance.Long;
            if (Sound?.Beat is not { } heard) return;
            var off = heard - p.Beat % 16;
            off -= 16 * Math.Round(off / 16);
            // 差得多就一步跳过去，差一点点慢慢追，看不出来
            p.Beat = Math.Max(0, p.Beat + (Math.Abs(off) > 0.5 ? off : off * Math.Min(1, real * 6)));
        }

        /// <summary>更衣室里跳给你看；null = 站好</summary>
        public void Audition(string id)
        {
            var dance = id == null || cheers == null ? null : Array.Find(cheers.Dances, d => d.Id == id);
            if (dance != null && trial?.Dance == dance) return;
            if (trial != null) me.Mover.Reset();
            trial = dance != null && View == View.Locker ? new Party { Dance = dance } : null;
            if (trial != null) Sound?.Dance(dance.Id, (float)(dance.Long / dance.Beats), 0.8f);
            else Sound?.Hush();
        }

        /// <summary>win：谁赢了；id：赢的人选的动作；cup：拿了哪一站的冠军，奖杯从旁边冒出来。返回跳完一遍要几秒；文件还没到就不演，返回 0</summary>
        public float Celebrate(int win, string id, string cup = null)
        {
            if (cheers == null || Match == null) return 0;
            if (cup != null)
            {
                prize ??= new Prize(props);
                prize.Show(cup, new Vector3(-win * (Style.Pop ? 1.08f : 0.72f), 0, -win * (Style.Pop ? 2.3f : 1.95f)), win);
            }
            var dance = cheers.Win(id);
            me.Mover.Reset();
            foe.Mover.Reset();
            reel.Clear();
            entry = null;
            cut.Stop();
            party = new Party { Win = win, Dance = dance, Sulk = cheers.Lose };
            foreach (var a in new[] { me, foe })
            {
                a.Person.Headless = false;
                a.Person.Visible = true;
                a.Swoosh.Clear();
            }
            Props(false, true);
            // 庆祝的时候不再更新火，不收掉会停在半空
            fire?.Calm();
            hits?.Calm();
            trail.Clear();
            Target.Set(null);
            stand.Set(null);
            var beat = (float)(dance.Long / dance.Beats);
            Sound?.Dance(dance.Id, beat, 1);
            return beat * 16;
        }

        /// <summary>快打完了：领先的人的曲子先在后台合成好</summary>
        public void Overture(string id)
        {
            if (cheers?.Win(id) is { } d) Sound?.Score(d.Id, (float)(d.Long / d.Beats));
        }

        void Revel(float real)
        {
            var p = party;
            clock += real;
            p.T += real;
            Keep(p, real);
            var way = p.Win;
            var (who, other) = way == 1 ? (me, foe) : (foe, me);
            var (f, g) = way == 1 ? (Match.Me, Match.Foe) : (Match.Foe, Match.Me);
            who.Mover.Cheer(cheers, p.Dance, p.Beat, 0, way * 3.4, way == 1 ? 0 : Math.PI, f.Body.Hand, 0.03);
            other.Mover.Cheer(cheers, p.Sulk, p.T / p.Sulk.Long * p.Sulk.Beats, 0, -way * 1.9, 0, g.Body.Hand);
            var bar = (int)Math.Floor(p.Beat / 4);
            var inside = (float)(p.Beat / 4 - bar);
            // 每一拍亮一下
            var flash = Mathf.Exp(-(float)(p.Beat - Math.Floor(p.Beat)) * 5);
            var home = -way * 3.4f;
            // 第四小节是那一下大的：彩纸、欢呼
            if (bar != p.Bar)
            {
                p.Bar = bar;
                var drop = bar % 4 == 3;
                if (bar == 0 || drop || (prize is { Shown: true } && bar < 6)) fx.Fire(new Vector3(0, 0, home), bar == 0 ? 70 : 44, bar == 0 ? 1 : 0.86f);
                Hall.Roar(drop || bar == 0 ? 1 : 0.55f);
            }
            who.Person.Figure.Draw(p.Dance.Id == "dino" && bar % 4 == 3 ? Motion.Mood.Effort : Motion.Mood.Happy, 1, 0);
            // 走几步，斜眼瞄一下网那边
            Vector3 a = who.At, b = other.At;
            var lean = Mathf.Sign(b.x == 0 ? 1 : b.x) * way;
            other.Person.Figure.Draw(Motion.Mood.Tired, 1, Math.Sin(p.T * 0.9) > 0.72 ? lean : 0);

            // 分镜：四小节正面、两小节给输家、两小节低机位。减少动态时只有正面
            var tall = Camera.aspect < 0.9f;
            // 走台步的：先朝镜头走过来，转身往网前走的时候换到输家那边
            var walks = p.Dance.Beats > 16;
            var turn = bar % 12;
            // 捧杯的时候镜头不去输家那边
            var shot = Calm ? "front" : prize is { Shown: true } ? (turn % 8 < 5 || walks ? "front" : "low") : walks ? (turn < 6 ? "front" : "loser") : turn < 4 ? "front" : turn < 6 ? "loser" : turn < 8 ? "low" : "front";
            var big = bar % 4 == 3 && !Calm ? 1 - Mathf.Pow(1 - Mathf.Min(1, inside * 5), 3) : 0;
            if (shot != p.Shot) p.Side = lean;
            p.Shot = shot;
            var far = tall ? 3.5f + 1.9f * aside : 3.9f + 0.5f * aside;
            if (shot == "front")
            {
                eye = new Vector3(way * (0.5f + 0.12f * Mathf.Sin((float)p.T * 0.35f)), 1.05f, home + (walks ? (a.z - home) * 0.6f : 0) - way * (far - 0.35f * big));
                look = new Vector3(a.x * 0.4f, 0.95f, home);
                Shine(new Vector3(a.x + 1.6f, 4.6f, a.z - way * 4.2f), new Vector3(a.x, 0.9f, a.z));
            }
            else if (shot == "low")
            {
                eye = new Vector3(-way * 1.5f, 0.34f, home - way * (far - 0.75f));
                look = new Vector3(0, 1.02f, home);
                Shine(new Vector3(a.x - 1.6f, 4.6f, a.z - way * 4.2f), new Vector3(a.x, 0.9f, a.z));
            }
            else
            {
                // 从输家那边看过去：站在两个人连线的旁边，两个人都在画面里，谁也不挡谁
                var line = new Vector3(b.x - a.x, 0, b.z - a.z).normalized;
                eye = new Vector3(b.x, 1.45f, b.z) + line * (3.3f + 1.2f * aside) + new Vector3(-line.z, 0, line.x) * (p.Side * (tall ? 1.15f : 1.5f));
                look = eye + ((new Vector3(b.x, 1, b.z) - eye).normalized + (new Vector3(a.x, 1, a.z) - eye).normalized) * 2;
                Shine(new Vector3(b.x + 1.4f, 4.6f, b.z + way * 4.2f), new Vector3(b.x, 0.9f, b.z));
            }
            Aim(eye, look, (tall ? 50 : 38) - 2.5f * big);
            who.Person.Figure.Sway(real);
            other.Person.Figure.Sway(real);
            Slide(real);
            house = 0.4f + 0.12f * flash;
            Lamps();
            fx.Look(Camera);
            fx.Beam(a, way, Warmth, 1, 0.8f + 0.45f * flash, 0.3f + 0.12f * flash);
            fx.Beam(b, way, Cold, 0.62f, 0.75f, 0.3f);
            fx.Papering(real);
            fx.Bursts(real);
            prize?.Step(real, (float)p.Beat, Calm);
            Hall.Groove((float)p.Beat);
            Hall.Step(real);
        }

        /// <summary>成绩单出来了没有（0–1）：人往空的那边让</summary>
        float aside;
        Vector2 cover;
        /// <summary>成绩单占了画面多少：横屏在右边，竖屏在下面</summary>
        public void MakeRoom(Vector2 cover) => this.cover = cover;
        /// <summary>把球场往空的地方挪。x、y 是画面宽高的几分之几，往右、往上为正</summary>
        public Vector2 Shift;
        void Slide(float real)
        {
            aside += ((cover != default ? 1 : 0) - aside) * Smooth(real, 5);
            Shift = new Vector2(-cover.x / 2, cover.y / 2) * aside;
        }

        /// <summary>灯暗的时候，人后面几米以外都沉进黑里</summary>
        void Lamps()
        {
            Light.House = house;
            Light.Range = Hall.Plain ? new Vector2(3.4f + 20.6f * house, 9.5f + 70 * house) : new Vector2(3.4f + 12.6f * house, 9.5f + 36.5f * house);
            ColorUtility.TryParseHtmlString(Hall.Court.Air ?? "#2a1158", out var air);
            Camera.backgroundColor = Hall.Plain ? air : Style.Pop ? new Color32(0x15, 0x08, 0x33, 255) : new Color32(0x0d, 0x0a, 0x18, 255);
            Light.Haze = Color.Lerp(new Color32(0x08, 0x05, 0x12, 255), Hall.Plain ? air : Style.Pop ? new Color32(0x2a, 0x11, 0x58, 255) : new Color32(0x23, 0x1c, 0x42, 255), house);
        }

        // ———— 镜头怎么摆

        /// <summary>手机横着拿：画面很矮</summary>
        public static bool Lying(Camera c) => c.pixelWidth > c.pixelHeight && c.pixelHeight / Mathf.Max(1, Density) < 480;
        /// <summary>一个点是几个像素（苹果手机是 2 或 3）</summary>
        public static float Density = 1;

        /// <summary>场上一点 → 画面上的像素，左下角是 0。给界面贴标签用</summary>
        public Vector2 Project(in Vec p) => Camera.WorldToScreenPoint(World.Of(p));
        public bool RingOn => fx.RingOn;
        public float RingStrength { set => fx.RingStrength = value; }

        void Aim(Vector3 from, Vector3 to, float fov)
        {
            Camera.transform.SetPositionAndRotation(from, Quaternion.LookRotation(to - from));
            Camera.fieldOfView = fov;
        }

        void Shine(Vector3 from, Vector3 to)
        {
            Light.From = from;
            Light.To = to;
            Light.Sun = (from - to).normalized;
        }

        /// <summary>镜头直接就位，不从上一个位置飘过来</summary>
        void Snap()
        {
            pitch = 0;
            me.Mover.Update(0, Match, Match.Me);
            foe.Mover.Update(0, Match, Match.Foe);
            var (at, fov) = Goal();
            eye = at;
            Camera.transform.position = at;
            Camera.fieldOfView = fov;
            Follow(1, true);
        }

        public void Show(View view)
        {
            View = view;
            Stringing(null);
            me.Person.Headless = view == View.First;
            me.Mover.Near = view == View.First;
            var alone = view == View.Locker;
            foe.Person.Visible = !alone;
            Props(!alone, !alone);
            trail.Clear();
            // 球场的灯在头顶，站着给人看的时候脸是黑的：灯挪到人的斜前方
            if (alone)
            {
                Detail = Detail.Player;
                var b = me.At;
                Shine(new Vector3(b.x - 2.2f, 3.1f, b.z + 6), new Vector3(b.x, 0.9f, b.z));
            }
            else Court();
            if (Match != null) Snap();
        }
        void Court()
        {
            Shine(new Vector3(2.2f, 12, -2.5f), Vector3.zero);
            Light.Sun = new Vector3(2.6f, 12, -4.4f).normalized;
        }

        public Detail Detail = Detail.Player;
        /// <summary>镜头绕着人转到哪了（弧度，0 是正面）：看后面的头发时从旁边绕过去，不从头里穿</summary>
        float orbit, drag, zoom = 1;
        bool editing;
        float Round => drag + (Detail == Detail.Back ? 2.45f : Detail == Detail.Hair ? 0.55f : 0);
        public void EndPreview() => (editing, drag, zoom) = (false, 0, 1);
        public void FocusOn(Detail part)
        {
            if (!editing || Detail != part) EndPreview();
            editing = true;
            Detail = part;
        }
        public void AdjustPreview(float angle, float ratio)
        {
            if (!editing) return;
            drag += angle;
            zoom = Mathf.Clamp(zoom * ratio, 0.62f, 1.8f);
        }

        /// <summary>捏脸：灯再压低、挪到脸的正前方，头发和发带的影子才不落在脸上，选的肤色看着就是那个颜色</summary>
        public void Portrait()
        {
            Detail = Detail.Face;
            var b = me.At;
            var tall = (float)(me.Person.Look.Height * Style.Size);
            Shine(new Vector3(b.x - 2.4f, tall * 0.9f + 0.6f, b.z + 6), new Vector3(b.x, tall * 0.9f, b.z));
        }

        // ———— 每帧

        /// <summary>real：真实过了多少秒</summary>
        public void Tick(float real)
        {
            if (Match == null) return;
            Run(real);
            me.Person.Pose();
            foe.Person.Pose();
            Photos();
            Frame();
        }

        void Run(float real)
        {
            var match = Match;
            CloseUp();
            cut.Step(real);
            double dt = real * Speed * PaceRules.Pace(match);
            // 联机时两边的时间要一样，不定帧、不慢放
            if (stop > 0)
            {
                stop -= real;
                dt = 0;
            }
            else if (linger > 0)
            {
                linger -= real;
                dt *= 0.32;
            }
            if (entry != null && Parade(real)) return;
            if (party != null)
            {
                Revel(real);
                return;
            }
            if (house != Lights)
            {
                house = Mathf.MoveTowards(house, Lights, real / 0.5f);
                Lamps();
            }
            // 对方已发球就立刻回场。联机短回放借用死球时间，不拖慢下一分。
            if (reel.Playing && match.Phase != Phase.Dead) SkipReplay();
            if (reel.Playing)
            {
                if (match.Online && !match.Done && match.Wait > dt + 0.04) match.Step(dt);
                else if (match.Online && !match.Done) SkipReplay();
            }
            if (reel.Playing)
            {
                Rerun(real);
                return;
            }
            // 决定胜负的那一球要落地时放慢，让人看清楚
            if (match.Phase == Phase.Rally && match.Flight != null && match.MatchPoint != 0 && match.Demo == null && !match.Online && match.Who(-match.Hitter).Contact == null && match.Flight.End - match.Since < 0.7 && linger <= 0) dt *= 0.38;
            if (dt > 0)
            {
                var n = Math.Max(1, (int)Math.Ceiling(dt * 120));
                for (var i = 0; i < n; i++) match.Step(dt / n);
            }
            foreach (var e in match.Take())
            {
                Handle(e);
                OnEvent?.Invoke(e);
            }
            // 刚打完，已经切到庆祝了
            if (party != null) return;
            Windup();
            // 杀球直接得分给短回放。决胜球仍用完整镜头，只播一遍。
            if (match.Phase == Phase.Dead && (match.Done || smashPoint) && match.Wait < (match.Done ? 1.5 : 1.62)
                && match.Wait > 0 && match.Demo == null && !Drilling && !replayed && !Calm)
            {
                replayed = true;
                if (reel.Start(pointClock, !match.Done))
                {
                    trail.Clear();
                    struck = -1;
                    fire?.Calm();
                    hits?.Calm();
                    me.Swoosh.Clear();
                    foe.Swoosh.Clear();
                }
            }
            var step = (float)dt;
            clock += step;
            Bench?.Step(real);
            me.Mover.Update(dt, match, match.Me);
            foe.Mover.Update(dt, match, match.Foe);
            foe.Person.Figure.Sway(dt);
            if (trial == null && View == View.Locker && Still != null)
            {
                // 大厅、捏人、更衣室：放松站着。比赛里等发球那一段脚一前一后，正面看像瘸了
                idle += real / Still.Long * Still.Beats;
                floor ??= me.Mover.At;
                me.Mover.Cheer(cheers, Still, idle, floor.Value.X, floor.Value.Z, Math.PI, match.Me.Body.Hand);
            }
            else if (trial != null && View == View.Locker)
            {
                Keep(trial, real);
                floor ??= me.Mover.At;
                me.Mover.Cheer(cheers, trial.Dance, trial.Beat, floor.Value.X, floor.Value.Z, Math.PI, match.Me.Body.Hand, 0.03);
                me.Person.Figure.Draw(Motion.Mood.Happy, 1, 0);
            }
            else floor = null;
            // 试跳会把姿势换掉，头发等姿势定了再晃
            me.Person.Figure.Sway(dt);
            if (dt > 0 && match.Phase != Phase.Ready) reel.Record(match.Clock, me.Person.Figure, foe.Person.Figure, match.ShuttleP);
            Feet();
            Follow(real, false);
            fire?.Look(Camera);
            hits?.Look(Camera);
            fx.Look(Camera);
            Sweep(step);
            Coil();
            Fly(step);
            Exhibit(real);
            if (Drilling) kit.Step(step, match, Camera);
            Hall.Step(step);
            var place = match.Me.Wish;
            stand.Set(place != null && match.Demo == null && match.Phase == Phase.Rally && match.Hitter == 1 ? World.Of(BodyRules.ToWorld(1, place.Value)) : null);
            var bars = match.Demo == null && View == View.Behind && match.Phase != Phase.Over;
            foreach (var (s, f) in new[] { (me, match.Me), (foe, match.Foe) }) fx.Legs(s.Gauge, s.At, (float)f.Body.Legs, (float)f.Body.Tank, Paint.Of(BodyRules.Vigour(f.Body.Legs)), bars, real, clock);
            fx.Mark(stand, real);
            fx.Mark(Target, real);
            fx.Shocks(real);
            fire?.Update(real, clock);
            hits?.Update(real, clock, Seen);
            fx.Bursts(real);
            fx.Papering(real);
            // 圈画在要打到球的那个地方：球飞进圈里、圈也收到头，就是出手的时候。
            // 杀过来的球，这个人看清了圈才出来：反应快的人，圈出来得早
            var own = View != View.Watch && View != View.Locker && match.Me.Swing == null && (match.Me.Heavy < 0.15 || match.Since > match.Me.React * 0.5);
            fx.Ring(World.Of(match.Me.Contact?.P ?? match.ShuttleP), own ? (float?)match.Due : null, (float)Math.Max(match.Me.Hard, match.Me.Heavy), (float)MatchRules.WindowOf(match.Me.Hard, match.Me.Heavy, match.Me.Skill.Bed).Clean);
            var r = match.Rival;
            var shirt = r.Look.Shirt is "#17140f" or "#ffffff" ? "#d4f33f" : r.Look.Shirt;
            if (signs.Show(CityName(r.City), match.Demo != null ? match.Demo.Name : you, r.Name, match.Demo != null ? match.Score(1) : -1, match.Score(-1), shirt, match.Server == 1 ? 1 : 2)) Hall.Wear(shirt);
        }

        /// <summary>脚步：击球前后让一让；一分打完就静下来，下一个球发出来再响</summary>
        void Feet()
        {
            var match = Match;
            var c = match.Hitter == 1 ? match.Foe.Contact : match.Me.Contact;
            var beside = match.Since < 0.19 || (c != null && c.Value.T - match.Since < 0.16);
            var loud = match.Phase == Phase.Rally || (match.Phase == Phase.Dead && match.Since < (match.Flight?.End ?? 0) + 0.3);
            foreach (var a in new[] { me, foe })
            {
                if (loud && Sound != null) foreach (var s in a.Mover.Steps) Sound.Step(s, a == me, beside);
                a.Mover.Steps.Clear();
            }
            // 自己的启动步：落地时脚下一小圈
            if (me.Mover.Landed is { } at && match.Phase == Phase.Rally && match.Hitter == -1 && match.Since < 0.32 && View == View.Behind) fx.Burst(new Vector3((float)at.X, 0.03f, -(float)at.Z), Pop.Floor, 0.62f, 0.24f, 0.8f);
            me.Mover.Landed = foe.Mover.Landed = null;
            Sound?.Breath(View == View.Watch ? 0 : 1 - (float)match.Me.Body.Legs);
        }

        /// <summary>拍头扫过的弧光。第一人称里自己的那道太近，不画</summary>
        void Sweep(float dt)
        {
            foreach (var s in new[] { me, foe })
            {
                var i = s == me ? 0 : 1;
                Vector3 tip = World.Of(s.Person.Figure.World(0.6)), low = World.Of(s.Person.Figure.World(0.36));
                var shown = !(s == me && View == View.First) && s.Person.Visible;
                if (shown)
                {
                    fire?.Sweep(i, tip, low, clock, dt);
                    hits?.Sweep(i, tip, low, clock, dt);
                }
                // 拍头带着特效就不画那道白的
                fx.Sweep(s.Swoosh, tip, low, clock, dt, shown && fire?.Lit(i, clock) != true && hits?.Lit(i, clock) != true);
            }
        }

        public bool Replaying => reel.Playing;
        /// <summary>不看回放了</summary>
        public void SkipReplay()
        {
            if (!reel.Playing) return;
            reel.Stop();
            Resume();
        }

        /// <summary>回放收场：第一人称把自己的头藏回去，残影清掉，镜头回到打球的机位。放完、跳过、对方先发球都走这里</summary>
        void Resume()
        {
            me.Person.Headless = View == View.First;
            trail.Clear();
            me.Swoosh.Clear();
            foe.Swoosh.Clear();
            Snap();
        }

        /// <summary>赛点慢镜</summary>
        void Rerun(float real)
        {
            me.Person.Headless = false;
            var hit = reel.Play(real, me.Person.Figure, foe.Person.Figure);
            clock += real * 0.3f;
            var ball = World.Of(reel.Ball);
            var lens = reel.Camera(Camera.aspect < 0.9f);
            Aim(World.Of(lens.At), World.Of(lens.Look), (float)lens.Fov);
            Camera.transform.rotation *= World.Of(Quat.Around(V3.Front, lens.Tilt));
            fire?.Look(Camera);
            hits?.Look(Camera);
            fx.Look(Camera);
            Sweep(real * 0.3f);
            shuttle.transform.SetPositionAndRotation(ball, Quaternion.FromToRotation(Vector3.up, World.Of(reel.Heading)));
            shuttle.transform.localScale = Vector3.one * 1.25f;
            fx.Shadow(ball);
            trail.Life = 0.3f;
            if (hit)
            {
                // 最后那一拍是杀球：回放里也炸
                if (Style.Pop && lastHit is { } k && Heavy(k.Shot.Stroke) && Vector3.Distance(World.Of(k.P), ball) < 0.8f)
                {
                    struck = Fx.KindOf((k.Side == 1 ? me : foe).Burst);
                    power = Power(k.Kmh);
                    Struck(k.Side == 1 ? 0 : 1, ball, World.Of(k.Shot.V), struck, power, blast);
                    trail.Clear();
                }
                else fx.Burst(ball, Pop.Clean, 0.7f);
                if (lastHit is { } h) Sound?.Hit(h, true);
            }
            if (struck >= 0 && ball.y < 0.07f)
            {
                fx.Burst(new Vector3(ball.x, 0.05f, ball.z), Pop.Floor, 0.5f);
                struck = -1;
            }
            fx.Tail(trail, ball, clock, true, 0.022f);
            fx.Bursts(real * 0.45f);
            fire?.Update(real * 0.45f, clock);
            hits?.Update(real * 0.45f, clock, ball);
            fx.Ring(ball, null, 0, 0);
            Hall.Step(real * 0.4f);
            if (reel.Playing) return;
            // 看完回放直接出结果
            Match.Wait = Math.Min(Match.Wait, 0.35);
            Resume();
        }
        GameEvent? lastHit;

        static bool Heavy(Stroke s) => s is Stroke.Smash or Stroke.JumpSmash or Stroke.Kill;
        static readonly Color Coral = Paint.Of("#ff7d6b"), Gold = Paint.Of("#ffd34d"), Lime = Paint.Of("#d4f33f"), Sky = Paint.Of("#a8d8ff"), Cream = Paint.Of("#fff6e8");

        void Handle(in GameEvent e)
        {
            var match = Match;
            var demo = match.Demo != null;
            var at = World.Of(e.P);
            switch (e.Kind)
            {
                case EventKind.Hit:
                {
                    var mine = e.Side == 1;
                    var who = mine ? me : foe;
                    who.Mover.Struck(e.P, match.Clock);
                    reel.Struck(match.Clock, e.P, e.Side);
                    lastHit = e;
                    var hard = Heavy(e.Shot.Stroke);
                    if (mine && (e.Shot.Stroke is Stroke.Smash or Stroke.JumpSmash) && e.Kmh > bestKmh) (bestKmh, snap) = (e.Kmh, true);
                    // 完美杀球：时机正好的重杀、扑球、拦截
                    var perfect = hard && e.Quality > 0.9 && !demo;
                    blast = perfect;
                    var plays = View != View.Watch;
                    // 训练里教练一个接一个地杀，不用回回都亮相
                    if (perfect && !mine && !Calm && plays && !Drilling) CutTo(CutKind.Smash, -1, e.Shot.Stroke, e.Kmh);
                    // 每一拍重杀都有特效：越快越大，完美的再大一档；什么样子看手里的球拍
                    struck = Style.Pop && hard && plays ? Fx.KindOf(who.Burst) : -1;
                    power = Power(e.Kmh);
                    if (struck >= 0)
                    {
                        Struck(mine ? 0 : 1, at, World.Of(e.Shot.V), struck, power, perfect);
                        if (struck > 0) Sound?.Play(Sfx.Flame + struck - 1, mine ? 1 : 0.7f);
                        // 场馆的灯暗一下，特效不用画大也抢眼
                        if (perfect && !Calm) house = Mathf.Min(house, 0.72f);
                    }
                    else if (perfect) fx.Smash(at, World.Of(e.Shot.V), mine ? 1.25f : 1.5f);
                    else if (plays)
                    {
                        if (mine && Style.Pop) hits.Tick(at, World.Of(e.Shot.V), e.Clean == Clean.Clean ? 0.7f : 0.45f);
                        else if (mine) fx.Burst(at, e.Clean == Clean.Clean ? Pop.Clean : Pop.Good, e.Clean == Clean.Clean ? 0.62f : 0.36f);
                        else if (hard) fx.Burst(at, Pop.Good, 0.8f);
                    }
                    if (!Calm && plays)
                    {
                        if (perfect)
                        {
                            if (!match.Online)
                            {
                                // 出手前已经定过格的，碰到球就放开，让球一下子出去
                                var shown = mine && Math.Abs(cutHit - match.HitAt) < 0.06;
                                // 定格和慢放只给打死的那一拍：回合还在打就一格不停，一个回合不比真比赛长
                                // 对手打出来的球不定格：定住的那一下要白等，接球的时机也跟着乱
                                var kill = mine && match.Foe.Fate == Fate.Lost;
                                stop = !kill ? 0 : shown ? 0.05f : 0.075f;
                                linger = kill && !shown ? 0.16f : 0;
                            }
                            trauma = Mathf.Min(1, trauma + (mine ? 0.85f : 0.6f));
                            kick = 1.5f;
                        }
                        else if (hard)
                        {
                            trauma = Mathf.Min(1, trauma + 0.4f);
                            kick = 0.5f;
                            // 打死的重杀顿两帧，手上才有分量
                            if (struck >= 0 && mine && !match.Online && !Drilling && match.Foe.Fate == Fate.Lost) stop = 0.034f;
                        }
                        else if (mine && e.Clean == Clean.Clean) trauma = Mathf.Min(1, trauma + 0.16f);
                    }
                    // 尾巴的颜色就是打法：往下压是黄的、打得正是红的，放短是柠檬绿，高远是蓝的。只画这一拍的
                    trail.Clear();
                    // 球拍的特效只在出手那一下（用户 12-29 定的）：球后面是普通的白带，落地是普通的灰
                    slim = struck >= 0;
                    // 带特效的那一拍，细白线从击球点开始
                    trail.Add(slim ? at : shuttle.transform.position, clock);
                    trail.Color = slim ? Cream : perfect ? Coral : hard || e.Shot.Intent == Intent.Attack ? Gold : e.Shot.Intent == Intent.Soft ? Lime : Sky;
                    trail.Strength = perfect ? 1 : hard ? 0.85f : 0.6f;
                    trail.Life = perfect ? 0.42f : hard ? 0.3f : e.Shot.Intent == Intent.Deep ? 0.6f : 0.34f;
                    who.Swoosh.Color = struck >= 0 ? Fx.Glow(struck) : perfect ? Coral : mine && match.Hot > 0 && !demo ? Lime : Color.white;
                    tight = e.Shot.Stroke is Stroke.Net or Stroke.Drop;
                    Sound?.Hit(e);
                    if (match.Shots.Count > 14) Hall.Roar(0.16f);
                    break;
                }
                case EventKind.Swing:
                    if (e.Miss) Sound?.Whoosh();
                    break;
                case EventKind.Netted:
                case EventKind.Tape:
                    if (e.Kind == EventKind.Tape && e.Over) tumble = 1;
                    if (e.Kind == EventKind.Netted) struck = -1;
                    // 网页里往 z 鼓的方向，这里反过来
                    Hall.Strike((float)e.P.X, (float)e.P.Y, 1.6f * match.Hitter);
                    Sound?.Net(e.Kind == EventKind.Tape, e.P);
                    break;
                case EventKind.Bounce:
                    fx.Burst(new Vector3(at.x, 0.05f, at.z), Pop.Floor, blast && struck < 0 ? 0.95f : 0.5f);
                    if (blast && !match.Multi)
                    {
                        if (struck < 0) fx.Shock(at);
                        if (!Calm && View != View.Watch) trauma = Mathf.Min(1, trauma + 0.35f);
                    }
                    struck = -1;
                    Sound?.Bounce(e.P, (float)e.Speed);
                    break;
                case EventKind.Point:
                {
                    // 一拍杀死的：赢的那个人的脸
                    if (blast && lastHit is { } last && last.Side == e.Side && !demo && !Calm && View != View.Watch) CutTo(CutKind.Finish, e.Side, last.Shot.Stroke, last.Kmh);
                    pointClock = match.Clock;
                    replayed = false;
                    smashPoint = e.Shots.Count > 0 && lastHit is { } stroke && stroke.Side == e.Side
                        && stroke.Shot.Stroke is Stroke.Smash or Stroke.JumpSmash;
                    var cheer = demo || Drilling || Calm ? null : cheers;
                    me.Mover.React(e.Side == 1, match.Clock, cheer);
                    foe.Mover.React(e.Side == -1, match.Clock, cheer);
                    var thrill = Mathf.Clamp01(0.45f + e.Shots.Count * 0.035f);
                    Hall.Roar(thrill);
                    if (!demo && !Hall.Plain) Sound?.Crowd(Mathf.Lerp(0.65f, 1f, thrill), e.Side == 1);
                    break;
                }
            }
        }

        /// <summary>自己打出完美杀球、极限救球：碰到球之前顿一下，边上切特写。一分里最多一次，隔几秒才有下一次，多了就烦了</summary>
        void CloseUp()
        {
            var match = Match;
            var f = match.Me;
            if (match.Phase == Phase.Ready) cutUsed = false;
            if (f.Swing is not { } s)
            {
                swung = null;
                return;
            }
            if (swung != null) return;
            swung = s;
            if (f.Contact is not { } c || match.Demo != null || Calm || View == View.Watch || Speed != 1 || match.Phase != Phase.Rally) return;
            if (cutUsed || Now - cutAt < 5) return;
            var good = s.Quality / (f.Dive ? 0.62 : 1) > 0.9;
            var stroke = StrokesRules.StrokeFor(s.Intent, c.P.Y, Math.Abs(c.P.Z), f.Leap > 0);
            var kind = good && !f.Dive && Heavy(stroke) && StrokesRules.Settled(c) > 0.5 ? CutKind.Smash : good && (f.Dive || f.Hard > 0.75) ? CutKind.Save : CutKind.None;
            if (kind == CutKind.None) return;
            cutAt = Now;
            cutUsed = true;
            // 特写出来的时候比赛照常走，不顿：这一拍还没打，回合不能为它变长
            CutTo(kind, 1, stroke, 0);
            // 碰到球的时候 HitAt 就是这一刻：那时不用再定一次格
            cutHit = match.HitAt + s.T;
        }

        void CutTo(CutKind kind, int side, Stroke stroke, int kmh)
        {
            var who = (side == 1 ? me : foe).Person;
            var first = View == View.First && side == 1;
            if (first) who.Headless = false;
            who.Figure.Draw(kind == CutKind.Finish ? Motion.Mood.Happy : Motion.Mood.Effort, 1, 0);
            cut.Play(kind, who, side == 1, Camera);
            if (first) who.Headless = true;
            OnCut?.Invoke(new Cut { Kind = kind, Mine = side == 1, Stroke = stroke, Kmh = kmh, Long = CutIn.Long(kind), Shape = CutIn.Shape(Camera) });
        }

        /// <summary>截图看效果用：直接切一张特写</summary>
        public void Preview(CutKind kind, bool mine)
        {
            CutTo(kind, mine ? 1 : -1, Stroke.Smash, 300);
            cut.Step(0.3f);
            cut.Draw(Camera);
        }

        /// <summary>挥拍的风声从碰球前 0.15 秒就开始，和后面的击球是同一声</summary>
        readonly double[] wound = { -1, -1 };
        void Windup()
        {
            var match = Match;
            if (match.Demo != null || Sound == null) return;
            foreach (var f in new[] { match.Me, match.Foe })
            {
                var serving = match.Phase == Phase.Ready && match.Serving != null && match.Server == f.Side;
                var left = serving ? match.Serving.Value.At - match.Clock : match.Phase == Phase.Rally && match.Hitter != f.Side && f.Swing != null ? f.Swing.Value.T - match.Since : 9;
                var id = serving ? match.Serving.Value.At : match.HitAt;
                var wait = left / (PaceRules.Pace(match) * Math.Max(0.2, Speed)) + Math.Max(0, stop);
                ref var done = ref wound[f.Side == 1 ? 0 : 1];
                if (wait > 0.15 || wait < 0 || done == id) continue;
                done = id;
                var p = f.Contact?.P ?? match.ShuttleP;
                var stroke = serving ? (match.Serving.Value.High ? Stroke.ServeHigh : Stroke.ServeLow) : StrokesRules.StrokeFor(f.Swing.Value.Intent, p.Y, Math.Abs(p.Z));
                Sound.Windup(stroke, (float)wait, p, f.Side == 1, (float)(serving ? match.Serving.Value.Quality : f.Swing.Value.Quality));
            }
        }

        /// <summary>一记重杀碰到球：放手里那支球拍的特效。who：0 自己，1 对手，-1 没人挥拍</summary>
        void Struck(int who, Vector3 p, Vector3 way, int kind, float much, bool perfect)
        {
            if (Fx.Kinds[kind] == "flame") fire?.Strike(who, p, way, clock, much, perfect);
            else hits?.Strike(who, Hits.KindOf(Fx.Kinds[kind]), p, way, clock, much, perfect);
        }
        /// <summary>球在哪；藏着的时候没有</summary>
        Vector3? Seen => shuttle.activeSelf ? shuttle.transform.position : null;

        /// <summary>要杀球了：拍头快碰到球就带出特效</summary>
        void Coil()
        {
            var match = Match;
            if (!Style.Pop || Calm || match.Phase != Phase.Rally || View == View.Watch || match.Demo != null) return;
            foreach (var (s, f) in new[] { (me, match.Me), (foe, match.Foe) })
            {
                if (match.Hitter == f.Side || f.Swing is not { } w || f.Contact is not { } c || w.T <= match.Since) continue;
                if (!Heavy(StrokesRules.StrokeFor(w.Intent, c.P.Y, Math.Abs(c.P.Z), f.Leap > 0))) continue;
                var wait = (float)((w.T - match.Since) / (PaceRules.Pace(match) * Math.Max(0.2, Speed))) + Math.Max(0, stop);
                if (wait >= 0.09f) continue;
                var who = s == me ? 0 : 1;
                if (s.Burst == "flame") fire?.Light(who, clock, 0.05f);
                else hits?.Light(who, Hits.KindOf(s.Burst), clock, 0.05f);
            }
        }

        // ———— 看特效：换衣间、抽奖页、截图用。不用打球，放一次完整的：碰球、飞出去、落地

        sealed class Showing { public int Kind; public float T, Power, Long; public Vector3 From, To; public bool Perfect, Hit, Down, Ball; public readonly Fx.Trail Trail = new(); }
        Showing show;
        /// <summary>从开始到全部收干净，多少秒</summary>
        public const float ShowLong = 1.5f;

        /// <summary>burst：Racket.Burst 那几个名字，空的是普通杀球。from、to：击球点和落点；不给就在人旁边空的那一侧，从头的高度打到画面下边的地上</summary>
        public void ShowSmash(string burst, bool perfect = true, int kmh = 380, Vector3? from = null, Vector3? to = null)
        {
            // 按画面上的位置找：人在哪、头多高、哪边空
            var body = Camera.WorldToViewportPoint(me.At + Vector3.up);
            var aside = body.x < 0.36f ? 1 : -1;
            var a = from ?? Camera.ViewportToWorldPoint(new Vector3(body.x + aside * 0.13f, 0.74f, body.z));
            var ray = Camera.ViewportPointToRay(new Vector3(body.x + aside * 0.27f, 0.14f));
            var b = to ?? (ray.direction.y < -0.02f ? ray.GetPoint(Mathf.Min(-ray.origin.y / ray.direction.y, body.z * 1.6f)) : me.At + Camera.transform.right * aside);
            b.y = 0;
            fire?.Calm();
            hits?.Calm();
            show = new Showing { Kind = Fx.KindOf(burst), Perfect = perfect, Power = Power(kmh), From = a, To = b, Long = Mathf.Clamp(Vector3.Distance(a, b) / (kmh / 3.6f * 0.42f), 0.16f, 0.5f), Ball = shuttle.activeSelf };
            show.Trail.Clear();
            // 球后面只有一道细白线，和打球的时候一样
            (show.Trail.Color, show.Trail.Strength, show.Trail.Life) = (Cream, perfect ? 1 : 0.85f, perfect ? 0.42f : 0.3f);
        }

        void Exhibit(float real)
        {
            const float Coiled = 0.15f;
            if (show is not { } s) return;
            s.T += real;
            var t = s.T - Coiled - (s.Perfect ? 0.075f : 0.034f);
            var way = (s.To - s.From).normalized;
            // 这里没有人真的挥拍，拍头那一道就没有
            if (s.T >= Coiled && !s.Hit)
            {
                s.Hit = true;
                Struck(-1, s.From, way, s.Kind, s.Power, s.Perfect);
                s.Trail.Add(s.From, s.T);
                if (s.Kind > 0) Sound?.Play(Sfx.Flame + s.Kind - 1);
            }
            // 一出手最快，越飞越慢
            var u = Mathf.Clamp01(t / s.Long);
            var at = Vector3.Lerp(s.From, s.To, (1 - Mathf.Exp(-1.6f * u)) / (1 - Mathf.Exp(-1.6f)));
            if (u >= 1 && !s.Down)
            {
                s.Down = true;
                fx.Burst(s.To + Vector3.up * 0.05f, Pop.Floor, 0.5f);
            }
            var done = s.T > ShowLong;
            shuttle.SetActive(done ? s.Ball : s.T < Coiled + 0.9f);
            var size = 1.35f * Mathf.Clamp(Vector3.Distance(Camera.transform.position, at) * Camera.fieldOfView / 300, 1, 1.9f);
            shuttle.transform.SetPositionAndRotation(at + Vector3.up * 0.03f, Quaternion.FromToRotation(Vector3.up, way));
            shuttle.transform.localScale = Vector3.one * size;
            if (s.Hit) fx.Tail(s.Trail, at, s.T, t > 0 && !s.Down, 0.028f * Mathf.Clamp(Vector3.Distance(Camera.transform.position, at) / 3.4f, 0.3f, 1));
            if (done) show = null;
        }

        /// <summary>正飞过去的网前球：贴着网带过去的那一下，网带轻轻一颤，亮一下</summary>
        bool tight;
        void Skim()
        {
            var match = Match;
            var f = match.Flight;
            if (!tight) return;
            if (f == null || match.Phase != Phase.Rally)
            {
                tight = false;
                return;
            }
            if (f.Crossing is not { } when || match.Since < when) return;
            tight = false;
            if (f.Clearance is not (>= 0 and <= 0.17) || match.Demo != null) return;
            var p = PhysicsRules.At(f, when).P;
            fx.Burst(new Vector3((float)p.X, (float)p.Y, 0), Pop.Clean, 0.42f, 0.26f);
            Hall.Strike((float)p.X, (float)p.Y, 0.35f * match.Hitter);
            if (match.Hitter == 1 && !Calm) kick = 0.55f;
        }

        /// <summary>滚网以后还剩多少跟头，1 到 0</summary>
        float tumble;

        /// <summary>球：位置照规则层；球托永远朝前，出手后翻一下再稳住</summary>
        void Fly(float dt)
        {
            var match = Match;
            var v = World.Of(match.ShuttleV);
            // 发球前球捏在手里，松手以后才归规则层管
            var holder = match.Phase == Phase.Ready ? (match.Server == 1 ? me : foe).Mover : null;
            var p = World.Of(holder?.Held ?? match.ShuttleP);
            Skim();
            var at = p;
            // 拍面和球差一点的时候：球从拍面出发，十分之一秒里并回真正的球路
            var last = match.Phase == Phase.Rally && match.Since < 0.12 && match.Shots.Count > 1 ? (match.Hitter == 1 ? me : foe).Mover : null;
            if (last?.Miss != null)
            {
                var k = 1 - (float)match.Since / 0.12f;
                at += World.Of(last.Stray) * (k * k);
            }
            var s = v.magnitude;
            // 捏着羽毛，球托斜朝下对着拍面
            if (match.Phase == Phase.Ready) dir = new Vector3(0, -0.9f, match.Server * -0.4f).normalized;
            else if (s > 0.6f) dir = Vector3.Lerp(dir, v / s, Smooth(dt, 38)).normalized;
            var way = Quaternion.FromToRotation(Vector3.up, dir);
            // 滚过网的球在翻跟头，半秒多才稳住
            if (tumble > 0)
            {
                tumble = match.Tumbling && match.Phase == Phase.Rally ? Mathf.Max(0, tumble - dt * 1.5f) : 0;
                way = Quaternion.AngleAxis(match.Hitter * 1080 * Mathf.Pow(tumble, 1.6f), Vector3.right) * way;
            }
            spin += dt * Mathf.Min(30, s * 1.4f);
            // 离得远时把球画大一点，看得清从哪来
            var size = 1.35f * Mathf.Clamp(Vector3.Distance(Camera.transform.position, at) * Camera.fieldOfView / 300, 1, holder != null ? 1.2f : 1.9f);
            // 手指捏的是羽毛尖，球托垂在下面
            if (holder?.Held != null) at += dir * (0.064f * size * (float)holder.Pinch);
            shuttle.transform.SetPositionAndRotation(at, way * Quaternion.AngleAxis(-spin * Mathf.Rad2Deg, Vector3.up));
            shuttle.transform.localScale = Vector3.one * size;
            Peek(at, dt);
            if (!shuttle.activeSelf) return;
            fx.Shadow(p);
            var flying = match.Phase == Phase.Rally && dt > 0;
            fx.Tail(trail, at, clock, flying, (slim ? 0.028f : blast ? 0.11f : 0.035f) * Mathf.Clamp(Vector3.Distance(Camera.transform.position, at) / 3.4f, 0.3f, 1));
        }

        // ———— 球飞到自己身后：人淡掉，看得见球

        static readonly int GhostId = Shader.PropertyToID("_Ghost");
        static readonly (int a, int b, float r)[] Limbs =
        {
            (Bone.Hips, Bone.Neck1, 0.17f), (Bone.Neck2, Bone.Head, 0.27f), (Bone.RightArm, Bone.RightHand, 0.06f), (Bone.LeftArm, Bone.LeftHand, 0.06f),
            (Bone.RightLeg, Bone.RightShin, 0.1f), (Bone.LeftLeg, Bone.LeftShin, 0.1f), (Bone.RightShin, Bone.RightFoot, 0.08f), (Bone.LeftShin, Bone.LeftFoot, 0.08f),
        };
        float ghost, veil;
        int faded;
        /// <summary>画面上球被自己的身体盖住了没有</summary>
        public bool Covered(Vector3 ball)
        {
            var cam = Camera;
            var q = cam.WorldToViewportPoint(ball);
            float aspect = cam.aspect, tall = 2 * Mathf.Tan(cam.fieldOfView * Mathf.Deg2Rad / 2);
            foreach (var (a, b, r) in Limbs)
            {
                Vector3 u = cam.WorldToViewportPoint(me.Person.BoneAt(a)), v = cam.WorldToViewportPoint(me.Person.BoneAt(b) + (b == Bone.Head ? Vector3.up * 0.12f : Vector3.zero));
                if (q.z < Mathf.Min(u.z, v.z)) continue;
                Vector2 p = new(q.x * aspect, q.y), s = new(u.x * aspect, u.y), e = new(v.x * aspect, v.y), l = e - s;
                var k = Mathf.Clamp01(Vector2.Dot(p - s, l) / Mathf.Max(1e-6f, l.sqrMagnitude));
                if ((p - s - l * k).magnitude < r / (tall * u.z)) return true;
            }
            return false;
        }
        void Peek(Vector3 ball, float dt)
        {
            var on = (View is View.Behind or View.Watch) && shuttle.activeSelf && Match.Phase == Phase.Rally && !(Match.Hitter == 1 && Match.Shots.Count <= 1);
            // 自己发球那一下不淡。往前多看一点点：球快钻到身后了就开始淡，不会先丢一下。淡了就留一会儿，不一闪一闪
            veil = on && (Covered(ball) || Covered(ball + World.Of(Match.ShuttleV) * 0.1f)) ? 0.3f : veil - dt;
            ghost = Mathf.MoveTowards(ghost, veil > 0 ? 0.6f : 0, dt * (veil > 0 ? 8 : 4));
            faded = Time.frameCount;
        }

        // ———— 相机

        /// <summary>第一人称的眼睛比头退后多少米：竖屏窄，多退一点</summary>
        double Back => Camera.aspect < 0.9f ? 1.8 : 1.4;

        (Vector3 eye, float fov) Goal()
        {
            var m = Match;
            var aspect = Camera.aspect;
            var tall = aspect < 0.9f;
            var b = me.At;
            var high = Mathf.Clamp01(((float)m.ShuttleP.Y - 4.4f) / 3);
            switch (View)
            {
                case View.Locker when Detail == Detail.String:
                {
                    // 站在机器前面往下看；开始穿了再凑近，拍面占满空着的那一块
                    var t = Mathf.Sin(clock * 0.3f) * 0.05f;
                    var near = (Bench.Busy ? tall ? 0.8f : 0.84f : 1) * (Lying(Camera) ? 1.06f : 1);
                    return (new Vector3(b.x + t, 0.98f + (tall ? 1.2f : 0.98f) * near, b.z + 0.96f + (tall ? 0.92f : 0.78f) * near), tall ? 40 : 36);
                }
                case View.Locker:
                {
                    // 人占画面的一边，另一边留给选单
                    var h = (float)(me.Person.Look.Height * Style.Size);
                    var t = editing ? orbit : Mathf.Sin(clock * 0.25f) * 0.22f + orbit;
                    var (near, up) = Detail switch { Detail.Win => (1.12f, 0.62f), Detail.Shirt => (0.62f, 0.8f), Detail.Legs => (0.62f, 0.42f), Detail.Racket => (0.62f, 0.6f), Detail.Shoes => (0.52f, 0.34f), Detail.Face => (0.36f, 0.8f), Detail.Hair => (0.4f, 0.86f), Detail.Back => (0.48f, 0.9f), _ => (1f, 0.72f) };
                    // 潮玩人物的头大，看脸看头发要退远一点
                    if (Style.Pop && Detail is Detail.Face or Detail.Hair or Detail.Back) near *= editing ? (Detail == Detail.Face ? 0.93f : 1.12f) : 1.36f;
                    near /= zoom;
                    var far = (tall ? (Detail is Detail.Player or Detail.Win ? 6 : 5) : 3.7f) * near;
                    return (new Vector3(b.x + Mathf.Sin(t) * far - 0.5f * near, h * up, b.z + Mathf.Cos(t) * far), tall ? 46 : 36);
                }
                case View.Watch:
                {
                    var t = clock * 0.05f;
                    // 近处的人退到底线，镜头跟着退、抬高，脚不出画
                    var deep = Mathf.Max(0, -b.z - 3.2f);
                    return (new Vector3(Mathf.Sin(t) * 3.4f * (tall ? 1.35f : 1) + 1.2f, 2.9f + Mathf.Sin(t * 1.7f) * 0.4f + deep * 0.42f, -((tall ? 9.6f : 8.9f) - Mathf.Cos(t) * 0.5f + deep * 0.75f)), tall ? 54 : 42);
                }
                case View.Behind:
                {
                    // 转播机位：低、远、长焦，场地才显得大；近处两个底角都在画面里。跟着人左右走，球飞高了往后退、抬一点
                    var wide = Mathf.Clamp01((1.75f - aspect) / 0.6f);
                    // 竖屏：抬高往下看，整个场竖着摆进画面
                    if (tall) return (new Vector3(b.x * 0.42f, 7.9f + high * 0.5f, -14 - high * 0.8f), 54);
                    // 手机横着拿：画面很矮，退远、抬高、焦距拉长，整个场都在，对手不变小
                    if (Lying(Camera)) return (new Vector3(b.x * 0.3f, 6 + high * 0.35f, -17 - high * 0.9f), 29);
                    return (new Vector3(b.x * 0.3f, 3.9f + wide * 0.8f + high * 0.35f, -13.7f - wide * 3 - high * 0.9f), 33 + wide * 2);
                }
                default:
                {
                    // 高球的击球点就在头顶正上方，低球在脚边：往后退一步，球、圈、对手能同框
                    var from = me.Mover.Eye;
                    var e = new V3(from.X, 1.8 + (from.Y - 1.5) * 0.4, from.Z + Back);
                    var (calm, wide) = tall ? (82f, 92f) : (Mathf.Clamp(68 - (aspect - 1.64f) * 14, 56, 74), 82f);
                    // 球和击球点一个在天上一个在脚边，就看宽一点
                    var apart = Hitting is { } c ? Math.Abs(Gaze.Toward(e, V3.From(c.P)).Pitch - Gaze.Toward(e, V3.From(m.ShuttleP)).Pitch) * 57.3 : 0;
                    return (World.Of(e), Mathf.Clamp((float)apart * 0.75f, calm, wide));
                }
            }
        }
        /// <summary>轮到我打的时候，要在哪打到球</summary>
        Contact? Hitting => Match.Phase == Phase.Rally && Match.Hitter == -1 ? Match.Me.Contact : null;

        /// <summary>往哪看</summary>
        void LookAt(float k, bool snap)
        {
            var m = Match;
            var cam = Camera.transform;
            var ball = World.Of(m.ShuttleP);
            var b = me.At;
            Vector3 want;
            float speed;
            switch (View)
            {
                case View.Locker when Detail == Detail.String:
                    want = new Vector3(b.x, 0.98f, b.z + 0.92f + (Camera.aspect < 0.9f ? 0.06f : 0.1f));
                    speed = 5;
                    break;
                case View.Locker:
                {
                    var y = Detail switch { Detail.Win => 0.5f, Detail.Shirt => 0.72f, Detail.Legs => 0.3f, Detail.Racket => 0.5f, Detail.Shoes => 0.09f, Detail.Face => Camera.aspect < 0.9f ? 0.84f : 0.9f, Detail.Hair => 0.91f, Detail.Back => 0.86f, _ => 0.52f };
                    want = new Vector3(b.x, (float)(me.Person.Look.Height * Style.Size) * y, b.z);
                    // 人站着会晃、会弯腰：对着头本身，长发多留一点下面
                    if (Detail is Detail.Hair or Detail.Back || Style.Pop && Detail == Detail.Face)
                        want = me.Person.Root.transform.TransformPoint(World.Of(me.Person.Figure.Pos[Bone.Head] + V3.Up * me.Person.Figure.Skeleton.Neck)) + Vector3.up * (Style.Pop ? (Detail == Detail.Hair ? 0.1f : Detail == Detail.Back ? 0.02f : 0.07f) : Detail == Detail.Back ? -0.02f : 0.05f);
                    if (Detail == Detail.Racket) want = Vector3.Lerp(want, me.Person.Racket.Root.transform.TransformPoint(new Vector3(0, 0.4f, 0)), 0.75f);
                    speed = 5;
                    break;
                }
                case View.Watch:
                    want = new Vector3(ball.x * 0.18f, 1.1f + Mathf.Max(0, ball.y - 2.5f) * 0.1f - Mathf.Max(0, -b.z - 3.2f) * 0.12f, ball.z * 0.14f + 0.6f);
                    speed = 2.2f;
                    break;
                case View.Behind:
                {
                    var up = Mathf.Clamp01((ball.y - 4.4f) / 3) * 0.55f;
                    want = Camera.aspect < 0.9f ? new Vector3(b.x * 0.36f, 0.2f + up, -0.5f) : new Vector3(b.x * 0.22f + ball.x * 0.05f, 0.92f + up, 0);
                    speed = 5;
                    break;
                }
                default:
                    Watch(k, snap);
                    return;
            }
            look = Vector3.Lerp(look, want, snap ? 1 : Smooth(k, speed));
            cam.rotation = Quaternion.LookRotation(look - cam.position);
        }

        /// <summary>第一人称：眼睛不离球。对手一出手就知道要在哪里打到它，视线提前过去；球出去了看球，也看对手</summary>
        void Watch(float k, bool snap)
        {
            var m = Match;
            var at = World.Back(Camera.transform.position);
            var f = m.Foe.Body;
            var them = new V3(-f.R, 1.1, -f.D);
            var ball = V3.From(m.ShuttleP);
            var c = Hitting;
            Span<Gaze.Sight> sights = stackalloc Gaze.Sight[3];
            var n = 0;
            if (c is { } hit)
            {
                sights[n++] = new Gaze.Sight(them, 0.9, 0.9);
                sights[n++] = new Gaze.Sight(ball, 0.86, 0.86);
                sights[n++] = new Gaze.Sight(V3.From(hit.P), 0.62, 0.6);
            }
            else if (m.Phase != Phase.Over)
            {
                sights[n++] = new Gaze.Sight(ball, 0.85, 0.85);
                sights[n++] = new Gaze.Sight(them, 0.88, 0.9);
            }
            double fov = Camera.fieldOfView, aspect = Camera.aspect;
            var from = c is { } h ? Gaze.Ahead(World.Back(eye), V3.From(h.P), Back, Math.Max(0, m.Due ?? 0)) : at;
            var want = Gaze.At(from, Gaze.Toward(from, new V3(them.X * 0.4, 1.2, them.Z * 0.75)), sights.Slice(0, n), fov, aspect);
            // 击球点已经在前面了，就一定要看得见
            if (c is { } q && at.Z - q.P.Z > 0.1)
            {
                sights[0] = new Gaze.Sight(V3.From(q.P), 0.75, 0.75);
                want = Gaze.At(at, want, sights.Slice(0, 1), fov, aspect);
            }
            if (snap) (yaw, pitch, turnYaw, turnPitch) = (want.Yaw, want.Pitch, 0, 0);
            else if (k > 0)
            {
                var time = (c != null ? 0.11 : 0.17) * (Calm ? 1.5 : 1);
                Gaze.Ease(ref yaw, want.Yaw, ref turnYaw, time, k);
                Gaze.Ease(ref pitch, want.Pitch, ref turnPitch, time, k);
            }
            Camera.transform.rotation = World.Of(Quat.Yaw(yaw) * Quat.Around(V3.Side, pitch));
        }

        double leanX, leanZ, leanVx, leanVz;
        /// <summary>第一人称：眼睛比脚先走一小步，早点看清击球点</summary>
        void Lean(float dt)
        {
            var c = Hitting;
            var now = World.Back(eye);
            var to = c is { } h ? Gaze.Ahead(now, V3.From(h.P), Back, 1) : now;
            if (dt > 0)
            {
                var time = c != null ? 0.15 : 0.3;
                Gaze.Ease(ref leanX, Math.Clamp(to.X - now.X, -0.6, 0.6), ref leanVx, time, dt);
                Gaze.Ease(ref leanZ, Math.Clamp(to.Z - now.Z, -0.6, 0.6), ref leanVz, time, dt);
            }
            Camera.transform.position += World.Of(leanX, 0, leanZ);
        }

        float shake;
        void Follow(float dt, bool snap)
        {
            orbit += Mathf.DeltaAngle(orbit * Mathf.Rad2Deg, Round * Mathf.Rad2Deg) * Mathf.Deg2Rad * (snap ? 1 : Smooth(dt, editing ? 13 : 5));
            var (goal, fov) = Goal();
            var first = View == View.First;
            var s = Smooth(dt, first ? 12 : 5);
            if (!snap)
            {
                eye.x += (goal.x - eye.x) * s;
                // 人往后退的时候跟得紧一点，不然脚会出画
                eye.z += (goal.z - eye.z) * (View == View.Behind && goal.z < eye.z ? Smooth(dt, 9) : s);
                // 上下颠簸滤掉一大半，防晕
                eye.y += (goal.y - eye.y) * Smooth(dt, first ? 7 : 4);
            }
            Camera.transform.position = eye;
            if (first && !snap) Lean(dt);
            LookAt(dt, snap);
            if (snap) return;
            kick *= Mathf.Exp(-dt * 11);
            trauma = Mathf.Max(0, trauma - dt * 2.6f);
            if (trauma > 0.01f)
            {
                // 只转角度，不挪位置：远近的东西一起动，不晕
                var a = trauma * trauma;
                var t = shake += dt * 60;
                Camera.transform.rotation *= World.Of(Quat.Around(V3.Side, Math.Sin(t * 1.31) * 0.011 * a) * Quat.Around(V3.Up, Math.Sin(t * 1.73 + 1) * 0.011 * a) * Quat.Around(V3.Front, Math.Sin(t * 1.09 + 2) * 0.018 * a));
            }
            Camera.fieldOfView += (fov - kick * 2.6f - Camera.fieldOfView) * (dt > 0.2f ? 1 : Smooth(dt, 14));
        }

        /// <summary>这一帧要画的都定好了</summary>
        void Frame()
        {
            // 近景用全的模型；打球的时候，网那边的人和弱机器上的自己用省面数的，看不出差别
            var close = party != null || entry != null || reel.Playing || View == View.Locker;
            foe.Person.Lite = !close;
            me.Person.Lite = !close && !strong;
            signs.Fans = !Hall.Plain;
            signs.Shown = !Drilling && !Hall.Plain && (Camera.aspect < 0.9f || View == View.Watch);
            // 霓虹场馆的后墙是一圈窗：转播机位退到窗外面去了，窗框和夜景会挡住球场，离镜头近的这一截不画（画面里最近的地面在七米以外）
            Camera.nearClipPlane = Style.Pop && View == View.Behind && Camera.transform.position.z < -13 ? Lying(Camera) ? 6 : Camera.aspect < 0.9f ? 3 : 4.5f : 0.06f;
            Camera.ResetProjectionMatrix();
            if (Shift != default)
            {
                var p = Camera.projectionMatrix;
                p.m02 -= 2 * Shift.x;
                p.m12 -= 2 * Shift.y;
                Camera.projectionMatrix = p;
            }
            // 回放、大厅里没有球在打，人都是实的
            if (faded != Time.frameCount) ghost = veil = 0;
            Shader.SetGlobalFloat(GhostId, ghost);
            fx.Send();
            cut.Draw(Camera);
            Hall.Draw();
        }

        public void Dispose()
        {
            me.Person.Dispose();
            foe.Person.Dispose();
            skin.Dispose();
            cut.Dispose();
            booth.Dispose();
            kit?.Dispose();
            prize?.Dispose();
            Bench?.Dispose();
            fx.Dispose();
            fire?.Dispose();
            hits?.Dispose();
            signs.Dispose();
            gear.Dispose();
            text.Dispose();
            Hall.Dispose();
            UnityEngine.Object.DestroyImmediate(feather);
            UnityEngine.Object.DestroyImmediate(shuttle);
        }
    }
}
