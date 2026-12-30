// 调音台：比赛里发生的每件事该响什么。数字全照网页版（web/src/game/audio.ts），跑在主线程，只往混音器的队列里放话

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Threading;
using System.Threading.Tasks;
using Badie.Rules;
using Badie.Scene;

namespace Badie.Sound
{
    public sealed class Desk
    {
        /// <summary>击球整体多响：比最响的脚步高十几分贝</summary>
        const float Level = 1.3f;

        public Mixer Mixer { get; private set; }
        readonly Tape hits, steps, echo, ui;
        /// <summary>按手机的采样率换好的 ui</summary>
        Tape cues;
        readonly uint seed;
        int rate;
        /// <summary>挑哪一声、噪声从哪放起</summary>
        public Dice Dice;
        bool muted;

        /// <summary>素材要 48000 的；rate 是手机实际在用的采样率</summary>
        public Desk(int rate, Tape hits, Tape steps, Tape echo, uint seed, bool muted, Tape ui = null)
        {
            (this.hits, this.steps, this.echo, this.ui, this.seed, this.muted) = (hits, steps, echo, ui, seed, muted);
            Tune(rate);
            Dice = new Dice(seed * 31 + 7);
        }

        /// <summary>插上耳机、连上蓝牙，采样率变了：换一个混音器，正放着的曲子接着放</summary>
        public void Tune(int rate)
        {
            this.rate = rate;
            var next = new Mixer(rate, hits, steps, echo, seed) { Paused = Mixer?.Paused ?? false };
            next.Begin(muted ? 0 : Mixer.Full);
            Mixer = next;
            cues = ui?.At(rate);
            ready = default;
            for (var i = 0; i < claps.Length; i++) claps[i] = new Claps();
            if (song != null) Start(song);
            else if (tune != null) Mixer.Post(new Order { Job = Job.Track, Song = tune, A = tuneLoud, B = 0.3f });
        }

        public void Mute(bool on)
        {
            muted = on;
            Mixer.Post(new Order { Job = Job.Master, A = on ? 0 : Mixer.Full, B = 0.03f });
        }

        /// <summary>从哪边来、离多远 → 左右各多响、往回声里送多少</summary>
        static void Place(ref Cue c, double x, bool own, float wet, float loud)
        {
            var side = (Math.Max(-0.75, Math.Min(0.75, x / 5)) + 1) / 2 * Math.PI / 2;
            c.Left = (float)Math.Cos(side) * loud;
            c.Right = (float)Math.Sin(side) * loud;
            c.Send = wet * (own ? 0.95f : 1.4f);
        }

        void Play(in Cue c) => Mixer.Post(new Order { Job = Job.Voice, Cue = c });

        /// <summary>一小截噪声，滤一下。to 是放完时滤波滑到哪</summary>
        void Burst(Cue c, double wait, Pass pass, float from, float to, float q, float peak, float attack, float decay, float length = 0)
        {
            if (length == 0) length = decay * 6;
            c.At = -1;
            c.Wait = wait;
            c.Source = Source.Noise;
            c.From = (float)(Dice.Next() * 1.6);
            c.Long = length + 0.05f;
            (c.Pass, c.C0, c.C1, c.Q) = (pass, from, to, q);
            // 网页版的滑动从“说要放”的那一刻就开始，不是从响的那一刻
            c.Sweep = length;
            c.Early = (float)wait;
            c.Env = new Env { Curve = true, Floor = 0.0001f, Peak = peak, Attack = attack, Fall = decay };
            Play(c);
        }

        void Tone(Cue c, double wait, float from, float to, float peak, float decay, Source shape = Source.Sine)
        {
            c.At = -1;
            c.Wait = wait;
            c.Source = shape;
            (c.F0, c.F1, c.Slide) = (from, to, from == to ? 0 : decay * 2.4f);
            c.Long = decay * 7 + 0.02f;
            c.Env = new Env { Curve = true, Floor = 0.0001f, Peak = peak, Attack = 0.0015f, Hold = 0.0005f, Fall = decay };
            Play(c);
        }

        // ———— 击球

        readonly int[] last = { -1, -1, -1, -1, -1, -1, -1, -1 };
        int Pick(Clip kind)
        {
            var n = Clips.Hits[(int)kind].Length;
            var i = (int)(Dice.Next() * n);
            // 不连着放同一声
            if (i == last[(int)kind]) i = (i + 1) % n;
            return last[(int)kind] = i;
        }

        /// <summary>已经起了风声的那一拍。Tag 不是 0 的，碰球那一下也排好了，到第 Hit 格自己响</summary>
        struct Ready
        {
            public bool On, Mine;
            public Clip Kind;
            public int I, Tag;
            public double Hit;
            public float Loud, Send;
        }
        Ready ready;
        int tags;

        /// <summary>要挥了：wait 秒以后碰到球。先放这一声前面的风声，正好在碰球时接上</summary>
        public void Windup(Stroke stroke, float wait, in Vec p, bool mine) => Wind(stroke, wait, p, mine, 0);

        /// <summary>
        /// 连碰球那一下也一起排好：到点自己响，准到采样点，风声和碰球中间没有缝。quality 是这一拍打得多准（已经知道了）。
        /// 限幅器要晚 6 毫秒才出声，这里也提前补上。真碰到时 Hit 只来改响度；中间定格了（Dip）就取消，改回等 Hit
        /// </summary>
        public void Windup(Stroke stroke, float wait, in Vec p, bool mine, float quality)
        {
            var early = Press.Ahead(rate);
            Wind(stroke, wait, p, mine, wait * rate < early ? 0 : early);
            if (muted || wait * rate < early) return;
            // 球速还不知道，先按中等的算
            var c = Contact(ready.Kind, ready.I, p, mine, Middling, quality);
            c.At = ready.Hit;
            c.Tag = ready.Tag = ++tags;
            (ready.Loud, ready.Send) = (Loud(ready.Kind, mine, Middling), c.Send);
            Play(c);
        }

        const double Middling = 260;

        /// <summary>early：碰球那一下提前几格</summary>
        void Wind(Stroke stroke, float wait, in Vec p, bool mine, int early)
        {
            if (muted) return;
            Drop();
            var kind = Clips.Of(stroke);
            // 凑到整格：不在两格之间取平均，高音一点不丢
            ready = new Ready { On = true, Mine = mine, Kind = kind, I = Pick(kind), Hit = Math.Round(Mixer.Now + wait * rate) - early };
            var (from, hit, _) = Clips.Hits[(int)kind][ready.I];
            var n = Math.Round(Math.Min(hit - from, wait - early / (double)rate) * rate);
            if (n < 0.015 * rate) return;
            var c = new Cue
            {
                At = ready.Hit - n, Long = (float)(n / rate), Source = Source.Hits, From = (float)((Math.Round(hit * rate) - n) / rate), Hold = true,
                Env = new Env { Floor = 0.0001f, Peak = Level * (mine ? 1 : 0.9f), Attack = 0.012f, Hold = 1e6f },
            };
            Place(ref c, p.X, mine, 1, 1);
            Play(c);
        }

        static bool Heavy(Clip kind) => kind == Clip.Smash || kind == Clip.Kill;

        /// <summary>几组声音之间谁响谁轻，片子里已经定好了；这里只有杀球按球速再推一点</summary>
        static float Loud(Clip kind, bool mine, double kmh) => Level * (Heavy(kind) ? 0.9f + 0.2f * (float)Math.Min(1, Math.Max(0, (kmh - 40) / 420)) : 1) * (mine ? 1 : 0.9f);

        float ours = 1, theirs = 1;
        /// <summary>两边的线多紧、多细：越紧击球声越脆一点，越松越闷一点。差得不大，还是片子里那几组声音</summary>
        public void Strings(double mine, double foe)
        {
            static float Near(double pitch) => 1 + (float)Math.Max(-0.07, Math.Min(0.07, (pitch - 1) * 0.5));
            (ours, theirs) = (Near(mine), Near(foe));
        }

        Cue Contact(Clip kind, int i, in Vec p, bool mine, double kmh, double quality)
        {
            var (_, hit, end) = Clips.Hits[(int)kind][i];
            var c = new Cue { At = -1, Source = Source.Hits, From = (float)hit, Long = (float)(end - hit), Speed = mine ? ours : theirs, Env = Env.Flat(1) };
            Place(ref c, p.X, mine, Heavy(kind) ? quality > 0.9 ? 1.8f : 1.35f : 1, Loud(kind, mine, kmh));
            // 没打在甜区：高的那一层少了，声音发闷
            if (quality < 0.5) (c.Pass, c.C0, c.Q) = (Pass.Low, (float)(2400 + 4000 * quality), 0.5f);
            return c;
        }

        public void Hit(Stroke stroke, in Vec p, bool mine, double kmh, double quality)
        {
            if (muted) return;
            var kind = Clips.Of(stroke);
            var r = ready;
            ready = default;
            var same = r.On && r.Mine == mine;
            if (same && r.Tag != 0)
            {
                // 已经响了（或者下一眨眼就响）：按真的球速改一下响度，不再响第二声
                var late = (Mixer.Now - r.Hit) / rate;
                if (late > -0.004 && late < 0.3)
                {
                    var c = Contact(r.Kind, r.I, p, mine, kmh, quality);
                    Mixer.Post(new Order { Job = Job.Firm, Cue = new Cue { Tag = r.Tag }, A = Loud(r.Kind, mine, kmh) / r.Loud, B = c.Send / r.Send });
                    return;
                }
                Mixer.Post(new Order { Job = Job.Drop, Cue = new Cue { Tag = r.Tag } });
            }
            Play(Contact(kind, same && r.Kind == kind ? r.I : Pick(kind), p, mine, kmh, quality));
        }

        /// <summary>排好了还没响的那一下不要了；风声照放，等 Hit 来</summary>
        void Drop()
        {
            if (ready.Tag == 0 || Mixer.Now > ready.Hit) return;
            Mixer.Post(new Order { Job = Job.Drop, Cue = new Cue { Tag = ready.Tag } });
            ready.Tag = 0;
        }

        /// <summary>挥空了：只有风声</summary>
        public void Whoosh()
        {
            if (muted) return;
            var c = new Cue();
            Place(ref c, 0.6, true, 0.1f, 0.2f);
            Burst(c, 0, Pass.Band, 900, 420, 1.4f, 0.9f, 0.05f, 0.05f, 0.24f);
        }

        // ———— 网、地、脚

        public void Net(bool tape, in Vec p)
        {
            if (muted) return;
            var c = new Cue();
            Place(ref c, p.X, false, 0.4f, tape ? 0.42f : 0.36f);
            if (tape) Tone(c, 0, 340, 260, 0.7f, 0.03f, Source.Triangle);
            Burst(c, 0, Pass.Band, tape ? 1500 : 900, 500, 1.2f, 0.8f, 0.003f, 0.045f);
        }

        public void Bounce(in Vec p, float speed)
        {
            if (muted) return;
            var c = new Cue();
            Place(ref c, p.X, false, 0.5f, 0.12f + Math.Min(0.5f, speed * 0.02f));
            Tone(c, 0, 210, 96, 0.9f, 0.03f);
            Burst(c, 0, Pass.Band, 1900, 1100, 1.2f, 0.5f, 0.0012f, 0.012f);
            Burst(c, 0.11, Pass.Band, 1500, 900, 1.2f, 0.16f, 0.0015f, 0.012f);
        }

        /// <summary>最近放过的九声，转着圈记</summary>
        readonly int[] recent = { -1, -1, -1, -1, -1, -1, -1, -1, -1 };
        int turn;

        /// <summary>落脚。mine 是我这边的人；beside 是旁边正好有一下击球：脚步要让开，不然听着像打了两下</summary>
        public void Step(double weight, double brake, in Vec at, bool mine, bool beside)
        {
            if (muted) return;
            var kind = brake > 0.35 ? Foot.Grip : weight > 0.52 ? Foot.Firm : Foot.Soft;
            var list = Clips.Steps[(int)kind];
            var i = (int)(Dice.Next() * list.Length);
            // 最近放过的几声不再放
            for (var k = 0; k < list.Length && Array.IndexOf(recent, (int)kind * 100 + i) >= 0; k++) i = (i + 1) % list.Length;
            recent[turn] = (int)kind * 100 + i;
            turn = (turn + 1) % recent.Length;
            // 片子里定好的响度（分贝）：轻重差十来分贝，对面的轻一点，最响也比击球低很多
            var loud = Math.Min(-32.5, -38 + 11 * (weight - 0.45) - (mine ? 0 : 3)) - (beside ? 9 : 0);
            // 走路是软的；对面隔着网，高的那层听不太清
            var top = weight < 0.36 ? 3000 : mine ? 0 : 6500;
            var c = new Cue { At = -1, Source = Source.Steps, From = (float)list[i].From, Long = (float)(list[i].End - list[i].From), Env = Env.Flat(1), Pass = top > 0 ? Pass.Low : Pass.None, C0 = top, Q = 0.7f };
            Place(ref c, at.X, mine, 0.38f, Level * (float)Math.Pow(10, (loud + 20) / 20));
            Play(c);
        }

        double phase;
        long breathed;

        /// <summary>每一帧叫一次。网页版按每秒 60 帧算的，这里按钟走，120 帧的手机不会喘得快一倍</summary>
        public void Breath(float tired)
        {
            var now = Stopwatch.GetTimestamp();
            Breath(tired, Math.Min(0.1, (now - breathed) / (double)Stopwatch.Frequency));
            breathed = now;
        }

        public void Breath(float tired, double dt)
        {
            phase += (0.055 + tired * 0.05) * dt * 60;
            var amount = Math.Max(0, tired - 0.35) * 0.05 * Math.Max(0, Math.Sin(phase));
            Mixer.Post(new Order { Job = Job.Air, A = muted ? 0 : (float)amount, B = Math.Sin(phase * 0.5) > 0 ? 900 : 1500 });
        }

        // ———— 观众

        static readonly (float Hz, float Q, float Loud)[] Voices = { (480, 2.4f, 0.2f), (860, 3, 0.15f), (2300, 2, 0.05f) };
        readonly Claps[] claps = { new Claps(), new Claps(), new Claps() };
        static readonly (uint, uint) Past = Dice.Jump(Mixer.Clap);

        /// <summary>得分后观众的反应：先“哦”一声，再鼓掌，两三秒就停</summary>
        public void Crowd(float amount, bool mine)
        {
            if (muted || amount < 0.05f) return;
            var loud = Math.Min(1, amount) * (mine ? 1 : 0.6f);
            // 人声：三段共振峰的噪声。网页版头 0.12 秒没压住，会“呲”一下，这里从该响的时候才开始
            foreach (var (hz, q, g) in Voices) Play(new Cue
            {
                At = -1, Wait = 0.12, Source = Source.Noise, Loop = true, From = (float)((Dice.Next() * 2 + 0.12) % 2), Long = 3,
                Pass = Pass.Band, C0 = hz * 0.88f, C1 = hz * 1.12f, Sweep = 0.35f, Early = 0.12f, Even = true, Q = q,
                Env = new Env { Curve = true, Floor = 0.0001f, Peak = g, Attack = 0.22f, Hold = 0.28f, Fall = 0.42f }, Left = loud, Right = loud, Send = 1,
            });
            // 掌声：很多下散开的拍手
            var c = Array.Find(claps, q => !q.Busy);
            if (c == null) return;
            c.Busy = true;
            c.Count = Math.Min(Claps.Most, (int)(40 + 170 * amount));
            c.Long = (int)(rate * 2.4);
            for (var side = 0; side < 2; side++) for (var i = 0; i < c.Count; i++)
            {
                var at = (int)((0.15 + 2 * Math.Pow(Dice.Next(), 1.5)) * rate);
                c.At[side][i] = at;
                c.Loud[side][i] = (float)((0.3 + Dice.Next() * 0.7) * (1 - at / (double)c.Long));
                c.Bright[side][i] = (float)(0.25 + Dice.Next() * 0.3);
                c.Seed[side][i] = Dice.State;
                Dice.Skip(Past);
            }
            Mixer.Post(new Order { Job = Job.Claps, Claps = c, A = loud });
        }

        // ———— 庆祝的曲子

        readonly Dictionary<string, Task<Song>> songs = new Dictionary<string, Task<Song>>();
        Task<Song> wanted;
        Song song;
        string id;
        float loudness;

        /// <summary>提前在后台合成好，每拍 beat 秒。快打完时先叫一声，赢了马上就能放</summary>
        public Task<Song> Score(string id, double beat)
        {
            if (!songs.TryGetValue(id, out var made)) songs[id] = made = Task.Run(() => Tunes.Compose(id, beat, hits, steps, echo));
            return made;
        }

        /// <summary>放起来，一直循环。再放同一首不会从头来</summary>
        public void Dance(string id, double beat, float loud)
        {
            if (this.id == id) return;
            Hush(0.12f);
            this.id = id;
            loudness = loud;
            wanted = Score(id, beat);
            Pump();
        }

        /// <summary>每帧看一眼：曲子合成好了没有，好了就放</summary>
        public void Pump()
        {
            if (wanted == null || !wanted.IsCompleted) return;
            var made = wanted;
            wanted = null;
            if (made.IsFaulted)
            {
                songs.Remove(id);
                id = null;
                return;
            }
            Start(song = made.Result);
        }

        void Start(Song s)
        {
            // 庆祝的曲子一响，背景音乐就停
            Mixer.Post(new Order { Job = Job.Track, B = 0.15f });
            Volatile.Write(ref s.From, -1);
            Mixer.Post(new Order { Job = Job.Play, Song = s, A = loudness });
        }

        public void Hush(float fade = 0.35f)
        {
            id = null;
            wanted = null;
            if (song == null) return;
            song = null;
            Mixer.Post(new Order { Job = Job.Hush, A = fade });
            if (tune != null) Mixer.Post(new Order { Job = Job.Track, Song = tune, A = tuneLoud, B = 0.8f });
        }

        // ———— 背景音乐

        Song tune;
        float tuneLoud;
        /// <summary>混音器坏过了：换新的，背景音乐和庆祝的曲子都不带过去，免得又坏一次</summary>
        public void Mend()
        {
            (tune, song, id, wanted) = (null, null, null, null);
            Tune(rate);
        }

        /// <summary>换一首，空的 = 停。正放着庆祝的曲子就先记下，等它完了再响</summary>
        public void Music(Song s, float loud, float fade)
        {
            if (tune == s && tuneLoud == loud) return;
            (tune, tuneLoud) = (s, loud);
            if (song == null) Mixer.Post(new Order { Job = Job.Track, Song = s, A = loud, B = Math.Max(0.05f, fade) });
        }

        // ———— 界面、转场、大时刻

        /// <summary>按名字排好的音效表。Cues.All 是照素材带子的先后排的，和 Sfx 的先后不一样，不能直接拿编号去取</summary>
        public static readonly (Sfx What, float Loud, (float From, float Long)[] Cuts)[] Named = Array.ConvertAll((Sfx[])Enum.GetValues(typeof(Sfx)), k => Array.Find(Cues.All, c => c.What == k));
        readonly int[] took = new int[Named.Length];
        readonly double[] rang = new double[Named.Length];
        public void Play(Sfx what, float loud, float pitch)
        {
            if (muted || cues == null) return;
            var k = (int)what;
            var (_, level, cuts) = Named[k];
            // 同一声 0.045 秒里只响一次
            var now = Mixer.Now;
            if (rang[k] > 0 && now >= rang[k] && now - rang[k] < rate * 0.045) return;
            rang[k] = Math.Max(1, now);
            var i = cuts.Length == 1 ? 0 : (took[k] + 1 + (int)(Dice.Next() * (cuts.Length - 1))) % cuts.Length;
            took[k] = i;
            // 小声音每次高低差一点；带调子的大声音不许变，不然和曲子打架
            var sung = level > 0.1f;
            var speed = pitch * (sung ? 1 : 1 + ((float)Dice.Next() - 0.5f) * 0.07f);
            var l = level * loud;
            Play(new Cue { At = -1, Source = Source.Own, Tape = cues, From = cuts[i].From, Long = cuts[i].Long, Speed = speed, Env = Env.Flat(1), Left = l, Right = l });
            if (level * loud > 0.2f) Mixer.Post(new Order { Job = Job.Under, A = 0.3f, B = Math.Min(2.4f, cuts[i].Long * 0.7f) });
        }

        /// <summary>音乐放到第几拍（0–16，耳朵听到的那一刻）；没在放 = null。delay：混音器算完到耳朵听到要几秒</summary>
        public double? Beat(double delay)
        {
            if (song == null || Mixer.Paused) return null;
            var from = Volatile.Read(ref song.From);
            if (from < 0) return null;
            var beat = ((Mixer.Now - from) / rate - delay) / song.Beat % 16;
            return beat < 0 ? beat + 16 : beat;
        }

        /// <summary>特写定格的那一下全场收声，再放开：后面那一拍才显得响</summary>
        public void Dip(float seconds)
        {
            if (muted || seconds <= 0) return;
            Drop();
            Mixer.Post(new Order { Job = Job.Dip, A = seconds });
        }

        // ———— 界面

        static readonly (float Hz, float Decay)[] Rise = { (1047, 0.07f), (1319, 0.07f), (1568, 0.22f) };

        /// <summary>点数到了、换到东西了：三声往上走的轻响</summary>
        public void Coins()
        {
            if (muted) return;
            for (var i = 0; i < 3; i++) Tone(new Cue { Left = 0.14f, Right = 0.14f }, i * 0.075, Rise[i].Hz, Rise[i].Hz, 0.55f, Rise[i].Decay, Source.Triangle);
        }

        /// <summary>五声音阶往上走，连进十个以后不再升</summary>
        static readonly int[] Scale = { 0, 2, 4, 7, 9, 12, 14, 16, 19, 21 };
        public void Chime(int streak)
        {
            if (muted) return;
            var hz = 659 * (float)Math.Pow(2, Scale[Math.Min(9, Math.Max(0, streak - 1))] / 12.0);
            Tone(new Cue { Left = 0.13f, Right = 0.13f }, 0, hz, hz, 0.6f, 0.16f, Source.Triangle);
            Tone(new Cue { Left = 0.13f, Right = 0.13f }, 0.07, hz * 1.5f, hz * 1.5f, 0.4f, 0.2f, Source.Triangle);
        }

        /// <summary>弹一下拍线：噪声灌进一条很短的回环，绕一圈磨掉一点高音，真的弦就是这么衰减的。length 越短音越高，pitch 看磅数和粗细</summary>
        public void Pluck(double pitch, double length, float strength = 1)
        {
            if (muted) return;
            var size = Math.Max(8, (int)Math.Round(rate / (980 * pitch / Math.Pow(Math.Max(0.42, length), 0.55))));
            var d = new float[(int)(rate * 0.5)];
            for (var i = 0; i < size; i++) d[i] = (float)((Dice.Next() * 2 - 1) * Math.Sin(Math.PI * i / size));
            for (var i = size; i < d.Length; i++) d[i] = 0.5f * (d[i - size] + d[i - size + 1]) * 0.988f;
            Play(new Cue { At = -1, Source = Source.Own, Tape = new Tape(rate, d), Long = 0.5f, Env = Env.Flat(1), Left = 0.5f * strength, Right = 0.5f * strength });
        }

        /// <summary>拉一根线：电机一小段往上走的声音，夹子“嗒”一下</summary>
        public void Zip(double pitch, double length)
        {
            if (muted) return;
            Burst(new Cue { Left = 0.2f, Right = 0.2f }, 0, Pass.Band, 3200, 2600, 3, 0.9f, 0.001f, 0.006f);
            Pluck(pitch, length, 0.62f);
        }

        /// <summary>界面的小声音：写分、按钮</summary>
        public void Tick(bool high)
        {
            if (muted) return;
            var hz = high ? 1320 : 880;
            Tone(new Cue { Left = 0.16f, Right = 0.16f }, 0, hz, hz, 0.6f, 0.03f, Source.Triangle);
        }
    }
}
