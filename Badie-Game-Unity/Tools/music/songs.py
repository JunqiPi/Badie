# 五首背景音乐，同一句主旋律（D F G A | C A）：大厅、比赛、赛末点、成绩、抽奖。126 拍，D 小调，全部自己写谱、自己合成。
#   python songs.py lobby 出去的文件夹        （要 numpy、scipy；出 wav，再用 ffmpeg 压成 ogg）
# 比赛和赛末点一样长、一样的拍子，游戏里换的时候接着往下放。比赛那首不放主旋律，也不放 1000 赫兹以上的长音：那里是击球声的位置
import sys, os
import numpy as np
import synth as s
from synth import Mix, hz, SR
CH = [["A3", "C4", "D4", "F4"], ["G3", "A3", "D4", "E4"], ["G3", "C4", "E4"], ["F3", "A3", "C4", "E4"]]
BA = ["A#1 - - - . . A#1 . . . . A#1 - - . .", "C2 - - - . . C2 . . . . C2 - - . .", "A1 - - - . . A1 . . . . A1 - - . .", "D2 - - - . . D2 . . . . A1 - C2 . ."]
TH = ["D4 . F4 . G4 . A4 - - - . . C5! - . .", "A4 - - . G4 - - . . . . . E4 . G4 .", "A4 . . . . . C5! - - . A4 . G4 . E4 .", "F4 - - - - . . . . . . . . . . .",
      "D4 . F4 . G4 . A4 - - - . . D5! - . .", "C5 - - . A4 - G4 - . . . . A4 . C5 .", "E5! - - . D5 . C5 . . . A4 . C5 . . .", "D5 - - - - - . . . . . . . . . ."]
AN = {3: ". . . . . . . . A4 . . C5 . . D5 .", 7: ". . . . . . . . A4 . F4 . D4 . A3 .", 1: ". . . . . . . . . . D5 . . . . .", 5: ". . . . . . . . . . E5 . . . . ."}
# 第二段：同一句倒过来往下走，唱得更少
LOW = ["A4 - - . G4 . F4 - - . . . . . D4 .", "E4 - - - . . . . G4 . E4 . . . . .", "C4 . . . D4 . E4 - - . . . G4 . . .", "D4 - - - - - . . . . . . . . . .",
       "A4 - - . G4 . F4 - - . . . D4 . F4 .", "G4 - - - . . . . A4 . G4 . . . . .", "E4 . G4 . A4 . C5! - - . . . A4 . . .", "D4 - - - - - . . . . . . . . . ."]
count = 0
def sing(f, d, v):
    global count; count += 1
    x, y = s.hum(f, d, v, .5 if count % 4 == 0 else 0), s.epiano(f, d, v * .5); n = max(len(x), len(y)); return np.pad(x, (0, n - len(x))) + .5 * np.pad(y, (0, n - len(y)))
def chord(m, bus, bar, cells, notes, play, length, gain=1, spread=.5, strum=.006, v=.8):
    for c, w in cells:
        for i, n in enumerate(notes): m.put(bus, play(hz(n), length, v * w), m.at(bar, c) + i * strum, gain / len(notes) ** .5, spread * (2 * i / max(1, len(notes) - 1) - 1))
def drums(m, b, kicks, quiet=False, hats=True, four=False):
    row = "x . . . x . . . x . . . x . . ." if four else "x . . . . . . . . . x . . . . ." if b % 2 == 0 else "x . . . . . . x . . x . . . . ."
    for c, q in enumerate(row.split()):
        if q == 'x': kicks.append(m.at(b, c)); m.put('kick', s.kick(1, 48, .9, .26), m.at(b, c), .8 if quiet else 1)
    for c in (4, 12): m.put('clap', s.clap(.9), m.at(b, c), .5 if quiet else 1); m.put('ours', s.net(b + c // 4), m.at(b, c), 1, -.15)
    if hats: m.roll('hat', b, "x . o x . o x . o x . o x . o ." if not quiet else ". . x . . . x . . . x . . . x .", lambda v: s.hat(v, .024), 1, .3)
    m.put('rim', s.rim(.6), m.at(b, 7), 1, -.5); m.put('rim', s.rim(.4), m.at(b, 15), 1, .5)
def lobby():
    m = Mix(126, 32, .22, 3); k_ = []
    for b in range(32):
        k = b % 4; part = b // 4
        quiet = part in (3, 6) or b in (0, 1); drums(m, b, k_, quiet)
        m.line('sub', b, BA[k], s.sub, legato=.95); chord(m, 'pad', b, [(0, 1)], CH[k], lambda f, d, v: s.pad(f, d, v, 1250), 1.75, spread=.9, strum=0); chord(m, 'keys', b, [(3, .9), (10, .6)], CH[k][-3:], s.epiano, .3, strum=.012)
        if part in (1, 2): 
            m.line('lead', b, TH[b - 4], sing)
            if AN.get(b - 4): m.line('bell', b, AN[b - 4], s.mallet, 1, .45)
        elif b in (12, 13): m.line('bell', b, TH[b - 12], s.mallet, 1, .2)
        elif part in (4, 5): m.line('lead', b, LOW[b - 16], sing)
        elif part == 6 and k in (0, 2): m.line('bell', b, TH[4 + k], s.mallet, .8, .2)
        elif part == 7: m.line('lead', b, TH[4 + k], sing)
        if k == 3 and part in (0, 2, 3, 5, 6): m.put('ours', s.squeak(b, .7, [1, 1.5, .8]), m.at(b, 14), .6, .4)
    for a in (3, 15, 27): m.put('fx', s.riser(m.cell * 16, .7), m.at(a, 0))
    m.put('fx', s.crash(.6), m.at(4, 0)); m.put('fx', s.crash(.45), m.at(16, 0))
    return m, k_, dict(kick=(.50, 0, 0), clap=(.40, 0, .3), ours=(.16, 0, .2), rim=(.16, 0, .3), hat=(.17, 0, .03), sub=(.29, .5, 0), pad=(.32, .55, .25), keys=(.36, .3, .3), lead=(.52, .15, .3), bell=(.17, .2, .4), fx=(.18, .4, .3))
def match(hot=False):
    m = Mix(126, 16, .22, 3); k_ = []
    for b in range(16):
        k = b % 4; drums(m, b, k_, not hot and b % 8 > 5, hot or b % 8 > 1, hot)
        m.line('sub', b, BA[k] if not hot else ["A#1 . A#1 . . A#1 . A#1 . A#1 . . A#1 . A#1 .", "C2 . C2 . . C2 . C2 . C2 . . C2 . C2 .", "A1 . A1 . . A1 . A1 . A1 . . A1 . A1 .", "D2 . D2 . . D2 . D2 . D2 . . C2 . C2 ."][k], s.sub, legato=.9)
        chord(m, 'pad', b, [(0, 1)], CH[k][:3], lambda f, d, v: s.pad(f, d, v, 620), 1.7, spread=.95, strum=0, v=.7)
        if not hot and b in (3, 7, 11): m.put('rim', s.rim(.5), m.at(b, 13), 1, .4)
        if hot:
            # 绷着的一串：同一个音不放，底下的和弦在换
            m.line('pluck', b, ["D4 . . D4 . . D4 . . D4 . . F4 . D4 .", "D4 . . D4 . . D4 . . D4 . . G4 . E4 ."][b % 2], lambda f, d, v: s.guitar(f, .09, v, .55), 1, .35); m.roll('shake', b, "x o o x o o x o x o o x o o x o", s.shaker, 1, -.35, .003)
            if k == 3: m.put('fx', s.riser(m.cell * 16, .6), m.at(b, 0))
    return m, k_, dict(kick=(.46, 0, 0), clap=(.22 if hot else .13, 0, .3), ours=(.07, 0, .2), rim=(.18, 0, .3), hat=(.12, 0, .03), shake=(.10, 0, 0), sub=(.34, .5, 0), pad=(.30, .55, .25), pluck=(.50, .2, .25), fx=(.13, .4, .3))
def result():
    m = Mix(126, 16, .22, 3); k_ = []
    for b in range(16):
        k = b % 4; drums(m, b, k_, True, b % 8 > 1)
        m.line('sub', b, BA[k], s.sub, legato=.95); chord(m, 'pad', b, [(0, 1)], CH[k], lambda f, d, v: s.pad(f, d, v, 1100), 1.75, spread=.9, strum=0); chord(m, 'keys', b, [(0, .9), (6, .6), (11, .5)], CH[k], s.epiano, .35, strum=.018)
        if b % 8 < 4: m.line('bell', b, TH[k] if b < 8 else TH[4 + k], s.mallet, 1, .15)
    return m, k_, dict(kick=(.42, 0, 0), clap=(.20, 0, .3), ours=(.10, 0, .2), rim=(.16, 0, .3), hat=(.13, 0, .03), sub=(.29, .5, 0), pad=(.32, .5, .25), keys=(.46, .25, .3), bell=(.20, .15, .4))
def draw():
    m = Mix(126, 8, .22, 3); k_ = []
    run = ["D4 . A4 . . F4 . . D5 . A4 . . F4 . .", "D4 . A4 . . G4 . . E5 . A4 . . G4 . .", "C4 . G4 . . E4 . . C5 . G4 . . E4 . .", "C4 . F4 . . E4 . . A4 . F4 . . E4 . A4"]
    for b in range(8):
        k = b % 4
        for c in (0, 10): k_.append(m.at(b, c)); m.put('kick', s.kick(.8, 48, .7, .22), m.at(b, c))
        for c in (4, 12): m.put('ours', s.net(b + c // 4), m.at(b, c), 1, -.15); m.put('rim', s.rim(.7), m.at(b, c), 1, .2)
        m.line('sub', b, BA[k], s.sub, legato=.95); chord(m, 'pad', b, [(0, 1)], CH[k], lambda f, d, v: s.pad(f, d, v, 900), 1.8, spread=.95, strum=0); m.line('bell', b, run[k], s.mallet, .8, .3 if b % 2 else -.3); m.roll('shake', b, ". . x . . o . . x . . o . . x .", s.shaker, 1, -.4)
    return m, k_, dict(kick=(.42, 0, 0), ours=(.16, 0, .3), rim=(.14, 0, .3), shake=(.12, 0, .1), sub=(.29, .5, 0), pad=(.36, .5, .3), bell=(.26, .15, .4))
ALL = dict(lobby=lobby, match=match, point=lambda: match(True), result=result, draw=draw)
def render(name):
    m, kicks, parts = ALL[name]()
    for bus, a in (('lead', .42), ('bell', .5), ('keys', .35), ('pluck', .3)):
        if bus in m.bus: m.bus[bus] = m.bus[bus] + a * s.pong(m.bus[bus], m.cell * 3, .5)
    m.bus['pad'] = s.chorus(m.bus['pad']); out = np.zeros((2, m.N)); wet = np.zeros((2, m.N))
    for bus, (gain, dep, send) in parts.items():
        if bus not in m.bus: continue
        x = m.bus[bus] * gain; x = x * s.duck(m.N, kicks, dep) if dep else x; out += x; wet += x * send
    out += s.verb(wet, 2.2, 4600)
    # 结尾的余音叠回开头，放两遍一起压，取第二遍：接缝听不出来
    loop = out[:, :m.n].copy(); tail = out[:, m.n:]; loop[:, :tail.shape[1]] += tail
    return s.master(np.concatenate([loop, loop], 1), -16)[:, m.n:]
if __name__ == '__main__':
    name, to = sys.argv[1], sys.argv[2]; y = render(name); s.save(os.path.join(to, name + '.wav'), y)
    j = np.abs(np.diff(np.concatenate([y[:, -200:], y[:, :200]], 1), axis=1)).max(0); print(name, f"{y.shape[1] / SR:.2f} 秒 {s.lufs(y):.1f} LUFS 最响 {np.abs(y).max():.2f} 接缝跳 {j[199]:.4f}（旁边最大 {np.delete(j, 199).max():.4f}）")
