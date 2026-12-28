using Badie.Motion;
using Badie.Rules;

namespace Badie.Scene
{
    /// <summary>画面层要声音层做的事。没有声音（测试、截图）时给 null</summary>
    public interface ISound
    {
        /// <summary>挥拍的风声，wait 秒以后碰到球</summary>
        void Windup(Stroke stroke, float wait, in Vec p, bool mine);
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
        /// <summary>音乐放到第几拍（0–16），没在放是 null</summary>
        float? Beat { get; }
    }
}
