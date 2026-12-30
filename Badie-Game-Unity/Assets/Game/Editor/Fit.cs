using System;
using System.Collections;
using System.Collections.Generic;
using System.Reflection;
using Badie.App;
using Badie.Rules;
using UnityEngine;
using UnityEngine.UIElements;

namespace Badie.Editor
{
    /// <summary>
    /// 量字：现在这一页，十种语言 × 几种屏幕，一个一个排出来量。字出了自己的框、出了屏幕、被省略、两段字叠在一起，都记下来。
    /// 用法：-do "tap Locker; wait 1; fit locker"；比赛里弹的字用 "fitnotes"
    /// </summary>
    static class Fit
    {
        static readonly string[] Languages = { "en", "zh-Hans", "zh-Hant", "ja", "ko", "id", "ms", "th", "vi", "hi" };
        /// <summary>宽、高、几倍屏、刘海和底部横条（像素：上、右、下、左）</summary>
        static readonly (string Name, int W, int H, float Scale, int[] Safe)[] Screens =
        {
            ("小手机", 750, 1334, 2, new[] { 40, 0, 0, 0 }), ("手机", 1170, 2532, 3, new[] { 141, 0, 102, 0 }),
            ("小手机横", 1334, 750, 2, new[] { 0, 0, 0, 0 }), ("手机横", 2532, 1170, 3, new[] { 0, 141, 63, 141 }), ("平板", 1640, 2360, 2, new[] { 48, 0, 40, 0 }),
        };
        static readonly Dictionary<string, object[]> fonts = new();
        static readonly FieldInfo[] kept = Array.ConvertAll(new[] { "black", "bold", "own" }, n => typeof(Badie.App.Type).GetField(n, BindingFlags.Static | BindingFlags.NonPublic));
        static readonly HashSet<string> told = new();
        public static bool Busy { get; private set; }
        static VisualElement Root => App.App.One.Hud.parent;

        static void Speak(string language)
        {
            fonts[T.Language] = Array.ConvertAll(kept, f => f.GetValue(null));
            T.Load(language);
            Badie.App.Type.Forget();
            if (fonts.TryGetValue(language, out var old)) for (var i = 0; i < kept.Length; i++) kept[i].SetValue(null, old[i]);
            App.App.One.Hud.Words();
        }

        static void Shape((string Name, int W, int H, float Scale, int[] Safe) s)
        {
            foreach (var t in new[] { App.App.Paper, App.App.Film })
            {
                if (t.width == s.W && t.height == s.H) continue;
                t.Release();
                (t.width, t.height) = (s.W, s.H);
                t.Create();
            }
            App.App.PaperScale = s.Scale;
            App.App.PaperSafe = new Rect(s.Safe[3], s.Safe[2], s.W - s.Safe[1] - s.Safe[3], s.H - s.Safe[0] - s.Safe[2]);
        }

        public static IEnumerator Page(string name, Camera eye)
        {
            Busy = true;
            eye.enabled = false;
            var paper = App.App.Paper;
            var safe = App.App.PaperSafe ?? new Rect(0, 0, paper.width, paper.height);
            var was = ("", paper.width, paper.height, App.App.PaperScale, new[] { (int)(paper.height - safe.yMax), (int)(paper.width - safe.xMax), (int)safe.yMin, (int)safe.xMin });
            Application.targetFrameRate = -1;
            var (count, first) = (0, T.Language);
            foreach (var language in Languages)
            {
                Speak(language);
                // 先换到一块不一样大的纸，逼它把这一页重排一遍
                Shape(("", 64, 64, 1, new int[4]));
                yield return null;
                foreach (var screen in Screens)
                {
                    Shape(screen);
                    for (var i = 0; i < 3; i++) yield return null;
                    count += Measure($"{name} {language} {screen.Name}");
                }
            }
            Speak(first);
            Shape(("", 64, 64, 1, new int[4]));
            yield return null;
            // 量完回到原来的屏幕，后面的步骤接着点
            Shape(was);
            yield return null;
            Debug.Log($"BADIE 量完 {name} 问题 {count}");
            eye.enabled = true;
            Busy = false;
        }

        /// <summary>不靠点按钮：一页一页直接建出来。只有一种样子的页放这里，要打完球才有的页用 fit</summary>
        static List<(string, Func<Badie.App.Page>)> Made(string group)
        {
            var app = App.App.One;
            var all = new List<(string, Func<Badie.App.Page>)>();
            void Add(string name, Func<Badie.App.Page> make) => all.Add((name, make));
            switch (group)
            {
                case "main":
                    Add("首页", () => new Home(app));
                    Add("闯关", () => new Ladder(app));
                    Add("设置", () => new Badie.App.Options(app, false));
                    Add("暂停", () => new Badie.App.Options(app, true));
                    Add("锦标赛", () => new Cups(app));
                    foreach (Strings.Step s in Enum.GetValues(typeof(Strings.Step))) Add("穿线" + s, () => new Strings(app, s));
                    foreach (DrillId id in Enum.GetValues(typeof(DrillId))) Add("训练" + id, () => new Gym(app, id));
                    foreach (var tab in new[] { "Face", "Hair", "Outfit", "Body" })
                        Add("捏脸" + tab, () =>
                        {
                            var m = new Maker(app, true, T.Say("Start match"), () => { });
                            m.Query<Label>().ForEach(l =>
                            {
                                if (l.text != T.Say(tab)) return;
                                for (VisualElement e = l; e != null; e = e.parent) if (e is Slab { CanPoke: true } b) { b.Poke(); return; }
                            });
                            return m;
                        });
                    break;
                case "shop":
                    foreach (var shelf in Shelf.All)
                        foreach (var id in shelf.Ids)
                        {
                            var look = Shelf.Copy(app.Save.Outfit);
                            shelf.Wear(look, id);
                            var at = Array.IndexOf(Shelf.All, shelf);
                            Add(shelf.Key + " " + id, () => new Locker(app, at, look));
                        }
                    break;
                case "daily":
                    Add("任务", () => new Quests(app, false));
                    var haul = new Haul { Points = 1040, Tickets = 12 };
                    haul.Items.AddRange(new[] { "shirt:bee", "win:dino", "racket:anvil" });
                    Add("领到", () => new Quests(app, false, haul));
                    Add("抽奖", () => new Draws(app, false));
                    Add("概率", () => new Odds(app, false));
                    var ten = new List<Drop>();
                    for (var grade = 0; grade < 4; grade++)
                    {
                        var g = grade;
                        foreach (var x in DrawRules.Pool(g))
                        {
                            Add("抽到 " + x, () => new Reveal(app, new List<Drop> { new Drop { Grade = g, Item = x } }, false));
                            if (ten.Count < 3 * (g + 1) - 1) ten.Add(new Drop { Grade = g, Item = x });
                        }
                        Add("折点数 " + g, () => new Reveal(app, new List<Drop> { new Drop { Grade = g, Item = "", Points = DrawRules.Spare[g] } }, false));
                    }
                    if (ten.Count > 10) ten.RemoveRange(0, ten.Count - 10);
                    Add("十连", () => new Reveal(app, ten, false));
                    break;
#if !BADIE_CN
                case "net":
                    Add("登录", () => new SignIn(app, _ => { }));
                    Add("注册", () => new SignIn(app, _ => { }, create: true));
                    Add("确认邮箱", () => new ConfirmEmail(app, "player@example.com", _ => { }, true));
                    Add("起名", () => new Naming(app, "", _ => { }));
                    Add("账号", () => new Passport(app));
                    Add("注销", () => new Farewell(app));
                    Add("联机", () => new Arena(app));
                    Add("好友对战", () => new Lobby(app));
                    Add("买点数", () => new Till(app, () => { }));
                    Add("差点数", () => new Till(app, () => { }, 1880, 6000));
                    Add("购买记录", () => new Receipts(app, () => { }));
                    break;
#endif
            }
            return all;
        }

        public static IEnumerator Pages(string group, Camera eye)
        {
            Busy = true;
            eye.enabled = false;
            Application.targetFrameRate = -1;
            var (count, first) = (0, T.Language);
            foreach (var language in Languages)
            {
                Speak(language);
                foreach (var screen in Screens)
                {
                    Shape(screen);
                    yield return null;
                    foreach (var (name, make) in Made(group))
                    {
                        App.App.One.Go(make(), false);
                        yield return null;
                        yield return null;
                        count += Measure($"{name} {language} {screen.Name}");
                    }
                }
            }
            Speak(first);
            Shape(Screens[1]);
            App.App.One.Go(new Home(App.App.One), false);
            yield return null;
            Debug.Log($"BADIE 量完 {group} 问题 {count}");
            eye.enabled = true;
            Busy = false;
        }

        /// <summary>比赛里弹出来的字：每一种都弹一遍</summary>
        public static IEnumerator Notes(Camera eye)
        {
            Busy = true;
            eye.enabled = false;
            Application.targetFrameRate = -1;
            var (count, first) = (0, T.Language);
            var hud = App.App.One.Hud;
            var reasons = new HashSet<string>();
            foreach (Reason r in Enum.GetValues(typeof(Reason))) reasons.Add(WordsRules.Because(r));
            var calls = new[] { "Too early", "Too late", "Net cord", "Good read", "Wrong way", "Great save", "Intercepted", "Low stamina", "Hold", "Deception", "Perfect jump smash", "Perfect net kill" };
            foreach (var language in Languages)
            {
                Speak(language);
                foreach (var screen in Screens)
                {
                    App.App.One.enabled = true;
                    Shape(screen);
                    yield return null;
                    // 比赛停住，不然它自己也会弹字
                    App.App.One.enabled = false;
                    var all = new List<(string, Action)>();
                    foreach (var r in reasons) all.Add((r, () => hud.Recap(true, T.Say(r))));
                    foreach (var tip in WordsRules.Tips) all.Add((tip.Second, () => hud.Hint(T.Say(tip.Second))));
                    all.Add((WordsRules.SlideTip, () => hud.Hint(T.Say(WordsRules.SlideTip))));
                    all.Add(("serve", () => hud.Serving()));
                    foreach (var i in new[] { Intent.Deep, Intent.Soft, Intent.Attack }) all.Add(("teach " + i, () => hud.Teach(i, i == Intent.Deep ? Stroke.Clear : i == Intent.Soft ? Stroke.Net : Stroke.Smash)));
                    foreach (var c in calls) all.Add(("call " + c, () => hud.Call(T.Say(c), c.StartsWith("Perfect") ? "×3" : "", Color.white, c.StartsWith("Perfect") || c == "Great save" || c == "Intercepted")));
                    // 新手关的卡片：每一步
                    foreach (var (step, move, stroke) in new[]
                    {
                        (Step.Deep, Move.Up, Stroke.Clear), (Step.Soft, Move.Tap, Stroke.Drop), (Step.Attack, Move.Down, Stroke.Smash), (Step.Side, Move.Left, Stroke.Clear), (Step.Side, Move.Right, Stroke.Clear),
                        (Step.Spot, Move.Spot, Stroke.Clear), (Step.Hold, Move.Hold, Stroke.Drop), (Step.Hold, Move.Tap, Stroke.Drop), (Step.Block, Move.Tap, Stroke.Block), (Step.Block, Move.Up, Stroke.Lift),
                        (Step.Stand, Move.Up, Stroke.Clear), (Step.Stand, Move.Stand, Stroke.Clear), (Step.Stand, Move.Tap, Stroke.Net), (Step.Jump, Move.Jump, Stroke.JumpSmash),
                    })
                    {
                        var d = new Drill { Step = step, Move = move, At = 2, Total = 11, Got = 1, Need = 3, Stroke = stroke };
                        all.Add(($"card {step} {move}", () => hud.Drill(d)));
                    }
                    all.Add(("pick", () => hud.Pick(new Drill { Step = Step.Pick, At = 6, Total = 11 }, _ => { })));
                    all.Add(("learned", () => hud.Learned(new Drill { Step = Step.End, At = 11, Total = 11 }, "Wei", () => { }, () => { })));
                    foreach (DrillId id in Enum.GetValues(typeof(DrillId))) all.Add(("workout " + id, () => hud.Workout(id)));
                    foreach (var foe in RosterRules.Opponents) all.Add(("plate " + foe.Name, () => hud.Plate(Bout.NameOf(foe.Name), T.Say("Level {n}", ("n", foe.Level)), T.Say(foe.City), Color.white, false)));
                    foreach (var (what, show) in all)
                    {
                        hud.Nothing();
                        hud.Quiet();
                        hud.Plate("", "", "", Color.white, false);
                        show();
                        yield return null;
                        count += Measure($"弹字[{what}] {language} {screen.Name}");
                    }
                    hud.Nothing();
                }
            }
            Speak(first);
            Shape(Screens[1]);
            App.App.One.enabled = true;
            Debug.Log($"BADIE 量完 弹字 问题 {count}");
            eye.enabled = true;
            Busy = false;
        }

        sealed class Item
        {
            public Label Label;
            public Rect Text, Clip;
        }

        static int Measure(string where)
        {
            var items = new List<Item>();
            var screen = new Rect(0, 0, App.App.One.Size.x, App.App.One.Size.y);
            Walk(Root, screen, items);
            var bad = 0;
            void Say(string kind, Item a, string more)
            {
                bad++;
                // 同一个毛病只写一次：哪一页、哪种语言、哪种屏幕、哪句话
                if (told.Add(where + kind + a.Label.text)) Debug.Log($"BADIE 溢出 {where} | {kind} | {a.Label.text.Replace('\n', ' ')} | {more}");
            }
            foreach (var a in items)
            {
                var l = a.Label;
                var wrap = l.resolvedStyle.whiteSpace == WhiteSpace.Normal;
                if (a.Text.width < 1) continue;
                if (l.resolvedStyle.textOverflow == TextOverflow.Ellipsis && a.Text.width > l.worldBound.width + 1.5f) Say("省略", a, $"要 {a.Text.width:0} 只有 {l.worldBound.width:0}");
                // 最里面那块底
                VisualElement box = l.parent;
                while (box != null && box is not Slab) box = box.parent;
                var room = box?.worldBound ?? screen;
                var x = Mathf.Max(room.xMin - a.Text.xMin, a.Text.xMax - room.xMax);
                var y = Mathf.Max(room.yMin - a.Text.yMin, a.Text.yMax - room.yMax);
                if (l.resolvedStyle.textOverflow != TextOverflow.Ellipsis && x > 0.5f) Say(box == null ? "出屏" : "出框", a, $"横着多 {x:0.0}");
                // 斜边：字的上沿碰左边、下沿碰右边
                if (box is Slab s && (s.Border > 0 || s.Fill.a > 0.05f) && box.worldBound.height > 1 && x <= 0.5f && l.resolvedStyle.textOverflow != TextOverflow.Ellipsis)
                {
                    var (tall, half) = (room.height, l.resolvedStyle.fontSize * 0.36f);
                    var (top, foot) = (a.Text.center.y - Mathf.Max(half, a.Text.height / 2 - l.resolvedStyle.fontSize * 0.4f), a.Text.center.y + Mathf.Max(half, a.Text.height / 2 - l.resolvedStyle.fontSize * 0.4f));
                    var left = room.xMin + (s.Left ? tall * s.Tilt * (1 - Mathf.Clamp01((top - room.yMin) / tall)) : 0);
                    var right = room.xMax - (s.Right ? tall * s.Tilt * Mathf.Clamp01((foot - room.yMin) / tall) : 0);
                    var cut = Mathf.Max(left - a.Text.xMin, a.Text.xMax - right);
                    if (cut > -1) Say("压斜边", a, $"多 {cut + 1:0.0}");
                }
                if (wrap && y > 2.5f) Say(box == null ? "出屏" : "出框", a, $"竖着多 {y:0.0}");
                if (box != null && (screen.xMin - a.Text.xMin > 0.5f || a.Text.xMax - screen.xMax > 0.5f) && a.Clip == screen) Say("出屏", a, $"x {a.Text.xMin:0}–{a.Text.xMax:0}");
                if (box != null && (a.Text.yMax - screen.yMax > 1 || screen.yMin - a.Text.yMin > 1) && a.Clip == screen) Say("出屏", a, $"y {a.Text.yMin:0}–{a.Text.yMax:0}，屏高 {screen.height:0}");
            }
            for (var i = 0; i < items.Count; i++)
                for (var j = i + 1; j < items.Count; j++)
                {
                    var (a, b) = (items[i], items[j]);
                    if (a.Label.parent == b.Label.parent && a.Label.text == b.Label.text) continue;
                    var w = Mathf.Min(a.Text.xMax, b.Text.xMax, a.Clip.xMax, b.Clip.xMax) - Mathf.Max(a.Text.xMin, b.Text.xMin, a.Clip.xMin, b.Clip.xMin);
                    var h = Mathf.Min(a.Text.yMax, b.Text.yMax, a.Clip.yMax, b.Clip.yMax) - Mathf.Max(a.Text.yMin, b.Text.yMin, a.Clip.yMin, b.Clip.yMin);
                    // 行高里上下有空，叠一点不算
                    if (w > 2 && h > Mathf.Min(a.Label.resolvedStyle.fontSize, b.Label.resolvedStyle.fontSize) * 0.45f) Say("叠字", a, $"和“{b.Label.text}”叠了 {w:0}×{h:0}");
                }
            return bad;
        }

        static void Walk(VisualElement e, Rect clip, List<Item> to)
        {
            var s = e.resolvedStyle;
            if (s.display == DisplayStyle.None || s.visibility == Visibility.Hidden || s.opacity < 0.05f) return;
            if (e is Label { text: not "" } l)
            {
                var box = l.worldBound;
                var wrap = s.whiteSpace == WhiteSpace.Normal;
                var need = l.MeasureTextSize(l.text, wrap ? l.contentRect.width : 0, wrap ? VisualElement.MeasureMode.AtMost : VisualElement.MeasureMode.Undefined, 0, VisualElement.MeasureMode.Undefined);
                var k = l.contentRect.width > 0 ? box.width / l.contentRect.width : 1;
                need *= Mathf.Clamp(k, 0.2f, 2);
                var across = (int)s.unityTextAlign % 3;
                var down = (int)s.unityTextAlign / 3;
                var x = across == 0 ? box.xMin : across == 1 ? box.center.x - need.x / 2 : box.xMax - need.x;
                var y = down == 0 ? box.yMin : down == 1 ? box.center.y - need.y / 2 : box.yMax - need.y;
                to.Add(new Item { Label = l, Text = new Rect(x, y, need.x, need.y), Clip = clip });
            }
            if (e is ScrollView v) clip = Rect.MinMaxRect(Mathf.Max(clip.xMin, v.contentViewport.worldBound.xMin), Mathf.Max(clip.yMin, v.contentViewport.worldBound.yMin), Mathf.Min(clip.xMax, v.contentViewport.worldBound.xMax), Mathf.Min(clip.yMax, v.contentViewport.worldBound.yMax));
            foreach (var c in e.Children()) Walk(c, clip, to);
        }
    }
}
