using System;
using System.Reflection;
using UnityEditor;
using UnityEngine;

namespace Badie.Editor
{
    /// <summary>印地文要连写，得开 UI Toolkit 的新排字器，它要一份 4.6 MB 的 ICU 数据挂在面板设置上。开关藏在编辑器里，没有公开的接口</summary>
    public static class Indic
    {
        public static void On()
        {
            var t = Type.GetType("UnityEditor.UIElements.UIToolkitProjectSettings, UnityEditor.UIElementsModule");
            var p = t?.GetProperty("enableAdvancedText", BindingFlags.Static | BindingFlags.Public | BindingFlags.NonPublic);
            if (p == null) throw new Exception("找不到新排字器的开关，换了 Unity 版本？");
            p.SetValue(null, true);
            var panel = AssetDatabase.LoadAssetAtPath<UnityEngine.UIElements.PanelSettings>("Assets/Game/Resources/ui/Panel.asset");
            var f = typeof(UnityEngine.UIElements.PanelSettings).GetField("m_ICUDataAsset", BindingFlags.Instance | BindingFlags.NonPublic);
            Debug.Log($"BADIE 新排字器 {p.GetValue(null)}，ICU {(f?.GetValue(panel) as TextAsset)?.name ?? "没挂上"}");
        }
    }
}
