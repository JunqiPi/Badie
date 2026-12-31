"""裙子的裁片：站着不动时裙身是什么轮廓、褶子落在哪。

轮廓是照一条做得好看的及臀百褶裙量出来的（SHAPE），以腰的半宽为 1：
前面几乎直着垂，后面先贴着臀斜出去、过了臀才慢慢往下，两侧像 A 字。
一圈一样的齿或者一样的花瓣看着就是一把硬伞，所以褶子宽窄、深浅、从哪开始都不一样。
布多长是定死的：往外走得多的那一面，裙边自然就高一点。"""
import numpy as np
from scipy.spatial import ConvexHull
TZ = -.048
# 从腰到裙边走了几成；两侧、前面、后面各比腰上多出多少（腰的半宽是 1）
SHAPE = np.array([[0, .12, .23, .33, .44, .55, .65, .76, .86, 1.], [0, .07, .23, .37, .465, .55, .643, .71, .745, .78], [0, .02, .056, .10, .13, .15, .16, .172, .185, .20], [0, .05, .16, .29, .39, .48, .57, .65, .72, .80]])

def tape(f, y, A):
    """身体在这个高度外面绷一圈皮尺，每个角度离中线多远"""
    x, z = np.meshgrid(np.arange(-.24, .24, .003), np.arange(-.22, .14, .003)); q = np.c_[x.ravel(), np.full(x.size, y), z.ravel()]; q = q[f(q) < 0][:, [0, 2]] - [0, TZ]
    h = ConvexHull(q); d = np.c_[np.sin(A), np.cos(A)]; return np.min(np.where(d @ h.equations[:, :2].T > 1e-9, -h.equations[:, 2] / np.maximum(d @ h.equations[:, :2].T, 1e-9), 9), 1)

def cutout(f, top=.966, long=.320, wide=1., back=1., front=1., gap=.012, folds=(), depth=.0, tilt=.10, cols=160, rows=25, full=2.25):
    """f 是身体。wide/front/back：两侧、前、后张开的比例。
    folds：[(在一圈的第几成, 半宽几成, 深浅, 从多高开始)]，往里收的软褶。返回 (rows, cols, 3)，每行从正前面开始往左边转"""
    a = np.arange(cols) / cols; A = a * 2 * np.pi; s, c = np.sin(A), np.cos(A); u = np.linspace(0, 1, rows); body = np.array([tape(f, y, A) for y in top - long * u]); waist = body[0] + gap * .45
    w0 = waist[cols // 4]; f0, b0 = waist[0], waist[cols // 2]; grow = [np.interp(u, SHAPE[0], q) for q in SHAPE[1:]]; grow = [np.convolve(np.r_[2 * g[0] - g[2:0:-1], g, 2 * g[-1] - g[-2:-4:-1]], [.1, .2, .4, .2, .1], 'valid') for g in grow]
    W, F, B = w0 * (1 + wide * grow[0]), f0 + w0 * front * grow[1], b0 + w0 * back * grow[2]
    oval = (np.abs(s / W[:, None]) ** full + np.abs(c / np.where(c > 0, F[:, None], B[:, None])) ** full) ** (-1 / full); k = np.clip(u / .22, 0, 1)[:, None]; k = k * k * (3 - 2 * k); r = waist * (1 - k) + oval * k
    room = np.maximum.accumulate(body, 0) + gap * (.45 + .55 * np.clip(u / .3, 0, 1))[:, None]; d = r - room; r = room + .5 * (d + np.sqrt(d * d + .006 ** 2)) - .003 * (1 - k)
    for at, half, deep, start in folds:
        q = (a - at + .5) % 1 - .5; g = np.clip((u - start) / (1 - start), 0, 1)[:, None] ** 1.15; r = r - depth * deep * g * (np.exp(-(q / half) ** 2) - .42 * np.exp(-(q / (half * 2.1)) ** 2))
    r = np.maximum(r, room - gap * .4); step = long / (rows - 1); y = np.zeros_like(r); y[0] = top - tilt * c * r[0]; y[1:] = y[0] - np.cumsum(np.sqrt(np.maximum(step ** 2 - np.diff(r, axis=0) ** 2, (step * .5) ** 2)), 0)
    y = y - (y[-1] - y[-1].mean()) * .30 * (u ** 2)[:, None]; return np.stack([s * r, y, TZ + c * r], -1)

CUTS = dict(pleat=dict(front=1.6), swing=dict(wide=1.08, back=1.12, front=2.5, depth=.086, folds=[(.088, .019, .90, .16), (.200, .022, .62, .30), (.300, .018, .80, .22), (.395, .020, 1.0, .14), (.492, .021, .70, .28), (.588, .018, 1.0, .16), (.685, .021, .74, .26), (.795, .020, .58, .34), (.918, .020, 1.0, .20)]))
if __name__ == '__main__':
    # 在 web/ 下跑：python scripts/game/drape.py [名字…]，存进 scripts/game/drape.npz（单位：十分之一毫米）
    import sys, os
    import pop as p
    f = lambda P: np.minimum(p.leg(P), p.belly(P)); to = 'scripts/game/drape.npz'; out = dict(np.load(to)) if os.path.exists(to) else {}
    for n in sys.argv[1:] or CUTS:
        R = cutout(f, **CUTS[n]); out[n] = np.round(R * 1e4).astype(np.int16); print(n)
        for i in (0, 6, 12, 18, 24): print('  往下%3d%%' % (i / 24 * 100), 'y %.3f' % R[i, :, 1].mean(), '半宽 %.3f 前 %.3f 后 %.3f' % (np.ptp(R[i, :, 0]) / 2, R[i, :, 2].max(), R[i, :, 2].min()))
    np.savez_compressed(to, **out)
