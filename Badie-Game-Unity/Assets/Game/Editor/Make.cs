using System;
using System.IO;
using Badie.Scene;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;

namespace Badie.Editor
{
    /// <summary>不用开编辑器：命令行里 -executeMethod Badie.Editor.Make.Setup / Make.Picture</summary>
    public static class Make
    {
        const string Asset = "Assets/Game/Settings/Court.asset";
        static readonly string Web = Path.GetFullPath(Path.Combine(Application.dataPath, "../../web/public/game"));

        /// <summary>
        /// 把网页的人物、动作、头发、衣服抄进来，再一个个查读不读得到。这些不进仓库，漏抄了编译照样过，装到手机上一打开就崩。
        /// 每次打包开头都跑（Ios.Build、Android.Build）
        /// </summary>
        public static void Data()
        {
            var into = "Assets/Game/Resources/game";
            Directory.CreateDirectory(into);
            foreach (var from in new[] { "hair", "pop/hair", "pop/wear" }) Directory.CreateDirectory(Path.Combine(into, from));
            foreach (var from in new[] { "", "hair", "pop", "pop/hair", "pop/wear" })
                foreach (var f in Directory.GetFiles(Path.Combine(Web, from), "*.bin")) File.Copy(f, Path.Combine(into, from, Path.GetFileNameWithoutExtension(f) + ".bytes"), true);
            AssetDatabase.Refresh();
            var lost = 0;
            foreach (var from in new[] { "", "hair", "pop", "pop/hair", "pop/wear" })
                foreach (var f in Directory.GetFiles(Path.Combine(Web, from), "*.bin"))
                {
                    var name = Path.Combine("game", from, Path.GetFileNameWithoutExtension(f)).Replace('\\', '/');
                    if (Resources.Load<TextAsset>(name) is { } t && t.bytes.Length == new FileInfo(f).Length) continue;
                    Debug.LogError("BADIE 少了数据 " + name);
                    lost++;
                }
            if (lost > 0) throw new Exception($"BADIE 少了 {lost} 个数据文件，不打包");
            Debug.Log("BADIE 数据文件齐了");
        }

        /// <summary>第一次打开工程、网页的数据文件变了以后跑一次</summary>
        public static void Setup()
        {
            Directory.CreateDirectory("Assets/Game/Settings");
            Data();

            var court = AssetDatabase.LoadAssetAtPath<CourtPipelineAsset>(Asset);
            if (!court)
            {
                court = ScriptableObject.CreateInstance<CourtPipelineAsset>();
                AssetDatabase.CreateAsset(court, Asset);
            }
            GraphicsSettings.defaultRenderPipeline = court;
            for (var i = 0; i < QualitySettings.names.Length; i++)
            {
                QualitySettings.SetQualityLevel(i, false);
                QualitySettings.renderPipeline = court;
                QualitySettings.antiAliasing = 4;
                QualitySettings.vSyncCount = 0;
                QualitySettings.skinWeights = SkinWeights.FourBones;
            }
            PlayerSettings.colorSpace = ColorSpace.Linear;
            PlayerSettings.gpuSkinning = true;
            PlayerSettings.companyName = "Badie";
            PlayerSettings.productName = "Badie Game";
            EditorSettings.serializationMode = SerializationMode.ForceText;
            foreach (var (name, wrap) in new[] { ("boards", TextureWrapMode.Clamp), ("boards-pop", TextureWrapMode.Clamp), ("skyline", TextureWrapMode.Clamp), ("faces", TextureWrapMode.Clamp), ("pennants", TextureWrapMode.Clamp), ("word", TextureWrapMode.Clamp), ("hair-fronts", TextureWrapMode.Clamp), ("hair-backs", TextureWrapMode.Clamp), ("pop-fronts", TextureWrapMode.Clamp), ("pop-backs", TextureWrapMode.Clamp), ("pop-tops", TextureWrapMode.Clamp), ("pop-bottoms", TextureWrapMode.Clamp), ("pop-people", TextureWrapMode.Clamp), ("pop-courts", TextureWrapMode.Clamp) })
            {
                var im = (TextureImporter)AssetImporter.GetAtPath($"Assets/Game/Resources/art/{name}.png");
                im.sRGBTexture = true;
                im.alphaIsTransparency = false;
                im.mipmapEnabled = name != "pop-people";
                im.anisoLevel = 8;
                im.wrapMode = wrap;
                im.npotScale = TextureImporterNPOTScale.None;
                im.maxTextureSize = 4096;
                im.textureCompression = name == "pop-people" ? TextureImporterCompression.Uncompressed : TextureImporterCompression.CompressedHQ;
                im.SaveAndReimport();
            }
            AssetDatabase.SaveAssets();
            Debug.Log("BADIE 工程设好了");
        }

        static string Arg(string name, string or)
        {
            var a = Environment.GetCommandLineArgs();
            var i = Array.IndexOf(a, name);
            return i >= 0 && i + 1 < a.Length ? a[i + 1] : or;
        }

        static void Wear(Person who)
        {
            var look = who.Look.Copy();
            var code = Arg("-look", "");
            if (code != "") look = Badie.Rules.FeaturesRules.WithFace(look, Badie.Rules.FeaturesRules.Unpack(code));
            var hair = Arg("-hair", "").Split('/');
            if (hair.Length == 2) (look.Front, look.Back) = (hair[0], hair[1]);
            look.Streak = Arg("-streak", look.Streak);
            look.Cut = Arg("-cutof", look.Cut);
            var body = Arg("-body", "");
            if (body != "")
            {
                var rows = body.Split(',');
                look.Height = double.Parse(rows[0], System.Globalization.CultureInfo.InvariantCulture);
                look.Shape = default;
                for (var i = 1; i < rows.Length; i++) look.Shape[(Badie.Rules.BodyPart)Enum.Parse(typeof(Badie.Rules.BodyPart), rows[i].Split('=')[0], true)] = double.Parse(rows[i].Split('=')[1], System.Globalization.CultureInfo.InvariantCulture);
            }
            who.Dress(look);
        }

        /// <summary>
        /// 打一段再拍：-out 前缀 -size 1440x810 -view behind|first|watch|locker -at 秒,秒,… -rival 第几个对手 -me 球员 -cut 1（拍特写） -party 1（拍庆祝） -enter 1（拍出场） -trial 动作（更衣室试跳）
        /// 换样子：-look 捏人的那串数 -hair 刘海/后发 -body 身高,weight=1,legs=-1… -streak 颜色 -cutof band；-who foe 换在对手身上。-detail Hair 更衣室里凑近看什么
        /// </summary>
        public static void Picture()
        {
            var size = Array.ConvertAll(Arg("-size", "1440x810").Split('x'), int.Parse);
            var times = Array.ConvertAll(Arg("-at", "2").Split(','), x => float.Parse(x, System.Globalization.CultureInfo.InvariantCulture));
            var out_ = Arg("-out", "shot");
            var view = (View)Enum.Parse(typeof(View), Arg("-view", "behind"), true);
            var camera = new GameObject("eye").AddComponent<Camera>();
            var paper = new RenderTexture(size[0], size[1], 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB) { antiAliasing = 4 };
            camera.targetTexture = paper;
            using var stage = new Stage(camera, n => Resources.Load<TextAsset>(n.StartsWith("props") ? "art/" + n : "game/" + n).bytes, n => Resources.Load<Texture2D>("art/" + n), Resources.Load<Font>("fonts/Nunito-Black"));
            var rivals = Badie.Rules.RosterRules.Opponents;
            var rival = rivals[int.Parse(Arg("-rival", "3"))];
            var seed = new Badie.Rules.Seeded(uint.Parse(Arg("-seed", "7")));
            var outfit = new Badie.Rules.Outfit { Player = Arg("-me", "you") };
            // 让电脑替我打：画面照正式比赛的样子
            Badie.Rules.Match Fresh() => new Badie.Rules.Match(rival, new Badie.Rules.Options { Random = seed.Next, Demo = Arg("-play", "0") == "0" ? rivals[int.Parse(Arg("-with", "6"))] : null });
            stage.Play(Fresh(), view, "You", outfit);
            Wear(Arg("-who", "me") == "foe" ? stage.Foe : stage.Me);
            stage.Detail = (Detail)Enum.Parse(typeof(Detail), Arg("-detail", "Player"), true);
            var enter = Arg("-enter", "") != "";
            var trial = Arg("-trial", "");
            if (enter || trial != "")
            {
                // 先在更衣室里站一会儿：头发晃起来了再换地方
                stage.Show(View.Locker);
                for (var i = 0; i < 90; i++) stage.Tick(1 / 60f);
                if (enter)
                {
                    stage.Play(Fresh(), view, "You", outfit);
                    Wear(Arg("-who", "me") == "foe" ? stage.Foe : stage.Me);
                    stage.Enter(null);
                }
                else
                {
                    stage.Rehearse(Resources.Load<TextAsset>("game/cheers").bytes);
                    stage.Audition(trial);
                }
            }
            var party = Arg("-party", "");
            if (party != "")
            {
                stage.Rehearse(Resources.Load<TextAsset>("game/cheers").bytes);
                stage.Celebrate(1, party);
            }
            var shot = new Texture2D(size[0], size[1], TextureFormat.RGB24, false);
            var clock = 0f;
            var spent = new System.Diagnostics.Stopwatch();
            var frames = 0;
            for (var i = 0; i < times.Length; i++)
            {
                for (; clock < times[i]; clock += 1 / 60f, frames++)
                {
                    spent.Start();
                    stage.Tick(1 / 60f);
                    spent.Stop();
                }
                if (Arg("-cut", "0") != "0") stage.Preview((CutKind)int.Parse(Arg("-cut", "1")), i % 2 == 0);
                camera.Render();
                RenderTexture.active = paper;
                shot.ReadPixels(new Rect(0, 0, size[0], size[1]), 0, 0);
                RenderTexture.active = null;
                File.WriteAllBytes($"{out_}-{i}.png", shot.EncodeToPNG());
            }
            Debug.Log($"BADIE 拍好了 {times.Length} 张；一帧 {spent.Elapsed.TotalMilliseconds / Math.Max(1, frames):0.00} 毫秒（{frames} 帧）");
        }
    }
}
