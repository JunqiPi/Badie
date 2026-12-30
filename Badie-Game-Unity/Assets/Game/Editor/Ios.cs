using System;
using System.IO;
using UnityEditor;
using UnityEditor.Build;
using UnityEngine;
#if UNITY_IOS
using UnityEditor.iOS.Xcode;
#endif

namespace Badie.Editor
{
    /// <summary>
    /// 导出 Xcode 工程。Windows 上就能导，编译要拿到 Mac 上（.github/workflows/ios-game.yml）。
    /// -buildTarget iOS -executeMethod Badie.Editor.Ios.Build -to 文件夹 -sdk simulator|device -pilot（自动点、自动打的测试包，见 Pilot.cs） -id 包名
    /// 设置全写在这里，不靠编辑器里点：打完 ProjectSettings 不用提交
    /// </summary>
    public static class Ios
    {
        const string Id = "rsvp.badie.game";
        /// <summary>商店里叫 Badminton Together；手机桌面上图标下面最多放得下十来个字母，写全了会变成“Badminton T…”</summary>
        const string Title = "Badminton Together", Label = "Badminton";
        const string Version = "1.0.0";
        /// <summary>开屏的底色：夜紫，和首页的场馆接得上（安卓一样）</summary>
        static readonly Color32 Night = new(0x19, 0x0a, 0x42, 255);

        public static void Build()
        {
#if UNITY_IOS
            Make.Data();
            var to = Arg("-to", "Build/ios");
            var phone = Arg("-sdk", "simulator") == "device";
            var target = NamedBuildTarget.iOS;
            PlayerSettings.SetApplicationIdentifier(target, Arg("-id", Id));
            (PlayerSettings.productName, PlayerSettings.bundleVersion) = (Title, Version);
            // 不放 Unity 的标志，开屏就是一块球场的颜色
            PlayerSettings.SplashScreen.show = PlayerSettings.SplashScreen.showUnityLogo = false;
            // 从屏幕边上往上滑是打高远球：第一下给游戏，再滑一下才回桌面
            PlayerSettings.iOS.deferSystemGesturesMode = UnityEngine.iOS.SystemGestureDeferMode.All;
            PlayerSettings.iOS.hideHomeButton = false;
            PlayerSettings.iOS.requiresFullScreen = true;
            PlayerSettings.statusBarHidden = true;
            Indic.On();
            PlayerSettings.SetScriptingBackend(target, ScriptingImplementation.IL2CPP);
            // 用反射读的几个类写在 Assets/Game/link.xml 里，不会被剥掉
            PlayerSettings.SetManagedStrippingLevel(target, ManagedStrippingLevel.Medium);
            PlayerSettings.stripEngineCode = true;
            PlayerSettings.iOS.sdkVersion = phone ? iOSSdkVersion.DeviceSDK : iOSSdkVersion.SimulatorSDK;
            PlayerSettings.iOS.simulatorSdkArchitecture = AppleMobileArchitectureSimulator.ARM64;
            // Unity 6.4 最低就是 15
            PlayerSettings.iOS.targetOSVersionString = "15.0";
            PlayerSettings.iOS.targetDevice = iOSTargetDevice.iPhoneAndiPad;
            PlayerSettings.iOS.appleEnableAutomaticSigning = false;
            // 不用体感，别让它一直读传感器
            PlayerSettings.accelerometerFrequency = 0;
            // 只横着玩：新流程和界面都是横屏的
            PlayerSettings.defaultInterfaceOrientation = UIOrientation.AutoRotation;
            PlayerSettings.allowedAutorotateToPortrait = PlayerSettings.allowedAutorotateToPortraitUpsideDown = false;
            PlayerSettings.allowedAutorotateToLandscapeLeft = PlayerSettings.allowedAutorotateToLandscapeRight = true;

            var options = new BuildPlayerOptions { scenes = new[] { "Assets/Game/Main.unity" }, locationPathName = to, target = BuildTarget.iOS, options = BuildOptions.None };
            if (Array.IndexOf(Environment.GetCommandLineArgs(), "-pilot") >= 0) options.extraScriptingDefines = new[] { "BADIE_PILOT" };
            var report = BuildPipeline.BuildPlayer(options);
            Debug.Log($"BADIE iOS 导出 {report.summary.result} {report.summary.totalSize / 1e6:0} MB {report.summary.totalErrors} 个错");
            if (report.summary.result != UnityEditor.Build.Reporting.BuildResult.Succeeded) EditorApplication.Exit(1);
            else
            {
                Plist(to + "/Info.plist");
                Dress(to);
                Rights(to);
                IosShop.Setup(to);
            }
#else
            Debug.LogError("BADIE 先切到 iOS：命令里加 -buildTarget iOS");
            EditorApplication.Exit(1);
#endif
        }

#if UNITY_IOS
        static void Plist(string file)
        {
            var p = new PlistDocument();
            p.ReadFromFile(file);
            // 没有这一项，120 赫兹的 iPhone 最多只给 60 帧
            p.root.SetBoolean("CADisableMinimumFrameDurationOnPhone", true);
            // 只用系统自带的加密：上传时不用每次回答
            p.root.SetBoolean("ITSAppUsesNonExemptEncryption", false);
            p.root.SetString("CFBundleDisplayName", Label);
            // 商店页上写支持哪几种语言，手机设置里也能单独给它换语言
            var tongues = p.root.CreateArray("CFBundleLocalizations");
            foreach (var l in new[] { "en", "zh-Hans", "zh-Hant", "ja", "ko", "hi", "th", "vi", "id", "ms" }) tongues.AddString(l);
            p.WriteToFile(file);
        }

        /// <summary>图标、开屏、隐私清单</summary>
        static void Dress(string to)
        {
            const string from = "Assets/Game/Editor/Store/";
            // 一张 1024 的就够，各种大小 Xcode 自己缩
            var icons = to + "/Unity-iPhone/Images.xcassets/AppIcon.appiconset";
            foreach (var f in Directory.GetFiles(icons)) File.Delete(f);
            File.Copy(from + "icon.png", icons + "/icon.png");
            File.WriteAllText(icons + "/Contents.json", "{\"images\":[{\"filename\":\"icon.png\",\"idiom\":\"universal\",\"platform\":\"ios\",\"size\":\"1024x1024\"}],\"info\":{\"author\":\"xcode\",\"version\":1}}");

            foreach (var f in Directory.GetFiles(to, "LaunchScreen-*.storyboard"))
                File.WriteAllText(f, FormattableString.Invariant($@"<?xml version=""1.0"" encoding=""UTF-8""?>
<document type=""com.apple.InterfaceBuilder3.CocoaTouch.Storyboard.XIB"" version=""3.0"" toolsVersion=""22505"" targetRuntime=""iOS.CocoaTouch"" propertyAccessControl=""none"" useAutolayout=""YES"" launchScreen=""YES"" useTraitCollections=""YES"" useSafeAreas=""YES"" colorMatched=""YES"" initialViewController=""go"">
  <dependencies><plugIn identifier=""com.apple.InterfaceBuilder.IBCocoaTouchPlugin"" version=""22504""/></dependencies>
  <scenes><scene sceneID=""one""><objects>
    <viewController id=""go"" sceneMemberID=""viewController"">
      <view key=""view"" contentMode=""scaleToFill"" id=""floor""><rect key=""frame"" x=""0"" y=""0"" width=""393"" height=""852""/>
        <autoresizingMask key=""autoresizingMask"" widthSizable=""YES"" heightSizable=""YES""/>
        <color key=""backgroundColor"" red=""{Night.r / 255f}"" green=""{Night.g / 255f}"" blue=""{Night.b / 255f}"" alpha=""1"" colorSpace=""custom"" customColorSpace=""sRGB""/>
      </view>
    </viewController>
    <placeholder placeholderIdentifier=""IBFirstResponder"" id=""first"" userLabel=""First Responder"" sceneMemberID=""firstResponder""/>
  </objects></scene></scenes>
</document>
"));

            File.Copy(from + "PrivacyInfo.xcprivacy.txt", to + "/PrivacyInfo.xcprivacy", true);
            var file = PBXProject.GetPBXProjectPath(to);
            var p = new PBXProject();
            p.ReadFromFile(file);
            p.AddFileToBuild(p.GetUnityMainTargetGuid(), p.AddFile("PrivacyInfo.xcprivacy", "PrivacyInfo.xcprivacy"));
            p.WriteToFile(file);
        }

        /// <summary>要向苹果申请的几样：苹果登录、点朋友发的链接打开、内购</summary>
        static void Rights(string to)
        {
            var file = PBXProject.GetPBXProjectPath(to);
            var p = new PBXProject();
            p.ReadFromFile(file);
            var c = new ProjectCapabilityManager(file, "Unity-iPhone/game.entitlements", null, p.GetUnityMainTargetGuid());
            c.AddSignInWithApple();
            c.AddAssociatedDomains(new[] { "applinks:badie.rsvp", "webcredentials:badie.rsvp" });
            c.AddInAppPurchase();
            c.WriteToFile();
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
