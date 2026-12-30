// 背景音乐的架子：曲子是压缩存的，用到才解开，只留最近的几首

using System;
using System.Collections;
using System.Collections.Generic;
using Badie.Scene;
using UnityEngine;

namespace Badie.Sound
{
    public sealed class Shelf
    {
        /// <summary>
        /// 每一处放哪首、多响。Kin 一样的是同一首的几种编法，换的时候接着往下放。
        /// 比赛里压得低：击球声、脚步声要在前面
        /// </summary>
        static readonly Dictionary<Track, (string File, string Kin, float Loud)> list = new()
        {
            [Track.Title] = ("lobby", "lobby", 0.62f),
            [Track.Lobby] = ("lobby", "lobby", 0.5f),
            [Track.Maker] = ("lobby", "lobby", 0.42f),
            [Track.Versus] = ("match", "match", 0.5f),
            [Track.Match] = ("match", "match", 0.3f),
            [Track.Point] = ("point", "match", 0.36f),
            [Track.Result] = ("result", "result", 0.42f),
            [Track.Draw] = ("draw", "draw", 0.45f),
        };
        const int Most = 3;
        readonly List<(string File, Song Song)> kept = new();
        /// <summary>最近一首没放成的是为什么；空的 = 都好</summary>
        public string Trouble { get; private set; }

        /// <summary>解坏了的格子当成没声：一个“不是数”就能让全场哑掉</summary>
        static float Sane(float x) => x > -4 && x < 4 ? x : 0;

        public IEnumerator Fetch(Track what, Action<Song, float> done)
        {
            if (!list.TryGetValue(what, out var way))
            {
                done(null, 0);
                yield break;
            }
            var at = kept.FindIndex(k => k.File == way.File);
            if (at >= 0)
            {
                var had = kept[at];
                kept.RemoveAt(at);
                kept.Add(had);
                done(had.Song, way.Loud);
                yield break;
            }
            var asked = Resources.LoadAsync<AudioClip>("music/" + way.File);
            while (!asked.isDone) yield return null;
            var clip = asked.asset as AudioClip;
            if (!clip)
            {
                Trouble = way.File + " missing";
                done(null, 0);
                yield break;
            }
            clip.LoadAudioData();
            while (clip.loadState == AudioDataLoadState.Loading) yield return null;
            // 一帧搬半秒，不卡画面
            int n = clip.samples, sides = clip.channels;
            if (clip.loadState != AudioDataLoadState.Loaded || n == 0 || sides == 0 || clip.frequency == 0)
            {
                Trouble = $"{way.File} {clip.loadState} {n}x{sides}";
                done(null, 0);
                yield break;
            }
            var song = new Song { Id = way.Kin, Rate = clip.frequency, Left = new float[n], Right = new float[n] };
            var part = new float[clip.frequency / 2 * sides];
            for (var i = 0; i < n; i += part.Length / sides)
            {
                if (!clip.GetData(part, i)) Trouble = way.File + " GetData";
                for (int k = 0, many = Math.Min(part.Length / sides, n - i); k < many; k++)
                {
                    song.Left[i + k] = Sane(part[k * sides]);
                    song.Right[i + k] = Sane(part[k * sides + sides - 1]);
                }
                yield return null;
            }
            clip.UnloadAudioData();
            Resources.UnloadAsset(clip);
            kept.Add((way.File, song));
            if (kept.Count > Most) kept.RemoveAt(0);
            done(song, way.Loud);
        }
    }
}
