# 合成器：所有乐器都是算出来的，鼓里混了我们自己的击球声和鞋底声。48000、双声道
import numpy as np
from scipy.signal import lfilter, butter, sosfilt, fftconvolve, sosfiltfilt
from scipy.ndimage import maximum_filter1d, uniform_filter1d
SR = 48000
RNG = np.random.default_rng(7)
NOTE = {'C':0,'D':2,'E':4,'F':5,'G':7,'A':9,'B':11}
def hz(n):
    if not isinstance(n, str): return 440 * 2 ** ((n - 69) / 12)
    k = NOTE[n[0]] + (1 if '#' in n else -1 if 'b' in n else 0)
    return 440 * 2 ** ((k + 12 * (int(n[-1]) + 1) - 69) / 12)
def env(n, a, d, s, r, hold):
    """起、落、撑、收，秒；hold 是按多久"""
    t = np.arange(n) / SR
    e = np.where(t < a, t / max(a, 1e-4), s + (1 - s) * np.exp(-(t - a) / max(d, 1e-4)))
    rel = np.clip(1 - (t - hold) / max(r, 1e-4), 0, 1)
    return e * np.where(t > hold, rel ** 2, 1)
def additive(f, n, amp, detune=0, phase=None, glide=None):
    """一个个泛音加起来。amp(k 的频率列, 时间行) → 每个泛音每一刻多响。不会有锯齿杂音，滤波怎么动都行"""
    K = int(min(120, 17000 // f)); k = np.arange(1, K + 1)
    grid = np.linspace(0, n / SR, max(8, n // 480)); A = amp(k[:, None] * f, grid[None, :], k[:, None])
    t = np.arange(n) / SR
    fr = f * 2 ** (detune / 1200) * (np.ones(n) if glide is None else 2 ** (glide(t) / 12))
    ph = 2 * np.pi * np.cumsum(fr) / SR
    ph0 = RNG.uniform(0, 2 * np.pi, K) if phase is None else np.full(K, phase)
    out = np.zeros(n)
    for i in range(K):
        if A[i].max() < 1e-4: continue
        out += np.sin(k[i] * ph + ph0[i]) * np.interp(t, grid, A[i])
    return out
def lp(f, fc, q=0.8, poles=2):
    r = f / np.maximum(fc, 20); return (1 / np.sqrt((1 - r * r) ** 2 + (r / q) ** 2)) ** (poles / 2)
def flt(x, kind, fc, order=2):
    return sosfilt(butter(order, np.array(fc) / (SR / 2), kind, output='sos'), x, axis=-1)
def bell(x, fc, gain, q=1.0):
    A = 10 ** (gain / 40); w = 2 * np.pi * fc / SR; al = np.sin(w) / (2 * q)
    b = [1 + al * A, -2 * np.cos(w), 1 - al * A]; a = [1 + al / A, -2 * np.cos(w), 1 - al / A]
    return lfilter(np.array(b) / a[0], np.array(a) / a[0], x, axis=-1)

# ———— 乐器：f 频率，d 按多久（秒），v 力度 0–1 → 单声道
def bass(f, d, v, bright=1.0, slap=False):
    n = int((d + 0.08) * SR)
    fc = lambda t: 160 + (900 + 1500 * v) * bright * np.exp(-t / 0.09) + 260 * bright
    x = additive(f, n, lambda F, t, k: (1 / k) * (1 - 0.35 * (k % 2 == 0)) * lp(F, fc(t), 1.6, 3), phase=0)
    t = np.arange(n) / SR
    x = np.tanh(1.8 * x * env(n, 0.003, 0.25, 0.6, 0.06, d)) * 0.7 + 0.75 * np.sin(2 * np.pi * f * t) * env(n, 0.004, 0.5, 0.75, 0.07, d)
    if slap: x += 0.35 * flt(RNG.standard_normal(n), 'bandpass', (1800, 5200)) * np.exp(-t / 0.006) * v
    return x * v
def sub(f, d, v):
    n = int((d + 0.12) * SR); t = np.arange(n) / SR
    x = np.sin(2 * np.pi * f * t) + 0.22 * np.sin(4 * np.pi * f * t) + 0.08 * np.sin(6 * np.pi * f * t)
    return np.tanh(1.3 * x) * env(n, 0.006, 0.9, 0.7, 0.1, d) * v
def epiano(f, d, v):
    n = int((d + 0.35) * SR); t = np.arange(n) / SR
    body = np.sin(2 * np.pi * f * t + (0.9 * v + 0.25) * np.exp(-t / 0.7) * np.sin(2 * np.pi * f * t))
    tine = np.sin(2 * np.pi * f * t + 0.55 * v * np.exp(-t / 0.09) * np.sin(2 * np.pi * 14 * f * t)) if f * 14 < 20000 else body
    return (0.7 * body + 0.3 * tine) * env(n, 0.002, 1.1, 0.25, 0.3, d) * v
def stab(f, d, v, open_=1.0):
    n = int((d + 0.12) * SR); out = np.zeros(n)
    fc = lambda t: 350 + (2600 * v * open_) * np.exp(-t / 0.11) + 500 * open_
    for c in (-9, 0, 8): out += additive(f, n, lambda F, t, k: (1 / k) * lp(F, fc(t), 1.1, 4), detune=c)
    return out / 3 * env(n, 0.003, 0.22, 0.45, 0.1, d) * v
def pad(f, d, v, fc=1100):
    n = int((d + 0.6) * SR); out = np.zeros(n)
    for c in (-12, -4, 5, 11): out += additive(f, n, lambda F, t, k: (1 / k) * lp(F, fc * (0.75 + 0.35 * np.sin(1.3 * t)), 0.7, 4), detune=c)
    return out / 4 * env(n, 0.18, 2, 0.85, 0.55, d) * v
def organ(f, d, v):
    n = int((d + 0.05) * SR); t = np.arange(n) / SR; out = 0
    for r, a in ((0.5, .6), (1, 1), (1.5, .55), (2, .6), (3, .3), (4, .22)): out = out + a * np.sin(2 * np.pi * f * r * t + 0.25 * np.sin(2 * np.pi * 6.4 * t))
    return np.tanh(0.9 * out) * env(n, 0.002, 0.3, 0.6, 0.04, d) * v * 0.6
VOWEL = {'a':((800,1150,2900),(1,.55,.22)), 'e':((420,1950,2600),(1,.45,.25)), 'i':((300,2300,3000),(1,.35,.22)), 'o':((450,800,2830),(1,.5,.1)), 'u':((325,700,2530),(1,.35,.05))}
def talk(f, d, v, say='ae', glide=0.0):
    """会说话的合成器：泛音按嘴型滤，从第一个元音滑到第二个"""
    n = int((d + 0.06) * SR); (fa, ga), (fb, gb) = VOWEL[say[0]], VOWEL[say[-1]]
    def amp(F, t, k):
        u = np.clip(t / min(0.16, d * 0.7), 0, 1); u = u * u * (3 - 2 * u); y = 0
        for i in range(3):
            c = fa[i] + (fb[i] - fa[i]) * u; g = ga[i] + (gb[i] - ga[i]) * u; w = 90 + 0.06 * c
            y = y + g / (1 + ((F - c) / w) ** 2)
        return (y + 0.05) / k ** 0.35
    vib = lambda t: 0.16 * np.sin(2 * np.pi * 5.6 * t) * np.clip((t - 0.16) / 0.2, 0, 1) - glide * np.exp(-t / 0.035)
    x = additive(f, n, amp, phase=0, glide=vib)
    return x / (np.abs(x).max() + 1e-9) * env(n, 0.008, 0.6, 0.8, 0.05, d) * v
def lead(f, d, v, glide=0.0, bright=1.0):
    n = int((d + 0.07) * SR); vib = lambda t: 0.14 * np.sin(2 * np.pi * 5.8 * t) * np.clip((t - 0.18) / 0.2, 0, 1) - glide * np.exp(-t / 0.03)
    fc = lambda t: 900 + 3600 * v * bright * np.exp(-t / 0.22) + 900 * bright
    x = additive(f, n, lambda F, t, k: (1 / k) * (0.35 + 0.65 * (k % 2)) * lp(F, fc(t), 1.2, 3), phase=0, glide=vib) + 0.5 * additive(f, n, lambda F, t, k: (1 / k) * lp(F, fc(t), 1.0, 3), detune=7, glide=vib)
    return np.tanh(1.2 * x) * env(n, 0.004, 0.5, 0.75, 0.06, d) * v
def hum(f, d, v, glide=0.0):
    """圆的、闷的，像隔着门哼的一句：主要是最低那个音，高处一概没有"""
    n = int((d + 0.16) * SR); vib = lambda t: 0.10 * np.sin(2 * np.pi * 4.8 * t) * np.clip((t - 0.25) / 0.3, 0, 1) - glide * np.exp(-t / 0.05)
    x = additive(f, n, lambda F, t, k: k ** -1.3 * lp(F, 700 + 500 * v * np.exp(-t / .3), .7, 4), phase=0, glide=vib) + .5 * additive(f, n, lambda F, t, k: k ** -1.6 * lp(F, 900 + 0 * t, .7, 4), detune=9, glide=vib)
    t = np.arange(n) / SR; breath = flt(RNG.standard_normal(n), 'bandpass', (500, 1600)) * .035
    return (x / (np.abs(x).max() + 1e-9) + breath) * env(n, 0.022, 0.7, 0.7, 0.15, d) * v
def mallet(f, d, v):
    n = int(0.7 * SR); t = np.arange(n) / SR
    return (np.sin(2 * np.pi * f * t) * np.exp(-t / 0.28) + 0.4 * np.sin(2 * np.pi * 3.93 * f * t) * np.exp(-t / 0.05) + 0.15 * np.sin(2 * np.pi * 9.2 * f * t) * np.exp(-t / 0.018)) * np.minimum(1, t / 0.001) * v
def guitar(f, d, v, mute=0.0):
    """拨弦：噪声灌进一条回环。mute 越大越闷"""
    n = int((d + 0.12) * SR); N = max(4, int(SR / f)); ex = np.zeros(n)
    ex[:N] = flt(RNG.uniform(-1, 1, N), 'low', 3500 + 5000 * v); g = 0.994 - 0.10 * mute
    a = np.zeros(N + 2); a[0] = 1; a[N] = -g / 2; a[N + 1] = -g / 2
    x = lfilter([1], a, ex); x -= flt(x, 'low', 90)
    return bell(x, 1800, 4) * env(n, 0.001, 1.5, 0.6, 0.03, d) * v

# ———— 鼓
def kick(v=1, f0=52, punch=1.0, long=0.24):
    n = int(0.42 * SR); t = np.arange(n) / SR
    f = f0 + 190 * punch * np.exp(-t / 0.018) + 40 * np.exp(-t / 0.07)
    x = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-(t / long) ** 1.5)
    x = np.tanh(2.1 * x) + 0.25 * flt(RNG.standard_normal(n), 'high', 2500) * np.exp(-t / 0.003)
    return x * v
def clap(v=1):
    n = int(0.3 * SR); t = np.arange(n) / SR; e = np.zeros(n)
    for i, s in enumerate((0, .011, .021, .031)): e += np.where(t >= s, np.exp(-(t - s) / (0.007 if i < 3 else 0.075)), 0) * (0.8 if i < 3 else 1)
    return flt(RNG.standard_normal(n), 'bandpass', (900, 6500)) * e * v * 0.55
def snare(v=1, f=196):
    n = int(0.28 * SR); t = np.arange(n) / SR
    tone = np.sin(2 * np.pi * (f * t + 7 * (1 - np.exp(-t / 0.012)))) * np.exp(-t / 0.055)
    return np.tanh(1.5 * (0.75 * tone + 0.6 * flt(RNG.standard_normal(n), 'high', 1500) * np.exp(-t / 0.075))) * v
def hat(v=1, long=0.03):
    n = int(max(0.09, long * 6) * SR); t = np.arange(n) / SR; x = 0
    for f in (2.01, 3.16, 4.17, 5.44, 6.79, 8.21): x = x + np.sign(np.sin(2 * np.pi * 1000 * f * t + f))
    x = flt(x / 6 + 0.7 * RNG.standard_normal(n), 'high', 7200, 4)
    return x * np.exp(-t / long) * v * 0.4
def shaker(v=1):
    n = int(0.09 * SR); t = np.arange(n) / SR
    return flt(RNG.standard_normal(n), 'bandpass', (5200, 11500)) * np.minimum(1, t / 0.018) * np.exp(-np.maximum(0, t - 0.018) / 0.02) * v * 0.5
def rim(v=1):
    n = int(0.08 * SR); t = np.arange(n) / SR
    return (np.sin(2 * np.pi * 1720 * t) * np.exp(-t / 0.008) + 0.6 * np.sin(2 * np.pi * 510 * t) * np.exp(-t / 0.012)) * v * 0.8
def crash(v=1):
    n = int(1.9 * SR); t = np.arange(n) / SR
    return flt(RNG.standard_normal(n), 'high', 4200) * np.exp(-t / 0.5) * v * 0.3
def riser(d, v=1):
    n = int(d * SR); t = np.arange(n) / SR; u = t / d; x = RNG.standard_normal(n); y = np.zeros(n); B = 1200; zi = None
    for i in range(0, n, B):
        s = butter(2, np.array((300 + 5200 * u[i] ** 2, 900 + 9000 * u[i] ** 2)) / (SR / 2), 'bandpass', output='sos')
        zi = np.zeros((s.shape[0], 2)) if zi is None else zi; y[i:i + B], zi = sosfilt(s, x[i:i + B], zi=zi)
    return y * u ** 2 * v * 0.6

# ———— 我们自己的声音
import os
A = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../Assets/Game/Resources/sound/')
def tape(name):
    b = open(A + name + '.bytes', 'rb').read(); ch = int.from_bytes(b[22:24], 'little'); r = int.from_bytes(b[24:28], 'little')
    x = np.frombuffer(b[44:], '<i2').astype(float) / 32768; x = x.reshape(-1, ch).mean(1)
    assert r == SR; return x
HITS, STEPS = tape('hits'), tape('steps')
SMASH = [(0.0613, .3966), (.4801, .8276), (.9071, 1.2326), (1.3149, 1.6553)]
NET = [(7.3865, 7.7109), (7.8558, 8.192), (8.3284, 8.6419), (8.7806, 9.1003)]
SQUEAK = [(3.0961, 3.3961), (3.4261, 3.6175), (3.6475, 3.7964), (4.2707, 4.4765)]
def cut(x, r, early=0.002, v=1):
    y = x[int((r[0] - early) * SR):int(r[1] * SR)].copy(); m = int(0.02 * SR); y[-m:] *= np.linspace(1, 0, m); return y / (np.abs(y).max() + 1e-9) * v
def smash(i=0, v=1): return cut(HITS, SMASH[i % 4], v=v)
def net(i=0, v=1): return cut(HITS, NET[i % 4], v=v)
def squeak(i=0, v=1, bend=None):
    y = cut(STEPS, SQUEAK[i % 4], .004, v)
    if bend is None: return y
    n = len(y); p = np.cumsum(np.interp(np.linspace(0, 1, n), np.linspace(0, 1, len(bend)), bend)); p = p[p < n - 1]; return np.interp(p, np.arange(n), y)

# ———— 混音
class Mix:
    def __init__(s, bpm, bars, swing=0.0, tail=2.0):
        s.bpm, s.bars, s.swing = bpm, bars, swing; s.cell = 60 / bpm / 4; s.n = int(bars * 16 * s.cell * SR); s.N = s.n + int(tail * SR); s.bus = {}
        s.log = []
    def at(s, bar, cell): return (bar * 16 + cell + (s.swing if cell % 2 == 1 else 0)) * s.cell
    def put(s, bus, x, sec, gain=1.0, pan=0.0, what=None):
        b = s.bus.setdefault(bus, np.zeros((2, s.N))); i = int(round(sec * SR)); x = x[:max(0, s.N - i)]; a = (pan + 1) * np.pi / 4
        b[0, i:i + len(x)] += x * gain * np.cos(a) * 1.414; b[1, i:i + len(x)] += x * gain * np.sin(a) * 1.414
        s.log.append((sec, bus, len(x) / SR))
    def roll(s, bus, bar, row, make, gain=1.0, pan=0.0, jitter=0.0):
        """一小节十六格：x 重、o 轻、- . 空"""
        for c, m in enumerate(row.replace(' ', '')):
            if m in 'xo': s.put(bus, make(1.0 if m == 'x' else 0.45), s.at(bar, c) + RNG.uniform(0, jitter), gain, pan)
    def line(s, bus, bar, row, play, gain=1.0, pan=0.0, legato=0.92, octave=0):
        """音名 = 响，- = 拉住，. = 停，! = 这个音重一点"""
        t = row.split(); i = 0
        while i < len(t):
            if t[i] in '.-': i += 1; continue
            j = i + 1
            while j < len(t) and t[j] == '-': j += 1
            v = 1.0 if '!' in t[i] else 0.8; f = hz(t[i].strip('!')) * 2 ** octave; a, b = s.at(bar, i), s.at(bar, 0) + j * s.cell
            s.put(bus, play(f, (b - a) * legato, v), a, gain, pan); i = j
def verb(x, long=1.4, dark=5000, pre=0.012):
    n = int(long * SR); t = np.arange(n) / SR; ir = RNG.standard_normal((2, n)) * np.exp(-t * 6.9 / long); ir = flt(flt(ir, 'low', dark), 'high', 260); ir /= np.sqrt((ir ** 2).sum(1, keepdims=True)); p = int(pre * SR)
    y = np.stack([fftconvolve(x[c], ir[c])[:x.shape[1]] for c in (0, 1)]); return np.concatenate([np.zeros((2, p)), y[:, :-p]], 1)
def pong(x, sec, back=0.42, dark=3800, times=6):
    d = int(sec * SR); y = np.zeros_like(x); m = flt(x.mean(0), 'low', dark); g = 1
    for i in range(1, times + 1):
        if d * i >= x.shape[1]: break
        g *= back if i > 1 else 0.7; y[i % 2, d * i:] += m[:-d * i] * g
    return y
def duck(n, hits, depth=0.7, back=0.22):
    g = np.ones(n); t = np.arange(int(back * 1.6 * SR)) / SR; shape = 1 - depth * np.exp(-(t / (back * 0.55)) ** 1.6)
    for h in hits:
        i = int(h * SR); m = min(len(shape), n - i)
        if m > 0: g[i:i + m] = np.minimum(g[i:i + m], shape[:m])
    return uniform_filter1d(g, 200)
def chorus(x, depth=0.0022, rate=0.7, mix=0.5):
    n = x.shape[1]; t = np.arange(n); out = x.copy()
    for c in (0, 1):
        d = (0.009 + depth * np.sin(2 * np.pi * rate * t / SR + c * 1.8)) * SR; out[c] += mix * np.interp(t - d, t, x[c])
    return out / (1 + mix * 0.7)
def glue(x, thr=-16, ratio=2.5, atk=0.012, rel=0.14):
    p = np.sqrt(uniform_filter1d((x ** 2).mean(0), int(0.01 * SR)) + 1e-12); db = 20 * np.log10(p); over = np.maximum(0, db - thr) * (1 - 1 / ratio)
    a = np.exp(-1 / (rel * SR)); sm = np.maximum(over, lfilter([1 - a], [1, -a], over)); a2 = np.exp(-1 / (atk * SR)); sm = lfilter([1 - a2], [1, -a2], sm); return x * 10 ** (-sm / 20)
def kweight(x):
    y = lfilter([1.53512485958697, -2.69169618940638, 1.19839281085285], [1, -1.69065929318241, 0.73248077421585], x, axis=-1); return lfilter([1, -2, 1], [1, -1.99004745483398, 0.99007225036621], y, axis=-1)
def lufs(x):
    y = kweight(x); w = int(0.4 * SR); h = w // 4; e = np.array([(y[:, i:i + w] ** 2).mean(1).sum() for i in range(0, y.shape[1] - w, h)]); L = -0.691 + 10 * np.log10(e + 1e-12); g = e[L > -70]; r = -0.691 + 10 * np.log10(g.mean()) - 10; return -0.691 + 10 * np.log10(e[(L > -70) & (L > r)].mean())
def limit(x, top=0.86):
    p = maximum_filter1d(np.abs(x).max(0), int(0.006 * SR)); g = np.minimum(1, top / (p + 1e-9)); g = uniform_filter1d(np.minimum(g, maximum_filter1d(g, 1)), int(0.006 * SR)); g = np.minimum(g, 1); return np.clip(x * g, -top - .03, top + .03)
def master(x, target=-16, warm=1.15):
    # 手机喇叭放不出最低那截：收一点，把中间和上面提起来
    x = flt(x, 'high', 34); x = bell(x, 48, -5, .8); x = bell(x, 900, 3.5, .6); x = bell(x, 2600, 4, .7); x = x + 0.55 * flt(x, 'high', 5200, 1); x = glue(x); x = np.tanh(warm * x / (np.abs(x).max() + 1e-9) * 1.3) if warm else x
    for _ in range(3): x = limit(x * 10 ** ((target - lufs(x)) / 20))
    return x
def save(path, x):
    import wave
    y = (np.clip(x.T, -1, 1) * 32767).astype('<i2')
    with wave.open(path, 'wb') as w: w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(y.tobytes())
