using System;
using System.IO;
using System.Reflection;
using Badie.Rules;
using Badie.Scene;
using UnityEngine;

namespace Badie.Editor
{
    /// <summary>
    /// 图标、商店图用的抠好底的素材：大脸（杀球特写那台镜头拍的）、球、拍子。
    /// -executeMethod Badie.Editor.Poster.Shoot -out 前缀 -list "who=you front=spiky …; …"（写法和 Sheet 一样）
    /// </summary>
    public static class Poster
    {
        static string Arg(string name, string or)
        {
            var a = Environment.GetCommandLineArgs();
            var i = Array.IndexOf(a, name);
            return i >= 0 && i + 1 < a.Length ? a[i + 1] : or;
        }

        public static void Shoot()
        {
            var to = Arg("-out", "poster");
            var camera = new GameObject("eye").AddComponent<Camera>();
            camera.targetTexture = new RenderTexture(1800, 1800, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB) { antiAliasing = 4 };
            using var stage = new Stage(camera, n => Resources.Load<TextAsset>(n.StartsWith("props") ? "art/" + n : "game/" + n).bytes, n => Resources.Load<Texture2D>("art/" + n), Resources.Load<Font>("fonts/Nunito-Black"));
            stage.Play(new Match(RosterRules.Opponents[3], new Rules.Options { Random = new Seeded(7).Next }), View.Behind, "You", new Outfit());
            for (var i = 0; i < 30; i++) stage.Tick(1 / 60f);
            var cut = typeof(Stage).GetField("cut", BindingFlags.Instance | BindingFlags.NonPublic).GetValue(stage);
            var shot = typeof(CutIn).GetField("shot", BindingFlags.Instance | BindingFlags.NonPublic);
            var rows = Arg("-list", "who=you").Split(';');
            for (var i = 0; i < rows.Length; i++)
            {
                stage.Me.Dress(Sheet.LookOf(Sheet.Row(rows[i])));
                foreach (var (kind, name) in new[] { (CutKind.Smash, "smash"), (CutKind.Finish, "win") })
                {
                    stage.Preview(kind, true);
                    Save((RenderTexture)shot.GetValue(cut), $"{to}-{i}-{name}.png");
                }
            }
            // 球：单独一层，斜着飞
            var lens = new GameObject("lens").AddComponent<Camera>();
            lens.CopyFrom(camera);
            lens.targetTexture = new RenderTexture(1024, 1024, 24, RenderTextureFormat.ARGBHalf, RenderTextureReadWrite.Linear) { antiAliasing = 4 };
            (lens.clearFlags, lens.backgroundColor, lens.cullingMask) = (CameraClearFlags.SolidColor, default, 1 << 30);
            var ball = (GameObject)typeof(Stage).GetField("shuttle", BindingFlags.Instance | BindingFlags.NonPublic).GetValue(stage);
            var was = ball.layer;
            ball.SetActive(true);
            foreach (var t in ball.GetComponentsInChildren<Transform>(true)) t.gameObject.layer = 30;
            ball.transform.localScale = Vector3.one;
            (Badie.Scene.Light.Glass, Badie.Scene.Light.Ink, Badie.Scene.Light.Plain) = (0, 1, true);
            for (var i = 0; i < 4; i++)
            {
                ball.transform.rotation = Quaternion.Euler(0, 0, 0);
                var b = ball.GetComponentInChildren<Renderer>().bounds;
                var a = (30 + i * 25) * Mathf.Deg2Rad;
                lens.transform.position = b.center + new Vector3(Mathf.Cos(a), 0.35f, Mathf.Sin(a)).normalized * b.size.magnitude * 3.2f;
                lens.transform.LookAt(b.center);
                (lens.fieldOfView, lens.nearClipPlane, lens.farClipPlane) = (20, 0.01f, 10);
                lens.Render();
                Save(lens.targetTexture, $"{to}-ball-{i}.png");
            }
            foreach (var t in ball.GetComponentsInChildren<Transform>(true)) t.gameObject.layer = was;
            Debug.Log($"BADIE 素材拍好了 {rows.Length} 个人");
        }

        public static void Save(RenderTexture from, string file)
        {
            var t = new Texture2D(from.width, from.height, TextureFormat.RGBAFloat, false, true);
            var flat = RenderTexture.GetTemporary(from.width, from.height, 0, from.format, RenderTextureReadWrite.Linear);
            Graphics.Blit(from, flat);
            RenderTexture.active = flat;
            t.ReadPixels(new Rect(0, 0, from.width, from.height), 0, 0);
            RenderTexture.active = null;
            RenderTexture.ReleaseTemporary(flat);
            var p = t.GetPixels();
            for (var i = 0; i < p.Length; i++)
            {
                var a = Mathf.Clamp01(p[i].a);
                var c = p[i].gamma;
                p[i] = new Color(c.r, c.g, c.b, a);
            }
            var o = new Texture2D(from.width, from.height, TextureFormat.RGBA32, false);
            o.SetPixels(p);
            File.WriteAllBytes(file, o.EncodeToPNG());
        }
    }
}
