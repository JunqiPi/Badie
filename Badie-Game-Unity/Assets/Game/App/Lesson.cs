using System;
using System.Collections.Generic;
using Badie.Rules;
using UnityEngine;
using UnityEngine.UIElements;
using static Badie.App.T;

namespace Badie.App
{
    /// <summary>新手关画面上要的：学到哪、现在做什么。教什么、什么时候往下走在 Rules/Course.cs。对应网页版 Course.tsx</summary>
    public struct Drill
    {
        public Step Step;
        public Move Move;
        public int At, Total, Got, Need;
        /// <summary>这一下打出来是什么球</summary>
        public Stroke Stroke;
        /// <summary>已经停住了</summary>
        public bool Held;
        /// <summary>自己的人练到能跳杀了</summary>
        public bool Leaps;

        public string Title => Move switch
        {
            Move.Up => Say("Slide up"), Move.Down => Say("Slide down"), Move.Tap => Say("Tap"),
            Move.Left => Say("Slide up and left"), Move.Right => Say("Slide up and right"),
            Move.Spot => Say("Pick a spot, then slide"), Move.Hold => Say("Press and hold"),
            Move.Jump => Say("Tap Take off, then slide down"), Move.Stand => Say("Slide up again"), _ => "",
        } + (Step is Step.Deep or Step.Soft or Step.Attack ? " · " + Say(WordsRules.StrokeName(Stroke)) : "");

        public string Why => Step switch
        {
            Step.Deep => Say(WordsRules.Lesson(Intent.Deep)),
            Step.Soft => Say(WordsRules.Lesson(Intent.Soft)),
            Step.Attack => Say(WordsRules.Lesson(Intent.Attack)),
            Step.Side => Say("It goes the way you slide."),
            Step.Spot => Say("Left thumb picks the spot. Right thumb hits."),
            Step.Hold => Move == Move.Hold ? Say("They move first. Then you hit.") : Held ? Say("They’re stuck. Hit it now.") : Say("No time to hold this one. Send it back."),
            Step.Block => Move == Move.Tap ? Say("Just meet it. It drops over the net.") : Say("Send it high and let them smash."),
            Step.Stand => Move == Move.Stand ? Say("Your shot is still in the air. Step in and take the net.") : Move == Move.Tap ? Say("You’re already there. Drop it short.") : Say("Send it back first."),
            Step.Jump => Move == Move.Jump ? Leaps ? Say("You meet it higher, so it comes down steeper.") : Say("Try it here. In a match you need Jump at {n}.", ("n", (int)RatingsRules.JumpFrom)) : Move == Move.Down ? Say(WordsRules.Lesson(Intent.Attack)) : Say("Too low to jump for. Send it back."),
            _ => "",
        };
    }

    /// <summary>会动的手势：手指照着要做的动作走一遍，一直重复</summary>
    public sealed class Motion : VisualElement
    {
        static Color Tint(Move m) => m switch { Move.Down or Move.Jump => Tone.Butter, Move.Tap => Tone.Lime, Move.Hold => Tone.Peach, _ => Tone.Sky };
        readonly float began = App.Now;

        public Motion(Move move, float size)
        {
            pickingMode = PickingMode.Ignore;
            this.Size(size, size);
            style.flexShrink = 0;
            generateVisualContent += c => Paint(c.painter2D, move, size / 64);
            schedule.Execute(MarkDirtyRepaint).Every(16);
        }

        /// <summary>u 在 a、b 之间走了多少，两头是平的</summary>
        static float Part(float u, float a, float b) => Mathf.SmoothStep(0, 1, Mathf.Clamp01((u - a) / (b - a)));

        void Paint(Painter2D p, Move move, float k)
        {
            var spot = move == Move.Spot;
            Vector2 P(float x, float y) => new Vector2(x, y) * k;
            var ink = Tone.Ink;
            p.lineJoin = LineJoin.Round;
            p.lineCap = LineCap.Round;
            // 底子：和别的手势一样斜着切
            p.BeginPath();
            p.MoveTo(P(9, 1.5f));
            p.LineTo(P(62.5f, 1.5f));
            p.LineTo(P(55, 62.5f));
            p.LineTo(P(1.5f, 62.5f));
            p.ClosePath();
            p.fillColor = Tint(move);
            p.Fill();
            p.strokeColor = ink;
            p.lineWidth = 3 * k;
            p.Stroke();

            void Disc(Vector2 at, float r, Color fill)
            {
                p.BeginPath();
                p.Arc(at, r * k, 0, 360);
                p.fillColor = fill;
                p.Fill();
            }
            var t = App.Now - began;
            if (move == Move.Tap)
            {
                var u = t % 1.2f / 1.2f;
                var ring = Mathf.Clamp01((u - 0.18f) / 0.62f);
                if (ring > 0 && ring < 1)
                {
                    p.BeginPath();
                    p.Arc(P(32, 32), 17 * k * Mathf.Lerp(0.5f, 1.15f, Ui.Out(ring)), 0, 360);
                    ink.a = 1 - ring;
                    p.strokeColor = ink;
                    p.lineWidth = 3.4f * k;
                    p.Stroke();
                }
                Disc(P(32, 32), 8.5f * (1 - 0.24f * (Part(u, 0, 0.22f) - Part(u, 0.22f, 0.6f))), Tone.Ink);
                return;
            }
            if (move == Move.Hold)
            {
                var u = t % 2 / 2;
                var full = Mathf.Clamp01((u - 0.16f) / 0.6f);
                ink.a = 1 - Part(u, 0.76f, 0.9f);
                if (full > 0 && ink.a > 0)
                {
                    p.BeginPath();
                    p.Arc(P(32, 32), 17 * k, -90, -90 + 360 * full);
                    p.strokeColor = ink;
                    p.lineWidth = 3.4f * k;
                    p.Stroke();
                }
                Disc(P(32, 32), 8.5f * (1.18f - 0.34f * (Part(u, 0.08f, 0.18f) - Part(u, 0.8f, 0.92f))), Tone.Ink);
                return;
            }
            var (dx, dy) = move switch { Move.Down or Move.Jump => (0f, 1f), Move.Left => (-0.72f, -0.94f), Move.Right => (0.72f, -0.94f), _ => (0f, -1f) };
            if (spot)
            {
                p.BeginPath();
                p.MoveTo(P(9, 17));
                p.LineTo(P(31, 17));
                p.LineTo(P(31, 47));
                p.LineTo(P(9, 47));
                p.ClosePath();
                p.fillColor = Tone.Green;
                p.Fill();
                p.strokeColor = Tone.Ink;
                p.lineWidth = 2.4f * k;
                p.Stroke();
                p.strokeColor = Color.white;
                p.lineWidth = 1.6f * k;
                p.BeginPath();
                p.MoveTo(P(20, 18));
                p.LineTo(P(20, 37));
                p.MoveTo(P(10, 37));
                p.LineTo(P(30, 37));
                p.Stroke();
                var w = t % 1.5f / 1.5f;
                var r = 5 * (1 - 0.24f * (Part(w, 0, 0.22f) - Part(w, 0.22f, 0.6f)));
                Disc(P(14, 23), r + 1.2f, Tone.Ink);
                Disc(P(14, 23), r - 0.6f, Tone.Lime);
            }
            var mid = P(spot ? 45 : 32, 32);
            var dir = new Vector2(dx, dy);
            // 要走的路：淡淡一支箭头
            var tip = mid + dir * 15.5f * k;
            var side = new Vector2(-dir.y, dir.x).normalized;
            ink.a = 0.32f;
            p.strokeColor = ink;
            p.lineWidth = 3.4f * k;
            p.BeginPath();
            p.MoveTo(mid - dir * 15 * k);
            p.LineTo(tip);
            p.MoveTo(tip + (-dir.normalized + side) * 7.5f * k);
            p.LineTo(tip);
            p.LineTo(tip + (-dir.normalized - side) * 7.5f * k);
            p.Stroke();
            var s = t % 1.5f / 1.5f;
            var go = Part(s, 0.12f, 0.52f);
            var fade = s < 0.89f ? 1 - Part(s, 0.74f, 0.88f) : (s - 0.89f) / 0.11f;
            if (s >= 0.89f) go = 0;
            Disc(mid + dir * Mathf.Lerp(-11, 11, go) * k, 8.5f, new Color(Tone.Ink.r, Tone.Ink.g, Tone.Ink.b, fade));
        }
    }

    /// <summary>现在做什么：一张卡片，做对一次点亮一个点，做成别的就晃一下</summary>
    public sealed class DrillCard : VisualElement
    {
        readonly List<VisualElement> pips = new();
        int got = -1;

        public DrillCard(in Drill d, float wide)
        {
            pickingMode = PickingMode.Ignore;
            var words = Ui.Column(Ui.Text(d.Title, 19, null, true), Ui.Text(d.Why, 15, Tone.Soft).Gap(top: 2));
            words.style.maxWidth = wide;
            var s = new Slab(Tone.Cream, 2, 5).Pad(20, 10).With(new Motion(d.Move, 58).Gap(right: 13), words);
            if (d.Need > 1)
            {
                var row = Ui.Column().Gap(12);
                for (var i = 0; i < d.Need; i++)
                {
                    var p = new Slab(Tone.Pale, 2).Size(19, 14).Gap(top: i == 0 ? 0 : 5);
                    pips.Add(p);
                    row.Add(p);
                }
                s.Add(row);
            }
            Add(s);
            Got(d.Got);
        }
        public void Got(int n)
        {
            if (n == got) return;
            for (var i = 0; i < pips.Count; i++)
            {
                ((Slab)pips[i]).Fill = i < n ? Tone.Lime : Tone.Pale;
                if (got >= 0 && i == n - 1) pips[i].Pop(1.8f);
            }
            got = n;
        }
        public void Nudge() => this[0].Play(0.38f, u => this[0].style.translate = new Translate(Mathf.Sin(u * Mathf.PI * 3) * 8 * (1 - u), 0));
    }

    /// <summary>学到第几样了</summary>
    public sealed class DrillBar : Slab
    {
        readonly VisualElement row = Ui.Row().Gap(top: 5);
        readonly Label name = Ui.Word("", 16, Tone.Cream);
        int at = -1;

        public DrillBar() : base(Tone.Ink, 0)
        {
            Left = false;
            this.Size(208, 48).Pad(14, 0);
            style.justifyContent = Justify.FlexStart;
            Add(Ui.Column(name, row).Grow().Gap(right: 10));
        }
        public void Set(in Drill d)
        {
            if (at == d.At && row.childCount == d.Total - 1) return;
            at = d.At;
            name.text = Say("How to play");
            row.Clear();
            for (var i = 0; i < d.Total - 1; i++)
            {
                var e = new VisualElement { pickingMode = PickingMode.Ignore }.Size(null, 7).Grow().Gap(right: 3);
                e.style.borderTopLeftRadius = e.style.borderTopRightRadius = e.style.borderBottomLeftRadius = e.style.borderBottomRightRadius = 3.5f;
                e.style.backgroundColor = i < at ? Tone.Lime : i == at ? Color.white : new Color(1, 1, 1, 0.2f);
                row.Add(e);
            }
        }
    }

    /// <summary>选落点的三种选法，暂停菜单和新手关共用</summary>
    public static class Steers
    {
        public static readonly (Steer Way, string Name)[] All = { (Steer.Slide, "Slide"), (Steer.Pad, "Small court"), (Steer.Both, "Both") };

        /// <summary>两种都试过了：选一种</summary>
        public static VisualElement Pick(float wide, Action<Steer> on)
        {
            VisualElement Way(Steer way, Move move, string name, string line)
            {
                var s = new Slab(Tone.White, 2, 3) { Tilt = 0.08f }.Pad(14, 10).Press(() => on(way));
                s.style.flexDirection = FlexDirection.Column;
                s.style.justifyContent = Justify.FlexStart;
                var l = Ui.Text(line, 13, Tone.Soft);
                l.style.unityTextAlign = TextAnchor.UpperCenter;
                return s.With(new Motion(move, 62), Ui.Word(name, 17).Gap(top: 6), l.Gap(top: 2)).Grow();
            }
            var ways = Ui.Row(Way(Steer.Slide, Move.Left, Say("Slide"), Say("Slide toward the side you want.")), Way(Steer.Pad, Move.Spot, Say("Small court"), Say("Your left thumb picks the spot.")).Gap(6)).Gap(top: 10);
            ways.style.alignItems = Align.Stretch;
            var note = Ui.Text(Say("You can change this in the menu."), 13, Tone.Soft);
            note.style.unityTextAlign = TextAnchor.MiddleCenter;
            return Sheet(wide, Ui.Text(Say("Which way do you like to aim?"), 20, null, true), ways, new Slab(Tone.White, 2, 3).Size(null, 44).Gap(top: 10).With(Ui.Word(Say("Keep both"), 16)).Press(() => on(Steer.Both)), note.Gap(top: 8));
        }

        /// <summary>都做过一遍了</summary>
        public static VisualElement End(float wide, string name, Action play, Action again) => Sheet(wide,
            Ui.Text(Say("That’s every shot."), 20, null, true), Ui.Text(Say(WordsRules.Tips[4].Second), 15, Tone.Soft).Gap(top: 3),
            new Slab(Tone.Lime, 3, 5).Size(null, 58).Gap(top: 12).With(new Icon("play", 20).Gap(right: 8), Ui.Word(Say("Play {name}", ("name", name)), 21)).Press(play),
            new Slab(Tone.White, 2, 3).Size(null, 44).Gap(top: 11).With(Ui.Word(Say("Go through it again"), 16)).Press(again));

        static VisualElement Sheet(float wide, params VisualElement[] all)
        {
            var s = new Slab(Tone.Cream, 2, 5) { Tilt = 0.045f }.Size(wide).Pad(26, 16);
            s.style.flexDirection = FlexDirection.Column;
            s.style.alignItems = Align.Stretch;
            return s.With(all);
        }
    }
}
