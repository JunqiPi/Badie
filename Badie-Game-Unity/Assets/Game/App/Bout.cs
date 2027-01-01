using System;
using System.Collections.Generic;
using Badie.Rules;
using Badie.Scene;
using UnityEngine;
using static Badie.App.T;

namespace Badie.App
{
    /// <summary>打一场：手上的动作交给规则，场上发生的事变成字、震动，第一场顺便教。对应网页版 CourtGame.tsx 里打球的那一半</summary>
    public sealed class Bout
    {
        /// <summary>对手大概值多少总评，算点数用</summary>
        static readonly int[] rivalOverall = { 42, 49, 56, 63, 70, 75, 81, 85, 89, 91, 91, 93, 94, 94, 96 };
        static readonly HashSet<string> translated = new() { "You", "Li", "Cheng" };
        public static string NameOf(string name) => translated.Contains(name) ? Say(name) : name;
        public static string MyName(Outfit o) => o.Player == "you" ? Say("You") : NameOf(RosterRules.PlayerOf(o.Player).Name);

        public readonly Match Match;
        /// <summary>新手关：正在学就有，平常是 null</summary>
        public readonly Course Course;
        /// <summary>训练：正在练就有</summary>
        public readonly Practice Practice;
        readonly Action<Bout> trained;
        float ended;
        int marks;
        public readonly Rival Rival;
        readonly Stage stage;
        readonly Hud hud;
        /// <summary>刚得完分，还没重新发球。测试用</summary>
        public bool Between => Match.Phase == Phase.Dead;
        readonly Save save;
        /// <summary>打完了：谁赢、挣了多少</summary>
        readonly Action<Bout> over;

        // 这一场的最好成绩
        /// <summary>这一场是锦标赛的哪一次报名，打完了是打完以后的对阵图；null = 不是锦标赛</summary>
        public Run Cup { get; private set; }
        /// <summary>联机、和克隆体打的一场；null = 平常的</summary>
        public readonly Versus Versus;
        /// <summary>对面是真人：不能暂停，不能放慢</summary>
        public bool Live => Versus is { Live: true };
        /// <summary>名次的奖金</summary>
        public int Purse { get; private set; }
        public int Smash, Rally, Earned;
        public bool NewSmash, NewRally;
        /// <summary>杀球、网前拿了几分；打完以后每日任务照这份数</summary>
        int smashes, nets;
        public MatchStats Stats => new()
        {
            Won = Won, Mine = Match.Score(1), Theirs = Match.Score(-1), Target = Match.Target, Smashes = smashes, Nets = nets, Rally = Rally,
            Online = Versus is { Way: Way.Casual or Way.Ranked },
        };
        /// <summary>第一次打开打的那一分</summary>
        public readonly bool First;
        /// <summary>第一球喂高球的那一位。平常是 null</summary>
        public readonly Opener Opener;
        /// <summary>等级分：打之前、打之后</summary>
        public int From { get; private set; }
        public int To { get; private set; }

        /// <summary>丢的分按怎么丢的数：输了告诉他最该练哪样</summary>
        readonly Dictionary<Reason, int> lost = new();
        static readonly (string Say, DrillId Fix, Reason[] Why)[] leaks =
        {
            ("Lost to smashes: {n}", DrillId.Block, new[] { Reason.Smash, Reason.JumpSmash, Reason.Body }),
            ("Lost at the net: {n}", DrillId.Net, new[] { Reason.Drop, Reason.Kill, Reason.Landing }),
            ("Into the net: {n}", DrillId.Net, new[] { Reason.IntoNet }),
            ("Out: {n}", DrillId.Drop, new[] { Reason.Out, Reason.ShortClear }),
            ("Missed shots: {n}", DrillId.Rally, new[] { Reason.Whiff }),
            ("Out of position: {n}", DrillId.Corners, new[] { Reason.LongRun, Reason.WrongFoot, Reason.Stretched, Reason.Fooled, Reason.Winner, Reason.Cut }),
            ("Out of stamina: {n}", DrillId.Rally, new[] { Reason.Tired, Reason.Spent }),
        };
        /// <summary>丢分最多的那一样，至少两分才算</summary>
        public (string Say, int Count, DrillId Fix)? Leak
        {
            get
            {
                (string, int, DrillId)? worst = null;
                var most = 1;
                foreach (var (say, fix, why) in leaks)
                {
                    var n = 0;
                    foreach (var w in why) n += lost.TryGetValue(w, out var x) ? x : 0;
                    if (n > most) (most, worst) = (n, (say, n, fix));
                }
                return worst;
            }
        }
        public bool Won => Match.Score(1) > Match.Score(-1);

        readonly HashSet<Intent> learned = new();
        readonly Dictionary<Intent, int> tries = new() { [Intent.Deep] = 0, [Intent.Attack] = 0, [Intent.Soft] = 0 };
        Intent lesson;
        Stroke lessonStroke;
        string tip = "";
        bool recap, recapMine;
        string recapText = "";
        /// <summary>选的落点。松开了也留着，打出这一拍才收回</summary>
        Dir dir;
        bool held;
        public bool Paused { get; private set; }
        /// <summary>从暂停回来：先慢后快，来得及把手放好</summary>
        double ramp = 1;
        int wiped;
        bool rerun;
        string fooledLine;
        float fooledIn;
        Vec eyeOn;

        public Bout(Rival rival, Stage stage, Hud hud, Save save, Action<Bout> over, uint? seed = null, bool lesson = false, Run cup = null, Versus versus = null, bool first = false)
        {
            (Cup, Versus, First) = (cup, versus, first);
            (Rival, this.stage, this.hud, this.save, this.over) = (rival, stage, hud, save, over);
            var o = save.Outfit;
            var skill = RosterRules.HumanSkill(versus?.Mine(save) ?? RosterRules.RatingsOf(o, save.Trained), o.Player, StringRules.BedOf(o));
            leaps = RatingsRules.CanLeap(skill);
            Match = new Match(lesson ? Course.Teacher(rival) : first ? ProgressRules.Ease(rival, 4) : cup != null || versus != null ? rival : ProgressRules.Ease(rival, save.Progress.Losses), new Badie.Rules.Options
            {
                Target = first ? 21 : versus?.Target ?? cup?.Target ?? save.Target, Online = Live, First = versus?.First ?? true, Hand = RosterRules.PlayerOf(o.Player).Hand,
                Human = lesson || first ? Course.Pupil(skill) : skill,
                Random = seed is { } s ? new Seeded(s).Next : null,
            });
            if (lesson) Match.Coach = Course = new Course(Match);
            // 第一球是 29 平：照规则谁拿下这一分谁赢，对方发球
            if (first)
            {
                Match.Restore(29, 29, -1);
                Match.Coach = Opener = new Opener(Match);
            }
            // 断线回来的：接着刚才的比分
            if (versus?.Now is { } going) Match.Restore(going.Me, going.Foe, going.Mine ? 1 : -1);
            if (save.Taught || lesson || Live) learned.UnionWith(new[] { Intent.Deep, Intent.Attack, Intent.Soft });
            var shown = rival.Copy();
            shown.Look = RosterRules.Apart(rival.Look, RosterRules.LookOf(o));
            stage.Speed = 1;
            stage.Shift = default;
            stage.OnEvent = On;
            stage.OnCut = OnCut;
            stage.Sound?.Strings(StringRules.PitchOf(o.String, o.Tension), StringRules.PitchOf(rival.String, rival.Tension));
            Shown = shown;
            hud.Fresh();
            hud.Names(MyName(o), NameOf(rival.Name));
            hud.Score(Match.Score(1), Match.Score(-1), Match.Server);
        }
        /// <summary>对方断开又回来了：从说好的比分接着打。球还在飞就断了的，这一分归没走的人，不然快输的时候关一下就能重打</summary>
        public Going Back(bool fresh)
        {
            var m = Match;
            var mine = fresh && m.Phase == Phase.Rally;
            m.Restore(m.Score(1) + (mine ? 1 : 0), m.Score(-1), mine ? 1 : m.Server);
            (recap, wiped) = (false, -1);
            hud.Score(m.Score(1), m.Score(-1), m.Server);
            hud.Call(Say("{name} is back", ("name", NameOf(Rival.Name))), "", Tone.Lime, false);
            return new Going { Me = m.Score(1), Foe = m.Score(-1), Mine = m.Server == 1 };
        }
        /// <summary>训练：对面是教练，不算分</summary>
        public Bout(Rival coach, Stage stage, Hud hud, Save save, Outfit o, DrillId id, int level, Action<Bout> trained, uint? seed = null)
        {
            (Rival, Shown, this.stage, this.hud, this.save, this.trained) = (coach, coach, stage, hud, save, trained);
            var skill = DrillRules.Trainee(RosterRules.HumanSkill(RosterRules.RatingsOf(o, save.Trained), "you", StringRules.BedOf(o)), id);
            leaps = RatingsRules.CanLeap(skill);
            Func<double> luck = seed is { } s ? new Seeded(s).Next : null;
            Match = new Match(coach, new Badie.Rules.Options { Target = 99, Hand = RosterRules.PlayerOf("you").Hand, Human = skill, Random = luck });
            Match.Train(Practice = new Practice(Match, id, level, luck));
            learned.UnionWith(new[] { Intent.Deep, Intent.Attack, Intent.Soft });
            stage.Speed = 1;
            stage.Shift = default;
            stage.OnEvent = On;
            stage.OnCut = OnCut;
            stage.Sound?.Strings(StringRules.PitchOf(o.String, o.Tension), StringRules.PitchOf(coach.String, coach.Tension));
            hud.Fresh();
        }
        /// <summary>画在场上的对手：和自己撞色时换了件衣服</summary>
        public readonly Rival Shown;

        /// <summary>自己的人练到能跳杀了</summary>
        readonly bool leaps;
        /// <summary>手机上现在怎么选落点。新手关里两种都要试，选过了才照选的来</summary>
        Steer Steering => Course is { Picked: false } ? Rules.Steer.Both : save.Steer;

        /// <summary>打完谁跳哪一段</summary>
        public string Cheer(bool mine) => mine ? save.Outfit.Win : Rival.Win ?? KitRules.Cheers[Rival.Level % KitRules.Cheers.Length].Id;

        // ———— 场上发生了什么

        /// <summary>自己这一场怎么打的：报给服务器，别人会碰到照这个打的克隆体</summary>
        public readonly HabitLog Log = new();
        /// <summary>有人差一分就赢：音乐推上去</summary>
        public bool Edge;
        void On(GameEvent e)
        {
            var m = Match;
            if (Course == null && Practice == null) Log.Add(e);
            if (Course != null)
            {
                var went = Course.Take(e);
                if (went == Took.Good) stage.Sound?.Tick(true);
                if (went == Took.Again) hud.Nudge();
                if (e.Kind == EventKind.Point)
                {
                    hud.Quiet();
                    // 没有比分，照样要切一下镜头再发球
                    wiped = -1;
                }
                if (e.Kind is not (EventKind.Hit or EventKind.Swing or EventKind.Tape)) return;
            }
            if (Practice != null)
            {
                if (Practice.Take(e) is { } r)
                {
                    marks = Practice.Marks.Count;
                    if (r.Good)
                    {
                        stage.Scored(r.At);
                        stage.Sound?.Chime(Practice.Streak);
                        Buzz.Point(true);
                        if (Practice.Streak > 2 && r.At != null) hud.Call("×" + Practice.Streak, "", Tone.Lime, Practice.Streak % 5 == 0);
                    }
                    else
                    {
                        stage.Sound?.Tick();
                        hud.Call(Say(WordsRules.FaultLine(r.Fault)), "", Tone.Peach, false);
                        return;
                    }
                }
                if (e.Kind == EventKind.Point) wiped = -1;
                if (e.Kind is not (EventKind.Hit or EventKind.Swing or EventKind.Tape)) return;
            }
            switch (e.Kind)
            {
                case EventKind.Serve:
                    recap = false;
                    var played = m.Score(1) + m.Score(-1);
                    var at = -1;
                    for (var i = save.Tips; i < WordsRules.Tips.Length && at < 0; i++) if (i is not (2 or 3) || RatingsRules.CanLeap(m.Me.Skill)) at = i;
                    var more = save.Hints && save.Taught && at >= 0 && played % 2 == 1;
                    tip = !more ? "" : at == 0 && save.Steer == Rules.Steer.Slide ? WordsRules.SlideTip : WordsRules.Tips[at].Second;
                    if (more)
                    {
                        save.Tips = at + 1;
                        save.Keep();
                    }
                    break;
                case EventKind.Hit when e.Side == -1:
                    tip = "";
                    Buzz.Foe(e.Shot.Stroke);
                    break;
                case EventKind.Hit:
                    Mine(e);
                    break;
                case EventKind.Tape when e.Cord:
                    Call(Say("Net cord"), "", e.Side == 1 ? Tone.Lime : Tone.Peach, e.Side == 1);
                    break;
                case EventKind.Bet when !m.Me.Dive:
                    Call(e.Right ? Say("Good read") : Say("Wrong way"), "", e.Right ? Tone.Lime : Tone.Peach, false);
                    break;
                case EventKind.Swing when e.Side == 1 && e.Why != Miss.None:
                    Call(e.Why == Miss.Early ? Say("Too early") : Say("Too late"), "", Tone.Peach, e.Why == Miss.Late);
                    break;
                case EventKind.Point:
                    hud.Score(m.Score(1), m.Score(-1), m.Server);
                    hud.Quiet();
                    lesson = Intent.None;
                    Rally = Math.Max(Rally, e.Shots.Count);
                    if (e.Side == 1 && e.Reason is Reason.Smash or Reason.JumpSmash or Reason.Body) smashes++;
                    if (e.Side == 1 && e.Reason is Reason.Drop or Reason.Kill) nets++;
                    if (e.Side == -1) lost[e.Reason] = lost.TryGetValue(e.Reason, out var had) ? had + 1 : 1;
                    (recap, recapMine, recapText) = (save.Hints, e.Side == 1, WordsRules.Because(e.Reason));
                    if (!recapMine && m.Me.Contact == null && e.Shots.Count >= 2 && e.Shots[^1].Side == -1
                        && e.Shots[^2].Stroke == Stroke.JumpSmash
                        && PhysicsRules.Inside(e.Shots[^1].To, 1, 0))
                        (recap, recapText) = (true, "Not enough speed");
                    Buzz.Point(recapMine);
                    stage.Sound?.Play(Sfx.Flap, recapMine ? 1 : 0.7f, recapMine ? 1.12f : 0.9f);
                    var edge = Practice == null && m.MatchPoint != 0;
                    if (edge && !Edge) stage.Sound?.Play(Sfx.Point);
                    Edge = edge;
                    if (Math.Max(m.Score(1), m.Score(-1)) >= m.Target - 2) stage.Overture(Cheer(Won));
                    break;
                case EventKind.Over:
                    Finish(e.Side == 1);
                    break;
            }
        }

        /// <summary>打完一拍蹦出来的字。设置里能关；训练和教学里一直有</summary>
        void Call(string text, string more, Color tone, bool big)
        {
            if (save.Feedback || Practice != null || Course != null) hud.Call(text, more, tone, big);
        }

        void Mine(in GameEvent e)
        {
            var m = Match;
            var stroke = e.Shot.Stroke;
            var heavy = stroke is Stroke.Smash or Stroke.JumpSmash or Stroke.Kill;
            var name = Say(WordsRules.StrokeName(stroke));
            var speed = Say("{n} km/h", ("n", e.Kmh));
            var perfect = e.Quality > 0.9;
            var off = e.Off is { } x && Math.Abs(x) > 0.1 ? x < 0 ? Say("Too early") : Say("Too late") : "";
            if (stroke is Stroke.Smash or Stroke.JumpSmash) Smash = Math.Max(Smash, e.Kmh);
            var times = m.Streak > 1 ? "×" + m.Streak : "";
            // 停顿、换方向，对方真的跑错了：大字下面带一句，没有大字就晚一点单独说
            var fooled = e.Held && m.Foe.Fooled ? Say("Deception") : "";
            var clean = heavy && perfect && !e.Dive && !e.Late;
            var big = e.Cut || clean;
            if (hud.Cutting && hud.CutMine)
            {
                // 边上的特写已经写着打法了，只把时速补上去，不再出大字
                if (heavy) hud.CutSpeed(speed);
            }
            else if (e.Cut) Call(Say("Intercepted"), speed, Tone.Coral, true);
            else if (clean)
            {
                var what = stroke == Stroke.JumpSmash ? Say("Perfect jump smash") : stroke == Stroke.Kill ? Say("Perfect net kill") : Say("Perfect smash");
                var tail = fooled != "" ? fooled : times;
                Call(speed, tail == "" ? what : what + " " + tail, Tone.Coral, true);
            }
            else if (e.Hard > 0.7 && e.Clean != Clean.Rough) Call(Say("Great save"), e.Dive ? Say("Dive") : times, Tone.Lime, true);
            else if (e.Dive) Call(Say("Dive"), off != "" ? off : name, off != "" ? Tone.Peach : Tone.Lime, false);
            else if (off != "") Call(name + " · " + off, "", Tone.Peach, false);
            else if (e.Late) Call(name, speed, Tone.Peach, false);
            else if (perfect) Call(name + " · " + Say("Perfect"), times, Tone.Lime, false);
            else Call(heavy ? name + " · " + speed : name, "", Tone.White, false);
            Buzz.Mine(stroke, e.Quality, e.Kmh);
            if (fooled != "" && !big) (fooledLine, fooledIn) = (fooled, 0.42f);
        }

        void OnCut(Cut c)
        {
            hud.Quiet();
            hud.Cut(c.Kind == CutKind.Save ? Say("Great save") : Say(WordsRules.StrokeName(c.Stroke)), c.Mine ? MyName(save.Outfit) : NameOf(Rival.Name), c.Kmh > 0 ? Say("{n} km/h", ("n", c.Kmh)) : "", c.Mine, c.Shape, c.Long);
        }

        void Finish(bool won)
        {
            var m = Match;
            if (First)
            {
                // 第一球不算一场。只学了杀球的，下一场接着教另外两种
                if (won) (save.Drilled, save.Taught, save.Rating) = (true, learned.Count >= 3, Math.Max(save.Rating, Levels.First));
                save.Keep();
                recap = false;
                over(this);
                return;
            }
            var (mine, theirs) = (m.Score(1), m.Score(-1));
            From = App.One.Rating;
            To = won && Versus == null ? Levels.After(From, Rival.Level, m.Target) : From;
            save.Rating = To;
            var p = save.Progress;
            // 用比对手强很多的球员打，点数少
            var edge = Live || Rival.Clone ? 0 : (Versus != null ? CloneRules.Even : RatingsRules.Overall(RosterRules.RatingsOf(save.Outfit, save.Trained))) - rivalOverall[Rival.Level - 1];
            Earned = KitRules.Earned(mine, won, Rival.Level, m.Target, edge);
            // 第一场什么都是纪录，不算
            (NewSmash, NewRally) = (p.Smash > 0 && Smash > p.Smash, p.Rally > 0 && Rally > p.Rally);
            // 联机、和克隆体打的不动对手的进度和连胜
            var next = Versus != null ? p : ProgressRules.Finished(won ? ProgressRules.Won(p, Rival.Level, mine, theirs) : p, won, DateTime.Now);
            (next.Smash, next.Rally) = (Math.Max(p.Smash, Smash), Math.Max(p.Rally, Rally));
            save.Progress = next;
            save.Taught = true;
            save.Points += Earned;
            Dailies.Played(Stats);
            if (Cup != null)
            {
                Cup = CupRules.Played(Cup, mine, theirs);
                save.Put(Cup);
                CupRules.Shelve(save.Trophies, Cup);
                save.Points += Purse = CupRules.PurseOf(CupRules.CupOf(Cup.Cup), CupRules.Place(Cup), m.Target);
            }
            save.Keep();
            recap = false;
            over(this);
        }

        // ———— 手上

        /// <summary>这一拍打到哪：小球场上选了就听它的，没选就看滑得往哪边斜，都没有就往对方空着的那边偏一点</summary>
        (double aim, Spot? target, double flat, double deep) At(Intent intent, double slant = 0)
        {
            var m = Match;
            var empty = m.Phase == Phase.Ready ? 0 : m.Foe.Body.R > 0.25 ? 0.6 : m.Foe.Body.R < -0.25 ? -0.6 : 0;
            // 选了“按小球场”的人，滑歪了不算数
            var side = dir.X != 0 ? dir.X : Math.Abs(slant) > 0.15 && Steering != Rules.Steer.Pad ? slant : empty;
            Spot? target = m.Choices is { } c && m.Phase == Phase.Rally ? StrokesRules.SpotOf(c.Of(intent), side, dir.Y) : null;
            return (side, target, dir.Y > 0 ? 0 : dir.Y < 0 ? 0.85 : 0.45, dir.Y);
        }

        /// <summary>现在滑一下是挪站位，不是打球</summary>
        public bool Standing => Match.Phase == Phase.Rally && Match.Hitter == 1;

        public void Swing(Intent intent, double slant = 0, double ago = 0)
        {
            var m = Match;
            if (Paused || Practice is { Done: true }) return;
            if (stage.Replaying)
            {
                stage.SkipReplay();
                return;
            }
            if (m.Phase == Phase.Dead)
            {
                m.Skip();
                return;
            }
            if (Course != null)
            {
                if (Course.Step is Step.Pick or Step.End) return;
                if (Course.Waits)
                {
                    hud.Nudge();
                    return;
                }
                Course.Swung(dir.X != 0 ? dir.X : Math.Abs(slant) > 0.15 ? slant : 0, dir.X != 0 || dir.Y != 0);
            }
            var (aim, target, flat, deep) = At(intent, slant);
            if (!m.Press(intent, aim, false, stage.Speed == 1 ? ago : 0, target, flat, deep)) return;
            // 小球场上选的落点用掉了；拇指还按着就接着用
            if (dir.X != 0 || dir.Y != 0)
            {
                if (!held) dir = default;
                if (save.Aimed < 3)
                {
                    save.Aimed++;
                    save.Keep();
                }
            }
            if (m.Phase != Phase.Rally || learned.Count >= 3) return;
            // 按的不是提示的那种也算数，那一种下次再提示，最多两次
            if (lesson != Intent.None && ++tries[lesson] >= 2) learned.Add(lesson);
            learned.Add(intent);
            lesson = Intent.None;
        }
        public void Stand(Dir to)
        {
            // 刚打完那一下手还在滑，不算
            if (Paused || Match.Since <= 0.24) return;
            Match.Place(InputRules.StandAt(to));
            Course?.Moved(to);
        }
        public void Hold()
        {
            if (Paused || !Match.CanPause || (Course != null && Course.Step != Step.Hold)) return;
            if (!Match.Pause(At(Intent.Deep).aim)) return;
            Call(Say("Hold"), "", Tone.White, false);
            Buzz.Tick(0.4f);
        }
        public void Leap()
        {
            var m = Match;
            if (Paused || stage.Replaying || learned.Count < 3 || (Course != null && Course.Step != Step.Jump)) return;
            if (m.Jump())
            {
                Call(Say("Jump"), "", Tone.Peach, false);
                Buzz.Tick(0.6f);
            }
            else if (m.Phase == Phase.Rally && m.Hitter == -1 && m.Me.Body.Legs <= 0.3 && m.Me.Contact is { } c && c.P.Y > 2.05) Call(Say("Low stamina"), "", Tone.Peach, false);
        }
        /// <summary>u、v：按在小球场的哪儿，左上角是 0,0</summary>
        public void Aim(double u, double v)
        {
            var was = dir;
            held = true;
            dir = InputRules.PadAim(u, v);
            if (Math.Round(was.X) != Math.Round(dir.X) || Math.Round(was.Y) != Math.Round(dir.Y)) Buzz.Tick(0.3f);
        }
        public void Lift() => held = false;
        /// <summary>键盘选落点（在电脑上试的时候用）</summary>
        public void Steer(Dir d) => dir = d;

        public void Pause(bool on)
        {
            Paused = on;
            if (!on) ramp = 0.15;
        }

        // ———— 每帧

        /// <summary>在画面走这一帧之前叫：定这一帧走多快</summary>
        public void Pace(float real)
        {
            var m = Match;
            if (Paused)
            {
                stage.Speed = 0;
                return;
            }
            if (m.Phase == Phase.Dead && !m.Done && m.Wait < (Style.Pop ? 0.25 : 0.3) && wiped != m.Score(1) + m.Score(-1))
            {
                wiped = m.Score(1) + m.Score(-1);
                hud.Wipe();
            }
            if (Course != null)
            {
                ramp = Math.Min(1, ramp + real * 1.2);
                stage.Speed = Math.Min(Course.Speed(), ramp);
                return;
            }
            if (learned.Count < 3 && m.Phase == Phase.Rally && m.Me.Contact is { } c && m.Due is { } due && due < 0.5)
            {
                if (lesson == Intent.None)
                {
                    foreach (var l in c.P.Y > 2 ? new[] { Intent.Attack, Intent.Soft, Intent.Deep } : new[] { Intent.Deep, Intent.Soft, Intent.Attack })
                        if (lesson == Intent.None && !learned.Contains(l)) lesson = l;
                    lessonStroke = m.Choices!.Value.Of(lesson);
                }
                // 越靠近击球点越慢，到了就停住等你
                stage.Speed = due < 0.06 ? 0 : Math.Max(0.14, (due - 0.06) / 0.44);
                m.Patient = stage.Speed == 0;
                return;
            }
            m.Patient = false;
            ramp = Math.Min(1, ramp + real * 1.2);
            stage.Speed = ramp;
        }

        Stroke shownStroke;
        Step shownStep;
        void Drill(bool live)
        {
            var c = Course;
            Intent? way = c.Step switch { Step.Deep => Intent.Deep, Step.Soft => Intent.Soft, Step.Attack => Intent.Attack, _ => null };
            if (way is { } i)
            {
                // 还没轮到自己打的时候，先写这个名字
                if (Match.Choices is { } s) shownStroke = s.Of(i);
                else if (shownStep != c.Step) shownStroke = i == Intent.Deep ? Stroke.Clear : i == Intent.Attack ? Stroke.Smash : Stroke.Drop;
                shownStep = c.Step;
            }
            var d = new Drill { Step = c.Step, Move = c.Move, At = c.At, Total = c.Steps.Count, Got = c.Got, Need = c.Need, Stroke = shownStroke, Held = Match.Me.Held, Leaps = leaps };
            // 选一种、学完了：等画面停住再出来
            if (c.Step is not (Step.Pick or Step.End)) hud.Drill(d);
            else if (live && stage.Speed == 0)
            {
                if (c.Step == Step.Pick) hud.Pick(d, Choose);
                else hud.Learned(d, NameOf(Rival.Name), () => App.One.Drilled(true), App.One.Learn);
            }
            else if (live) hud.Nothing();
        }
        /// <summary>训练：刚开始那几个说一遍怎么打；十个都有结果了，停一下再出成绩卡</summary>
        void Practising(float real)
        {
            hud.Marks(Practice);
            if (marks < 2) hud.Workout(Practice.Id);
            else hud.Nothing();
            if (!Practice.Done || Paused || ended < 0 || (ended += real) < 0.9f) return;
            ended = -1;
            trained(this);
        }
        void Choose(Steer way)
        {
            save.Steer = way;
            save.Keep();
            Course.Next();
        }

        /// <summary>画完这一帧之后叫：落点、贴在场上的字、体力、底下那句话</summary>
        public void Guide(float real, bool entering, Func<Vector3, Vector2> toPanel)
        {
            var m = Match;
            hud.Legs(m.Me.Body, m.Foe.Body, real);
            var live = !Paused && !stage.Replaying && !entering && Practice is not { Done: true };
            var serve = m.Phase == Phase.Ready && m.Server == 1;
            var chosen = dir.X != 0 || dir.Y != 0;
            var aiming = live && chosen && (serve || m.Phase == Phase.Rally);
            // 圈有多大，球就真的会散多大：控球好、有力气的时候很小，累了就大到线外面去
            var loose = StrokesRules.Circle(m.Me.Body, m.Me.Skill.Spread, dir.Y < 0);
            // 颜色和体力条一样：条黄了圈也黄，条红了圈也红
            var tint = Tone.Of(BodyRules.Vigour(m.Me.Body.Legs));
            if (aiming)
            {
                var spot = serve ? StrokesRules.ServeSpot(m.Me.Home.R < 0 ? -1 : 1, dir.Y >= 0, dir.X, dir.Y) : new Spot(-dir.X * (Badie.Rules.Court.HalfSingles - StrokesRules.Edge), dir.Y > 0 ? 6 : dir.Y < 0 ? 1.5 : 4);
                stage.Target.Set(World.Of(BodyRules.ToWorld(-1, spot)), Badie.Scene.Paint.Of(BodyRules.Vigour(m.Me.Body.Legs)), Mathf.Max(0.26f, (float)loose + 0.03f) / 0.633f);
                if (m.Choices != null && m.Phase == Phase.Rally) m.Show(Intent.Attack, dir.X);
            }
            else stage.Target.Set(null);

            // 时机圈旁边：这一拍难在哪
            var word = !live || !stage.RingOn || m.Me.Contact is not { } c ? "" : c.Cut ? Say("Intercept") : m.Me.Dive ? Say("Dive") : m.Me.Fooled ? Say("Wrong way") : m.Me.Hard > 0.66 ? Say("Hard to reach") : "";
            hud.Ring(word, word == "" ? default : toPanel(World.Of(m.ShuttleP)) - new Vector2(0, 52));
            var wish = live && m.Phase == Phase.Rally && m.Hitter == 1 ? m.Me.Wish : null;
            if (wish is { } w) hud.Stand(w.D < 2.75 ? Say("Rush net") : w.D > 4.4 ? Say("Drop back") : w.R > 0.3 ? Say("Right") : w.R < -0.3 ? Say("Left") : Say("Middle"), toPanel(World.Of(BodyRules.ToWorld(1, w))) + new Vector2(0, 26));
            else hud.Stand("", default);
            var skilled = learned.Count > 2;
            var lane = Practice?.Lit();
            if (Practice != null) stage.Lane = lane;
            hud.CanLeap(live && skilled && (Course == null || Course.Step == Step.Jump) && m.CanJump);
            hud.Court(live && skilled && m.Phase != Phase.Over && Steering != Rules.Steer.Slide && (Course == null || Course.Step == Step.Spot), save.Aimed < 3 && Course == null, dir, new Vector2((float)(0.5 - m.Foe.Body.R / Badie.Rules.Court.HalfSingles * 0.42), (float)(0.94 - m.Foe.Body.D / Badie.Rules.Court.HalfLength * 0.87)), lane, (float)loose, tint);

            if (stage.Replaying != rerun)
            {
                rerun = stage.Replaying;
                hud.Rerun(rerun);
                // 看过回放，那句话不再出来第二次
                if (!rerun) recap = false;
            }
            if (fooledLine != null && (fooledIn -= real) <= 0)
            {
                if (m.Phase == Phase.Rally) Call(fooledLine, "", Tone.Lime, false);
                fooledLine = null;
            }
            if (rerun || entering || Paused) hud.Nothing();
            else if (Course != null) Drill(live);
            else if (Practice != null) Practising(real);
            else if (lesson != Intent.None) hud.Teach(lesson, lessonStroke);
            else if (recap) hud.Recap(recapMine, Say(recapText));
            else if (tip != "") hud.Hint(Say(tip));
            else if (serve && m.Wait <= 0 && m.Serving == null) hud.Serving(!save.Hints);
            else hud.Nothing();
        }
    }
}
