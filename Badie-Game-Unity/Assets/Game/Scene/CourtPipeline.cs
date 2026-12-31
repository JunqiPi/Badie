using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.RendererUtils;

namespace Badie.Scene
{
    /// <summary>太阳、影子、雾、倒影：整个场馆共用一份，由 Stage 每帧写</summary>
    public static class Light
    {
        /// <summary>太阳在哪、照着哪</summary>
        public static Vector3 From = new(2.2f, 12, -2.5f), To = Vector3.zero;
        /// <summary>平涂的明暗按哪个方向分界。打球时和影子的方向差一点：脸上才亮</summary>
        public static Vector3 Sun = new Vector3(2.6f, 12, -4.4f).normalized;
        public static float House = 1;
        public static Color Haze = new(0.137f, 0.110f, 0.259f);
        public static Vector2 Range = new(16, 46);
        public static int ShadeSize = 2048;
        /// <summary>地胶上的倒影多清楚，0 = 不画</summary>
        public static float Glass = Rules.Style.Pop ? 0.3f : 0.55f;
        /// <summary>墨线粗细的倍数：按画面短边算，手机上和电脑上看着一样粗。潮玩画风的黑边要粗，手机上按网页的点数算</summary>
        public static float Ink = 0;
        /// <summary>单独拍一个人：没有影子</summary>
        public static bool Plain;
        /// <summary>太阳、天光、地面反上来的光、余光、灯照不到的地方：两种场馆各一套；普通场地由 Hall.Lay 换</summary>
        public static readonly bool Neon = Rules.Style.Pop;
        public static Color SunLight = Paint.Of(Neon ? "#ffeef8" : "#fff3dc") * 2.7f, SkyLight = Neon ? Paint.Of("#e4dcff") * 1.75f : Paint.Of("#fdf8ff") * 1.7f,
            EarthLight = Neon ? Paint.Of("#5a6cff") * 1.75f : Paint.Of("#6fae93") * 1.7f, Air = Neon ? new(0.014f, 0.011f, 0.036f) : new(0.026f, 0.026f, 0.026f), Dusk = Neon ? new(0.34f, 0.24f, 0.52f) : new(0.13f, 0.11f, 0.27f);
    }

    /// <summary>
    /// 只画这个游戏要的几步：影子 → 倒影 → 场馆、人、墨线 → 半透明的 → 界面。
    /// 没有后处理，直接画到屏幕上；苹果的显卡上多重采样几乎不要钱
    /// </summary>
    public class CourtPipeline : RenderPipeline
    {
        static readonly ShaderTagId Court = new("Court"), Cast = new("Cast");
        /// <summary>黑线：人的外轮廓（Rim）、里面的细线和别的东西的描边（Ink）</summary>
        static readonly ShaderTagId[] Ink = { new("Rim"), new("Ink") };
        static readonly int ShadeId = Shader.PropertyToID("_ShadeMap"), MatrixId = Shader.PropertyToID("_ShadeMatrix"), SizeId = Shader.PropertyToID("_ShadeSize"),
            SunId = Shader.PropertyToID("_Sun"), HazeId = Shader.PropertyToID("_HazeColor"), RangeId = Shader.PropertyToID("_HazeRange"), PaperId = Shader.PropertyToID("_Paper"),
            HouseId = Shader.PropertyToID("_House"), GlassId = Shader.PropertyToID("_Glass"), MirrorId = Shader.PropertyToID("_Mirror"), MirrorDepth = Shader.PropertyToID("_MirrorDepth"), EyeId = Shader.PropertyToID("_WorldSpaceCameraPos"), FlipId = Shader.PropertyToID("_Flip"),
            SunLight = Shader.PropertyToID("_SunLight"), SkyLight = Shader.PropertyToID("_SkyLight"), EarthLight = Shader.PropertyToID("_EarthLight"), AirId = Shader.PropertyToID("_Air"), DuskId = Shader.PropertyToID("_Dusk"), NeonId = Shader.PropertyToID("_Neon");
        /// <summary>能映在地上的东西放这一层</summary>
        public const int Shiny = 8;

        static RenderTexture noShade;
        /// <summary>一格大的空影子：到处都晒得到</summary>
        static RenderTexture NoShade
        {
            get
            {
                if (noShade) return noShade;
                noShade = new RenderTexture(1, 1, 16, RenderTextureFormat.Shadowmap) { hideFlags = HideFlags.DontSave };
                noShade.Create();
                return noShade;
            }
        }

        readonly CommandBuffer cmd = new() { name = "Court" };
        readonly Plane[] planes = new Plane[6];

        public CourtPipeline()
        {
            GraphicsSettings.useScriptableRenderPipelineBatching = true;
            GraphicsSettings.lightsUseLinearIntensity = true;
        }

        protected override void Render(ScriptableRenderContext context, List<Camera> cameras)
        {
            foreach (var camera in cameras) Draw(context, camera);
            context.Submit();
        }

        void Draw(ScriptableRenderContext context, Camera camera)
        {
            if (!camera.TryGetCullingParameters(out var look)) return;
            look.cullingOptions &= ~CullingOptions.NeedsLighting;
            var seen = context.Cull(ref look);

            if (Light.Plain) cmd.SetGlobalTexture(ShadeId, NoShade);
            else Shade(context, camera, look);
            context.SetupCameraProperties(camera);
            var w = camera.pixelWidth;
            var h = camera.pixelHeight;
            cmd.SetGlobalVector(SunId, Light.Sun);
            cmd.SetGlobalVector(SunLight, Light.SunLight);
            cmd.SetGlobalVector(SkyLight, Light.SkyLight);
            cmd.SetGlobalVector(EarthLight, Light.EarthLight);
            cmd.SetGlobalVector(AirId, Light.Air);
            cmd.SetGlobalVector(DuskId, Light.Dusk);
            cmd.SetGlobalFloat(NeonId, Light.Neon ? 1 : 0);
            cmd.SetGlobalVector(HazeId, Light.Haze);
            var ink = Light.Ink > 0 ? Light.Ink : Light.Neon ? Mathf.Clamp(Mathf.Min(w, h) / 430f, 0.7f, 2.8f) : Mathf.Clamp(Mathf.Min(w, h) / 760f, 0.7f, 2.4f);
            cmd.SetGlobalVector(RangeId, new Vector4(Light.Range.x, Light.Range.y, ink, 0));
            cmd.SetGlobalVector(PaperId, new Vector4(w, h, 1f / w, 1f / h));
            cmd.SetGlobalFloat(HouseId, Light.House);
            var glass = camera.cameraType == CameraType.Game && camera.transform.position.y > 0.1f ? Light.Glass : 0;
            cmd.SetGlobalFloat(GlassId, glass);
            cmd.SetGlobalFloat(FlipId, camera.targetTexture == null && SystemInfo.graphicsUVStartsAtTop ? 1 : 0);
            if (glass > 0) Mirror(context, camera, look);
            else cmd.SetGlobalTexture(MirrorId, Texture2D.blackTexture);

            cmd.ClearRenderTarget(true, true, camera.backgroundColor.linear);
            var solid = new RendererListDesc(Court, seen, camera) { renderQueueRange = RenderQueueRange.opaque, sortingCriteria = SortingCriteria.CommonOpaque };
            cmd.DrawRendererList(context.CreateRendererList(solid));
            var ink2 = new RendererListDesc(Ink, seen, camera) { renderQueueRange = RenderQueueRange.opaque, sortingCriteria = SortingCriteria.OptimizeStateChanges };
            cmd.DrawRendererList(context.CreateRendererList(ink2));
            var clear = new RendererListDesc(Court, seen, camera) { renderQueueRange = RenderQueueRange.transparent, sortingCriteria = SortingCriteria.CommonTransparent };
            cmd.DrawRendererList(context.CreateRendererList(clear));
            if (!Light.Plain) cmd.ReleaseTemporaryRT(ShadeId);
            if (glass > 0) cmd.ReleaseTemporaryRT(MirrorId);
            context.ExecuteCommandBuffer(cmd);
            cmd.Clear();
        }

        /// <summary>影子：一张贴图刚好罩住场地，不跟着镜头动，边缘不会爬</summary>
        void Shade(ScriptableRenderContext context, Camera camera, ScriptableCullingParameters look)
        {
            var size = Light.ShadeSize;
            cmd.GetTemporaryRT(ShadeId, size, size, 16, FilterMode.Bilinear, RenderTextureFormat.Shadowmap);
            var way = Light.To - Light.From;
            var view = Matrix4x4.TRS(Light.From, Quaternion.LookRotation(way, Vector3.forward), new Vector3(1, 1, -1)).inverse;
            var project = Matrix4x4.Ortho(-4.6f, 4.6f, -8.4f, 8.4f, 1.5f, 18);
            var both = project * view;
            look.isOrthographic = true;
            look.cullingMatrix = both;
            look.origin = Light.From;
            GeometryUtility.CalculateFrustumPlanes(both, planes);
            look.cullingPlaneCount = 6;
            for (var i = 0; i < 6; i++) look.SetCullingPlane(i, planes[i]);
            var cast = context.Cull(ref look);
            cmd.SetRenderTarget(ShadeId, RenderBufferLoadAction.DontCare, RenderBufferStoreAction.Store);
            cmd.ClearRenderTarget(true, false, Color.clear);
            cmd.SetViewProjectionMatrices(view, project);
            cmd.SetGlobalDepthBias(1.2f, 2.2f);
            var list = new RendererListDesc(Cast, cast, camera) { renderQueueRange = RenderQueueRange.all, sortingCriteria = SortingCriteria.OptimizeStateChanges };
            cmd.DrawRendererList(context.CreateRendererList(list));
            cmd.SetGlobalDepthBias(0, 0);
            var m = both;
            if (SystemInfo.usesReversedZBuffer) m.SetRow(2, -m.GetRow(2));
            var half = Matrix4x4.TRS(new Vector3(0.5f, 0.5f, 0.5f), Quaternion.identity, new Vector3(0.5f, 0.5f, 0.5f));
            cmd.SetGlobalMatrix(MatrixId, half * m);
            cmd.SetGlobalVector(SizeId, new Vector4(1f / size, 1f / size, size, size));
            context.ExecuteCommandBuffer(cmd);
            cmd.Clear();
        }

        /// <summary>地胶上的倒影：把人、球、网上下翻过来，在四分之一大小的画布上再画一遍</summary>
        void Mirror(ScriptableRenderContext context, Camera camera, ScriptableCullingParameters look)
        {
            var w = Mathf.Max(1, camera.pixelWidth / 3);
            var h = Mathf.Max(1, camera.pixelHeight / 3);
            var flip = Matrix4x4.Scale(new Vector3(1, -1, 1));
            var view = camera.worldToCameraMatrix * flip;
            var project = camera.projectionMatrix;
            look.cullingMask = 1u << Shiny;
            look.cullingMatrix = project * view;
            GeometryUtility.CalculateFrustumPlanes(look.cullingMatrix, planes);
            look.cullingPlaneCount = 6;
            for (var i = 0; i < 6; i++) look.SetCullingPlane(i, planes[i]);
            var seen = context.Cull(ref look);
            cmd.GetTemporaryRT(MirrorId, w, h, 0, FilterMode.Bilinear, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB);
            cmd.GetTemporaryRT(MirrorDepth, w, h, 16, FilterMode.Point, RenderTextureFormat.Depth);
            cmd.SetRenderTarget(MirrorId, RenderBufferLoadAction.DontCare, RenderBufferStoreAction.Store, MirrorDepth, RenderBufferLoadAction.DontCare, RenderBufferStoreAction.DontCare);
            cmd.ClearRenderTarget(true, true, Color.clear);
            cmd.SetViewProjectionMatrices(view, project);
            cmd.SetInvertCulling(true);
            var list = new RendererListDesc(Court, seen, camera) { renderQueueRange = RenderQueueRange.opaque, sortingCriteria = SortingCriteria.CommonOpaque };
            cmd.DrawRendererList(context.CreateRendererList(list));
            cmd.SetInvertCulling(false);
            cmd.ReleaseTemporaryRT(MirrorDepth);
            cmd.SetGlobalTexture(MirrorId, MirrorId);
            context.ExecuteCommandBuffer(cmd);
            cmd.Clear();
            context.SetupCameraProperties(camera);
        }

        protected override void Dispose(bool disposing)
        {
            base.Dispose(disposing);
            cmd.Dispose();
        }
    }
}
