using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using Badie.App;
using Badie.Rules;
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

        /// <summary>打一个能双击玩的 Windows 版，用来在电脑上试：-to 文件夹</summary>
        public static void Build()
        {
            PlayerSettings.fullScreenMode = FullScreenMode.Windowed;
            (PlayerSettings.defaultScreenWidth, PlayerSettings.defaultScreenHeight) = (468, 1013);
            PlayerSettings.resizableWindow = true;
            PlayerSettings.runInBackground = true;
            var report = BuildPipeline.BuildPlayer(new[] { Scene }, Arg("-to", "Build") + "/Badie.exe", BuildTarget.StandaloneWindows64, BuildOptions.None);
            Debug.Log($"BADIE 打包 {report.summary.result} {report.summary.totalSize / 1e6:0} MB {report.summary.totalErrors} 个错");
        }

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
            App.App.Slot = "drive";
            App.App.Seed = uint.Parse(Arg("-seed", "7"));
            App.App.Tongue = Arg("-lang", "zh-Hans");
            App.App.Step = 1 / 60f;
            PlayerPrefs.DeleteKey("drive");
            var s = Arg("-save", "");
            if (s == "") return;
            // 打过一阵的人：几点,打赢到第几级,打到几分
            var n = Array.ConvertAll(s.Split(','), int.Parse);
            var save = new Save("drive") { Points = n[0], Taught = true, Aimed = 9, Tips = 99 };
            for (var i = 1; i <= n[1]; i++) save.Progress = ProgressRules.Won(save.Progress, i, 11, 7);
            (save.Progress.Smash, save.Progress.Rally) = (214, 9);
            if (n.Length > 2) save.Target = n[2];
            save.Keep();
        }

        /// <summary>跑起来以后 -do 里的步骤才动</summary>
        public static void Drive()
        {
            EditorSceneManager.OpenScene(Scene);
            EditorApplication.EnterPlaymode();
        }

        /// <summary>照着步骤点。一步一行：
        /// wait 秒 | shot 名字 | tap 英文原文 | press x,y | drag x,y x,y | auto 秒（自己打）| until over（打完）| until page（出成绩单，中间不画）| say（把界面上的字都打出来）</summary>
        sealed class Driver : MonoBehaviour
        {
            readonly Queue<string> steps = new();
            float left;
            bool auto, untilOver, untilPage;
            int frame, finger = 1;
            uint luck = 99;
            float lastSwing;
            int hits;
            Camera eye;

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
                if (frame < 3) return;
                if (auto) Bot();
                if (left > 0)
                {
                    left -= App.App.Step;
                    if (untilOver && (untilPage ? App.App.One.Where == "Over" : Over()))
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
                var step = steps.Dequeue();
                var (what, rest) = step.IndexOf(' ') is var at && at < 0 ? (step, "") : (step[..at], step[(at + 1)..].Trim());
                static float F(string s) => float.Parse(s, CultureInfo.InvariantCulture);
                static Vector2 V(string s) => new(F(s.Split(',')[0]), F(s.Split(',')[1]));
                switch (what)
                {
                    case "wait": left = F(rest); break;
                    case "auto": (left, auto) = (F(rest), true); break;
                    case "until":
                        (left, auto, untilOver, untilPage) = (600, true, true, rest == "page");
                        // 等打完的时候不用画，快几倍
                        eye.enabled = false;
                        break;
                    case "shot": StartCoroutine(Shoot(rest)); left = 0.05f; break;
                    case "tap":
                        if (!Tap(T.Say(rest)) && !Tap(rest)) Debug.Log("BADIE 出错 没找到按钮 " + rest);
                        left = 0.05f;
                        break;
                    case "press":
                        var e = Root.panel.Pick(V(rest));
                        for (; e != null; e = e.parent) if (e is Slab s && s.Poke()) break;
                        if (e == null) Debug.Log("BADIE 出错 这里没有按钮 " + rest);
                        left = 0.05f;
                        break;
                    case "drag":
                        var two = rest.Split(' ');
                        Swipe(V(two[0]), V(two[1]));
                        left = 0.05f;
                        break;
                    case "say": Tell(Root, 0); break;
                }
            }

            static VisualElement Root => App.App.One.Hud.parent;
            static bool Over() => App.App.One.Bout is { Match: { Done: true } };

            static bool Tap(string text)
            {
                Slab found = null;
                Root.Query<Label>().ForEach(l =>
                {
                    if (found != null || l.text != text) return;
                    for (VisualElement e = l; e != null; e = e.parent) if (e.resolvedStyle.display == DisplayStyle.None) return;
                    for (VisualElement e = l; e != null; e = e.parent) if (e is Slab s && s.CanPoke) { found = s; return; }
                });
                return found != null && found.Poke();
            }

            static void Tell(VisualElement e, int deep)
            {
                if (e.resolvedStyle.display == DisplayStyle.None) return;
                if (e is Label { text: not "" } l) Debug.Log($"BADIE 字 {l.worldBound.x:0},{l.worldBound.y:0} {l.worldBound.width:0}x{l.worldBound.height:0} {l.text}");
                foreach (var c in e.Children()) Tell(c, deep + 1);
            }

            void Swipe(Vector2 from, Vector2 to)
            {
                var q = App.App.One.Touches.Fake;
                var id = finger++;
                q.Enqueue(new Touches.Finger { Id = id, Phase = TouchPhase.Began, At = from });
                if (to != from) q.Enqueue(new Touches.Finger { Id = id, Phase = TouchPhase.Moved, At = to });
                q.Enqueue(new Touches.Finger { Id = id, Phase = TouchPhase.Ended, At = to });
            }

            float Luck() => (luck = luck * 1664525 + 1013904223) / 4294967296f;

            /// <summary>替玩家打：到点了滑一下，偶尔用小球场选落点、起跳</summary>
            void Bot()
            {
                var app = App.App.One;
                if (app.Bout is not { Paused: false } b) return;
                var m = b.Match;
                var mid = app.Size * 0.5f;
                lastSwing += App.App.Step;
                if (m.Phase == Phase.Ready && m.Server == 1 && m.Wait <= 0 && m.Serving == null && lastSwing > 1.2f)
                {
                    lastSwing = 0;
                    Swipe(mid, Luck() < 0.5f ? mid : mid - new Vector2(0, 60));
                }
                if (m.Phase != Phase.Rally || m.Hitter != -1 || m.Due is not { } due || m.Me.Contact is not { } c || lastSwing < 0.3f) return;
                if (due > 0.03 + Luck() * 0.05) return;
                lastSwing = 0;
                hits++;
                var pad = app.Hud.Pad.worldBound;
                if (hits % 2 == 0 && app.Hud.Pad.Shown() && pad.width > 0) Swipe(pad.position + pad.size * new Vector2(Luck() < 0.5f ? 0.15f : 0.85f, Luck()), pad.center);
                var high = c.P.Y > 2 && Luck() < 0.8f;
                Swipe(mid, high ? mid + new Vector2(Luck() * 30 - 15, 70) : Luck() < 0.3f ? mid : mid + new Vector2(Luck() * 40 - 20, -70));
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
