using System;
using System.Collections.Generic;
using Badie.Rules;
using UnityEngine;

namespace Badie.App
{
    /// <summary>
    /// 手指怎么算：左手拇指按小球场选落点；别的地方往上滑 = 高远，往下滑 = 往下压，点一下 = 放网，按住不动 = 停顿；
    /// 按住“起跳”接着往下滑 = 跳杀。滑过门槛就出手，不等松手。
    /// 自己的球飞过去的时候，滑一下是挪站位。数字和网页版 input.ts 一样
    /// </summary>
    public sealed class Touches
    {
        /// <summary>一根手指。At 是界面上的点（左上角是 0），Ago = 这件事是多少秒以前发生的</summary>
        public struct Finger { public int Id; public TouchPhase Phase; public Vector2 At; public double Ago; }
        /// <summary>测试时从这里塞手指进来</summary>
        public readonly Queue<Finger> Fake = new();

        int pad = -1, hand = -1;
        Vector2 from, last;
        float began;
        bool used, leaping, waited;
        Vector2 mouse;

        public void Reset() => pad = hand = -1;

        /// <summary>over：手指点在哪样东西上。返回 null = 空地方，"menu" 之类 = 按钮，交给界面</summary>
        public void Tick(Bout bout, float scale, Vector2 size, Rect padAt, Rect leapAt, bool canLeap, Func<Vector2, bool> onButton)
        {
            var reach = Mathf.Max(16, Mathf.Min(30, Mathf.Min(size.x, size.y) * 0.045f));
            void One(Finger f)
            {
                if (f.Phase == TouchPhase.Began)
                {
                    if (onButton(f.At)) return;
                    if (padAt.width > 0 && padAt.Contains(f.At))
                    {
                        pad = f.Id;
                        bout.Aim((f.At.x - padAt.x) / padAt.width, (f.At.y - padAt.y) / padAt.height);
                        return;
                    }
                    // 新按下去的手指说了算：另一只手搭在屏幕上不能让后面的全不管用
                    leaping = canLeap && leapAt.Contains(f.At);
                    if (leaping) bout.Leap();
                    (hand, from, last, began, used, waited) = (f.Id, f.At, f.At, App.Now - (float)f.Ago, false, false);
                    return;
                }
                var up = f.Phase is TouchPhase.Ended or TouchPhase.Canceled;
                if (f.Id == pad)
                {
                    if (up)
                    {
                        pad = -1;
                        bout.Lift();
                    }
                    else bout.Aim((f.At.x - padAt.x) / padAt.width, (f.At.y - padAt.y) / padAt.height);
                    return;
                }
                if (f.Id != hand) return;
                last = f.At;
                var d = last - from;
                if (!used && d.magnitude >= reach)
                {
                    used = true;
                    if (bout.Standing)
                    {
                        var side = Mathf.Abs(d.x) > Mathf.Abs(d.y) * 1.2f;
                        bout.Stand(new Dir(side ? Mathf.Sign(d.x) : 0, side ? 0 : -Mathf.Sign(d.y)));
                    }
                    else bout.Swing(d.y <= Mathf.Abs(d.x) * 0.2f ? Intent.Deep : Intent.Attack, InputRules.AimOf(d.x, d.y));
                }
                if (!up) return;
                hand = -1;
                if (f.Phase == TouchPhase.Ended && !used && !leaping && !waited && !bout.Standing) bout.Swing(Intent.Soft, 0, Math.Min(0.08, Math.Max(0, App.Now - began)));
            }

            for (var i = 0; i < Input.touchCount; i++)
            {
                var t = Input.GetTouch(i);
                One(new Finger { Id = t.fingerId, Phase = t.phase, At = new Vector2(t.position.x, Screen.height - t.position.y) / scale });
            }
            while (Fake.Count > 0) One(Fake.Dequeue());
#if UNITY_EDITOR || UNITY_STANDALONE
            Desk(bout, scale, One);
#endif
            // 按住不动 = 停顿
            if (hand >= 0 && !used && !leaping && !waited && App.Now - began >= InputRules.Hold && (last - from).magnitude < reach)
            {
                waited = true;
                bout.Hold();
            }
        }

#if UNITY_EDITOR || UNITY_STANDALONE
        /// <summary>在电脑上试：鼠标当手指，右键起跳，W A S D 选落点</summary>
        void Desk(Bout bout, float scale, Action<Finger> one)
        {
            if (Input.touchCount > 0) return;
            var at = new Vector2(Input.mousePosition.x, Screen.height - Input.mousePosition.y) / scale;
            for (var b = 0; b < 2; b++)
            {
                if (Input.GetMouseButtonDown(b))
                {
                    one(new Finger { Id = 90 + b, Phase = TouchPhase.Began, At = at });
                    if (b != 1) continue;
                    leaping = true;
                    bout.Leap();
                }
                else if (Input.GetMouseButtonUp(b)) one(new Finger { Id = 90 + b, Phase = TouchPhase.Ended, At = at });
                else if (Input.GetMouseButton(b) && at != mouse) one(new Finger { Id = 90 + b, Phase = TouchPhase.Moved, At = at });
            }
            mouse = at;
            if (Input.GetKeyDown(KeyCode.Space)) bout.Hold();
            if (Input.GetKeyDown(KeyCode.E)) bout.Leap();
            var keys = new Dir((Input.GetKey(KeyCode.D) ? 1 : 0) - (Input.GetKey(KeyCode.A) ? 1 : 0), (Input.GetKey(KeyCode.W) ? 1 : 0) - (Input.GetKey(KeyCode.S) ? 1 : 0));
            if (keys.X != was.X || keys.Y != was.Y) bout.Steer(was = keys);
        }
        Dir was;
#endif
    }
}
