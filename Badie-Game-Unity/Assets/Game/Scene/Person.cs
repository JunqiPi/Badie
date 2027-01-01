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
        readonly Suit suit;
        readonly Transform[] bones;
        /// <summary>发带、头发的头：头放大了它也放大。长头发的每一节另有骨头，用到才造</summary>
        readonly Transform crown;
        readonly List<Transform> strands = new();
        readonly SkinnedMeshRenderer body, arms, band;
        readonly SkinnedMeshRenderer[] hair = new SkinnedMeshRenderer[2];
        /// <summary>第一视角里只留影子：有影子的、没影子的</summary>
        readonly Material veil, none;
        Material[] worn, veiled;
        readonly Dictionary<string, Material> made = new();
        readonly List<UnityEngine.Object> own = new();
        readonly IFace face;
        readonly Texture2D facePaper, platePaper;
        readonly Plate plate;
        readonly Material[] swaying, folded;
        static Texture2D folds, lines;

        readonly Vector4[] legs = new Vector4[12];
        static readonly int LegsId = Shader.PropertyToID("_LegAt"), SwayId = Shader.PropertyToID("_Sway"), PullId = Shader.PropertyToID("_Pull"), FlipId = Shader.PropertyToID("_Flip"),
            ColorId = Shader.PropertyToID("_Color"), DyeId = Shader.PropertyToID("_Dye"), ShadeId = Shader.PropertyToID("_Shade");
        readonly Vector4[] sway = new Vector4[6];

        static readonly (string part, string key, string shade, float gloss, bool ink, bool cast)[] Kinds =
        {
            ("skin", "_SKIN", "#a57a92", 0, true, true), ("head", "_HEAD", "#a57a92", 0, true, true), ("shirt", "_SHIRT", "#8f86b4", 0, true, true), ("trim", "_TRIM", "#8f86b4", 0, true, false),
            ("shorts", "_SHORTS", "#8f86b4", 0, true, true), ("shortsTrim", "_SHORTS", "#8f86b4", 0, true, false), ("sock", "_SOCK", "#8f86b4", 0, true, false), ("upper", "_SHOE", "#8f86b4", 0.25f, true, true),
            ("sole", "_SOLE", "#8f86b4", 0, true, false), ("lace", "_PLAIN", "#8f86b4", 0, false, false), ("band", "_PLAIN", "#8f86b4", 0, true, false), ("wrist", "_PLAIN", "#8f86b4", 0, true, false), ("hair", "_HAIR", "#5d5470", 0, true, true),
        };
        /// <summary>潮玩人物的：鞋和衣服是一整块，按调色板上色。tip 发梢，tie 发圈，clip 发卡，under 推短的两边</summary>
        static readonly (string part, string key, string shade, float gloss, bool ink, bool cast)[] Toys =
        {
            ("skin", "_SKIN", "#f5dce2", 0, true, true), ("head", "_HEAD", "#f5dce2", 0, true, true), ("wear", "_WEAR", "#ccbcd4", 0, true, true), ("wrist", "_PLAIN", "#ccbcd4", 0, true, false),
            ("hair", "_HAIR", "#ccbcd4", 1, true, true), ("under", "_PLAIN", "#ccbcd4", 0, true, true), ("tip", "_PLAIN", "#ccbcd4", 1, true, true), ("tie", "_PLAIN", "#ccbcd4", 0, true, true), ("clip", "_PLAIN", "#ccbcd4", 0, true, true),
        };
        readonly bool pop;
        readonly Vector4[] colours;

        /// <summary>这根骨头现在在场上哪里</summary>
        public Vector3 BoneAt(int bone) => bones[bone].position;

        public Person(Skin skin, Look look, Gear gear, ITextPainter text)
        {
            this.skin = skin;
            pop = skin.Pop;
            var skeleton = skin.Skeleton;
            Figure = new Figure(skeleton, look);
            suit = new Suit(Figure);
            Root = new GameObject("person");
            face = pop ? new PopFace(look, skin.Model.Eye.X, skin.Model.Eye.Y, skin.Model.Mouth.Y, skin.Model.Span, 1024, true) : new Badie.Draw.Face(look, skin.Model.Eye.X, skin.Model.Eye.Y, skin.Model.Mouth.Y, 1024, true);
            facePaper = Sheet(1024, 1024, false);
            plate = new Plate(text, true);
            platePaper = Sheet(1024, 512, true);
            if (!pop)
            {
                folds ??= Fixed(Folds.Cloth(), TextureWrapMode.Repeat);
                lines ??= Fixed(Folds.Collar(), TextureWrapMode.Clamp);
            }

            bones = new Transform[skeleton.Names.Length];
            for (var i = 0; i < bones.Length; i++) bones[i] = Joint(i < Figure.Count ? skeleton.Names[i] : "twist");
            crown = Joint("crown");
            colours = new Vector4[skin.Model.Colours.Length];
            foreach (var k in pop ? Toys : Kinds)
            {
                var m = new Material(Shader.Find(pop ? "Badie/Pop" : "Badie/Toon")) { name = k.part, hideFlags = HideFlags.DontSave };
                foreach (var other in m.shaderKeywords) m.DisableKeyword(other);
                m.EnableKeyword(k.key);
                m.SetVector(ShadeId, Paint.Of(k.shade));
                m.SetFloat("_Gloss", k.gloss);
                if (pop) m.SetVector("_Eye", new Vector4((float)skin.Model.Eye.Y, (float)skin.Model.Span));
                else
                {
                    m.SetFloat("_Eye", (float)skin.Model.Eye.Y);
                    m.SetVector("_Shoulder", Web(skeleton.At[Bone.LeftArm]));
                    m.SetVector("_Elbow", Web(skeleton.At[Bone.LeftForeArm]));
                    m.SetVector("_Collar", Web(skeleton.At[Bone.Neck1] + new V3(0, -0.005, 0.05)));
                    m.SetTexture("_Folds", k.part == "shortsTrim" ? Texture2D.blackTexture : folds);
                    m.SetTexture("_Lines", lines);
                }
                if (k.part == "head" || pop && k.part == "hair") m.SetTexture("_Face", facePaper);
                if (k.part is "shirt" or "wear") m.SetTexture("_Plate", platePaper);
                m.SetShaderPassEnabled("Ink", k.ink);
                m.SetShaderPassEnabled("Rim", k.ink);
                m.SetShaderPassEnabled("Cast", k.cast);
                made[k.part] = m;
                own.Add(m);
            }
            if (pop) made["legs"] = made["skin"];
            swaying = pop ? new Material[0] : Array.ConvertAll(new[] { "shirt", "trim", "shorts", "shortsTrim", "hair" }, n => made[n]);
            folded = pop ? swaying : new[] { made["shirt"], made["shorts"] };
            veil = Hidden(true);
            none = Hidden(false);
            Sew();
            body = Hang("body", suit.Body, bones, worn);
            arms = Hang("arms", suit.Arms, bones, Array.ConvertAll(Suit.ArmParts, n => made[n]));
            arms.enabled = false;
            var held = (Transform[])bones.Clone();
            held[Bone.Head] = crown;
            if (!pop) band = Hang("band", skin.Band.Whole, held, new[] { made["band"] });
            for (var i = 0; i < 2; i++) hair[i] = Hang("hair", null, held, new[] { made["hair"] });
            Racket = new Racket(gear);
            Racket.Root.transform.SetParent(Root.transform, false);
            Dress(look);
        }

        Transform Joint(string name)
        {
            var t = new GameObject(name).transform;
            t.SetParent(Root.transform, false);
            return t;
        }

        /// <summary>身上每一块用哪种料子</summary>
        void Sew()
        {
            worn = Array.ConvertAll(suit.Parts, n => made[n]);
            veiled = Array.ConvertAll(suit.Parts, n => pop || Array.Find(Kinds, k => k.part == n).cast ? veil : none);
        }

        /// <summary>看不见的料子，只投影子（或者连影子也没有）</summary>
        Material Hidden(bool cast)
        {
            var m = new Material(Shader.Find("Badie/Toon")) { name = "hidden", hideFlags = HideFlags.DontSave };
            m.SetShaderPassEnabled("Court", false);
            m.SetShaderPassEnabled("Ink", false);
            m.SetShaderPassEnabled("Cast", cast);
            own.Add(m);
            return m;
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

        SkinnedMeshRenderer Hang(string name, Mesh mesh, Transform[] on, Material[] with)
        {
            var o = new GameObject(name) { layer = CourtPipeline.Shiny };
            o.transform.SetParent(Root.transform, false);
            var r = o.AddComponent<SkinnedMeshRenderer>();
            r.bones = on;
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
        void Set(string part, string color) => made[part].SetVector(ColorId, Paint.Of(color));
        void Dye(string part, string color) => made[part].SetVector(DyeId, Paint.Of(color));

        public void Dress(Look look)
        {
            Look = face.Look = look;
            Figure.Dress(look);
            if (suit.Fit()) Sew();
            if (headless) suit.Cut();
            Set("skin", look.Skin);
            Set("head", look.Skin);
            if (pop)
            {
                Toy(look);
                return;
            }
            var print = string.IsNullOrEmpty(look.Dye) ? 0 : Mathf.Max(0, Array.IndexOf(KitRules.Prints, look.Print ?? "plain"));
            Set("shirt", Lift(look.Shirt));
            Dye("shirt", string.IsNullOrEmpty(look.Dye) ? look.Shirt : look.Dye);
            made["shirt"].SetFloat("_Print", print);
            Set("trim", look.Trim);
            if (plate.Draw(look.Name ?? "", look.Number ?? "")) Send(plate.Canvas, platePaper);
            var c = Paint.Of(look.Shirt);
            made["shirt"].SetVector("_PlateColor", Paint.Of(0.3f * c.r + 0.59f * c.g + 0.11f * c.b > 0.18f ? "#17140f" : "#ffffff"));
            Set("shorts", Lift(look.Shorts));
            Set("shortsTrim", look.Shorts == look.Trim ? look.Shirt : look.Trim);
            Set("wrist", Lift(look.Shirt));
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
            // 纯黑的头发会和墨线糊成一团：提亮一点，留出一道高光
            var dyed = Paint.Of(look.Hair);
            var (h, s, l) = Tone(dyed);
            if (l < 0.05f) (h, s, l) = Tone(dyed = Paint.Of("#3d3239"));
            made["hair"].SetVector(ColorId, dyed);
            // 金发、棕发的暗面偏暖，黑发、灰发、蓝发绿发的暗面偏紫
            var warm = h < 0.17f || h > 0.95f ? Mathf.Min(1, s * 1.6f) * Mathf.Min(1, l * 6) : 0;
            made["hair"].SetVector(ShadeId, Color.Lerp(Paint.Of("#a79fcb"), Paint.Of("#c07f63"), warm));
            // 挑染：直接写颜色是挑几束，前面带 tip: 是染发梢
            var tips = look.Streak != null && look.Streak.StartsWith("tip:", StringComparison.Ordinal);
            made["hair"].SetFloat("_Streaks", string.IsNullOrEmpty(look.Streak) ? 0 : tips ? 2 : 1);
            if (!string.IsNullOrEmpty(look.Streak)) made["hair"].SetVector("_Streak", Paint.Of(tips ? look.Streak.Substring(4) : look.Streak));
            dyed.a = (float)Figure.Hair.Shaved;
            made["head"].SetVector("_Stubble", dyed);
            Comb();
            Show();
        }

        /// <summary>潮玩人物的颜色</summary>
        void Toy(Look look)
        {
            var names = skin.Model.Colours;
            for (var i = 0; i < names.Length; i++) colours[i] = Paint.Of(CrewRules.Colour(look, names[i]));
            var wear = made["wear"];
            wear.SetVectorArray("_Colours", colours);
            // 头发太黑就和墨线糊成一团：往紫里提一档，发缝和轮廓才看得见
            var dye = Paint.Of(look.Hair);
            dye = Color.Lerp(dye, Paint.Of("#6b5596"), 0.10f * Mathf.InverseLerp(0.060f, 0.022f, 0.3f * dye.r + 0.59f * dye.g + 0.11f * dye.b));
            made["hair"].SetVector(ColorId, dye);
            var rim = Paint.Of("#e436d8");
            rim.a = dye.maxColorComponent < 0.2f ? 1 : 0;
            made["hair"].SetVector("_Rim", rim);
            var streak = look.Streak;
            if (!string.IsNullOrEmpty(streak) && streak.StartsWith("tip:", StringComparison.Ordinal)) streak = streak.Substring(4);
            Set("tip", string.IsNullOrEmpty(streak) ? look.Hair : streak);
            made["tip"].SetVector("_Rim", string.IsNullOrEmpty(streak) ? rim : Vector4.zero);
            if (string.IsNullOrEmpty(streak)) made["tip"].SetVector(ColorId, dye);
            Set("tie", look.Trim);
            Set("clip", CrewRules.Colour(look, "patch"));
            // 推短的两边：发色往深紫里压
            made["under"].SetVector(ColorId, Color.Lerp(Paint.Of(look.Hair), Paint.Of("#33163f"), 0.95f));
            Set("wrist", look.Trim);
            wear.SetFloat("_Print", string.IsNullOrEmpty(look.Dye) ? 0 : Mathf.Max(0, Array.IndexOf(KitRules.Prints, look.Print ?? "plain")));
            Dye("wear", string.IsNullOrEmpty(look.Dye) ? look.Shirt : look.Dye);
            var c = Paint.Of(look.Shirt);
            wear.SetVector("_PlateColor", Paint.Of(0.3f * c.r + 0.59f * c.g + 0.11f * c.b > 0.18f ? PopFace.Plum : "#fff1e2"));
            if (plate.Draw(look.Name ?? "", look.Number ?? "")) Send(plate.Canvas, platePaper);
            Comb();
            Show();
        }

        /// <summary>色相、饱和度、明度，按线性的颜色算（和网页一样）</summary>
        static (float h, float s, float l) Tone(Color c)
        {
            Color.RGBToHSV(c, out var h, out _, out _);
            float max = Mathf.Max(c.r, c.g, c.b), min = Mathf.Min(c.r, c.g, c.b), l = (max + min) / 2;
            return (h, max == min ? 0 : (max - min) / (l <= 0.5f ? max + min : 2 - max - min), l);
        }

        /// <summary>换发型：挂上网格，长的配好骨头</summary>
        void Comb()
        {
            var scale = Vector3.one * (float)Figure.Form.Skull.Scale;
            crown.localScale = scale;
            var banded = Look.Cut == "band";
            if (combed == Figure.Hair.Changed && wasBanded == banded)
            {
                foreach (var t in strands) t.localScale = scale;
                return;
            }
            (combed, wasBanded) = (Figure.Hair.Changed, banded);
            var used = 0;
            for (var i = 0; i < 2; i++)
            {
                var l = i < Figure.Hair.Worn.Count ? Figure.Hair.Worn[i] : null;
                locks[i] = l == null ? default : skin.Lock(l, Figure.Hair.Open, banded);
                hair[i].sharedMesh = lite ? locks[i].Light : locks[i].Whole;
                if (l == null) continue;
                dyed[i] = Array.ConvertAll(locks[i].Kinds, n => made[n]);
                hid[i] = Array.ConvertAll(locks[i].Kinds, _ => veil);
                var on = new Transform[l.Pos.Length];
                on[0] = crown;
                for (var k = 1; k < on.Length; k++, used++)
                {
                    if (used == strands.Count) strands.Add(Joint("strand"));
                    on[k] = strands[used];
                }
                hair[i].bones = on;
            }
            foreach (var t in strands) t.localScale = scale;
        }
        int combed;
        bool wasBanded;
        readonly Skin.Piece[] locks = new Skin.Piece[2];
        readonly Material[][] dyed = new Material[2][], hid = new Material[2][];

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
            if (f.Skirt is { On: true } skirt) for (var i = 0; i < skirt.Pos.Length; i++) bones[f.Skeleton.HemFirst + i].SetLocalPositionAndRotation(World.Of(skirt.Pos[i]), World.Of(skirt.Rot[i]));
            if (f.Skirt is { On: true } worn)
            {
                for (var i = 0; i < legs.Length; i++)
                {
                    var at = t.TransformPoint(World.Of(worn.Legs[i]));
                    legs[i] = new Vector4(at.x, at.y, at.z, (float)worn.Thick[i] * t.lossyScale.y);
                }
                made["wear"].SetVectorArray(LegsId, legs);
            }
            crown.SetLocalPositionAndRotation(World.Of(f.Crown(f.Skeleton.Own[Bone.Head])), bones[Bone.Head].localRotation);
            var used = 0;
            foreach (var l in f.Hair.Worn) for (var i = 1; i < l.Pos.Length; i++) strands[used++].SetLocalPositionAndRotation(World.Of(l.Pos[i]), World.Of(l.Rot[i]));
            Racket.Root.transform.SetLocalPositionAndRotation(World.Of(f.RacketAt), World.Of(f.RacketRot));
            // Root 一直在球场正中间，走动的是骨头：框要自己跟着胯走，不然镜头转开一点，人就被当成不在画面里
            var around = new Bounds(World.Of(f.Pos[0]), Vector3.one * 5);
            body.localBounds = arms.localBounds = around;
            foreach (var h in hair) h.localBounds = around;
            if (band) band.localBounds = around;
            for (var i = 0; i < 6; i++) sway[i] = t.TransformVector(World.Of(f.Swaying[i]));
            foreach (var m in swaying) m.SetVectorArray(SwayId, sway);
            var pull = new Vector4((float)f.PullTwist, (float)f.PullLeft, (float)f.PullRight, (float)f.PullHip);
            foreach (var m in folded) m.SetVector(PullId, pull);
            // 左手的人整个是镜像的：正反面 Unity 自己会换，衣服上的字要翻回来
            made[pop ? "wear" : "shirt"].SetFloat(FlipId, f.RootScale.X < 0 ? -1 : 1);
            if (face.Draw((Badie.Draw.Mood)(int)f.Mood, f.EyesOpen, f.Gaze)) Send(face.Canvas, facePaper);
        }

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
                suit.Lite = lite;
                if (band) band.sharedMesh = lite ? skin.Band.Light : skin.Band.Whole;
                for (var i = 0; i < 2; i++) hair[i].sharedMesh = lite ? locks[i].Light : locks[i].Whole;
            }
        }
        bool lite;

        /// <summary>第一人称：只画自己的手臂和球拍，影子还是整个人的</summary>
        public bool Headless
        {
            get => headless;
            set
            {
                if (headless == value) return;
                headless = value;
                if (value) suit.Cut();
                Show();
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
            body.sharedMaterials = headless ? veiled : worn;
            arms.enabled = headless;
            if (band) band.enabled = !headless && Look.Cut == "band";
            for (var i = 0; i < 2; i++)
            {
                hair[i].enabled = hair[i].sharedMesh;
                if (hair[i].sharedMesh) hair[i].sharedMaterials = headless ? hid[i] : dyed[i];
            }
        }

        public void Dispose()
        {
            Racket.Dispose();
            suit.Dispose();
            foreach (var o in own) UnityEngine.Object.DestroyImmediate(o);
            UnityEngine.Object.DestroyImmediate(Root);
        }
    }
}
