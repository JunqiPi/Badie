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
                    // hip=：胯抬高多少米；rfat= lfat=：脚放到哪（膝盖朝前），脚先记下原位，抬完胯再放回去
                    if (o.ContainsKey("hip") || o.ContainsKey("rfat") || o.ContainsKey("lfat"))
                    {
                        V3 rf = f.Pos[Bone.RightFoot], lf = f.Pos[Bone.LeftFoot];
                        f.Pos[0] = new V3(0, pose.Hips.Y + Of("hip", 0), 0);
                        f.Fit();
                        Pull(Bone.RightLeg, Bone.RightShin, Bone.RightFoot, (o.TryGetValue("rfat", out var rfat) ? Three(rfat) : rf) - f.Pos[Bone.RightFoot], "0,0,1");
                        Pull(Bone.LeftLeg, Bone.LeftShin, Bone.LeftFoot, (o.TryGetValue("lfat", out var lfat) ? Three(lfat) : lf) - f.Pos[Bone.LeftFoot], "0,0,1");
                        f.Fit();
                    }
                    // rh= lh=：把右手、左手挪这么多米（自己的左、上、前），照着真人那一帧对；手肘的弯向照原来的
                    V3 Three(string s) { var n = Array.ConvertAll(s.Split(','), x => double.Parse(x, System.Globalization.CultureInfo.InvariantCulture)); return new V3(n[0], n[1], n[2]); }
                    void Pull(int i0, int i1, int i2, V3 by, string pole = null)
                    {
                        V3 p0 = f.Pos[i0], p1 = f.Pos[i1], p2 = f.Pos[i2];
                        double l1 = V3.Distance(p0, p1), l2 = V3.Distance(p1, p2);
                        var line = p2 + by - p0;
                        var d = Math.Clamp(line.Length, Math.Abs(l1 - l2) + 0.02, (l1 + l2) * 0.9985);
                        line = line.Normalized;
                        var was = (p2 - p0).Normalized;
                        var bend = p1 - p0;
                        bend += was * -V3.Dot(bend, was);
                        bend = bend.Turn(Quat.Between(was, line)).Normalized;
                        // 手肘朝哪边：给了就照给的
                        if (pole != null) { bend = Three(pole); bend = (bend + line * -V3.Dot(bend, line)).Normalized; }
                        var x = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
                        var mid = p0 + line * x + bend * Math.Sqrt(Math.Max(0, l1 * l1 - x * x));
                        f.Rot[i0] = Quat.Between((p1 - p0).Normalized, (mid - p0).Normalized) * f.Rot[i0];
                        f.Rot[i1] = Quat.Between((p2 - p1).Normalized, (p0 + line * d - mid).Normalized) * f.Rot[i1];
                    }
                    if (o.TryGetValue("rh", out var rh)) Pull(Bone.RightArm, Bone.RightForeArm, Bone.RightHand, Three(rh));
                    if (o.TryGetValue("lh", out var lh)) Pull(Bone.LeftArm, Bone.LeftForeArm, Bone.LeftHand, Three(lh));
                    // rhat= lhat=：手直接放到这个位置；relb= lelb=：手肘朝哪边
                    o.TryGetValue("relb", out var relb); o.TryGetValue("lelb", out var lelb);
                    if (o.TryGetValue("rhat", out var rhat)) Pull(Bone.RightArm, Bone.RightForeArm, Bone.RightHand, Three(rhat) - f.Pos[Bone.RightHand], relb);
                    if (o.TryGetValue("lhat", out var lhat)) Pull(Bone.LeftArm, Bone.LeftForeArm, Bone.LeftHand, Three(lhat) - f.Pos[Bone.LeftHand], lelb);
                    // rdir=：拍杆朝哪（自己的左、上、前），手跟着一起转，握法不变
                    if (o.TryGetValue("rdir", out var rdir)) f.Rot[Bone.RightHand] = Quat.Between(V3.Up.Turn(f.Rot[Bone.RightHand] * from.Racket), Three(rdir).Normalized) * f.Rot[Bone.RightHand];
                    // rnorm=：拍面朝哪（自己的左、上、前），绕拍杆转到最接近
                    if (o.TryGetValue("rnorm", out var rnorm))
                    {
                        var rot = f.Rot[Bone.RightHand] * from.Racket;
                        V3 shaft = V3.Up.Turn(rot), now = V3.Front.Turn(rot), want = Three(rnorm);
                        want = (want + shaft * -V3.Dot(want, shaft)).Normalized;
                        f.Rot[Bone.RightHand] = Quat.Between(now, want) * f.Rot[Bone.RightHand];
                    }
                    // rroll=：拍面绕拍杆转多少度
                    if (o.ContainsKey("rroll")) f.Rot[Bone.RightHand] = Quat.Around(V3.Up.Turn(f.Rot[Bone.RightHand] * from.Racket), Of("rroll", 0) * Math.PI / 180) * f.Rot[Bone.RightHand];
                    if (o.ContainsKey("rh") || o.ContainsKey("lh") || o.ContainsKey("rhat") || o.ContainsKey("lhat") || o.ContainsKey("rdir") || o.ContainsKey("rroll") || o.ContainsKey("rnorm")) f.Fit();
                    // 拍子跟着这一刻的手转：不然还留着站着时的朝向，看着像反握
                    f.RacketRot = f.Rot[Bone.RightHand] * from.Racket;
                    f.Apply();
                    string At(V3 v) => $"{v.X:0.00},{v.Y:0.00},{v.Z:0.00}";
                    Debug.Log($"BADIE 手 {(o.TryGetValue("name", out var called) ? called : "")} 右 {At(f.Pos[Bone.RightHand])} 左 {At(f.Pos[Bone.LeftHand])} 拍心 {At(f.Sweet())} 肩 {At(f.Pos[Bone.RightArm])} {At(f.Pos[Bone.LeftArm])} 脚 {At(f.Pos[Bone.RightFoot])} {At(f.Pos[Bone.LeftFoot])} 胯 {At(f.Pos[0])} 头 {At(f.HeadAt)}");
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
