// 把声音接到 Unity 上。真正的活在 Desk（该响什么）和 Mixer（怎么响），这里只管读素材、接声音线程、应付手机上的各种打断

using Badie.Motion;
using Badie.Rules;
using Badie.Scene;
using UnityEngine;

namespace Badie.Sound
{
    [DisallowMultipleComponent]
    public sealed class Sound : MonoBehaviour, ISound
    {
        /// <summary>声音线程一次要多少格：越小越不拖。256 = 5 毫秒，是 Unity 里“延迟最低”那一档</summary>
        const int Buffer = 256;
        const int Rate = 48000;

        volatile Desk desk;
        AudioSource source;
        /// <summary>混音器算完，到耳朵听到，大概几秒</summary>
        double delay;
        bool asleep, away;

#if UNITY_IOS && !UNITY_EDITOR
        [System.Runtime.InteropServices.DllImport("__Internal")] static extern void badieAudioReady(int force);
        [System.Runtime.InteropServices.DllImport("__Internal")] static extern string badieAudioState();
        static void Claim(bool force = true) => badieAudioReady(force ? 1 : 0);
        static string Phone => badieAudioState();
#else
        static void Claim(bool force = true) { }
        static string Phone => "";
#endif

        /// <summary>开局叫一次。会顺手把声音延迟调到最低；场景里没有耳朵（AudioListener）就补一个</summary>
        public static Sound Create(bool muted)
        {
            Claim();
            var want = AudioSettings.GetConfiguration();
            if (want.dspBufferSize != Buffer || want.sampleRate != Rate)
            {
                want.dspBufferSize = Buffer;
                want.sampleRate = Rate;
                AudioSettings.Reset(want);
            }
            var o = new GameObject("sound");
            DontDestroyOnLoad(o);
            // 耳朵要挂在别的物体上：和喇叭在一起，混音会接到耳朵那边去
            if (!FindAnyObjectByType<AudioListener>())
            {
                var ears = new GameObject("ears");
                ears.transform.SetParent(o.transform, false);
                ears.AddComponent<AudioListener>();
            }
            var s = o.AddComponent<Sound>();
            s.Begin(muted);
            return s;
        }

        static Tape Load(string name) => Tape.Read(Resources.Load<TextAsset>("sound/" + name).bytes);

        void Begin(bool muted)
        {
            Measure();
            desk = new Desk(AudioSettings.outputSampleRate, Load("hits"), Load("steps"), Load("hall"), (uint)System.Environment.TickCount, muted, Load("ui"));
            source = gameObject.AddComponent<AudioSource>();
            source.priority = 0;
            source.spatialBlend = 0;
            source.loop = true;
            Open();
            AudioSettings.OnAudioConfigurationChanged += Changed;
            Claim();
        }

        /// <summary>放一段空的，声音线程才会一直来要（OnAudioFilterRead）</summary>
        void Open()
        {
            if (source.clip) Destroy(source.clip);
            source.clip = AudioClip.Create("empty", 4800, 1, AudioSettings.outputSampleRate, false);
            source.Play();
        }

        void Measure()
        {
            AudioSettings.GetDSPBufferSize(out var size, out var count);
            var rate = AudioSettings.outputSampleRate;
            delay = (size * count + Press.Ahead(rate)) / (double)rate;
        }

        /// <summary>插拔耳机、连蓝牙：采样率可能变了，放着的都停了</summary>
        void Changed(bool device)
        {
            Claim();
            Measure();
            if (AudioSettings.outputSampleRate != desk.Mixer.Rate) desk.Tune(AudioSettings.outputSampleRate);
            Open();
        }

        long seen;
        float still, look;
        int again;

        /// <summary>声音自己断了就接回来：混音器坏了换一个；手机一秒半没来要声音，就把声音整个重开，最多试五次</summary>
        void Mind()
        {
            if (desk.Mixer.Broken)
            {
                trouble = desk.Mixer.Trouble;
                Debug.LogWarning("BADIE 声音坏了，换新的：" + trouble);
                desk.Mend();
            }
            // Unity 重开声音时会把通道改回它自己的
            if ((look += Time.unscaledDeltaTime) > 2)
            {
                look = 0;
                Claim(false);
            }
            var done = desk.Mixer.Done;
            if (done != seen || away || asleep)
            {
                (seen, still) = (done, 0);
                return;
            }
            still += Time.unscaledDeltaTime;
            if (still < 1.5f || again >= 5) return;
            (still, again) = (0, again + 1);
            Claim();
            // 重开完会叫到 Changed，那里接着放
            if (!AudioSettings.Reset(AudioSettings.GetConfiguration())) Open();
        }

        string trouble;
        readonly float[] heard = new float[1024];

        /// <summary>给人看的一行：手机的通道、多少赫兹、算了几秒、耳朵那边多响、重开过几次、出过什么错</summary>
        public string Health
        {
            get
            {
                AudioListener.GetOutputData(heard, 0);
                var peak = 0f;
                foreach (var x in heard) peak = Mathf.Max(peak, Mathf.Abs(x));
                AudioSettings.GetDSPBufferSize(out var size, out var count);
                return System.FormattableString.Invariant($"{Phone} | {AudioSettings.outputSampleRate}/{size}x{count} {desk.Mixer.Done / (double)desk.Mixer.Rate:0.0}s {peak:0.000} | {(source.isPlaying ? "on" : "off")} {AudioListener.volume:0.0}{(AudioListener.pause ? " pause" : "")} {again} {trouble ?? desk.Mixer.Trouble} {shelf.Trouble}");
            }
        }

        void OnDestroy()
        {
            AudioSettings.OnAudioConfigurationChanged -= Changed;
            if (source && source.clip) Destroy(source.clip);
        }

        void Update()
        {
            desk.Pump();
            Mind();
            // 来过电话以后，系统会把它停掉
            if (!source.isPlaying && !away) source.Play();
        }

        void OnApplicationPause(bool paused)
        {
            away = paused;
            if (!paused) Claim();
            Rest();
        }

        void Rest()
        {
            if (desk != null) desk.Mixer.Paused = asleep || away;
        }

        /// <summary>在声音线程里</summary>
        void OnAudioFilterRead(float[] data, int channels) => desk?.Mixer.Render(data, channels);

        public void Suspend()
        {
            asleep = true;
            Rest();
        }

        public void Resume()
        {
            asleep = false;
            Rest();
        }

        public void Mute(bool on) => desk.Mute(on);

        public void Windup(Stroke stroke, float wait, in Vec p, bool mine) => desk.Windup(stroke, wait, p, mine);
        public void Windup(Stroke stroke, float wait, in Vec p, bool mine, float quality) => desk.Windup(stroke, wait, p, mine, quality);
        public void Hit(in GameEvent e, bool clean = false) => desk.Hit(e.Shot.Stroke, e.P, e.Side == 1, e.Kmh, clean ? 1 : e.Quality);
        public void Whoosh() => desk.Whoosh();
        public void Net(bool tape, in Vec p) => desk.Net(tape, p);
        public void Bounce(in Vec p, float speed) => desk.Bounce(p, speed);
        public void Step(in Footstep s, bool mine, bool beside) => desk.Step(s.Weight, s.Brake, s.At, mine, beside);
        public void Breath(float tired) => desk.Breath(tired);
        public void Crowd(float amount, bool mine) => desk.Crowd(amount, mine);
        public void Dip(float seconds) => desk.Dip(seconds);
        public void Score(string id, float beat) => desk.Score(id, beat);
        public void Dance(string id, float beat, float loud) => desk.Dance(id, beat, loud);
        public void Hush() => desk.Hush();
        public float? Beat => (float?)desk?.Beat(delay);
        public void Play(Sfx what, float loud = 1, float pitch = 1) => desk.Play(what, loud, pitch);

        readonly Shelf shelf = new Shelf();
        Track track;
        public void Music(Track what, float fade = 1.2f)
        {
            if (what == track) return;
            track = what;
            StopAllCoroutines();
            StartCoroutine(shelf.Fetch(what, (song, loud) => desk.Music(song, loud, fade)));
        }
        public void Coins() => desk.Coins();
        public void Strings(double mine, double foe) => desk.Strings(mine, foe);
        public void Pluck(double pitch, double length, float strength = 1) => desk.Pluck(pitch, length, strength);
        public void Zip(double pitch, double length) => desk.Zip(pitch, length);
        public void Chime(int streak) => desk.Chime(streak);
        public void Tick(bool high = false) => desk.Tick(high);
    }
}
