using System;
using System.Collections.Generic;
using UnityEngine;

namespace Badie.Scene
{
    /// <summary>
    /// 球拍的画像：把场上那支拍子单独拍下来，拍框画粗，外面一圈墨、一圈纸边，像剪下来的贴纸。
    /// 小图拍一次就留着；大图可以每帧重拍，让它转、让漆面流起来
    /// </summary>
    public static class Portrait
    {
        /// <summary>主镜头也看得见这一层，所以平时整支藏着，拍的那一下才亮出来</summary>
        const int Alone = 12;
        /// <summary>拍多大一块（米）：中心多高，上下多少，左右多少。装饰和纸边都在里面</summary>
        const float Middle = 0.298f, Tall = 0.82f, Wide = 0.48f;
        /// <summary>画面高是拍子高的多少倍；宽是高的多少倍</summary>
        public const float Room = Tall / 0.675f, Shape = Wide / Tall;

        public static Gear Gear;
        static Racket hand;
        static Camera lens;
        static Material sticker;
        static readonly Dictionary<(string, string, int), RenderTexture> kept = new();
        static readonly int Rim = Shader.PropertyToID("_Rim"), Mood = Shader.PropertyToID("_Mood"), Edge = Shader.PropertyToID("_Edge");

        public static RenderTexture Paper(int high) =>
            new(Mathf.CeilToInt(high * Shape), high, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB) { hideFlags = HideFlags.DontSave, name = "portrait" };

        /// <summary>定格的一张。high：多少像素高</summary>
        public static RenderTexture Still(Rules.Racket r, string net, int high)
        {
            if (kept.TryGetValue((r.Id, net, high), out var got) && got && got.IsCreated()) return got;
            if (!got) got = Paper(high);
            Take(got, r, net, -20);
            return kept[(r.Id, net, high)] = got;
        }

        /// <summary>拍一张。turn：转过去多少度</summary>
        public static void Take(RenderTexture into, Rules.Racket r, string net, float turn)
        {
            if (Gear == null || into.height < 8) return;
            if (!lens)
            {
                sticker = new Material(Shader.Find("Badie/Sticker")) { hideFlags = HideFlags.DontSave };
                lens = new GameObject("portrait") { hideFlags = HideFlags.DontSave }.AddComponent<Camera>();
                lens.enabled = false;
                lens.cullingMask = 1 << Alone;
                lens.clearFlags = CameraClearFlags.SolidColor;
                lens.backgroundColor = Color.clear;
                (lens.nearClipPlane, lens.farClipPlane) = (0.2f, 30);
                lens.allowMSAA = true;
            }
            if (hand == null)
            {
                hand = new Racket(Gear, true);
                hand.Root.hideFlags = HideFlags.DontSave;
                hand.Root.transform.localScale = Vector3.one;
                foreach (var x in hand.Root.GetComponentsInChildren<Renderer>(true)) x.gameObject.layer = Alone;
            }
            hand.Paint(r, net);
            var root = hand.Root.transform;
            // 摆到场地外很远的地方，正对镜头，侧过去一点看得见拍框的厚度
            var spot = new Vector3(0, -50, 0);
            root.SetPositionAndRotation(spot, Quaternion.Euler(0, turn, 0));
            const float far = 6;
            lens.transform.SetPositionAndRotation(spot + new Vector3(0, Middle, -far), Quaternion.identity);
            lens.fieldOfView = 2 * Mathf.Atan(Tall / 2 / far) * Mathf.Rad2Deg;
            lens.aspect = (float)into.width / into.height;
            var raw = RenderTexture.GetTemporary(into.width, into.height, 24, RenderTextureFormat.ARGBHalf, RenderTextureReadWrite.Linear, 4);
            lens.targetTexture = raw;

            var (sun, glass, plain, house, range, ink) = (Light.Sun, Light.Glass, Light.Plain, Light.House, Light.Range, Light.Ink);
            Light.Sun = new Vector3(-0.55f, 0.75f, -0.8f).normalized;
            (Light.Glass, Light.Plain, Light.House, Light.Range, Light.Ink) = (0, true, 1, new Vector2(60, 90), Mathf.Clamp(into.height / 300f, 0.5f, 4));
            hand.Root.SetActive(true);
            lens.Render();
            hand.Root.SetActive(false);
            (Light.Sun, Light.Glass, Light.Plain, Light.House, Light.Range, Light.Ink) = (sun, glass, plain, house, range, ink);

            var k = into.height / 700f;
            sticker.SetVector(Rim, new Vector4(4 * k / into.width, 4 * k / into.height, 11 * k / into.width, 11 * k / into.height));
            sticker.SetVector(Mood, new Vector4(0, 0, 1, 0));
            sticker.SetVector(Edge, Side(r.Grade));
            var was = RenderTexture.active;
            Graphics.Blit(raw, into, sticker);
            RenderTexture.active = was;
            lens.targetTexture = null;
            RenderTexture.ReleaseTemporary(raw);
        }

        /// <summary>每一档的颜色：普通奶白，稀有蓝，史诗紫，传说金</summary>
        public static readonly string[] Tones = { "#fff6e8", "#3aa8ff", "#b45cff", "#ffc21a" };
        static Vector4 Side(int grade)
        {
            ColorUtility.TryParseHtmlString(Tones[Mathf.Clamp(grade, 0, 3)], out var c);
            return c;
        }

        /// <summary>球拍的网格没了，留着的画像一起还掉</summary>
        internal static void Clear(Gear of)
        {
            if (Gear != of) return;
            Gear = null;
            foreach (var x in kept.Values)
            {
                if (!x) continue;
                x.Release();
                UnityEngine.Object.DestroyImmediate(x);
            }
            kept.Clear();
            hand?.Dispose();
            if (hand != null) UnityEngine.Object.DestroyImmediate(hand.Root);
            hand = null;
            if (sticker) UnityEngine.Object.DestroyImmediate(sticker);
            if (lens) UnityEngine.Object.DestroyImmediate(lens.gameObject);
            (sticker, lens) = (null, null);
        }
    }
}
