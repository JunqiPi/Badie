using System;
using UnityEngine;

namespace Badie.Scene
{
    /// <summary>球拍、羽毛球的网格，两个人共用一份</summary>
    public sealed class Gear : IDisposable
    {
        public readonly Mesh Racket, Strings, Shuttle;
        public Gear(Props props) => (Racket, Strings, Shuttle) = (props.Mesh("racket"), props.Mesh("strings"), props.Mesh("shuttle"));
        public void Dispose()
        {
            foreach (var m in new[] { Racket, Strings, Shuttle }) UnityEngine.Object.DestroyImmediate(m);
        }

        public static GameObject Put(string name, Mesh mesh, Material m, Transform on)
        {
            var o = new GameObject(name) { layer = CourtPipeline.Shiny };
            o.transform.SetParent(on, false);
            o.AddComponent<MeshFilter>().sharedMesh = mesh;
            o.AddComponent<MeshRenderer>().sharedMaterial = m;
            return o;
        }
    }

    /// <summary>球拍：换拍子只换颜色</summary>
    public sealed class Racket : IDisposable
    {
        public readonly GameObject Root = new("racket");
        readonly Material frame, strings;
        readonly Vector4[] colors = new Vector4[5];

        public Racket(Gear gear)
        {
            frame = new Material(Shader.Find("Badie/Racket")) { hideFlags = HideFlags.DontSave };
            strings = new Material(Shader.Find("Badie/Strings")) { hideFlags = HideFlags.DontSave };
            Gear.Put("frame", gear.Racket, frame, Root.transform);
            Gear.Put("strings", gear.Strings, strings, Root.transform);
            Paint("#ffffff", "#d4f33f", "#fbfaf4", "#17140f");
        }

        /// <summary>第几号颜色：拍框、第二色、深色、亮银、手胶；a = 高光多亮</summary>
        public void Paint(string body, string accent, string net, string grip)
        {
            Vector4 C(string hex, float shine)
            {
                // 纯黑提亮一点，墨线才看得见
                var c = Scene.Paint.Of(hex == "#17140f" ? "#2b2733" : hex);
                return new Vector4(c.r, c.g, c.b, shine);
            }
            colors[0] = C(body, 0.5f);
            colors[1] = C(accent, 0.5f);
            colors[2] = C("#2b2733", 0.5f);
            colors[3] = C("#e9e4f0", 0.6f);
            colors[4] = C(grip, 0);
            frame.SetVectorArray("_Colors", colors);
            strings.SetColor("_Color", Scene.Paint.Of(net));
        }

        public void Mirror(bool on)
        {
            frame.SetFloat("_Cull", on ? 1 : 2);
            frame.SetFloat("_CullInk", on ? 2 : 1);
        }

        public void Dispose()
        {
            UnityEngine.Object.DestroyImmediate(frame);
            UnityEngine.Object.DestroyImmediate(strings);
        }
    }
}
