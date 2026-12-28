using System;

namespace Badie.Draw
{
    public sealed partial class Canvas
    {
        /// <summary>把别处画好的一块（每个点盖住几分，0–255，从上往下）用一种颜色盖上去。画字用</summary>
        public void Stamp(byte[] cover, int w, int h, int left, int top, in Rgba color)
        {
            var box = new Box(left, top, left + w, top + h).And(now.Inside).And(scissor);
            if (box.Empty) return;
            var alpha = color.A * now.Alpha;
            for (var y = box.Y0; y < box.Y1; y++)
            {
                var from = (y - top) * w + box.X0 - left;
                var to = (Line(y) + box.X0) * 4;
                for (var x = box.X0; x < box.X1; x++, from++, to += 4)
                {
                    int c = cover[from];
                    if (c == 0) continue;
                    var a = c / 255.0 * alpha;
                    var rest = 1 - a;
                    Pixels[to] = (byte)(color.R * a + Pixels[to] * rest + 0.5);
                    Pixels[to + 1] = (byte)(color.G * a + Pixels[to + 1] * rest + 0.5);
                    Pixels[to + 2] = (byte)(color.B * a + Pixels[to + 2] * rest + 0.5);
                    Pixels[to + 3] = (byte)Math.Min(255, 255 * a + Pixels[to + 3] * rest + 0.5);
                }
            }
            painted = painted.Or(box);
            dirty = dirty.Or(box);
        }
    }
}
