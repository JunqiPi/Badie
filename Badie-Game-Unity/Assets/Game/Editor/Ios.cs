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
        /// <summary>占位的，只给模拟器用；上架前换成在苹果那边注册的</summary>
        const string Id = "rsvp.badie.game";

        public static void Build()
        {
#if UNITY_IOS
            var to = Arg("-to", "Build/ios");
            var phone = Arg("-sdk", "simulator") == "device";
            var target = NamedBuildTarget.iOS;
            PlayerSettings.SetApplicationIdentifier(target, Arg("-id", Id));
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
            // 竖着、横着都能玩
            PlayerSettings.defaultInterfaceOrientation = UIOrientation.AutoRotation;
            PlayerSettings.allowedAutorotateToPortrait = PlayerSettings.allowedAutorotateToPortraitUpsideDown = true;
            PlayerSettings.allowedAutorotateToLandscapeLeft = PlayerSettings.allowedAutorotateToLandscapeRight = true;

            var options = new BuildPlayerOptions { scenes = new[] { "Assets/Game/Main.unity" }, locationPathName = to, target = BuildTarget.iOS, options = BuildOptions.None };
            if (Array.IndexOf(Environment.GetCommandLineArgs(), "-pilot") >= 0) options.extraScriptingDefines = new[] { "BADIE_PILOT" };
            var report = BuildPipeline.BuildPlayer(options);
            Debug.Log($"BADIE iOS 导出 {report.summary.result} {report.summary.totalSize / 1e6:0} MB {report.summary.totalErrors} 个错");
            if (report.summary.result != UnityEditor.Build.Reporting.BuildResult.Succeeded) EditorApplication.Exit(1);
            else Plist(to + "/Info.plist");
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
            p.WriteToFile(file);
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
