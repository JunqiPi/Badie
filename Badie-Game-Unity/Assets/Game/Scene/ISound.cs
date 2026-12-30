using Badie.Motion;
using Badie.Rules;

namespace Badie.Scene
{
    /// <summary>画面层要声音层做的事。没有声音（测试、截图）时给 null</summary>
    public interface ISound
    {
        /// <summary>挥拍的风声，wait 秒以后碰到球</summary>
        void Windup(Stroke stroke, float wait, in Vec p, bool mine);
        /// <summary>连碰球那一下也一起排好，到点自己响，和风声中间没有缝。已经知道这一拍打得多准（Swing.Quality、Serving.Quality）时用这个；对面是联机的真人时不要用</summary>
        void Windup(Stroke stroke, float wait, in Vec p, bool mine, float quality);
        void Hit(in GameEvent e, bool clean = false);
        void Whoosh();
        void Net(bool tape, in Vec p);
        void Bounce(in Vec p, float speed);
        void Step(in Footstep s, bool mine, bool beside);
        void Breath(float tired);
        void Crowd(float amount, bool mine);
        /// <summary>全场收声再放开</summary>
        void Dip(float seconds);
        void Dance(string id, float beat, float loud);
        void Hush();
        /// <summary>庆祝的曲子提前在后台合成好（几百毫秒）：快打完时先叫一声</summary>
        void Score(string id, float beat);
        /// <summary>音乐放到第几拍（0–16），没在放是 null</summary>
        float? Beat { get; }

        /// <summary>两边的线多紧（StringRules.PitchOf）：击球声跟着脆一点、闷一点</summary>
        void Strings(double mine, double foe);
        /// <summary>弹一下拍线。length：这根线多长（0–1），短的音高</summary>
        void Pluck(double pitch, double length, float strength = 1);
        /// <summary>穿线机拉紧一根</summary>
        void Zip(double pitch, double length);

        /// <summary>界面、转场、大时刻的声音。pitch：1 = 原样</summary>
        void Play(Sfx what, float loud = 1, float pitch = 1);
        /// <summary>换背景音乐；同一首不会从头来</summary>
        void Music(Track what, float fade = 1.2f);
        /// <summary>点数到了、换到东西了</summary>
        void Coins();
        /// <summary>训练打进去了：连着进的第几个，越来越高</summary>
        void Chime(int streak);
        /// <summary>界面的小声音：写分、按钮</summary>
        void Tick(bool high = false);
        void Mute(bool on);
        /// <summary>菜单盖住、看不见的时候停下来，回来从停的地方接着响。切后台不用管，自己会停</summary>
        void Suspend();
        void Resume();
    }
}
