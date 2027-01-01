// 真机自检：在这台机器上打三场固定的比赛，和网页版算出来的比。
//   Same：每一帧的全部状态一位不差
//   Close：每一拍谁打的、什么球、怎么丢的分都一样，只是小数末位不同（多半是编译器把乘加合成了一步）。能照常玩、照常联机
//   Different：打成了另一场比赛。规则有一边没跟上，或者这次编译有问题，要查
//
// 第一次出 iPhone 包、换 Unity 版本、换编译选项以后跑一次就够，不用每次开游戏都跑（电脑上不到一秒）。
// 下面的数由 Tools/golden.ts 算出来，Tools/RulesCheck 会核对；网页版的规则改了要跟着换

using System;

namespace Badie.Rules
{
    public static class SelfCheck
    {
        public enum Result { Same, Close, Different }

        /// <summary>每场两个数：全部状态的、只看每一拍的</summary>
        public static readonly uint[] States = { 2046999343u, 1183958760u, 2906482959u };
        public static readonly uint[] Beats = { 813788048u, 1499674707u, 2245689572u };

        public static Result Run()
        {
            var result = Result.Same;
            for (var i = 0; i < States.Length; i++)
            {
                var (state, beats) = Game(i);
                if (beats != Beats[i]) return Result.Different;
                if (state != States[i]) result = Result.Close;
            }
            return result;
        }

        /// <summary>第几场。对手是最难的几位，跳杀、滚网、停顿都打得出来</summary>
        public static (uint State, uint Beats) Game(int i)
        {
            var o = RosterRules.Opponents;
            var m = new Match(o[14 - i], new Options { Random = new Seeded((uint)(i + 1)).Next, Demo = o[9 + i], Target = 5 });
            uint h = 1, beats = 1;
            for (var k = 0; k < 60 * 600 && m.Phase != Phase.Over; k++)
            {
                m.Step(1.0 / 60);
                foreach (var e in m.Take())
                {
                    if (e.Kind != EventKind.Hit && e.Kind != EventKind.Point) continue;
                    Stir(ref beats, e.Side);
                    Stir(ref beats, e.Kind == EventKind.Hit ? (int)e.Shot.Stroke : 100 + (int)e.Reason);
                }
                h = Print(h, m);
            }
            return (h, beats);
        }

        /// <summary>把一个数的六十四位搅进去。−0 当 0，没有的当 −12345</summary>
        public static void Stir(ref uint h, double x)
        {
            var bits = BitConverter.DoubleToInt64Bits(x + 0.0);
            unchecked
            {
                h = (h ^ (uint)bits) * 0x9e3779b1u;
                h = (h ^ (h >> 15) ^ (uint)(bits >> 32)) * 0x9e3779b1u;
                h ^= h >> 13;
            }
        }
        public static void Stir(ref uint h, bool b) => Stir(ref h, b ? 1.0 : 0.0);

        /// <summary>比赛的指纹：两个人和球的全部状态。先后和 golden.ts 里的 print 一项对一项</summary>
        public static uint Print(uint h, Match m)
        {
            Stir(ref h, m.Clock);
            Stir(ref h, m.HitAt);
            Stir(ref h, m.Hitter);
            Stir(ref h, m.Server);
            Stir(ref h, m.Wait);
            Stir(ref h, m.Streak);
            Stir(ref h, m.HabitDeep);
            Stir(ref h, m.HabitSoft);
            Stir(ref h, m.HabitRight);
            Stir(ref h, m.Score(1));
            Stir(ref h, m.Score(-1));
            Stir(ref h, m.ShuttleP.X);
            Stir(ref h, m.ShuttleP.Y);
            Stir(ref h, m.ShuttleP.Z);
            Stir(ref h, m.ShuttleV.X);
            Stir(ref h, m.ShuttleV.Y);
            Stir(ref h, m.ShuttleV.Z);
            Stir(ref h, m.Due ?? -12345);
            Stir(ref h, m.Hot);
            Stir(ref h, m.MatchPoint);
            Stir(ref h, m.CanPause);
            Stir(ref h, m.CanJump);
            Stir(ref h, m.Tumbling);
            Print(ref h, m.Me);
            Print(ref h, m.Foe);
            return h;
        }

        static void Print(ref uint h, Fighter f)
        {
            ref var b = ref f.Body;
            Stir(ref h, b.R);
            Stir(ref h, b.D);
            Stir(ref h, b.Vr);
            Stir(ref h, b.Vd);
            Stir(ref h, b.Yaw);
            Stir(ref h, b.Turned);
            Stir(ref h, b.Hips);
            Stir(ref h, b.Legs);
            Stir(ref h, b.Tank);
            Stir(ref h, b.Agility);
            Stir(ref h, b.Run);
            Stir(ref h, f.Stuck);
            Stir(ref h, f.React);
            Stir(ref h, f.Shuttle);
            Stir(ref h, f.Air);
            Stir(ref h, f.Up);
            Stir(ref h, f.Hard);
            Stir(ref h, f.Leap);
            Stir(ref h, f.Heavy);
            Stir(ref h, f.Burst);
            Stir(ref h, f.Wary);
            Stir(ref h, f.Bet);
            Stir(ref h, f.Cut);
            Stir(ref h, f.Dive);
            Stir(ref h, f.Hold);
            Stir(ref h, f.Tight);
            Stir(ref h, f.Landing);
            Stir(ref h, f.Held);
            Stir(ref h, f.Fooled);
            if (f.Contact is Contact c)
            {
                Stir(ref h, c.T);
                Stir(ref h, c.P.X);
                Stir(ref h, c.P.Y);
                Stir(ref h, c.P.Z);
                Stir(ref h, c.Incoming);
                Stir(ref h, c.Spot.R);
                Stir(ref h, c.Spot.D);
                Stir(ref h, c.Stretch);
                Stir(ref h, c.Spare);
                Stir(ref h, c.Cut);
                Stir(ref h, c.Leap);
            }
            if (f.Swing is Swing w)
            {
                Stir(ref h, w.T);
                Stir(ref h, w.Aim);
                Stir(ref h, w.Quality);
                Stir(ref h, w.Off);
                Stir(ref h, w.Flat ?? -12345);
                Stir(ref h, w.Held);
            }
            if (f.Decoy is Decoy d)
            {
                Stir(ref h, d.Spot.R);
                Stir(ref h, d.Until);
            }
            if (f.Wish is Spot s)
            {
                Stir(ref h, s.R);
                Stir(ref h, s.D);
            }
        }
    }
}
