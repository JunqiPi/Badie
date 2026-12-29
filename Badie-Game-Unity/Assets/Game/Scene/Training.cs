using System;
using System.Collections.Generic;
using Badie.Rules;
using UnityEngine;

namespace Badie.Scene
{
    /// <summary>训练场上才有的东西：对面亮着的那一块地、飞着和落了一地的球、教练脚边的球筐。对应网页版的 practice.ts</summary>
    public sealed class Training : IDisposable
    {
        /// <summary>最多画几个球：一次训练十个，加上教练手里的</summary>
        const int Most = 18;
        static readonly int Size = Shader.PropertyToID("_Size"), Seen = Shader.PropertyToID("_Seen"), Colors = Shader.PropertyToID("_Colors");

        readonly GameObject root = new("training"), bin = new("bin");
        readonly GameObject lane;
        readonly Material paint, tub;
        readonly Mesh square, bucket;
        readonly List<GameObject> balls = new();
        readonly List<Vector3> turns = new();
        readonly Fx fx;

        Zone? now;
        bool on;
        float pop = 1, flash, clock, seen;

        public Training(Gear gear, Material feather, Fx fx)
        {
            this.fx = fx;
            square = new Mesh { name = "lane", hideFlags = HideFlags.DontSave };
            square.SetVertices(new[] { new Vector3(-0.5f, 0, -0.5f), new Vector3(-0.5f, 0, 0.5f), new Vector3(0.5f, 0, 0.5f), new Vector3(0.5f, 0, -0.5f) });
            square.SetTriangles(new[] { 0, 1, 2, 0, 2, 3 }, 0);
            // 比网先画，网的影子、人的体力弧都在它上面
            paint = new Material(Shader.Find("Badie/Lane")) { renderQueue = 2900, hideFlags = HideFlags.DontSave };
            lane = Gear.Put("lane", square, paint, root.transform);
            lane.layer = 0;
            for (var i = 0; i < Most; i++) balls.Add(Gear.Put("ball", gear.Shuttle, feather, root.transform));

            bin.transform.SetParent(root.transform, false);
            bucket = Bucket();
            tub = new Material(Shader.Find("Badie/Racket")) { hideFlags = HideFlags.DontSave };
            Vector4 C(string hex)
            {
                var c = Paint.Of(hex);
                return new Vector4(c.r, c.g, c.b, 0);
            }
            tub.SetVectorArray(Colors, new[] { C("#ff8f6b"), C("#fff7e6"), C("#17140f"), C("#17140f"), C("#17140f") });
            Gear.Put("bucket", bucket, tub, bin.transform);
            // 球堆得冒出尖来
            for (var i = 0; i < 9; i++)
            {
                var a = i * 2.4f;
                var r = 0.063f * Mathf.Sqrt(i);
                var s = Gear.Put("ball", gear.Shuttle, feather, bin.transform).transform;
                s.localPosition = new Vector3(Mathf.Cos(a) * r, 0.43f - r * 0.16f, Mathf.Sin(a) * r);
                s.localRotation = Quaternion.FromToRotation(Vector3.up, new Vector3(Mathf.Sin(a * 3) * 0.6f, -1, Mathf.Cos(a * 2) * 0.5f).normalized) * Quaternion.AngleAxis(a * Mathf.Rad2Deg, Vector3.up);
                s.localScale = Vector3.one * 1.5f;
            }
            Show(false);
        }

        /// <summary>桶：上宽下窄，一圈卷边。点上写的是第几号颜色、墨线多粗，和球拍用同一个着色器</summary>
        static Mesh Bucket()
        {
            var (at, way, pen, index) = (new List<Vector3>(), new List<Vector3>(), new List<Vector2>(), new List<int>());
            void Quad(int a, int b, int c, int d)
            {
                void Tri(int x, int y, int z)
                {
                    if (Vector3.Dot(Vector3.Cross(at[y] - at[x], at[z] - at[x]), way[x] + way[y] + way[z]) < 0) (y, z) = (z, y);
                    index.AddRange(new[] { x, y, z });
                }
                Tri(a, b, c);
                Tri(b, d, c);
            }
            // 一圈一圈的点，绕起来
            void Ring(int round, int across, Func<float, float, (Vector3 p, Vector3 n)> make, Vector2 mark)
            {
                var from = at.Count;
                for (var i = 0; i <= round; i++)
                    for (var j = 0; j <= across; j++)
                    {
                        var (p, n) = make(i * 2 * Mathf.PI / round, j / (float)across);
                        at.Add(p);
                        way.Add(n.normalized);
                        pen.Add(mark);
                    }
                for (var i = 0; i < round; i++)
                    for (var j = 0; j < across; j++)
                    {
                        var k = from + i * (across + 1) + j;
                        Quad(k, k + 1, k + across + 1, k + across + 2);
                    }
            }
            const float Top = 0.25f, Low = 0.19f, High = 0.4f, Lip = 0.022f;
            Vector3 Out(float a) => new(Mathf.Cos(a), 0, Mathf.Sin(a));
            Ring(26, 1, (a, u) => (Out(a) * Mathf.Lerp(Low, Top, u) + Vector3.up * (High * u), Out(a) + Vector3.down * 0.15f), new Vector2(0, Style.Pop ? 4.4f : 2.2f));
            // 里面看得见的那层：深一点，不描边
            Ring(26, 1, (a, u) => (Out(a) * (Top * u) + Vector3.up * (High - 0.05f), Vector3.up), new Vector2(0, 0));
            Ring(26, 8, (a, u) =>
            {
                var t = u * 2 * Mathf.PI;
                var n = Out(a) * Mathf.Cos(t) + Vector3.up * Mathf.Sin(t);
                return (Out(a) * Top + Vector3.up * High + n * Lip, n);
            }, new Vector2(1, Style.Pop ? 3.4f : 1.6f));
            var m = new Mesh { name = "bucket", hideFlags = HideFlags.DontSave };
            m.SetVertices(at);
            m.SetNormals(way);
            m.SetUVs(0, pen);
            m.SetTriangles(index, 0);
            m.RecalculateBounds();
            return m;
        }

        /// <summary>开始练、练完了</summary>
        public void Show(bool shown)
        {
            root.SetActive(shown);
            (on, seen, flash, now) = (false, 0, 0, null);
            turns.Clear();
            foreach (var b in balls) b.SetActive(false);
        }

        /// <summary>现在要打进哪一块；null = 不亮</summary>
        public void Light(Zone? zone)
        {
            if (zone is { } z && !(now is { } w && w.Equals(z)))
            {
                now = z;
                lane.transform.localPosition = World.Of(BodyRules.ToWorld(-1, new Spot((z.R0 + z.R1) / 2, (z.D0 + z.D1) / 2))) + Vector3.up * 0.007f;
                pop = on ? 0.86f : 0.7f;
            }
            on = zone != null;
        }
        /// <summary>打进去了</summary>
        public void Hit() => flash = 1;

        void Put(int i, Vector3 p, Vector3 dir, float size)
        {
            var b = balls[i];
            if (!b.activeSelf) b.SetActive(true);
            b.transform.SetPositionAndRotation(p, Quaternion.FromToRotation(Vector3.up, dir));
            b.transform.localScale = Vector3.one * size;
        }

        /// <summary>dt 跟着比赛的快慢走</summary>
        public void Step(float dt, Match match, Camera camera)
        {
            clock += dt;
            flash *= Mathf.Exp(-dt * 5);
            seen += ((on ? 1 : 0) - seen) * (1 - Mathf.Exp(-dt * (on ? 20 : 9)));
            pop += (1 - pop) * (1 - Mathf.Exp(-dt * 13));
            var shown = seen > 0.02f && now != null;
            if (lane.activeSelf != shown) lane.SetActive(shown);
            if (shown)
            {
                var z = now.Value;
                var (w, d) = ((float)(z.R1 - z.R0), (float)(z.D1 - z.D0));
                lane.transform.localScale = new Vector3(w * pop, 1, d * pop);
                paint.SetVector(Size, new Vector4(w, d, clock, flash));
                paint.SetFloat(Seen, seen);
            }

            if (bin.activeSelf != match.Multi) bin.SetActive(match.Multi);
            // 放在教练不拿拍的那只手旁边
            var stand = match.Coach.Stand;
            bin.transform.localPosition = World.Of(-(stand.R - match.Foe.Body.Hand * 0.72), 0, -(stand.D + 0.1));

            var n = 0;
            float Near(Vector3 p) => 1.35f * Mathf.Clamp(Vector3.Distance(camera.transform.position, p) * camera.fieldOfView / 300, 1, 1.9f);
            foreach (var b in match.Loose)
            {
                if (n >= Most - 1) break;
                var (p, v) = (World.Of(b.P), World.Of(b.V));
                var size = Near(p);
                if (turns.Count <= n) turns.Add(Vector3.down);
                if (b.Flight != null && v.magnitude > 0.4f) turns[n] = v.normalized;
                else
                {
                    // 躺在地上：球托和羽毛尖着地
                    var flat = new Vector3(turns[n].x, 0, turns[n].z);
                    if (flat.magnitude < 0.05f) flat = new Vector3(0.6f, 0, 0.8f);
                    flat = flat.normalized;
                    flat.y = -0.32f;
                    turns[n] = Vector3.Lerp(turns[n], flat.normalized, 1 - Mathf.Exp(-dt * 16)).normalized;
                }
                if (b.Flight == null) p.y += 0.02f * size;
                fx.Shadow(p);
                Put(n, p, turns[n], size);
                n++;
            }
            if (turns.Count > n) turns.RemoveRange(n, turns.Count - n);
            // 教练手里的下一个：松手让它掉到拍面上；要杀的往上抛
            if (match.Multi && match.Hitter == 1 && match.Foe.Swing is { } s && match.Foe.Contact is { } c && s.T - match.Since < 0.42)
            {
                var left = (float)(s.T - match.Since);
                var p = World.Of(c.P);
                if (c.P.Y > 2) p.y += 0.12f * Mathf.Sin(left / 0.42f * Mathf.PI) - 0.9f * Mathf.Max(0, left / 0.42f - 0.35f);
                else p.y += 4.9f * Mathf.Pow(Mathf.Min(0.24f, left), 2) + 0.02f;
                Put(n++, p, Vector3.down, Near(p));
            }
            for (var i = n; i < Most; i++) if (balls[i].activeSelf) balls[i].SetActive(false);
        }

        public void Dispose()
        {
            foreach (var o in new UnityEngine.Object[] { paint, tub, square, bucket, root }) UnityEngine.Object.DestroyImmediate(o);
        }
    }
}
