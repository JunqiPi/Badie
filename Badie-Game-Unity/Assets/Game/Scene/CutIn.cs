using System;
using Badie.Motion;
using Badie.Rules;
using UnityEngine;

namespace Badie.Scene
{
    public enum CutKind { None, Smash, Save, Finish }
    /// <summary>竖屏、宽屏、手机横着拿：比分牌占的地方不一样，摆法也不一样</summary>
    public enum CutShape { Wide, Tall, Flat }

    /// <summary>
    /// 特写：打出关键一拍时，屏幕边上切进来一小块斜的色带，里面是这个人的脸。我的在右边，对手的在左边。
    /// 只占看台那一块：场地、球、两个人始终看得见，背景不压暗，比赛接着打。只有两种主色：我是柠檬绿，对面是珊瑚红
    /// </summary>
    public sealed class CutIn : IDisposable
    {
        /// <summary>一共多少秒</summary>
        public static float Long(CutKind k) => k switch { CutKind.Smash => 0.85f, CutKind.Save => 0.75f, _ => 1.4f };
        /// <summary>中心离屏幕中线多高、半个带子多宽（都按屏幕高算）、从屏幕边往里伸多少（按屏幕宽算）。界面上的字也按这个摆</summary>
        public static (float up, float half, float reach) Place(CutShape s) => s switch { CutShape.Wide => (0.19f, 0.098f, 0.28f), CutShape.Tall => (0.272f, 0.054f, 0.62f), _ => (0.085f, 0.1f, 0.26f) };
        const float Enter = 0.1f, Leave = 0.14f;
        /// <summary>照相时人放的层：别的东西都不进画面</summary>
        const int Alone = 10;

        public CutKind Kind { get; private set; }
        public int Side { get; private set; } = 1;
        readonly Material material;
        readonly Mesh mesh = new() { name = "cut" };
        readonly GameObject holder = new("cut in");
        readonly Camera lens;
        RenderTexture shot;
        float age, seed, up, girth, reach;
        readonly Vector3[] corners = new Vector3[4];
        readonly Vector2[] points = new Vector2[4];

        static readonly int When = Shader.PropertyToID("_When"), Where = Shader.PropertyToID("_Where"), Who = Shader.PropertyToID("_Who");

        public CutIn()
        {
            material = new Material(Shader.Find("Badie/CutIn")) { hideFlags = HideFlags.DontSave };
            mesh.vertices = corners;
            mesh.uv = points;
            mesh.triangles = new[] { 0, 1, 2, 1, 3, 2 };
            mesh.bounds = new Bounds(Vector3.zero, Vector3.one * 200);
            holder.AddComponent<MeshFilter>().sharedMesh = mesh;
            holder.AddComponent<MeshRenderer>().sharedMaterial = material;
            holder.SetActive(false);
            lens = new GameObject("portrait").AddComponent<Camera>();
            lens.enabled = false;
            lens.cullingMask = 1 << Alone;
            lens.clearFlags = CameraClearFlags.SolidColor;
            lens.backgroundColor = Color.clear;
            lens.farClipPlane = 20;
            lens.allowMSAA = true;
        }

        public static CutShape Shape(Camera c) => c.aspect < 0.9f ? CutShape.Tall : Stage.Lying(c) ? CutShape.Flat : CutShape.Wide;

        /// <summary>拍这个人的脸：镜头跟着头走，身体什么姿势都拍得到正脸偏侧。照相的时候手放下、站直，拍完再摆回去</summary>
        void Shoot(Person who, Camera screen, float turn, CutKind kind)
        {
            var size = Mathf.RoundToInt(Mathf.Clamp(screen.pixelHeight * 0.6f, 320, 1024));
            if (!shot || shot.width != size)
            {
                if (shot) shot.Release();
                shot = new RenderTexture(size, size, 24, RenderTextureFormat.ARGBHalf, RenderTextureReadWrite.Linear) { antiAliasing = 4, hideFlags = HideFlags.DontSave };
                material.SetTexture("_Shot", shot);
            }
            var f = who.Figure;
            Array.Copy(f.Rot, wasRot, wasRot.Length);
            Array.Copy(f.Pos, wasPos, wasPos.Length);
            Array.Fill(f.Rot, Quat.Identity);
            foreach (var b in new[] { Bone.LeftArm, Bone.LeftForeArm, Bone.LeftHand }) f.Rot[b] = Quat.Around(V3.Front, -0.5);
            foreach (var b in new[] { Bone.RightArm, Bone.RightForeArm, Bone.RightHand }) f.Rot[b] = Quat.Around(V3.Front, 0.5);
            var mirror = Math.Sign(f.RootScale.X);
            var head = f.Rot[Bone.Head] = Quat.Around(V3.Side, kind == CutKind.Finish ? -0.06 : 0.12) * Quat.Around(V3.Front, 0.1 * turn * mirror);
            f.Pos[0] = f.Rest[0];
            f.Chain();
            f.Apply();
            // 头发按站直的样子垂好；正在甩的那一份不碰
            f.Hair.Hang();
            who.Pose();

            var root = who.Root.transform;
            var k = Mathf.Abs(root.localScale.x);
            // 得分那张连肩膀一起拍，别的只拍眉眼到嘴
            var bust = kind == CutKind.Finish;
            var flip = mirror * turn;
            Vector3 By(double x, double y, double z) => root.TransformVector(World.Of(new V3(x, y, z).Turn(head))).normalized;
            var middle = root.TransformPoint(World.Of(new V3(0, f.Skeleton.Neck + (Style.Pop ? (bust ? 0.03 : 0.028) : bust ? 0.045 : 0.05), 0.02).Turn(head) + f.Pos[Bone.Head]));
            var t = lens.transform;
            t.position = middle + By(flip * 0.42, 0.02, 1) * ((Style.Pop ? 2.2f : 1.25f) * k);
            // 头歪的时候镜头只跟一半：留一点歪，才像在使劲
            t.rotation = Quaternion.LookRotation(middle - t.position, Vector3.Lerp(By(0, 1, 0), Vector3.up, 0.5f));
            // 潮玩人物的头大一倍，镜头退远些
            lens.nearClipPlane = (Style.Pop ? 1.4f : bust ? 0.7f : 0.95f) * k;
            lens.fieldOfView = Style.Pop ? (bust ? 23 : 12.5f) : bust ? 25 : 17;
            lens.aspect = 1;
            lens.targetTexture = shot;

            // 单独打光：从脸的斜上方来，不管人在场上朝哪、头低多少
            var (sun, glass, ink, plain, shown) = (Light.Sun, Light.Glass, Light.Ink, Light.Plain, who.Visible);
            Light.Sun = By(flip * 0.75, 0.62, 0.8);
            Light.Glass = 0;
            Light.Ink = 1;
            Light.Plain = true;
            who.Visible = true;
            who.Layer(Alone);
            lens.Render();
            who.Layer(CourtPipeline.Shiny);
            who.Visible = shown;
            (Light.Sun, Light.Glass, Light.Ink, Light.Plain) = (sun, glass, ink, plain);

            Array.Copy(wasRot, f.Rot, wasRot.Length);
            Array.Copy(wasPos, f.Pos, wasPos.Length);
            f.Apply();
            f.Hair.Place();
            who.Pose();
        }
        readonly Quat[] wasRot = new Quat[Figure.Count];
        readonly V3[] wasPos = new V3[Figure.Count];

        /// <summary>给这个人拍一张方头像：主色底、网点、人。只有一张，下次再拍就换掉</summary>
        public Texture Snap(Person who, Camera screen, Color tint)
        {
            if (!stamp) stamp = new Material(Shader.Find("Badie/Stamp")) { hideFlags = HideFlags.DontSave };
            if (!face) face = new RenderTexture(128, 128, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB) { name = "selfie", hideFlags = HideFlags.DontSave };
            Shoot(who, screen, 1, CutKind.Finish);
            stamp.SetVector("_Tint", tint);
            var was = RenderTexture.active;
            Graphics.Blit(shot, face, stamp);
            RenderTexture.active = was;
            return face;
        }
        Material stamp;
        RenderTexture face;

        /// <summary>先画一次，第一次用的时候不会卡</summary>
        public void Warm(Person who, Camera screen) => Shoot(who, screen, 1, CutKind.Finish);

        /// <summary>mine：我在右边、朝左看；对手反过来</summary>
        public void Play(CutKind kind, Person who, bool mine, Camera screen)
        {
            var (high, half, far) = Place(Shape(screen));
            var side = mine ? 1 : -1;
            // 刚杀完就得分：色带已经在了，只换一张脸，不再切一次
            var kept = Kind != CutKind.None && Side == side && age < Long(Kind) - Leave;
            Kind = kind;
            age = kept ? Enter : 0;
            Side = side;
            seed = UnityEngine.Random.value * 9;
            (up, girth, reach) = (high, half, far * screen.aspect);
            material.SetVector(Where, new Vector4(side, up, girth, reach));
            // 笑的那张整个头冲出上沿；使劲那张只要眉眼，关在色带里
            material.SetVector(Who, new Vector4(Mathf.Min(reach * 0.36f, half * 1.55f), half * (kind == CutKind.Finish ? 2.5f : 2.45f), kind == CutKind.Finish ? 1 : 0, 0));
            material.SetVector("_Tint", mine ? new Vector4(0.831f, 0.953f, 0.247f) : Style.Pop ? new Vector4(1, 0.31f, 0.62f) : new Vector4(1, 0.49f, 0.42f));
            material.SetVector("_Deep", mine ? new Vector4(0.62f, 0.76f, 0.1f) : Style.Pop ? new Vector4(0.66f, 0.1f, 0.58f) : new Vector4(0.87f, 0.29f, 0.25f));
            Shoot(who, screen, mine ? -1 : 1, kind);
        }

        public void Stop() => Kind = CutKind.None;

        public void Step(float real)
        {
            if (Kind == CutKind.None) return;
            age += real;
            if (age >= Long(Kind)) Kind = CutKind.None;
        }

        /// <summary>镜头定好以后叫：在镜头前面铺一小块，正好盖住色带那一片</summary>
        public void Draw(Camera screen)
        {
            var on = Kind != CutKind.None;
            if (holder.activeSelf != on) holder.SetActive(on);
            if (!on) return;
            var k = 1 - Mathf.Clamp01(age / Enter);
            var away = Mathf.Clamp01((age - (Long(Kind) - Leave)) / Leave);
            material.SetVector(When, new Vector4(age, 1 - k * k * k, away * away, seed));
            var wide = screen.aspect;
            var inside = wide * 0.5f - reach - 0.06f;
            float x0 = Side > 0 ? inside : -wide * 0.5f, x1 = Side > 0 ? wide * 0.5f : -inside;
            float y0 = up - girth * 2.43f, y1 = up + girth * 2.97f;
            for (var i = 0; i < 4; i++)
            {
                points[i] = new Vector2(i % 2 == 0 ? x0 : x1, i < 2 ? y0 : y1);
                corners[i] = screen.ViewportToWorldPoint(new Vector3(points[i].x / wide + 0.5f, points[i].y + 0.5f, screen.nearClipPlane * 2));
            }
            mesh.SetVertices(corners);
            mesh.SetUVs(0, points);
        }

        public void Dispose()
        {
            if (shot) shot.Release();
            UnityEngine.Object.DestroyImmediate(shot);
            if (face) face.Release();
            UnityEngine.Object.DestroyImmediate(face);
            UnityEngine.Object.DestroyImmediate(stamp);
            UnityEngine.Object.DestroyImmediate(material);
            UnityEngine.Object.DestroyImmediate(mesh);
            UnityEngine.Object.DestroyImmediate(holder);
            if (lens) UnityEngine.Object.DestroyImmediate(lens.gameObject);
        }
    }
}
