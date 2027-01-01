using System;
using Badie.Rules;
using Badie.Scene;
using UnityEngine;
using UnityEngine.UIElements;
using static Badie.App.T;

namespace Badie.App
{
    /// <summary>打球时画面上的东西：比分、大字、小球场、起跳、底下的一句话。规则都不在这里</summary>
    public sealed class Hud : VisualElement
    {
        sealed class Line
        {
            public Slab Row, Plate;
            public VisualElement Dot, Tank, Slow, Quick;
            public Label Name, Score;
            public int Shown = -1;
            public float Legs = 1, Late = 1, Full = 1;
        }
        readonly Line mine, theirs;
        readonly VisualElement board = Ui.Column(), calls = new(), note = new(), cutText = new(), plate = new(), wipe = new();
        readonly Slab ring, stand, rerun, skip;
        /// <summary>新手关：进度条占比分的位置，“跳过”在菜单旁边</summary>
        readonly DrillBar course = new();
        public readonly Slab Leave;
        /// <summary>训练：进度条占比分的位置</summary>
        readonly WorkoutBar workout = new();
        /// <summary>小球场上亮着的那一块</summary>
        readonly VisualElement lane = new() { pickingMode = PickingMode.Ignore };
        Zone? lit;
        DrillCard card;
        public readonly VisualElement Pad = new();
        public readonly VisualElement Leap = new();
        public readonly Slab Menu;
        readonly VisualElement aim = new(), foe = new();
        /// <summary>小球场上的落点圈：半径多少、什么颜色</summary>
        float wide = 7;
        Color blot;
        readonly Slab teachPad;
        /// <summary>除了大字，别的都在安全区里面</summary>
        readonly VisualElement inside = new();
        bool lying;
        Vector2 size;

        public Hud(Action menu, Action onSkip, Action leave)
        {
            pickingMode = PickingMode.Ignore;
            this.Pin(0, 0, 0, 0);
            foreach (var e in new[] { calls, note, cutText, plate, wipe, inside, aim, foe }) e.pickingMode = PickingMode.Ignore;

            // 转场：柠檬色斜着扫过去
            wipe.Pin(0, 0, 0, 0);
            wipe.generateVisualContent += PaintWipe;
            wipe.Show(false);
            cutText.Show(false);
            Add(cutText);
            Add(calls);
            Add(inside);

            mine = Row(true);
            theirs = Row(false);
            board.With(mine.Row, theirs.Row).Pin(0, 0);
            theirs.Row.Gap(top: 3);
            inside.Add(board);
            Menu = new Slab(Tone.White, 2, 3).Size(50, 44).With(new Sketch(18, 18, p =>
            {
                p.fillColor = Tone.Ink;
                foreach (var x in new[] { 2f, 11f })
                {
                    Box(p, new Rect(x, 1, 5, 16), 1.5f);
                    p.Fill();
                }
            })).Press(menu);
            inside.Add(Menu.Pin(right: 4, top: 0));
            inside.Add(course.Pin(0, 0));
            inside.Add(workout.Pin(0, 0));
            workout.Show(false);
            Leave = new Slab(Tone.White, 2, 3).Size(null, 44).Pad(18, 0).With(Ui.Word("", 16)).Press(leave);
            inside.Add(Leave.Pin(right: 58, top: 0));
            course.Show(false);
            Leave.Show(false);

            Pad.pickingMode = Leap.pickingMode = PickingMode.Ignore;
            Pad.generateVisualContent += PaintPad;
            foe.Size(15, 15);
            aim.Size(100, 100);
            foe.generateVisualContent += c => Dot(c.painter2D, 7.5f, Tone.White);
            aim.generateVisualContent += c => Blot(c.painter2D);
            lane.style.backgroundColor = Tone.Lime;
            lane.style.borderTopWidth = lane.style.borderBottomWidth = lane.style.borderLeftWidth = lane.style.borderRightWidth = 2;
            lane.style.borderTopColor = lane.style.borderBottomColor = lane.style.borderLeftColor = lane.style.borderRightColor = Tone.Ink;
            Round(lane, 5);
            lane.Show(false);
            Pad.With(lane, foe.Pin(0, 0), aim.Pin(0, 0));
            teachPad = new Slab(Tone.Lime).Pad(14, 6).With(Ui.Word("", 15));
            Pad.Add(teachPad.Pin(0));
            inside.Add(Pad);

            Leap.generateVisualContent += PaintLeap;
            Leap.style.alignItems = Align.Center;
            Leap.style.justifyContent = Justify.Center;
            inside.Add(Leap);

            ring = Tag(Tone.Coral);
            stand = Tag(Tone.Butter);
            note.style.alignItems = Align.Center;
            inside.Add(note);
            rerun = new Slab(Tone.Lime).Pad(18, 6).With(Ui.Word("", 17));
            inside.Add(rerun.Pin(4, bottom: 4));
            rerun.Show(false);

            Add(wipe);
            Add(plate);
            skip = new Slab(Tone.White, 2, 3).Pad(20, 9).With(Ui.Word("", 16)).Press(onSkip);
            inside.Add(skip.Pin(right: 4, top: 0));
            Words();
        }

        /// <summary>换了语言</summary>
        public void Words()
        {
            ((Label)teachPad[0]).text = Say("Tap to aim");
            ((Label)rerun[0]).text = Say("Replay");
            ((Label)skip[0]).text = ((Label)Leave[0]).text = Say("Skip");
            Leap.Clear();
            Leap.Add(Ui.Word(Say("Jump"), 17));
        }

        public void Resize(Vector2 size, Rect safe, bool lying)
        {
            (this.size, this.lying) = (size, lying);
            const float edge = 14;
            inside.Pin(Mathf.Max(edge, safe.xMin), Mathf.Max(edge, safe.yMin), Mathf.Max(edge, size.x - safe.xMax), Mathf.Max(edge, size.y - safe.yMax));
            var (w, h) = lying ? (100f, 118f) : (112f, 134f);
            Pad.Size(w, h).Pin(0, bottom: 6);
            teachPad.Pin(w + 12, bottom: h / 2 - 16);
            var j = lying ? 84f : 92f;
            Leap.Size(j, j).Pin(right: 6, bottom: 18);
            Seat();
            calls.Pin(0, size.y * CallsAt, 0);
            calls.style.alignItems = Align.Center;
        }

        /// <summary>底下那句话放哪。横着拿的新手关：卡片靠左，别挡着人；小球场在左边的时候就去右边</summary>
        void Seat(Step? step = null)
        {
            var h = lying ? 118f : 134f;
            var pad = step is null or Step.Spot or Step.Jump;
            if (!lying) note.Pin(0, right: 0, bottom: pad ? h + 26 : 22);
            else if (step is null or Step.Pick or Step.End) note.Pin(120, right: 110, bottom: 4);
            else note.Pin(step == Step.Spot ? 120 : 0, right: step == Step.Jump ? 110 : 0, bottom: 4);
            note.style.alignItems = usual = !lying || step is null or Step.Pick or Step.End ? Align.Center : step == Step.Spot ? Align.FlexEnd : Align.FlexStart;
        }

        // ———— 训练

        public void Training(Practice p)
        {
            board.Show(false);
            workout.Begin(p);
            workout.Show(true);
            Seat();
        }
        public void Marks(Practice p) => workout.Set(p);
        /// <summary>成绩卡出来了：只留进度条</summary>
        public void Trained()
        {
            Nothing();
            Menu.Show(false);
        }
        /// <summary>这一项怎么打</summary>
        public void Workout(DrillId id) => Note("workout " + id, () =>
        {
            Move? move = id switch { DrillId.Smash => Move.Down, DrillId.Net or DrillId.Block => Move.Tap, DrillId.Rally => Move.Up, DrillId.Hold => Move.Hold, DrillId.Leap => Move.Jump, _ => null };
            var line = Ui.Text(Say(WordsRules.DrillLine[(int)id]), 18, null, true);
            line.style.maxWidth = lying ? 300 : Mathf.Min(262, size.x - 150);
            return new Slab(Tone.Cream, 2, 5).Pad(20, 10).With(move is { } m ? new Motion(m, 56).Gap(right: 13) : new Plan(id, 62).Gap(right: 14), line);
        });

        // ———— 新手关

        public void Teaching(bool on)
        {
            board.Show(!on);
            course.Show(on);
            Leave.Show(on);
            Seat();
        }
        public void Drill(in Drill d)
        {
            course.Set(d);
            var now = d;
            if (d.Move == Move.Serve)
            {
                Seat(d.Step);
                Serving();
                return;
            }
            Note($"drill {d.Step} {d.Move} {d.Stroke} {d.Held}", () =>
            {
                Seat(now.Step);
                card = new DrillCard(now, lying ? 210 : Mathf.Min(262, size.x - 190));
                return Mascot.Beside(card, "calm", 150);
            });
            card?.Got(d.Got);
        }
        public void Nudge() => card?.Nudge();
        public void Pick(in Drill d, Action<Steer> on)
        {
            course.Set(d);
            Note("pick", () =>
            {
                Seat(Step.Pick);
                return Mascot.Beside(Steers.Pick(lying ? 440 : Mathf.Min(380, size.x - 30), on), "calm", 210);
            });
        }
        public void Learned(in Drill d, string name, Action play, Action again)
        {
            course.Set(d);
            Leave.Show(false);
            Note("learned", () =>
            {
                Seat(Step.End);
                return Mascot.Beside(Steers.End(lying ? 420 : Mathf.Min(380, size.x - 30), name, play, again), "happy", 230);
            });
        }

        // ———— 比分

        Line Row(bool me)
        {
            var l = new Line { Row = new Slab(Tone.Ink, 0) { Left = false }, Plate = new Slab(me ? Tone.Lime : Tone.Coral, 0), Dot = new VisualElement(), Name = Ui.Word("", 16, Tone.Cream), Score = Ui.Word("0", 28) };
            l.Row.Size(me ? 204 : 196, 48).style.justifyContent = Justify.FlexStart;
            l.Plate.Size(60, 48).With(l.Score);
            l.Dot.Size(8, 8).Gap(10, 0, 8);
            l.Dot.generateVisualContent += c => Dot(c.painter2D, 4, Tone.Lime, 0);
            var bar = new VisualElement().Size(null, 8).Gap(top: 4);
            Round(bar, 4);
            bar.style.overflow = Overflow.Hidden;
            bar.style.backgroundColor = new Color(1, 1, 1, 0.07f);
            l.Tank = Fill(new Color(1, 1, 1, 0.3f));
            l.Slow = Fill(Color.white);
            l.Quick = Fill(Tone.Of(BodyRules.Vigour(1)));
            bar.With(l.Tank, l.Slow, l.Quick);
            var legs = Ui.Row(new Icon("bolt", 12, new Color(1, 1, 1, 0.8f)).Gap(right: 4), bar.Grow());
            l.Row.With(l.Dot, Ui.Column(l.Name, legs).Grow(), l.Plate);
            l.Name.style.overflow = Overflow.Hidden;
            l.Name.style.textOverflow = TextOverflow.Ellipsis;
            return l;
        }
        static VisualElement Fill(Color c)
        {
            var e = new VisualElement { pickingMode = PickingMode.Ignore }.Pin(0, 0, null, 0);
            e.style.width = Length.Percent(100);
            e.style.backgroundColor = c;
            Round(e, 4);
            return e;
        }
        static void Round(VisualElement e, float r) => e.style.borderTopLeftRadius = e.style.borderTopRightRadius = e.style.borderBottomLeftRadius = e.style.borderBottomRightRadius = r;

        public void Names(string me, string foe)
        {
            mine.Name.text = me;
            theirs.Name.text = foe;
        }

        public void Score(int me, int foe, int server)
        {
            foreach (var (l, n, serves) in new[] { (mine, me, server == 1), (theirs, foe, server == -1) })
            {
                l.Dot.style.opacity = serves ? 1 : 0;
                if (l.Shown == n) continue;
                var first = l.Shown < 0;
                l.Shown = n;
                l.Score.text = n.ToString();
                if (!first && n > 0) l.Score.Pop(2f, 0.34f);
            }
        }

        /// <summary>体力：亮的是回合体力，灰底有多长就还有多少总体力。白的那层慢半拍，看得出刚才那一下花了多少</summary>
        public void Legs(in Body me, in Body foe, float real)
        {
            foreach (var (l, n, tank) in new[] { (mine, (float)me.Legs, (float)me.Tank), (theirs, (float)foe.Legs, (float)foe.Tank) })
            {
                if (Mathf.Abs(l.Full - tank) > 0.002f || tank == 1)
                {
                    l.Full = tank;
                    l.Tank.style.width = Length.Percent(tank * 100);
                }
                if (Mathf.Abs(l.Legs - n) > 0.002f)
                {
                    l.Legs = n;
                    l.Quick.style.width = Length.Percent(n * 100);
                    l.Quick.style.backgroundColor = Tone.Of(BodyRules.Vigour(n));
                }
                if (l.Late < n) l.Late = n;
                if (Mathf.Abs(l.Late - n) < 0.002f) continue;
                l.Late = Mathf.MoveTowards(l.Late, n, real * Mathf.Max(0.12f, (l.Late - n) * 3.5f));
                l.Slow.style.width = Length.Percent(l.Late * 100);
            }
        }

        // ———— 大字

        float callLeft;
        public void Call(string text, string more, Color tone, bool big)
        {
            calls.Clear();
            var body = Ui.Column();
            body.style.alignItems = Align.Center;
            var size = big ? Mathf.Clamp(this.size.x * (lying ? 0.042f : 0.085f), 28, 64) : 17;
            // 弹出来那一下会大一成，字长的语言先收小
            size = Ui.Fit(text, size, this.size.x * 0.88f - size * 1.6f - 20);
            var p = new Slab(tone, big ? 3 : 2, big ? 6 : 3).Pad(size * 0.8f, size * 0.16f).With(Ui.Word(text, size));
            body.Add(p);
            if (!string.IsNullOrEmpty(more)) body.Add(new Slab(Tone.Ink, 0).Pad(16, 3).Gap(top: big ? 8 : 5).With(Ui.Word(more, Ui.Fit(more, big ? 20 : 15, this.size.x * 0.88f - 40), Tone.Cream)));
            if (big) body.style.rotate = new Rotate(-3);
            calls.Add(body);
            var long_ = big ? 1.15f : 0.76f;
            body.Play(long_, u =>
            {
                var k = u < 0.14f ? Mathf.Lerp(0.55f, 1.1f, u / 0.14f) : u < 0.24f ? Mathf.Lerp(1.1f, 1, (u - 0.14f) / 0.1f) : 1;
                body.style.scale = new Scale(new Vector2(k, k));
                body.style.opacity = u < 0.14f ? u / 0.14f : u > 0.78f ? 1 - (u - 0.78f) / 0.22f : 1;
                body.style.translate = new Translate(0, u > 0.78f ? -10 * (u - 0.78f) / 0.22f : 0);
            }, body.RemoveFromHierarchy);
        }
        public void Quiet() => calls.Clear();

        // ———— 特写上的字：贴着色带的下沿，同一个斜度、同一个快慢

        Label cutMore;
        Slab cutMoreBox;
        public bool CutMine { get; private set; }
        public bool Cutting => cutText.Shown();
        public void Cut(string title, string name, string more, bool mine, CutShape shape, float seconds)
        {
            cutText.Clear();
            CutMine = mine;
            var (at, wide, font) = shape switch { CutShape.Tall => (0.228f, 0.62f, size.x * 0.07f), CutShape.Flat => (0.415f, 0.26f, size.x * 0.033f), _ => (0.31f, 0.28f, size.x * 0.035f) };
            font = Mathf.Max(22, font);
            cutText.Pin(mine ? (float?)null : 0, size.y * at - 60, mine ? 0 : (float?)null).Size(size.x * wide, 120);
            cutText.style.justifyContent = Justify.Center;
            cutText.style.alignItems = mine ? Align.FlexStart : Align.FlexEnd;
            cutText.Pad(9, 0);
            cutText.style.rotate = new Rotate(mine ? -8 : 8);
            // 字只占色带的前一半，后一半是脸：太长就一个词一行，再长就缩小
            var half = size.x * wide * 0.45f;
            var lines = Ui.Width(title) * font > half ? title.Split(' ') : new[] { title };
            var longest = 0f;
            foreach (var x in lines) longest = Mathf.Max(longest, Ui.Width(x));
            var face = Mathf.Min(lines.Length > 1 ? font * 0.86f : font, half / Mathf.Max(1, longest));
            var big = Ui.Column();
            big.style.alignItems = mine ? Align.FlexStart : Align.FlexEnd;
            foreach (var x in lines) big.Add(new Big(face, Tone.Cream, 0.1f) { Text = x }.Gap(top: big.childCount > 0 ? face * -0.42f : 0));
            cutMore = Ui.Word(more, Mathf.Max(13, font * 0.5f));
            cutMoreBox = new Slab(Tone.Cream, 0).Pad(10, 1).Gap(top: 2).With(cutMore);
            cutMoreBox.Show(more != "");
            cutText.With(new Slab(Tone.Ink, 0).Pad(10, 1).Gap(bottom: 2).With(Ui.Word(name, Mathf.Max(11, font * 0.36f), Tone.Cream)), big, cutMoreBox);
            cutText.Show(true);
            var from = mine ? 48 : -48;
            cutText.Play(seconds, u =>
            {
                var k = u < 0.11f ? 1 - Ui.Out(u / 0.11f) : u > 0.86f ? (u - 0.86f) / 0.14f : 0;
                cutText.style.translate = new Translate(from * k, 0);
                cutText.style.opacity = 1 - k;
            }, () => cutText.Show(false));
        }
        public void CutSpeed(string more)
        {
            if (!Cutting) return;
            cutMore.text = more;
            cutMoreBox.Show(true);
        }

        // ———— 底下的一句话

        string said = "";
        Align usual = Align.Center;
        /// <summary>key 一样就不重画</summary>
        void Note(string key, Func<VisualElement> make)
        {
            if (said == key) return;
            said = key;
            note.Clear();
            card = null;
            note.style.alignItems = key.StartsWith("teach") && lying && Rules.Style.Pop ? Align.FlexStart : usual;
            if (key == "") return;
            var e = make();
            // 外面包一层：窄的手机上放不下就整个缩小一点
            var fit = Ui.Row(e);
            fit.style.flexShrink = 0;
            fit.style.transformOrigin = new TransformOrigin(Length.Percent(50), Length.Percent(100));
            fit.RegisterCallback<GeometryChangedEvent>(g =>
            {
                var k = Mathf.Min(1, (note.layout.width - 6) / g.newRect.width);
                fit.style.scale = new Scale(new Vector2(k, k));
            });
            note.Add(fit);
            e.Slide(0, 26, 0.3f);
        }
        public void Nothing() => Note("", null);
        public void Hint(string text) => Note("hint " + text, () =>
        {
            var s = new Slab(Tone.Cream, 2, 4).Pad(22, 10);
            var l = Ui.Text(text, 16);
            l.style.maxWidth = 280;
            l.style.unityTextAlign = TextAnchor.MiddleCenter;
            return s.With(l);
        });
        public void Recap(bool won, string text) => Note("recap " + won + text, () =>
        {
            // 绿的是我得分，红的是对方得分；比分在上面，不再写一遍
            return new Slab(won ? Tone.Lime : Tone.Coral, 2, 4).Pad(24, 9).With(Ui.Word(text, 19));
        });
        public void Teach(Intent lesson, Stroke stroke) => Note("teach " + lesson + stroke, () => lying && Rules.Style.Pop ? Guide(lesson, stroke) : new Slab(Tone.Cream, 2, 5).Pad(24, 11).With(
            new Gesture(lesson, 56).Gap(right: 13),
            Ui.Word(Gesture.Say(lesson) + " · " + Say(WordsRules.StrokeName(stroke)), 21)));
        /// <summary>横屏：黄方块里一个箭头，旁边剪报字。放在左下角，不压着人</summary>
        VisualElement Guide(Intent lesson, Stroke stroke)
        {
            var k = size.y / 886;
            var text = Gesture.Say(lesson) + " " + Say(WordsRules.StrokeName(stroke));
            var row = Ui.Row(new Gesture(lesson, 118 * k).Gap(right: 22 * k), new Rip(text, Rip.Fit(text, 60, 560) * k, Hue.OnPink, true).Slam(0.1f, 0.03f));
            row.style.rotate = new Rotate(-3);
            return row;
        }
        /// <summary>比分牌收起来：第一球上面另有一块</summary>
        public void Board(bool on)
        {
            board.Show(boarded = on);
            calls.Pin(0, size.y * CallsAt, 0);
        }
        bool boarded = true;
        /// <summary>喊出来的字从多高开始：第一球上面有比分，往下让</summary>
        float CallsAt => !lying ? 0.2f : boarded ? 0.09f : 0.21f;
        /// <summary>轮到你发球。brief＝提示关了，只写这一句</summary>
        public void Serving(bool brief = false) => Note(brief ? "serve brief" : "serve", () =>
        {
            var row = new Slab(Tone.Cream, 2, 5).Pad(22, 9);
            if (brief) return row.With(Ui.Word(Say("Your serve"), 17));
            row.With(Ui.Word(Say("Your serve"), 17).Gap(right: 14));
            foreach (var (way, name) in new[] { (Intent.Soft, "Low serve"), (Intent.Deep, "High serve") }) row.With(new Gesture(way, 32), Ui.Word(Say(name), 15).Gap(6, 0, 10));
            return row;
        });

        // ———— 贴在场上的字

        Slab Tag(Color tone)
        {
            var s = new Slab(tone).Pad(12, 3).With(Ui.Word("", 15));
            Add(s.Pin(0, 0));
            s.Show(false);
            return s;
        }
        /// <summary>at 是界面上的点，左上角是 0</summary>
        static void Put(Slab tag, string text, Vector2 at)
        {
            var on = !string.IsNullOrEmpty(text);
            tag.Show(on);
            if (!on) return;
            var l = (Label)tag[0];
            if (l.text != text) l.text = text;
            tag.style.translate = new Translate(at.x - (float.IsNaN(tag.layout.width) ? 0 : tag.layout.width / 2), at.y - 14);
        }
        public void Ring(string text, Vector2 at) => Put(ring, text, at);
        public void Stand(string text, Vector2 at) => Put(stand, text, at);

        // ———— 小球场和起跳

        bool chosen;
        /// <summary>小球场现在画的是什么底色</summary>
        Color painted;
        public void Court(bool shown, bool teach, Dir dir, Vector2 foe, Zone? zone = null, float loose = 0, Color tint = default)
        {
            Pad.Show(shown);
            if (!shown) return;
            // 界面只建一次：换了场地要叫它重画，不然底色停在上一块
            if (painted != Tone.Court)
            {
                painted = Tone.Court;
                Pad.MarkDirtyRepaint();
            }
            if (!Nullable.Equals(lit, zone))
            {
                lit = zone;
                lane.Show(zone != null);
                if (zone is { } z)
                {
                    // 和白点一个算法：对面的左右是反的，底边是网
                    static Length X(double r) => Length.Percent((float)(50 - r / Badie.Rules.Court.HalfSingles * 42));
                    static Length Y(double d) => Length.Percent((float)(94 - d / Badie.Rules.Court.HalfLength * 87));
                    lane.style.position = Position.Absolute;
                    (lane.style.left, lane.style.right) = (X(z.R1), Length.Percent(100 - X(z.R0).value));
                    (lane.style.top, lane.style.bottom) = (Y(z.D1), Length.Percent(100 - Y(z.D0).value));
                    lane.Pop(0.8f, 0.2f);
                }
            }
            teachPad.Show(teach);
            var (w, h) = (Pad.layout.width, Pad.layout.height);
            if (float.IsNaN(w)) return;
            this.foe.style.translate = new Translate(foe.x * w - 7.5f, foe.y * h - 7.5f);
            var on = dir.X != 0 || dir.Y != 0;
            if (on != chosen)
            {
                chosen = on;
                if (on) aim.Pop(1.6f, 0.16f);
                aim.style.opacity = on ? 1 : 0;
            }
            if (!on && !aim.Shown()) return;
            aim.Show(on);
            // 点画在线里面，和场上亮的那个圈是同一个地方
            aim.style.translate = new Translate((0.5f + (float)dir.X * 0.35f) * w - 50, (dir.Y > 0 ? 0.2f : dir.Y < 0 ? 0.77f : 0.46f) * h - 50);
            // 圈和场上那个一个比例：球会落在圈里随便哪一处
            var size = Mathf.Clamp(1 + loose * 0.42f * w / (float)Badie.Rules.Court.HalfSingles, 7, 48);
            var next = Mathf.Lerp(wide, size, 0.25f);
            if (Mathf.Abs(next - wide) < 0.05f && blot == tint) return;
            (wide, blot) = (next, tint);
            aim.MarkDirtyRepaint();
        }
        public void CanLeap(bool on)
        {
            if (Leap.Shown() == on) return;
            Leap.Show(on);
            if (on) Leap.Pop(0.6f, 0.2f);
        }

        static void Dot(Painter2D p, float r, Color fill, float line = 2.5f)
        {
            p.BeginPath();
            p.Arc(new Vector2(r, r), r - line / 2, 0, 360);
            p.fillColor = fill;
            p.Fill();
            if (line <= 0) return;
            p.strokeColor = Tone.Ink;
            p.lineWidth = line;
            p.Stroke();
        }
        void Blot(Painter2D p)
        {
            var at = new Vector2(50, 50);
            void Ring(float r, Color fill, float line)
            {
                p.BeginPath();
                p.Arc(at, r, 0, 360);
                p.fillColor = fill;
                p.Fill();
                p.strokeColor = Tone.Ink;
                p.lineWidth = line;
                p.Stroke();
            }
            Ring(wide, new Color(blot.r, blot.g, blot.b, 0.88f), 2.5f);
            Ring(3, Tone.Ink, 0);
        }
        static void Box(Painter2D p, Rect r, float round)
        {
            p.BeginPath();
            p.MoveTo(new Vector2(r.x + round, r.y));
            p.ArcTo(new Vector2(r.xMax, r.y), new Vector2(r.xMax, r.yMax), round);
            p.ArcTo(new Vector2(r.xMax, r.yMax), new Vector2(r.x, r.yMax), round);
            p.ArcTo(new Vector2(r.x, r.yMax), new Vector2(r.x, r.y), round);
            p.ArcTo(new Vector2(r.x, r.y), new Vector2(r.xMax, r.y), round);
            p.ClosePath();
        }
        void PaintPad(MeshGenerationContext c)
        {
            var p = c.painter2D;
            var (w, h) = (Pad.layout.width, Pad.layout.height);
            Box(p, new Rect(3, 4, w, h), 16);
            p.fillColor = Tone.Ink;
            p.Fill();
            Box(p, new Rect(0, 0, w, h), 16);
            p.fillColor = Tone.Court;
            p.Fill();
            p.strokeColor = Tone.Ink;
            p.lineWidth = 3;
            p.Stroke();
            p.strokeColor = new Color(1, 1, 1, 0.8f);
            p.lineWidth = 2;
            float X(float v) => v / 104 * w;
            float Y(float v) => v / 124 * h;
            void Line(float x0, float y0, float x1, float y1)
            {
                p.BeginPath();
                p.MoveTo(new Vector2(X(x0), Y(y0)));
                p.LineTo(new Vector2(X(x1), Y(y1)));
                p.Stroke();
            }
            Line(8, 8, 96, 8);
            Line(8, 8, 8, 116);
            Line(96, 8, 96, 116);
            Line(8, 17, 96, 17);
            Line(8, 84, 96, 84);
            Line(52, 8, 52, 84);
            p.strokeColor = Color.white;
            p.lineWidth = 5;
            Line(5, 115, 99, 115);
        }
        void PaintLeap(MeshGenerationContext c)
        {
            var p = c.painter2D;
            var r = Leap.layout.width / 2;
            p.BeginPath();
            p.Arc(new Vector2(r + 3, r + 4), r, 0, 360);
            p.fillColor = Tone.Ink;
            p.Fill();
            if (Rules.Style.Pop)
            {
                p.BeginPath();
                p.Arc(new Vector2(r, r), r + 3, 0, 360);
                p.fillColor = Hue.Cream;
                p.Fill();
            }
            Dot(p, r, Rules.Style.Pop ? Hue.Pink : Tone.Peach, 3);
        }

        // ———— 转场、名牌

        float sweep = -1;
        public void Wipe(Action middle = null)
        {
            wipe.Show(true);
            var told = false;
            // 每分都要看一遍，新画风的短一点。盖满的那一小段里，人正好回到发球的位置
            var (shut, open) = Style.Pop ? (0.4f, 0.62f) : (0.42f, 0.56f);
            wipe.Play(Style.Pop ? 0.5f : 0.64f, u =>
            {
                static float Ease(float x) => x < 0.5f ? 4 * x * x * x : 1 - Mathf.Pow(-2 * x + 2, 3) / 2;
                sweep = u < shut ? -1.25f + 1.25f * Ease(u / shut) : u < open ? 0 : 1.25f * Ease((u - open) / (1 - open));
                wipe.MarkDirtyRepaint();
                if (told || u < 0.45f) return;
                told = true;
                middle?.Invoke();
            }, () => wipe.Show(false));
        }
        void PaintWipe(MeshGenerationContext c)
        {
            var p = c.painter2D;
            var lean = size.y * 0.25f;
            var wide = size.x + lean * 2 + 60;
            var x = sweep * wide - lean - 30;
            foreach (var (grow, color) in Style.Pop ? new[] { (30f, Hue.Cream), (22f, Hue.Yellow), (0f, Hue.Ink) } : new[] { (22f, Tone.Paper), (10f, Tone.Ink), (0f, Tone.Lime) })
            {
                p.BeginPath();
                p.MoveTo(new Vector2(x - grow + lean, -10));
                p.LineTo(new Vector2(x + wide + grow, -10));
                p.LineTo(new Vector2(x + wide + grow - lean, size.y + 10));
                p.LineTo(new Vector2(x - grow, size.y + 10));
                p.ClosePath();
                p.fillColor = color;
                p.Fill();
            }
        }

        /// <summary>出场、赢了以后的名牌：名字大，下面一条写几级、哪里人。name 空 = 收起来</summary>
        public void Plate(string name, string level, string line, Color shirt, bool me, bool small = false)
        {
            plate.Clear();
            var on = !string.IsNullOrEmpty(name);
            skip.Show(on);
            plate.Show(on);
            if (!on) return;
            plate.Pin(lying ? 40 : 20, null, 12, size.y * (small ? 0.12f : 0.14f));
            plate.style.alignItems = Align.FlexStart;
            var font = Mathf.Min(size.x * (lying ? 0.13f : 0.2f), size.x * 1.35f / Mathf.Max(3.4f, Ui.Width(name))) * (small ? 0.72f : 1);
            var big = new Big(font, me ? Tone.Lime : Color.white) { Text = name };
            var under = Ui.Row(level == "" ? null : new Slab(Tone.Butter, 2, 3).Pad(16, 5).Gap(right: 4).With(Ui.Word(level, 20)),
                new Slab(shirt, 2, 3).Pad(20, 5).With(Ui.Word(line, 20, shirt.grayscale < 0.35f ? Color.white : Tone.Ink))).Gap(top: 4);
            plate.With(big, under);
            big.Slide(-60, 0, 0.42f);
            under.Slide(-60, 0, 0.42f, 0.12f);
        }
        public void Rerun(bool on) => rerun.Show(on);
        /// <summary>出场、看回放、庆祝时把比分收起来</summary>
        public void Playing(bool on)
        {
            board.Show(on);
            Menu.Show(on);
            course.Show(false);
            workout.Show(false);
            Leave.Show(false);
            if (on) return;
            Pad.Show(false);
            Leap.Show(false);
            ring.Show(false);
            stand.Show(false);
        }
        public void Fresh()
        {
            mine.Shown = theirs.Shown = -1;
            Seat();
            mine.Legs = theirs.Legs = mine.Late = theirs.Late = mine.Full = theirs.Full = 1;
            Nothing();
            Quiet();
            cutText.Still();
            cutText.Show(false);
            Plate("", "", "", default, false);
            Rerun(false);
        }
    }

    /// <summary>手势：一根手指往上、往下、点一下。颜色和场上球的尾巴一样</summary>
    public sealed class Gesture : VisualElement
    {
        public static string Say(Intent i) => T.Say(i == Intent.Deep ? "Swipe up" : i == Intent.Attack ? "Swipe down" : "Tap");
        public static Color Tint(Intent i) => i == Intent.Deep ? Tone.Sky : i == Intent.Attack ? Tone.Butter : Tone.Lime;

        public Gesture(Intent way, float size)
        {
            pickingMode = PickingMode.Ignore;
            this.Size(size, size);
            style.flexShrink = 0;
            generateVisualContent += c =>
            {
                var p = c.painter2D;
                var k = size / 40;
                Vector2 P(float x, float y) => new Vector2(x, y) * k;
                p.BeginPath();
                p.MoveTo(P(6, 1));
                p.LineTo(P(39, 1));
                p.LineTo(P(34, 39));
                p.LineTo(P(1, 39));
                p.ClosePath();
                p.fillColor = Tint(way);
                p.Fill();
                p.strokeColor = Tone.Ink;
                p.lineWidth = 2;
                p.lineJoin = LineJoin.Round;
                p.lineCap = LineCap.Round;
                p.Stroke();
                var y = way == Intent.Deep ? 26 : way == Intent.Attack ? 14 : 20;
                p.BeginPath();
                p.Arc(P(20, y), 5.5f * k, 0, 360);
                p.fillColor = Tone.Ink;
                p.Fill();
                p.lineWidth = 2.6f * k;
                p.BeginPath();
                if (way == Intent.Soft) p.Arc(P(20, 20), 11 * k, 0, 360);
                else
                {
                    var (tip, s) = way == Intent.Deep ? (7f, 1f) : (33f, -1f);
                    p.MoveTo(P(20, y - 10 * s));
                    p.LineTo(P(20, tip));
                    p.MoveTo(P(15.5f, tip + 4.5f * s));
                    p.LineTo(P(20, tip));
                    p.LineTo(P(24.5f, tip + 4.5f * s));
                }
                p.Stroke();
            };
        }
    }
}
