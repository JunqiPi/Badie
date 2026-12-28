// 素材里每一声在哪。数字是网页版 web/src/game/audio.ts 里的 CLIPS、STEPS 原样搬来的：
// 换了 flac，要重新跑 Tools/sound.mjs，再把那两张表抄过来

using System;
using Badie.Rules;

namespace Badie.Sound
{
    public enum Clip { Smash, Kill, Clear, Drive, Drop, Net, Block, Serve }

    /// <summary>Soft 走路和小碎步，Firm 起动和蹬地，Grip 急停时鞋底咬住地胶</summary>
    public enum Foot { Soft, Firm, Grip }

    public static class Clips
    {
        /// <summary>hits 里每一声：开始、碰球、结束，秒</summary>
        public static readonly (double From, double Hit, double End)[][] Hits =
        {
            /* Smash */ new[] { (0, 0.0613, 0.3966), (0.4166, 0.4801, 0.8276), (0.8476, 0.9071, 1.2326), (1.2526, 1.3149, 1.6553) },
            /* Kill */ new[] { (1.6753, 1.7927, 2.1258) },
            /* Clear */ new[] { (2.1458, 2.266, 2.6089), (2.6289, 2.749, 3.0836), (3.1036, 3.2202, 3.5531), (3.5731, 3.6898, 4.0148), (4.0348, 4.1568, 4.5049), (4.5249, 4.6488, 4.9939) },
            /* Drive */ new[] { (5.0139, 5.132, 5.4656), (5.4856, 5.6036, 5.9375) },
            /* Drop */ new[] { (5.9575, 6.0438, 6.3729), (6.3929, 6.4855, 6.8266), (6.8466, 6.9295, 7.246) },
            /* Net */ new[] { (7.266, 7.3865, 7.7109), (7.7309, 7.8558, 8.192), (8.212, 8.3284, 8.6419), (8.6619, 8.7806, 9.1003) },
            /* Block */ new[] { (9.1202, 9.1487, 9.4662), (9.4862, 9.5144, 9.851), (9.871, 9.9004, 10.2276), (10.2476, 10.2767, 10.6238) },
            /* Serve */ new[] { (10.6438, 10.7653, 11.0968), (11.1168, 11.2373, 11.5559), (11.5759, 11.6944, 12.0179), (12.0379, 12.1554, 12.4727) },
        };

        /// <summary>steps 里每一声：开始、落地、结束，秒。每一声存得一样响</summary>
        public static readonly (double From, double Hit, double End)[][] Steps =
        {
            /* Soft */ new[] { (0, 0.01, 0.0954), (0.1154, 0.1254, 0.215), (0.235, 0.245, 0.3732), (0.3932, 0.4032, 0.498), (0.518, 0.528, 0.6187), (0.6387, 0.6487, 0.7772), (0.7972, 0.8072, 0.9376), (0.9576, 0.9676, 1.2377) },
            /* Firm */ new[] { (1.2577, 1.2677, 1.3695), (1.3895, 1.3995, 1.5314), (1.5514, 1.5614, 1.7193), (1.7393, 1.7493, 1.895), (1.915, 1.925, 2.0571), (2.0771, 2.0871, 2.2851), (2.3051, 2.3151, 2.4577), (2.4777, 2.4877, 2.6262), (2.6462, 2.6562, 2.7875), (2.8075, 2.8175, 2.9313) },
            /* Grip */ new[] { (2.9513, 2.9613, 3.0661), (3.0861, 3.0961, 3.3961), (3.4161, 3.4261, 3.6175), (3.6375, 3.6475, 3.7964), (3.8164, 3.8264, 3.9563), (3.9763, 3.9863, 4.0779), (4.0979, 4.1079, 4.2407), (4.2607, 4.2707, 4.4765) },
        };

        public static Clip Of(Stroke stroke) => stroke switch
        {
            Stroke.Smash => Clip.Smash,
            Stroke.JumpSmash => Clip.Smash,
            Stroke.Kill => Clip.Kill,
            Stroke.Drive => Clip.Drive,
            Stroke.Push => Clip.Drive,
            Stroke.Drop => Clip.Drop,
            Stroke.Net => Clip.Net,
            Stroke.Block => Clip.Block,
            Stroke.ServeLow => Clip.Serve,
            _ => Clip.Clear,
        };

        /// <summary>曲子里当鼓用的：从碰球前一点点切起</summary>
        internal static (float, float) Struck(Clip clip, int i) => Cut(Hits[(int)clip], i, 0.002);
        internal static (float, float) Squeak(int i) => Cut(Steps[(int)Foot.Grip], i, 0.004);

        static (float, float) Cut((double From, double Hit, double End)[] list, int i, double early)
        {
            var (_, hit, end) = list[i % list.Length];
            return ((float)Math.Max(0, hit - early), (float)end);
        }
    }
}
