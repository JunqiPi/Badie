// 手势换算成“往哪打、站哪”。听手指的那部分（多远算滑、按多久算停顿）归 Unity 那边，这里只有换算
//
// 对应网页版 input.ts 里的 aimOf、standAt、padAim

using static Badie.Rules.JsMath;

namespace Badie.Rules
{
    /// <summary>X：右为正；Y：往前（离自己远）为正。都是 −1…1</summary>
    public struct Dir
    {
        public double X, Y;

        public Dir(double x, double y)
        {
            X = x;
            Y = y;
        }
    }

    public static class InputRules
    {
        /// <summary>斜到这么多度就算打到边线</summary>
        const double Full = 34;
        /// <summary>手指按住不动这么久 = 停顿，秒</summary>
        public const double Hold = 0.16;

        /// <summary>滑得往哪边斜，−1…1</summary>
        public static double AimOf(double dx, double dy) => Max(-1, Min(1, Atan2(dx, Abs(dy)) * 180 / Pi / Full));

        /// <summary>站位：方向 → 自己场上的位置</summary>
        public static Spot StandAt(in Dir dir) => new Spot(dir.X * 1.25, dir.Y > 0.3 ? 2.2 : dir.Y < -0.3 ? 4.9 : 3.5);

        /// <summary>
        /// 小球场上按在哪（左上角是 0,0，右下角是 1,1；底边是球网）→ 落点。左右是连着的，远近分后场、中间、网前三档。
        /// 按出边了算压在边上；正中间也是自己选的，所以 x 不给 0（0 是“没选”，会自动往空的那边偏）
        /// </summary>
        public static Dir PadAim(double u, double v)
        {
            var x = Max(-1, Min(1, (u * 2 - 1) * 1.12));
            return new Dir(Abs(x) < 0.14 ? 0.01 : x, v < 0.36 ? 1 : v > 0.68 ? -1 : 0);
        }
    }
}
