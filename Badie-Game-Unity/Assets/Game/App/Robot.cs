#if UNITY_EDITOR || BADIE_PILOT
using System;
using System.Collections.Generic;
using System.Globalization;
using Badie.Rules;
using UnityEngine;
using UnityEngine.UIElements;

namespace Badie.App
{
    /// <summary>测试时替人点、替人打球。编辑器里的 Shell.Drive 和手机上的 Pilot 共用；正式包里没有这个文件</summary>
    public sealed class Robot
    {
        int finger = 1, hits;
        uint luck = 99;
        float since;
        static bool Bold;

        static VisualElement Root => App.One.Hud.parent;

        /// <summary>只找在哪、先不点：录像的时候手指先落下来</summary>
        public static bool Dry;
        public static Vector2 At;
        /// <summary>在场上划了一下：从哪到哪</summary>
        public static Action<Vector2, Vector2> Swiped;
        static bool Go(Slab s)
        {
            At = s.worldBound.center;
            return Dry || s.Poke();
        }

        /// <summary>按钮上写着这句话的，点一下。先找译文，再找原文。带空的句子照抄原文：Play {name}</summary>
        public static bool Tap(string text) => Poke(T.Say(text)) || Poke(text);
        static bool Poke(string text)
        {
            Slab found = null;
            var (a, b) = (text.IndexOf('{'), text.IndexOf('}'));
            bool Same(string s) => a < 0 ? s == text : s.Length > a + text.Length - b - 1 && s.StartsWith(text[..a]) && s.EndsWith(text[(b + 1)..]);
            Root.Query<Label>().ForEach(l =>
            {
                if (found != null || !Same(l.text)) return;
                for (VisualElement e = l; e != null; e = e.parent) if (e.resolvedStyle.display == DisplayStyle.None) return;
                for (VisualElement e = l; e != null; e = e.parent) if (e is Slab s && s.CanPoke) { found = s; return; }
            });
            return found != null && Go(found);
        }

        /// <summary>点图标按钮：比如 chevronLeft</summary>
        public static bool Icon(string name)
        {
            Slab found = null;
            Root.Query<Icon>().ForEach(i =>
            {
                if (found != null || i.Name != name) return;
                for (VisualElement e = i; e != null; e = e.parent) if (e.resolvedStyle.display == DisplayStyle.None) return;
                for (VisualElement e = i; e != null; e = e.parent) if (e is Slab s && s.CanPoke) { found = s; return; }
            });
            return found != null && Go(found);
        }
        /// <summary>点这一页最大的那个按钮</summary>
        public static bool Main()
        {
            Slab found = null;
            float Area(VisualElement e) => e.worldBound.width * e.worldBound.height;
            Root.Query<Slab>().ForEach(s =>
            {
                for (VisualElement e = s; e != null; e = e.parent) if (e.resolvedStyle.display == DisplayStyle.None) return;
                if (s.CanPoke && s.worldBound.height > 40 && (found == null || Area(s) > Area(found))) found = s;
            });
            return found != null && Go(found);
        }

        /// <summary>点这个位置（界面上的点）</summary>
        public static bool Press(Vector2 at)
        {
            At = at;
            if (Dry) return true;
            for (var e = Root.panel.Pick(at); e != null; e = e.parent) if (e is Slab s && s.Poke()) return true;
            return false;
        }

        /// <summary>把界面上的字都打出来</summary>
        public static void Tell() => Tell(Root);
        static void Tell(VisualElement e)
        {
            if (e.resolvedStyle.display == DisplayStyle.None) return;
            if (e is Label { text: not "" } l) Debug.Log($"BADIE 字 {l.worldBound.x:0},{l.worldBound.y:0} {l.worldBound.width:0}x{l.worldBound.height:0} {l.text}");
            foreach (var c in e.Children()) Tell(c);
        }

        // ———— 界面上的手指：真的走一遍按下、挪、松开

        readonly Queue<(EventType Kind, Vector2 At, float Wait)> finger_ = new();
        float rest;
        /// <summary>按住几秒</summary>
        public float Press(Vector2 at, float seconds)
        {
            finger_.Enqueue((EventType.MouseDown, at, seconds));
            finger_.Enqueue((EventType.MouseUp, at, 0));
            return seconds + 0.1f;
        }
        /// <summary>从这里划到那里，半秒</summary>
        public float Slide(Vector2 from, Vector2 to)
        {
            finger_.Enqueue((EventType.MouseDown, from, 0.02f));
            for (var i = 1; i <= 20; i++) finger_.Enqueue((EventType.MouseMove, Vector2.Lerp(from, to, i / 20f), 0.025f));
            finger_.Enqueue((EventType.MouseUp, to, 0));
            return 0.7f;
        }
        /// <summary>每帧叫一次</summary>
        public void Point(float dt)
        {
            if ((rest -= dt) > 0 || finger_.Count == 0) return;
            var (kind, at, wait) = finger_.Dequeue();
            rest = wait;
            var e = new Event { type = kind, mousePosition = at, button = 0 };
            using EventBase sent = kind == EventType.MouseDown ? PointerDownEvent.GetPooled(e) : kind == EventType.MouseUp ? PointerUpEvent.GetPooled(e) : PointerMoveEvent.GetPooled(e);
            var on = Root.panel.Pick(at) ?? Root;
            sent.target = on;
            on.SendEvent(sent);
        }

        /// <summary>测试用。cup city 2：报名这一站，已经赢了两轮。lead 10 3：比分改成十比三，我发球</summary>
        public static void Cup(string rest)
        {
            var (id, won) = (rest.Split(' ')[0], int.Parse(rest.Split(' ')[1]));
            var save = App.One.Save;
            var run = CupRules.Enter(CupRules.CupOf(id), save.Target, 5);
            for (var i = 0; i < won; i++) run = CupRules.Played(run, save.Target, save.Target - 4 - i);
            save.Put(run);
        }
        public static void Lead(string rest)
        {
            var (me, foe) = (int.Parse(rest.Split(' ')[0]), int.Parse(rest.Split(' ')[1]));
            App.One.Bout?.Match.Restore(me, foe, 1);
            App.One.Hud.Score(me, foe, 1);
        }

        public void Swipe(Vector2 from, Vector2 to)
        {
            var q = App.One.Touches.Fake;
            var id = finger++;
            Swiped?.Invoke(from, to);
            q.Enqueue(new Touches.Finger { Id = id, Phase = TouchPhase.Began, At = from });
            if (to != from) q.Enqueue(new Touches.Finger { Id = id, Phase = TouchPhase.Moved, At = to });
            q.Enqueue(new Touches.Finger { Id = id, Phase = TouchPhase.Ended, At = to });
        }

        float Luck() => (luck = luck * 1664525 + 1013904223) / 4294967296f;

        /// <summary>按住没松开的那根手指</summary>
        int? down;
        /// <summary>新手关：卡片上写什么就做什么</summary>
        void Learn(Bout b, Vector2 mid)
        {
            var (app, m, c) = (App.One, b.Match, b.Course);
            var stopped = app.Stage.Speed == 0;
            if (down is { } id && c.Move != Move.Hold)
            {
                app.Touches.Fake.Enqueue(new Touches.Finger { Id = id, Phase = TouchPhase.Ended, At = mid });
                down = null;
            }
            if (since < 0.6f) return;
            if (c.Step is Step.Pick or Step.End)
            {
                // 停一会儿，看得清
                if (!stopped || since < 2.5f) return;
                since = 0;
                if (c.Step == Step.Pick) Tap("Both");
                else Tap("Start match");
                return;
            }
            if (m.Phase == Phase.Ready && m.Server == 1 && m.Wait <= 0 && m.Serving == null)
            {
                since = 0;
                Swipe(mid, mid);
                return;
            }
            if (m.Phase != Phase.Rally) return;
            if (m.Hitter == 1)
            {
                if (c.Move != Move.Stand || !stopped) return;
                since = 0;
                Swipe(mid, mid - new Vector2(0, 70));
                return;
            }
            if (m.Me.Swing != null || !(stopped || m.Due < 0.05)) return;
            var pad = app.Hud.Pad.worldBound;
            var leap = app.Hud.Leap.worldBound.center;
            if (c.Move == Move.Hold)
            {
                if (down != null) return;
                down = finger++;
                app.Touches.Fake.Enqueue(new Touches.Finger { Id = down.Value, Phase = TouchPhase.Began, At = mid });
                return;
            }
            since = 0;
            switch (c.Move)
            {
                case Move.Tap: Swipe(mid, mid); break;
                case Move.Down: Swipe(mid, mid + new Vector2(0, 70)); break;
                case Move.Left: Swipe(mid, mid + new Vector2(-55, -60)); break;
                case Move.Right: Swipe(mid, mid + new Vector2(55, -60)); break;
                case Move.Jump: Swipe(leap, leap); break;
                case Move.Spot:
                    Swipe(pad.position + pad.size * new Vector2(0.82f, 0.2f), pad.center + new Vector2(pad.width * 0.3f, -pad.height * 0.3f));
                    Swipe(mid, mid - new Vector2(0, 70));
                    break;
                default: Swipe(mid, mid - new Vector2(0, 70)); break;
            }
        }

        double held = -1;
        /// <summary>训练：看亮着的是哪一块，小球场上选好再打</summary>
        void Train(Bout b, Vector2 mid)
        {
            var (app, m, p) = (App.One, b.Match, b.Practice);
            if (down is { } id && m.Me.Held)
            {
                // 停够了：松开这根手指，换一根来打
                app.Touches.Fake.Enqueue(new Touches.Finger { Id = id, Phase = TouchPhase.Ended, At = mid });
                down = null;
            }
            if (p.Done || m.Phase != Phase.Rally || m.Hitter != -1 || m.Me.Swing != null || m.Due is not { } due) return;
            if (p.Id == DrillId.Leap && m.CanJump && held != m.HitAt)
            {
                held = m.HitAt;
                var leap = app.Hud.Leap.worldBound.center;
                Swipe(leap, leap);
            }
            if (p.Id == DrillId.Hold && due < 0.6 && m.CanPause && held != m.HitAt && down == null)
            {
                held = m.HitAt;
                down = finger++;
                app.Touches.Fake.Enqueue(new Touches.Finger { Id = down.Value, Phase = TouchPhase.Began, At = mid });
            }
            if (due > 0.03 || since < 0.1f) return;
            since = 0;
            var pad = app.Hud.Pad.worldBound;
            if (p.Lit() is { } z && Math.Abs(z.R0 + z.R1) > 0.4 && pad.width > 0) Swipe(pad.position + pad.size * new Vector2(z.R0 + z.R1 > 0 ? 0.08f : 0.92f, 0.46f), pad.position + pad.size * new Vector2(z.R0 + z.R1 > 0 ? 0.08f : 0.92f, 0.46f));
            var soft = p.Id is DrillId.Net or DrillId.Block || (p.Lit() is { D0: < 1 } && p.Id is DrillId.Drop or DrillId.Hold && p.Lit()?.D0 < 1);
            Swipe(mid, p.Id is DrillId.Smash or DrillId.Leap ? mid + new Vector2(0, 70) : soft ? mid : mid - new Vector2(0, 70));
        }

        /// <summary>只打右后场和左前场，来回调动</summary>
        public bool Corners;
        /// <summary>只打两个后场角，左右来回（看对面后场来不及时怎么打）</summary>
        public bool Deep;
        /// <summary>替玩家打：到点了滑一下，偶尔用小球场选落点、起跳。每帧叫一次</summary>
        public void Play(float dt)
        {
            var app = App.One;
            if (app.Bout is not { Paused: false } b) return;
            var m = b.Match;
            var mid = app.Size * 0.5f;
            since += dt;
            if (b.Course != null)
            {
                Learn(b, mid);
                return;
            }
            if (b.Practice != null)
            {
                Train(b, mid);
                return;
            }
            if (m.Phase == Phase.Ready && m.Server == 1 && m.Wait <= 0 && m.Serving == null && since > 1.2f)
            {
                since = 0;
                Swipe(mid, Luck() < 0.5f ? mid : mid - new Vector2(0, 60));
            }
            if (Bold && m.CanJump && held != m.HitAt)
            {
                held = m.HitAt;
                var leap = app.Hud.Leap.worldBound.center;
                Swipe(leap, leap);
            }
            if (Corners)
            {
                // 跟真人一样：球过来的时候一直按住要打的那个角，打完才松手
                var area = app.Hud.Pad.worldBound;
                var wait = m.Phase == Phase.Rally && m.Hitter == -1 && m.Me.Contact != null && m.Me.Swing == null && area.width > 0;
                var goal = area.position + area.size * (Deep ? new Vector2(hits % 2 == 0 ? 0.9f : 0.1f, 0.1f) : hits % 2 == 0 ? new Vector2(0.9f, 0.1f) : new Vector2(0.1f, 0.9f));
                if (wait && down == null && since > 0.25f)
                {
                    down = finger++;
                    app.Touches.Fake.Enqueue(new Touches.Finger { Id = down.Value, Phase = TouchPhase.Began, At = area.center });
                    app.Touches.Fake.Enqueue(new Touches.Finger { Id = down.Value, Phase = TouchPhase.Moved, At = goal });
                }
                else if (!wait && down is { } id && since > 0.1f)
                {
                    app.Touches.Fake.Enqueue(new Touches.Finger { Id = id, Phase = TouchPhase.Ended, At = goal });
                    down = null;
                }
            }
            if (m.Phase != Phase.Rally || m.Hitter != -1 || m.Due is not { } due || m.Me.Contact is not { } c || since < 0.3f) return;
            if (due > (Bold ? 0.025 : 0.03 + Luck() * 0.05)) return;
            since = 0;
            hits++;
            var pad = app.Hud.Pad.worldBound;
            if (Corners)
            {
                Swipe(mid, Deep || hits % 2 == 1 ? mid + new Vector2(0, -70) : mid);
                return;
            }
            if (hits % 2 == 0 && app.Hud.Pad.Shown() && pad.width > 0) Swipe(pad.position + pad.size * new Vector2(Luck() < 0.5f ? 0.15f : 0.85f, Luck()), pad.center);
            var high = c.P.Y > 2 && (Bold || Luck() < 0.8f);
            Swipe(mid, high ? mid + new Vector2(Luck() * 30 - 15, 70) : Luck() < 0.3f ? mid : mid + new Vector2(Luck() * 40 - 20, -70));
        }

        /// <summary>存盘换个名字，不碰真的。have：几点,打赢到第几级,打到几分；空的 = 第一次打开</summary>
        public static void Prepare(string slot, string have, string face = "")
        {
            App.Slot = slot;
            PlayerPrefs.DeleteKey(slot);
            if (string.IsNullOrEmpty(have)) return;
            var n = Array.ConvertAll(have.Split(','), s => int.Parse(s, CultureInfo.InvariantCulture));
            var save = new Save(slot) { Who = "pilot", Points = n[0], Taught = true, Drilled = true, Aimed = 9, Tips = 99 };
            // 看板娘的话都当说过了；-tour 专门看她
            if (Array.IndexOf(Environment.GetCommandLineArgs(), "-tour") < 0) save.Told.Add("*");
            for (var i = 1; i <= n[1]; i++) save.Progress = ProgressRules.Won(save.Progress, i, 11, 7);
            (save.Progress.Smash, save.Progress.Rally) = (214, 9);
            if (n.Length > 2) save.Target = n[2];
            // -as vivi：换一位现成的球员上场（看她的动作用）
            var who = Array.IndexOf(Environment.GetCommandLineArgs(), "-as");
            if (who >= 0 && who + 1 < Environment.GetCommandLineArgs().Length)
            {
                save.Outfit.Player = Environment.GetCommandLineArgs()[who + 1];
                save.Owned.Add(save.Outfit.Player);
                save.Owned.Add("player:" + save.Outfit.Player);
            }
            // 商店图里的人：脸和穿的，练到能跳杀
            if (face != "")
            {
                var wear = face.Split('/');
                foreach (var group in new[] { "top", "bottom", "legs", "dye" }) for (var i = 0; i < FeaturesRules.Names(group).Length; i++) save.Owned.Add(FeaturesRules.Item(group, i));   // 要买的也能穿出来看
                (save.Outfit.Face, save.Outfit.Shirt, save.Outfit.Shoes) = (wear[0], wear.Length > 1 ? wear[1] : save.Outfit.Shirt, wear.Length > 2 ? wear[2] : save.Outfit.Shoes);
                save.Trained = new Ratings { Power = 26, Speed = 18, Stamina = 14, Touch = 16, Defence = 12, Craft = 14, Jump = 34 };
                // 录宣传片：加点加满的人，能跳就跳
                Bold = wear.Length > 3 && wear[3] == "full";
                if (Bold) save.Trained = new Ratings { Power = 40, Speed = 38, Stamina = 38, Touch = 40, Defence = 40, Craft = 46, Jump = 46 };
            }
            save.Keep();
        }
    }
}
#endif
