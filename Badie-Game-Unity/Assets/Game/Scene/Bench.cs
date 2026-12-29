using System;
using System.Collections.Generic;
using Badie.Draw;
using Badie.Rules;
using UnityEngine;
using Canvas = Badie.Draw.Canvas;

namespace Badie.Scene
{
    /// <summary>
    /// 穿线机：转台夹着球拍，拉线头在靠镜头这边。先竖线，从中间往两边；转台转九十度，再横线，从下往上一上一下地编。
    /// 每拉一根，表上的磅数从 0 走到定好的数，夹子跟上去夹住。对应网页版的 stringer.ts，机身的网格也是从那边导出来的
    /// </summary>
    public sealed class Bench : IDisposable
    {
        const int Mains = StringRules.Mains, Crosses = StringRules.Crosses, Pulls = StringRules.Pulls;
        /// <summary>台面多高，球拍躺在台面上面多高</summary>
        const float Table = 0.9f, Lift = 0.088f;
        /// <summary>拍头的中心和半径、拍框的形状（gear.ts）</summary>
        const float HeadY = 0.675f - 0.1295f - 0.065f, RX = 0.0925f, RY = 0.1215f, Bend = 2.22f;
        const float A = RX * 0.962f, B = RY * 0.971f;

        static float Half(float at, float across, float along) => along * Mathf.Pow(Mathf.Max(0, 1 - Mathf.Pow(Mathf.Abs(at / across), Bend)), 1 / Bend);
        static float MainX(int i) => (i - (Mains - 1) / 2f) * 0.0078f;
        static float CrossY(int j) => (j - (Crosses - 1) / 2f) * 0.0108f;
        /// <summary>第 n 根拉的是哪一条竖线：从中间往两边，一左一右</summary>
        static int MainAt(int n) => n % 2 == 1 ? Mains / 2 + (n - 1) / 2 : Mains / 2 - 1 - n / 2;
        static float Ease(float u) => u * u * (3 - 2 * u);

        public readonly GameObject Root = new("bench");
        /// <summary>正在穿</summary>
        public bool Busy { get; private set; }
        /// <summary>拉好几根了；整支穿好了没有</summary>
        public int Pulled => Mathf.FloorToInt(at + 1e-4f);
        public bool Strung => !Busy && Pulled >= Pulls;
        /// <summary>拉好了第几根（0 起），这根线多长（0–1，短的音高）</summary>
        public Action<int, float> OnPull;
        public Action OnTurn, OnDone;

        readonly Transform table = new GameObject("table").transform, lying = new GameObject("lying").transform, head = new GameObject("puller").transform, clip = new GameObject("clip").transform, tail, hot;
        readonly Racket racket;
        readonly Material paint, cord, white, lcd;
        readonly List<Mesh> made = new();
        readonly Threads mains, crosses;
        readonly Dial dial;
        float at, rate, turned, pounds = 24, waveSize, waveTime;
        int wave;
        bool held;

        public Bench(Props props, Gear gear, ITextPainter text)
        {
            Material Make(string a, float shineA, string b = "#d4f33f")
            {
                var m = new Material(Shader.Find("Badie/Racket")) { hideFlags = HideFlags.DontSave };
                Vector4 C(string hex, float shine)
                {
                    var c = Scene.Paint.Of(hex);
                    return new Vector4(c.r, c.g, c.b, shine);
                }
                m.SetVectorArray("_Colors", new[] { C(a, shineA), C(b, 0.3f), C("#2b2733", 0.3f), C("#e9e4f0", 0.7f), C("#ff8f6b", 0.3f) });
                return m;
            }
            paint = Make("#7b5cff", 0.4f);
            cord = Make("#fbfaf4", 0.35f);
            cord.SetVector("_Shade", Shade("#8d86b0"));
            white = Make("#ffffff", 0);
            white.SetVector("_Shade", Vector4.one);
            Mesh Own(string name)
            {
                var m = props.Mesh(name, Rules.Style.Pop);
                made.Add(m);
                return m;
            }
            Gear.Put("body", Own("bench"), paint, Root.transform);
            table.SetParent(Root.transform, false);
            table.localPosition = new Vector3(0, Table, 0);
            Gear.Put("turntable", Own("turntable"), paint, table);
            head.SetParent(Root.transform, false);
            Gear.Put("puller", Own("puller"), paint, head);
            clip.SetParent(Root.transform, false);
            Gear.Put("clip", Own("clip"), paint, clip);

            // 球拍躺着：拍头顶朝着镜头，拍柄朝里
            lying.SetParent(table, false);
            lying.localPosition = new Vector3(0, Lift, 0);
            lying.localRotation = Quaternion.Euler(-90, 0, 0);
            racket = new Racket(gear);
            racket.Bed.SetActive(false);
            racket.Root.transform.SetParent(lying, false);
            racket.Root.transform.localPosition = new Vector3(0, -HeadY, 0);

            // 线：竖线平的，横线一上一下
            const float thick = 0.00078f;
            var paths = new List<Vector3[]>();
            for (var n = 0; n < Mains; n++)
            {
                var x = MainX(MainAt(n));
                var y = Half(x, A, B);
                paths.Add(Array.ConvertAll(new[] { 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12 }, k => new Vector3(x, -y + y * 2 * k / 12, 0)));
            }
            mains = new Threads(paths, thick, cord, lying, made);
            paths.Clear();
            for (var j = 0; j < Crosses; j++)
            {
                var y = CrossY(j);
                var x = Half(y, B, A);
                var path = new List<Vector3> { new(-x, y, 0) };
                for (var i = 0; i < Mains; i++) if (Mathf.Abs(MainX(i)) < x - 0.001f) path.Add(new Vector3(MainX(i), y, (i + j) % 2 == 1 ? -0.0013f : 0.0013f));
                path.Add(new Vector3(x, y, 0));
                if (j % 2 == 1) path.Reverse();
                paths.Add(path.ToArray());
            }
            crosses = new Threads(paths, thick, cord, lying, made);
            // 弹一下，亮着抖的那根；从拍框拉到滚筒上的那一截
            Transform One(string name, float low, float radius, Material with, Transform on)
            {
                var t = new Threads(new List<Vector3[]> { new[] { new Vector3(0, low, 0), new Vector3(0, low + 1, 0) } }, radius, with, on, made);
                t.Draw(1);
                t.On.name = name;
                return t.On.transform;
            }
            hot = One("hot", -0.5f, 0.0014f, white, lying);
            hot.gameObject.SetActive(false);
            tail = One("tail", 0, 0.0009f, cord, Root.transform);
            dial = new Dial(text, head, made, out lcd);
            Show(0);
        }

        static Vector4 Shade(string hex)
        {
            var c = Scene.Paint.Of(hex);
            return new Vector4(c.r, c.g, c.b, 1);
        }

        /// <summary>换上哪支拍、哪种线、多少磅。没开始穿的时候，按已经穿好的样子摆着</summary>
        public void Set(Rules.Racket r, Cord c, int tension)
        {
            racket.Paint(r.Frame, r.Accent, c.Color, r.Grip);
            var ink = Scene.Paint.Of(c.Color);
            var colors = cord.GetVectorArray("_Colors");
            colors[0] = new Vector4(ink.r, ink.g, ink.b, 0.35f);
            cord.SetVectorArray("_Colors", colors);
            pounds = tension;
            if (!Busy) Show(at);
        }

        /// <summary>穿好的样子：放上去看</summary>
        public void Full()
        {
            Busy = false;
            at = Pulls;
            turned = 0;
            Show(Pulls);
        }
        /// <summary>剪掉旧线，从头穿</summary>
        public void Begin()
        {
            Busy = true;
            held = false;
            rate = at = turned = 0;
            Show(0);
        }
        /// <summary>按住：一根接一根，越来越快；点一下：拉一根</summary>
        public void Hold(bool on)
        {
            held = on;
            if (on) rate = Mathf.Max(rate, 3.2f);
        }
        /// <summary>不想等：剩下的一下子穿完</summary>
        public void Finish()
        {
            if (!Busy) return;
            Full();
            OnDone?.Invoke();
        }

        public void Step(float dt)
        {
            if (!Root.activeSelf) return;
            if (waveSize > 0.02f)
            {
                waveTime += dt;
                waveSize *= Mathf.Exp(-dt * 7);
                hot.localPosition = new Vector3(MainX(wave) + Mathf.Sin(waveTime * 95) * 0.0024f * waveSize, 0, 0.0016f);
            }
            else if (hot.gameObject.activeSelf) hot.gameObject.SetActive(false);
            if (!Busy)
            {
                // 穿完了，转台转回来
                turned -= turned * (1 - Mathf.Exp(-dt * 6));
                table.localRotation = Quaternion.Euler(0, turned * 90, 0);
                return;
            }
            // 竖线拉完，转台先转过去
            if (at >= Mains && turned < 1)
            {
                if (turned == 0) OnTurn?.Invoke();
                turned = Mathf.Min(1, turned + dt / 0.55f);
                Show(at);
                return;
            }
            // 松手：正在拉的这根拉完就停
            if (held) rate = Mathf.Min(9.5f, rate + dt * 2.6f);
            else if (at % 1 < 0.02f) rate = 0;
            var before = Mathf.FloorToInt(at);
            var next = at + rate * dt;
            if (!held) next = Mathf.Min(next, Mathf.Ceil(at - 0.02f));
            if (before < Mains) next = Mathf.Min(next, Mains);
            at = Mathf.Min(Pulls, next);
            for (var n = before; n < Mathf.FloorToInt(at + 1e-4f); n++) OnPull?.Invoke(n, n >= Mains ? Half(CrossY(n - Mains), B, A) / A : Half(MainX(MainAt(n)), A, B) / B);
            Show(at);
            if (at < Pulls - 1e-4f) return;
            Busy = false;
            at = Pulls;
            OnDone?.Invoke();
        }

        void Show(float at)
        {
            table.localRotation = Quaternion.Euler(0, Ease(turned) * 90, 0);
            // 线先穿过去（前四成），再拉紧（到八成五），夹住
            var done = Mathf.FloorToInt(at + 1e-4f);
            var u = Mathf.Max(0, at - done);
            var feed = Mathf.Clamp01(u / 0.4f);
            var pull = Ease(Mathf.Clamp01((u - 0.4f) / 0.45f));
            var n = done + feed;
            mains.Draw(Mathf.Min(Mains, n));
            crosses.Draw(Mathf.Max(0, (done < Mains ? 0 : n) - Mains));
            // 从拍框出来，拉到夹线的滚筒上
            var on = Busy && u > 0.02f && done < Pulls;
            var cross = done >= Mains;
            var line = Mathf.Min(done, Pulls - 1);
            var x = cross ? CrossY(line - Mains) : MainX(MainAt(line));
            var edge = cross ? Half(x, B, A) : Half(x, A, B);
            // 转过去以后，拍头顶朝左：横线从下往上，是从右往左
            var side = cross ? -x : x;
            var reach = 0.25f + 0.05f * pull;
            head.localPosition = new Vector3(0, Table, -reach);
            if (tail.gameObject.activeSelf != on) tail.gameObject.SetActive(on);
            if (on)
            {
                var a = new Vector3(side, Table + Lift, -(edge + 0.004f));
                var d = new Vector3(Mathf.Clamp(side, -0.02f, 0.02f), Table + 0.103f, -(reach + 0.006f)) - a;
                tail.localPosition = a;
                tail.localRotation = Quaternion.FromToRotation(Vector3.up, d.normalized);
                tail.localScale = new Vector3(1, d.magnitude * feed, 1);
            }
            if (clip.gameObject.activeSelf != Busy) clip.gameObject.SetActive(Busy);
            if (done > 0 || u > 0.85f)
            {
                var k = Mathf.Max(0, u > 0.85f ? done : done - 1);
                var c = k >= Mains;
                var cx = c ? -CrossY(k - Mains) : MainX(MainAt(k));
                if (c == cross || turned == 0) clip.localPosition = new Vector3(cx, Table + Lift - 0.044f, -((c ? Half(cx, B, A) : Half(cx, A, B)) - 0.02f));
            }
            else clip.localPosition = new Vector3(0.1f, Table + 0.03f, -0.2f);
            dial.Write(on ? pull * pounds : Busy ? 0 : pounds, pounds);
        }

        /// <summary>画面上的一点落在哪根竖线上；没碰到拍面返回 −1</summary>
        public int Touch(Ray ray)
        {
            var (o, d) = (lying.InverseTransformPoint(ray.origin), lying.InverseTransformDirection(ray.direction));
            if (Mathf.Abs(d.z) < 1e-4f) return -1;
            var p = o - d * (o.z / d.z);
            if (Mathf.Abs(p.x) > RX || Mathf.Abs(p.y) > Half(p.x, RX, RY)) return -1;
            return Mathf.Clamp(Mathf.RoundToInt(p.x / 0.0078f + (Mains - 1) / 2f), 0, Mains - 1);
        }
        /// <summary>弹一下这根，返回它多长（0–1）</summary>
        public float Pluck(int i)
        {
            (wave, waveSize, waveTime) = (i, 1, 0);
            hot.gameObject.SetActive(true);
            var y = Half(MainX(i), A, B);
            hot.localPosition = new Vector3(MainX(i), 0, 0.0016f);
            hot.localScale = new Vector3(1, y * 2, 1);
            return y / B;
        }

        public void Dispose()
        {
            racket.Dispose();
            dial.Dispose();
            foreach (var o in made) UnityEngine.Object.DestroyImmediate(o);
            foreach (var o in new UnityEngine.Object[] { paint, cord, white, lcd, Root }) UnityEngine.Object.DestroyImmediate(o);
        }

        /// <summary>一批线合成一个网格，按拉的先后排：画到第几根，只要改画多少个三角形</summary>
        sealed class Threads
        {
            public readonly GameObject On;
            readonly Mesh mesh;
            /// <summary>每一根从第几个下标开始，最后一个是总数</summary>
            readonly int[] from;
            int shown = -1;

            public Threads(List<Vector3[]> paths, float radius, Material with, Transform on, List<Mesh> made)
            {
                var (p, n, u, t) = (new List<Vector3>(), new List<Vector3>(), new List<Vector2>(), new List<int>());
                from = new int[paths.Count + 1];
                for (var w = 0; w < paths.Count; w++)
                {
                    var path = paths[w];
                    var along = (path[^1] - path[0]).normalized;
                    var side = new Vector3(-along.y, along.x, 0);
                    var start = p.Count;
                    for (var k = 0; k < path.Length; k++)
                    {
                        foreach (var way in new[] { side, Vector3.back, -side, Vector3.forward })
                        {
                            p.Add(path[k] + way * radius);
                            n.Add(way);
                            u.Add(Vector2.zero);
                        }
                        if (k == 0) continue;
                        for (var e = 0; e < 4; e++)
                        {
                            var (a, b) = (start + (k - 1) * 4 + e, start + (k - 1) * 4 + (e + 1) % 4);
                            t.AddRange(new[] { a, a + 4, b, b, a + 4, b + 4 });
                        }
                    }
                    from[w + 1] = t.Count;
                }
                mesh = new Mesh { name = "threads", hideFlags = HideFlags.DontSave };
                mesh.SetVertices(p);
                mesh.SetNormals(n);
                mesh.SetUVs(0, u);
                mesh.SetTriangles(t, 0);
                mesh.RecalculateBounds();
                made.Add(mesh);
                On = Gear.Put("threads", mesh, with, on);
            }

            public void Draw(float n)
            {
                var i = Mathf.Clamp(Mathf.FloorToInt(n), 0, from.Length - 1);
                var part = i < from.Length - 1 ? (from[i + 1] - from[i]) * (n - i) : 0;
                var count = from[i] + Mathf.FloorToInt(part / 24) * 24;
                if (count == shown) return;
                shown = count;
                On.SetActive(count > 0);
                if (count > 0) mesh.SetSubMesh(0, new UnityEngine.Rendering.SubMeshDescriptor(0, count), UnityEngine.Rendering.MeshUpdateFlags.DontRecalculateBounds | UnityEngine.Rendering.MeshUpdateFlags.DontValidateIndices);
            }
        }

        /// <summary>磅数表：十个数字先画在一张图上，走数的时候只挪贴图坐标。到了定好的磅数，整块变绿</summary>
        sealed class Dial : IDisposable
        {
            const int Cell = 64, High = 96, Slots = 6;
            readonly Texture2D map;
            readonly Mesh mesh;
            readonly Vector2[] uv = new Vector2[Slots * 4];
            int shown = -1;
            bool lit;

            public Dial(ITextPainter text, Transform on, List<Mesh> made, out Material lcd)
            {
                var c = new Canvas(Cell * 12, High * 2, true) { Text = text };
                for (var row = 0; row < 2; row++)
                {
                    c.FillStyle = row == 0 ? Palette.Ink : Palette.Lime;
                    c.FillRect(0, row * High, Cell * 12, High);
                    c.FillStyle = row == 0 ? Palette.Lime : Palette.Ink;
                    c.TextAlign = TextAlign.Center;
                    c.Font(Sheets.Heavy, 84);
                    for (var i = 0; i < 11; i++) c.FillText(i < 10 ? ((char)('0' + i)).ToString() : ".", Cell * (i + 0.5), High * (row + 0.53));
                }
                map = new Texture2D(Cell * 12, High * 2, TextureFormat.RGBA32, true) { wrapMode = TextureWrapMode.Clamp, anisoLevel = 4, hideFlags = HideFlags.DontSave };
                map.SetPixelData(c.Pixels, 0);
                map.Apply(true);
                lcd = new Material(Shader.Find("Badie/Print")) { hideFlags = HideFlags.DontSave };
                lcd.SetTexture("_Map", map);
                // 六格：空白、十位、个位、小数点、十分位、空白
                float[] wide = { 0.5f, 1, 1, 0.5f, 1, 0.5f };
                var (points, faces) = (new Vector3[Slots * 4], new int[Slots * 6]);
                var x = -0.055f;
                for (var i = 0; i < Slots; i++)
                {
                    var next = x + 0.11f * wide[i] / 4.5f;
                    // 屏幕平躺在拉线头上：上边朝里
                    points[i * 4] = new Vector3(x, 0.0855f, -0.0985f);
                    points[i * 4 + 1] = new Vector3(next, 0.0855f, -0.0985f);
                    points[i * 4 + 2] = new Vector3(x, 0.0855f, -0.0435f);
                    points[i * 4 + 3] = new Vector3(next, 0.0855f, -0.0435f);
                    new[] { i * 4, i * 4 + 2, i * 4 + 1, i * 4 + 1, i * 4 + 2, i * 4 + 3 }.CopyTo(faces, i * 6);
                    x = next;
                }
                mesh = new Mesh { name = "dial", hideFlags = HideFlags.DontSave };
                mesh.vertices = points;
                mesh.normals = Array.ConvertAll(points, _ => Vector3.up);
                mesh.colors32 = new Color32[points.Length];
                mesh.uv = uv;
                mesh.triangles = faces;
                mesh.RecalculateBounds();
                made.Add(mesh);
                Gear.Put("dial", mesh, lcd, on).layer = 0;
            }

            public void Write(float now, float full)
            {
                var ready = now >= full - 0.05f;
                var n = Mathf.RoundToInt((ready ? full : now) * 10);
                if (n == shown && ready == lit) return;
                (shown, lit) = (n, ready);
                Span<int> cells = stackalloc int[Slots] { 11, n >= 100 ? n / 100 : 11, n / 10 % 10, 10, n % 10, 11 };
                for (var i = 0; i < Slots; i++)
                {
                    // 小数点、两头的空白只占半格：取中间那一半
                    var thin = i is 0 or 3 or 5 ? 0.25f : 0;
                    float a = (cells[i] + thin) / 12, b = (cells[i] + 1 - thin) / 12, low = ready ? 0.01f : 0.51f;
                    uv[i * 4] = new Vector2(a, low);
                    uv[i * 4 + 1] = new Vector2(b, low);
                    uv[i * 4 + 2] = new Vector2(a, low + 0.48f);
                    uv[i * 4 + 3] = new Vector2(b, low + 0.48f);
                }
                mesh.uv = uv;
            }

            public void Dispose() => UnityEngine.Object.DestroyImmediate(map);
        }
    }

    /// <summary>冠军的奖杯：一人多高，决赛打完从地里冒出来。三站三个颜色。对应网页版的 prize.ts</summary>
    public sealed class Prize : IDisposable
    {
        static readonly Dictionary<string, (string Body, string Shade, string Trim)> Metal = new()
        {
            ["city"] = ("#f0a06a", "#b0708a", "#ffd9b8"), ["national"] = ("#e9ecf6", "#8f93bd", "#ffffff"), ["masters"] = ("#ffd23f", "#c98a52", "#fff3b0"),
        };
        public readonly GameObject Root = new("prize");
        readonly Mesh mesh;
        readonly Material metal;
        float t;
        int way = 1;

        public Prize(Props props)
        {
            mesh = props.Mesh("prize", Rules.Style.Pop);
            metal = new Material(Shader.Find("Badie/Racket")) { hideFlags = HideFlags.DontSave };
            Gear.Put("cup", mesh, metal, Root.transform);
            Root.SetActive(false);
        }
        public bool Shown => Root.activeSelf;

        /// <summary>从 at 那里冒出来，正面朝着 way 那边的镜头</summary>
        public void Show(string cup, Vector3 at, int way)
        {
            var (body, shade, trim) = Metal[cup];
            Vector4 C(string hex, float shine)
            {
                var c = Paint.Of(hex);
                return new Vector4(c.r, c.g, c.b, shine);
            }
            metal.SetVectorArray("_Colors", new[] { C(body, 0.85f), C(trim, 0.85f), C("#2b2733", 0.3f), C("#e9e4f0", 0.6f), C("#d4f33f", 0) });
            metal.SetVector("_Shade", C(shade, 1));
            (t, this.way) = (0, way);
            Root.transform.position = at + Vector3.down * 2;
            Root.SetActive(true);
        }
        public void Hide()
        {
            if (Root.activeSelf) Root.SetActive(false);
        }

        /// <summary>beat：音乐到第几拍，每拍跟着弹一下</summary>
        public void Step(float dt, float beat, bool calm)
        {
            if (!Root.activeSelf) return;
            t += dt;
            // 冒过头一点再落回来
            var u = calm ? 1 : Mathf.Clamp01((t - 0.35f) / 0.7f);
            var up = u >= 1 ? 1 : 1 + 2.4f * Mathf.Pow(u - 1, 3) + 1.4f * Mathf.Pow(u - 1, 2);
            var hop = calm ? 0 : Mathf.Exp(-(beat - Mathf.Floor(beat)) * 6) * 0.035f;
            var o = Root.transform;
            o.position = new Vector3(o.position.x, -2 * (1 - up), o.position.z);
            o.localScale = new Vector3(1 - hop * 0.5f, 1 + hop, 1 - hop * 0.5f);
            o.rotation = Quaternion.Euler(0, (way == 1 ? 0 : 180) - (calm ? 0 : Mathf.Sin(t * 0.9f) * 24), 0);
        }

        public void Dispose()
        {
            foreach (var o in new UnityEngine.Object[] { mesh, metal, Root }) UnityEngine.Object.DestroyImmediate(o);
        }
    }
}
