using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using Badie.App;
using Badie.Rules;
using Badie.Scene;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.UIElements;

namespace Badie.Editor
{
    /// <summary>
    /// 界面这一层：Shell.Setup 建启动场景和面板；Shell.Drive 不开编辑器就把 App 真的跑起来，照着写好的步骤点，边点边拍。
    /// -do "wait 1; shot home; tap Play; auto 12; shot rally" -size 1170x2532 -scale 3 -safe 上,右,下,左（像素） -lang zh-Hans -save 几点几级
    /// </summary>
    [InitializeOnLoad]
    public static class Shell
    {
        const string Scene = "Assets/Game/Main.unity", Ui = "Assets/Game/Resources/ui";

        public static void Setup()
        {
            Directory.CreateDirectory(Ui);
            File.WriteAllText(Ui + "/theme.tss", "@import url(\"unity-theme://default\");\n");
            AssetDatabase.Refresh();
            var panel = AssetDatabase.LoadAssetAtPath<PanelSettings>(Ui + "/Panel.asset");
            if (!panel)
            {
                panel = ScriptableObject.CreateInstance<PanelSettings>();
                AssetDatabase.CreateAsset(panel, Ui + "/Panel.asset");
            }
            panel.themeStyleSheet = AssetDatabase.LoadAssetAtPath<ThemeStyleSheet>(Ui + "/theme.tss");
            EditorUtility.SetDirty(panel);
            var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
            new GameObject("app").AddComponent<App.App>();
            EditorSceneManager.SaveScene(scene, Scene);
            EditorBuildSettings.scenes = new[] { new EditorBuildSettingsScene(Scene, true) };
            AssetDatabase.SaveAssets();
            Debug.Log("BADIE 界面设好了");
        }

        /// <summary>打一个能双击玩的 Windows 版，用来在电脑上试：-to 文件夹。加 -pilot 就带上自己点的那一套（Pilot.cs），查打包以后有没有坏</summary>
        public static void Build()
        {
            Indic.On();
            PlayerSettings.fullScreenMode = FullScreenMode.Windowed;
            (PlayerSettings.defaultScreenWidth, PlayerSettings.defaultScreenHeight) = (1408, 650);
            PlayerSettings.resizableWindow = true;
            PlayerSettings.runInBackground = true;
            var report = BuildPipeline.BuildPlayer(new BuildPlayerOptions
            {
                scenes = new[] { Scene }, locationPathName = Arg("-to", "Build") + "/Badie.exe", target = BuildTarget.StandaloneWindows64,
                extraScriptingDefines = Array.IndexOf(Environment.GetCommandLineArgs(), "-pilot") >= 0 ? new[] { "BADIE_PILOT" } : null,
            });
            Debug.Log($"BADIE 打包 {report.summary.result} {report.summary.totalSize / 1e6:0} MB {report.summary.totalErrors} 个错");
        }

        static bool trace;

        static string Arg(string name, string or)
        {
            var a = Environment.GetCommandLineArgs();
            var i = Array.IndexOf(a, name);
            return i >= 0 && i + 1 < a.Length ? a[i + 1] : or;
        }
        static bool Driving => Array.IndexOf(Environment.GetCommandLineArgs(), "-do") >= 0;

        static Shell()
        {
            if (!Driving) return;
            // 进播放模式会把静态变量清掉，所以在这里、进去之前那一刻再设
            EditorApplication.playModeStateChanged += s =>
            {
                if (s == PlayModeStateChange.EnteredPlayMode) new GameObject("driver").AddComponent<Driver>();
                if (s == PlayModeStateChange.EnteredEditMode) EditorApplication.Exit(0);
            };
        }

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.BeforeSceneLoad)]
        static void Before()
        {
            if (!Driving) return;
            var size = Array.ConvertAll(Arg("-size", "1170x2532").Split('x'), int.Parse);
            RenderTexture New(int aa) => new(size[0], size[1], 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB) { antiAliasing = aa };
            (App.App.Paper, App.App.Film) = (New(int.Parse(Arg("-aa", "4"))), New(1));
            App.App.PaperScale = float.Parse(Arg("-scale", "3"), CultureInfo.InvariantCulture);
            var safe = Array.ConvertAll(Arg("-safe", "0,0,0,0").Split(','), float.Parse);
            App.App.PaperSafe = new Rect(safe[3], safe[2], size[0] - safe[1] - safe[3], size[1] - safe[0] - safe[2]);
            App.App.Seed = uint.Parse(Arg("-seed", "7"));
            App.App.Tongue = Arg("-lang", "zh-Hans");
            App.App.Step = 1 / 60f;
            Reel.Rate = Arg("-fps", "30") == "60" ? 60 : 30;
            trace = Arg("-trace", "0") == "1";
            Indic.On();
            // -keep：接着上一次的存档，看关掉重开东西还在不在
            if (Array.IndexOf(Environment.GetCommandLineArgs(), "-keep") >= 0) App.App.Slot = "drive";
            else Robot.Prepare("drive", Arg("-save", ""), Arg("-star", ""));
#if !BADIE_CN
            if (Array.IndexOf(Environment.GetCommandLineArgs(), "-fake") >= 0) Fakes.Use();
#endif
        }

        /// <summary>跑起来以后 -do 里的步骤才动</summary>
        public static void Drive()
        {
            EditorSceneManager.OpenScene(Scene);
            EditorApplication.EnterPlaymode();
        }

        /// <summary>录像用：手指落在哪、怎么划，画一个半透明的圆</summary>
        sealed class Finger : UnityEngine.UIElements.VisualElement
        {
            const float Long = 0.42f;
            Vector2 from, to;
            float t = 9;
            public Finger()
            {
                pickingMode = UnityEngine.UIElements.PickingMode.Ignore;
                style.position = UnityEngine.UIElements.Position.Absolute;
                (style.left, style.top, style.right, style.bottom) = (0, 0, 0, 0);
                generateVisualContent += c =>
                {
                    if (t >= Long) return;
                    var p = c.painter2D;
                    var u = Mathf.Clamp01(t / 0.2f);
                    var at = Vector2.Lerp(from, to, u);
                    var a = 1 - Mathf.Clamp01((t - 0.26f) / (Long - 0.26f));
                    if (from != to)
                    {
                        p.BeginPath();
                        p.MoveTo(from);
                        p.LineTo(at);
                        p.lineWidth = 12;
                        p.lineCap = UnityEngine.UIElements.LineCap.Round;
                        p.strokeColor = new Color(1, 1, 1, 0.45f * a);
                        p.Stroke();
                    }
                    p.BeginPath();
                    p.Arc(at, 15, 0, 360);
                    p.fillColor = new Color(1, 1, 1, 0.55f * a);
                    p.Fill();
                    p.strokeColor = new Color(0.09f, 0.08f, 0.06f, 0.8f * a);
                    p.lineWidth = 2;
                    p.Stroke();
                };
            }
            public void Show(Vector2 a, Vector2 b) => (from, to, t) = (a, b, 0);
            public void Step(float dt)
            {
                if (t >= Long) return;
                t += dt;
                BringToFront();
                MarkDirtyRepaint();
            }
        }

        /// <summary>照着步骤点。一步一行：
        /// wait 秒 | shot 名字 | tap 英文原文 | icon chevronLeft | main（最大的按钮）| leave（不打了，回首页）| back（安卓的返回键）| press x,y | drag x,y x,y | auto 秒（自己打）| until over（打完）| until page（出成绩单，中间不画）| learn jump（新手关走到这一步、停住等人的时候）| drill leap 2（练哪项第几档）| marks 5（打到第五个有结果）| hold、slide（界面上按住、划过去）| cup city 2（这一站已经赢了两轮）| lead 10 3（改比分）| say（把界面上的字都打出来）</summary>
        sealed class Driver : MonoBehaviour
        {
            readonly Queue<string> steps = new();
            float left;
            bool auto, untilOver, untilPage, scored;
            Step? lesson;
            int marks;
            int frame;
            readonly Robot robot = new();
            Camera eye;
            Reel reel;
            Finger finger;
            bool pointed;

            void Awake()
            {
                foreach (var s in Arg("-do", "").Split(';')) if (s.Trim() != "") steps.Enqueue(s.Trim());
                Application.logMessageReceived += (text, trace, type) =>
                {
                    if ((type is LogType.Exception or LogType.Error or LogType.Assert) && !trace.Contains("Editor.Search")) Debug.Log("BADIE 出错 " + text + "\n" + trace);
                };
            }

            void Start() => eye = Camera.allCameras[0];

            void LateUpdate()
            {
                frame++;
                if (frame < 3 || Fit.Busy) return;
                reel?.Step();
                // -trace 1：录像的每一格记下玩家那个人在放哪一段，对着录像查动作用
                if (trace && reel is { At: >= 0 }) UnityEngine.Debug.Log($"BADIE 迹 {reel.At:F3} {App.App.One.Stage.Clocking} 我 {App.App.One.Stage.Playing(true)} ｜敌 {App.App.One.Stage.Playing(false)}");
                finger?.Step(App.App.Step);
                if (lesson is { } to)
                {
                    // 新手关：走到这一步、画面停住，再等卡片滑到位
                    var c = App.App.One.Bout?.Course;
                    if (c == null || (c.Step == to && (App.App.One.Stage.Speed == 0 || to == Step.Serve)))
                    {
                        if (c == null) Debug.Log("BADIE 出错 没有这一步 " + to);
                        (lesson, auto, left) = (null, false, 0.45f);
                    }
                }
                if (marks > 0 && App.App.One.Bout?.Practice is { } p && p.Marks.Count >= marks) (marks, auto, left) = (0, false, 0.12f);
                if (scored && App.App.One.Bout is { Between: true }) (scored, auto, left) = (false, false, 0.5f);
                if (auto) robot.Play(App.App.Step);
                robot.Point(App.App.Step);
                if (left > 0)
                {
                    left -= App.App.Step;
                    if (untilOver && (untilPage ? App.App.One.Where is "Over" or "Report" or "Placed" or "Outcome" or "Splash" or "Lost" or "Gift" : Over()))
                    {
                        left = 0;
                        eye.enabled = true;
                    }
                    if (left > 0) return;
                    auto = untilOver = false;
                }
                if (steps.Count == 0)
                {
                    Debug.Log("BADIE 点完了");
                    EditorApplication.ExitPlaymode();
                    enabled = false;
                    return;
                }
                // 录像：手指先落下来，隔一下再点
                if (finger != null && !pointed && steps.Peek().Split(' ')[0] is "tap" or "press" or "main" or "icon")
                {
                    var (kind, goal) = (steps.Peek().Split(' ')[0], steps.Peek().Contains(' ') ? steps.Peek()[(steps.Peek().IndexOf(' ') + 1)..] : "");
                    Robot.Dry = true;
                    pointed = kind == "tap" ? Robot.Tap(goal) : kind == "press" ? Robot.Press(new Vector2(float.Parse(goal.Split(',')[0], CultureInfo.InvariantCulture), float.Parse(goal.Split(',')[1], CultureInfo.InvariantCulture))) : kind == "main" ? Robot.Main() : Robot.Icon(goal);
                    Robot.Dry = false;
                    if (pointed)
                    {
                        finger.Show(Robot.At, Robot.At);
                        left = 0.22f;
                        return;
                    }
                }
                pointed = false;
                var step = steps.Dequeue();
                var (what, rest) = step.IndexOf(' ') is var at && at < 0 ? (step, "") : (step[..at], step[(at + 1)..].Trim());
                static float F(string s) => float.Parse(s, CultureInfo.InvariantCulture);
                static Vector2 V(string s) => new(F(s.Split(',')[0]), F(s.Split(',')[1]));
                switch (what)
                {
                    case "wait": left = F(rest); break;
#if !BADIE_CN
                    case "reviewpoints":
                        if (Badie.App.Cloud.Fake == null || !Badie.App.Shop.Open)
                        {
                            Debug.LogError("BADIE Missing test products");
                            EditorApplication.Exit(1);
                            break;
                        }
                        Badie.App.Shop.Go(App.App.One, () => { });
                        break;
                    case "capturepoints":
                        if (App.App.One.Page is Badie.App.Till && Badie.App.Shop.Open)
                        {
                            Debug.Log("BADIE Review screen ready");
                            StartCoroutine(Shoot("points"));
                            left = 0.1f;
                        }
                        else EditorApplication.Exit(1);
                        break;
#endif
                    // 录像里画出手指点在哪、怎么划
                    case "finger":
                        finger = new Finger();
                        App.App.One.Hud.parent.Add(finger);
                        Robot.Swiped = finger.Show;
                        break;
                    case "auto": (left, auto, robot.Corners, robot.Deep) = (F(rest), true, false, false); break;
                    case "deep": (left, auto, robot.Corners, robot.Deep) = (F(rest), true, true, true); break;
                    case "corners": (left, auto, robot.Corners, robot.Deep) = (F(rest), true, true, false); break;
                    // 打到下一次得分，停半秒
                    case "point": (left, auto, scored) = (60, true, true); break;
                    // 和 until page 一样，画面照画：录像用
                    case "play": (left, auto, untilOver, untilPage) = (120, true, true, true); break;
                    case "until":
                        (left, auto, untilOver, untilPage) = (600, true, true, rest == "page");
                        // 等打完的时候不用画，快几倍
                        eye.enabled = false;
                        break;
                    case "learn":
                        lesson = (Step)Enum.Parse(typeof(Step), rest, true);
                        (left, auto) = (120, true);
                        break;
                    // 训练：drill leap 2 直接开练；marks 5 = 打到第五个有结果
                    case "drill":
                        App.App.One.Practise((DrillId)Enum.Parse(typeof(DrillId), rest.Split(' ')[0], true), int.Parse(rest.Split(' ')[1]));
                        left = 0.05f;
                        break;
                    case "marks":
                        (marks, left, auto) = (int.Parse(rest), 60, true);
                        break;
                    // 录像：roll 名字 开始，cut 停；第一次 roll 之前先 sound，声音才有得录
                    case "sound": reel ??= new Reel(); break;
                    case "roll": (reel ??= new Reel()).Start($"{Arg("-out", "drive")}-{rest}", Arg("-ffmpeg", "ffmpeg")); break;
                    case "cut": reel?.Stop(); break;
                    case "shot": StartCoroutine(Shoot(rest)); left = 0.05f; break;
                    // 杀球特效：smash 哪一套（plain、flame…）perfect|normal 时速 me|foe|here，film 名字 0,33,66 = 碰球后这些毫秒各拍一张
                    case "smash":
                    {
                        var (k, st) = (rest.Split(' '), App.App.One.Stage);
                        var mine = k.Length < 4 || k[3] != "foe";
                        // here：不给地方，换衣间和抽奖页就是这么放的
                        if (k.Length > 3 && k[3] == "here") st.ShowSmash(k[0] == "plain" ? "" : k[0], k[1] == "perfect", int.Parse(k[2]));
                        else st.ShowSmash(k[0] == "plain" ? "" : k[0], k[1] == "perfect", int.Parse(k[2]), mine ? st.MeAt + new Vector3(0.25f, 2.6f, 0.5f) : new Vector3(0.7f, 2.6f, 4.9f), mine ? new Vector3(-2.2f, 0, 4.9f) : new Vector3(1.8f, 0, -2.9f));
                        break;
                    }
                    // 换一支球拍接着打
                    case "racket":
                        App.App.One.Save.Outfit.Racket = rest;
                        App.App.One.Stage.Wear(App.App.One.Save.Outfit);
                        break;
                    case "court": Hall.Court = KitRules.CourtOf(App.App.One.Save.Outfit.Court = rest); break;
                    case "eyes": App.App.One.Save.FirstPerson = rest == "on"; break;
                    case "cost": Cost(); break;
                    case "film": StartCoroutine(Film(rest.Split(' ')[0], Array.ConvertAll(rest.Split(' ')[1].Split(','), int.Parse))); left = 1.4f; break;
                    case "tap":
                        if (!Robot.Tap(rest)) Debug.Log("BADIE 出错 没找到按钮 " + rest);
                        left = 0.05f;
                        break;
                    case "icon":
                        if (!Robot.Icon(rest)) Debug.Log("BADIE 出错 没找到图标 " + rest);
                        left = 0.05f;
                        break;
                    case "leave": App.App.One.Leave(); left = 0.05f; break;
                    // 商店图用：比分牌、暂停和小地图不入镜
                    case "bare": App.App.One.Hud.parent.style.opacity = 0; left = 0.05f; break;
                    // lift 名字 [foe]：同一个镜头只拍这个人，透明底
                    case "hide": App.App.One.Stage.Me.Visible = rest == "off"; left = 0.05f; break;
                    case "lift": Lift(rest.Split(' ')[0], rest.EndsWith(" foe") ? App.App.One.Stage.Foe : App.App.One.Stage.Me); left = 0.05f; break;
                    case "back":
                        App.App.One.Back();
                        Debug.Log("BADIE 返回 → " + (App.App.One.Where ?? "比赛") + (App.App.One.Bout is { Paused: true } ? "（停着）" : ""));
                        left = 0.05f;
                        break;
                    case "main":
                        if (!Robot.Main()) Debug.Log("BADIE 出错 没有大按钮");
                        left = 0.05f;
                        break;
                    case "press":
                        if (!Robot.Press(V(rest))) Debug.Log("BADIE 出错 这里没有按钮 " + rest);
                        left = 0.05f;
                        break;
                    case "drag":
                        var two = rest.Split(' ');
                        robot.Swipe(V(two[0]), V(two[1]));
                        left = 0.05f;
                        break;
                    // 界面上按住几秒、划过去：hold 200,300 4 | slide 60,300 330,300
                    case "hold": left = robot.Press(V(rest.Split(' ')[0]), F(rest.Split(' ')[1])); break;
                    case "slide": left = robot.Slide(V(rest.Split(' ')[0]), V(rest.Split(' ')[1])); break;
                    case "cup": Robot.Cup(rest); break;
                    case "lead": Robot.Lead(rest); break;
                    case "say": Robot.Tell(); break;
                    // 量字：十种语言、几种屏幕，见 Fit.cs
                    case "fit": StartCoroutine(Fit.Page(rest, eye)); break;
                    case "fitpages": StartCoroutine(Fit.Pages(rest, eye)); break;
                    case "fitnotes": StartCoroutine(Fit.Notes(eye)); break;
                }
            }

            /// <summary>杀球特效一帧要多少时间、多少内存：七套各放一遍，和什么都没有的时候比</summary>
            static void Cost()
            {
                using var fire = new Badie.Scene.Fire();
                using var hits = new Badie.Scene.Hits();
                fire.Look(Camera.allCameras[0]);
                hits.Look(Camera.allCameras[0]);
                float clock = 0;
                (double ms, long bytes) Run(bool on)
                {
                    var was = GC.GetAllocatedBytesForCurrentThread();
                    var watch = System.Diagnostics.Stopwatch.StartNew();
                    for (var i = 0; i < 7 * 60; i++)
                    {
                        clock += 1 / 60f;
                        var (t, kind) = (i % 60, Badie.Scene.Hits.KindOf(Badie.Scene.Fx.Kinds[i / 60]));
                        var at = new Vector3(0, 2.6f, -4);
                        if (on && t == 9 && kind < 0) fire.Strike(-1, at, Vector3.forward, clock, 1, true);
                        if (on && t == 9) hits.Strike(-1, kind, at, Vector3.forward, clock, 1, true);
                        fire.Update(1 / 60f, clock);
                        hits.Update(1 / 60f, clock, at);
                    }
                    return (watch.Elapsed.TotalMilliseconds / 420, GC.GetAllocatedBytesForCurrentThread() - was);
                }
                Run(true);
                var (off, on_) = (Run(false), Run(true));
                Debug.Log($"BADIE 特效一帧 {on_.ms:0.000} 毫秒（没有特效 {off.ms:0.000}），七次杀球一共分配 {on_.bytes} 字节");
            }

            System.Collections.IEnumerator Film(string name, int[] marks)
            {
                // 蓄力 0.15 秒 = 9 帧，碰球在第 9 帧
                var now = 0;
                foreach (var ms in marks)
                {
                    for (var to = 9 + Mathf.RoundToInt(ms * 0.06f); now < to; now++) yield return null;
                    StartCoroutine(Shoot(name + "-" + ms));
                }
            }

            static bool Over() => App.App.One.Bout is { Match: { Done: true } };

            void Lift(string name, Badie.Scene.Person who)
            {
                var lens = new GameObject("lift").AddComponent<Camera>();
                lens.CopyFrom(eye);
                var to = new RenderTexture(eye.pixelWidth, eye.pixelHeight, 24, RenderTextureFormat.ARGBHalf, RenderTextureReadWrite.Linear) { antiAliasing = 4 };
                (lens.targetTexture, lens.clearFlags, lens.backgroundColor, lens.cullingMask, lens.enabled) = (to, CameraClearFlags.SolidColor, default, 1 << 30, false);
                var (glass, plain) = (Badie.Scene.Light.Glass, Badie.Scene.Light.Plain);
                (Badie.Scene.Light.Glass, Badie.Scene.Light.Plain) = (0, true);
                who.Layer(30);
                lens.Render();
                who.Layer(Badie.Scene.CourtPipeline.Shiny);
                (Badie.Scene.Light.Glass, Badie.Scene.Light.Plain) = (glass, plain);
                Poster.Save(to, $"{Arg("-out", "drive")}-{name}.png");
                Destroy(lens.gameObject);
                to.Release();
            }

            System.Collections.IEnumerator Shoot(string name)
            {
                // 后台模式等不到“这一帧画完”，下一帧开头再读
                yield return null;
                var (a, b) = (Read(App.App.Paper), Read(App.App.Film));
                // 界面那张是乘过透明度的；两张在线性空间里叠，和手机上一样
                var to = new float[256];
                for (var i = 0; i < 256; i++) to[i] = Mathf.GammaToLinearSpace(i / 255f);
                var back = new byte[4097];
                for (var i = 0; i < back.Length; i++) back[i] = (byte)Mathf.RoundToInt(255 * Mathf.LinearToGammaSpace(i / 4096f));
                var (p, q) = (a.GetPixels32(), b.GetPixels32());
                for (var i = 0; i < p.Length; i++)
                {
                    var u = q[i];
                    if (u.a == 0) continue;
                    var keep = 1 - u.a / 255f;
                    byte Mix(byte x, byte y) => back[Mathf.Min(4096, (int)((to[x] * keep + to[y]) * 4096 + 0.5f))];
                    p[i] = new Color32(Mix(p[i].r, u.r), Mix(p[i].g, u.g), Mix(p[i].b, u.b), 255);
                }
                a.SetPixels32(p);
                File.WriteAllBytes($"{Arg("-out", "drive")}-{name}.png", a.EncodeToPNG());
                Destroy(a);
                Destroy(b);
                Debug.Log("BADIE 拍了 " + name);
            }
            static Texture2D Read(RenderTexture r)
            {
                var t = new Texture2D(r.width, r.height, TextureFormat.RGBA32, false);
                RenderTexture.active = r;
                t.ReadPixels(new Rect(0, 0, r.width, r.height), 0, 0);
                RenderTexture.active = null;
                return t;
            }
        }
    }
}
