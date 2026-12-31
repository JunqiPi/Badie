using System;
using System.Collections.Generic;
using Badie.Rules;
using Badie.Scene;
using UnityEngine;
using UnityEngine.UIElements;
using static Badie.App.T;

namespace Badie.App
{
    /// <summary>
    /// 看板娘说话：下面一条黑纸，左边是她，一次一两句。盖在页面和球场上面，不换页。
    /// 点哪都是下一句，字还没出完就先出完；能跳过。每段只说一次，记在 Save.Told
    /// </summary>
    public sealed class Mascot : Act
    {
        public const string Who = "vivi";
        /// <summary>她的几张半身像：art/talk-*，用 Editor/Mascot.cs 从模型拍</summary>
        const string Calm = "calm", Point = "point", Happy = "happy", Oops = "oops";

        /// <summary>每一段：什么样子、说什么（英文就是词条的名字）</summary>
        static readonly Dictionary<string, (string Face, string Text)[]> script = new()
        {
            ["first"] = new[] { (Point, "Look, match point. It’s 29 all, and 30 wins it."), (Calm, "Wait for the high ball, then swipe down. Land the smash and you win.") },
            ["won"] = new[] { (Happy, "You won. What a finish."), (Calm, "I’m Vivi. I’ll show you around."), (Point, "First, pick a racket.") },
            ["lost"] = new[] { (Oops, "One point. Try again: wait for the high ball, then swipe down.") },
            ["lobby"] = new[] { (Point, "This is the lobby. Tap Start match whenever you’re ready."), (Happy, "You can play as me, too. Find me in the locker.") },
            // 早就在玩的人：第一次见她
            ["hello"] = new[] { (Happy, "Hi, I’m Vivi. When there’s something new, I’ll tell you."), (Calm, "You can play as me, too. Find me in the locker.") },
            ["course"] = new[] { (Point, "I’ll teach you the shots, one at a time.") },
            ["locker"] = new[] { (Calm, "Players, rackets, shoes, outfits. Tap one to try it on before you buy.") },
            ["gym"] = new[] { (Point, "Ten balls a round. The skill you train goes up.") },
            // 没登录练不涨能力，只记最好成绩
            ["guest"] = new[] { (Point, "Ten balls a round. Sign in and the skill you train goes up.") },
            ["cups"] = new[] { (Calm, "It’s a knockout. Lose once and you’re out, so keep winning.") },
            ["quests"] = new[] { (Calm, "Three quests a day. Finish all three for a draw ticket.") },
            ["draws"] = new[] { (Calm, "One ticket, one draw. You get tickets from quests and season rewards.") },
            ["ranked"] = new[] { (Point, "Ranked matches change your rating. Win and it goes up, lose and it drops.") },
        };
        public static bool Has(string id) => script.ContainsKey(id);
        /// <summary>打球要用到的，关了“提示”也说；介绍各页的跟着开关走</summary>
        static bool Needed(string id) => id is "first" or "won" or "lost" or "course";
        public static bool Due(Save save, string id) => !save.Told.Contains("*") && !save.Told.Contains(id) && (save.Hints || Needed(id));

        readonly (string Face, string Text)[] lines;
        readonly Action then;
        readonly VisualElement girl, next;
        readonly Label words;
        int at;
        /// <summary>这一句已经出到第几格、一共几格；格 = 汉字一个字、别的语言一个词</summary>
        float shown;
        List<int> cuts;
        string said;
        bool done;

        public Mascot(App app, string id, Action then, int at = 0, bool live = true) : base(app, live)
        {
            (lines, this.then) = (script[id], then);
            Again = () => new Mascot(app, id, then, this.at, false);
            Up = End;
            var dim = Wash(new Color(Hue.Night.r, Hue.Night.g, Hue.Night.b, 0.42f));
            var pink = Sheet(Hue.Pink, Paper.Print.Dots, 61, -80, 420, 470, 330, 640, 966, -80, 966);
            var strip = Sheet(Hue.Ink, Paper.Print.Words, 62, -80, 668, 2000, 610, 2000, 966, -80, 966);
            girl = new VisualElement { pickingMode = PickingMode.Ignore }.Size(720 * K, 720 * K);
            girl.style.backgroundSize = new BackgroundSize(BackgroundSizeType.Contain);
            girl.style.transformOrigin = new TransformOrigin(Length.Percent(50), Length.Percent(100));
            var left = Mathf.Max(0, app.Safe.xMin - 60 * K);
            All.Add(girl.Pin(left - 40 * K, null, null, -30 * K));
            var from = left + 640 * K;
            var name = new Rip(RosterRules.PlayerOf(Who).Name, 70 * K, Hue.OnInk, false, 4);
            name.style.rotate = new Rotate(-4);
            All.Add(name.Pin(from, 588 * H / 886));
            room = Mathf.Min(app.Safe.xMax, W - 110 * K) - from - 70 * K;
            words = Ui.Text("", 54 * K, Hue.Cream, true);
            All.Add(words.Pin(from, 690 * H / 886));
            // 黄的只给下一步：一个会动的箭头
            next = new VisualElement { pickingMode = PickingMode.Ignore }.Size(46 * K, 38 * K);
            next.generateVisualContent += c =>
            {
                var p = c.painter2D;
                Paper.Path(p, new[] { new Vector2(2, 2) * K, new Vector2(44, 6) * K, new Vector2(21, 37) * K });
                p.fillColor = Hue.Yellow;
                p.Fill();
            };
            All.Add(next.Pin(from + room + 14 * K, 806 * H / 886));
            Whole(Next, "Next");
            var skip = Flair.Link(Edged(Say("Skip"), 44), End, 16 * K);
            All.Add(skip.Pin(null, 500 * H / 886, W - Mathf.Min(app.Safe.xMax, W - 110 * K)));
            Read(at, live ? 0.34f : -1);
            if (live)
            {
                dim.Play(0.2f, u => dim.style.opacity = u);
                strip.Slide(0, 330 * K, 0.22f);
                pink.Slide(-700 * K, 0, 0.24f, 0.06f);
                girl.Slide(-700 * K, 90 * K, 0.26f, 0.12f);
                name.Slam(0.32f);
                Ring(Sfx.Rip, 0.02f, 0.7f);
                Ring(Sfx.Stamp, 0.4f, 0.5f);
            }
            var last = App.Now;
            schedule.Execute(() =>
            {
                var now = App.Now;
                Typing(now - last);
                last = now;
                next.style.opacity = shown < cuts.Count ? 0 : 1;
                next.style.translate = new Translate(0, Mathf.Abs(Mathf.Sin(now * 4.2f)) * -10 * K);
            }).Every(16);
        }

        /// <summary>教学的卡片：她从左边探出来，像是她在说。横屏新画风才有</summary>
        public static VisualElement Beside(VisualElement card, string face, float size)
        {
            if (!App.One.Fancy) return card;
            // 一直到屏幕底边，不留一道切口浮在半空
            var low = App.One.Size.y - App.One.Safe.yMax + 6;
            var hold = new VisualElement { pickingMode = PickingMode.Ignore }.Size(size, size * 0.86f + low).Gap(right: -size * 0.2f, bottom: -low);
            hold.style.overflow = Overflow.Hidden;
            hold.style.flexShrink = 0;
            var her = new VisualElement { pickingMode = PickingMode.Ignore }.Pin(0, 0).Size(size + low, size + low);
            her.style.backgroundImage = Resources.Load<Texture2D>("art/talk-" + face);
            her.style.backgroundSize = new BackgroundSize(BackgroundSizeType.Contain);
            hold.Add(her);
            var row = Ui.Row(hold, card);
            row.pickingMode = PickingMode.Ignore;
            row.style.alignItems = Align.FlexEnd;
            return row;
        }

        /// <summary>wait：隔多久开始出字；负的 = 整句直接写上</summary>
        void Read(int line, float wait)
        {
            at = line;
            var (face, text) = lines[line];
            girl.style.backgroundImage = Resources.Load<Texture2D>("art/talk-" + face);
            said = Say(text);
            words.style.fontSize = Lay();
            cuts = Cuts(said);
            shown = wait < 0 ? cuts.Count : -wait * Speed;
            Write();
        }
        readonly float room;
        /// <summary>怎么分行：多出一点就缩小放一行；两行的在标点后面断，断不了就让两行差不多长。返回字号</summary>
        float Lay()
        {
            var size = 54 * K;
            var wide = Ui.Width(said);
            words.style.width = room;
            if (wide * size <= room * 1.17f) return Mathf.Min(size, room * 0.985f / wide);
            size = Mathf.Min(size, room * 1.88f / wide);
            int best = -1;
            var gap = 0.24f * wide;
            for (var i = 1; i < said.Length - 1; i++)
            {
                if ("，。、：,.:".IndexOf(said[i]) < 0 || said[i] < 128 && said[i + 1] != ' ') continue;
                var left = Ui.Width(said[..(i + 1)]);
                if (Mathf.Abs(left * 2 - wide) / 2 >= gap || Mathf.Max(left, wide - left) * size > room * 0.985f) continue;
                (best, gap) = (i, Mathf.Abs(left * 2 - wide) / 2);
            }
            if (best > 0) said = said[..(best + 1)] + "\n" + said[(best + 1)..].TrimStart();
            else words.style.width = Mathf.Min(room, wide * size / Mathf.Ceil(wide * size / room) * 1.14f);
            return size;
        }
        float Speed => cuts.Count > 0 && said.Length / cuts.Count < 2 ? 32 : 13;

        /// <summary>一格一格从哪里断。泰文、印地文一个字由几个码位叠起来，拆开会散：按空格断，没有空格就整句出</summary>
        static List<int> Cuts(string text)
        {
            var all = new List<int>();
            for (var i = 1; i <= text.Length; i++)
                if (i == text.Length || text[i - 1] == ' ' || text[i - 1] > 0x2e80 && text[i] > 0x2e80 && !char.IsPunctuation(text[i])) all.Add(i);
            return all;
        }
        void Typing(float real)
        {
            if (shown >= cuts.Count) return;
            var was = Mathf.FloorToInt(shown);
            shown = Mathf.Min(cuts.Count, shown + real * Speed);
            var now = Mathf.FloorToInt(shown);
            if (now == was) return;
            Write();
            // 一两个字一声，轻轻的
            if (now > 0 && now % 3 == 1) App.Stage.Sound?.Play(Sfx.Count, 0.35f, 1.5f);
        }
        void Write()
        {
            var n = Mathf.FloorToInt(shown);
            var cut = n <= 0 ? 0 : cuts[Mathf.Min(n, cuts.Count) - 1];
            // 没出来的字先占着位置：不会一边出一边换行
            words.text = cut >= said.Length ? said : said[..cut] + "<color=#00000000>" + said[cut..] + "</color>";
        }

        void Next()
        {
            if (done) return;
            if (shown < cuts.Count)
            {
                shown = cuts.Count;
                Write();
                return;
            }
            if (at + 1 >= lines.Length)
            {
                End();
                return;
            }
            Read(at + 1, 0.06f);
            // 换一句，人蹦一下
            girl.Play(0.24f, u =>
            {
                var k = Mathf.Sin(u * Mathf.PI) * 0.07f * (1 - u * 0.4f);
                girl.style.scale = new Scale(new Vector2(1 - k * 0.5f, 1 + k));
            });
        }
        public void End()
        {
            if (done) return;
            done = true;
            App.Heard(this);
            then?.Invoke();
        }
    }
}
