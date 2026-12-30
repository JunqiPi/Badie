using System;
using System.Collections.Generic;
using UnityEngine;

namespace Badie.Scene
{
    /// <summary>
    /// 球拍的网格，每种外形现搭一份：拍框、三通、中杆、锥帽、手胶，外加翅膀、角、冰晶这些长在外沿上的东西。
    /// 尺寸和线孔的位置都一样（gear.ts 那一支），外形只往外长：打球的手感、穿线机都不受影响。
    /// 贴图坐标 0：x 是第几号颜色，y 是黑边粗细；坐标 2：沿着多远、横着多远、是哪一段（1 拍框 2 中杆 3 装饰 4 手胶）、装饰尖上的颜色
    /// </summary>
    public sealed class Frames
    {
        const float Butt = -0.065f, HeadY = 0.675f - 0.1295f + Butt, RX = 0.0925f, RY = 0.1215f, Bend = 2.22f;
        const int Body = 0, Accent = 1, Dark = 2, Steel = 3, Grip = 4, Third = 5, Glow = 6;
        /// <summary>半圈拍框是拍框自己多少倍宽：花纹按这个铺，粗细都不会拉长</summary>
        public static float Long(bool big) => 0.34f / (2.1f * Tube(big));
        static float Tube(bool big) => 0.0044f * (big ? 2.1f : Rules.Style.Pop ? 1.35f : 1);

        readonly List<Vector3> at = new(), way = new();
        readonly List<Vector2> slot = new();
        readonly List<Vector4> where = new();
        readonly List<int> tris = new();
        readonly bool big;
        readonly float w, rod, hold;
        readonly string form;

        /// <summary>big：画像上用的，拍框和中杆画粗一倍，小图里也看得清花纹</summary>
        public static Mesh Build(string form, bool big) => new Frames(form, big).Done();

        Frames(string form, bool big)
        {
            (this.form, this.big) = (form ?? "", big);
            w = Tube(big);
            rod = 0.0037f * (big ? 1.95f : Rules.Style.Pop ? 1.25f : 1);
            hold = big ? 1.3f : 1;
            Ring();
            Stick();
            Extra();
        }

        Mesh Done()
        {
            var m = new Mesh { name = "racket " + form, hideFlags = HideFlags.DontSave };
            m.SetVertices(at);
            m.SetNormals(way);
            m.SetUVs(0, slot);
            m.SetUVs(2, where);
            m.SetTriangles(tris, 0);
            m.RecalculateBounds();
            Gear.Round(m);
            m.UploadMeshData(true);
            return m;
        }

        // ———— 拍框

        /// <summary>拍框中线上的一点，t 从三通往右绕一圈回来；朝外是哪边</summary>
        static Vector2 On(float t, out Vector2 way)
        {
            Vector2 P(float u)
            {
                var a = (270 + 360 * u) * Mathf.Deg2Rad;
                var (c, s) = (Mathf.Cos(a), Mathf.Sin(a));
                return new Vector2(Mathf.Sign(c) * Mathf.Pow(Mathf.Abs(c), 2 / Bend) * RX, HeadY + Mathf.Sign(s) * Mathf.Pow(Mathf.Abs(s), 2 / Bend) * RY);
            }
            var d = (P(t + 0.004f) - P(t - 0.004f)).normalized;
            way = new Vector2(d.y, -d.x);
            return P(t);
        }

        static float Hill(float x, float from, float to, float soft) => Mathf.SmoothStep(0, 1, (x - from + soft) / soft) * Mathf.SmoothStep(0, 1, (to + soft - x) / soft);

        /// <summary>这一处的截面：往外多宽、多厚（拍框半宽的几倍）、方不方、外沿收不收尖</summary>
        (float Out, float Deep, float Square, float Keen) Cut(float t)
        {
            var h = 1 - Mathf.Abs(2 * t - 1);
            switch (form)
            {
                case "box": return (1.2f, 1.5f, 4.5f, 0);
                case "armor": return (1.15f + 1.15f * Hill(h, 0.26f, 0.4f, 0.02f) + 0.85f * Hill(h, 0.66f, 0.76f, 0.02f), 1.55f + 0.3f * Hill(h, 0.26f, 0.4f, 0.02f), 5, 0);
                case "blade": case "fin": return (1.0f + 0.75f * Hill(h, 0.16f, 0.5f, 0.2f), 1.25f, 2, 0.75f);
                case "node": return (1 + 0.42f * Mathf.Exp(-Mathf.Pow((Mathf.Repeat(h * 5 + 0.5f, 1) - 0.5f) / 0.075f, 2)), 1.3f, 2, 0);
                case "zig": return (1.15f, 1.4f, 3.4f, 0.4f);
                case "horn": case "star": case "wing": return (1.2f, 1.45f, 2.6f, 0.25f);
                default: return (1.02f, 1.3f, 2, 0);
            }
        }

        void Ring()
        {
            var (n, m) = big ? (144, 14) : (88, 8);
            var grid = new Vector3[n + 1, m + 1];
            var core = new Vector3[n + 1];
            for (var i = 0; i <= n; i++)
            {
                var t = i / (float)n;
                var p = On(t, out var o);
                var c = Cut(t);
                var (mid, half) = ((c.Out - 1) / 2 * w, (c.Out + 1) / 2 * w);
                core[i] = p + o * mid;
                for (var k = 0; k <= m; k++)
                {
                    var a = k * Mathf.PI * 2 / m;
                    float Fat(float x) => Mathf.Abs(x) < 1e-5f ? 0 : Mathf.Sign(x) * Mathf.Pow(Mathf.Abs(x), 2 / c.Square);
                    var (x, z) = (Fat(Mathf.Cos(a)), Fat(Mathf.Sin(a)));
                    z *= 1 - c.Keen * Mathf.Pow(Mathf.Max(0, x), 1.6f);
                    grid[i, k] = (Vector3)(p + o * (mid + half * x)) + new Vector3(0, 0, z * c.Deep * w);
                }
            }
            Skin(grid, core, true, true, (i, k) => (Body, 2, new Vector4(i / (float)n, (Mathf.Cos(k * Mathf.PI * 2 / m) + 1) / 2, 1, 0)));
            // 线孔那一圈：拍框里侧一道细的深色
            var hole = new Vector3[n + 1, 6];
            for (var i = 0; i <= n; i++)
            {
                var p = On(i / (float)n, out var o) - o * (w * 0.96f);
                core[i] = p;
                for (var k = 0; k < 6; k++)
                {
                    var a = k * Mathf.PI * 2 / 5;
                    hole[i, k] = (Vector3)(p + o * (Mathf.Cos(a) * 0.0012f)) + new Vector3(0, 0, Mathf.Sin(a) * w * 0.5f);
                }
            }
            Skin(hole, core, true, true, (_, _) => (Dark, 0, default));
        }

        // ———— 三通、中杆、锥帽、手胶

        void Stick()
        {
            var joint = HeadY - RY;
            var f = rod / 0.0037f;
            Lathe(joint, 0.62f, Accent, 1.3f, 16, (0, 0.004f), (0.0118f * f, 0.003f), (0.0092f * f, -0.004f), (0.0056f * f, -0.012f), (0.0046f * f, -0.03f), (0, -0.0301f));
            var from = 0.142f + Butt;
            var to = joint - 0.02f;
            const int rows = 16;
            var turn = big ? 14 : 10;
            var tube = new Vector3[rows + 1, turn + 1];
            var core = new Vector3[rows + 1];
            for (var i = 0; i <= rows; i++)
            {
                core[i] = new Vector3(0, Mathf.Lerp(to, from, i / (float)rows), 0);
                for (var k = 0; k <= turn; k++) tube[i, k] = core[i] + Quaternion.Euler(0, k * 360f / turn, 0) * new Vector3(rod, 0, 0);
            }
            Skin(tube, core, false, true, (i, k) => (Dark, 2, new Vector4(i / (float)rows, Side(k, turn), 2, 0)));

            // 锥帽：喇叭形，下沿一道第二色。最贵的几把锥帽是一节一节的
            var g = hold;
            var cone = from - 0.01f;
            var grand = form is "wing" or "zig" or "horn" or "star";
            if (grand)
            {
                Lathe(cone, 1, Accent, 1.6f, 18, (0, 0.05f), (rod * 1.25f, 0.05f), (rod * 1.7f, 0.042f), (rod * 1.3f, 0.038f), (rod * 1.5f, 0.026f), (0.0125f * g, 0.018f), (0.0095f * g, 0.013f), (0.0145f * g, 0.002f), (0.0135f * g, 0), (0, -0.0001f));
                Lathe(cone - 0.001f, 1, Glow, 0, 18, (0, 0.0172f), (0.0118f * g, 0.0165f), (0.0118f * g, 0.0135f), (0, 0.013f));
            }
            else
            {
                Lathe(cone, 1, Body, 1.3f, 18, (0, 0.04f), (rod * 1.24f, 0.0395f), (rod * 1.45f, 0.026f), (0.0088f * g, 0.012f), (0.0126f * g, 0), (0, -0.0001f));
                Lathe(cone + 0.0005f, 1, Accent, 0, 18, (0, 0.013f), (0.0091f * g, 0.0125f), (0.0121f * g, 0.0045f), (0, 0.004f));
            }

            // 手胶：缠出来的斜棱
            var (up, round) = big ? (72, 18) : (44, 12);
            var wrap = new Vector3[up + 1, round + 1];
            core = new Vector3[up + 1];
            for (var i = 0; i <= up; i++)
            {
                var y = Butt + 0.142f * i / up;
                core[i] = new Vector3(0, y, 0);
                var r = Mathf.Lerp(0.0134f, 0.0128f, i / (float)up) * g;
                for (var k = 0; k <= round; k++)
                {
                    var a = k * Mathf.PI * 2 / round;
                    var ridge = 1 + 0.06f * Mathf.Pow(Mathf.Max(0, Mathf.Sin(y * 270 + a)), 8);
                    wrap[i, k] = new Vector3(Mathf.Cos(a) * r * ridge, y, Mathf.Sin(a) * r * ridge * 0.92f);
                }
            }
            Skin(wrap, core, false, true, (i, k) => (Grip, 2, new Vector4(Butt + 0.142f * i / up, k / (float)round, 4, 0)));
            Lathe(Butt + 0.1385f, 1, Accent, 0, 18, (0, 0.0038f), (0.0135f * g, 0.0037f), (0.0137f * g, -0.0037f), (0, -0.0038f));
            Lathe(Butt, 1, grand ? Accent : Body, 1.3f, 18, (0, 0.006f), (0.0142f * g, 0.0055f), (0.0156f * g, 0.0005f), (0.0156f * g, -0.0035f), (0.0128f * g, -0.0055f), (0, -0.0056f));
            if (grand) Ball(new Vector3(0, Butt - 0.0075f, 0), 0.0098f * g, Glow, 1.6f);
            else Lathe(Butt - 0.0056f, 1, Accent, 0, 18, (0, 0.0002f), (0.0085f * g, 0), (0.0084f * g, -0.0008f), (0, -0.0009f));
        }

        // ———— 长在外面的东西

        /// <summary>从拍框外沿长出来的一片：在 t 这儿，顺着拍框往上斜 lean（0 = 直着往外，1 = 贴着拍框走），多长、多宽、往里还是往外弯</summary>
        void Sprout(float t, float lean, float length, float wide, float curl, Func<float, float> shape, int a, int b, float deep = 0.5f, float z = 0)
        {
            var p = On(t, out var o);
            // 顺着拍框朝上：右半边是逆时针，左半边反过来
            var along = new Vector2(-o.y, o.x) * (t < 0.5f ? 1 : -1);
            var way = (o * (1 - lean) + along * lean).normalized;
            var bent = (way + along * curl).normalized;
            var from = p + o * (Cut(t).Out - 0.55f) * w;
            Leaf(from, from + way * length * 0.55f, from + way * length * 0.5f + bent * length * 0.5f, wide, shape, wide * deep, a, b, z);
        }

        static float Feather(float u) => Mathf.Sqrt(Mathf.Clamp01(u * 4 + 0.25f)) * Mathf.Pow(1 - u, 0.55f);
        /// <summary>翎毛：边上开两道口子</summary>
        static float Barbs(float u) => Feather(u) * Mathf.Min(1, 0.62f + 5 * Mathf.Min(Mathf.Abs(u - 0.38f), Mathf.Abs(u - 0.66f)));
        static float Thorn(float u) => 1 - u;
        static float Tusk(float u) => Mathf.Pow(1 - u, 0.7f);
        static float Flare(float u) => Mathf.Pow(1 - u, 1.7f);
        static float Petal(float u) => Mathf.Sin(Mathf.PI * Mathf.Pow(Mathf.Clamp01(u * 0.93f + 0.07f), 0.8f));

        void Flower(Vector2 on, float size, float turn, float z)
        {
            for (var i = 0; i < 5; i++)
            {
                var way = (Vector2)(Quaternion.Euler(0, 0, turn + i * 72) * Vector2.up);
                Leaf(on + way * size * 0.1f, on + way * size * 0.55f, on + way * size, size * 0.42f, Petal, size * 0.14f, Third, Accent, z);
            }
            Ball(new Vector3(on.x, on.y, z), size * 0.27f, Glow, 1.2f);
        }

        void Both(Action<Func<float, float>> put)
        {
            put(h => h / 2);
            put(h => 1 - h / 2);
        }

        void Extra()
        {
            var joint = new Vector2(0, HeadY - RY);
            switch (form)
            {
                case "ears":
                    Both(t =>
                    {
                        Sprout(t(0.77f), 0.12f, 0.046f, 0.0235f, 0.15f, u => Mathf.Pow(1 - u, 0.8f), Body, Body, 0.32f);
                        Sprout(t(0.775f), 0.12f, 0.032f, 0.0125f, 0.15f, u => Mathf.Pow(1 - u, 0.8f), Third, Third, 0.95f);
                    });
                    break;
                case "node":
                    Leaf(joint + new Vector2(0.004f, -0.012f), joint + new Vector2(0.026f, -0.012f), joint + new Vector2(0.044f, -0.034f), 0.0085f, Petal, 0.003f, Accent, Body, 0);
                    Leaf(joint + new Vector2(-0.004f, -0.018f), joint + new Vector2(-0.02f, -0.022f), joint + new Vector2(-0.034f, -0.044f), 0.0072f, Petal, 0.003f, Accent, Body, 0);
                    break;
                case "fang":
                    Both(t => Sprout(t(0.13f), 0.5f, 0.03f, 0.0068f, -0.9f, Tusk, Third, Third));
                    break;
                case "armor":
                    Both(t => { for (var i = 0; i < 3; i++) Sprout(t(0.45f + i * 0.055f), 0.45f, 0.017f - i * 0.003f, 0.0075f, 0.4f, Thorn, Body, Glow); });
                    break;
                case "fin":
                    Both(t =>
                    {
                        Sprout(t(0.3f), 0.72f, 0.1f, 0.0165f, 0.15f, Tusk, Accent, Third, 0.22f);
                        Sprout(t(0.2f), 0.6f, 0.056f, 0.0115f, 0.1f, Tusk, Third, Glow, 0.25f);
                        Sprout(t(0.62f), 0.76f, 0.058f, 0.0105f, 0.1f, Tusk, Accent, Third, 0.25f);
                    });
                    break;
                case "plume":
                    // 一根翎毛从一边肩上长出来，中杆上还有几片
                    Leaf(new Vector2(-0.066f, 0.385f), new Vector2(-0.158f, 0.5f), new Vector2(-0.112f, 0.668f), 0.024f, Barbs, 0.005f, Body, Third, -w * 0.3f);
                    Leaf(new Vector2(-0.052f, 0.378f), new Vector2(-0.132f, 0.416f), new Vector2(-0.152f, 0.505f), 0.016f, Barbs, 0.004f, Third, Accent, w * 0.4f);
                    for (var i = 0; i < 4; i++) foreach (var s in new[] { -1, 1 })
                    {
                        var on = new Vector2(s * rod * 0.5f, 0.142f + Butt + 0.045f + i * 0.017f);
                        Leaf(on, on + new Vector2(s * 0.014f, 0.01f), on + new Vector2(s * 0.019f, 0.03f), 0.006f, Feather, 0.0016f, i % 2 == 0 ? Body : Third, Third, 0);
                    }
                    break;
                case "flower":
                    var side = On(0.365f, out var o1);
                    var low = On(0.43f, out var o2);
                    var left = On(0.8f, out var o3);
                    foreach (var z in new[] { -1, 1 })
                    {
                        Flower(joint + new Vector2(0, 0.001f), 0.036f, 0, z * w * 0.7f);
                        Flower(side + o1 * w * 1.1f, 0.043f, 20, z * w * 0.7f);
                        Flower(low + o2 * w * 1.8f, 0.027f, 50, z * w * 0.6f);
                        Flower(left + o3 * w * 0.8f, 0.026f, 10, z * w * 0.6f);
                    }
                    Sprout(0.3f, 0.45f, 0.046f, 0.0115f, 0.3f, Petal, Third, Accent, 0.3f);
                    Sprout(0.845f, 0.1f, 0.036f, 0.009f, -0.6f, Petal, Third, Accent, 0.3f);
                    break;
                case "shard":
                    foreach (var (t, k) in new[] { (0.36f, 0.6f), (0.385f, 0.95f), (0.412f, 1.25f), (0.437f, 0.85f), (0.46f, 0.5f) }) Sprout(t, 0.1f + (t - 0.4f) * 2, 0.07f * k, 0.0115f * Mathf.Sqrt(k), 0, u => Mathf.Min(1, (1 - u) * 2.6f), k > 0.9f ? Accent : Body, Glow, 0.8f);
                    foreach (var (t, k) in new[] { (0.86f, 0.55f), (0.888f, 0.95f), (0.915f, 0.6f) }) Sprout(t, 0.1f, 0.062f * k, 0.0105f * Mathf.Sqrt(k), 0, u => Mathf.Min(1, (1 - u) * 2.6f), k > 0.9f ? Accent : Body, Glow, 0.8f);
                    break;
                case "studs":
                    for (var i = 0; i < 26; i++)
                    {
                        var t = (i + 0.5f) / 26;
                        var p = On(t, out var o);
                        Ball(p + o * w * 1.55f, 0.0062f, i % 3 == 0 ? Glow : i % 3 == 1 ? Accent : Third, 1.2f);
                    }
                    Ball(new Vector3(0, joint.y - 0.012f, 0), 0.0165f, Steel, 2);
                    break;
                case "wing":
                    Both(t =>
                    {
                        // 从下往上一根比一根长，像张开的翅膀
                        for (var i = 0; i < 7; i++) Sprout(t(0.15f + i * 0.055f), 0.45f + i * 0.035f, 0.042f + i * 0.0125f, 0.0098f + i * 0.001f, 0.75f, Feather, i % 2 == 0 ? Body : Accent, Third, 0.35f, (i % 2 - 0.5f) * 0.003f);
                        Sprout(t(0.91f), 0.3f, 0.046f, 0.0105f, -0.5f, Feather, Accent, Third, 0.4f);
                        // 三通两边垂下来的尾羽
                        var s = t(0.2f) < 0.5f ? 1 : -1;
                        Leaf(joint + new Vector2(s * 0.005f, -0.006f), joint + new Vector2(s * 0.042f, -0.018f), joint + new Vector2(s * 0.03f, -0.092f), 0.0098f, Feather, 0.002f, Body, Third, 0);
                    });
                    Sprout(0.5f, 0, 0.064f, 0.0135f, 0, Feather, Accent, Glow, 0.4f);
                    break;
                case "zig":
                    Both(t =>
                    {
                        Bolt(t(0.29f), 0.5f, 0.098f, Glow, Glow);
                        Bolt(t(0.6f), 0.5f, 0.066f, Glow, Glow);
                    });
                    Bolt(0.5f, 0, 0.068f, Glow, Glow);
                    break;
                case "horn":
                    Both(t =>
                    {
                        Sprout(t(0.83f), 0.05f, 0.098f, 0.0098f, 1.5f, Tusk, Accent, Accent, 0.85f);
                        Sprout(t(0.77f), 0.0f, 0.036f, 0.0065f, 0.5f, Tusk, Accent, Accent, 0.85f);
                        for (var i = 0; i < 6; i++) Sprout(t(0.24f + i * 0.082f), 0.42f, 0.014f + 0.0026f * i, 0.0072f + 0.0005f * i, 0.7f, Thorn, Body, Third, 0.5f);
                        var s = t(0.2f) < 0.5f ? 1 : -1;
                        Leaf(joint + new Vector2(s * 0.004f, -0.004f), joint + new Vector2(s * 0.05f, -0.004f), joint + new Vector2(s * 0.044f, -0.056f), 0.0036f, Tusk, 0.0028f, Accent, Accent, 0);
                    });
                    Ball(new Vector3(0, joint.y - 0.01f, 0), 0.0145f, Glow, 2);
                    break;
                case "star":
                    foreach (var t in new[] { 0.5f, 0.292f, 0.708f, 0.125f, 0.875f }) Sprout(t, 0, t == 0.5f ? 0.05f : 0.044f, 0.031f, 0, Flare, Accent, Glow, 0.2f);
                    // 一圈行星环套在三通下面
                    const int n = 40;
                    var ring = new Vector3[n + 1, 7];
                    var core = new Vector3[n + 1];
                    var tip = Quaternion.Euler(68, 0, 0);
                    var spin = Quaternion.Euler(0, 0, 18);
                    var hub = new Vector3(0, joint.y - 0.03f, 0);
                    for (var i = 0; i <= n; i++)
                    {
                        var a = i * Mathf.PI * 2 / n;
                        var out_ = spin * (tip * new Vector3(Mathf.Cos(a), Mathf.Sin(a), 0));
                        var up = spin * (tip * Vector3.forward);
                        core[i] = hub + out_ * 0.036f;
                        for (var k = 0; k <= 6; k++) ring[i, k] = core[i] + out_ * (Mathf.Cos(k * Mathf.PI / 3) * 0.0042f) + up * (Mathf.Sin(k * Mathf.PI / 3) * 0.0014f);
                    }
                    Skin(ring, core, true, true, (_, _) => (Glow, 1.6f, default));
                    Ball(hub, 0.0135f, Third, 2);
                    break;
            }
        }

        /// <summary>一道闪电：底下宽，折两折，尖朝外</summary>
        void Bolt(float t, float lean, float length, int a, int b)
        {
            var p = On(t, out var o);
            var s = t < 0.5f ? 1 : -1;
            var along = new Vector2(-o.y, o.x) * s;
            var way = (o * (1 - lean) + along * lean).normalized;
            var across = new Vector2(way.y, -way.x) * s;
            var from = p + o * w * 0.4f;
            var line = Array.ConvertAll(new[] { (-0.2f, -0.05f), (-0.09f, 0.44f), (-0.29f, 0.4f), (0.1f, 1f), (0.03f, 0.58f), (0.25f, 0.63f), (0.2f, -0.05f) }, q => from + across * (q.Item1 * length) + way * (q.Item2 * length));
            Plate(line, w * 0.62f, a, b, q => Vector2.Dot(q - from, way) / length);
        }

        // ———— 基本的几样

        static float Side(int k, int n) => Mathf.Abs(Mathf.Cos(k * Mathf.PI * 2 / n));

        int Add(Vector3 p, Vector3 n, int s, float px, Vector4 k)
        {
            at.Add(p);
            way.Add(n);
            slot.Add(new Vector2(s, px));
            where.Add(k);
            return at.Count - 1;
        }

        /// <summary>一个三角形，正面朝着法线那边</summary>
        void Tri(int a, int b, int c)
        {
            var n = Vector3.Cross(at[b] - at[a], at[c] - at[a]);
            if (n.sqrMagnitude < 1e-16f) return;
            tris.Add(a);
            if (Vector3.Dot(n, way[a] + way[b] + way[c]) > 0) (b, c) = (c, b);
            tris.Add(c);
            tris.Add(b);
        }

        /// <summary>一张网铺成的面，法线是圆滑的；core 是每一排的中心，法线背着它</summary>
        void Skin(Vector3[,] g, Vector3[] core, bool loop, bool round, Func<int, int, (int Slot, float Px, Vector4 K)> of)
        {
            var (n, m) = (g.GetLength(0) - 1, g.GetLength(1) - 1);
            var first = at.Count;
            for (var i = 0; i <= n; i++)
                for (var k = 0; k <= m; k++)
                {
                    int I(int x) => loop ? (x + n) % n : Mathf.Clamp(x, 0, n);
                    int J(int x) => round ? (x + m) % m : Mathf.Clamp(x, 0, m);
                    var d = Vector3.Cross(g[I(i + 1), k] - g[I(i - 1), k], g[i, J(k + 1)] - g[i, J(k - 1)]);
                    var o = g[i, k] - core[i];
                    if (d.sqrMagnitude < 1e-18f) d = o.sqrMagnitude > 1e-12f ? o : i == 0 ? g[0, 0] - g[1, 0] : g[n, 0] - g[n - 1, 0];
                    else if (Vector3.Dot(d, o) < 0) d = -d;
                    var (s, px, uv) = of(i, k);
                    Add(g[i, k], d.normalized, s, px, uv);
                }
            for (var i = 0; i < n; i++)
                for (var k = 0; k < m; k++)
                {
                    var a = first + i * (m + 1) + k;
                    Tri(a, a + 1, a + m + 1);
                    Tri(a + 1, a + m + 2, a + m + 1);
                }
        }

        /// <summary>转一圈车出来的：从上往下一串（半径，高度）</summary>
        void Lathe(float y, float flat, int s, float px, int sides, params (float R, float Y)[] line)
        {
            var g = new Vector3[line.Length, sides + 1];
            var core = new Vector3[line.Length];
            // 上下的盖子不能照“背着中心”算，中心往里挪到整件的当中
            var middle = 0f;
            foreach (var q in line) middle += (y + q.Y) / line.Length;
            for (var i = 0; i < line.Length; i++)
            {
                core[i] = new Vector3(0, Mathf.Lerp(y + line[i].Y, middle, 0.5f), 0);
                for (var k = 0; k <= sides; k++)
                {
                    var a = k * Mathf.PI * 2 / sides;
                    g[i, k] = new Vector3(Mathf.Cos(a) * line[i].R, y + line[i].Y, Mathf.Sin(a) * line[i].R * flat);
                }
            }
            Skin(g, core, false, true, (_, _) => (s, px, default));
        }

        void Ball(Vector3 on, float r, int s, float px)
        {
            const int up = 8, round = 12;
            var g = new Vector3[up + 1, round + 1];
            var core = new Vector3[up + 1];
            for (var i = 0; i <= up; i++)
            {
                core[i] = on;
                for (var k = 0; k <= round; k++)
                {
                    var (a, b) = (i * Mathf.PI / up, k * Mathf.PI * 2 / round);
                    g[i, k] = on + new Vector3(Mathf.Sin(a) * Mathf.Cos(b), Mathf.Cos(a), Mathf.Sin(a) * Mathf.Sin(b)) * r;
                }
            }
            Skin(g, core, false, true, (_, _) => (s, px, default));
        }

        /// <summary>一片叶子：顺着一条弯线，中间有一道脊，两边收成刃。羽毛、角、花瓣、冰晶都是它</summary>
        void Leaf(Vector2 from, Vector2 mid, Vector2 to, float wide, Func<float, float> shape, float deep, int a, int b, float z)
        {
            var n = big ? 24 : 10;
            var spine = new Vector3[n + 1];
            var edge = new Vector3[n + 1, 2];
            var ridge = new float[n + 1];
            for (var i = 0; i <= n; i++)
            {
                var u = i / (float)n;
                var p = Vector2.Lerp(Vector2.Lerp(from, mid, u), Vector2.Lerp(mid, to, u), u);
                var d = (Vector2.Lerp(mid, to, u) - Vector2.Lerp(from, mid, u)).normalized;
                var k = Mathf.Max(0, shape(u));
                var o = new Vector2(d.y, -d.x) * (wide * k);
                spine[i] = new Vector3(p.x, p.y, z);
                (edge[i, 0], edge[i, 1]) = (new Vector3(p.x - o.x, p.y - o.y, z), new Vector3(p.x + o.x, p.y + o.y, z));
                ridge[i] = Mathf.Max(deep * Mathf.Sqrt(k), 0.0002f);
            }
            foreach (var face in new[] { -1, 1 })
                for (var s = 0; s < 2; s++)
                {
                    var first = at.Count;
                    for (var i = 0; i <= n; i++)
                    {
                        var top = spine[i] + new Vector3(0, 0, face * ridge[i]);
                        var j = Mathf.Min(i, n - 1);
                        var run = spine[j + 1] - spine[j];
                        var slope = edge[j, s] - (spine[j] + new Vector3(0, 0, face * ridge[j]));
                        var o = Vector3.Cross(run, slope).normalized;
                        if (o.z * face < 0) o = -o;
                        var u = i / (float)n;
                        Add(edge[i, s], o, a, 1.7f, new Vector4(u, 0, 3, b));
                        Add(top, o, a, 1.7f, new Vector4(u, 1, 3, b));
                    }
                    for (var i = 0; i < n; i++)
                    {
                        var q = first + i * 2;
                        Tri(q, q + 1, q + 2);
                        Tri(q + 1, q + 3, q + 2);
                    }
                }
        }

        /// <summary>一块照轮廓切出来的板</summary>
        void Plate(Vector2[] line, float half, int a, int b, Func<Vector2, float> along)
        {
            var left = new List<int>();
            for (var i = 0; i < line.Length; i++) left.Add(i);
            float Turn(Vector2 p, Vector2 q, Vector2 r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
            var area = 0f;
            for (var i = 0; i < line.Length; i++) area += line[i].x * line[(i + 1) % line.Length].y - line[(i + 1) % line.Length].x * line[i].y;
            var sign = Mathf.Sign(area);
            var cuts = new List<(int, int, int)>();
            for (var guard = 0; left.Count > 3 && guard < 200; guard++)
                for (var i = 0; i < left.Count; i++)
                {
                    var (x, y, z) = (left[(i + left.Count - 1) % left.Count], left[i], left[(i + 1) % left.Count]);
                    if (Turn(line[x], line[y], line[z]) * sign <= 0) continue;
                    if (left.Exists(q => q != x && q != y && q != z && Turn(line[x], line[y], line[q]) * sign >= 0 && Turn(line[y], line[z], line[q]) * sign >= 0 && Turn(line[z], line[x], line[q]) * sign >= 0)) continue;
                    cuts.Add((x, y, z));
                    left.RemoveAt(i);
                    break;
                }
            cuts.Add((left[0], left[1], left[2]));
            foreach (var face in new[] { -1, 1 })
            {
                var first = at.Count;
                foreach (var p in line) Add(new Vector3(p.x, p.y, face * half), new Vector3(0, 0, face), a, 1.7f, new Vector4(along(p), 1, 3, b));
                foreach (var (x, y, z) in cuts) Tri(first + x, first + y, first + z);
            }
            for (var i = 0; i < line.Length; i++)
            {
                var (p, q) = (line[i], line[(i + 1) % line.Length]);
                var o = new Vector3(q.y - p.y, p.x - q.x, 0).normalized * sign;
                var first = at.Count;
                foreach (var v in new[] { p, q }) foreach (var face in new[] { -1, 1 }) Add(new Vector3(v.x, v.y, face * half), o, a, 1.7f, new Vector4(along(v), 0, 3, b));
                Tri(first, first + 1, first + 2);
                Tri(first + 1, first + 3, first + 2);
            }
        }
    }
}
