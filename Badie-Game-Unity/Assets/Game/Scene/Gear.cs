using System;
using System.Collections.Generic;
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

    /// <summary>球拍：换拍子只换颜色</summary>
    public sealed class Racket : IDisposable
    {
        public readonly GameObject Root = new("racket");
        /// <summary>拍线那一层</summary>
        public readonly GameObject Bed;
        readonly Material frame, strings;
        readonly Vector4[] colors = new Vector4[5];

        public Racket(Gear gear)
        {
            frame = new Material(Shader.Find("Badie/Racket")) { hideFlags = HideFlags.DontSave };
            strings = new Material(Shader.Find("Badie/Strings")) { hideFlags = HideFlags.DontSave };
            Root.transform.localScale = Vector3.one / (float)Rules.Style.Size;
            Gear.Put("frame", gear.Racket, frame, Root.transform);
            Bed = Gear.Put("strings", gear.Strings, strings, Root.transform);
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
            strings.SetVector("_Color", Scene.Paint.Of(net));
        }

        public void Dispose()
        {
            UnityEngine.Object.DestroyImmediate(frame);
            UnityEngine.Object.DestroyImmediate(strings);
        }
    }
}
