// Tools/music/sfx.py 生成的，别手改：ui.bytes 里每一声在哪、多响

using Badie.Scene;

namespace Badie.Sound
{
    static class Cues
    {
        /// <summary>哪一声、多响、几条轮着放（从第几秒、多长）</summary>
        public static readonly (Sfx What, float Loud, (float From, float Long)[] Cuts)[] All =
        {
            /* Tap */ (Sfx.Tap, 0.0631f, new[] { (0.0000f, 0.1134f), (0.1334f, 0.1111f), (0.2645f, 0.1129f) }),
            /* Soft */ (Sfx.Soft, 0.0355f, new[] { (0.3974f, 0.0500f), (0.4674f, 0.0499f), (0.5373f, 0.0500f) }),
            /* Back */ (Sfx.Back, 0.0562f, new[] { (0.6073f, 0.1697f) }),
            /* Nope */ (Sfx.Nope, 0.0794f, new[] { (0.7970f, 0.2400f) }),
            /* Count */ (Sfx.Count, 0.0316f, new[] { (1.0570f, 0.0512f), (1.1282f, 0.0510f) }),
            /* Flap */ (Sfx.Flap, 0.0794f, new[] { (1.1992f, 0.0779f), (1.2971f, 0.0779f), (1.3950f, 0.0780f) }),
            /* Sweep */ (Sfx.Sweep, 0.0794f, new[] { (1.4930f, 0.3531f), (1.8661f, 0.3529f), (2.2390f, 0.3556f) }),
            /* Rip */ (Sfx.Rip, 0.1122f, new[] { (2.6147f, 0.2376f), (2.8723f, 0.2340f), (3.1263f, 0.2340f) }),
            /* Stamp */ (Sfx.Stamp, 0.2239f, new[] { (3.3803f, 0.2349f), (3.6353f, 0.2285f), (3.8837f, 0.2342f) }),
            /* Full */ (Sfx.Full, 0.1259f, new[] { (4.1379f, 0.9133f) }),
            /* Done */ (Sfx.Done, 0.1585f, new[] { (5.0712f, 1.0480f) }),
            /* Claim */ (Sfx.Claim, 0.1585f, new[] { (6.1392f, 1.2021f), (7.3614f, 1.1260f), (8.5074f, 1.1516f) }),
            /* Ticket */ (Sfx.Ticket, 0.1778f, new[] { (9.6790f, 1.2675f) }),
            /* Equip */ (Sfx.Equip, 0.1585f, new[] { (10.9666f, 0.6200f) }),
            /* Buy */ (Sfx.Buy, 0.1778f, new[] { (11.6066f, 1.1723f) }),
            /* Unlock */ (Sfx.Unlock, 0.2512f, new[] { (12.7989f, 1.2150f) }),
            /* Level */ (Sfx.Level, 0.5623f, new[] { (14.0338f, 3.0097f) }),
            /* Found */ (Sfx.Found, 0.2818f, new[] { (17.0635f, 0.8941f) }),
            /* Versus */ (Sfx.Versus, 0.5012f, new[] { (17.9777f, 1.7214f) }),
            /* Point */ (Sfx.Point, 0.3548f, new[] { (19.7191f, 1.7760f) }),
            /* Win */ (Sfx.Win, 0.5012f, new[] { (21.5151f, 2.5036f) }),
            /* Lose */ (Sfx.Lose, 0.2512f, new[] { (24.0388f, 3.1705f) }),
            /* Draw */ (Sfx.Draw, 0.2512f, new[] { (27.2293f, 0.8809f) }),
            /* Drum */ (Sfx.Drum, 0.2818f, new[] { (28.1301f, 1.5653f) }),
            /* Common */ (Sfx.Common, 0.2239f, new[] { (29.7154f, 0.5375f) }),
            /* Rare */ (Sfx.Rare, 0.3162f, new[] { (30.2729f, 1.2571f) }),
            /* Epic */ (Sfx.Epic, 0.4467f, new[] { (31.5500f, 1.8400f) }),
            /* Legend */ (Sfx.Legend, 0.6310f, new[] { (33.4101f, 4.0019f) }),
            /* Flame */ (Sfx.Flame, 0.2818f, new[] { (37.4320f, 0.5215f) }),
            /* Bolt */ (Sfx.Bolt, 0.2512f, new[] { (37.9734f, 0.5482f) }),
            /* Petal */ (Sfx.Petal, 0.1995f, new[] { (38.5417f, 1.2215f) }),
            /* Frost */ (Sfx.Frost, 0.2239f, new[] { (39.7832f, 1.0086f) }),
            /* Ink */ (Sfx.Ink, 0.2818f, new[] { (40.8117f, 0.3800f) }),
            /* Star */ (Sfx.Star, 0.2239f, new[] { (41.2117f, 1.2650f) }),
        };
    }
}
