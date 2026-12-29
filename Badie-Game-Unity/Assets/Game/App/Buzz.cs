using Badie.Rules;
using UnityEngine;
#if UNITY_IOS && !UNITY_EDITOR
using System.Runtime.InteropServices;
#endif

namespace Badie.App
{
    /// <summary>手上的震动。每种打法一个手感：杀球又硬又脆、后面拖一点余震；放网只是轻轻一碰</summary>
    public static class Buzz
    {
        public static bool Off;
#if UNITY_IOS && !UNITY_EDITOR
        [DllImport("__Internal")] static extern void badieBuzzReady();
        [DllImport("__Internal")] static extern void badieBuzz(float hard, float sharp, float tail);
        public static void Ready() => badieBuzzReady();
        static void Go(float hard, float sharp, float tail = 0)
        {
            if (!Off) badieBuzz(hard, sharp, tail);
        }
#elif UNITY_ANDROID && !UNITY_EDITOR
        public static void Ready() => Droid.Ready();
        static void Go(float hard, float sharp, float tail = 0)
        {
            if (!Off) Droid.Buzz(hard, sharp, tail);
        }
#else
        public static void Ready() { }
        static void Go(float hard, float sharp, float tail = 0) { }
#endif

        public static void Mine(Stroke stroke, double quality, int kmh)
        {
            var good = (float)quality;
            switch (stroke)
            {
                case Stroke.Smash or Stroke.JumpSmash or Stroke.Kill:
                    Go(Mathf.Lerp(0.6f, 1, Mathf.InverseLerp(180, 420, kmh)) * (0.75f + 0.25f * good), 0.9f, good > 0.9f ? 0.16f : 0.05f);
                    break;
                case Stroke.Net or Stroke.Drop or Stroke.Block or Stroke.ServeLow:
                    Go(0.3f + 0.12f * good, 0.35f);
                    break;
                default:
                    Go(0.5f + 0.2f * good, 0.6f);
                    break;
            }
        }
        /// <summary>对方杀过来：先给手上一个信号</summary>
        public static void Foe(Stroke stroke)
        {
            if (stroke is Stroke.Smash or Stroke.JumpSmash or Stroke.Kill) Go(0.35f, 1);
        }
        public static void Point(bool mine) => Go(mine ? 0.8f : 0.45f, mine ? 0.4f : 0.1f, mine ? 0.22f : 0.1f);
        public static void Tick(float hard) => Go(hard, 0.8f);
    }
}
