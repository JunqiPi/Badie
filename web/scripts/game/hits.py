"""击球声：把一批合成好的单拍击球剪齐、去掉低频、拉到同样响，拼成一个文件 public/game/hits.flac，
同时打印每一段在哪儿（贴到 src/game/audio.ts 的 CLIPS）。这些声音是照真实比赛量出来的数字合成的，不是录音。

用法：python hits.py <lib.pkl> <输出.flac>"""
import pickle, subprocess, sys
import numpy as np
from scipy.signal import butter, resample_poly, sosfiltfilt

SR, PAD = 32000, 0.03
PICK = {  # 每一类用哪几条：片段编号、击球时刻
    'smash': ['S20/3.52', 'S17/2.44', 'S23/3.88', 'O16/3.54', 'O18/3.67', 'O25/5.47', 'O24/4.50', 'O22/2.60', 'O21/3.89'],
    'clear': ['S16/2.34', 'S18/2.54', 'S24/3.37', 'O29/9.73', 'O22/6.02', 'S28/5.30', 'S29/6.34'],
    'lift': ['S17/5.53', 'O28/7.63', 'O12/8.40', 'O20/8.99', 'S20/10.67', 'S18/4.04', 'O20/2.32'],
    'net': ['S12/11.68', 'O20/11.66', 'S20/1.56', 'O28/5.95', 'S20/6.79'],
}
LONG = {'smash': .42, 'clear': .36, 'lift': .3, 'net': .24}
lib = pickle.load(open(sys.argv[1], 'rb'))
wave = next(k for k in ('x', 'y', 'w', 'wave', 'sig') if k in lib[0])
rate = next((lib[0][k] for k in ('sr', 'fs') if k in lib[0]), 48000)
find = lambda name: min((q for q in lib if q['who'] + str(q['r']) == name.split('/')[0]), key=lambda q: abs(q['h'] - float(name.split('/')[1])))
high = butter(3, 150, 'high', fs=SR, output='sos')
out, table, at = [], {}, 0
for kind, names in PICK.items():
    table[kind] = []
    for name in names:
        q = find(name); assert abs(q['h'] - float(name.split('/')[1])) < .03, name
        x = np.asarray(q[wave], float); x = x.mean(-1) if x.ndim > 1 else x
        x = sosfiltfilt(high, resample_poly(x, SR // 1000, rate // 1000))
        env = np.abs(x); peak = env.argmax(); hit = peak
        # 起音：往回找到只剩峰值 6% 的地方
        while hit > 0 and env[max(0, hit - 24):hit + 1].max() > .06 * env[peak]: hit -= 1
        a = hit - int(.004 * SR); x = x[max(0, a):a + int(LONG[kind] * SR)]; x = np.r_[np.zeros(max(0, -a)), x]
        n = len(x); fade = int(.06 * SR); x[-fade:] *= np.cos(np.linspace(0, np.pi / 2, fade)) ** 2; x[:32] *= np.linspace(0, 1, 32)
        # 一样响：按最响的 40 毫秒算
        w = int(.04 * SR); loud = np.sqrt(np.convolve(x ** 2, np.ones(w) / w, 'valid').max()); x = x / loud
        table[kind].append([round(at / SR, 4), round(n / SR, 3)]); out += [x, np.zeros(int(PAD * SR))]; at += n + int(PAD * SR)
y = np.concatenate(out); y *= .97 / np.abs(y).max()
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-sample_fmt', 's16', '-compression_level', '12', '-map_metadata', '-1', '-fflags', '+bitexact', '-flags:a', '+bitexact', sys.argv[2]], input=y.astype('<f4').tobytes(), check=True)
print(f'{at / SR:.1f} s'); print('\n'.join(f'  {k}: {v},' for k, v in table.items()).replace("'", ''))
