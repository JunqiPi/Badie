using System;
using System.Collections.Generic;
using Badie.Rules;
using Badie.Scene;
using UnityEngine;
using UnityEngine.UIElements;
using Shot = Badie.Scene.Shot;
using static Badie.App.T;

namespace Badie.App
{
    /// <summary>
    /// 横屏整页的那几张：标题、对阵、赢了、成绩、升级、输了、挑球拍。
    /// 位置照 1920×886 的设计图写，左边的靠左、右边的靠右，大小跟着屏幕走
    /// </summary>
    public abstract class Act : Page
    {
        /// <summary>转了方向、换了屏幕：原样再排一次，不再演一遍</summary>
        public Func<Page> Again { get; protected set; }
        protected readonly VisualElement All = new() { pickingMode = PickingMode.Ignore };
        protected readonly float W, H, K;
        /// <summary>要不要演进来</summary>
        protected readonly bool Live;
        protected Act(App app, bool live) : base(app)
        {
            Live = live;
            (W, H) = (app.Size.x, app.Size.y);
            K = Mathf.Min(W / 1920, H / 886);
            var s = app.Safe;
            All.Pin(-Mathf.Max(14, s.xMin), -Mathf.Max(14, s.yMin)).Size(W, H);
            Add(All);
        }
        /// <summary>每帧叫一次</summary>
        public virtual void Step(float real) { }
        protected float Dense => App.Dense;
        /// <summary>设计图上的点 → 屏幕上的点</summary>
        protected Vector2 At(float x, float y) => new(x * W / 1920, y * H / 886);
        protected Vector2[] Corners(params float[] v)
        {
            var a = new Vector2[v.Length / 2];
            for (var i = 0; i < a.Length; i++) a[i] = At(v[i * 2], v[i * 2 + 1]);
            return a;
        }
        /// <summary>刘海那边多让一点</summary>
        float Inset(bool right) => Mathf.Max(0, (right ? W - App.Safe.xMax : App.Safe.xMin) + 6 - 125 * W / 1920);
        /// <summary>左上角放在 (x, y)，歪 turn 度</summary>
        protected E Put<E>(E e, float x, float y, float turn = 0) where E : VisualElement
        {
            var at = At(x, y);
            All.Add(e.Pin(at.x + (x is > 60 and < 700 ? Inset(false) : 0), at.y));
            return Lean(e, turn, 0);
        }
        /// <summary>右边离屏幕右边 x</summary>
        protected E Right<E>(E e, float x, float y, float turn = 0) where E : VisualElement
        {
            All.Add(e.Pin(null, y * H / 886, x * W / 1920 + (x > 60 ? Inset(true) : 0)));
            return Lean(e, turn, 100);
        }
        /// <summary>正中间在 (x, y)</summary>
        protected E Mid<E>(E e, float x, float y, float turn = 0) where E : VisualElement
        {
            var at = At(x, y);
            var hold = new VisualElement { pickingMode = PickingMode.Ignore }.Pin(at.x - W, at.y - H).Size(W * 2, H * 2).With(e);
            hold.style.alignItems = Align.Center;
            hold.style.justifyContent = Justify.Center;
            All.Add(hold);
            return Lean(e, turn, 50);
        }
        static E Lean<E>(E e, float turn, float x) where E : VisualElement
        {
            if (turn == 0) return e;
            e.style.transformOrigin = new TransformOrigin(Length.Percent(x), Length.Percent(50));
            e.style.rotate = new Rotate(turn);
            return e;
        }
        protected Label P(string text, float size, Color? tone = null) => Ui.Word(text, size * K, tone ?? Hue.Cream);
        protected Big Edged(string text, float size, Color? tone = null) => new(size * K, tone ?? Hue.Cream, 0.09f) { Text = text };
        protected VisualElement Wash(Color c)
        {
            var e = new VisualElement { pickingMode = PickingMode.Ignore }.Pin(0, 0, 0, 0);
            e.style.backgroundColor = c;
            All.Add(e);
            return e;
        }
        protected Paper Sheet(Color fill, Paper.Print print, int seed, params float[] corners)
        {
            var p = new Paper(Corners(corners), fill, K, print, 8, 9, 70, seed);
            All.Add(p);
            return p;
        }
        protected VisualElement Pic(string name, float w, float h)
        {
            var art = Resources.Load<Texture2D>("art/" + name);
            var e = new VisualElement { pickingMode = PickingMode.Ignore }.Size(w * K, h * K);
            e.style.backgroundImage = art;
            e.style.backgroundSize = new BackgroundSize(BackgroundSizeType.Contain);
            return e;
        }
        protected Photo Shoot(Shot shot, float w, float h) => new(App.Stage, shot, w * K, h * K, Dense);
        /// <summary>纸片从旁边滑进来</summary>
        protected void In(VisualElement e, float x, float y = 0, float wait = 0)
        {
            if (Live) e.Slide(x * K, y * K, 0.22f, wait);
        }
        protected Rip Slam(Rip r, float wait = 0)
        {
            if (!Live) return r;
            Ring(Sfx.Stamp, wait + 0.12f, 0.6f);
            return r.Slam(wait);
        }
        /// <summary>第 at 秒响一声。时刻就写在动画旁边：改了动画，声音跟着改</summary>
        protected void Ring(Sfx what, float at = 0, float loud = 1, float pitch = 1)
        {
            if (Live) this.After(at, () => App.Stage.Sound?.Play(what, loud, pitch));
        }
        /// <summary>重重的一下：第 at 秒整页一震，闪一下，手机也震</summary>
        protected void Blow(float at, float hard = 1)
        {
            if (!Live) return;
            this.After(at, () =>
            {
                Buzz.Point(hard > 0.7f);
                var flash = Wash(Hue.Cream);
                flash.Play(0.12f, u => flash.style.opacity = 0.55f * hard * (1 - u), flash.RemoveFromHierarchy);
                All.Play(0.3f, u =>
                {
                    var k = K * hard * (1 - u) * (1 - u);
                    All.style.translate = new Translate(Mathf.Cos(u * 41) * 13 * k, Mathf.Sin(u * 53) * 17 * k);
                });
            });
        }
        /// <summary>整页都能点</summary>
        protected void Whole(Action on, string name)
        {
            var s = new Slab(Color.clear, 0) { Shape = (_, _, _, _) => { } }.Press(on);
            // 自动测试按这个名字点
            var l = Ui.Word(name, 1, Color.clear);
            All.Add(s.With(l).Pin(0, 0, 0, 0));
        }
        protected static Slab Row(params VisualElement[] all)
        {
            var s = new Slab(Color.clear, 0) { Shape = (_, _, _, _) => { }, pickingMode = PickingMode.Ignore };
            s.style.justifyContent = Justify.FlexStart;
            return s.With(all);
        }
    }

    /// <summary>一打开：左边一个人杀过来，右边是名字。点一下就进</summary>
    public sealed class Title : Act
    {
        public Title(App app, bool live = true) : base(app, live)
        {
            Again = () => new Title(app, false);
            Wash(Hue.Pink);
            Sheet(Hue.Pink, Paper.Print.Dots, 5, -80, -80, 1100, -80, 900, 966, -80, 966);
            var girl = Put(Pic("key-smash", 646, 1010), 118, -20);
            var ink = Sheet(Hue.Ink, Paper.Print.Words, 6, 930, -60, 2000, -60, 2000, 946, 700, 946);
            girl.PlaceInFront(ink);
            var logo = Put(Pic("key-logo", 840, 406), 955, 170, -5);
            var go = Mid(new Rip(Say("Tap to start"), Rip.Fit(Say("Tap to start"), 68, 800) * K, Hue.OnInk, true), 1370, 742, -4);
            Whole(() => app.Sweep(app.Open, true), "Tap to start");
            if (live)
            {
                ink.Slide(700 * K, 0, 0.3f, 0.1f);
                girl.Slide(-620 * K, 160 * K, 0.34f, 0.18f);
                logo.Play(0.75f, u =>
                {
                    u = Mathf.Clamp01((u * 0.75f - 0.5f) / 0.25f);
                    var s = Mathf.LerpUnclamped(2.1f, 1, Ui.Out(u));
                    logo.style.scale = new Scale(new Vector2(s, s));
                    logo.style.opacity = u > 0 ? 1 : 0;
                });
                go.Slam(1);
                Ring(Sfx.Sweep, 0.05f, 0.7f);
                Ring(Sfx.Stamp, 0.72f, 1.4f);
                Blow(0.74f, 0.5f);
            }
            // 一亮一暗，等人点
            var from = App.Now;
            schedule.Execute(() =>
            {
                var t = App.Now - from;
                go.style.opacity = t < 1.9f ? 1 : 0.62f + 0.38f * Mathf.Cos((t - 1.9f) * 3.2f);
            }).Every(33);
        }
    }

    /// <summary>对阵：两个人走出来，中间一个 VS</summary>
    public sealed class Faceoff : Act
    {
        float left = 2.9f;
        public Faceoff(App app, Bout bout, string mine, string theirs, bool live = true) : base(app, live)
        {
            Again = () => new Faceoff(app, bout, mine, theirs, false) { left = left };
            Wash(Hue.Ink);
            Sheet(Hue.Ink, Paper.Print.Words, 3, -300, -300, 2300, -300, 2300, 1200, -300, 1200);
            var foe = Shoot(new Shot { Mine = false, Far = 3.2f, Look = 0.64f, High = 0.52f, Turn = 12 }, 860, 886);
            Put(foe, 1060, 0);
            var pink = Sheet(Hue.Pink, Paper.Print.Dots, 33, -80, -80, 1130, -80, 800, 966, -80, 966);
            var me = Shoot(new Shot { Far = 3.2f, Look = 0.64f, High = 0.52f, Turn = -12 }, 860, 886);
            All.Add(me.Pin(At(70, 0).x, 0));
            var vs = Mid(new Rip("VS", 230 * K, Hue.Versus, false, 9), 965, 400, -9);
            var name = Bout.MyName(Save.Outfit);
            var a = Put(new Rip(name, Rip.Fit(name, 112, 640) * K, null, false, 4), 118, 640, -5);
            var a2 = Put(Edged(mine, 46), 134, 782, -5);
            var foes = Bout.NameOf(bout.Rival.Name);
            var b = Right(new Rip(foes, Rip.Fit(foes, 120, 640) * K, Hue.OnInk, false, 8), 118, 640, -5);
            var b2 = Right(Edged(theirs, 46), 134, 782, -5);
            Whole(() => Step(99), "Skip");
            if (!live) return;
            pink.Slide(-900 * K, 0, 0.24f, 0.08f);
            me.Toss(-700 * K, 60 * K, 0.18f);
            foe.Toss(700 * K, 60 * K, 0.34f);
            vs.Slam(0.62f, 0.09f, 0.17f);
            // 两边各来一阵风，字砸下来那一下撞上
            Ring(Sfx.Versus, 0.44f);
            Blow(0.86f, 0.8f);
            a.Slam(0.5f);
            b.Slam(0.72f);
            a2.Slide(-60 * K, 0, 0.2f, 0.75f);
            b2.Slide(60 * K, 0, 0.2f, 0.95f);
        }
        /// <summary>每帧叫一次：走完了就开打</summary>
        public override void Step(float real)
        {
            if (left <= 0 || (left -= real) > 0) return;
            App.Skip();
        }
    }

    /// <summary>刚打完那一下：赢了自己占一大片，对手在角上垂着头。输了反过来冷下来。点一下就过</summary>
    public sealed class Splash : Act
    {
        float left = 3.6f;
        readonly Action next;
        public Splash(App app, Bout bout, Action next, bool live = true) : base(app, live)
        {
            this.next = next;
            Again = () => new Splash(app, bout, next, false) { left = left };
            var won = bout.Won;
            var (a, b) = (bout.Match.Score(1), bout.Match.Score(-1));
            var champion = bout.Cup != null && CupRules.Place(bout.Cup) == 1;
            Wash(new Color(Hue.Night.r, Hue.Night.g, Hue.Night.b, 0.6f));
            var big = Sheet(won ? Hue.Pink : Tone.Of("#3c4a94"), Paper.Print.Dots, 41, -80, -80, 1310, -80, 1040, 966, -80, 966);
            var corner = Sheet(Hue.Ink, Paper.Print.None, 42, 1370, 420, 2000, 330, 2000, 966, 1180, 966);
            // 谁输谁冷
            var foe = Shoot(new Shot { Mine = !won, Far = 4.4f, Look = 0.46f, High = 0.5f, Cold = 1 }, 520, 450);
            Put(foe, 1400, 420);
            var me = Shoot(new Shot { Mine = won, Far = 4.1f, Look = 0.5f, High = 0.42f }, 900, 886);
            All.Add(me.Pin(At(430, 0).x, 0));
            var says = champion ? Say("Champion") : won ? Say("You win") : Say("{name} wins", ("name", Bout.NameOf(bout.Rival.Name)));
            var word = Put(new Rip(says, Rip.Fit(says, 236, 620) * K, won ? null : Hue.Icy, false, 6), 100, 130, -9);
            var score = Right(Row(new Flap(a, won ? Hue.Yellow : Hue.Blue, 150 * K, 176 * K, K), new Flap(b, Hue.Cream, 150 * K, 176 * K, K).Gap(26 * K)), 130, 70, -3);
            var name = Right(Edged(Bout.NameOf(bout.Rival.Name), 54), 130, 290, -3);
            Whole(() => Step(99), "Continue");
            if (!live) return;
            big.Slide(-1300 * K, 0, 0.24f, 0.12f);
            corner.Slide(700 * K, 200 * K, 0.22f, 0.45f);
            foe.Toss(500 * K, 100 * K, 0.55f);
            me.Toss(-600 * K, 200 * K, 0.22f, 0.3f);
            word.Slam(0.5f, 0.11f, 0.17f);
            // 最后一个字落下，正好是和弦砸下来的那一下
            var land = 0.5f + (word.Count - 1) * 0.11f + 0.15f;
            Ring(won ? Sfx.Win : Sfx.Lose, won ? Mathf.Max(0.1f, land - 0.5f) : 0.4f);
            if (won) Blow(land, 1);
            Ring(Sfx.Rip, 0.1f, 0.8f);
            score.Slide(0, -260 * K, 0.24f, 0.36f);
            name.Slide(200 * K, 0, 0.2f, 0.6f);
        }
        public override void Step(float real)
        {
            if (left <= 0 || (left -= real) > 0) return;
            next();
        }
    }

    /// <summary>赢了以后：杀得多快、挣了多少、离下一级多远，一个大按钮接着打下一个</summary>
    public sealed class Result : Act
    {
        public Result(App app, Bout bout, bool live = true) : base(app, live)
        {
            Again = () => new Result(app, bout, false);
            // 庆祝的曲子会一直循环，这一页是定格的照片了：收掉它，换成绩单的曲子
            if (live) app.Stage.Sound?.Hush();
            var (foe, p) = (bout.Rival, Save.Progress);
            Wash(Hue.Ink);
            Sheet(Hue.Ink, Paper.Print.Words, 3, -300, -300, 2300, -300, 2300, 1200, -300, 1200);
            var pink = Sheet(Hue.Pink, Paper.Print.Dots, 52, -80, -80, 860, -80, 640, 966, -80, 966);
            var best = app.Stage.Best;
            // 有最快那一杀的定格就用它
            var me = best is { Done: true } ? new Photo(best, 780 * K, 886 * K) : Shoot(new Shot { Far = 4.2f, Look = 0.5f, High = 0.42f }, 780, 886);
            All.Add(me.Pin(At(8, 0).x, 0));

            var smash = bout.Smash > 0;
            var n = smash ? bout.Smash : bout.Rally;
            var unit = smash ? Say("{n} km/h").Replace("{n}", "").Trim() : Say("{n} shot|{n} shots", ("n", n)).Replace(n.ToString(), "").Trim();
            var label = smash ? Say("Smash") : Say("Longest rally");
            var number = new Rip(n.ToString(), 168 * K, Hue.Mixed, false, 5);
            var lead = P(label, Mathf.Min(54, 200 / Ui.Width(label)));
            var row1 = Put(Row(lead.Gap(0, 60 * K, 22 * K), number, P(unit, 44).Gap(22 * K, 70 * K)), 930, 62, -4);
            if (smash ? bout.NewSmash : bout.NewRally) Slam(Right(new Rip(Say("New record"), Rip.Fit(Say("New record"), 46, 330) * K, Hue.Gold, true), 128, 52, 6), 1.1f);

            var plus = Edged("+" + bout.Earned, 92, Hue.Yellow);
            var total = P(Count(Save.Points), 46);
            var row2 = Put(Row(Flair.Coin(88 * K), plus.Gap(22 * K), total.Gap(22 * K, 14 * K)), 950, 330, -3);

            // 等级条
            var (from, to) = (bout.From, bout.To);
            var (was, now) = (Levels.Of(from), Levels.Of(to));
            var rose = now > was;
            var shown = live ? Levels.Part(from) : Levels.Part(to);
            var meter = Flair.Meter(430 * K, 48 * K, K, () => shown, Hue.Pink);
            var low = Edged(Say("Level {n}", ("n", live ? was : now)), 52);
            var high = (live ? was : now) >= 9 ? null : Edged(Say("Level {n}", ("n", (live ? was : now) + 1)), 52, Hue.Yellow);
            var row3 = Put(Row(low, meter.Gap(24 * K, 0, 24 * K), high), 940, 494, -3);

            var last = foe.Level >= ProgressRules.Last;
            var next = last ? foe : RosterRules.Opponents[Math.Max(Math.Min(foe.Level + 1, ProgressRules.Last), Math.Min(p.Open, foe.Level + 2)) - 1];
            var says = last ? Say("Play again") : Say("Next: {name}", ("name", Bout.NameOf(next.Name)));
            var go = Right(Flair.Press(says, 660 * K, 150 * K, 72 * K, K, () =>
            {
                app.Rival = next;
                app.Sweep(app.Play, true);
            }), 125, 676, -4);
            Up = () =>
            {
                app.Rival = next;
                app.Sweep(() => app.Go(new Home(app)));
            };
            var small = Ui.Row(last ? null : Flair.Link(Say("Play again"), 42 * K, () => app.Sweep(app.Play, true)), Flair.Link(Say("Lobby"), 42 * K, Up));
            var links = Right(small, 820, 736, -4);
            // 今天的任务做到哪了：三个小格子，点了过去
            var quests = Put(Dailies.Mark(K, () => app.Sweep(() => app.Go(new Quests(app)))), 948, 606, -3);
            quests.Slide(live ? 700 * K : 0, 0, 0.22f, live ? 0.42f : 0);
            if (Save.Guest) Right(Flair.Link(Say("Sign in to save your points"), Ui.Fit(Say("Sign in to save your points"), 32 * K, 660 * K), () => Account.Ask(app, () => { }), Hue.Yellow), 125, 590, -3);

            if (!live) return;
            pink.Slide(-700 * K, 0, 0.22f, 0.05f);
            me.Slide(-600 * K, 120 * K, 0.28f, 0.12f);
            row1.Slide(700 * K, 0, 0.22f, 0.15f);
            row2.Slide(700 * K, 0, 0.22f, 0.24f);
            row3.Slide(700 * K, 0, 0.22f, 0.33f);
            go.Slide(700 * K, 0, 0.24f, 0.45f);
            links.Slide(0, 200 * K, 0.22f, 0.55f);
            number.Slam(0.4f, 0.09f);
            for (var i = 0; i < number.Count; i++) Ring(Sfx.Stamp, 0.52f + i * 0.09f, 0.45f, 1 + i * 0.06f);
            Ring(Sfx.Sweep, 0.08f, 0.6f);
            var (rung, step) = (false, 0);
            plus.Play(1.3f, u =>
            {
                var t = Mathf.Clamp01((u * 1.3f - 0.6f) / 0.7f);
                if (!rung && t > 0)
                {
                    rung = true;
                    app.Stage.Sound?.Play(Sfx.Claim);
                }
                var got = Mathf.RoundToInt(bout.Earned * Ui.Out(t));
                plus.Text = "+" + got;
                total.text = Count(Save.Points - bout.Earned + got);
            });
            meter.Play(rose ? 2.05f : 2.2f, u =>
            {
                var t = Mathf.Clamp01((u * 2.1f - 1.3f) / 0.7f);
                shown = Mathf.Lerp(Levels.Part(from), rose ? 1 : Levels.Part(to), Ui.Out(t));
                meter.MarkDirtyRepaint();
                // 条一边涨一边响，越来越高；没涨就不响
                if (t <= 0 || from == to || step >= 7 || t < step / 7f) return;
                app.Stage.Sound?.Play(Sfx.Count, 1 + step * 0.12f, Mathf.Pow(2, step * 2 / 12f));
                step++;
            }, () =>
            {
                if (from != to && panel != null) app.Stage.Sound?.Play(Sfx.Full);
                // 条涨满了：停一口气再升级，看完回到这一页
                if (rose && panel != null) this.After(0.45f, () => app.Sweep(() => app.Go(new Rise(app, was, now, () => app.Sweep(() => app.Go(Again(), false)))), true));
            });
        }
    }

    /// <summary>
    /// 升级。旧徽章先攒劲，压到最扁的那一帧换成新的，同一刻响、震、闪，停一下，碎纸才飞出去；字一个个跟着旋律砸，最后一个落在和弦上。
    /// 几个时刻和 Tools/music/sfx.py 里的 Level 是对着写的
    /// </summary>
    public sealed class Rise : Act
    {
        const float Hit = 0.45f, Freeze = 0.09f, Land = 1.4f, Stay = 3.7f;
        float t, spin;
        bool gone;
        readonly Action next;
        readonly Sketch rays, burst;
        readonly VisualElement old, badge;
        struct Bit { public Vector2 At, Go; public float Turn, Roll, Size, From; public Color Tone; public int Sides; }
        readonly List<Bit> bits = new();
        public Rise(App app, int was, int now, Action next, bool live = true) : base(app, live)
        {
            this.next = next;
            t = live ? 0 : 9;
            Again = () => new Rise(app, was, now, next, false) { left = Mathf.Max(0.3f, left) };
            Wash(Hue.Pink);
            var c = At(960, 400);
            All.Add((rays = new Sketch(W, H, p =>
            {
                var far = W + H;
                for (var i = 0; i < 14; i++)
                {
                    var a = (i / 14f + spin) * Mathf.PI * 2;
                    var b = a + Mathf.PI / 14;
                    p.BeginPath();
                    p.MoveTo(c);
                    p.LineTo(c + new Vector2(Mathf.Cos(a), Mathf.Sin(a)) * far);
                    p.LineTo(c + new Vector2(Mathf.Cos(b), Mathf.Sin(b)) * far);
                    p.ClosePath();
                    p.fillColor = Hue.Ink;
                    p.Fill();
                }
                // 攒劲的时候四周暗下来
                if (t >= Hit) return;
                p.BeginPath();
                p.MoveTo(new Vector2(0, 0));
                p.LineTo(new Vector2(W, 0));
                p.LineTo(new Vector2(W, H));
                p.LineTo(new Vector2(0, H));
                p.ClosePath();
                p.fillColor = new Color(Hue.Night.r, Hue.Night.g, Hue.Night.b, 0.75f * Mathf.Clamp01(t / Hit));
                p.Fill();
            })).Pin(0, 0));
            All.Add((burst = new Sketch(W, H, p => Fly(p, c))).Pin(0, 0));
            old = Mid(Flair.Badge(was, 400 * K, Tone.Of("#8d8798"), K), 960, 390, -5);
            badge = Mid(Flair.Badge(now, 440 * K, Hue.Yellow, K), 960, 380, -5);
            old.style.opacity = live ? 1 : 0;
            badge.style.opacity = live ? 0 : 1;
            var text = Say("Level up: {n}", ("n", now));
            var word = Mid(new Rip(text, Rip.Fit(text, 116, 1300) * K, Hue.OnPink, false, 6), 960, 752, -4);
            Whole(Done, "Continue");
            if (!live) return;
            Ring(Sfx.Level);
            Blow(Hit, 1);
            Blow(Land, 0.5f);
            const float fall = 0.15f;
            word.Slam(0.95f, (Land - fall - 0.95f) / Mathf.Max(1, word.Count - 1), fall);
            // 碎纸：砸下来那一下从徽章后面炸开，和弦那一下从上面落
            var luck = new System.Random(now * 7 + 1);
            float R(float a, float b) => a + (float)luck.NextDouble() * (b - a);
            var tones = new[] { Hue.Yellow, Hue.Cream, Hue.Ink, Hue.Yellow, Hue.Cream, Tone.Of("#2ad6ff") };
            for (var i = 0; i < 84; i++)
            {
                var up = i < 52;
                var way = R(0, Mathf.PI * 2);
                bits.Add(new Bit
                {
                    At = up ? c + new Vector2(Mathf.Cos(way), Mathf.Sin(way)) * 150 * K : new Vector2(R(0, W), R(-260, -20) * K),
                    Go = up ? new Vector2(Mathf.Cos(way), Mathf.Sin(way) - 0.25f) * R(700, 2300) * K : new Vector2(R(-90, 90), R(260, 620)) * K,
                    Turn = R(0, 360), Roll = R(-720, 720), Size = R(up ? 16 : 14, up ? 46 : 30) * K, From = up ? Hit : Land, Tone = tones[i % tones.Length], Sides = i % 3 == 0 ? 3 : 4,
                });
            }
        }
        float left = Stay;
        void Done()
        {
            if (gone) return;
            gone = true;
            next();
        }
        /// <summary>一圈带尖角的波往外撑，还有碎纸</summary>
        void Fly(Painter2D p, Vector2 c)
        {
            var u = (t - Hit) / 0.42f;
            if (u is > 0 and < 1)
            {
                var r = Mathf.Lerp(210, 1500, Ui.Out(u)) * K;
                foreach (var (tone, wide, by) in new[] { (Hue.Cream, 120f, 1f), (Hue.Yellow, 60f, 0.93f) })
                {
                    p.BeginPath();
                    for (var i = 0; i < 40; i++)
                    {
                        var a = i / 40f * Mathf.PI * 2;
                        var at = c + new Vector2(Mathf.Cos(a), Mathf.Sin(a)) * r * by * (i % 2 == 0 ? 1.08f : 0.94f);
                        if (i == 0) p.MoveTo(at);
                        else p.LineTo(at);
                    }
                    p.ClosePath();
                    p.strokeColor = tone;
                    p.lineWidth = Mathf.Max(0.1f, wide * (1 - u) * (1 - u) * K);
                    p.Stroke();
                }
            }
            foreach (var b in bits)
            {
                var s = t - b.From - (b.From == Hit ? Freeze : 0);
                if (t < b.From || s > 2.6f) continue;
                s = Mathf.Max(0, s);
                // 纸片：一开始冲得很快，很快被风拖慢，再飘下来
                var drag = (1 - Mathf.Exp(-3.4f * s)) / 3.4f;
                var at = b.At + (b.From == Hit ? b.Go * drag + new Vector2(0, 300 * K * s * s) : b.Go * s + new Vector2(Mathf.Sin(s * 5 + b.Turn) * 26 * K, 0));
                if (at.y > H + 60 * K) continue;
                var (turn, thin) = ((b.Turn + b.Roll * s) * Mathf.Deg2Rad, 0.35f + 0.65f * Mathf.Abs(Mathf.Cos(s * 7 + b.Turn)));
                Vector2 x = new Vector2(Mathf.Cos(turn), Mathf.Sin(turn)) * b.Size, y = new Vector2(-Mathf.Sin(turn), Mathf.Cos(turn)) * b.Size * thin * 0.7f;
                p.BeginPath();
                p.MoveTo(at - x - y);
                p.LineTo(at + x - y);
                p.LineTo(b.Sides == 3 ? at + y : at + x + y);
                if (b.Sides == 4) p.LineTo(at - x + y);
                p.ClosePath();
                p.fillColor = b.Tone;
                p.Fill();
            }
        }
        public override void Step(float real)
        {
            // 攒劲时条纹倒着收，砸下来以后猛转一下再慢下来
            var was = t;
            t += real;
            spin += real * (t < Hit ? -0.10f : 0.018f + (t > Hit + Freeze ? 0.55f * Mathf.Exp(-(t - Hit - Freeze) * 4.5f) : 0));
            rays.MarkDirtyRepaint();
            if (Live && was < 5) burst.MarkDirtyRepaint();
            if (Live && was < Hit + 1.2f)
            {
                if (t < Hit)
                {
                    // 越抖越厉害，最后 0.07 秒压扁
                    var u = t / Hit;
                    var flat = Mathf.Clamp01((t - Hit + 0.07f) / 0.07f);
                    old.style.scale = new Scale(new Vector2((1 - 0.13f * u) * (1 + 0.42f * flat), (1 - 0.13f * u) * (1 - 0.55f * flat)));
                    old.style.translate = new Translate(Mathf.Sin(t * 95) * 13 * K * u * u, Mathf.Cos(t * 117) * 8 * K * u * u);
                }
                else
                {
                    old.style.opacity = 0;
                    badge.style.opacity = 1;
                    var s = Mathf.Max(0, t - Hit - Freeze);
                    var ring = Mathf.Exp(-7.5f * s);
                    badge.style.scale = new Scale(s <= 0 ? new Vector2(1.36f, 1.3f) : new Vector2(1 + 0.36f * ring * Mathf.Cos(21 * s), 1 + 0.3f * ring * Mathf.Cos(21 * s + 0.5f)));
                }
            }
            if ((left -= real) <= 0) Done();
        }
    }

    /// <summary>输了：差几分、哪里丢的分最多，最大的按钮是再来一次</summary>
    public sealed class Lost : Act
    {
        public Lost(App app, Bout bout, bool live = true) : base(app, live)
        {
            Again = () => new Lost(app, bout, false);
            var (a, b) = (bout.Match.Score(1), bout.Match.Score(-1));
            var foe = Bout.NameOf(bout.Rival.Name);
            Wash(Tone.Of("#3c4a94"));
            Sheet(Tone.Of("#3c4a94"), Paper.Print.Dots, 5, -300, -300, 1300, -300, 1300, 1200, -300, 1200);
            var ink = Sheet(Hue.Ink, Paper.Print.Words, 74, 1030, -60, 2000, -60, 2000, 946, 820, 946);
            var me = Shoot(new Shot { Far = 4.2f, Look = 0.48f, High = 0.45f, Cold = 1 }, 760, 886);
            All.Add(me.Pin(At(300, 0).x, 0));
            // 差得少才写差几分
            var close = b - a <= 3;
            var says = close ? Say("{n} point short|{n} points short", ("n", b - a)) : Say("{name} wins", ("name", foe));
            if (close && T.Language is "zh-Hans" or "zh-Hant") says = says.Replace((b - a).ToString(), b - a == 1 ? "一" : b - a == 2 ? "两" : "三").Replace(" ", "");
            // 字短的语言分两行砸，更大
            var half = says.Length == 4 && says[0] > 0x2e80 ? 2 : says.Length;
            var one = Put(new Rip(says[..half], Rip.Fit(says[..half], 158, half < says.Length ? 460 : 620) * K, Hue.Icy, false, 6), 112, 80, -7);
            var two = half < says.Length ? Put(new Rip(says[half..], 158 * K, Hue.Icy, false, 9), 104, 270, -6) : null;

            var rows = new List<VisualElement>
            {
                Put(Row(new Flap(a, Hue.Blue, 118 * K, 136 * K, K), new Flap(b, Hue.Cream, 118 * K, 136 * K, K).Gap(24 * K), P(foe, 48).Gap(34 * K)), 1110, 66, -3),
            };
            var rally = Say("{n} shot|{n} shots", ("n", bout.Rally));
            var label = Say("Longest rally");
            rows.Add(Put(Row(P(label, Mathf.Min(46, 330 / Ui.Width(label))), new Rip(rally, 78 * K, Hue.White, true).Gap(22 * K)), 1070, 286, -3));
            if (!bout.First) rows.Add(Put(Row(Flair.Coin(72 * K), Edged("+" + bout.Earned, 72, Hue.Yellow).Gap(22 * K)), 1050, 424, -3));
            if (!bout.First && bout.Leak is { } leak)
            {
                var why = Say(leak.Say, ("n", leak.Count));
                var fix = Say(WordsRules.DrillName[(int)leak.Fix]);
                var button = Flair.Link(new Rip(fix, Rip.Fit(fix, 54, 300) * K, Hue.Gold, true), () => app.Sweep(() =>
                {
                    app.Last = (leak.Fix, app.Last.Level);
                    app.Train();
                }));
                rows.Add(Put(Row(P(why, Mathf.Min(40, 440 / Ui.Width(why))), button.Gap(10 * K)), 1030, 540, -3));
            }
            var again = Say("Try again");
            var go = Right(Flair.Press(again, 600 * K, 150 * K, 86 * K, K, () => app.Sweep(bout.First ? app.First : app.Play, true)), 125, 682, -4);
            Up = () => app.Sweep(() => app.Go(new Home(app)));
            var home = bout.First ? null : Right(Flair.Link(Say("Lobby"), 44 * K, Up), 770, 742, -4);
            if (!live) return;
            me.Toss(-500 * K, 120 * K, 0.15f, 0.3f);
            ink.Slide(900 * K, 0, 0.24f, 0.08f);
            one.Slam(0.4f, 0.09f);
            two?.Slam(0.62f, 0.09f);
            if (bout.First) Ring(Sfx.Lose, 0.4f);
            Ring(Sfx.Rip, 0.08f, 0.7f);
            for (var i = 0; i < rows.Count; i++) rows[i].Slide(700 * K, 0, 0.22f, 0.3f + i * 0.08f);
            go.Slide(700 * K, 0, 0.24f, 0.62f);
            home?.Slide(0, 200 * K, 0.22f, 0.7f);
        }
    }

    /// <summary>赢下第一球：三把拍子里挑一把带走</summary>
    public sealed class Gift : Act
    {
        static readonly string[] ids = { "even", "hammer", "feather" };
        public Gift(App app, int pick = 1, bool live = true) : base(app, live)
        {
            Again = () => new Gift(app, pick, false);
            Wash(new Color(Hue.Night.r, Hue.Night.g, Hue.Night.b, 0.55f));
            var pink = Sheet(Hue.Pink, Paper.Print.Dots, 12, -80, -80, 900, -80, 720, 966, -80, 966);
            var ink = Sheet(Hue.Ink, Paper.Print.Words, 13, 1120, -60, 2000, -60, 2000, 946, 900, 946);
            var me = Shoot(new Shot { Far = 4.2f, Look = 0.5f, High = 0.42f }, 820, 886);
            All.Add(me.Pin(At(300, 0).x, 0));
            var win = Put(new Rip(Say("You win"), Rip.Fit(Say("You win"), 156, 420) * K, null, false, 6), 100, 76, -8);
            var title = Put(new Rip(Say("Pick one"), Rip.Fit(Say("Pick one"), 82, 620) * K, Hue.OnInk, false, 5), 1130, 64, -4);
            var cards = new VisualElement[3];
            for (var i = 0; i < 3; i++)
            {
                var (to, on) = (i, i == pick);
                var (w, h) = (226 * K, (on ? 420 : 372) * K);
                var name = Say(KitRules.RacketOf(ids[i]).Name);
                var card = new Slab(Color.clear, 0) { Shape = (p, _, _, _) => Card(p, w, h, on) }.Size(w, h).Press(() => app.Go(new Gift(app, to, false), false));
                card.Add(Flair.Racket(ids[i], (on ? 330 : 290) * K, 14).Pin(50 * K, -34 * K));
                var under = Ui.Word(name, Ui.Fit(name, 52 * K, 200 * K), Hue.Ink).Pin(0, null, 0, 20 * K);
                under.style.unityTextAlign = TextAnchor.MiddleCenter;
                card.Add(under);
                cards[i] = Put(card, 1078 + i * 246, on ? 208 : 246, new[] { -5, 2, 5 }[i]);
            }
            cards[pick].BringToFront();
            var go = Right(Flair.Press(Say("Take it"), 540 * K, 134 * K, 68 * K, K, () =>
            {
                var id = ids[pick];
                if (KitRules.RacketOf(id).Price > 0) Save.Owned.Add("racket:" + id);
                (Save.Outfit.Racket, Save.Starter) = (id, id);
                Save.Keep();
                Sync.Gift();
                app.Sweep(() => app.Go(new Home(app)));
            }), 125, 706, -4);
            if (!live) return;
            pink.Slide(-900 * K, 0, 0.24f, 0.08f);
            ink.Slide(900 * K, 0, 0.24f, 0.7f);
            me.Toss(-600 * K, 160 * K, 0.18f, 0.3f);
            win.Slam(0.45f, 0.11f, 0.17f);
            title.Slam(0.9f);
            for (var i = 0; i < 3; i++) cards[i].Slide(0, 900 * K, 0.28f, 0.95f + i * 0.08f);
            go.Slide(700 * K, 0, 0.24f, 1.25f);
        }
        void Card(Painter2D p, float w, float h, bool on)
        {
            void Box(float by, Color c)
            {
                Paper.Path(p, new[] { new Vector2(-by, -by), new Vector2(w + by, -by), new Vector2(w + by, h + by), new Vector2(-by, h + by) });
                p.fillColor = c;
                p.Fill();
            }
            if (on)
            {
                Box(8 * K, Hue.Cream);
                Box(0, Hue.Ink);
            }
            Box(on ? -8 * K : 0, on ? Hue.Yellow : Hue.Cream);
        }
    }

    /// <summary>第一球的时候挂在画面上面：赛末点、十比十。不挡球场</summary>
    public sealed class Decider : Act
    {
        public Decider(App app, Bout bout) : base(app, true)
        {
            var (a, b) = (bout.Match.Score(1), bout.Match.Score(-1));
            var text = Say("Match point");
            var strip = Sheet(Hue.Ink, Paper.Print.None, 4, -60, 40, 470, 22, 430, 168, -60, 178);
            var word = Put(new Rip(text, Rip.Fit(text, 78, 330) * K, Hue.OnInk, false, 4), 118, 56, -3);
            var row = Mid(Row(Edged(Bout.MyName(Save.Outfit), 42), new Flap(a, Hue.Yellow, 96 * K, 108 * K, K).Gap(26 * K), new Flap(b, Hue.Cream, 96 * K, 108 * K, K).Gap(22 * K, 0, 26 * K), Edged(Bout.NameOf(bout.Rival.Name), 42)), 960, 88, -2);
            strip.Slide(-520 * K, 0, 0.24f, 0.4f);
            word.Slam(0.7f, 0.1f);
            Ring(Sfx.Point, 0.6f);
            row.Slide(0, -220 * K, 0.24f, 0.5f);
        }
    }

    /// <summary>等级：100 分一级，九级到顶。和数据库里的 game_level、game_climb 一样算</summary>
    public static class Levels
    {
        public static int Of(int rating) => Mathf.Clamp(1 + rating / 100, 1, 9);
        public static float Part(int rating) => Of(rating) >= 9 ? 1 : rating % 100 / 100f;
        /// <summary>赢了电脑对手涨多少：不比自己低级的才涨，最多打到五级，再往上靠排位</summary>
        public static int After(int rating, int level, int target) => rating < 400 && level >= Of(rating) ? Mathf.Min(400, rating + (target == 5 ? 12 : target == 11 ? 25 : 40)) : rating;
        /// <summary>赢下第一球就给大半级：下一场赢了正好升</summary>
        public const int First = 75;
    }
}

