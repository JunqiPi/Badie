// 每一分结束后的一句话：为什么赢、为什么输，顺便教一点真羽毛球。英文原文就是译文的 key
//
// 对应网页版的 words.ts。操作说明（controls）讲的是键盘和鼠标，没搬过来

namespace Badie.Rules
{
    public struct Pair
    {
        public string First, Second;

        public Pair(string first, string second)
        {
            First = first;
            Second = second;
        }
    }

    public static class WordsRules
    {
        public static string StrokeName(Stroke stroke)
        {
            switch (stroke)
            {
                case Stroke.ServeLow: return "Low serve";
                case Stroke.ServeHigh: return "High serve";
                case Stroke.Clear: return "High clear";
                case Stroke.Smash: return "Smash";
                case Stroke.JumpSmash: return "Jump smash";
                case Stroke.Drop: return "Drop";
                case Stroke.Drive: return "Drive";
                case Stroke.Push: return "Push";
                case Stroke.Kill: return "Net kill";
                case Stroke.Lift: return "Lift";
                case Stroke.Net: return "Net shot";
                case Stroke.Block: return "Block shot";
                default: return "";
            }
        }

        /// <summary>训练的八项，照 DrillId 的先后</summary>
        public static readonly string[] DrillName = { "Smash", "Net shot", "Drop and clear", "Smash defense", "Footwork", "Rally", "Hold", "Jump smash" };
        public static readonly string[] DrillLine =
        {
            "Smash into the lane", "Net shot into the box", "Drop short, clear deep", "Block the smash into the box",
            "Reach all six corners", "20 shots without a miss", "Hold, then hit the box", "Jump, then smash",
        };
        /// <summary>没进：差在哪</summary>
        public static string FaultLine(Fault f)
        {
            switch (f)
            {
                case Fault.Miss: return "Miss";
                case Fault.Net: return "Into the net";
                case Fault.Out: return "Out";
                case Fault.Side: return "Other side";
                case Fault.Line: return "Closer to the line";
                case Fault.Short: return "Shorter";
                case Fault.Deep: return "Deeper";
                case Fault.Jump: return "Jump first";
                case Fault.Hold: return "Hold it first";
                case Fault.Smash: return "Swipe down to smash";
                default: return "";
            }
        }

        /// <summary>和 Ratings 里七项的先后一样</summary>
        public static readonly string[] RatingName = { "Smash", "Speed", "Stamina", "Control", "Reflexes", "Deception", "Vertical" };

        /// <summary>三种打法都会了以后，每隔几分教一样：键盘和鼠标的说法、手指的说法。第三、四条讲跳杀，弹跳没练够的人先不教</summary>
        /// <summary>选了“斜着滑”的人，第一条换成这个</summary>
        public const string SlideTip = "Swipe left or right to aim";

        public static readonly Pair[] Tips =
        {
            new Pair("A and D aim left and right. W deep, S short.", "Left thumb aims, right thumb hits"),
            new Pair("Press Space to hold your shot", "Press and hold to delay your shot"),
            new Pair("Right-click to jump, then drag down to smash", "Tap Jump, then swipe down to smash"),
            new Pair("Jump smashes cost more stamina", "Jump smashes cost more stamina"),
            new Pair("The arc under your feet is your stamina", "The arc under your feet is your stamina"),
            new Pair("After you hit, swipe up for the net or down to drop back", "After you hit, swipe up for the net or down to drop back"),
        };

        /// <summary>教学：三种球各会怎样</summary>
        public static string Lesson(Intent intent) =>
            intent == Intent.Deep ? "Deep to the back" : intent == Intent.Attack ? "Steep and fast" : "Just over the net";

        /// <summary>这一分怎么结束的：一个词。谁得分看颜色和前面那格，这里不解释、不教</summary>
        public static string Because(Reason reason)
        {
            switch (reason)
            {
                case Reason.Ace: return "Ace";
                case Reason.Smash: return "Smash";
                case Reason.JumpSmash: return "Jump smash";
                case Reason.Kill: return "Net kill";
                case Reason.Cut: return "Intercepted";
                case Reason.Drop: return "Net play";
                case Reason.Body: return "Body shot";
                case Reason.Fooled: return "Deception";
                case Reason.WrongFoot: return "Wrong-footed";
                case Reason.LongRun: return "Open court";
                case Reason.Winner: return "Winner";
                case Reason.ShortClear: return "Short clear";
                case Reason.IntoNet: return "Into the net";
                case Reason.Out: return "Out";
                case Reason.Whiff: return "Miss";
                case Reason.Stretched: return "Forced error";
                case Reason.Tired: return "Low stamina";
                case Reason.Spent: return "Low stamina";
                case Reason.Landing: return "Block shot";
                default: return "";
            }
        }
    }
}
