using System;
using System.IO;
using UnityEditor;
using UnityEditor.Build;
using UnityEngine;
#if UNITY_ANDROID
using System.Linq;
using System.Text.RegularExpressions;
using System.Xml.Linq;
using UnityEditor.Android;
using UnityEngine.Rendering;
#endif

namespace Badie.Editor
{
    /// <summary>
    /// 打安卓的 APK，先上 TapTap：
    /// -buildTarget Android -executeMethod Badie.Editor.Android.Build -to 文件.apk -flavor global|cn -code 第几版（每次上传都要比上次大） -pilot（自动点、自动打的测试包，见 Pilot.cs）
    /// global：国际版，和 iPhone 一样的功能。cn：国内版，单机，开着 BADIE_CN 编（见 App/Alone.cs），连上网的权限都没有。
    /// 现在用的是调试签名，上架前换正式的。设置全写在这里：打完 ProjectSettings 不用提交
    /// </summary>
    public static class Android
    {
        const string Id = "rsvp.badie.game";
        /// <summary>手机桌面上图标下面的名字。国内版的名字还没定</summary>
        const string Label = "Badminton", LabelCn = "一起打羽毛球";
        const string Version = "1.0.0";
        /// <summary>开屏的底色：夜紫，和首页的场馆接得上</summary>
        const string Night = "#190a42";

        static bool cn;

        public static void Build()
        {
#if UNITY_ANDROID
            Make.Data();
            var to = Arg("-to", "Build/badie.apk");
            cn = Arg("-flavor", "global") == "cn";
            var target = NamedBuildTarget.Android;
            PlayerSettings.SetApplicationIdentifier(target, cn ? Id + ".cn" : Id);
            (PlayerSettings.productName, PlayerSettings.bundleVersion, PlayerSettings.Android.bundleVersionCode) = (cn ? LabelCn : Label, Version, int.Parse(Arg("-code", "1")));
            // 不放 Unity 的标志
            PlayerSettings.SplashScreen.show = PlayerSettings.SplashScreen.showUnityLogo = false;
            PlayerSettings.statusBarHidden = true;
            Indic.On();
            PlayerSettings.SetScriptingBackend(target, ScriptingImplementation.IL2CPP);
            // 用反射读的几个类写在 Assets/Game/link.xml 里，不会被剥掉
            PlayerSettings.SetManagedStrippingLevel(target, ManagedStrippingLevel.Medium);
            PlayerSettings.stripEngineCode = true;
            PlayerSettings.Android.targetArchitectures = AndroidArchitecture.ARM64;
            PlayerSettings.Android.minSdkVersion = AndroidSdkVersions.AndroidApiLevel25;
            PlayerSettings.Android.targetSdkVersion = (AndroidSdkVersions)36;
            // 观众、人物的着色器要 GLES 3.1；有 Vulkan 的先用 Vulkan
            PlayerSettings.SetUseDefaultGraphicsAPIs(BuildTarget.Android, false);
            PlayerSettings.SetGraphicsAPIs(BuildTarget.Android, new[] { GraphicsDeviceType.Vulkan, GraphicsDeviceType.OpenGLES3 });
            PlayerSettings.openGLRequireES31 = true;
            // 画面由自己的管线直接画到屏幕上，不会帮着转
            PlayerSettings.vulkanEnablePreTransform = false;
            PlayerSettings.Android.optimizedFramePacing = true;
            // 新的“预览式返回”不把返回键交给游戏；旧的窗口不用再带几个 androidx 的库
            PlayerSettings.Android.predictiveBackSupport = false;
            PlayerSettings.Android.applicationEntry = AndroidApplicationEntry.Activity;
            // 画到挖孔、刘海底下，按钮让开的是 Screen.safeArea
            PlayerSettings.Android.renderOutsideSafeArea = true;
            PlayerSettings.Android.startInFullscreen = true;
            PlayerSettings.Android.preferredInstallLocation = AndroidPreferredInstallLocation.Auto;
            PlayerSettings.Android.forceInternetPermission = false;
            PlayerSettings.Android.androidIsGame = true;
            PlayerSettings.Android.androidTVCompatibility = false;
            PlayerSettings.Android.splitApplicationBinary = false;
            PlayerSettings.Android.useCustomKeystore = false;
            EditorUserBuildSettings.buildAppBundle = false;
            EditorUserBuildSettings.exportAsGoogleAndroidProject = false;
            // 不用体感，别让它一直读传感器
            PlayerSettings.accelerometerFrequency = 0;
            // 竖着、横着都能玩
            PlayerSettings.defaultInterfaceOrientation = UIOrientation.AutoRotation;
            PlayerSettings.allowedAutorotateToPortrait = PlayerSettings.allowedAutorotateToPortraitUpsideDown = true;
            PlayerSettings.allowedAutorotateToLandscapeLeft = PlayerSettings.allowedAutorotateToLandscapeRight = true;
            // 分享、人机验证的 Java 只有国际版带
            ((PluginImporter)AssetImporter.GetAtPath("Assets/Game/Plugins/Android/Net.java")).SetIncludeInBuildDelegate(_ => !cn);

            Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(to)));
            var options = new BuildPlayerOptions { scenes = new[] { "Assets/Game/Main.unity" }, locationPathName = to, target = BuildTarget.Android, options = BuildOptions.CompressWithLz4HC };
            options.extraScriptingDefines = new[] { cn ? "BADIE_CN" : null, Array.IndexOf(Environment.GetCommandLineArgs(), "-pilot") >= 0 ? "BADIE_PILOT" : null }.Where(x => x != null).ToArray();
            var report = BuildPipeline.BuildPlayer(options);
            var good = report.summary.result == UnityEditor.Build.Reporting.BuildResult.Succeeded;
            Debug.Log($"BADIE 安卓{(cn ? "国内版" : "国际版")} {report.summary.result} {(good ? new FileInfo(to).Length / 1e6 : 0):0.0} MB {report.summary.totalErrors} 个错 {report.summary.totalTime.TotalSeconds:0} 秒");
            if (!good) EditorApplication.Exit(1);
#else
            Debug.LogError("BADIE 先切到安卓：命令里加 -buildTarget Android");
            EditorApplication.Exit(1);
#endif
        }

#if UNITY_ANDROID
        static readonly XNamespace A = "http://schemas.android.com/apk/res/android", Tools = "http://schemas.android.com/tools";

        /// <summary>Unity 写好 Gradle 工程、还没编的时候：清单、图标、开屏</summary>
        sealed class Dress : IPostGenerateGradleAndroidProject
        {
            public int callbackOrder => 0;
            public void OnPostGenerateGradleAndroidProject(string library)
            {
                var launcher = Path.Combine(library, "../launcher/src/main");
                Manifest(Path.Combine(launcher, "AndroidManifest.xml"));
                if (!cn) Web(Path.Combine(library, "src/main/AndroidManifest.xml"));
                Icons(launcher + "/res");
                Splash(library + "/src/main/res");
            }
        }

        static void Manifest(string file)
        {
            var doc = XDocument.Load(file);
            var root = doc.Root;
            void Permit(string name, bool keep)
            {
                var x = new XElement("uses-permission", new XAttribute(A + "name", "android.permission." + name));
                if (!keep) x.Add(new XAttribute(Tools + "node", "remove"));
                root.Add(x);
            }
            Permit("VIBRATE", true);
            // 国内版不上网：别的库带进来的也去掉
            if (cn) foreach (var p in new[] { "INTERNET", "ACCESS_NETWORK_STATE", "ACCESS_WIFI_STATE" }) Permit(p, false);
            var app = root.Element("application");
            // 登录的令牌在应用自己的文件夹里，别跟着备份跑到别处
            app.SetAttributeValue(A + "allowBackup", "false");
            app.SetAttributeValue(A + "fullBackupContent", "false");
            doc.Save(file);
        }

        /// <summary>要联网的：人机验证的网页；点朋友发的链接直接打开游戏，这个要等网站的 assetlinks.json 里加上正式签名才生效，在那以前还是开网页</summary>
        static void Web(string file)
        {
            var doc = XDocument.Load(file);
            XElement Named(string tag, string name) => new(tag, new XAttribute(A + "name", "android.intent." + name));
            var activity = doc.Descendants("activity").First();
            // 人机验证是一张网页，要显卡来画；游戏自己画在另一层上，不受影响
            activity.SetAttributeValue(A + "hardwareAccelerated", "true");
            activity.Add(new XElement("intent-filter", new XAttribute(A + "autoVerify", "true"), Named("action", "action.VIEW"), Named("category", "category.DEFAULT"), Named("category", "category.BROWSABLE"),
                new XElement("data", new XAttribute(A + "scheme", "https"), new XAttribute(A + "host", "badie.rsvp"), new XAttribute(A + "pathPrefix", "/arena"))));
            doc.Save(file);
        }

        /// <summary>
        /// 一张 1024 的图标缩成各种大小。安卓 8 起图标分两层、由手机自己裁成圆的方的：
        /// 看得见的只有中间三分之二，原图放在那里，四周把边上的颜色接出去
        /// </summary>
        static void Icons(string res)
        {
            var from = new Texture2D(2, 2);
            from.LoadImage(File.ReadAllBytes("Assets/Game/Editor/Store/icon.png"));
            foreach (var (name, scale) in new[] { ("mdpi", 1f), ("hdpi", 1.5f), ("xhdpi", 2f), ("xxhdpi", 3f), ("xxxhdpi", 4f) })
            {
                var folder = $"{res}/mipmap-{name}";
                Directory.CreateDirectory(folder);
                Shrink(from, (int)(48 * scale), 0, folder + "/app_icon.png");
                Shrink(from, (int)(108 * scale), 1 / 6f, folder + "/badie_icon.png");
            }
            Directory.CreateDirectory(res + "/mipmap-anydpi-v26");
            foreach (var name in new[] { "app_icon", "app_icon_round" })
                File.WriteAllText($"{res}/mipmap-anydpi-v26/{name}.xml", "<?xml version=\"1.0\" encoding=\"utf-8\"?>\n<adaptive-icon xmlns:android=\"http://schemas.android.com/apk/res/android\">\n    <background android:drawable=\"@mipmap/badie_icon\"/>\n    <foreground android:drawable=\"@android:color/transparent\"/>\n</adaptive-icon>\n");
            UnityEngine.Object.DestroyImmediate(from);
        }
        /// <summary>edge：四周各留几分之几，用最边上的颜色填</summary>
        static void Shrink(Texture2D from, int size, float edge, string file)
        {
            var (source, n, to) = (from.GetPixels32(), from.width, new Color32[size * size]);
            var step = n / (size * (1 - 2 * edge));
            for (var y = 0; y < size; y++)
                for (var x = 0; x < size; x++)
                {
                    // 这一格盖住原图的那一块取平均
                    var (r, g, b, count) = (0, 0, 0, 0);
                    var (left, low) = ((x - size * edge) * step, (y - size * edge) * step);
                    for (var j = Mathf.FloorToInt(low); j < Mathf.Max(low + 1, low + step); j++)
                        for (var i = Mathf.FloorToInt(left); i < Mathf.Max(left + 1, left + step); i++)
                        {
                            var c = source[Mathf.Clamp(j, 0, n - 1) * n + Mathf.Clamp(i, 0, n - 1)];
                            (r, g, b, count) = (r + c.r, g + c.g, b + c.b, count + 1);
                        }
                    to[y * size + x] = new Color32((byte)(r / count), (byte)(g / count), (byte)(b / count), 255);
                }
            var t = new Texture2D(size, size, TextureFormat.RGB24, false);
            t.SetPixels32(to);
            File.WriteAllBytes(file, t.EncodeToPNG());
            UnityEngine.Object.DestroyImmediate(t);
        }

        /// <summary>打开那一下的底色</summary>
        static void Splash(string res)
        {
            foreach (var file in Directory.GetFiles(res, "*.xml", SearchOption.AllDirectories))
            {
                var text = File.ReadAllText(file);
                var now = Regex.Replace(text.Replace("<item name=\"android:windowBackground\">@android:color/black</item>", "<item name=\"android:windowBackground\">@color/staticSplashScreenBackgroundColor</item>"),
                    "(name=\"staticSplashScreenBackgroundColor\">)[^<]*", "${1}" + Night);
                if (now != text) File.WriteAllText(file, now);
            }
        }
#endif

        static string Arg(string name, string or)
        {
            var a = Environment.GetCommandLineArgs();
            var i = Array.IndexOf(a, name);
            return i >= 0 && i + 1 < a.Length ? a[i + 1] : or;
        }
    }
}
