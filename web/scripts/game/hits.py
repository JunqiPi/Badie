"""击球声：把第一视角片子的声音库里点过头的单拍击球拼成 public/game/hits.flac；球馆的回声另存 public/game/hall.flac。
这些声音是照真实比赛量出来的数字合成的，不是录音。每一声是连着的一下：挥拍的风声慢慢起来、碰球、收住。
响度、长短都照库里原样，不去低频、不压、不裁。同一类里几声差一点点，轮着放。

用法：python hits.py <声音库目录> <输出目录> [回声.npy]    打印每一段在哪（贴到 src/game/audio.ts 的 CLIPS：[开始, 碰球, 结束]）"""
import json, subprocess, sys, wave
import numpy as np

SR, PAD = 48000, 0.02
PICK = {
    'smash': 'smash/a smash/b smash/c smash/d',
    'kill': 'drive/kill',
    'clear': 'clear/3a clear/4a clear/3b clear/4c clear/3e clear/4b',
    'drive': 'drive/2a drive/2b',
    'drop': 'drop/2a drop/2b drop/2c',
    'net': 'net/4a net/4b net/4c net/4d',
    'block': 'block/3a block/4a block/3b block/4b',
    'serve': 'serve/1a serve/3a serve/1b serve/3b',
}


def read(path):      # 24 位单声道
    with wave.open(path) as w:
        assert (w.getframerate(), w.getnchannels(), w.getsampwidth()) == (SR, 1, 3), path
        b = np.frombuffer(w.readframes(w.getnframes()), np.uint8).reshape(-1, 3)
    return (np.pad(b, ((0, 0), (1, 0))).copy().view('<i4')[:, 0] / 2 ** 31).astype(float)


def flac(x, path):
    x = x.reshape(len(x), -1)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', str(x.shape[1]), '-i', '-', '-sample_fmt', 's16', '-compression_level', '12', '-map_metadata', '-1', '-fflags', '+bitexact', '-flags:a', '+bitexact', path], input=x.astype('<f4').tobytes(), check=True)


lib = {q['file'][:-4]: q for q in json.load(open(sys.argv[1] + '/ok.json'))}
out, table, at = [], {}, 0
for kind, names in PICK.items():
    table[kind] = []
    for name in names.split():
        x, i = read(f'{sys.argv[1]}/{name}.wav'), lib[name]['i']
        on = np.flatnonzero(np.abs(x) > 2e-5)
        a, b = on[0], on[-1] + 1
        table[kind].append([round(float(at + v) / SR, 4) for v in (0, i - a, b - a)])
        out += [x[a:b], np.zeros(int(PAD * SR))]
        at += b - a + int(PAD * SR)
flac(np.concatenate(out), sys.argv[2] + '/hits.flac')
print(f'{at / SR:.1f} s')
if len(sys.argv) > 3:
    r = np.load(sys.argv[3])[:int(1.25 * SR)]
    r = r * np.r_[np.ones(len(r) - 9600), np.cos(np.linspace(0, np.pi / 2, 9600)) ** 2][:, None]
    k = .97 / np.abs(r).max()
    flac(r * k, sys.argv[2] + '/hall.flac')
    print(f'hall gain {1 / k:.5f}')
print('\n'.join(f'  {k}: {v},' for k, v in table.items()).replace("'", ''))
