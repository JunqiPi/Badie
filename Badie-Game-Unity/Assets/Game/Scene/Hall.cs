using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using Badie.Rules;
using UnityEngine;
using UnityEngine.Rendering;

namespace Badie.Scene
{
    /// <summary>场馆：地胶、球网、挡板、看台和观众、灯、锦旗、大屏</summary>
    public sealed class Hall : IDisposable
    {
        [StructLayout(LayoutKind.Sequential)]
        struct Seat { public Vector3 p; public float turn, size; public uint wear, skin, hair; }

        public readonly GameObject Root = new("Hall");
        readonly List<UnityEngine.Object> own = new();
        readonly GraphicsBuffer seats;
        readonly Mesh fan, stick;
        readonly Material fans, sticks, boards, pennants;
        readonly int all;
        int sat;

        static readonly int Cheer = Shader.PropertyToID("_Cheer"), Theirs = Shader.PropertyToID("_Theirs"), Lime = Shader.PropertyToID("_Lime"), Bulge = Shader.PropertyToID("_Bulge");

        public Hall(Props props, Func<string, Texture2D> picture)
        {
            Material Make(string shader, Action<Material> set = null)
            {
                var m = new Material(Shader.Find(shader)) { hideFlags = HideFlags.DontSave };
                own.Add(m);
                set?.Invoke(m);
                return m;
            }
            GameObject Put(string name, Material m, int layer = 0)
            {
                var mesh = props.Mesh(name);
                own.Add(mesh);
                var o = new GameObject(name) { layer = layer };
                o.transform.SetParent(Root.transform, false);
                o.AddComponent<MeshFilter>().sharedMesh = mesh;
                o.AddComponent<MeshRenderer>().sharedMaterial = m;
                return o;
            }
            Put("far", Make("Badie/Hall", m => { m.SetShaderPassEnabled("Cast", false); m.SetShaderPassEnabled("Ink", false); }));
            Put("near", Make("Badie/Hall", m => m.SetShaderPassEnabled("Ink", false)));
            if (Style.Pop)
            {
                // 窗外的夜景、灯带、带描边的裁判
                Put("panes", Make("Badie/Print", m => { m.SetTexture("_Map", picture("skyline")); m.SetVector("_Color", Paint.Of("#b9b0d8")); m.SetFloat("_Clear", 1); }));
                Put("tubes", Make("Badie/Glow"));
                Put("halos", Make("Badie/Glow", m => { m.renderQueue = 2950; m.SetFloat("_Halo", 1); m.SetFloat("_Dst", 1); m.SetFloat("_Z", 0); }));
                Put("judges", Make("Badie/Hall", m => m.SetFloat("_Line", 1)));
                Put("faces", Make("Badie/Print", m => m.SetTexture("_Map", picture("faces"))));
            }
            boards = Make("Badie/Boards", m => m.SetTexture("_Map", picture(Style.Pop ? "boards-pop" : "boards")));
#if BADIE_CN
            // 国内版不露网址：挡板上只剩 badie
            boards.SetFloat("_Bare", 1);
#endif
            Put("boards", boards);
            Put("tape", Make("Badie/Net", m => { m.SetFloat("_Tape", 1); m.SetFloat("_Src", 1); m.SetFloat("_Dst", 0); m.SetFloat("_Z", 1); }), CourtPipeline.Shiny);
            Put("net", Make("Badie/Net", m => { m.renderQueue = 3000; m.SetShaderPassEnabled("Cast", false); }));
            Put("haze", Make("Badie/Haze"));
            pennants = Make("Badie/Print", m => { m.SetTexture("_Map", picture("pennants")); m.SetFloat("_On", 0); });
            Put("pennants", pennants);

            var ground = new Mesh { name = "floor" };
            ground.SetVertices(new[] { new Vector3(-23, 0, -26), new Vector3(-23, 0, 26), new Vector3(23, 0, 26), new Vector3(23, 0, -26) });
            ground.SetTriangles(new[] { 0, 1, 2, 0, 2, 3 }, 0);
            own.Add(ground);
            var floor = new GameObject("floor");
            floor.transform.SetParent(Root.transform, false);
            floor.AddComponent<MeshFilter>().sharedMesh = ground;
            floor.AddComponent<MeshRenderer>().sharedMaterial = Make("Badie/Floor", m => { m.renderQueue = 2450; m.SetTexture("_Word", picture("word")); });

            // 观众
            all = props.Info.fans;
            var at = props.Seats;
            var tints = props.Tints;
            var rows = new Seat[all];
            for (var i = 0; i < all; i++) rows[i] = new Seat { p = new Vector3(at[i * 5], at[i * 5 + 1], at[i * 5 + 2]), turn = at[i * 5 + 3], size = at[i * 5 + 4], wear = tints[i * 3], skin = tints[i * 3 + 1], hair = tints[i * 3 + 2] };
            // 走 GLES 的手机不能在顶点里读缓冲，换成一张图（Crowd.shader）
            var sheet = SystemInfo.graphicsDeviceType is GraphicsDeviceType.OpenGLES3 or GraphicsDeviceType.OpenGLCore ? Sheet(rows) : null;
            if (sheet) own.Add(sheet);
            else
            {
                seats = new GraphicsBuffer(GraphicsBuffer.Target.Structured, all, Marshal.SizeOf<Seat>());
                seats.SetData(rows);
            }
            void Sit(Material m)
            {
                if (sheet) m.SetTexture("_SeatSheet", sheet);
                else m.SetBuffer("_Seats", seats);
            }
            fan = props.Mesh("fan");
            stick = props.Mesh("stick");
            own.Add(fan);
            own.Add(stick);
            fans = Make("Badie/Crowd", Sit);
            sticks = Make("Badie/Crowd", m => { Sit(m); m.SetFloat("_Stick", 1); });
            if (Style.Pop)
            {
                // 霓虹场馆的观众是一片紫色的影子，两边球迷的颜色定死，不跟对手换
                fans.SetVector("_Ours", Firm("#b0409c"));
                fans.SetVector("_Yours", Firm("#3f74c4"));
                sticks.SetVector("_Ours", Firm("#ff4fd8"));
                sticks.SetVector("_Yours", Firm("#3df2ff"));
            }
            Shader.SetGlobalVector(Lime, Paint.Of("#d4f33f"));
            Fill(1);
            Wear("#ff7d6b");
            Shader.SetGlobalVector(Bulge, Vector4.zero);
        }

        /// <summary>一个人一列，从上到下：在哪和朝哪、多大、衣服、皮肤、头发</summary>
        static Texture2D Sheet(Seat[] rows)
        {
            var (n, all) = (rows.Length, new Color[rows.Length * 5]);
            static Color Four(uint x) => new((x & 255) / 255f, (x >> 8 & 255) / 255f, (x >> 16 & 255) / 255f, (x >> 24) / 255f);
            for (var i = 0; i < n; i++)
            {
                var s = rows[i];
                (all[i], all[n + i], all[2 * n + i], all[3 * n + i], all[4 * n + i]) = (new Color(s.p.x, s.p.y, s.p.z, s.turn), new Color(s.size, 0, 0), Four(s.wear), Four(s.skin), Four(s.hair));
            }
            var t = new Texture2D(n, 5, TextureFormat.RGBAFloat, false, true) { name = "seats", filterMode = FilterMode.Point };
            t.SetPixels(all);
            t.Apply(false, true);
            return t;
        }

        static Vector4 Firm(string color)
        {
            Vector4 c = Paint.Of(color);
            c.w = 1;
            return c;
        }

        /// <summary>换对手：对面那头的球迷、挡板上的字换成他的颜色</summary>
        public void Wear(string accent)
        {
            var c = Paint.Of(accent);
            Shader.SetGlobalVector(Theirs, c);
            boards.SetVector("_Rival", c);
        }
        /// <summary>正在打的是第几位对手，他那面锦旗亮着</summary>
        public void Rival(int i) => pennants.SetFloat("_On", i);
        /// <summary>坐多满，0–1</summary>
        public void Fill(float share) => sat = Mathf.RoundToInt(all * Mathf.Clamp01(share));

        float time, excite, want, pulse, groove, push, speed;
        Vector2 hit;
        public void Roar(float amount) => want = Mathf.Max(want, amount);
        /// <summary>全场跟着音乐一起上下；null = 各拍各的</summary>
        public void Groove(float? beat)
        {
            groove = beat.HasValue ? 1 : 0;
            pulse = beat.HasValue ? -Mathf.Cos(2 * Mathf.PI * beat.Value) : 0;
        }
        /// <summary>球碰到网：往球飞的方向鼓起来，再晃回来</summary>
        public void Strike(float x, float y, float way) => (hit, speed) = (new Vector2(x, y), way);

        public void Step(float dt)
        {
            time += dt;
            want *= Mathf.Exp(-dt * 0.9f);
            excite += (want - excite) * (1 - Mathf.Exp(-dt * 6));
            boards.SetFloat("_Glow", 0.34f + 0.3f * Mathf.Min(1, excite) * (0.6f + 0.4f * Mathf.Sin(time * 11)));
            Shader.SetGlobalVector(Cheer, new Vector4(time, excite, pulse, groove));
            speed += (-push * 420 - speed * 9) * dt;
            push += speed * dt;
            Shader.SetGlobalVector(Bulge, new Vector4(hit.x, hit.y, push, 0));
        }

        /// <summary>每帧画之前叫一次</summary>
        public void Draw()
        {
            if (sat == 0) return;
            var all = new Bounds(Vector3.zero, Vector3.one * 60);
            Graphics.RenderMeshPrimitives(new RenderParams(fans) { worldBounds = all }, fan, 0, sat);
            Graphics.RenderMeshPrimitives(new RenderParams(sticks) { worldBounds = all }, stick, 0, sat * 2);
        }

        public void Dispose()
        {
            seats?.Dispose();
            foreach (var o in own) UnityEngine.Object.DestroyImmediate(o);
            UnityEngine.Object.DestroyImmediate(Root);
        }
    }
}
