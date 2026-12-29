#if UNITY_IOS
using System.IO;
using UnityEditor.iOS.Xcode;
using UnityEngine;

namespace Badie.Editor
{
    /// <summary>
    /// 内购要的 Xcode 设置。Unity 会把 Plugins/iOS 下的 Shop.swift 放进 UnityFramework，但不写用哪一版 Swift，不写就编不过。
    /// 内购不用开权限（App ID 默认就有），框架目标里也不用、不能用桥接头：Swift 那边只露 C 函数
    /// </summary>
    public static class IosShop
    {
        /// <summary>to：导出的 Xcode 工程文件夹。导出成功以后叫一次</summary>
        public static void Setup(string to)
        {
            var file = PBXProject.GetPBXProjectPath(to);
            var p = new PBXProject();
            p.ReadFromFile(file);
            var (main, framework) = (p.GetUnityMainTargetGuid(), p.GetUnityFrameworkTargetGuid());
            foreach (var target in new[] { main, framework })
            {
                p.SetBuildProperty(target, "SWIFT_VERSION", "5.0");
                p.SetBuildProperty(target, "CLANG_ENABLE_MODULES", "YES");
                // iOS 15 起系统自带 Swift 的运行库，不用打进包里
                p.SetBuildProperty(target, "ALWAYS_EMBED_SWIFT_STANDARD_LIBRARIES", "NO");
            }
            p.AddFrameworkToProject(framework, "StoreKit.framework", false);
            // 万一这个版本的 Unity 只拷了文件、没加进目标
            foreach (var path in Directory.GetFiles(to, "Shop.swift", SearchOption.AllDirectories))
            {
                var inside = path.Substring(to.Length).TrimStart('/', '\\').Replace('\\', '/');
                var guid = p.FindFileGuidByProjectPath(inside) ?? p.FindFileGuidByRealPath(inside);
                if (guid == null)
                {
                    guid = p.AddFile(inside, inside);
                    p.AddFileToBuild(framework, guid);
                    Debug.Log("BADIE Shop.swift 是自己加进工程的");
                }
            }
            p.WriteToFile(file);
        }
    }
}
#endif
