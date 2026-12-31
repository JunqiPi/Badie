"""裙子垂下来是什么样：真的裁一块布，腰上钉住，让它自己落下来搭在胯、臀和大腿上。
不是画一个圆锥：布往哪儿撑、哪儿垂直往下掉、褶子落在哪儿，都是解出来的。

布的规矩（位置约束，一步一步解）：竖着拉不长；横着拉不长但可以挤（挤了就成褶）；斜着有一点劲；
折得太急有一点劲（布越硬，褶越少越大）；最后一定在身体外面。"""
import numpy as np
from scipy.spatial import ConvexHull
TZ = -.048

def girth(f, y):
    """身体在这个高度外面绷一圈皮尺有多长"""
    x, z = np.meshgrid(np.arange(-.24, .24, .003), np.arange(-.22, .14, .003)); q = np.c_[x.ravel(), np.full(x.size, y), z.ravel()]; q = q[f(q) < 0][:, [0, 2]]
    h = q[ConvexHull(q).vertices]; return np.sqrt(((h - np.roll(h, 1, 0)) ** 2).sum(1)).sum()

def tape(f, y, A):
    """皮尺那一圈，每个角度离中线多远"""
    x, z = np.meshgrid(np.arange(-.24, .24, .003), np.arange(-.22, .14, .003)); q = np.c_[x.ravel(), np.full(x.size, y), z.ravel()]; q = q[f(q) < 0][:, [0, 2]] - [0, TZ]
    h = ConvexHull(q); d = np.c_[np.sin(A), np.cos(A)]; return np.min(np.where(d @ h.equations[:, :2].T > 1e-9, -h.equations[:, 2] / np.maximum(d @ h.equations[:, :2].T, 1e-9), 9), 1)

def drape(f, top=.966, long=.300, flare=.35, ease=.05, bend=.10, reach=2, cols=160, rows=25, waves=(), steps=900, gap=.0065, tilt=.10, seed=3):
    """f 是身体。flare：过了胯以后每往下一米，一圈多出 2π·flare 米布（1 差不多是整圆裙）。
    waves：[(角度, 宽, 深)]，一开始先推出来的几道褶，让它从那儿起褶。返回 (rows, cols, 3)"""
    A = np.arange(cols) / cols * 2 * np.pi; ys = np.linspace(top, top - long, rows); d = top - ys; g = np.array([girth(f, y) for y in ys]); g = np.maximum.accumulate(g); hip = np.argmax(g > g.max() - .004)
    G = g * (1 + ease) + 2 * np.pi * flare * np.clip(d - d[hip] * .55, 0, None); step = long / (rows - 1)
    base = np.array([tape(f, y, A) for y in ys]); base = np.maximum.accumulate(base, 0); wave = sum((dep * np.exp(-((np.angle(np.exp(1j * (A - a)))) / w) ** 2) for a, w, dep in waves), np.zeros(cols))
    per = lambda r: np.sqrt((np.diff(np.c_[r * np.sin(A), (r * np.sin(A))[:, :1]], axis=1)) ** 2 + (np.diff(np.c_[r * np.cos(A), (r * np.cos(A))[:, :1]], axis=1)) ** 2).sum(1)
    gaps = gap * (.45 + .55 * np.clip(d / .10, 0, 1)); room = np.repeat(gaps[1:], cols)   # 腰上贴着，过了胯才留余量
    r = base + gaps[:, None]; r = r * (np.maximum(G, per(r)) / per(r))[:, None] + wave * (d / long)[:, None] ** 1.2
    P = np.stack([np.sin(A) * r, np.repeat(ys[:, None], cols, 1) - tilt * np.cos(A) * r * np.linspace(1, .55, rows)[:, None], TZ + np.cos(A) * r], -1); P0 = P[0].copy(); O = P.copy()
    H = G / cols; H[0] = per(r[:1])[0] / cols
    cs = np.arange(cols); even, odd = cs[::2], cs[1::2]
    def pull(a, b, L, k, only=0):
        """only=1：只管拉长，不管挤短"""
        e = b - a; l = np.sqrt((e * e).sum(-1, keepdims=True)) + 1e-9; s = (l - L) / l * k
        if only: s = np.maximum(s, 0)
        return e * s
    hz = H[:, None, None]
    for t in range(steps):
        v = (P - O) * .985; O = P.copy(); P = P + np.clip(v, -.004, .004); P[..., 1] -= 9.8 * (1 / 240) ** 2 * 2.5
        for it in range(6):
            for s in (even, odd): b = (s + 1) % cols; m = pull(P[:, s], P[:, b], hz, .5, 1); P[:, s] += m; P[:, b] -= m
            # 挤可以，挤到不剩一半就顶住；隔一格的不让折得太急
            for s in (even, odd): b = (s + 1) % cols; m = np.minimum(0, 1) + pull(P[:, s], P[:, b], hz * .62, .25); e = np.sqrt(((P[:, b] - P[:, s]) ** 2).sum(-1, keepdims=True)) < hz * .62; P[:, s] += m * e; P[:, b] -= m * e
            for o in range(2 * reach):
                s = np.concatenate([cs[o + i::2 * reach] for i in (0,)]); b = (s + reach) % cols; e = P[:, b] - P[:, s]; l = np.sqrt((e * e).sum(-1, keepdims=True)) + 1e-9; m = e * np.minimum((l - reach * hz * .90) / l, 0) * bend * .5; P[:, s] += m; P[:, b] -= m
            for i in range(rows - 1):
                m = pull(P[i], P[i + 1], step, 1. if i == 0 else .5)
                if i: P[i] += m; P[i + 1] -= m
                else: P[1] -= m
            m = pull(P[:-1], np.roll(P[1:], -1, 1), np.sqrt(step ** 2 + hz[1:] ** 2), .06); P[:-1] += m; P[1:] -= np.roll(m, 1, 1)
            m = pull(np.roll(P[:-1], -1, 1), P[1:], np.sqrt(step ** 2 + hz[1:] ** 2), .06); P[:-1] += np.roll(m, 1, 1); P[1:] -= m
            P[0] = P0
        if t % 2 == 0 or t > steps - 20:
            q = P[1:].reshape(-1, 3); w = f(q); h = w < room
            if h.any():
                z = q[h]; n = np.stack([f(z + e) - f(z - e) for e in np.eye(3) * 8e-4], 1); n /= np.sqrt((n * n).sum(1, keepdims=True)) + 1e-9; q[h] = z + n * (room[h] - w[h])[:, None]; P[1:] = q.reshape(rows - 1, cols, 3)
                o = O[1:].reshape(-1, 3); o[h] += (q[h] - o[h]) * .6; O[1:] = o.reshape(rows - 1, cols, 3)
    return P

CUTS = dict(pleat=dict(long=.292, flare=.44, bend=.9, reach=4, gap=.019), swing=dict(long=.300, flare=.60, bend=.5, reach=5, gap=.012))
if __name__ == '__main__':
    # 在 web/ 下跑：python scripts/game/drape.py [名字…]，存进 scripts/game/drape.npz（单位：十分之一毫米）
    import sys, os, time
    import pop as p
    f = lambda P: np.minimum(p.leg(P), p.belly(P)); to = 'scripts/game/drape.npz'; out = dict(np.load(to)) if os.path.exists(to) else {}
    for n in sys.argv[1:] or CUTS:
        t = time.time(); R = drape(f, **CUTS[n]); out[n] = np.round(R * 1e4).astype(np.int16); rad = np.hypot(R[..., 0], R[..., 2] - TZ); print(n, f'{time.time() - t:.0f} 秒')
        for i in (0, 6, 12, 18, 24): print('  y %.3f' % R[i, :, 1].mean(), '半径 %.3f–%.3f 均 %.3f' % (rad[i].min(), rad[i].max(), rad[i].mean()))
    np.savez_compressed(to, **out)
