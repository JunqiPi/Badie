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
                case Stroke.ServeLow: return "Short serve";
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
                case Stroke.Block: return "Soft block";
                default: return "";
            }
        }

        /// <summary>训练的八项，照 DrillId 的先后</summary>
        public static readonly string[] DrillName = { "Smash", "Net shot", "Drop and clear", "Smash return", "Six corners", "Long rally", "Hold and switch", "Jump smash" };
        public static readonly string[] DrillLine =
        {
            "Smash into the lit lane.", "Drop it into the box, tight to the net.", "Drop it short or clear it deep. The box shows which.", "Meet the smash and drop it into the box.",
            "Get to every corner and send it back in.", "Keep one shuttle going for twenty shots.", "Hold the shuttle first, then hit it into the box.", "Jump first, then smash into the lit lane.",
        };
        /// <summary>没进：差在哪</summary>
        public static string FaultLine(Fault f)
        {
            switch (f)
            {
                case Fault.Miss: return "Missed it";
                case Fault.Net: return "Into the net";
                case Fault.Out: return "Out";
                case Fault.Side: return "Other side";
                case Fault.Line: return "Closer to the line";
                case Fault.Short: return "Shorter";
                case Fault.Deep: return "Deeper";
                case Fault.Jump: return "Jump first";
                case Fault.Hold: return "Hold it first";
                case Fault.Smash: return "Slide down to smash";
                default: return "";
            }
        }

        /// <summary>和 Ratings 里七项的先后一样</summary>
        public static readonly string[] RatingName = { "Smash", "Speed", "Stamina", "Control", "Reaction", "Deception", "Jump" };

        /// <summary>三种打法都会了以后，每隔几分教一样：键盘和鼠标的说法、手指的说法。第三、四条讲跳杀，弹跳没练够的人先不教</summary>
        /// <summary>选了“斜着滑”的人，第一条换成这个</summary>
        public const string SlideTip = "Slide toward a side and the shuttle goes there.";

        public static readonly Pair[] Tips =
        {
            new Pair("Hold A or D to send it to a side. W goes deep, S goes short.", "Left thumb on the small court picks the spot. Right thumb hits."),
            new Pair("Press Space to hold the shuttle. They move first, then you hit.", "Press and hold to keep the shuttle. They move first, then you hit."),
            new Pair("On a high ball, hold the right button to jump, then slide down for a jump smash.", "On a high ball, tap Take off, then slide down for a jump smash."),
            new Pair("A jump smash costs energy and you land late. If it comes back short, you may not get there.", "A jump smash costs energy and you land late. If it comes back short, you may not get there."),
            new Pair("The arc under your feet is your energy. When it runs low, shots drift out, so aim further inside.", "The arc under your feet is your energy. When it runs low, shots drift out, so aim further inside."),
            new Pair("Your shot is in the air: slide up to take the net, down to drop back.", "Your shot is in the air: slide up to take the net, down to drop back."),
        };

        /// <summary>教学：三种球各会怎样</summary>
        public static string Lesson(Intent intent) =>
            intent == Intent.Deep ? "Sends it to the back of the court" : intent == Intent.Attack ? "Hits it down hard" : "Drops it short over the net";

        /// <summary>我赢了这一分、我输了这一分</summary>
        public static Pair Because(Reason reason)
        {
            switch (reason)
            {
                case Reason.Ace: return new Pair("They never reached the serve.", "The serve got past you.");
                case Reason.WrongFoot: return new Pair("They were already running back to the middle.", "You were already running back to the middle.");
                case Reason.LongRun: return new Pair("Front corner, then back corner. Too far to run.", "Front corner, then back corner. Too far to run.");
                case Reason.Tired: return new Pair("Their legs were gone. All that running paid off.", "Your legs were gone. A high clear buys time to recover.");
                case Reason.Smash: return new Pair("A clean smash. No time to get a racket on it.", "That smash was too quick. Keep the shuttle low and they can’t smash.");
                case Reason.JumpSmash: return new Pair("You took it in the air. The angle did the rest.", "You gave them height to jump. Drop it short instead.");
                case Reason.Kill: return new Pair("Loose at the net, and you were there first.", "Too high over the net. They were waiting for it.");
                case Reason.Drop: return new Pair("They were waiting deep. You played it short.", "You were waiting deep. They played it short.");
                case Reason.Body: return new Pair("Straight at the body. No room to swing.", "Straight at the body. No room to swing.");
                case Reason.Winner: return new Pair("They couldn’t get there.", "You couldn’t get there.");
                case Reason.IntoNet: return new Pair("They hit it into the net.", "Into the net. Swing when the ring closes.");
                case Reason.Out: return new Pair("They hit it out.", "Out. Aim a little inside the line.");
                case Reason.Spent: return new Pair("Worn out. Their shot drifted out.", "Worn out, and it drifted out. Aim further inside the line.");
                case Reason.Landing: return new Pair("They jumped to smash, and landed too late to reach the net.", "You jumped to smash, and landed too late to reach the net. Keep your feet down and you get there.");
                case Reason.Whiff: return new Pair("They missed it.", "You didn’t swing in time.");
                case Reason.ShortClear: return new Pair("Their clear came up short. That’s the one to smash.", "Your clear came up short, and they smashed it.");
                case Reason.Cut: return new Pair("They lifted it flat, and you cut it off.", "You lifted it flat, and they cut it off. Go higher.");
                case Reason.Fooled: return new Pair("They went the wrong way.", "You went the wrong way.");
                case Reason.Stretched: return new Pair("You had them at full stretch, and they missed.", "You were at full stretch. A high lift buys time.");
                default: return default;
            }
        }
    }
}
