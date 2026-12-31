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
    /// 潮玩人物的定妆照，镜头、灯光、姿势和网页版拍的一样，两边可以并排比。-executeMethod Badie.Editor.Toys.Print
    /// -who "girl,boy,zack" -shots "a0,a1,h0" -bend 0（膝盖、手肘弯多少弧度，看关节对不对） -out 目录
    /// </summary>
    public static class Toys
    {
        static string Arg(string name, string or)
        {
            var a = Environment.GetCommandLineArgs();
            var i = Array.IndexOf(a, name);
            return i >= 0 && i + 1 < a.Length ? a[i + 1] : or;
        }

        static readonly Dictionary<string, (double Turn, double Y, double Tall, double Wide, int High, Mood Mood)> shots = new()
        {
            ["a0"] = (0, 0.98, 2.1, 1.15, 1100, Mood.Calm), ["a1"] = (40, 0.98, 2.1, 1.15, 1100, Mood.Calm), ["a2"] = (90, 0.98, 2.1, 1.05, 1100, Mood.Calm), ["a3"] = (180, 0.98, 2.1, 1.15, 1100, Mood.Calm),
            ["h0"] = (0, 1.70, 0.80, 0.98, 760, Mood.Calm), ["h1"] = (35, 1.70, 0.80, 0.98, 760, Mood.Effort), ["h2"] = (-60, 1.70, 0.80, 0.98, 760, Mood.Happy),
            ["i0"] = (0, 1.56, 0.86, 1.0, 900, Mood.Calm), ["i1"] = (22, 1.56, 0.86, 1.0, 900, Mood.Calm), ["i2"] = (90, 1.56, 0.86, 1.0, 900, Mood.Calm), ["i3"] = (180, 1.56, 0.86, 1.0, 900, Mood.Calm),
            ["s0"] = (0, 0.2, 0.46, 0.6, 700, Mood.Calm), ["s1"] = (55, 0.2, 0.46, 0.6, 700, Mood.Calm), ["s2"] = (-120, 0.2, 0.46, 0.6, 700, Mood.Calm),
        };

        static Look LookOf(string who)
        {
            if (who == "girl") return CrewRules.Girl.Copy();
            if (who == "boy") return CrewRules.Boy.Copy();
            return CrewRules.Toy(new Look { Who = who, Name = who, Number = "7" });
        }

        public static void Print()
        {
            var into = Arg("-out", "toys");
            Directory.CreateDirectory(into);
            var bend = double.Parse(Arg("-bend", "0"), CultureInfo.InvariantCulture);
            var camera = new GameObject("eye").AddComponent<Camera>();
            camera.clearFlags = CameraClearFlags.SolidColor;
            camera.backgroundColor = new Color32(0xb3, 0xba, 0xfd, 255);
            (camera.nearClipPlane, camera.farClipPlane) = (0.1f, 100);
            (Badie.Scene.Light.Plain, Badie.Scene.Light.Glass, Badie.Scene.Light.Ink, Badie.Scene.Light.Range) = (true, 0, 1, new Vector2(50, 90));
            Badie.Scene.Light.Sun = World.Of(-2.2, 6.5, 7).normalized;
            using var skin = new Skin(n => Resources.Load<TextAsset>("game/" + n).bytes);
            using var gear = new Gear(new Props(Resources.Load<TextAsset>(Style.Pop ? "art/props-pop" : "art/props").bytes));
            Person who = null;
            var cheers = new CheerLibrary(Resources.Load<TextAsset>("game/cheers").bytes);
            var (stand, pose) = (cheers.Clips[Array.Find(cheers.Dances, d => d.Id == "stand").S], new Posture());
            foreach (var name in Arg("-who", "girl,boy").Split(','))
            {
                var look = LookOf(name);
                who ??= new Person(skin, look, gear, new Lettering(Resources.Load<Font>("fonts/Nunito-Black")));
                var clock = System.Diagnostics.Stopwatch.StartNew();
                who.Dress(look);
                Debug.Log($"BADIE {name} 换一身 {clock.Elapsed.TotalMilliseconds:0.0} 毫秒");
                who.Racket.Paint("#5c225c", "#fc4f90", "#ffffff", "#5c225c");
                var f = who.Figure;
                Array.Fill(f.Rot, Quat.Identity);
                f.Pos[0] = f.Rest[0];
                foreach (var b in new[] { Bone.RightArm, Bone.RightForeArm, Bone.RightHand }) f.Rot[b] = Quat.Around(V3.Front, 0.42);
                foreach (var b in new[] { Bone.LeftArm, Bone.LeftForeArm, Bone.LeftHand }) f.Rot[b] = Quat.Around(V3.Front, -0.42);
                if (bend != 0)
                {
                    foreach (var b in new[] { Bone.LeftLeg, Bone.RightLeg }) f.Rot[b] = Quat.Around(V3.Side, -bend);
                    foreach (var b in new[] { Bone.LeftShin, Bone.RightShin }) f.Rot[b] = Quat.Around(V3.Side, bend * 0.8);
                    foreach (var b in new[] { Bone.LeftForeArm, Bone.LeftHand, Bone.RightForeArm, Bone.RightHand }) f.Rot[b] = Quat.Around(V3.Side, -bend) * f.Rot[b];
                }
                else
                {
                    // 就用大厅里站着的那一段，照片和游戏里是同一个站姿
                    stand.Sample(0, pose);
                    Array.Copy(pose.Q, f.Rot, Figure.Count);
                    f.Pos[0] = pose.Hips;
                    f.Fit();
                }
                f.RacketRot = f.Rot[Bone.RightHand] * new Quat(0.594016, 0.297572, 0.240561, 0.707621);
                f.Chain();
                f.Apply();
                f.Hair.Hang();
                foreach (var shot in Arg("-shots", "a0,a1,a2,a3,h0,h1,h2").Split(','))
                {
                    var s = shots[shot];
                    f.RootYaw = -s.Turn * Math.PI / 180;
                    f.Hair.Hang();
                    f.Draw(s.Mood, 1, 0);
                    who.Pose();
                    var (w, h) = ((int)Math.Round(s.High * s.Wide / s.Tall), s.High);
                    var paper = new RenderTexture(w, h, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB) { antiAliasing = 4 };
                    camera.targetTexture = paper;
                    camera.fieldOfView = (float)(2 * Math.Atan(s.Tall / 2 / 7) * 180 / Math.PI);
                    camera.transform.position = World.Of(0, s.Y + 0.25, 7);
                    camera.transform.LookAt(World.Of(0, s.Y, 0));
                    camera.Render();
                    RenderTexture.active = paper;
                    var sheet = new Texture2D(w, h, TextureFormat.RGB24, false);
                    sheet.ReadPixels(new Rect(0, 0, w, h), 0, 0);
                    RenderTexture.active = null;
                    File.WriteAllBytes($"{into}/{name}-{shot}.png", sheet.EncodeToPNG());
                    camera.targetTexture = null;
                    UnityEngine.Object.DestroyImmediate(sheet);
                    UnityEngine.Object.DestroyImmediate(paper);
                }
            }
            who?.Dispose();
            Debug.Log("BADIE 拍好了");
        }
    }
}
