using System;
using System.Collections.Generic;
using Badie.Draw;
using Badie.Motion;
using Badie.Rules;
using UnityEngine;
using Canvas = Badie.Draw.Canvas;

namespace Badie.Scene
{
    /// <summary>场上的一个人：把动作层算好的姿势搬到骨头上，衣服、脸、球拍都在这儿换</summary>
    public sealed class Person : IDisposable
    {
        public readonly Figure Figure;
        public readonly GameObject Root;
        public readonly Racket Racket;
        public Look Look { get; private set; }

        readonly Skin skin;
        readonly Transform[] bones;
        readonly SkinnedMeshRenderer body;
        readonly Dictionary<string, SkinnedMeshRenderer> extra = new();
        readonly Dictionary<string, Material> made = new();
        readonly List<UnityEngine.Object> own = new();
        readonly Badie.Draw.Face face;
        readonly Texture2D facePaper, platePaper;
        readonly Plate plate;
        readonly Material[] swaying, folded;
        static Texture2D folds, lines;

        static readonly int SwayId = Shader.PropertyToID("_Sway"), PullId = Shader.PropertyToID("_Pull"), FlipId = Shader.PropertyToID("_Flip"), BulkId = Shader.PropertyToID("_Bulk"),
            CullId = Shader.PropertyToID("_Cull"), InkId = Shader.PropertyToID("_CullInk"), ArmsId = Shader.PropertyToID("_Arms"), ColorId = Shader.PropertyToID("_Color"), DyeId = Shader.PropertyToID("_Dye"), ShadeId = Shader.PropertyToID("_Shade");
        readonly Vector4[] sway = new Vector4[6];

        static readonly (string part, string key, string shade, float gloss, bool ink, bool cast)[] Kinds =
        {
            ("skin", "_SKIN", "#a57a92", 0, true, true), ("head", "_HEAD", "#a57a92", 0, true, true), ("shirt", "_SHIRT", "#8f86b4", 0, true, true), ("trim", "_TRIM", "#8f86b4", 0, true, false),
            ("shorts", "_SHORTS", "#8f86b4", 0, true, true), ("shortsTrim", "_SHORTS", "#8f86b4", 0, true, false), ("sock", "_SOCK", "#8f86b4", 0, true, false), ("upper", "_SHOE", "#8f86b4", 0.25f, true, true),
            ("sole", "_SOLE", "#8f86b4", 0, true, false), ("lace", "_PLAIN", "#8f86b4", 0, false, false), ("band", "_PLAIN", "#8f86b4", 0, true, false), ("hair", "_HAIR", "#5d5470", 0, true, true),
        };

        public Person(Skin skin, Skeleton skeleton, Look look, Gear gear, ITextPainter text)
        {
            this.skin = skin;
            Figure = new Figure(skeleton, look);
            Root = new GameObject("person");
            face = new Badie.Draw.Face(look, skin.Eye.x, skin.Eye.y, skin.Mouth.y, 1024, true);
            facePaper = Sheet(1024, 1024, false);
            plate = new Plate(text, true);
            platePaper = Sheet(1024, 512, true);
            folds ??= Fixed(Folds.Cloth(), TextureWrapMode.Repeat);
            lines ??= Fixed(Folds.Collar(), TextureWrapMode.Clamp);

            bones = new Transform[skin.Bones];
            for (var i = 0; i < bones.Length; i++)
            {
                bones[i] = new GameObject(i < Figure.Count ? skeleton.Names[i] : "twist").transform;
                bones[i].SetParent(Root.transform, false);
            }
            foreach (var k in Kinds)
            {
                var m = new Material(Shader.Find("Badie/Toon")) { name = k.part, hideFlags = HideFlags.DontSave };
                foreach (var other in m.shaderKeywords) m.DisableKeyword(other);
                m.EnableKeyword(k.key);
                m.SetColor(ShadeId, Paint.Of(k.shade));
                m.SetFloat("_Gloss", k.gloss);
                m.SetFloat("_Eye", skin.Eye.y);
                m.SetVector("_Shoulder", Web(skeleton.At[Bone.LeftArm]));
                m.SetVector("_Elbow", Web(skeleton.At[Bone.LeftForeArm]));
                m.SetVector("_Collar", Web(skeleton.At[Bone.Neck1] + new V3(0, -0.005, 0.05)));
                m.SetFloat("_Wrist", (float)skeleton.At[Bone.LeftHand].X);
                m.SetTexture("_Folds", k.part == "shortsTrim" ? Texture2D.blackTexture : folds);
                m.SetTexture("_Lines", lines);
                if (k.part == "head") m.SetTexture("_Face", facePaper);
                if (k.part == "shirt") m.SetTexture("_Plate", platePaper);
                if (!k.ink) m.SetShaderPassEnabled("Ink", false);
                if (!k.cast) m.SetShaderPassEnabled("Cast", false);
                made[k.part] = m;
                own.Add(m);
            }
            swaying = Array.ConvertAll(new[] { "shirt", "trim", "shorts", "shortsTrim", "hair" }, n => made[n]);
            folded = new[] { made["shirt"], made["shorts"] };
            body = Hang("body", skin.Whole, Array.ConvertAll(Skin.Body, n => made[n]));
            foreach (var (name, mesh) in skin.Extra) extra[name] = Hang(name, mesh.whole, new[] { made[name.StartsWith("hair-") ? "hair" : name == "band" ? "band" : "shirt"] });
            Racket = new Racket(gear);
            Racket.Root.transform.SetParent(Root.transform, false);
            Dress(look);
        }

        static Vector4 Web(in V3 p) => new((float)p.X, (float)p.Y, (float)p.Z, 0);

        Texture2D Sheet(int w, int h, bool linear)
        {
            var t = new Texture2D(w, h, TextureFormat.RGBA32, true, linear) { wrapMode = TextureWrapMode.Clamp, anisoLevel = 8, hideFlags = HideFlags.DontSave };
            own.Add(t);
            return t;
        }
        static Texture2D Fixed(Canvas c, TextureWrapMode wrap)
        {
            var t = new Texture2D(c.Width, c.Height, TextureFormat.RGBA32, true, true) { wrapMode = wrap, anisoLevel = 4, hideFlags = HideFlags.DontSave };
            t.SetPixelData(c.Pixels, 0);
            t.Apply(true, true);
            return t;
        }

        SkinnedMeshRenderer Hang(string name, Mesh mesh, Material[] with)
        {
            var o = new GameObject(name) { layer = CourtPipeline.Shiny };
            o.transform.SetParent(Root.transform, false);
            var r = o.AddComponent<SkinnedMeshRenderer>();
            r.bones = bones;
            r.sharedMesh = mesh;
            r.sharedMaterials = with;
            r.localBounds = new Bounds(new Vector3(0, 1, 0), Vector3.one * 5);
            r.updateWhenOffscreen = false;
            r.skinnedMotionVectors = false;
            // 特写会在同一帧里借这个人摆个姿势拍一张：每次画都重新算骨头，场上的人才不会留在那个姿势里
            r.forceMatrixRecalculationPerRender = true;
            return r;
        }

        // ———— 穿什么

        static string Lift(string c) => c == "#17140f" ? "#2b2733" : c;
        void Set(string part, string color) => made[part].SetColor(ColorId, Paint.Of(color));
        void Dye(string part, string color) => made[part].SetColor(DyeId, Paint.Of(color));

        public void Dress(Look look)
        {
            Look = face.Look = look;
            Figure.Dress(look);
            Set("skin", look.Skin);
            Set("head", look.Skin);
            var print = string.IsNullOrEmpty(look.Dye) ? 0 : Mathf.Max(0, Array.IndexOf(KitRules.Prints, look.Print ?? "plain"));
            Set("shirt", Lift(look.Shirt));
            Dye("shirt", string.IsNullOrEmpty(look.Dye) ? look.Shirt : look.Dye);
            made["shirt"].SetFloat("_Print", print);
            Set("trim", look.Trim);
            if (plate.Draw(look.Name ?? "", look.Number ?? "")) Send(plate.Canvas, platePaper);
            var c = Paint.Of(look.Shirt);
            made["shirt"].SetColor("_PlateColor", Paint.Of(0.3f * c.r + 0.59f * c.g + 0.11f * c.b > 0.18f ? "#17140f" : "#ffffff"));
            Set("shorts", Lift(look.Shorts));
            Set("shortsTrim", look.Shorts == look.Trim ? look.Shirt : look.Trim);
            Set("sock", "#ffffff");
            // 没有专门配过色的鞋：第二个颜色跟着球衣走，和鞋面一样就换成墨色
            var second = "#17140f";
            foreach (var x in new[] { look.Accent, look.Dye, look.Shirt, look.Trim }) if (!string.IsNullOrEmpty(x) && x != look.Shoes) { second = x; break; }
            Set("upper", Lift(look.Shoes));
            Dye("upper", Lift(second));
            Set("sole", "#ffffff");
            Dye("sole", string.IsNullOrEmpty(look.Gum) ? "#e0a15e" : look.Gum);
            Set("lace", look.Shoes is "#17140f" or "#7b5cff" ? "#ffffff" : "#17140f");
            Set("band", look.Trim == "#17140f" ? look.Shirt : look.Trim);
            // 纯黑的头发会和墨线糊成一团：提亮一点，留出一道高光。金发的暗面偏棕，黑发的暗面偏紫
            var hair = Paint.Of(look.Hair);
            float Light(Color x) => (Mathf.Max(x.r, x.g, x.b) + Mathf.Min(x.r, x.g, x.b)) / 2;
            if (Light(hair.gamma) < 0.05f) hair = Paint.Of("#3d3239");
            made["hair"].SetColor(ColorId, hair);
            made["hair"].SetColor(ShadeId, Color.Lerp(Paint.Of("#5d5470"), Paint.Of("#c07f63"), Mathf.Min(1, Light(hair.gamma) * 2.6f)));
            hair.a = look.Cut == "crop" ? 1 : 0;
            made["head"].SetColor("_Stubble", hair);
            foreach (var part in new[] { "skin", "head", "shirt", "trim", "shorts", "shortsTrim" }) made[part].SetFloat(BulkId, (float)Figure.Thick);
            Show();
        }

        // ———— 每帧

        /// <summary>动作层算完一帧以后叫：骨头、布、褶、脸、拍子</summary>
        public void Pose()
        {
            var f = Figure;
            var t = Root.transform;
            t.localPosition = World.Of(f.RootAt);
            t.localRotation = World.Of(f.RootRot);
            t.localScale = new Vector3((float)f.RootScale.X, (float)f.RootScale.Y, (float)f.RootScale.Z);
            for (var i = 0; i < Figure.Count; i++) bones[i].SetLocalPositionAndRotation(World.Of(f.Pos[i]), World.Of(f.Rot[i]));
            var twists = f.Skeleton.Twists;
            for (var i = 0; i < twists.Length; i++) bones[Figure.Count + i].SetLocalPositionAndRotation(World.Of(f.Pos[twists[i].At]), World.Of(f.TwistRot[i]));
            Racket.Root.transform.SetLocalPositionAndRotation(World.Of(f.RacketAt), World.Of(f.RacketRot));
            for (var i = 0; i < 6; i++) sway[i] = t.TransformVector(World.Of(f.Swaying[i]));
            foreach (var m in swaying) m.SetVectorArray(SwayId, sway);
            var pull = new Vector4((float)f.PullTwist, (float)f.PullLeft, (float)f.PullRight, (float)f.PullHip);
            foreach (var m in folded) m.SetVector(PullId, pull);
            var flip = f.RootScale.X < 0 ? -1f : 1f;
            if (flip != mirrored)
            {
                mirrored = flip;
                foreach (var m in made.Values)
                {
                    m.SetFloat(FlipId, flip);
                    m.SetFloat(CullId, flip > 0 ? 2 : 1);
                    m.SetFloat(InkId, flip > 0 ? 1 : 2);
                }
                Racket.Mirror(flip < 0);
            }
            if (face.Draw((Badie.Draw.Mood)(int)f.Mood, f.EyesOpen, f.Gaze)) Send(face.Canvas, facePaper);
        }
        float mirrored;

        static void Send(Canvas from, Texture2D to)
        {
            to.SetPixelData(from.Pixels, 0);
            to.Apply(true, false);
        }

        /// <summary>离得远、机器弱：换成省面数的那一档</summary>
        public bool Lite
        {
            get => lite;
            set
            {
                if (value == lite) return;
                lite = value;
                body.sharedMesh = lite ? skin.Light : skin.Whole;
                foreach (var (name, r) in extra) r.sharedMesh = lite ? skin.Extra[name].light : skin.Extra[name].whole;
            }
        }
        bool lite;

        /// <summary>第一人称：只画自己的手臂和球拍，影子还是整个人的</summary>
        public bool Headless
        {
            get => headless;
            set
            {
                headless = value;
                foreach (var (name, m) in made)
                {
                    var arm = name is "skin" or "shirt" or "trim";
                    m.SetFloat(ArmsId, value && arm ? 1 : 0);
                    m.SetShaderPassEnabled("Court", !value || arm);
                    m.SetShaderPassEnabled("Ink", name != "lace" && (!value || arm));
                }
            }
        }
        bool headless;

        public bool Visible
        {
            get => Root.activeSelf;
            set { if (Root.activeSelf != value) Root.SetActive(value); }
        }

        /// <summary>换一层：单独照相用</summary>
        public void Layer(int layer)
        {
            foreach (var r in Root.GetComponentsInChildren<Renderer>(true)) r.gameObject.layer = layer;
        }

        void Show()
        {
            foreach (var (name, r) in extra) r.enabled = name.StartsWith("hair-") ? name == "hair-" + Look.Cut : name != "band" || Look.Cut == "band";
        }

        public void Dispose()
        {
            Racket.Dispose();
            foreach (var o in own) UnityEngine.Object.DestroyImmediate(o);
            UnityEngine.Object.DestroyImmediate(Root);
        }
    }
}
