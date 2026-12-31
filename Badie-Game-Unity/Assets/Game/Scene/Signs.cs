using System;
using Badie.Draw;
using UnityEngine;

namespace Badie.Scene
{
    /// <summary>对面墙上的大屏、看台栏杆上的横幅：换对手、换分的时候才重画</summary>
    public sealed class Signs : IDisposable
    {
        readonly Scoreboard board;
        readonly Banner mine, theirs;
        readonly Texture2D paper, cloth;
        readonly Material screen, banner;
        readonly Mesh plane, flags;
        readonly GameObject holder = new("screen"), hung = new("banners");

        public Signs(Props props, ITextPainter text)
        {
            board = new Scoreboard(text, true);
            mine = new Banner(text, true);
            theirs = new Banner(text, true);
            paper = new Texture2D(1280, 360, TextureFormat.RGBA32, true) { wrapMode = TextureWrapMode.Clamp, anisoLevel = 8, hideFlags = HideFlags.DontSave };
            cloth = new Texture2D(1024, 370, TextureFormat.RGBA32, true) { wrapMode = TextureWrapMode.Clamp, anisoLevel = 8, hideFlags = HideFlags.DontSave };
            Material Make(Texture2D map)
            {
                var m = new Material(Shader.Find("Badie/Print")) { hideFlags = HideFlags.DontSave };
                m.SetTexture("_Map", map);
                return m;
            }
            screen = Make(paper);
            banner = Make(cloth);
            banner.SetFloat("_Lit", 1);
            banner.SetFloat("_Reach", 2.2f);
            plane = new Mesh { name = "screen" };
            // 霓虹场馆的看台矮，大屏挂到看台前面，高一点，露出后面的窗
            var (low, far) = Rules.Style.Pop ? (8.05f, 15.1f) : (6.15f, 19.4f);
            plane.vertices = new[] { new Vector3(-4.8f, low, far), new Vector3(4.8f, low, far), new Vector3(-4.8f, low + 2.7f, far), new Vector3(4.8f, low + 2.7f, far) };
            plane.normals = new[] { Vector3.back, Vector3.back, Vector3.back, Vector3.back };
            plane.colors32 = new Color32[4];
            plane.uv = new[] { new Vector2(0, 0), new Vector2(1, 0), new Vector2(0, 1), new Vector2(1, 1) };
            plane.triangles = new[] { 0, 2, 1, 1, 2, 3 };
            flags = props.Mesh("banners");
            void Hang(GameObject o, Mesh m, Material with)
            {
                o.AddComponent<MeshFilter>().sharedMesh = m;
                o.AddComponent<MeshRenderer>().sharedMaterial = with;
            }
            Hang(holder, plane, screen);
            Hang(hung, flags, banner);
        }

        /// <summary>大屏正好在比分条后面，两份比分叠在一起：打的时候可以不显示</summary>
        public bool Shown { set { if (holder.activeSelf != value) holder.SetActive(value); } }
        /// <summary>球迷举的横幅：没有看台的场地收起来</summary>
        public bool Fans { set { if (hung.activeSelf != value) hung.SetActive(value); } }

        /// <summary>a 为 −1：正在玩，比分在界面上已经有了，这里只写谁对谁</summary>
        public bool Show(string title, string left, string right, int a, int b, string accent, int serving)
        {
            if (!board.Draw(title, left, right, a, b, accent, serving)) return false;
            paper.SetPixelData(board.Canvas.Pixels, 0);
            paper.Apply(true);
            var changed = mine.Draw(a < 0 ? "badie" : left, Palette.Lime);
            changed |= theirs.Draw(right, accent);
            if (changed)
            {
                var to = cloth.GetPixelData<byte>(0);
                // 上半张是自己的，下半张是对手的；画布是从下往上存的
                Unity.Collections.NativeArray<byte>.Copy(theirs.Canvas.Pixels, 0, to, 0, 1024 * 185 * 4);
                Unity.Collections.NativeArray<byte>.Copy(mine.Canvas.Pixels, 0, to, 1024 * 185 * 4, 1024 * 185 * 4);
                cloth.Apply(true);
            }
            return true;
        }

        public void Dispose()
        {
            foreach (var o in new UnityEngine.Object[] { paper, cloth, screen, banner, plane, flags, holder, hung }) UnityEngine.Object.DestroyImmediate(o);
        }
    }
}
