#if BADIE_PILOT && !UNITY_EDITOR
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using UnityEngine;

namespace Badie.App
{
    /// <summary>
    /// 在真的手机、模拟器里自己点、自己打。只有 Ios.Build、Android.Build 加了 -pilot 的包里才有，正式包里一行都没有。步骤从环境变量读：
    /// BADIE_DO = "wait 3; shot home; tap Play; until rally; auto 8; shot rally"，BADIE_SAVE = 几点,打赢到第几级,打到几分。
    /// shot 只说一声“该拍了”，画面放慢，等外面拍好、放一个 名字.done 到 Documents 里再往下走。
    /// watch 秒 = 自己不动，记下真的手指点在哪、换到哪页、打到几拍（手指由 Tools/touch 的界面测试来点），Documents 里有了 watch.done 就往下走。
    /// 每两秒记一次：平均、最慢一帧多少毫秒，声音最响多少
    /// </summary>
    public sealed class Pilot : MonoBehaviour
    {
        static bool Done(string what) => File.Exists(Path.Combine(Application.persistentDataPath, what + ".done"));
#if UNITY_ANDROID
        // 安卓没有环境变量，跟着打开 App 的那一下带进来：adb shell am start -n 包名/com.unity3d.player.UnityPlayerActivity -e BADIE_DO "…"
        static string Env(string name) => Droid.Activity.Call<AndroidJavaObject>("getIntent").Call<string>("getStringExtra", name) ?? "";
#else
        static string Env(string name) => Environment.GetEnvironmentVariable(name) ?? "";
#endif

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.BeforeSceneLoad)]
        static void Before()
        {
            Application.logMessageReceivedThreaded += (text, trace, type) =>
            {
                if (type is LogType.Exception or LogType.Error or LogType.Assert) Debug.Log("BADIE 出错 " + text + "\n" + trace);
            };
            if (Env("BADIE_DO") == "") return;
            Debug.Log($"BADIE 打开 {Time.realtimeSinceStartup:0.0} 秒：Unity 起来了");
            Robot.Prepare("pilot", Env("BADIE_SAVE"));
            DontDestroyOnLoad(new GameObject("pilot", typeof(Pilot)));
        }

        readonly Queue<string> steps = new();
        readonly Robot robot = new();
        readonly float[] heard = new float[1024];
        float left, since, worst, loud;
        int counted;
        bool auto, watching;
        string page;
        int side, mine;
        Func<bool> until;
        string shot;

        void Start()
        {
            Debug.Log($"BADIE 打开 {Time.realtimeSinceStartup:0.0} 秒：首页搭好了");
            foreach (var s in Env("BADIE_DO").Split(';')) if (s.Trim() != "") steps.Enqueue(s.Trim());
            Debug.Log($"BADIE 机器 {SystemInfo.deviceModel} iOS {SystemInfo.operatingSystem} {SystemInfo.graphicsDeviceName} {SystemInfo.graphicsDeviceVersion} 上下反 {SystemInfo.graphicsUVStartsAtTop}");
            Debug.Log($"BADIE 屏幕 {Screen.width}x{Screen.height} {Screen.dpi}dpi {Screen.currentResolution.refreshRateRatio.value:0}Hz 安全区 {Screen.safeArea} 界面 {App.One.Size} 语言 {Application.systemLanguage}/{T.Language}");
            var a = AudioSettings.GetConfiguration();
            Debug.Log($"BADIE 声音 {AudioSettings.outputSampleRate} 一次 {a.dspBufferSize} 格 {a.speakerMode}");
        }

        void Measure()
        {
            var t = Time.unscaledDeltaTime;
            (since, worst, counted) = (since + t, Mathf.Max(worst, t), counted + 1);
            AudioListener.GetOutputData(heard, 0);
            foreach (var x in heard) loud = Mathf.Max(loud, Mathf.Abs(x));
            if (since < 2) return;
            Debug.Log($"BADIE 帧 {App.One.Where ?? "比赛"} {counted / since:0} 帧每秒，平均 {since / counted * 1000:0.0} 毫秒，最慢 {worst * 1000:0.0}，声音 {loud:0.000} {(App.One.Stage.Sound as Badie.Sound.Sound)?.Health}");
            (since, worst, counted, loud) = (0, 0, 0, 0);
        }

        void Watch()
        {
            var where = App.One.Where ?? "比赛";
            if (where != page) Debug.Log($"BADIE 页 {page} → {where}");
            page = where;
            for (var i = 0; i < Input.touchCount; i++)
                if (Input.GetTouch(i) is { phase: TouchPhase.Began } t) Debug.Log($"BADIE 手指 {t.position.x / Screen.width:0.00},{1 - t.position.y / Screen.height:0.00}");
            var now = App.One.Bout?.Match.Hitter ?? 0;
            if (now == 1 && side != 1) Debug.Log($"BADIE 我打到第 {++mine} 拍");
            side = now;
        }

        void LateUpdate()
        {
            Measure();
            if (watching) Watch();
            if (auto) robot.Play(Time.unscaledDeltaTime);
            robot.Point(Time.unscaledDeltaTime);
            if (shot != null)
            {
                if (!Done(shot) && (left -= Time.unscaledDeltaTime) > 0) return;
                shot = null;
                App.Step = 0;
            }
            else if (left > 0)
            {
                left -= Time.unscaledDeltaTime;
                if (until != null && until()) left = 0;
                else if (left <= 0 && until != null) Debug.Log("BADIE 出错 等太久了");
                if (left > 0) return;
                until = null;
            }
            if (steps.Count == 0)
            {
                Debug.Log("BADIE 点完了");
                enabled = false;
                return;
            }
            var step = steps.Dequeue();
            var at = step.IndexOf(' ');
            var (what, rest) = at < 0 ? (step, "") : (step[..at], step[(at + 1)..].Trim());
            Debug.Log("BADIE 做 " + step);
            float Seconds() => float.Parse(rest, CultureInfo.InvariantCulture);
            switch (what)
            {
                case "wait": (left, auto) = (Seconds(), false); break;
                case "auto": (left, auto, robot.Corners, robot.Deep) = (Seconds(), true, false, false); break;
                case "deep": (left, auto, robot.Corners, robot.Deep) = (Seconds(), true, true, true); break;
                // 一直调动对面：右后场、左前场来回
                case "corners": (left, auto, robot.Corners, robot.Deep) = (Seconds(), true, true, false); break;
                case "watch":
                    (left, auto, watching) = (Seconds(), false, true);
                    until = () => Done("watch");
                    break;
                // 自己打，打到出现这个为止：taught 走完新手关 | rally 来回了几拍 | cut 杀球特写 | over 出了成绩单 | trained 练完一项
                case "until":
                    (left, auto) = (420, true);
                    var from = Time.unscaledTime;
                    until = rest switch
                    {
                        "taught" => () => App.One.Bout is { Course: null },
                        "rally" => () => App.One.Bout is { Match: { Phase: Badie.Rules.Phase.Rally, Hitter: 1 } } && Time.unscaledTime - from > 3,
                        "cut" => () => App.One.Hud.Cutting,
                        "over" => () => App.One.Where is "Over" or "Placed" or "Outcome",
                        "trained" => () => App.One.Where == "Report",
                        _ => throw new ArgumentException(rest),
                    };
                    break;
                case "shot":
                    (shot, left) = (rest, 25);
                    App.Step = 0.001f;
                    Debug.Log("BADIE 拍 " + rest);
#if UNITY_STANDALONE
                    // 电脑上自己拍，存到 BADIE_OUT 这个文件夹
                    ScreenCapture.CaptureScreenshot(Path.Combine(Env("BADIE_OUT"), rest + ".png"));
                    left = 0.6f;
#endif
                    break;
                case "tap":
                    if (!Robot.Tap(rest)) Debug.Log("BADIE 出错 没找到按钮 " + rest);
                    left = 0.1f;
                    break;
                case "press":
                    var xy = Array.ConvertAll(rest.Split(','), s => float.Parse(s, CultureInfo.InvariantCulture));
                    if (!Robot.Press(new Vector2(xy[0], xy[1]))) Debug.Log("BADIE 出错 这里没有按钮 " + rest);
                    left = 0.1f;
                    break;
                case "turn":
                    Screen.orientation = rest switch { "left" => ScreenOrientation.LandscapeLeft, "right" => ScreenOrientation.LandscapeRight, _ => ScreenOrientation.Portrait };
                    left = 1.5f;
                    break;
                // 直接练一项：drill leap 2
                case "drill":
                    App.One.Practise((Badie.Rules.DrillId)Enum.Parse(typeof(Badie.Rules.DrillId), rest.Split(' ')[0], true), int.Parse(rest.Split(' ')[1]));
                    left = 0.1f;
                    break;
                case "hold":
                case "slide":
                    Vector2 V(int i)
                    {
                        var p = Array.ConvertAll(rest.Split(' ')[i].Split(','), s => float.Parse(s, CultureInfo.InvariantCulture));
                        return new Vector2(p[0], p[1]);
                    }
                    left = what == "hold" ? robot.Press(V(0), float.Parse(rest.Split(' ')[1], CultureInfo.InvariantCulture)) : robot.Slide(V(0), V(1));
                    break;
                case "cup": Robot.Cup(rest); break;
                case "lead": Robot.Lead(rest); break;
                case "quit": Application.Quit(); break;
                case "say": Robot.Tell(); break;
                default: Debug.Log("BADIE 出错 不认识这一步 " + step); break;
            }
        }
    }
}
#endif
