# 界面、转场、大时刻的声音：球线、木地板、鞋底、羽毛、纸。每种几条轮着放。调都落在 A 小调五声里，和曲子不打架
import os
import numpy as np
import synth as s
from synth import SR, hz, flt, RNG
T = lambda d: np.arange(int(round(d * SR))) / SR
def add(*parts):
    """(几秒开始, 声音, 多响) 叠在一起"""
    n = max(int(a * SR) + len(x) for a, x, g in parts); y = np.zeros(n)
    for a, x, g in parts: i = int(a * SR); y[i:i + len(x)] += x * g
    return y
def noise(d, lo, hi, e): return flt(RNG.standard_normal(int(d * SR)), 'bandpass', (lo, hi)) * e(T(d))
def whoosh(d, f0, f1, peak=.45, flutter=0, width=.7):
    """风声：中心频率从 f0 滑到 f1。flutter：羽毛抖几下每秒"""
    n = int(d * SR); x = RNG.standard_normal(n); y = np.zeros(n); B = 480; zi = None; u = np.arange(n) / n
    for i in range(0, n, B):
        c = f0 * (f1 / f0) ** u[i]; q = s.butter(2, np.array((c * (1 - width / 2), min(c * (1 + width / 2), 19000))) / (SR / 2), 'bandpass', output='sos'); zi = np.zeros((q.shape[0], 2)) if zi is None else zi; y[i:i + B], zi = s.sosfilt(q, x[i:i + B], zi=zi)
    e = np.where(u < peak, (u / peak) ** 2.2, (1 - (u - peak) / (1 - peak)) ** 1.8)
    if flutter: e = e * (.72 + .28 * np.sin(2 * np.pi * flutter * T(d)[:n]))
    y *= e; return y / (np.abs(y).max() + 1e-9)
def string(n, d=.16, v=1, mute=.35): x = s.guitar(hz(n), d, v, mute); return x / (np.abs(x).max() + 1e-9)
def wood(f=240, d=.07, v=1): t = T(d); x = (np.sin(2 * np.pi * f * t) * np.exp(-t / .013) + .5 * np.sin(2 * np.pi * f * 2.71 * t) * np.exp(-t / .006) + .25 * np.sin(2 * np.pi * f * 5.1 * t) * np.exp(-t / .003)); return x * v
def tick(f=3000): t = T(.02); return np.sin(2 * np.pi * f * t) * np.exp(-t / .0025) + .4 * RNG.standard_normal(len(t)) * np.exp(-t / .0012)
def paper(d=.22, dense=260, lo=1500, hi=8500, rise=1.0):
    """撕纸：很多下很短的劈啪，越来越密"""
    n = int(d * SR); y = np.zeros(n + 400)
    for _ in range(int(dense * d)):
        u = RNG.uniform() ** (1 / rise); i = int(u * n * .97); m = RNG.integers(30, 260); y[i:i + m] += RNG.standard_normal(m) * np.exp(-np.arange(m) / (m / 4)) * RNG.uniform(.25, 1)
    y = flt(y[:n], 'bandpass', (lo, hi)); return y / (np.abs(y).max() + 1e-9)
def thud(f=72, d=.3, v=1): x = s.kick(1, f, .55, .13)[:int(d * SR)]; return x / np.abs(x).max() * v
def bellp(n, d=.7, v=1): x = s.mallet(hz(n), d, 1); return x / np.abs(x).max() * v
def horn(notes, d, v=1, fc=2600):
    x = 0
    for n in notes: a = s.stab(hz(n), d, 1, fc / 2200); x = x + a + .5 * s.pad(hz(n), d, 1, fc)[:len(a)]
    e = np.minimum(1, np.arange(len(x)) / SR / .006); return x * e / np.abs(x).max() * v
def room(x, long=.9, wet=.25, dark=6000):
    st = np.stack([x, x]); st = np.pad(st, ((0, 0), (0, int(long * .8 * SR)))); y = st[0] + wet * s.verb(st, long, dark).mean(0) * 1.4; return y
def ring(f, d, v=1):
    """拍框轻轻一响"""
    t = T(d); return sum(a * np.sin(2 * np.pi * f * r * t) * np.exp(-t / (d * k)) for r, a, k in ((1, 1, .3), (2.76, .5, .16), (5.4, .3, .08), (8.9, .15, .04))) * v
P5 = ["A4", "C5", "D5", "E5", "G5", "A5", "C6", "D6", "E6", "G6"]
def make():
    o = {}
    # ———— 常响的：短、轻、软
    o['Tap'] = [add((0, string(n, .09, .8, .8), .8), (0, wood(f, .06), .55), (0, tick(2600), .12)) for n, f in (("A3", 250), ("A3", 236), ("G3", 262))]
    o['Soft'] = [flt(add((0, tick(f), .5), (0, wood(f / 7, .05), .5)), 'low', 5200) for f in (2300, 2450, 2150)]
    o['Back'] = [add((0, string("E3", .06, .7, .9), .7), (.045, string("A2", .1, .8, .85), 1), (.045, wood(170, .06), .5))]
    o['Nope'] = [add((0, thud(92, .12), .8), (.1, thud(82, .14), .9), (0, wood(130, .06), .4), (.1, wood(120, .06), .4))]
    o['Count'] = [string(n, .035, .7, 1.0) for n in ("E5", "E5")]
    o['Flap'] = [add((0, paper(.03, 700, 1200, 6500), .5), (.028, wood(f, .05), .8), (.028, tick(2400), .3)) for f in (330, 350, 312)]
    # ———— 换页
    o['Sweep'] = [add((0, whoosh(.36, a, b, .45, 34), 1), (.2, paper(.1, 380, 1800, 7000), .16)) for a, b in ((420, 2600), (480, 2300), (380, 2900))]
    o['Rip'] = [add((0, paper(.24, 620, 1300, 8000, 1.4), 1), (0, whoosh(.2, 900, 3600, .7), .35)) for _ in range(3)]
    o['Stamp'] = [add((0, thud(f, .22), 1), (0, wood(f * 2.6, .08), .6), (0, noise(.09, 900, 5200, lambda t: np.exp(-t / .016)), .5), (0, s.net(i, 1), .35)) for i, f in enumerate((84, 78, 90))]
    # ———— 拿到东西
    o['Full'] = [room(add((0, string("E4", .12), .6), (.07, string("A4", .2), .8), (.07, bellp("A5"), .4)), .7, .2)]
    o['Done'] = [room(add(*[(i * .075, string(n, .16), .7) for i, n in enumerate(("A4", "C5", "E5"))], (.15, bellp("E6"), .35)), .7, .22)]
    o['Claim'] = [room(add(*[(i * .05, add((0, bellp(n), .6), (0, tick(5200), .2)), .7 + .06 * i) for i, n in enumerate(P5[o_:o_ + 5])], (.0, paper(.08, 400), .15)), .8, .25) for o_ in (0, 1, 2)]
    o['Ticket'] = [room(add((0, paper(.16, 520, 1600, 8000), .55), (.13, wood(300, .06), .6), (.15, bellp("G5"), .5), (.22, bellp("C6"), .6), (.29, bellp("E6"), .5)), .9, .28)]
    o['Equip'] = [room(add((0, whoosh(.14, 500, 1900, .75), .5), (.11, wood(210, .08), .8), (.11, s.net(1, 1), .7), (.12, ring(1320, .5), .28)), .5, .15)]
    o['Buy'] = [room(add((0, wood(260, .06), .7), (.06, bellp("E5"), .55), (.12, bellp("A5"), .65), (.12, bellp("C6"), .45), (.12, ring(2640, .6), .16), (.02, paper(.08, 500), .25)), .8, .25)]
    # 解锁：绷紧的线“啪”地松开，三个音往上
    o['Unlock'] = [room(add((0, string("A2", .1, 1, .6), .8), (.0, tick(1800), .4), (.09, wood(190, .09), .8), (.12, string("A4", .25), .6), (.19, string("D5", .25), .6), (.26, string("G5", .4), .7), (.26, bellp("G6"), .35)), 1.0, .3)]
    # ———— 大时刻
    # 升级，和画面一格对一格：0 吸一口气，0.45 砸下来，0.95 起数字跳，1.15 旋律
    hit = add((0, thud(56, .4), 1), (0, s.smash(0), .8), (0, s.crash(1)[:int(1.2 * SR)], .8), (0, horn(("A2", "E3", "A3", "C4", "E4"), .5), .6))
    tune = [(i * .1, add((0, string(n, .22), .5), (0, horn((n,), .12), .35), (0, bellp(n), .3)), 1) for i, n in enumerate(("A4", "C5", "D5", "E5"))]
    o['Level'] = [room(add((0, whoosh(.45, 260, 4200, .93, 0), .6), (.0, s.riser(.45), .5), (.45, hit, 1), *[(1.0 + a, x, .62 * g) for a, x, g in tune], (1.4, add((0, horn(("A3", "E4", "G5", "C5"), .7), .6), (0, bellp("G6", 1), .4), (0, thud(66, .3), .7), (0, s.clap(1), .5)), .95)), 1.6, .28)]
    o['Found'] = [room(add((0, thud(74, .25), .9), (0, string("A4", .16), .8), (.12, string("E5", .3), 1), (.12, bellp("E6"), .4), (.12, s.net(0), .5)), .9, .28)]
    # 对阵：两边各来一阵风，0.42 撞上
    o['Versus'] = [room(add((0, whoosh(.44, 320, 1900, .95), .6), (.1, whoosh(.34, 700, 3200, .95), .45), (.42, thud(54, .45), 1), (.42, s.smash(2), .9), (.42, ring(740, 1.1), .35), (.42, horn(("A2", "E3", "A3"), .45, 1, 1800), .55), (.5, s.crash(.8)[:SR], .35)), 1.3, .3)]
    # 赛末点：两下心跳，一根线慢慢拉紧
    t = T(1.3); tight = np.sin(2 * np.pi * np.cumsum(220 * 2 ** (t / 1.3 * 7 / 12)) / SR) * (t / 1.3) ** 2 * np.where(t > 1.22, np.clip((1.3 - t) / .08, 0, 1), 1)
    o['Point'] = [room(add((0, thud(50, .3), 1), (.24, thud(46, .3), .75), (.0, tight + .4 * flt(np.sign(tight) * np.abs(tight), 'high', 900), .22), (1.24, string("E5", .2), .5)), 1.0, .25)]
    o['Win'] = [room(add((0, thud(58, .4), .9), (0, s.smash(1), .6), (0, s.crash(1)[:int(1.4 * SR)], .7), *[(i * .11, add((0, horn((n, m), .13), .6), (0, string(n, .2), .35)), .8) for i, (n, m) in enumerate((("A4", "E4"), ("C5", "E4"), ("D5", "A4"), ("E5", "A4")))], (.5, horn(("C4", "G4", "C5", "E5", "G5"), .85), .95), (.5, thud(64, .35), .8), (.5, s.clap(1), .6), (.5, bellp("G6", 1), .35)), 1.8, .3)]
    o['Lose'] = [room(add(*[(a, s.epiano(hz(n), d, .8), .7) for a, n, d in ((0, "E4", .3), (.3, "D4", .3), (.6, "C4", .35), (.98, "A3", 1.0), (.98, "E3", 1.0), (.98, "G3", 1.0))], (0, thud(60, .3), .35)), 1.8, .3, 3600)]
    # ———— 抽奖：球筒“啵”地打开，羽毛抖一阵；越来越紧；四档一档比一档厚
    pop = lambda f: (lambda t: np.sin(2 * np.pi * np.cumsum(f + 900 * np.exp(-t / .012)) / SR) * np.exp(-t / .03))(T(.12))
    o['Draw'] = [room(add((0, paper(.12, 420, 900, 5000), .35), (.14, pop(210), .9), (.14, wood(180, .08), .6), (.17, whoosh(.5, 900, 3400, .2, 42), .5)), .8, .22)]
    beat = np.cumsum(.19 * .86 ** np.arange(15)); o['Drum'] = [room(add((0, s.riser(1.35), .6), *[(b, add((0, thud(70 + 3 * i, .12), .6), (0, wood(230 + 14 * i, .06), .5), (0, s.net(i), .4)), .4 + .04 * i) for i, b in enumerate(beat) if b < 1.32]), .5, .12)]
    o['Common'] = [room(add((0, s.net(2), .8), (0, string("A4", .2), .6), (.07, string("E5", .25), .6)), .7, .22)]
    o['Rare'] = [room(add((0, s.net(0), .9), (0, thud(80, .2), .6), *[(i * .06, bellp(n), .6) for i, n in enumerate(("A5", "C6", "E6", "G6"))], (.0, string("A4", .3), .5)), 1.1, .3)]
    o['Epic'] = [room(add((0, thud(60, .35), .9), (0, s.smash(3), .7), (0, horn(("A3", "E4", "G4", "C5"), .5), .7), *[(.12 + i * .065, bellp(n), .5) for i, n in enumerate(("E5", "G5", "A5", "C6", "E6", "G6"))], (0, s.crash(.8)[:int(1.2 * SR)], .5)), 1.6, .32)]
    o['Legend'] = [room(add((0, whoosh(.6, 240, 5200, .96), .6), (0, s.riser(.6), .6), (.6, thud(48, .5), 1), (.6, s.smash(0), 1), (.6, s.crash(1), .9), (.6, horn(("A2", "E3", "A3", "C4", "E4", "G4"), .55), .9), *[(1.15 + i * .1, add((0, horn((n,), .12), .5), (0, bellp(n), .4), (0, string(n, .2), .4)), .7) for i, n in enumerate(("A4", "C5", "D5", "E5"))], (1.55, horn(("C4", "G4", "C5", "E5", "G5"), 1.1), 1), (1.55, thud(60, .4), .9), (1.55, s.crash(1), .6), (1.55, s.clap(1), .5), *[(1.62 + i * .05, bellp(n), .3) for i, n in enumerate(("G5", "A5", "C6", "D6", "E6", "G6"))]), 2.2, .34)]
    # ———— 杀球特效：叠在击球声下面，碰球那一刻开始
    crack = lambda d, dens: flt((RNG.uniform(size=int(d * SR)) < dens / SR) * RNG.uniform(-1, 1, int(d * SR)), 'low', 5500)
    o['Flame'] = [add((0, whoosh(.55, 1500, 260, .12, 19, 1.2), 1), (.03, crack(.5, 260) * np.exp(-T(.5) / .2), 1.3), (0, thud(56, .3), .7))]
    t = T(.5); zap = np.sign(np.sin(2 * np.pi * np.cumsum(1500 * np.exp(-t / .09) + 90 + 60 * np.sign(np.sin(2 * np.pi * 61 * t))) / SR)) * np.exp(-t / .1)
    o['Bolt'] = [add((0, flt(zap, 'bandpass', (300, 7500)), .5), (0, noise(.12, 1500, 9000, lambda t: np.exp(-t / .012)), .9), (.05, noise(.5, 60, 420, lambda t: np.exp(-t / .16)), .9))]
    o['Petal'] = [room(add((0, whoosh(.6, 1200, 4200, .2, 26), .7), *[(i * .055, bellp(n), .34) for i, n in enumerate(("E6", "D6", "C6", "A5", "G5"))]), 1.0, .35)]
    o['Frost'] = [room(add((0, noise(.08, 3000, 11000, lambda t: np.exp(-t / .01)), .8), *[(RNG.uniform(0, .22), ring(RNG.uniform(1900, 5200), .4), .2) for _ in range(12)], (0, whoosh(.4, 5200, 1500, .08), .35)), 1.0, .3)]
    o['Ink'] = [add((0, thud(64, .28), .9), (.0, flt(noise(.3, 200, 1600, lambda t: np.exp(-t / .06)), 'low', 1400), .9), *[(.07 + .05 * i, (lambda t, f: np.sin(2 * np.pi * np.cumsum(f * (1 + 1.4 * t / .06)) / SR) * np.exp(-t / .016))(T(.06), RNG.uniform(260, 620)), .3) for i in range(6)])]
    o['Star'] = [room(add((0, s.crash(.8)[:int(.7 * SR)] * np.exp(-T(.7) / .2), .4), *[(i * .04, bellp(n), .42) for i, n in enumerate(("A5", "C6", "E6", "G6", "E6", "G6"))], (0, whoosh(.45, 2200, 6500, .15), .4)), 1.0, .3)]
    return o
# 最响处多少分贝：响得越勤越轻
LOUD = dict(Tap=-24, Soft=-29, Back=-25, Nope=-22, Count=-30, Flap=-22, Sweep=-22, Rip=-19, Stamp=-13, Full=-18, Done=-16, Claim=-16, Ticket=-15, Equip=-16, Buy=-15, Unlock=-12, Level=-5, Found=-11, Versus=-6, Point=-9, Win=-6, Lose=-12, Draw=-12, Drum=-11, Common=-13, Rare=-10, Epic=-7, Legend=-4, Flame=-11, Bolt=-12, Petal=-14, Frost=-13, Ink=-11, Star=-13)
# 响得勤的，把尖的那截切掉：听一百遍也不刺
SOFT = dict(Tap=3600, Back=3000, Count=3800, Rip=6500, Done=5500, Unlock=6000, Common=5500, Nope=2500, Soft=4000, Flap=4500)
if __name__ == '__main__':
    o = make(); tape = []; rows = []; at = 0
    for k, xs in o.items():
        cuts = []
        for x in xs:
            x = flt(flt(x, 'high', 45), 'low', SOFT.get(k, 11000), 3); e = np.maximum.accumulate(np.abs(x[::-1]))[::-1]; end = int(np.argmax(e < e[0] * .003)) or len(x); x = x[:end]; f = min(len(x) // 3, int(.02 * SR)); x[-f:] *= np.linspace(1, 0, f); x = x / np.abs(x).max()
            cuts.append(f"({at / SR:.4f}f, {len(x) / SR:.4f}f)"); tape += [x, np.zeros(960)]; at += len(x) + 960
        rows.append(f"            /* {k} */ (Sfx.{k}, {10 ** (LOUD[k] / 20):.4f}f, new[] {{ {', '.join(cuts)} }}),")
    y = (np.concatenate(tape) * 32767 * .97).astype('<i2')
    import wave
    with wave.open(s.A + 'ui.bytes', 'wb') as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(y.tobytes())
    open(os.path.join(s.A, '../../Sound/Cues.cs'), 'w', encoding='utf-8', newline='\n').write("""// Tools/music/sfx.py 生成的，别手改：ui.bytes 里每一声在哪、多响

using Badie.Scene;

namespace Badie.Sound
{
    static class Cues
    {
        /// <summary>哪一声、多响、几条轮着放（从第几秒、多长）</summary>
        public static readonly (Sfx What, float Loud, (float From, float Long)[] Cuts)[] All =
        {
""" + '\n'.join(rows) + """
        };
    }
}
""")
    print(sum(map(len, o.values())), '条', len(y) / SR, '秒')
