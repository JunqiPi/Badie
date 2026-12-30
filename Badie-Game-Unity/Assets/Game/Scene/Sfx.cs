namespace Badie.Scene
{
    /// <summary>界面、转场、大时刻的声音。素材是自己合成的，见 Tools/music/sfx.py</summary>
    public enum Sfx
    {
        /// <summary>按钮：大的、小的、返回、点不了</summary>
        Tap, Soft, Back, Nope,
        /// <summary>换页斜片扫过、撕纸、字砸下来、记分牌翻一下</summary>
        Sweep, Rip, Stamp, Flap,
        /// <summary>数字滚动的一格、条涨满</summary>
        Count, Full,
        /// <summary>升级、解锁、任务做完、领奖、拿到抽奖券、换上、买下</summary>
        Level, Unlock, Done, Claim, Ticket, Equip, Buy,
        /// <summary>排到人了、对阵两边撞上、赛末点、赢了、输了</summary>
        Found, Versus, Point, Win, Lose,
        /// <summary>抽奖：开始、越来越紧、出来的四档</summary>
        Draw, Drum, Common, Rare, Epic, Legend,
        /// <summary>球拍自带的杀球特效，名字和 Racket.Burst 对应</summary>
        Flame, Bolt, Petal, Frost, Ink, Star,
    }

    /// <summary>背景音乐放哪一首</summary>
    public enum Track { None, Title, Lobby, Maker, Versus, Match, Point, Result, Draw }
}
