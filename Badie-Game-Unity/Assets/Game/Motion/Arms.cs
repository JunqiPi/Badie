// 第一视角只画自己的两只手：小臂在腕带里面切断。镜头在头后面一点，整条手臂会露出断口，像飘着的。
//
// 对应网页版 athlete.ts 的 hands() 和 wrap()

using System;
using System.Collections.Generic;
using System.Linq;
using Badie.Rules;

namespace Badie.Motion
{
    /// <summary>第一视角的一块（两只手在一起）。只留用得上的点</summary>
    public sealed class Arms
    {
        /// <summary>每个点抄的是哪个点：花纹、墨线、骨头都照它</summary>
        public readonly List<int> From = new List<int>();
        /// <summary>点在哪。网页的坐标</summary>
        public readonly List<V3> Spots = new List<V3>();
        /// <summary>每个点的法线：腕带才有，手照抄的那个点</summary>
        public readonly List<V3> Flat = new List<V3>();
        public readonly List<int> Index = new List<int>();

        /// <summary>腕带从哪到哪：手肘 = 0，手腕 = 1。手的断口藏在腕带里面</summary>
        const double Start = 0.66, End = 0.9;
        /// <summary>腕带一圈多少个点</summary>
        const int Round = 20;

        /// <summary>own：这个人的皮肤；rest：站姿；bones：骨头的名字。给回两块：手、腕带</summary>
        public static (Arms Hands, Arms Bands) Cut(Fitted own, V3[] rest, string[] bones)
        {
            var (part, spots) = (own.Part, own.Spots);
            var n = part.Count;
            var tri = part.Full;
            var (hands, bands) = (new Arms(), new Arms());
            V3 Spot(int v) => new V3(spots[v * 3], spots[v * 3 + 1], spots[v * 3 + 2]);
            foreach (var side in new[] { "Left", "Right" })
            {
                var mine = Array.ConvertAll(bones, (b) => b.StartsWith(side + "ForeArm", StringComparison.Ordinal) || b.StartsWith(side + "Hand", StringComparison.Ordinal));
                var elbow = rest[side == "Left" ? Bone.LeftForeArm : Bone.RightForeArm];
                var axis = rest[side == "Left" ? Bone.LeftHand : Bone.RightHand] - elbow;
                var at = elbow + axis * (Start * 0.6 + End * 0.4);
                var length = axis.Length;
                axis = axis.Normalized;
                // 过了刀口多远（负的 = 还在手肘那边）；算不算这只手上的
                var past = new double[n];
                var held = new bool[n];
                for (var v = 0; v < n; v++)
                {
                    past[v] = V3.Dot(Spot(v) - at, axis);
                    double sum = 0;
                    for (var k = 0; k < 4; k++) if (mine[part.Joints[v * 4 + k]]) sum += part.Weights[v * 4 + k] / 255.0;
                    held[v] = sum > 0.5;
                }
                var place = new Dictionary<int, int>();
                var near = new List<int>();
                var seen = new HashSet<int>();
                for (var i = 0; i < tri.Length; i += 3)
                {
                    int a = tri[i], b = tri[i + 1], c = tri[i + 2];
                    if (!held[a] || !held[b] || !held[c]) continue;
                    for (var k = 0; k < 3; k++) if (Math.Abs(past[tri[i + k]]) < length * 0.3 && seen.Add(tri[i + k])) near.Add(tri[i + k]);
                    if (past[a] <= 0 && past[b] <= 0 && past[c] <= 0) continue;
                    for (var k = 0; k < 3; k++)
                    {
                        int v = tri[i + k];
                        // 跨在刀口上的三角形：里面那头挪到刀口上，边就是齐的
                        if (!place.TryGetValue(v, out var put)) place[v] = put = hands.Add(v, past[v] < 0 ? Spot(v) + axis * -past[v] : Spot(v));
                        hands.Index.Add(put);
                    }
                }
                bands.Wrap(near.ConvertAll((v) => (v, Spot(v) - elbow)), elbow, axis, length);
            }
            bands.Smooth();
            return (hands, bands);
        }

        /// <summary>照着手腕的粗细套一圈毛巾料的腕带：两头收圆，手肘那头封底。每个点跟着最近的皮肤动</summary>
        void Wrap(List<(int V, V3 At)> near, V3 elbow, V3 axis, double length)
        {
            var u = Cross(V3.Front, axis).Normalized;
            var w = Cross(u, axis);
            // 皮肤上的点：沿着小臂多远、往两边多远
            var spots = near.ConvertAll((q) => (q.V, S: V3.Dot(q.At, axis), X: V3.Dot(q.At, u), Y: V3.Dot(q.At, w)));
            int Ring(double s, double thick, double shrink = 1)
            {
                var some = spots.FindAll((q) => Math.Abs(q.S - s) < 0.014);
                if (some.Count <= 7) some = spots.OrderBy((q) => Math.Abs(q.S - s)).Take(12).ToList();
                double cx = (some.Min((q) => q.X) + some.Max((q) => q.X)) / 2, cy = (some.Min((q) => q.Y) + some.Max((q) => q.Y)) / 2;
                var start = From.Count;
                for (var i = 0; i < Round; i++)
                {
                    double c = JsMath.Cos((double)i / Round * Math.PI * 2), n = JsMath.Sin((double)i / Round * Math.PI * 2);
                    var r = (some.Max((q) => (q.X - cx) * c + (q.Y - cy) * n) + thick) * shrink;
                    double x = cx + c * r, y = cy + n * r;
                    var (by, best) = (0, double.PositiveInfinity);
                    foreach (var q in some)
                    {
                        var gap = JsMath.Hypot(q.X - x, q.Y - y);
                        if (gap < best) (by, best) = (q.V, gap);
                    }
                    Add(by, elbow + axis * s + u * x + w * y);
                }
                return start;
            }
            double from = Start * length, to = End * length;
            var rings = new[] { Ring(from, 0.002, 0.02), Ring(from, 0.002, 0.8), Ring(from + 0.002, 0.004), Ring(from + 0.008, 0.0075), Ring((from + to) / 2, 0.0085), Ring(to - 0.008, 0.0075), Ring(to - 0.002, 0.004), Ring(to, -0.003) };
            for (var k = 1; k < rings.Length; k++)
                for (var i = 0; i < Round; i++)
                {
                    var j = (i + 1) % Round;
                    int a = rings[k - 1] + i, b = rings[k - 1] + j, c = rings[k] + i, d = rings[k] + j;
                    Index.AddRange(new[] { a, c, b, b, c, d });
                }
        }

        /// <summary>法线：挨着的几个面按大小平均</summary>
        void Smooth()
        {
            for (var i = 0; i < Index.Count; i += 3)
            {
                int a = Index[i], b = Index[i + 1], c = Index[i + 2];
                var face = Cross(Spots[c] - Spots[b], Spots[a] - Spots[b]);
                Flat[a] += face;
                Flat[b] += face;
                Flat[c] += face;
            }
            for (var i = 0; i < Flat.Count; i++) Flat[i] = Flat[i].Normalized;
        }

        int Add(int from, in V3 at)
        {
            From.Add(from);
            Spots.Add(at);
            Flat.Add(default);
            return From.Count - 1;
        }

        static V3 Cross(in V3 a, in V3 b) => new V3(a.Y * b.Z - a.Z * b.Y, a.Z * b.X - a.X * b.Z, a.X * b.Y - a.Y * b.X);
    }
}
