using System;
using Badie.Motion;

namespace Badie.Scene
{
    /// <summary>
    /// 第一视角往哪看。人打球时眼睛不离球：要看的东西（球、击球点、对手）都留在画面里，头只转到刚好够，转得平滑。对应网页版的 gaze.ts
    /// </summary>
    public static class Gaze
    {
        public struct Look { public double Yaw, Pitch; }
        /// <summary>一样要看的东西：画面半宽、半高的几成以内算看得舒服</summary>
        public struct Sight
        {
            public V3 At;
            public double X, Y;
            public Sight(in V3 at, double x, double y) => (At, X, Y) = (at, x, y);
        }

        static double Clamp(double x, double a, double b) => Math.Min(b, Math.Max(a, x));

        static (double, double) Bearing(in V3 eye, in V3 p, in Look k)
        {
            var d = p - eye;
            double sy = Math.Sin(k.Yaw), cy = Math.Cos(k.Yaw), sp = Math.Sin(k.Pitch), cp = Math.Cos(k.Pitch);
            var right = d.X * cy - d.Z * sy;
            var flat = -d.X * sy - d.Z * cy;
            var front = flat * cp + d.Y * sp;
            return (Math.Atan2(right, front), Math.Atan2(d.Y * cp - flat * sp, front));
        }

        /// <summary>正对着一个点</summary>
        public static Look Toward(in V3 eye, in V3 p)
        {
            var d = p - eye;
            return new Look { Yaw = Math.Atan2(-d.X, -d.Z), Pitch = Math.Atan2(d.Y, Math.Sqrt(d.X * d.X + d.Z * d.Z)) };
        }

        /// <summary>从 look 出发，转得最少，让 sights 都进画面。排在后面的更要紧：放不下时先顾它</summary>
        public static Look At(in V3 eye, Look look, ReadOnlySpan<Sight> sights, double fov, double aspect)
        {
            var t = Math.Tan(fov * Math.PI / 360);
            for (var k = 0; k < 4; k++)
                foreach (var s in sights)
                {
                    var (a, b) = Bearing(eye, s.At, look);
                    double w = Math.Atan(t * aspect * s.X), h = Math.Atan(t * s.Y);
                    // 抬头、低头的时候，左右转一度画面里挪得少
                    look.Yaw = Clamp(look.Yaw - (a - Clamp(a, -w, w)) / Math.Max(0.5, Math.Cos(look.Pitch)), -1.15, 1.15);
                    look.Pitch = Clamp(look.Pitch + (b - Clamp(b, -h, h)), -1.1, 1.1);
                }
            return look;
        }

        /// <summary>跟过去：像真的转头，起得来也停得住，不过头</summary>
        public static void Ease(ref double now, double want, ref double speed, double time, double dt)
        {
            var w = 2 / Math.Max(0.01, time);
            var x = w * dt;
            var e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
            var d = now - want;
            var v = (speed + w * d) * dt;
            now = want + (d + v) * e;
            speed = (speed - w * v) * e;
        }

        /// <summary>人还在跑，击球点可能还在身后：按跑到位以后的眼睛来看，头才不会先扎到地上再抬起来。left 是还剩多少秒打到球</summary>
        public static V3 Ahead(in V3 eye, in V3 hit, double back, double left)
        {
            var k = Clamp(left / 0.3, 0, 1);
            var x = hit.X - Clamp(hit.X - eye.X, -0.7, 0.7);
            var z = Clamp(eye.Z, hit.Z + back + 0.1, hit.Z + back + 0.6);
            return new V3(eye.X + (x - eye.X) * k, eye.Y, eye.Z + (z - eye.Z) * k);
        }
    }
}
