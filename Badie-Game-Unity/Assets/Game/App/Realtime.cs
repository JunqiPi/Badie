#if !BADIE_CN
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Net.WebSockets;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace Badie.App
{
    /// <summary>两个人之间的管子。消息是 Json 那一套：Dictionary、List、double、string、bool</summary>
    public interface IPipe
    {
        bool Open { get; }
        void Send(object message);
        /// <summary>每帧叫：收到的都在这里交出来，都在主线程上</summary>
        void Tick();
        /// <summary>刚从后台回来：旧的连接多半已经死了，马上重连</summary>
        void Renew();
        /// <summary>排着的话发完就断</summary>
        void Close();
    }

    /// <summary>
    /// Supabase Realtime 的一个广播频道，和网页的 supabase-js 2.118 说同一种话（协议 2.0.0：别的都是 JSON 数组，广播是二进制）。
    /// 收发在后台线程，不碰 Unity。断了自己重连，重连上了会再叫一次 up，和网页一样
    /// </summary>
    public sealed class Realtime : IPipe
    {
        readonly Uri uri;
        readonly string topic;
        readonly byte[] topicBytes;
        readonly Action<object> hear;
        readonly Action up, down;
        readonly ConcurrentQueue<Action> inbox = new();
        readonly CancellationTokenSource life = new();
        ClientWebSocket now;
        BlockingCollection<ArraySegment<byte>> outbox;
        volatile bool open;
        volatile bool closing;
        int counter;
        string joinRef = "";
        public bool Open => open;

        /// <summary>url：https://….supabase.co；channel：和网页 supabase.channel(…) 里写的一样</summary>
        public Realtime(string url, string key, string channel, Action<object> hear, Action up, Action down)
        {
            uri = new Uri("wss://" + new Uri(url).Host + "/realtime/v1/websocket?apikey=" + Uri.EscapeDataString(key) + "&vsn=2.0.0");
            topic = "realtime:" + channel;
            topicBytes = Encoding.UTF8.GetBytes(topic);
            (this.hear, this.up, this.down) = (hear, up, down);
            Task.Run(Live);
        }

        public void Tick()
        {
            for (var i = 0; i < 200 && inbox.TryDequeue(out var go); i++) go();
        }

        public void Send(object message)
        {
            // 没连着就丢掉：要紧的话 Line 会再发
            if (!open) return;
            Put(Pack(Json.Write(message)));
        }
        void Put(ArraySegment<byte> bytes)
        {
            try { outbox?.TryAdd(bytes); }
            catch (InvalidOperationException) { }
        }

        public void Renew()
        {
            open = false;
            try { now?.Abort(); }
            catch (ObjectDisposedException) { }
        }

        public void Close()
        {
            if (closing) return;
            closing = true;
            // 等“再见”发出去
            life.CancelAfter(400);
        }

        async Task Live()
        {
            var failed = 0;
            while (!life.IsCancellationRequested)
            {
                var joined = false;
                try { joined = await Once().ConfigureAwait(false); }
                catch (Exception) { }
                open = false;
                if (closing) return;
                failed = joined ? 0 : failed + 1;
                // 手机刚换基站时第一次常连不上：连着两次不行才说
                if (failed == 2) inbox.Enqueue(down);
                try { await Task.Delay(failed == 0 ? 60 : Math.Min(4000, 250 << Math.Min(failed, 4)), life.Token).ConfigureAwait(false); }
                catch (OperationCanceledException) { return; }
            }
        }

        /// <summary>连一次，直到断开。返回有没有进过频道</summary>
        async Task<bool> Once()
        {
            using var ws = new ClientWebSocket();
            using var box = new BlockingCollection<ArraySegment<byte>>();
            using var stop = CancellationTokenSource.CreateLinkedTokenSource(life.Token);
            now = ws;
            var joined = false;
            using (var hurry = CancellationTokenSource.CreateLinkedTokenSource(stop.Token))
            {
                hurry.CancelAfter(8000);
                await ws.ConnectAsync(uri, hurry.Token).ConfigureAwait(false);
            }
            outbox = box;
            var send = Task.Factory.StartNew(() => Pump(ws, box, stop.Token), TaskCreationOptions.LongRunning);
            var beat = Beat(ws, stop.Token);
            joinRef = Next();
            Put(Text(joinRef, joinRef, topic, "phx_join", Json.Of(("config", Json.Of(
                ("broadcast", Json.Of(("self", false), ("ack", false))), ("presence", Json.Of(("key", ""), ("enabled", false))), ("postgres_changes", new List<object>()), ("private", false))))));
            var buffer = new byte[16384];
            var whole = new MemoryStream();
            try
            {
                while (ws.State == WebSocketState.Open)
                {
                    whole.SetLength(0);
                    WebSocketReceiveResult got;
                    do
                    {
                        got = await ws.ReceiveAsync(new ArraySegment<byte>(buffer), stop.Token).ConfigureAwait(false);
                        if (got.MessageType == WebSocketMessageType.Close) return joined;
                        whole.Write(buffer, 0, got.Count);
                        if (whole.Length > 1 << 18) return joined;
                    }
                    while (!got.EndOfMessage);
                    heard = Environment.TickCount;
                    var bytes = whole.GetBuffer();
                    var n = (int)whole.Length;
                    if (got.MessageType == WebSocketMessageType.Binary)
                    {
                        if (Unpack(bytes, n) is { } m) inbox.Enqueue(() => hear(m));
                        continue;
                    }
                    if (Json.Read(Encoding.UTF8.GetString(bytes, 0, n)) is not List<object> { Count: 5 } a || a[2] as string != topic) continue;
                    switch (a[3] as string)
                    {
                        case "phx_reply" when a[1] as string == joinRef:
                            if (a[4].Text("status") != "ok") return joined;
                            joined = open = true;
                            inbox.Enqueue(up);
                            break;
                        case "broadcast":
                            if (a[4].At("payload") is { } said) inbox.Enqueue(() => hear(said));
                            break;
                        case "phx_close":
                        case "phx_error":
                            return joined;
                    }
                }
                return joined;
            }
            finally
            {
                open = false;
                outbox = null;
                stop.Cancel();
                box.CompleteAdding();
                try { ws.Abort(); }
                catch (ObjectDisposedException) { }
                try { await Task.WhenAll(send, beat).ConfigureAwait(false); }
                catch (Exception) { }
            }
        }

        /// <summary>一次只能发一条：排着队一条条来</summary>
        static void Pump(ClientWebSocket ws, BlockingCollection<ArraySegment<byte>> box, CancellationToken stop)
        {
            try
            {
                foreach (var b in box.GetConsumingEnumerable(stop))
                    ws.SendAsync(b, b.Array![0] == (byte)'[' ? WebSocketMessageType.Text : WebSocketMessageType.Binary, true, stop).GetAwaiter().GetResult();
            }
            catch (Exception) { }
        }

        int heard;
        /// <summary>每 20 秒报一声；45 秒没听到任何动静就当断了</summary>
        async Task Beat(ClientWebSocket ws, CancellationToken stop)
        {
            heard = Environment.TickCount;
            while (true)
            {
                await Task.Delay(20000, stop).ConfigureAwait(false);
                if (unchecked(Environment.TickCount - heard) > 45000)
                {
                    ws.Abort();
                    return;
                }
                Put(Text(null, Next(), "phoenix", "heartbeat", new Dictionary<string, object>()));
            }
        }
        string Next() => Interlocked.Increment(ref counter).ToString();

        static ArraySegment<byte> Text(string join, string id, string topic, string name, object payload) =>
            new(Encoding.UTF8.GetBytes(Json.Write(new List<object> { join, id, topic, name, payload })));

        /// <summary>发广播：3，join_ref、ref、频道、事件名、附加信息各多长，1 = 内容是 JSON，然后依次接上</summary>
        ArraySegment<byte> Pack(string json)
        {
            byte[] join = Encoding.UTF8.GetBytes(joinRef), id = Encoding.UTF8.GetBytes(Next()), body = Encoding.UTF8.GetBytes(json);
            var all = new byte[7 + join.Length + id.Length + topicBytes.Length + 1 + body.Length];
            (all[0], all[1], all[2], all[3], all[4], all[5], all[6]) = (3, (byte)join.Length, (byte)id.Length, (byte)topicBytes.Length, 1, 0, 1);
            var at = 7;
            foreach (var part in new[] { join, id, topicBytes, new[] { (byte)'m' }, body })
            {
                part.CopyTo(all, at);
                at += part.Length;
            }
            return new ArraySegment<byte>(all);
        }
        /// <summary>收广播：4，频道、事件名、附加信息各多长，内容是不是 JSON，然后依次接上</summary>
        static object Unpack(byte[] b, int n)
        {
            if (n < 5 || b[0] != 4 || b[4] != 1) return null;
            var at = 5 + b[1] + b[2] + b[3];
            return at > n ? null : Json.Read(Encoding.UTF8.GetString(b, at, n - at));
        }
    }

    /// <summary>不上网的管子：同一个 App 里的两头直接传，测试用</summary>
    public sealed class Loop : IPipe
    {
        static readonly Dictionary<string, List<Loop>> rooms = new();
        readonly string name;
        readonly Action<object> hear;
        readonly Queue<object> inbox = new();
        Action up;
        /// <summary>测试用：丢掉几成</summary>
        public static Func<bool> Lose;
        public bool Open => up == null;
        public Loop(string name, Action<object> hear, Action up)
        {
            (this.name, this.hear, this.up) = (name, hear, up);
            if (!rooms.TryGetValue(name, out var all)) rooms[name] = all = new List<Loop>();
            all.Add(this);
        }
        public void Send(object message)
        {
            var text = Json.Write(message);
            foreach (var o in rooms[name]) if (o != this && Lose?.Invoke() != true) o.inbox.Enqueue(Json.Read(text));
        }
        public void Tick()
        {
            var first = up;
            up = null;
            first?.Invoke();
            for (var n = inbox.Count; n > 0; n--) hear(inbox.Dequeue());
        }
        public void Renew() { }
        public void Close() => rooms[name].Remove(this);
    }
}
#endif
