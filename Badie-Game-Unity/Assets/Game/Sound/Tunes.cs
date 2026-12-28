// 庆祝用的四首小曲子：都是自己写的，手机上现场合成，不用下载。曲谱从网页版（web/src/game/tunes.ts）原样搬来。
// 鼓点里有我们自己的声音：杀球当军鼓，网前轻碰当踩镲，鞋底急停的“吱”在小节末尾冒一下。
// 每首四小节一句：前三小节反复同一个小动机，第四小节来一下大的，和舞的编排一样。

using System;
using System.Collections.Generic;

namespace Badie.Sound
{
    /// <summary>主旋律用什么声音：木琴、踮着脚走路的拨弦、低吼、口哨</summary>
    enum Lead { Mallet, Sneak, Growl, Whistle }

    /// <summary>一小节十六格，用空格隔开：音名 = 响，- = 拉住，. = 停；鼓的 x = 重，o = 轻</summary>
    sealed class Tune
    {
        public Lead Voice;
        /// <summary>拍子后半格拖后多少（摇摆）</summary>
        public double Swing;
        public string[] Lead, Bass, Chords, Kick, Snare, Hat, Squeak;
        /// <summary>和弦在第几格</summary>
        public int[] Stabs;
        /// <summary>铜管齐奏、镲：小节、格、和弦</summary>
        public (int Bar, int Cell, string Chord)[] Brass = Array.Empty<(int, int, string)>();
        public (int Bar, int Cell)[] Crash = Array.Empty<(int, int)>();
    }

    public static class Tunes
    {
        static string[] Four(string a, string b = null) => new[] { a, a, a, b ?? a };

        static readonly Dictionary<string, Tune> All = new Dictionary<string, Tune>
        {
            ["monkey"] = new Tune
            {
                Voice = Lead.Mallet, Swing = 0.12,
                Lead = new[] {
                    "A4 . . A4 . . C5 . A4 . E5 . D5 . C5 .",
                    "A4 . . A4 . . C5 . A4 . G4 . . . E4 .",
                    "A4 . . A4 . . C5 . F5 . E5 . D5 . C5 .",
                    "B4 . B4 . E5 . B4 . G#5 - - . E5 E5 . .",
                },
                Bass = new[] {
                    "A1 . . . E2 . A2 . A1 . . . E2 . G1 .",
                    "A1 . . . E2 . A2 . A1 . . . E2 . E1 .",
                    "F1 . . . C2 . F2 . F1 . . . C2 . F2 .",
                    "E1 . . . B1 . E2 . E1 . E2 . B1 . G#1 .",
                },
                Chords = new[] {
                    "A3 C4 E4",
                    "A3 C4 E4",
                    "A3 C4 F4",
                    "G#3 B3 E4",
                },
                Stabs = new[] { 2, 6, 10, 14 },
                Kick = Four("x . . . x . . . x . . . x . . .", "x . . . x . . . x . x . x . . ."),
                Snare = Four(". . . . x . . . . . . . x . . .", ". . . . x . . . . . . . x . x x"),
                Hat = Four(". . x o . . x o . . x o . . x o"),
                Squeak = new[] {
                    ". . . . . . . . . . . . . . . .",
                    ". . . . . . . . . . . . . . x .",
                    ". . . . . . . . . . . . . . . .",
                    ". . . . . . . . x . . . . . . .",
                },
                Crash = new[] { (3, 0) },
            },
            ["trophy"] = new Tune
            {
                Voice = Lead.Sneak, Swing = 0.16,
                Lead = new[] {
                    "G4 . E4 . . E4 F4 . F#4 . G4 . . . . .",
                    "G4 . E4 . . E4 F4 . F#4 . A4 . G4 . . .",
                    "G4 . E4 . . E4 F4 . F#4 . G4 . A4 . B4 .",
                    "G4 . G4 G4 C5 . E5 . G5 - - - - - . .",
                },
                Bass = new[] {
                    "C2 . . . G1 . . . C2 . . . G1 . . .",
                    "C2 . . . G1 . . . C2 . . . E2 . . .",
                    "C2 . . . G1 . . . C2 . . . D2 . G1 .",
                    "C2 . . . C2 . . . C2 - - . G1 . C2 .",
                },
                Chords = new[] {
                    "C4 E4 G4",
                    "C4 E4 A4",
                    "B3 F4 G4",
                    "C4 E4 G4",
                },
                Stabs = new[] { 4, 12 },
                Kick = Four("x . . . . . . . x . . . . . . .", "x . . . x . . . x . . . x . . ."),
                Snare = Four(". . . . x . . . . . . . x . . .", "o . o o x . o . x . . . x . x ."),
                Hat = Four("x . o . x . o . x . o . x . o ."),
                Squeak = new[] {
                    ". . . . . . . . . . . . . . x .",
                    ". . . . . . . . . . . . . . . .",
                    ". . . . . . . . . . . . . . x .",
                    ". . . . . . . . . . . . . . . .",
                },
                Brass = new[] { (3, 4, "E4 G4 C5"), (3, 6, "G4 C5 E5"), (3, 8, "C5 E5 G5") },
                Crash = new[] { (3, 8) },
            },
            ["dino"] = new Tune
            {
                Voice = Lead.Growl, Swing = 0,
                Lead = new[] {
                    "E3 . . E3 . . F3 . E3 . . B3 . . A3 .",
                    "E3 . . E3 . . F3 . E3 . . D3 . . . .",
                    "E3 . . E3 . . F3 . E3 . . B3 . . C4 .",
                    "B3 - . A3 - . G3 - . F3 - . E3 - - .",
                },
                Bass = new[] {
                    "E1 . . E1 . . F1 . E1 . . . E1 . . .",
                    "E1 . . E1 . . F1 . E1 . . D1 . . . .",
                    "E1 . . E1 . . F1 . E1 . . . E1 . . .",
                    "B1 - . A1 - . G1 - . F1 - . E1 - - .",
                },
                Chords = new[] {
                    "E4 G4 B4",
                    "E4 G4 B4",
                    "F4 A4 C5",
                    "E4 G#4 B4",
                },
                Stabs = new[] { 4, 12 },
                Kick = Four("x . . . x . . . x . . . x . . .", "x . . x . . x . . x . . x . x x"),
                Snare = Four(". . . . x . . . . . . . x . . .", ". . . . . . . . . . . . x . x x"),
                Hat = Four(". . x . . . x . . . x . . . x o", ". . . . . . . . . . . . . . . ."),
                Squeak = new[] {
                    ". . . . . . . . . . . . . . . .",
                    ". . . . . . . . . . . . . . x .",
                    ". . . . . . . . . . . . . . . .",
                    ". . . . . . . . . . . . . . . .",
                },
                Crash = new[] { (3, 0) },
            },
            ["strut"] = new Tune
            {
                Voice = Lead.Whistle, Swing = 0.1,
                Lead = new[] {
                    "A4 - - . C5 . D5 - - - . . . . . .",
                    "F5 - . D5 - . C5 - A4 - . . . . . .",
                    "A4 - - . C5 . D5 - - - . . . . . .",
                    "F5 - . G5 - . A5 - - - . . D5 . . .",
                },
                Bass = new[] {
                    "D1 . . D2 . . . . . . C2 . D2 . . .",
                    "D1 . . D2 . . F1 . . . F2 . G1 . A1 .",
                    "D1 . . D2 . . . . . . C2 . D2 . . .",
                    "G1 . . G2 . . A1 . . . A2 . C2 . A1 .",
                },
                Chords = Four("F4 A4 C5", "E4 G4 C5"),
                Stabs = new[] { 6, 14 },
                Kick = new[] {
                    "x . . . . . . . . . x . . . . .",
                    "x . . . . . x . . . . . . . . .",
                    "x . . . . . . . . . x . . . . .",
                    "x . . . . . x . . . x . . . . .",
                },
                Snare = Four(". . . . . . . . x . . . . . . .", ". . . . . . . . x . . . . . o o"),
                Hat = Four("x . o . x . o . x . o . x . o o"),
                Squeak = new[] {
                    ". . . . . . . . . . . . . . . .",
                    ". . . . . . . . . . . . x . . .",
                    ". . . . . . . . . . . . . . . .",
                    ". . . . . . . . . . . . . . . .",
                },
            },
        };

        const int Rate = 48000;

        static double Hz(string n)
        {
            var key = n[0] switch { 'C' => 0, 'D' => 2, 'E' => 4, 'F' => 5, 'G' => 7, 'A' => 9, _ => 11 };
            return 440 * Math.Pow(2, (key + (n[1] == '#' ? 1 : 0) + 12 * (n[n.Length - 1] - '0' - 4) - 9) / 12.0);
        }

        static float Bent(double hz, double cents) => (float)(hz * Math.Pow(2, cents / 1200));

        /// <summary>哪一路：鼓、贝斯（大鼓一响就让一下）、和弦、主旋律</summary>
        const int Drums = 0, Duck = 1, Tones = 2, Front = 3;

        /// <summary>每拍 beat 秒，合成四小节。要几百毫秒，别在主线程、声音线程里叫。素材要 48000 的</summary>
        public static Song Compose(string id, double beat, Tape hits, Tape steps, Tape echo)
        {
            if (!All.TryGetValue(id, out var tune)) tune = All["monkey"];
            var cell = beat / 4;
            var cues = new List<Cue>(900);
            var kicks = new List<double>();

            void Add(double t, int bus, Cue c)
            {
                c.At = t * Rate;
                c.Bus = bus;
                if (c.Left == 0 && c.Right == 0) c.Left = c.Right = 1;
                cues.Add(c);
            }
            void Hiss(int bus, double t, Pass pass, double hz, float q, double peak, double fall, Env over = default) => Add(t, bus, new Cue
            {
                Source = Source.Noise, From = (float)(t * 0.37 % 0.4), Long = (float)(fall * 7 + 0.02), Pass = pass, C0 = (float)hz, Q = q, Over = over,
                Env = new Env { Peak = (float)peak, Attack = 0.001f, Fall = (float)fall },
            });
            void Play(int bus, double t, Source source, (float From, float End) cut, double loud, float speed = 1, float low = 0) => Add(t, bus, new Cue
            {
                Source = source, From = cut.From, Long = cut.End - cut.From, Speed = speed, Pass = low > 0 ? Pass.High : Pass.None, C0 = low, Q = 0.7f, Env = Env.Flat((float)loud),
            });

            void Kick(double t, double v)
            {
                kicks.Add(t);
                Add(t, Drums, new Cue { Source = Source.Sine, F0 = 150, F1 = 47, Slide = 0.085f, Long = 0.5f, Env = new Env { Peak = (float)(0.5 * v), Attack = 0.002f, Fall = 0.05f } });
                Hiss(Drums, t, Pass.Band, 3200, 0.8f, 0.4 * v, 0.006);
            }
            void Snare(double t, double v, int i)
            {
                Play(Drums, t, Source.Hits, Clips.Struck(Clip.Smash, i), 1.1 * v);
                Hiss(Drums, t, Pass.Band, 1900, 0.7f, 0.7 * v, 0.045);
                Hiss(Drums, t + 0.011, Pass.Band, 2600, 0.7f, 0.5 * v, 0.03);
            }
            void Hat(double t, double v, int i)
            {
                Play(Drums, t, Source.Hits, Clips.Struck(Clip.Net, i), 0.8 * v, 1.5f, 1200);
                Hiss(Drums, t, Pass.High, 7800, 0.7f, 0.34 * v, 0.016);
            }
            void Bass(double t, double f, double d)
            {
                var env = new Env { Peak = 0.2f, Attack = 0.006f, Hold = (float)(d * 0.75), Fall = 0.05f };
                var saw = new Cue
                {
                    Source = Source.Saw, F1 = (float)f, Long = (float)(d + 0.4), Env = env,
                    Pass = Pass.Low, C0 = tune.Voice == Lead.Growl ? 2200 : 1700, C1 = 420, Sweep = 0.16f, Q = 3,
                };
                Add(t, Duck, saw);
                saw.Source = Source.Square;
                saw.F1 = Bent(f * 2, 5);
                Add(t, Duck, saw);
                env.Peak *= 0.55f;
                Add(t, Duck, new Cue { Source = Source.Sine, F1 = (float)(f < 40 ? f * 2 : f), Long = (float)(d + 0.4), Env = env });
            }
            void Stab(double t, string chord, double v = 1, double d = 0.05)
            {
                var i = 0;
                foreach (var name in chord.Split(' '))
                {
                    // 声像照规范：左右的响度平方加起来不变
                    var side = ((i++ - 1) * 0.45 + 1) / 2 * Math.PI / 2;
                    foreach (var cents in new[] { -6, 7 }) Add(t, Tones, new Cue
                    {
                        Source = Source.Saw, F1 = Bent(Hz(name), cents), Long = (float)(d * 8), Pass = Pass.Band, C0 = 1500, Q = 0.6f,
                        Env = new Env { Peak = (float)(0.085 * v), Attack = 0.003f, Fall = (float)d }, Left = (float)Math.Cos(side), Right = (float)Math.Sin(side),
                    });
                }
            }
            void Sing(double t, double f, double d)
            {
                Env env;
                switch (tune.Voice)
                {
                    case Lead.Whistle:
                        env = new Env { Peak = 0.2f, Attack = 0.03f, Hold = (float)(d * 0.85), Fall = 0.05f };
                        Add(t, Front, new Cue { Source = Source.Sine, F0 = (float)(f * 1.86), F1 = (float)(f * 2), Slide = 0.07f, Wobble = (float)(f * 0.022), Long = (float)(d + 0.4), Env = env });
                        Hiss(Front, t, Pass.Band, f * 2, 5, 0.25, d * 0.2, env);
                        return;
                    case Lead.Growl:
                        env = new Env { Peak = 0.26f, Attack = 0.004f, Hold = (float)(d * 0.8), Fall = 0.06f };
                        foreach (var cents in new[] { -11, 11, 0 }) Add(t, Front, new Cue
                        {
                            Source = cents == 0 ? Source.Square : Source.Saw, F1 = cents == 0 ? (float)(f / 2) : Bent(f, cents), Long = (float)(d + 0.5), Env = env,
                            Pass = Pass.Low, C0 = 500, C1 = 2300, C2 = 520, Sweep = 0.045f, Even = true, Sweep2 = (float)(0.2 + d), Q = 7,
                        });
                        return;
                    default:
                        // 木琴、踮着脚走路的那种拨弦
                        var sneak = tune.Voice == Lead.Sneak;
                        env = new Env { Peak = sneak ? 0.3f : 0.34f, Attack = 0.002f, Hold = d > cell * 1.5 ? (float)(d * 0.4) : 0, Fall = sneak ? 0.055f : 0.1f };
                        Add(t, Front, new Cue { Source = Source.Triangle, F1 = (float)f, Long = (float)(d + 0.8), Env = env });
                        env.Peak *= sneak ? 0.5f : 0.26f;
                        Add(t, Front, new Cue { Source = Source.Square, F1 = Bent(f, 5), Long = (float)(d + 0.8), Env = env, Pass = Pass.Low, C0 = 4600, C1 = 900, Sweep = 0.14f, Q = 1.5f });
                        Add(t, Front, new Cue { Source = Source.Sine, F1 = (float)(f * 4), Long = 0.25f, Env = new Env { Peak = 0.16f, Attack = 0.001f, Fall = 0.022f } });
                        return;
                }
            }

            for (var k = 0; k < 4; k++)
            {
                double At(int s) => k * 16 * cell + (s + (s % 2 == 1 ? tune.Swing : 0)) * cell + 0.0005;
                void Each(string row, Action<int, string, double> play)
                {
                    var cells = row.Split(' ');
                    for (var s = 0; s < cells.Length; s++)
                    {
                        if (cells[s] == "." || cells[s] == "-") continue;
                        var e = s + 1;
                        while (e < cells.Length && cells[e] == "-") e++;
                        play(s, cells[s], (e - s) * cell);
                    }
                }
                Each(tune.Kick[k], (s, x, _) => Kick(At(s), x == "x" ? 1 : 0.6));
                Each(tune.Snare[k], (s, x, _) => Snare(At(s), x == "x" ? 1 : 0.45, k + s));
                Each(tune.Hat[k], (s, x, _) => Hat(At(s), x == "x" ? 1 : 0.5, k * 3 + s));
                Each(tune.Squeak[k], (s, x, _) => Play(Tones, At(s), Source.Steps, Clips.Squeak(k + s), 0.55, 1.25f, 900));
                Each(tune.Bass[k], (s, x, d) => Bass(At(s), Hz(x), Math.Max(d, cell * 1.4)));
                Each(tune.Lead[k], (s, x, d) => Sing(At(s), Hz(x), d));
                foreach (var s in tune.Stabs) Stab(At(s), tune.Chords[k]);
                foreach (var (b, s, chord) in tune.Brass) if (b == k) Stab(At(s), chord, 2.4, s == 8 ? 0.34 : 0.08);
                foreach (var (b, s) in tune.Crash)
                {
                    if (b != k) continue;
                    Hiss(Tones, At(s), Pass.High, 5200, 0.5f, 0.2, 0.32);
                    Hiss(Tones, At(s), Pass.Band, 3400, 0.6f, 0.12, 0.18);
                }
            }
            return Bake(id, beat, cues, Bow(kicks), tune.Voice switch { Lead.Mallet => 1.35f, Lead.Sneak => 1.9f, Lead.Growl => 2.4f, _ => 1.2f }, hits, steps, echo);
        }

        /// <summary>大鼓一响，贝斯让一下：听着一弹一弹的。到这个时刻是多响，中间是直着走过去还是停在原处</summary>
        static List<(double T, float Loud, bool Slope)> Bow(List<double> kicks)
        {
            var line = new List<(double T, float Loud, bool Slope)> { (-1, 1, false) };
            foreach (var t in kicks)
            {
                line.Add((t, 0.35f, false));
                line.Add((t + 0.17, 1, true));
            }
            line.Sort((a, b) => a.T.CompareTo(b.T));
            return line;
        }

        static Song Bake(string id, double beat, List<Cue> cues, List<(double T, float Loud, bool Slope)> bow, float front, Tape hits, Tape steps, Tape echo)
        {
            const int block = Mixer.Block;
            int size = (int)Math.Round(beat * 16 * Rate), all = size + (int)(1.5 * Rate);
            float[] outL = new float[size], outR = new float[size];
            var noise = new float[Rate];
            long seed = 7;
            for (var i = 0; i < noise.Length; i++)
            {
                seed = seed * 16807 % 2147483647;
                noise[i] = (float)(seed / 2147483647.0 * 2 - 1);
            }
            var hiss = new Tape(Rate, noise);
            var hall = new Hall(echo, Hall.Normal(echo));
            var press = new Press(-16, 30, 3, 0.008f, 0.12f, Rate);
            float[] gain = { 1.15f, 1, 1.9f, front }, send = { 0.1f, 0, 0.16f, 0.2f };
            float[] x = new float[block], l = new float[block], r = new float[block], wetL = new float[block], wetR = new float[block];
            var bus = new float[4][][];
            for (var b = 0; b < 4; b++) bus[b] = new[] { new float[block], new float[block] };

            cues.Sort((a, b) => a.At.CompareTo(b.At));
            var voices = new List<Voice>();
            int next = 0, turn = 0;
            for (var now = 0; now < all; now += block)
            {
                for (; next < cues.Count && cues[next].At < now + block; next++)
                {
                    var v = voices.Find(q => !q.Busy);
                    if (v == null) voices.Add(v = new Voice());
                    var c = cues[next];
                    v.Start(c, now, Rate, c.Source switch { Source.Hits => hits, Source.Steps => steps, Source.Noise => hiss, _ => null });
                }
                foreach (var b in bus) foreach (var side in b) Array.Clear(side, 0, block);
                foreach (var v in voices) if (v.Busy) v.Run(now, Rate, x, bus[v.Cue.Bus][0], bus[v.Cue.Bus][1], null, null);
                for (var i = 0; i < block; i++)
                {
                    var t = (now + i) / (double)Rate;
                    while (turn + 1 < bow.Count && bow[turn + 1].T <= t) turn++;
                    var low = turn + 1 < bow.Count && bow[turn + 1].Slope ? bow[turn].Loud + (bow[turn + 1].Loud - bow[turn].Loud) * (float)((t - bow[turn].T) / (bow[turn + 1].T - bow[turn].T)) : bow[turn].Loud;
                    l[i] = r[i] = wetL[i] = wetR[i] = 0;
                    for (var b = 0; b < 4; b++)
                    {
                        var g = b == Duck ? low : gain[b];
                        float a = bus[b][0][i] * g, c = bus[b][1][i] * g;
                        l[i] += a;
                        r[i] += c;
                        wetL[i] += a * send[b];
                        wetR[i] += c * send[b];
                    }
                }
                if (hall.Run(wetL, wetR)) for (var i = 0; i < block; i++)
                {
                    l[i] += wetL[i];
                    r[i] += wetR[i];
                }
                press.Run(l, r, block);
                // 多录一秒半余音，叠回开头：循环听不出接头
                for (var i = 0; i < block && now + i < all; i++)
                {
                    outL[(now + i) % size] += l[i];
                    outR[(now + i) % size] += r[i];
                }
            }

            // 四首一样响：按耳朵听得见的那部分（150 赫兹以上）的平均响度调，冒尖的地方压圆
            double power = 0;
            foreach (var d in new[] { outL, outR })
            {
                double low = 0;
                foreach (var v in d)
                {
                    low += (v - low) * 0.0195;
                    power += (v - low) * (v - low);
                }
            }
            var up = 0.115 / Math.Sqrt(power / (size * 2.0));
            foreach (var d in new[] { outL, outR }) for (var i = 0; i < size; i++)
            {
                var v = d[i] * up;
                d[i] = (float)(Math.Abs(v) < 0.55 ? v : Math.Sign(v) * (0.55 + 0.33 * Math.Tanh((Math.Abs(v) - 0.55) / 0.33)));
            }
            return new Song { Id = id, Rate = Rate, Left = outL, Right = outR, Beat = beat };
        }
    }
}
