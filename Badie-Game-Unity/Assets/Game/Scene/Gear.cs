using System;
using System.Collections.Generic;
using UnityEngine;

namespace Badie.Scene
{
    /// <summary>球拍、羽毛球的网格，两个人共用一份</summary>
    public sealed class Gear : IDisposable
    {
        public readonly Mesh Strings, Shuttle;
        readonly Dictionary<(string, bool), Mesh> frames = new();
        public Gear(Props props)
        {
            (Strings, Shuttle) = (props.Mesh("strings"), props.Mesh("shuttle"));
            Portrait.Gear = this;
        }
        /// <summary>这种外形的拍框，头一次要的时候现搭。big：画像上用的，粗一倍</summary>
        public Mesh Frame(string form, bool big = false)
        {
            if (!frames.TryGetValue((form ?? "", big), out var m) || !m) frames[(form ?? "", big)] = m = Frames.Build(form, big);
            return m;
        }
        public void Dispose()
        {
            Portrait.Clear(this);
            foreach (var m in new[] { Strings, Shuttle }) UnityEngine.Object.DestroyImmediate(m);
            foreach (var m in frames.Values) UnityEngine.Object.DestroyImmediate(m);
            frames.Clear();
        }

        /// <summary>粗黑边要的：同一个地方的几个点，法线合成一个方向往外推，圆角和棱上的黑边才连得上。存在第二套贴图坐标里</summary>
        public static Mesh Round(Mesh mesh)
        {
            var (at, way) = (mesh.vertices, mesh.normals);
            var sum = new Dictionary<Vector3Int, Vector3>();
            Vector3Int Key(Vector3 p) => Vector3Int.RoundToInt(p * 10000);
            // 一个面切成好几个三角形，朝向一样的只算一次
            var seen = new HashSet<(Vector3Int, Vector3Int)>();
            for (var i = 0; i < at.Length; i++) if (seen.Add((Key(at[i]), Vector3Int.RoundToInt(way[i] * 50)))) sum[Key(at[i])] = (sum.TryGetValue(Key(at[i]), out var s) ? s : default) + way[i];
            for (var i = 0; i < at.Length; i++) if (sum[Key(at[i])] is { sqrMagnitude: > 1e-4f } s) way[i] = s.normalized;
            mesh.SetUVs(1, way);
            return mesh;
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

    /// <summary>球拍：换拍子换颜色、花纹、漆面，稀罕的还换外形</summary>
    public sealed class Racket : IDisposable
    {
        public readonly GameObject Root = new("racket");
        /// <summary>拍线那一层</summary>
        public readonly GameObject Bed;
        readonly Gear gear;
        readonly bool big;
        readonly MeshFilter shape;
        readonly Material frame, strings;
        readonly Vector4[] colors = new Vector4[7];
        static readonly int Look = Shader.PropertyToID("_Look"), More = Shader.PropertyToID("_More");
        static readonly string[] Prints = { "", "spear", "halves", "slash", "candy", "brick", "scales", "crack", "flame", "petals", "brush", "facets", "nebula", "tabby", "bamboo", "tiles", "stripes" };
        static readonly string[] Skins = { "", "matte", "metal", "pearl" };

        /// <summary>big：画像上用的那支，拍框画粗，线画稀，拍面垫实</summary>
        public Racket(Gear gear, bool big = false)
        {
            (this.gear, this.big) = (gear, big);
            frame = new Material(Shader.Find("Badie/Racket")) { hideFlags = HideFlags.DontSave };
            strings = new Material(Shader.Find("Badie/Strings")) { hideFlags = HideFlags.DontSave };
            Root.transform.localScale = Vector3.one / (float)Rules.Style.Size;
            shape = Gear.Put("frame", gear.Frame("", big), frame, Root.transform).GetComponent<MeshFilter>();
            Bed = Gear.Put("strings", gear.Strings, strings, Root.transform);
            if (big)
            {
                strings.SetVector("_Grid", new Vector4(11, 13, 0.0125f, 0));
                var fill = Scene.Paint.Of("#3a3447");
                strings.SetVector("_Fill", new Vector4(fill.r, fill.g, fill.b, 1));
            }
            Paint("#ffffff", "#d4f33f", "#fbfaf4", "#17140f");
        }

        /// <summary>选了哪一把，穿的线是什么颜色</summary>
        public void Paint(Rules.Racket r, string net) => Paint(r.Frame, r.Accent, net, r.Grip, r);

        /// <summary>第几号颜色：拍框、第二色、深色、亮银、手胶、第三色、发亮的；a = 高光多亮</summary>
        public void Paint(string body, string accent, string net, string grip, Rules.Racket r = null)
        {
            var third = string.IsNullOrEmpty(r?.Third) ? "#ffffff" : r.Third;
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
            colors[5] = C(third, 0.5f);
            colors[6] = C(string.IsNullOrEmpty(r?.Glow) ? third : r.Glow, 0.3f);
            frame.SetVector(Look, new Vector4(Mathf.Max(0, Array.IndexOf(Prints, r?.Print ?? "")), Mathf.Max(0, Array.IndexOf(Skins, r?.Skin ?? "")), r == null ? 0 : Mathf.Max(0, r.Grade - 1), Frames.Long(big)));
            frame.SetVector(More, new Vector4(r != null && r.Grade > 0 ? 1 : 0, 1, 0, 0));
            shape.sharedMesh = gear.Frame(r?.Form ?? "", big);
            frame.SetVectorArray("_Colors", colors);
            strings.SetVector("_Color", Scene.Paint.Of(net));
        }

        /// <summary>照相的时候拍面垫一块深色：不垫的话，剪影的描边会从拍框往里长一圈</summary>
        public void Solid(bool on)
        {
            if (big) return;
            var fill = Scene.Paint.Of("#3a3447");
            strings.SetVector("_Fill", new Vector4(fill.r, fill.g, fill.b, on ? 1 : 0));
        }

        public void Dispose()
        {
            UnityEngine.Object.DestroyImmediate(frame);
            UnityEngine.Object.DestroyImmediate(strings);
        }
    }
}
