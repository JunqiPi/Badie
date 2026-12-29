using System;
using Badie.Draw;
using UnityEngine;
using Canvas = Badie.Draw.Canvas;

namespace Badie.Scene
{
    /// <summary>衣服、大屏、横幅上的字：让字体把字形排好，显卡画一遍，再读回来盖到画布上。换人、换分的时候才画，不是每帧</summary>
    public sealed class Lettering : ITextPainter, IDisposable
    {
        /// <summary>球员名、城市名不是英文的时候用它画。不设就靠系统的字体，iPhone 上简体中文会缺字</summary>
        public static Font Local;
        readonly Font latin;
        readonly Material ink;
        Texture2D page;
        byte[] cover = Array.Empty<byte>();

        public Lettering(Font font)
        {
            latin = font;
            ink = new Material(Shader.Find("Badie/Glyph")) { hideFlags = HideFlags.DontSave };
        }

        public void Paint(Canvas canvas, in TextCall call)
        {
            if (string.IsNullOrEmpty(call.Text)) return;
            var font = latin;
            if (Local) foreach (var c in call.Text) if (c > '\u02af' && Local.HasCharacter(c)) font = Local;
            var size = Mathf.Max(1, Mathf.RoundToInt((float)call.Size));
            font.RequestCharactersInTexture(call.Text, size, FontStyle.Normal);
            var wide = 0f;
            foreach (var c in call.Text) if (font.GetCharacterInfo(c, out var g, size, FontStyle.Normal)) wide += g.advance + (float)call.Spacing;
            if (wide <= 0) return;
            var squeeze = Mathf.Min(1, (float)(call.MaxWidth / wide));
            const int Pad = 4;
            int w = Mathf.CeilToInt(wide * squeeze) + Pad * 2, h = Mathf.CeilToInt(size * 1.5f) + Pad * 2;
            // 字的正中在基线上面 0.329 个字高（这套字体上伸 1.011、下伸 0.353）
            var line = h / 2f - size * 0.329f;
            var paper = RenderTexture.GetTemporary(w, h, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear);
            var was = RenderTexture.active;
            RenderTexture.active = paper;
            GL.Clear(false, true, Color.clear);
            GL.PushMatrix();
            GL.LoadPixelMatrix(0, w, 0, h);
            ink.mainTexture = font.material.mainTexture;
            ink.SetPass(0);
            GL.Begin(GL.QUADS);
            var x = (float)Pad;
            foreach (var c in call.Text)
            {
                if (!font.GetCharacterInfo(c, out var g, size, FontStyle.Normal)) continue;
                void Corner(Vector2 uv, float px, float py)
                {
                    GL.TexCoord2(uv.x, uv.y);
                    GL.Vertex3(x + px * squeeze, line + py, 0);
                }
                Corner(g.uvBottomLeft, g.minX, g.minY);
                Corner(g.uvTopLeft, g.minX, g.maxY);
                Corner(g.uvTopRight, g.maxX, g.maxY);
                Corner(g.uvBottomRight, g.maxX, g.minY);
                x += (g.advance + (float)call.Spacing) * squeeze;
            }
            GL.End();
            GL.PopMatrix();
            if (!page || page.width < w || page.height < h)
            {
                if (page) UnityEngine.Object.DestroyImmediate(page);
                page = new Texture2D(Mathf.NextPowerOfTwo(w), Mathf.NextPowerOfTwo(h), TextureFormat.RGBA32, false, true) { hideFlags = HideFlags.DontSave };
            }
            page.ReadPixels(new Rect(0, 0, w, h), 0, 0, false);
            RenderTexture.active = was;
            RenderTexture.ReleaseTemporary(paper);
            var from = page.GetRawTextureData<Color32>();
            if (cover.Length < w * h) cover = new byte[w * h];
            for (var y = 0; y < h; y++) for (var i = 0; i < w; i++) cover[(h - 1 - y) * w + i] = from[y * page.width + i].r;
            var left = call.A * call.X + call.C * call.Y + call.E;
            var middle = call.B * call.X + call.D * call.Y + call.F;
            var full = wide * squeeze;
            left -= call.Align == TextAlign.Center ? full / 2 : call.Align == TextAlign.Right ? full : 0;
            canvas.Stamp(cover, w, h, (int)Math.Round(left) - Pad, (int)Math.Round(middle - h / 2.0), call.Color);
        }

        public void Dispose()
        {
            if (page) UnityEngine.Object.DestroyImmediate(page);
            UnityEngine.Object.DestroyImmediate(ink);
        }
    }
}
