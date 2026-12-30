#if BADIE_CN
using System;
using System.Threading.Tasks;
using Badie.Rules;
using UnityEngine;
using UnityEngine.UIElements;

namespace Badie.App
{
    // 国内版（Editor/Android.cs 打包时开 BADIE_CN）是单机：登录、联机、排行榜、买点数那几个文件整个不编进来，一个网络请求也没有。
    // 别处还叫得到的几个名字在这里，全在这台手机上算

    /// <summary>
    /// 实名认证的位置：过了才有首页。现在是空的，直接放行。
    /// 接的时候在 App 起来之前设好 Check，认证过了、可以玩了就叫给它的那个 Action；没过就别叫，停在外面
    /// </summary>
    public static class RealName
    {
        public static Action<Action> Check;
        public static void Ask(Action then)
        {
            if (Check == null) then();
            else Check(then);
        }
    }

    static class Sync
    {
        static Save Save => App.One.Save;
        public static void Wake(App _) { }
        public static void Sleep() { }
        public static void Back() { }
        public static void Gift() { }
        public static void Finished(Bout _) { }
        public static void Practised(DrillId id, int level, int hits) { }

        /// <summary>买一样：'player:nok'。返回错误文字；这里总是成的（按钮在点数够了才亮）</summary>
        public static Task<string> Buy(string item, int price)
        {
            Save.Points -= price;
            Save.Owned.Add(item);
            Save.Keep();
            return Task.FromResult("");
        }
        public static Task<(Haul Got, string Wrong)> Claim() => Task.FromResult((Dailies.Claim(), ""));
        public static Task<(System.Collections.Generic.List<Drop> Got, string Wrong)> Draw(int count) => Task.FromResult((Dailies.Draw(count), ""));
        /// <summary>第 k 项加一点</summary>
        public static Task<string> Train(int k, int cost)
        {
            Save.Points -= cost;
            Save.Trained[k]++;
            Save.Keep();
            return Task.FromResult("");
        }
    }

    /// <summary>不卖点数</summary>
    static class Shop
    {
        public static bool Open => false;
        public static void Wake() { }
        public static void Back() { }
        public static void Tick(float _) { }
        public static void Go(App app, Action back, int need = 0) { }
    }

    /// <summary>不用登录</summary>
    static class Account
    {
        public static void Ask(App app, Action then, bool named = false) => then();
        public static VisualElement Row(App app) => null;
    }
    static class Native
    {
        public static bool Close() => false;
    }

    public sealed class Online
    {
        public sealed class Aside : VisualElement
        {
            public void Resize(Vector2 size, Rect safe, bool lying) { }
            public bool Blocks(Vector2 at) => false;
        }
        public readonly Aside Side = new() { pickingMode = PickingMode.Ignore };
        public Online(App _) { }
        public void Wake() { }
        public void Sleep() { }
        public void Quit() { }
        public void Look(bool away) { }
        public void Tick(bool playing, bool over) { }
        public void Done(Bout _) { }
    }
}
#endif
