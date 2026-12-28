using UnityEngine;
using UnityEngine.Rendering;

namespace Badie.Scene
{
    /// <summary>单独一个文件、和类同名：不然编辑器里好好的，打包以后就找不到它，三维画面全黑</summary>
    [CreateAssetMenu(menuName = "Badie/Court pipeline")]
    public class CourtPipelineAsset : RenderPipelineAsset<CourtPipeline>
    {
        protected override RenderPipeline CreatePipeline() => new CourtPipeline();
        public override string renderPipelineShaderTag => "";
    }
}
