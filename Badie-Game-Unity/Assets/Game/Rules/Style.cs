// 画风开关：默认是潮玩人物、霓虹场馆；启动时带 -style classic 是原来那一套（留着兜底）。对应网页版的 style.ts。
// 要改只能在开场馆之前：模型、材质、场馆都是照它挑的

using System;

namespace Badie.Rules
{
    public static class Style
    {
        public static bool Pop = !Classic();
        /// <summary>人在场上缩小多少：头和鞋都放大了，照真人身高站上去会显得比球场大一号。球拍不跟着缩</summary>
        public static double Size => Pop ? 0.86 : 1;

        static bool Classic()
        {
            var a = Environment.GetCommandLineArgs();
            var i = Array.IndexOf(a, "-style");
            return i >= 0 && i + 1 < a.Length && a[i + 1] == "classic";
        }

        /// <summary>有头像小图的人（art/pop-people），从左到右，和 Crew.cs 的名单一样</summary>
        public static readonly string[] Portraits = { "vivi", "aino", "tom", "nok", "min-jun", "priya", "wei", "freja", "rafi", "haruka", "kai", "miao", "yang", "kirito", "cheng", "wayne", "anders", "zack", "li", "coach" };
    }
}
