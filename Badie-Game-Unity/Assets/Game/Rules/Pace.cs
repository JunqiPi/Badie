// 比赛放得多快：全程照真实时间走，一个速度。对应网页版的 pace.ts。
//   以前球在天上飘的那段剪快、轮到人击球再收回来。人跑动被一起放快，快过任何真人，看着像瞬移；
//   收回来的那一下又像慢动作，对手杀球前最明显。现在不剪：人和球都是真实的快慢

namespace Badie.Rules
{
    public static class PaceRules
    {
        /// <summary>比赛时钟是真实时间的几倍</summary>
        public const double Tempo = 1;

        public static double Pace(Match m) => Tempo;
    }
}
