using System;
using System.Collections.Generic;
using Badie.Motion;
using UnityEngine;

namespace Badie.Scene
{
    /// <summary>要拍的一张：拍谁、从哪拍、多大。活的每帧重拍，定格的拍一次就留着</summary>
    public sealed class Shot
    {
        /// <summary>true = 自己，false = 对手</summary>
        public bool Mine = true;
        /// <summary>镜头离人多少米、多高；对着人身上多高（都按这个人有多高算）；往旁边转多少度</summary>
        public float Far = 4.2f, High = 0.55f, Look = 0.5f, Turn, Fov = 28;
        /// <summary>0 = 平常的颜色，1 = 全黑的人影</summary>
        public float Dark;
        /// <summary>0 = 平常的颜色，1 = 冷的单色</summary>
        public float Cold;
        /// <summary>多少像素</summary>
        public Vector2Int Size;
        /// <summary>只拍一次</summary>
        public bool Once;
        public bool Done { get; internal set; }
        public RenderTexture Out { get; internal set; }

        public void Dispose()
        {
            if (!Out) return;
            Out.Release();
            UnityEngine.Object.DestroyImmediate(Out);
            Out = null;
        }
    }

    /// <summary>
    /// 照相棚：把场上的人单独拍下来，背景是透明的，外面一圈墨、一圈奶白，像剪下来的贴纸。
    /// 菜单、对阵、赢了那几页把它贴在纸片上。人在做什么动作，拍到的就是什么
    /// </summary>
    public sealed class Booth : IDisposable
    {
        const int Alone = 10;
        /// <summary>页上有照片的时候，场上的人放到这一层：主镜头和地上的倒影都看不见，免得缝里露出第二个自己</summary>
        public const int Away = 11;
        readonly Camera lens;
        readonly Material sticker;
        readonly Dictionary<Vector2Int, RenderTexture> raws = new();
        static readonly int Rim = Shader.PropertyToID("_Rim"), Mood = Shader.PropertyToID("_Mood");

        public Booth()
        {
            sticker = new Material(Shader.Find("Badie/Sticker")) { hideFlags = HideFlags.DontSave };
            lens = new GameObject("booth").AddComponent<Camera>();
            lens.enabled = false;
            lens.cullingMask = 1 << Alone;
            lens.clearFlags = CameraClearFlags.SolidColor;
            lens.backgroundColor = Color.clear;
            lens.farClipPlane = 30;
            lens.nearClipPlane = 0.2f;
            lens.allowMSAA = true;
        }

        /// <summary>front：这个人脸朝哪边，+1 是 z 大的那边</summary>
        public void Take(Shot shot, Person who, Vector3 at, float tall, int front, float hip = 0)
        {
            if (shot.Once && shot.Done || shot.Size.x < 8 || shot.Size.y < 8) return;
            if (!raws.TryGetValue(shot.Size, out var raw) || !raw) raws[shot.Size] = raw = new RenderTexture(shot.Size.x, shot.Size.y, 24, RenderTextureFormat.ARGBHalf, RenderTextureReadWrite.Linear) { antiAliasing = 4, hideFlags = HideFlags.DontSave, name = "booth" };
            if (!shot.Out) shot.Out = new RenderTexture(shot.Size.x, shot.Size.y, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB) { hideFlags = HideFlags.DontSave, name = "sticker" };
            var way = Quaternion.Euler(0, shot.Turn, 0) * new Vector3(0, 0, front);
            // hip：跳在空中的，对着胯拍
            var look = new Vector3(at.x, hip > 0 ? hip + tall * (shot.Look - 0.4f) : tall * shot.Look, at.z);
            var eye = new Vector3(at.x, hip > 0 ? look.y + tall * (shot.High - shot.Look) : tall * shot.High, at.z) + way * shot.Far;
            lens.transform.SetPositionAndRotation(eye, Quaternion.LookRotation(look - eye));
            lens.fieldOfView = shot.Fov;
            lens.aspect = (float)shot.Size.x / shot.Size.y;
            lens.targetTexture = raw;

            var (sun, glass, plain, house, range, shown, headless) = (Light.Sun, Light.Glass, Light.Plain, Light.House, Light.Range, who.Visible, who.Headless);
            var side = Vector3.Cross(Vector3.up, way);
            Light.Sun = (way * 0.8f + side * 0.6f + Vector3.up * 0.75f).normalized;
            (Light.Glass, Light.Plain, Light.House, Light.Range) = (0, true, 1, new Vector2(60, 90));
            who.Visible = true;
            who.Headless = false;
            who.Layer(Alone);
            who.Racket.Solid(true);
            lens.Render();
            who.Racket.Solid(false);
            who.Layer(Away);
            who.Headless = headless;
            who.Visible = shown;
            (Light.Sun, Light.Glass, Light.Plain, Light.House, Light.Range) = (sun, glass, plain, house, range);

            // 边的粗细跟着画面高走：886 高的画面里墨线再加粗 5 个点、奶白 7 个点
            var k = shot.Size.y / 886f;
            sticker.SetVector(Rim, new Vector4(5 * k / shot.Size.x, 5 * k / shot.Size.y, 12 * k / shot.Size.x, 12 * k / shot.Size.y));
            sticker.SetVector(Mood, new Vector4(shot.Dark, shot.Cold, 0, 0));
            var was = RenderTexture.active;
            Graphics.Blit(raw, shot.Out, sticker);
            RenderTexture.active = was;
            shot.Done = true;
        }

        /// <summary>没有页要拍了：画布还掉</summary>
        public void Rest()
        {
            if (raws.Count == 0) return;
            if (lens) lens.targetTexture = null;
            foreach (var r in raws.Values)
            {
                r.Release();
                UnityEngine.Object.DestroyImmediate(r);
            }
            raws.Clear();
        }

        public void Dispose()
        {
            Rest();
            UnityEngine.Object.DestroyImmediate(sticker);
            if (lens) UnityEngine.Object.DestroyImmediate(lens.gameObject);
        }
    }
}
