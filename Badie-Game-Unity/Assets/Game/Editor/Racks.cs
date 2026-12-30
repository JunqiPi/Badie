using System;
using System.IO;
using Badie.Rules;
using Badie.Scene;
using UnityEngine;

namespace Badie.Editor
{
    /// <summary>
    /// 把每一把球拍的画像拍下来，排成一张看。-executeMethod Badie.Editor.Racks.Print
    /// -who "phoenix,jade"（不写就全拍） -high 每把多少像素高 -across 一排几把 -turn 转多少度 -out 存成哪个文件
    /// </summary>
    public static class Racks
    {
        static string Arg(string name, string or)
        {
            var a = Environment.GetCommandLineArgs();
            var i = Array.IndexOf(a, name);
            return i >= 0 && i + 1 < a.Length ? a[i + 1] : or;
        }

        public static void Print()
        {
            var ids = Arg("-who", "");
            var list = ids == "" ? KitRules.Rackets : Array.ConvertAll(ids.Split(','), KitRules.RacketOf);
            var (high, across, turn) = (int.Parse(Arg("-high", "700")), Mathf.Min(int.Parse(Arg("-across", "8")), list.Length), float.Parse(Arg("-turn", "-20")));
            using var gear = new Gear(new Props(Resources.Load<TextAsset>(Style.Pop ? "art/props-pop" : "art/props").bytes));
            var one = Portrait.Paper(high);
            var (w, rows) = (one.width, (list.Length + across - 1) / across);
            var sheet = new Texture2D(w * across, high * rows, TextureFormat.RGBA32, false);
            var clock = System.Diagnostics.Stopwatch.StartNew();
            for (var i = 0; i < list.Length; i++)
            {
                Portrait.Take(one, list[i], StringRules.CordOf("house").Color, turn);
                RenderTexture.active = one;
                sheet.ReadPixels(new Rect(0, 0, w, high), i % across * w, (rows - 1 - i / across) * high);
                RenderTexture.active = null;
                var m = gear.Frame(list[i].Form);
                Debug.Log($"BADIE {list[i].Id} 场上 {m.vertexCount} 点，画像 {gear.Frame(list[i].Form, true).vertexCount} 点，{clock.Elapsed.TotalMilliseconds:0} 毫秒");
                clock.Restart();
            }
            File.WriteAllBytes(Arg("-out", "rackets.png"), sheet.EncodeToPNG());
            Debug.Log("BADIE 拍好了");
        }
    }
}
