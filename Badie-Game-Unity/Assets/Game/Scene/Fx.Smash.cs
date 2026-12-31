// 杀球特效一共七套，这里只管名字和挥拍弧光的颜色。火画在 Fire.cs，其余六套画在 Hits.cs。为什么这么做见 docs/smash-effects.md

using System;
using Badie.Draw;
using UnityEngine;

namespace Badie.Scene
{
    public sealed partial class Fx
    {
        /// <summary>和 Racket.Burst 对应，空的是普通杀球</summary>
        public static readonly string[] Kinds = { "", "flame", "bolt", "petal", "frost", "ink", "star" };
        public static int KindOf(string burst) => Math.Max(0, Array.IndexOf(Kinds, burst ?? ""));

        /// <summary>每一套的主色</summary>
        static readonly string[] Glows = { "#ffe9a8", "#ffb01f", "#ffe62e", "#ff86b4", "#62c4ff", "#46e6ac", "#ff4fb0" };
        /// <summary>挥拍的弧光跟着这一套走</summary>
        public static Color Glow(int kind) => Paint.Of(Glows[kind]);
    }
}
