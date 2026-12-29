// 联机的传话筒：广播不保证送到，也不保证先后。丢了就打不下去的消息带上序号，对方没回“收到”就再发，收的一边按序号一条条处理；
// 只管这一拍的小消息（要往哪跑、什么时候挥）丢了不补，但迟到的不能算到下一拍头上
//
// 对应网页版的 line.ts

using System;
using System.Collections.Generic;
using static Badie.Rules.JsMath;

namespace Badie.Rules
{
    /// <summary>真正发出去的一条。N：第几条；A：这条小消息之前已经发过几条带序号的；Ack：只是说一声收到了第 N 条</summary>
    public struct Sent<M>
    {
        public M Message;
        public int? N, A;
        public bool Ack;
    }

    public sealed class Line<M>
    {
        struct Waiting
        {
            public Sent<M> M;
            public double At;
            /// <summary>只发过一遍的才知道“收到”是回哪一遍的</summary>
            public bool Once;
        }

        int sent;
        /// <summary>还没说收到的，按发的先后排着</summary>
        readonly List<Waiting> waiting = new List<Waiting>();
        /// <summary>对方的处理到第几条了；先到的后几条在 early 里等</summary>
        int done;
        readonly Dictionary<int, M> early = new Dictionary<int, M>();
        readonly List<M> ready = new List<M>();
        /// <summary>最近十二次一来一回各几秒。看中间的数：开局加载卡一帧、偶尔堵一下，不会让后面的球都变慢</summary>
        readonly List<double> trips = new List<double>(13), sorted = new List<double>(13);
        double worse = 0.12;
        /// <summary>平常一来一回几秒</summary>
        public double Trip { get; private set; } = 0.1;
        /// <summary>该留多少秒给网络：平常的，再往慢的那头靠一点</summary>
        public double Lag => Min(0.6, (Trip + worse) / 2);
        /// <summary>量到一次来回</summary>
        public void Time(double s)
        {
            trips.Add(Max(0.01, Min(2, s)));
            if (trips.Count > 12) trips.RemoveAt(0);
            sorted.Clear();
            sorted.AddRange(trips);
            sorted.Sort();
            Trip = sorted[(int)Floor((sorted.Count - 1) * 0.5)];
            worse = sorted[(int)Floor((sorted.Count - 1) * 0.8)];
        }
        readonly Action<Sent<M>> send;
        readonly Func<M, bool> must;
        readonly Func<double> now;

        /// <summary>must：这条丢了要不要补；now：几秒</summary>
        public Line(Action<Sent<M>> send, Func<M, bool> must, Func<double> now)
        {
            this.send = send;
            this.must = must;
            this.now = now;
        }

        public void Send(in M m)
        {
            if (!must(m))
            {
                send(new Sent<M> { Message = m, A = sent });
                return;
            }
            var w = new Sent<M> { Message = m, N = ++sent };
            waiting.Add(new Waiting { M = w, At = now(), Once = true });
            send(w);
        }

        /// <summary>隔一会儿叫一次：等了一个来回还没说收到的，再发一遍</summary>
        public void Nudge()
        {
            var patience = Max(0.2, Trip * 1.6 + 0.06);
            for (var i = 0; i < waiting.Count; i++)
            {
                var w = waiting[i];
                if (now() - w.At < patience) continue;
                w.At = now();
                w.Once = false;
                waiting[i] = w;
                send(w.M);
            }
        }

        /// <summary>收到一条，返回现在可以处理的（可能没有，也可能连着几条）。返回的是同一个列表，下次叫就换了内容</summary>
        public List<M> Hear(in Sent<M> m)
        {
            ready.Clear();
            if (m.Ack)
            {
                for (var i = 0; i < waiting.Count; i++)
                {
                    if (waiting[i].M.N != m.N) continue;
                    if (waiting[i].Once) Time(now() - waiting[i].At);
                    waiting.RemoveAt(i);
                    break;
                }
                return ready;
            }
            if (!(m.N is int n))
            {
                if (!(m.A < done)) ready.Add(m.Message);
                return ready;
            }
            send(new Sent<M> { Ack = true, N = n });
            if (n <= done || n > done + 50) return ready;
            early[n] = m.Message;
            while (early.TryGetValue(done + 1, out var next))
            {
                early.Remove(++done);
                ready.Add(next);
            }
            return ready;
        }
    }
}
