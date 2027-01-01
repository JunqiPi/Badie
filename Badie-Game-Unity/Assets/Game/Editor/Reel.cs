// 录像：游戏自己跑出来的画面和声音，一步不差地存成视频（商店的预览视频、给人看的片段）。
// 一步 1/60 秒，画面隔一步取一张（30 张/秒，商店最多就收这么多），声音按同样的步子离线算，快慢和电脑卡不卡没关系。
// 画面直接喂给 ffmpeg 存成 <名字>.mp4，声音存成 <名字>.f32（48000，双声道），再合到一起

using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using Badie.Motion;
using Badie.Rules;
using Badie.Scene;
using Badie.Sound;
using UnityEngine;

namespace Badie.Editor
{
    /// <summary>和 Sound 一样的活，只是不接声音线程：一步算一段</summary>
    sealed class Taped : ISound
    {
        static Tape Load(string name) => Tape.Read(Resources.Load<TextAsset>("sound/" + name).bytes);
        public readonly Desk Desk = new(48000, Load("hits"), Load("steps"), Load("hall"), 7, false, Load("ui"));
        public Taped() => Desk.Mixer.Offline = true;

        public void Suspend() => Desk.Mixer.Paused = true;
        public void Resume() => Desk.Mixer.Paused = false;
        public void Mute(bool on) => Desk.Mute(on);
        public void Windup(Stroke stroke, float wait, in Vec p, bool mine) => Desk.Windup(stroke, wait, p, mine);
        public void Windup(Stroke stroke, float wait, in Vec p, bool mine, float quality) => Desk.Windup(stroke, wait, p, mine, quality);
        public void Hit(in GameEvent e, bool clean = false) => Desk.Hit(e.Shot.Stroke, e.P, e.Side == 1, e.Kmh, clean ? 1 : e.Quality);
        public void Whoosh() => Desk.Whoosh();
        public void Net(bool tape, in Vec p) => Desk.Net(tape, p);
        public void Bounce(in Vec p, float speed) => Desk.Bounce(p, speed);
        public void Step(in Footstep s, bool mine, bool beside) => Desk.Step(s.Weight, s.Brake, s.At, mine, beside);
        public void Breath(float tired) => Desk.Breath(tired);
        public void Crowd(float amount, bool mine) => Desk.Crowd(amount, mine);
        public void Dip(float seconds) => Desk.Dip(seconds);
        public void Score(string id, float beat) => Desk.Score(id, beat);
        public void Dance(string id, float beat, float loud) => Desk.Dance(id, beat, loud);
        public void Hush() => Desk.Hush();
        public float? Beat => (float?)Desk.Beat(0);
        public void Play(Sfx what, float loud = 1, float pitch = 1)
        {
            // 对着画面查声画：第几秒响了什么
            UnityEngine.Debug.Log($"BADIE 响 {Desk.Mixer.Now / 48000:0.000} {what} {loud:0.00}");
            Desk.Play(what, loud, pitch);
        }
        readonly Shelf shelf = new();
        Track track;
        public void Music(Track what, float fade = 1.2f)
        {
            if (what == track) return;
            track = what;
            UnityEngine.Debug.Log($"BADIE 音乐 {Desk.Mixer.Now / 48000:0.000} {what}");
            fetching = shelf.Fetch(what, (song, loud) => Desk.Music(song, loud, fade));
        }
        System.Collections.IEnumerator fetching;
        /// <summary>曲子要空出主线程才读得进来：每一步看一眼</summary>
        public void Step()
        {
            if (fetching != null && !fetching.MoveNext()) fetching = null;
            Desk.Pump();
        }
        public void Coins() => Desk.Coins();
        public void Strings(double mine, double foe) => Desk.Strings(mine, foe);
        public void Pluck(double pitch, double length, float strength = 1) => Desk.Pluck(pitch, length, strength);
        public void Zip(double pitch, double length) => Desk.Zip(pitch, length);
        public void Chime(int streak) => Desk.Chime(streak);
        public void Tick(bool high = false) => Desk.Tick(high);
    }

    sealed class Reel
    {
        readonly Taped sound;
        readonly float[] ears = new float[48000 / 60 * 2];
        readonly float[] to = new float[256];
        readonly byte[] back = new byte[4097];
        Texture2D under, over;
        Process film;
        FileStream tape;
        int step;

        public Reel()
        {
            App.App.One.Stage.Sound = sound = new Taped();
            for (var i = 0; i < 256; i++) to[i] = Mathf.GammaToLinearSpace(i / 255f);
            for (var i = 0; i < back.Length; i++) back[i] = (byte)Mathf.RoundToInt(255 * Mathf.LinearToGammaSpace(i / 4096f));
        }

        public void Start(string path, string ffmpeg)
        {
            Stop();
            var (w, h) = (App.App.Paper.width, App.App.Paper.height);
            film = Process.Start(new ProcessStartInfo(ffmpeg, $"-y -loglevel error -f rawvideo -pix_fmt rgba -s {w}x{h} -r {Rate} -i - -vf vflip -c:v libx264 -crf 12 -preset veryfast -pix_fmt yuv420p \"{path}.mp4\"")
                { UseShellExecute = false, RedirectStandardInput = true, CreateNoWindow = true });
            tape = File.Create(path + ".f32");
            step = 0;
        }

        /// <summary>录到第几秒了；没在录是负的</summary>
        public double At => film == null ? -1 : step / 60.0;

        /// <summary>录成每秒几帧：30 或 60（-fps 60）。看动作顺不顺要用 60</summary>
        public static int Rate = 30;

        /// <summary>每一步叫一次，录不录都要叫：声音得一直往前走</summary>
        public void Step()
        {
            sound.Step();
            sound.Desk.Mixer.Render(ears, 2);
            if (film == null) return;
            tape.Write(MemoryMarshal.AsBytes(ears.AsSpan()));
            if (step++ % (60 / Rate) != 0) return;
            var (p, q) = (Read(App.App.Paper, ref under), Read(App.App.Film, ref over));
            // 界面那张是乘过透明度的；两张在线性空间里叠，和手机上一样
            var w = App.App.Paper.width;
            Parallel.For(0, App.App.Paper.height, y =>
            {
                for (int i = y * w, end = i + w; i < end; i++)
                {
                    var u = q[i];
                    if (u.a == 0) continue;
                    var keep = 1 - u.a / 255f;
                    byte Mix(byte a, byte b) => back[Math.Min(4096, (int)((to[a] * keep + to[b]) * 4096 + 0.5f))];
                    p[i] = new Color32(Mix(p[i].r, u.r), Mix(p[i].g, u.g), Mix(p[i].b, u.b), 255);
                }
            });
            film.StandardInput.BaseStream.Write(MemoryMarshal.AsBytes(p.AsSpan()));
        }

        public void Stop()
        {
            if (film == null) return;
            film.StandardInput.Close();
            film.WaitForExit();
            tape.Dispose();
            film = null;
        }

        static Color32[] Read(RenderTexture r, ref Texture2D t)
        {
            t ??= new Texture2D(r.width, r.height, TextureFormat.RGBA32, false);
            RenderTexture.active = r;
            t.ReadPixels(new Rect(0, 0, r.width, r.height), 0, 0);
            RenderTexture.active = null;
            return t.GetPixels32();
        }
    }
}
