using System;
using System.Collections.Generic;
using System.IO;
using Badie.Rules;
using Badie.Scene;
using UnityEngine;

namespace Badie.Editor
{
    /// <summary>
    /// 每块场地拍几张空的：-executeMethod Badie.Editor.Courts.Shoot -out 目录 [-only school]。
    /// 每块四个角度：behind 打球时、low 大厅、corner 一角、back 回头看；thumb 是更衣室里的小图，拼成 thumbs.png（抄到 Resources/art/pop-courts.png）
    /// </summary>
    public static class Courts
    {
        static string Arg(string name, string or)
        {
            var a = Environment.GetCommandLineArgs();
            var i = Array.IndexOf(a, name);
            return i >= 0 && i + 1 < a.Length ? a[i + 1] : or;
        }

        static readonly (string Name, Vector3 Eye, Vector3 Look, float Fov)[] views =
        {
            ("behind", new(0, 6.6f, -17.5f), new(0, 0.9f, 0), 29), ("low", new(1.4f, 1.3f, -9), new(-0.6f, 1.9f, 2), 40),
            ("corner", new(-6.4f, 3.4f, -11), new(2.2f, 1.6f, 3), 58), ("back", new(3.2f, 1.4f, 7.6f), new(-1.6f, 2.1f, -5), 56),
        };

        public static void Shoot()
        {
            var into = Arg("-out", "courts");
            Directory.CreateDirectory(into);
            var camera = new GameObject("eye").AddComponent<Camera>();
            (camera.clearFlags, camera.nearClipPlane, camera.farClipPlane) = (CameraClearFlags.SolidColor, 0.05f, 100);
            var (wide, small) = (new RenderTexture(1280, 590, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB) { antiAliasing = 4 }, new RenderTexture(768, 768, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB) { antiAliasing = 8 });
            using var hall = new Hall(new Props(Resources.Load<TextAsset>("art/props-pop").bytes), n => Resources.Load<Texture2D>("art/" + n));
            Badie.Scene.Light.Sun = new Vector3(2.6f, 12, -4.4f).normalized;
            var only = Arg("-only", "");
            var thumbs = new Texture2D(256 * KitRules.Courts.Length, 256, TextureFormat.RGB24, false);
            // 霓虹馆最后拍：观众是排进这一帧里画的，先拍它的话后面几张也会有
            for (var i = KitRules.Courts.Length - 1; i >= 0; i--)
            {
                var court = Hall.Court = KitRules.Courts[i];
                if (only != "" && Array.IndexOf(only.Split(','), court.Id) < 0) continue;
                ColorUtility.TryParseHtmlString(court.Air ?? "#2a1158", out var air);
                (Badie.Scene.Light.Haze, camera.backgroundColor, Badie.Scene.Light.Range) = (air, air, Hall.Plain ? new Vector2(24, 80) : new Vector2(16, 46));
                hall.Step(0.5f);
                hall.Draw();
                var sum = 0L;
                foreach (var m in hall.Root.GetComponentsInChildren<MeshFilter>()) sum += m.sharedMesh.GetIndexCount(0) / 3;
                Debug.Log($"BADIE {court.Id} {sum} 个三角形");
                foreach (var v in views)
                {
                    (camera.targetTexture, camera.fieldOfView) = (wide, v.Fov);
                    camera.transform.position = v.Eye;
                    camera.transform.LookAt(v.Look);
                    hall.Draw();
                    camera.Render();
                    Poster.Save(wide, $"{into}/{court.Id}-{v.Name}.png");
                }
                (camera.targetTexture, camera.fieldOfView) = (small, 50);
                camera.transform.position = new Vector3(-4.6f, 4.4f, -11.5f);
                camera.transform.LookAt(new Vector3(0.9f, 1.3f, 1.5f));
                hall.Draw();
                camera.Render();
                // 缩成三分之一，边是匀的
                var half = RenderTexture.GetTemporary(256, 256, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB);
                small.filterMode = FilterMode.Bilinear;
                Graphics.Blit(small, half);
                RenderTexture.active = half;
                thumbs.ReadPixels(new Rect(0, 0, 256, 256), i * 256, 0);
                RenderTexture.active = null;
                RenderTexture.ReleaseTemporary(half);
            }
            Hall.Court = KitRules.Courts[0];
            if (only == "") File.WriteAllBytes($"{into}/thumbs.png", thumbs.EncodeToPNG());
            Debug.Log("BADIE 场地拍好了");
        }
    }
}
