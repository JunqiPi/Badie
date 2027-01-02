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
    /// 看板娘对话框里的半身像：游戏里的模型摆真人捕捉的姿势拍，底是透明的。模型、头发改过了就重拍一遍。
    /// -executeMethod Badie.Editor.Mascot.Shoot -out 目录 -list "name=calm dance=strut at=1.2 t=0.3 mood=calm; …"
    /// 名单上别人的头像用 crew=谁，捏脸里的发型小图用 who=girl front=… back=…；still=1 站着不跳、背上不印字，ink=2 墨线粗一倍（要缩得很小的图），rim=0 不要奶白边
    /// 每格：dance、at 哪支舞的第几秒，t 从哪边看（弧度），y、d 镜头看多高、离多远，roll 歪多少度，gaze 往哪边看
    /// </summary>
    public static class Mascot
    {
        const int Wide = 960, High = 960;
        static string Arg(string name, string or)
        {
            var a = Environment.GetCommandLineArgs();
            var i = Array.IndexOf(a, name);
            return i >= 0 && i + 1 < a.Length ? a[i + 1] : or;
        }

        /// <summary>剪纸一样的奶白边，和更衣室里的人一样</summary>
        static void Rim(string file, int wide)
        {
            var t = new Texture2D(2, 2, TextureFormat.RGBA32, false);
            t.LoadImage(File.ReadAllBytes(file));
            var (w, h, from) = (t.width, t.height, t.GetPixels32());
            var to = new Color32[from.Length];
            var ring = new List<(int X, int Y)>();
            for (var y = -wide; y <= wide; y++)
                for (var x = -wide; x <= wide; x++)
                    if (x * x + y * y <= wide * wide) ring.Add((x, y));
            // 每个像素往外涂一圈：只有边上的（自己不透、旁边有不透的）才要算
            var edge = new float[from.Length];
            for (var y = 0; y < h; y++)
                for (var x = 0; x < w; x++)
                {
                    var i = y * w + x;
                    if (from[i].a < 128) continue;
                    if (x > 0 && y > 0 && x < w - 1 && y < h - 1 && from[i - 1].a > 127 && from[i + 1].a > 127 && from[i - w].a > 127 && from[i + w].a > 127)
                    {
                        edge[i] = 1;
                        continue;
                    }
                    foreach (var (dx, dy) in ring)
                    {
                        var (a, b) = (x + dx, y + dy);
                        if (a < 0 || b < 0 || a >= w || b >= h) continue;
                        edge[b * w + a] = Mathf.Max(edge[b * w + a], Mathf.Clamp01(wide - Mathf.Sqrt(dx * dx + dy * dy)));
                    }
                }
            for (var i = 0; i < to.Length; i++)
            {
                var a = from[i].a / 255f;
                var all = Mathf.Max(a, edge[i]);
                // 奶白在下，人在上
                var k = all > 0 ? a / all : 0;
                to[i] = new Color32((byte)Mathf.Lerp(255, from[i].r, k), (byte)Mathf.Lerp(246, from[i].g, k), (byte)Mathf.Lerp(232, from[i].b, k), (byte)(all * 255));
            }
            t = new Texture2D(w, h, TextureFormat.RGBA32, false);
            t.SetPixels32(to);
            File.WriteAllBytes(file, t.EncodeToPNG());
        }

        public static void Shoot()
        {
            var into = Arg("-out", "mascot");
            Directory.CreateDirectory(into);
            var rows = Array.ConvertAll(Arg("-list", "name=calm").Split(';'), Sheet.Row);
            var camera = new GameObject("eye").AddComponent<Camera>();
            var paper = new RenderTexture(Wide, High, 24, RenderTextureFormat.ARGBHalf, RenderTextureReadWrite.Linear) { antiAliasing = 8 };
            camera.targetTexture = paper;
            (camera.clearFlags, camera.backgroundColor) = (CameraClearFlags.SolidColor, default);
            (camera.fieldOfView, camera.nearClipPlane, camera.farClipPlane) = (20, 0.05f, 100);
            (Badie.Scene.Light.Plain, Badie.Scene.Light.Glass, Badie.Scene.Light.Ink, Badie.Scene.Light.Range) = (true, 0, 1, new Vector2(50, 90));
            using var skin = new Skin(n => Resources.Load<TextAsset>("game/" + n).bytes);
            using var gear = new Gear(new Props(Resources.Load<TextAsset>("art/props-pop").bytes));
            using var who = new Person(skin, CrewRules.Girl.Copy(), gear, new Lettering(Resources.Load<Font>("fonts/Nunito-Black")));
            who.Racket.Root.SetActive(false);
            var cheers = new CheerLibrary(Resources.Load<TextAsset>("game/cheers").bytes);
            var moves = new MoveLibrary(Resources.Load<TextAsset>("game/moves").bytes);
            foreach (var o in rows)
            {
                double Of(string k, double or) => o.TryGetValue(k, out var v) ? double.Parse(v, CultureInfo.InvariantCulture) : or;
                var look = o.TryGetValue("crew", out var one) ? CrewRules.Crew[one].Copy() : o.ContainsKey("who") ? Sheet.LookOf(o) : CrewRules.Girl.Copy();
                if (o.ContainsKey("still")) (look.Name, look.Number) = ("", "");
                who.Dress(look);
                // racket=1：手里拿着拍子
                who.Racket.Root.SetActive(o.ContainsKey("racket"));
                Badie.Scene.Light.Ink = (float)Of("ink", 1);
                var f = who.Figure;
                Array.Fill(f.Rot, Quat.Identity);
                f.Pos[0] = f.Skeleton.At[0];
                foreach (var b in new[] { Bone.LeftArm, Bone.LeftForeArm, Bone.LeftHand }) f.Rot[b] = Quat.Around(V3.Front, -28 * Math.PI / 180);
                foreach (var b in new[] { Bone.RightArm, Bone.RightForeArm, Bone.RightHand }) f.Rot[b] = Quat.Around(V3.Front, 28 * Math.PI / 180);
                f.Fit();
                f.Apply();
                var song = Array.Find(cheers.Dances, x => x.Id == (o.TryGetValue("dance", out var d) ? d : "strut"));
                var mover = new Mover(f, moves, new Seeded(42).Next);
                for (var step = 0; step <= Of("at", 1) * 60 && !o.ContainsKey("still"); step++)
                {
                    mover.Cheer(cheers, song, step / 60.0 / song.Long * song.Beats, 0, 0, 0, 1);
                    f.Sway(1 / 60.0);
                }
                // clip=哪一段 at=第几秒：摆成动作库里的那一刻；lib=另一份 moves.bin，前后对比用
                if (o.TryGetValue("clip", out var part))
                {
                    var from = o.TryGetValue("lib", out var lib) ? new MoveLibrary(System.IO.File.ReadAllBytes(lib)) : moves;
                    var pose = new Posture();
                    Array.Find(from.Clips, x => x.Id == part).Sample(Of("at", 1), pose);
                    // 转成都朝前，镜头的角度才好比
                    var to = V3.Front.Turn(pose.Q[Bone.Hips]);
                    var turn = Quat.Yaw(-Math.Atan2(to.X, to.Z));
                    for (var i = 0; i < f.Rot.Length && i < pose.Q.Length; i++) f.Rot[i] = turn * pose.Q[i];
                    f.Pos[0] = new V3(0, pose.Hips.Y, 0);
                    f.Fit();
                    // 拍子跟着这一刻的手转：不然还留着站着时的朝向，看着像反握
                    f.RacketRot = f.Rot[Bone.RightHand] * from.Racket;
                    f.Apply();
                }
                f.Draw(o.TryGetValue("mood", out var m) ? (Mood)Enum.Parse(typeof(Mood), m, true) : Mood.Calm, Of("open", 1), Of("gaze", 0));
                who.Pose();
                // 头在哪，镜头跟到哪
                var head = f.HeadAt;
                double t = Of("t", 0.3), far = Of("d", 4.4), y = head.Y + Of("y", -0.12);
                // fov=视角：大了近大远小更狠
                camera.fieldOfView = (float)Of("fov", 20);
                // lift=镜头比看的那一点高多少：负数就是从下往上拍
                camera.transform.position = World.Of(head.X + Math.Sin(t) * far, y + Of("lift", 0.1), head.Z + Math.Cos(t) * far);
                camera.transform.LookAt(World.Of(head.X, y, head.Z));
                camera.transform.Rotate(0, 0, (float)Of("roll", 0), Space.Self);
                camera.Render();
                var file = $"{into}/{o["name"]}.png";
                Poster.Save(paper, file);
                if (Of("rim", 11) > 0) Rim(file, (int)Of("rim", 11));
            }
            Debug.Log($"BADIE 拍好了 {rows.Length} 张");
        }
    }
}
