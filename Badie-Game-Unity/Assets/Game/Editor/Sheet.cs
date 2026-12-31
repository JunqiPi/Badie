using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using Badie.Motion;
using Badie.Rules;
using Badie.Scene;
using UnityEngine;

namespace Badie.Editor
{
    /// <summary>
    /// 拼图：一格一个人站着，看体型、发型、手臂。-executeMethod Badie.Editor.Sheet.Print
    /// -list "who=priya t=0.4; height=1.9 weight=1 front=curtain back=long near=1; …" -cols 6 -size 1800x1200 -out 前缀
    /// 每格：who 球员，height 和滑杆（写了 height 就从标准身材算起），front back streak hair skin cut 头发和颜色，
    /// t 从哪边看（弧度，0 是正面），near=1 看头，left=1 左手，own=1 第一视角的手臂，lift 手臂往前抬多少（弧度），lite=1 省面数的模型，
    /// dance=monkey at=1.5 不站着，跳到这支舞的第几秒（头发一路跟着甩过来）
    /// </summary>
    public static class Sheet
    {
        static string Arg(string name, string or)
        {
            var a = Environment.GetCommandLineArgs();
            var i = Array.IndexOf(a, name);
            return i >= 0 && i + 1 < a.Length ? a[i + 1] : or;
        }
        static double Number(string s) => double.Parse(s, CultureInfo.InvariantCulture);

        /// <summary>"who=you front=spiky t=0.4" → 一样一样</summary>
        internal static Dictionary<string, string> Row(string x)
        {
            var o = new Dictionary<string, string>();
            foreach (var p in x.Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries)) o[p.Split('=')[0]] = p.Split('=')[1];
            return o;
        }
        internal static Look LookOf(Dictionary<string, string> o)
        {
            var l = o.TryGetValue("who", out var who) && who == "girl" ? CrewRules.Girl.Copy() : RosterRules.PlayerOf(who ?? "you").Look.Copy();
            (l.Name, l.Number) = ("Test", "7");
            foreach (var (k, v) in o)
                switch (k)
                {
                    case "front": l.Front = v; break;
                    case "back": l.Back = v; break;
                    case "streak": l.Streak = v; break;
                    case "top": l.Top = v; break;
                    case "bottom": l.Bottom = v; break;
                    case "legwear": l.Legs = v; break;
                    case "eye": l.Eye = v; break;
                    case "shirt": l.Shirt = v; break;
                    case "trim": l.Trim = v; break;
                    case "shorts": l.Shorts = v; break;
                    case "stripe": l.Stripe = v; break;
                    case "hose": l.Hose = v; break;
                    case "pad": l.Pad = v; break;
                    case "shoes": l.Shoes = v; break;
                    case "accent": l.Accent = v; break;
                    case "hair": l.Hair = v; break;
                    case "skin": l.Skin = v; break;
                    case "cut": l.Cut = v; break;
                    case "height":
                        l.Height = Number(v);
                        l.Shape = default;
                        break;
                }
            foreach (var (k, v) in o) if (k != "height" && Enum.TryParse<BodyPart>(k, true, out var part)) l.Shape[part] = Number(v);
            return l;
        }

        public static void Print()
        {
            var rows = Array.ConvertAll(Arg("-list", "t=0.4").Split(';'), Row);
            var size = Array.ConvertAll(Arg("-size", "1800x1200").Split('x'), int.Parse);
            var cols = int.Parse(Arg("-cols", "6"));
            int w = size[0] / cols, h = size[1] / ((rows.Length + cols - 1) / cols);
            var camera = new GameObject("eye").AddComponent<Camera>();
            var paper = new RenderTexture(w, h, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB) { antiAliasing = 4 };
            camera.targetTexture = paper;
            camera.clearFlags = CameraClearFlags.SolidColor;
            camera.backgroundColor = new Color32(0x1f, 0xa9, 0x7b, 255);
            (camera.fieldOfView, camera.nearClipPlane, camera.farClipPlane) = (20, 0.05f, 100);
            // 只有人：没有影子、倒影、雾
            (Badie.Scene.Light.Plain, Badie.Scene.Light.Glass, Badie.Scene.Light.Ink, Badie.Scene.Light.Range) = (true, 0, 1, new Vector2(50, 90));
            using var skin = new Skin(n => Resources.Load<TextAsset>("game/" + n).bytes);
            using var gear = new Gear(new Props(Resources.Load<TextAsset>(Style.Pop ? "art/props-pop" : "art/props").bytes));
            using var who = new Person(skin, LookOf(rows[0]), gear, new Lettering(Resources.Load<Font>("fonts/Nunito-Black")));
            who.Racket.Root.SetActive(false);
            var sheet = new Texture2D(size[0], size[1], TextureFormat.RGB24, false);
            var clock = new System.Diagnostics.Stopwatch();
            CheerLibrary cheers = null;
            MoveLibrary moves = null;
            for (var i = 0; i < rows.Length; i++)
            {
                var o = rows[i];
                double Of(string k, double or) => o.TryGetValue(k, out var v) ? Number(v) : or;
                var look = LookOf(o);
                clock.Start();
                who.Dress(look);
                clock.Stop();
                var f = who.Figure;
                if (o.ContainsKey("left")) f.RootScale.X *= -1;
                Array.Fill(f.Rot, Quat.Identity);
                f.Pos[0] = f.Skeleton.At[0];
                foreach (var b in new[] { Bone.LeftArm, Bone.LeftForeArm, Bone.LeftHand }) f.Rot[b] = Quat.Around(V3.Front, -28 * Math.PI / 180);
                foreach (var b in new[] { Bone.RightArm, Bone.RightForeArm, Bone.RightHand }) f.Rot[b] = Quat.Around(V3.Front, 28 * Math.PI / 180);
                foreach (var b in new[] { Bone.LeftArm, Bone.RightArm }) f.Rot[b] = Quat.Around(V3.Side, Of("lift", 0)) * f.Rot[b];
                f.Fit();
                f.Apply();
                V3 spot = default;
                if (o.TryGetValue("dance", out var dance))
                {
                    cheers ??= new CheerLibrary(Resources.Load<TextAsset>("game/cheers").bytes);
                    moves ??= new MoveLibrary(Resources.Load<TextAsset>("game/moves").bytes);
                    var song = Array.Find(cheers.Dances, x => x.Id == dance);
                    var mover = new Mover(f, moves, new Seeded(42).Next);
                    for (var step = 0; step <= Of("at", 1) * 60; step++)
                    {
                        mover.Cheer(cheers, song, step / 60.0 / song.Long * song.Beats, 0, 0, 0, 1);
                        f.Sway(1 / 60.0);
                    }
                    spot = mover.At;
                }
                who.Lite = o.ContainsKey("lite");
                who.Headless = o.ContainsKey("own");
                who.Pose();
                var k = f.RootScale.Y;
                bool near = o.ContainsKey("near"), own = o.ContainsKey("own");
                double y = near ? 1.62 * k : own ? 1.25 * k : 0.9, d = near ? 1.75 : own ? 2.6 : 5.9, t = Of("t", 0.4);
                camera.transform.position = World.Of(spot.X + Math.Sin(t) * d, y + 0.1 + (own ? 0.9 : 0), spot.Z + Math.Cos(t) * d);
                camera.transform.LookAt(World.Of(spot.X, y, spot.Z));
                camera.Render();
                RenderTexture.active = paper;
                sheet.ReadPixels(new Rect(0, 0, w, h), i % cols * w, size[1] - (i / cols + 1) * h);
                RenderTexture.active = null;
            }
            File.WriteAllBytes(Arg("-out", "sheet") + "-0.png", sheet.EncodeToPNG());
            Debug.Log($"BADIE 拼好了 {rows.Length} 格；换一个人 {clock.Elapsed.TotalMilliseconds / rows.Length:0.00} 毫秒");
        }
    }
}
