"""脚步声：把第一视角片子里用的那批落脚声挑出干净的，拼成 public/game/steps.flac。
这些声音是照真实比赛量出来的能量、用随机噪声重新合成的，不是录音切片。带说话节奏的、一声里有两下的、闷得像敲木头的都不要。
每一声都调到同样响（头 30 毫秒 -20 dB），放的时候再按落脚轻重定响度。

用法：python steps.py <落脚声.npz> <输出目录>    npz 里 x0、x1… 是 48 kHz 单声道，voice 是每一声像不像人声（0–1）
打印每一段在哪（贴到 src/game/audio.ts 的 STEPS：[开始, 落地, 结束]）"""
import subprocess, sys
import numpy as np
from scipy.signal import butter, sosfilt, sosfiltfilt

SR, PAD, TOUCH = 48000, 0.02, 0.010
MOST = {'soft': 8, 'firm': 10, 'grip': 8}

z = np.load(sys.argv[1])
high = butter(2, 320, 'high', fs=SR, output='sos')
rumble = butter(2, 110, 'high', fs=SR, output='sos')
found = {k: [] for k in MOST}
seen = set()
for i in range(len(z['voice'])):
    x = z[f'x{i}'].astype(float)
    F = np.abs(np.fft.rfft(x * np.hanning(len(x)), 16384)) ** 2
    f = np.fft.rfftfreq(16384, 1 / SR)
    low, mid, top = (F[(f >= a) & (f < b)].sum() for a, b in ((60, 300), (300, 2000), (2000, 12000)))
    bright, thud = 10 * np.log10(top / (low + mid)), low / (low + mid + top)
    e = np.convolve(sosfiltfilt(high, x) ** 2, np.ones(240) / 240, 'same')
    t = int(TOUCH * SR)
    level = 10 * np.log10(e[t:t + int(.03 * SR)].mean() + 1e-12)
    d = 10 * np.log10(e / e.max() + 1e-9)
    peak = int(e.argmax())
    tail = d[peak + int(.012 * SR):-2400]
    again = (tail - np.minimum.accumulate(tail)).max() if len(tail) else 0
    twice = len(tail) and ((tail - np.minimum.accumulate(tail) > 8) & (tail > -14)).any()      # 落下去又起来，听着是两下
    if z['voice'][i] > .56 or thud > .88 or peak > int(.045 * SR) or twice or level < -46 or (round(level, 2), len(x)) in seen:
        continue
    seen.add((round(level, 2), len(x)))
    kind = 'grip' if bright > -1.5 else 'firm' if level > -33 else 'soft'
    # 越像“一下”越靠前：没有第二下、起得快
    found[kind].append((again + max(0, thud - .6) * 20 + 10 * z['voice'][i], x, level, bright, thud))
out, at = [], 0
print('const STEPS = {')
for kind, L in found.items():
    row = []
    for _, x, level, bright, thud in sorted(L, key=lambda q: q[0])[:MOST[kind]]:
        y = sosfilt(rumble, x) * 10 ** ((-20 - level) / 20)
        y = np.clip(y, -.98, .98)
        row.append([round((at + v) / SR, 4) for v in (0, int(TOUCH * SR), len(y))])
        out += [y, np.zeros(int(PAD * SR))]
        at += len(y) + int(PAD * SR)
        print(f'// {kind} 本来 {level:.0f} dB 亮 {bright:.0f} 低音 {thud:.2f} 峰 {np.abs(y).max():.2f} {len(y) / 48:.0f}ms', file=sys.stderr)
    print(f'  {kind}: {row},')
print('};')
y = np.concatenate(out)
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-sample_fmt', 's16', '-compression_level', '12', '-map_metadata', '-1', '-fflags', '+bitexact', '-flags:a', '+bitexact', sys.argv[2] + '/steps.flac'], input=y.astype('<f4').tobytes(), check=True)
