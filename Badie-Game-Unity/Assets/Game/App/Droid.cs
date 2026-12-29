#if UNITY_ANDROID && !UNITY_EDITOR
using UnityEngine;
using UnityEngine.Android;

namespace Badie.App
{
    /// <summary>安卓的系统功能：Plugins/Android/Phone.java</summary>
    static class Droid
    {
        static readonly AndroidJavaClass phone = new("rsvp.badie.play.Phone");
        public static AndroidJavaObject Activity => AndroidApplication.currentActivity;

        public static void Ready() => phone.CallStatic("ready", Activity);
        public static void Buzz(float hard, float sharp, float tail) => phone.CallStatic("buzz", hard, sharp, tail);
        /// <summary>屏幕开到最快，最多这么多赫兹</summary>
        public static void Smooth(float top) => phone.CallStatic("smooth", Activity, top);
        public static void Home() => phone.CallStatic("home", Activity);

        static AndroidJavaObject Locale => new AndroidJavaClass("java.util.Locale").CallStatic<AndroidJavaObject>("getDefault");
        /// <summary>手机的语言、地区：两个字母</summary>
        public static string Language => Locale.Call<string>("getLanguage");
        public static string Country => Locale.Call<string>("getCountry");
    }
}
#endif
