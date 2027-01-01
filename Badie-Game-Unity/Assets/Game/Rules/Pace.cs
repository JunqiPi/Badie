// 比赛放得多快。球路、跑动都照真实的物理算，快慢只在这里剪。对应网页版的 pace.ts：
//   球在天上飘、两个人都站好了在等的那一段，剪快；轮到人看准时机的那一下，回到平常的速度；
//   杀过来的球一出拍就快，到手边才收住

using static Badie.Rules.JsMath;

namespace Badie.Rules
{
    public static class PaceRules
    {
        /// <summary>平常打的时候。不是常数：试玩时可以用启动参数 -realtime 改成 1，对比真人速度是什么样；默认不变</summary>
        public static double Tempo = 1.18;

        static double Mix(double a, double b, double k) => a + (b - a) * k;
        static double Rise(double x, double a, double b)
        {
            var k = Min(1, Max(0, (x - a) / (b - a)));
            return k * k * (3 - 2 * k);
        }

        public static double Pace(Match m)
        {
            if (m.Phase == Phase.Dead || m.Phase == Phase.Over) return 1;
            var f = m.Flight;
            if (m.Phase != Phase.Rally || f == null || m.Demo != null) return Tempo;
            // 联机时两台机器要算出同一个数：不看各自才知道的击球点，也不分谁在接
            var at = (m.Online ? null : m.Who(m.Hitter == 1 ? -1 : 1).Contact?.T) ?? Max(0.2, f.End - 0.3);
            var mine = m.Online || m.Hitter == -1;
            var left = at - m.Since;
            var stroke = m.Shots.Count > 0 ? m.Shots[m.Shots.Count - 1].Stroke : Stroke.Clear;
            if (stroke == Stroke.Smash || stroke == Stroke.JumpSmash || stroke == Stroke.Kill) return Mix(Tempo, Mix(1.24, 1.62, Rise(at, 0.2, 0.52)), Rise(left, 0.03, 0.2));
            var drift = Rise(at, 0.95, 1.35) * Rise(m.Since, 0.3, 0.55);
            return mine
                ? Mix(Tempo, Mix(1.28, 1.45, drift), Rise(left, 0.42, 0.68))
                : Mix(1.28, 1.75, drift * Rise(left, 0.26, 0.46));
        }
    }
}
