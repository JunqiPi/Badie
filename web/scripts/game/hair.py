"""头发：每块刘海、后发一个小文件，放在 public/game/hair/。随便哪块刘海都能配随便哪块后发：
后发自己先盖满整个头皮（薄薄一层），刘海盖住前半个头顶；没有刘海时，后发带的 top 那一块才画出来。
用法：python hair.py <athlete.bin> <输出目录> [front-comma back-long …]   不写名字就全做
做完跑一次 styles.mjs，重拍捏人界面里的小图。加新款：这里加一个函数，features.ts 的列表末尾加名字"""
import os, sys, zlib
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from hairlib import *

BODY, OUT = sys.argv[1:3]; ONLY = sys.argv[3:]
K = Skull(BODY); C = K.c
rng = np.random.default_rng(1)
FRONTS, BACKS = {}, {}
def front(f): FRONTS[f.__name__.strip('_')] = f; return f
def back(f): BACKS[f.__name__.strip('_')] = f; return f
R = lambda a, b: rng.uniform(a, b)
at = lambda az, el, h=0.: C + ray(az, el) * (K(ray(az, el)) + h)[..., None] if np.ndim(az) or np.ndim(el) else C + ray(az, el) * (K(ray(az, el)) + h)

# ———— 朝外的方向。头上按头心算；披下来的部分按脖子那根竖轴算
def out(X): return nz(X - C)
def outl(X):
    v = np.asarray(X, float) - C; k = sm((X[..., 1] - 1.60) / .09)[..., None]; r = np.stack([X[..., 0], 0 * X[..., 0] + .012, X[..., 2] + .012], -1); return nz(nz(v) * k + nz(r) * (1 - k))

# ———— 发际线：方位角 → 仰角
LINE = ([0, 18, 34, 46, 54, 62, 69, 76, 84, 92, 104, 114, 126, 150, 180], [26.5, 27.5, 26.5, 22, 14, 5, -10, -13, 2, 9, 7, -10, -27, -38, -41])
line = lambda az: ip(np.abs(az), *LINE)
def cap(m, thick, edge=LINE, n=52, rows=(0, .05, .16, .34, .56, .78), z=.45, lo=.0008, ao=.40, span=180, rim=.25):
    """贴着头皮的底层：一束一束中间漏出来的是它，不是头皮。span < 180 只盖前面那一片"""
    a = np.linspace(-span, span, n + 1); a = a[:-1] if span == 180 else a; k = len(a); T = []; X = []; P = []; e0 = ip(np.abs(a), *edge)
    for i, r in enumerate((None, *rows)):
        e = e0 + (90 - e0) * (r or 0); o = ray(a, e); t = -.0015 if r is None else np.array([thick(x, y) for x, y in zip(a, e)]) * (sm(r / .30) * (1 - rim) + rim) + lo; X.append(C + o * (K(o) + t)[:, None]); P.append(np.stack([0 * a + (1 if i < 2 else .25), 0 * a + (ao - .06 if i < 2 else ao), 0 * a + z, 0 * a], 1))
    X.append(at(0, 90, thick(0, 90) + lo)[None]); P.append(np.array([[.25, ao, z, 0]])); L = len(rows) + 1
    for i in range(L - 1):
        for j in range(k if span == 180 else k - 1): q = (j + 1) % k; T += [(i * k + j, i * k + q, i * k + k + q), (i * k + j, i * k + k + q, i * k + k + j)]
    T += [((L - 1) * k + j, (L - 1) * k + (j + 1) % k, L * k) for j in range(k if span == 180 else k - 1)]
    X = np.concatenate(X); T = np.array(T); N = normals(X, T)
    if (N * (X - C)).sum() < 0: T = T[:, ::-1]
    A = np.full(len(X), .8); A[:2 * k] = 0; A[2 * k:3 * k] = .4; m.add(X, nz(X - C), T, np.concatenate(P), A); return m

# ———— 长一束：从发根按发流走，碰到头、耳朵、肩膀就让开
def grow(p, d, L, flow, off, steps=36, stiff=.72, ears=True, body=True, gap=.006, wild=0.):
    p = np.array(p, float); d = nz(np.array(d, float)); Q = [p.copy()]; ds = L / steps
    for i in range(steps):
        t = (i + 1) / steps; o = nz(p - C); d = nz(d * stiff + flow(p, o, t) * (1 - stiff)); p = p + d * ds; v = p - C; r = np.linalg.norm(v); o = v / r; low = K(o) + off(t, *angles(o))
        if r < low and p[1] > 1.52: p = C + o * low
        if body and p[1] < 1.72: p = clear(p, gap, ears)
        d = nz(p - Q[-1]); Q.append(p.copy())
    return np.array(Q)
def path(*pts, n=26, low=.004):
    """过几个 (az, el, 离头皮多远) 的点画一条光滑的线；中间不许陷进头里"""
    P = spline([at(*q) if len(q) == 3 else np.array(q[0], float) for q in pts], n); v = P - C; r = np.linalg.norm(v, axis=1); o = v / r[:, None]; k = P[:, 1] > 1.56; r = np.where(k, np.maximum(r, K(o) + low), r); return C + o * r[:, None]
DOWN = np.array([0, -1., 0])
def around(o, c): return nz(c * -1 + o * (o @ c))           # 从 c 那一点往外散开
def tan(o, v): return nz(v - o * (v @ o))
WHORL = ray(180, 66)                                         # 发旋

def vol(top, f, s, b):
    """头发多厚（米）：头顶、前、侧、后；后三样各是 仰角 −30、0、25、50 四个数"""
    E = [-30, 0, 25, 50, 90]; f, s, b = [np.array([*x, top]) for x in (f, s, b)]
    def h(az, el): a = np.abs(az); u = sm(a / 90) if a < 90 else 1 - sm((a - 90) / 90); w = f if a < 90 else b; return ip(el, E, w * (1 - u) + s * u)
    return h


# ———————————————— 后发
VS = vol(.036, (.008, .013, .024, .033), (.006, .011, .021, .030), (.006, .018, .031, .034))
def short_rows(m, V, L=1., tip=1., n=(9, 5, 13, 13, 9), w=1., open_=False):
    """一层压一层的短发：先铺后颈，再耳朵上面，再往上"""
    fl = lambda k: lambda p, o, t: nz(around(o, WHORL) + DOWN * k + ray(180, 0) * .15)
    def one(az, el, L_, w_, h_, k, lift, inn=.007):
        p = at(az, el, V(az, el) - inn); o = nz(p - C); d = around(o, WHORL); a = R(.9, 1.1); q = grow(p, d + R(-.12, .12) * np.cross(o, d), L_ * L * a, fl(k), lambda t, A, E: V(A, E) * (1 - .55 * t ** 2) + (lift + .003) * t ** 3 * tip - inn * (1 - t) ** 2, ears=False, body=False); lock(m, q, w_ * w * R(.9, 1.12), h_, out, 8, z=R(0, 1), keep=.34, roll=R(-.12, .12))
    for az in np.linspace(118, 242, n[0]): one(az, 2, .070, .0165, .0065, .35, .003)
    for s in (-1, 1):
        for az in np.linspace(76, 116, n[1]): one(s * az, 32, .060 + .010 * (az > 100), .0150, .0065, .30, .004)
    for az in np.linspace(96, 264, n[2]): one(az + R(-3, 3), 28, .080, .0190, .0080, .25, .005)
    for az in np.linspace(72, 288, n[3]): one(az + R(-3, 3), 52, .080, .0205, .0085, .15, .006)
    for az in np.linspace(60, 300, n[4]): one(az + R(-3, 3), 72, .074, .0205, .0090, .05, .005, .017)
# ———————————————— 刘海。每块都自带前半个头顶，发根埋在发旋那儿，和后发接得上
VF = lambda a, e: ip(e, [10, 30, 50, 75, 90], [.012, .019, .030, .037, .036]) * ip(abs(a), [0, 60, 90], [1, .95, .80])
def frontcap(m, thick=lambda a, e: VF(a, e) - .011, span=84): return cap(m, lambda a, e: max(.002, thick(a, e)) * sm((span + 5 - abs(a)) / 28 + .10), span=span, n=30, rows=(0, .06, .2, .42, .7))
def y2el(az, y):
    """额头上某个高度对应的仰角"""
    e = np.linspace(-45, 60, 106); return float(ip(y, at(az, e, .010)[:, 1], e))
def fall(m, az, y, sway=0., top=(178, 76), w=.0175, h=.0085, puff=0., z=None, n=9, lift=.010, mid=52, twist=0., **k):
    """从发旋落到额头上一点（az, y）；sway：末尾往哪边拐（度）"""
    e = y2el(az, y); a0 = az * .55 + sway * -.10; P = path((top[0] if abs(az) < 1 else np.sign(az) * 150, top[1], .006), (a0, 78, VF(0, 80) + puff - .004), (az * .86 - sway * .5, mid, VF(az, mid) + puff), (az - sway * .55, (mid + e) / 2 + 4, VF(az, 25) + puff * .7), (az + sway * .5, e, lift)); lock(m, P, w, h, out, n, z=R(0, 1) if z is None else z, keep=.34, roll=[0, 0, twist], **k)
def sides(m, y=1.690, w=.0145, both=(-1, 1), az=(66, 76), back=.0, lift=.006):
    """鬓角：耳朵前面那两束，盖住刘海和后发的接缝"""
    for s in both:
        for i, a in enumerate(az): P = path((s * 150, 78, .004), (s * (a + 24), 64, .021), (s * (a + 6), 38, VF(a, 38) - .003), (s * a, 14, .011), (s * (a - 2 + back * 8), y2el(s * a, y + .012 * i), lift)); lock(m, P, w, .0070, out, 9, z=R(0, 1), keep=.34, wp=([0, .2, .5, .75, .92, 1], [.30, .80, 1, .74, .36, 0]))
@front
def crumb():
    """碎刘海（微分碎盖）：从发旋往前盖下来，末尾长短不一，刚到眉毛"""
    m = Mesh(); frontcap(m); sides(m, 1.678)
    for az, y, sw, w in ((-60, 1.700, -8, .0185), (-36, 1.706, 10, .0195), (-10, 1.703, -9, .0190), (16, 1.708, 9, .0190), (42, 1.702, -8, .0190), (62, 1.696, 6, .0175)): fall(m, az, y, sw, w=w)
    for az, y, sw, w in ((-49, 1.692, 9, .0125), (-24, 1.690, -10, .0135), (3, 1.688, 8, .0130), (29, 1.692, -11, .0130), (53, 1.690, 9, .0120)): fall(m, az, y, sw, w=w, puff=.004, lift=.013, twist=R(-.35, .35))
    for az, y, sw, w in ((-40, 1.716, -10, .0085), (-3, 1.720, 11, .0080), (36, 1.717, 10, .0085)): fall(m, az, y, sw, w=w, puff=.008, lift=.017, h=.006)
    return dict(parts=dict(hair=m))
@front
def curtain():
    """中分：从正中的分线鼓起来往两边落，发尾贴着颧骨往里收"""
    m = Mesh(); frontcap(m)
    for s in (-1, 1):
        for e0, p, tip, w in ((80, (46, 60, .042), (78, 1.686), .0205), (66, (42, 50, .042), (69, 1.672), .0210), (52, (38, 41, .040), (59, 1.660), .0215), (40, (31, 32, .034), (50, 1.668), .0190), (32, (20, 27, .024), (40, 1.686), .0135)):
            a, y = tip; P = path((s * 1.5, e0, .010), (s * p[0] * .45, e0 * .82 + 9, p[2] - .002), (s * p[0], p[1], p[2]), (s * (a - 3), (y2el(a, y) + p[1]) / 2, .020), (s * (a - 5), y2el(a, y), .008)); lock(m, P, w * R(.95, 1.05), .0088, out, 11, z=R(0, 1), keep=.34, roll=[0, -s * .12, s * .25])
    return dict(parts=dict(hair=m))
def swept(m, part, big, small, W=.020):
    """偏分：part 分线的方位角，big / small 两边各几束 (分线上的仰角, 中间点, 末尾点…)"""
    for s, rows in ((-1, big), (1, small)):
        for e0, w, *pts in rows: P = path((part + s * 1.5, e0, .010), *pts); lock(m, P, w * R(.96, 1.04), .0088, out, 11, z=R(0, 1), keep=.34, roll=[0, -s * .10, s * .22])
@front
def side():
    """三七侧分：一大片斜着盖过额头，另一边别到耳后"""
    m = Mesh(); frontcap(m); t = lambda a, y: y2el(a, y)
    swept(m, 26, ((80, .0205, (-30, 72, .040), (-66, 44, .032), (-78, t(-76, 1.684), .009)), (68, .0215, (-14, 62, .044), (-55, 36, .034), (-71, t(-71, 1.672), .010)), (56, .0220, (-6, 52, .044), (-44, 27, .034), (-62, t(-62, 1.672), .012)), (45, .0210, (0, 42, .040), (-34, 19, .030), (-52, t(-52, 1.682), .013)), (36, .0175, (8, 33, .030), (-20, 16, .025), (-40, t(-40, 1.692), .014)), (31, .0105, (12, 27, .022), (-8, 15, .021), (-25, t(-25, 1.702), .016))),
          ((78, .0200, (62, 62, .036), (84, 38, .027), (98, 16, .010)), (62, .0200, (56, 50, .034), (78, 28, .022), (92, 10, .008)), (46, .0190, (50, 38, .022), (70, 18, .013), (82, 0, .006)), (34, .0140, (44, 28, .015), (60, 14, .010), (71, -8, .005))))
    return dict(parts=dict(hair=m))
@front
def blunt():
    """齐刘海：一刀平，两边各留一缕长的"""
    m = Mesh(); frontcap(m)
    for i, az in enumerate(np.linspace(-58, 58, 9)): fall(m, az, 1.6925 + .0012 * (i % 2), 0, w=.0165, h=.0075, wp=BLUNT, lift=.012, n=9)
    for s in (-1, 1):
        for a, y, w in ((72, 1.640, .0135), (64, 1.652, .0120)): P = path((s * 150, 78, .004), (s * 96, 64, .020), (s * (a + 6), 34, .017), (s * a, 8, .013), (s * (a - 1), y2el(a, y + .02), .011), (s * (a - 5), y2el(a, y), .008)); lock(m, P, w, .0070, out, 9, z=R(0, 1), keep=.34, wp=([0, .2, .6, .9, 1], [.8, 1, 1, .72, .30]))
    return dict(parts=dict(hair=m))
@front
def airy():
    """空气刘海：薄薄几缕，看得见额头；两边长一点修脸"""
    m = Mesh(); frontcap(m)
    for az in np.linspace(-66, 66, 7): fall(m, az, 1.735, 0, w=.0185, h=.0075, lift=.009, mid=56)
    for az, y, sw, w in ((-44, 1.696, -8, .0080), (-30, 1.690, 7, .0092), (-15, 1.694, -6, .0078), (0, 1.688, 6, .0098), (14, 1.693, -7, .0078), (29, 1.690, 7, .0092), (43, 1.697, 8, .0080)): fall(m, az, y, sw, w=w, h=.0055, puff=.001, lift=.013, n=9, wp=([0, .3, .6, .9, 1], [.9, 1, 1, .55, 0]))
    for s in (-1, 1):
        for a, y, w, flick in ((58, 1.660, .0105, 5), (68, 1.625, .0130, 6), (76, 1.648, .0120, 2)): P = path((s * 150, 78, .004), (s * 94, 64, .022), (s * (a + 1), 36, .021), (s * (a - 6), 12, .017), (s * (a - 5), y2el(a, y + .022), .016), (s * (a + flick), y2el(a, y), .012)); lock(m, P, w, .0065, out, 10, z=R(0, 1), keep=.34)
    return dict(parts=dict(hair=m))
@front
def comma():
    """逗号刘海：一大束先鼓起来再往里弯，像个逗号；另一边往后拨"""
    m = Mesh(); frontcap(m); t = lambda a, y: y2el(a, y)
    swept(m, 24, ((80, .0205, (-34, 70, .040), (-68, 42, .032), (-79, t(-76, 1.684), .009)), (66, .0215, (-16, 62, .046), (-58, 36, .038), (-72, 6, .020), (-64, t(-64, 1.676), .012)), (54, .0225, (-6, 52, .048), (-44, 30, .042), (-61, 6, .026), (-42, t(-42, 1.680), .014)), (43, .0215, (2, 43, .043), (-31, 24, .037), (-49, 5, .026), (-22, t(-22, 1.687), .016)), (35, .0165, (8, 34, .032), (-16, 20, .030), (-32, 6, .023), (-6, t(-6, 1.697), .016))),
          ((78, .0200, (62, 64, .038), (86, 42, .029), (102, 20, .011)), (62, .0205, (56, 54, .038), (80, 32, .026), (96, 13, .009)), (47, .0195, (50, 42, .028), (72, 22, .016), (86, 4, .007)), (35, .0145, (44, 32, .021), (61, 18, .013), (73, -8, .005))))
    return dict(parts=dict(hair=m))
@front
def wings():
    """八字刘海：长到颧骨，往外撇"""
    m = Mesh(); frontcap(m)
    for s in (-1, 1):
        for e0, p, tip, w, o_ in ((78, (46, 58, .034), (80, 1.655), .0195, 0), (62, (40, 48, .034), (74, 1.622), .0190, 9), (48, (33, 38, .033), (66, 1.634), .0180, 12), (38, (25, 30, .029), (57, 1.652), .0150, 13), (31, (14, 25, .021), (42, 1.680), .0095, 12)):
            a, y = tip; e = y2el(a, y); P = path((s * 1.2, e0, .008), (s * p[0] * .45, e0 * .82 + 7, p[2] - .003), (s * p[0], p[1], p[2]), (s * (a - 10), (e + p[1]) / 2 - 3, .018), (s * (a - 7), e + 9, .014), (s * (a + o_), e, .016)); lock(m, P, w * R(.95, 1.05), .0078, out, 12, z=R(0, 1), keep=.34, roll=[0, -s * .1, s * .3])
    return dict(parts=dict(hair=m))
def upward(m, rows, stray=()):
    for (e0, azs, w, *pts) in rows:
        for az in azs: a = az + R(-2, 2); q = [(a * f + g, e, h * R(.94, 1.06)) for f, g, e, h in pts]; P = path((a, e0, .002), *q); lock(m, P, w * R(.92, 1.08), .0092, out, 10, z=R(0, 1), keep=.36)
@front
def pomp():
    """飞机头：前面高高梳起来，往后翻"""
    m = Mesh(); frontcap(m, lambda a, e: ip(e, [25, 45, 70, 90], [.010, .024, .024, .018]))
    upward(m, ((66, np.linspace(-64, 64, 6), .0225, (1.02, 6, 76, .038), (1.4, 8, 84, .036), (2.1, 8, 70, .012)), (50, np.linspace(-60, 60, 6), .0230, (.98, 5, 58, .044), (1.05, 9, 72, .050), (1.6, 10, 80, .030)), (39, np.linspace(-56, 56, 6), .0225, (.98, 4, 48, .036), (.96, 9, 62, .054), (1.3, 12, 76, .046))))
    upward(m, ((27, np.linspace(-47, 47, 6), .0210, (1.0, 1, 35, .014), (.98, 4, 45, .038), (.98, 10, 59, .058), (1.05, 16, 71, .058)), ))
    upward(m, ((27, (-32, -2, 24), .0130, (1.0, 2, 35, .018), (.98, 6, 46, .046), (1.0, 14, 58, .066), (1.0, 22, 67, .070)), ))
    for s in (-1, 1):
        for a, e in ((58, 12), (66, -2), (72, -9)): P = path((s * a, e, .002), (s * (a + 6), e + 14, .014), (s * (a + 20), e + 24, .018), (s * (a + 36), e + 24, .010)); lock(m, P, .0165, .0075, out, 8, z=R(0, 1), keep=.34)
    return dict(parts=dict(hair=m))
@front
def slick():
    """背头：全往后梳，前面掉下来一缕"""
    m = Mesh(); frontcap(m, lambda a, e: ip(e, [25, 45, 70, 90], [.006, .014, .016, .016]))
    upward(m, ((58, np.linspace(-66, 66, 7), .0205, (1.05, 0, 72, .026), (1.6, 0, 80, .024), (2.3, 0, 66, .010)), (29.5, np.linspace(-46, 46, 8), .0180, (1.0, 0, 38, .021), (1.06, 0, 56, .029), (1.3, 0, 72, .025))))
    for s in (-1, 1):
        for a, e in ((56, 14), (63, 4), (69, -6), (75, -11)): P = path((s * a, e, .002), (s * (a + 6), e + 13, .012), (s * (a + 20), e + 22, .016), (s * (a + 38), e + 20, .010)); lock(m, P, .0155, .0072, out, 8, z=R(0, 1), keep=.34)
    for a, y, w in ((-17, 1.692, .0062), (-9, 1.712, .0045)): lock(m, path((-24, 33, .012), (-27, 34, .030), (a - 13, 20, .030), (a - 9, 2, .020), (a, y2el(a, y), .016)), w, .0045, out, 10, z=.8, keep=.34, wp=([0, .3, .6, .9, 1], [.6, 1, .95, .5, 0]))
    return dict(parts=dict(hair=m))
@front
def sweep():
    """长斜刘海：从一边分开，斜着盖过一边眉毛，落到颧骨"""
    m = Mesh(); frontcap(m); t = lambda a, y: y2el(a, y)
    swept(m, 36, ((80, .0205, (-36, 70, .039), (-70, 40, .030), (-80, t(-78, 1.668), .009)), (68, .0215, (-14, 64, .043), (-58, 35, .034), (-74, 2, .018), (-73, t(-73, 1.628), .010)), (57, .0220, (-4, 54, .043), (-46, 30, .036), (-66, 0, .018), (-66, t(-66, 1.622), .012)), (47, .0215, (4, 44, .041), (-34, 25, .034), (-56, 0, .020), (-57, t(-57, 1.634), .014)), (39, .0190, (14, 35, .035), (-20, 21, .030), (-44, 2, .019), (-48, t(-48, 1.652), .015)), (34, .0125, (20, 31, .021), (-6, 21, .019), (-31, 2, .016), (-37, t(-37, 1.674), .015))),
          ((76, .0200, (66, 58, .034), (84, 34, .023), (94, 12, .007)), (58, .0195, (60, 44, .029), (76, 22, .018), (83, 0, .006)), (42, .0165, (54, 30, .017), (66, 12, .011), (73, -10, .006))))
    return dict(parts=dict(hair=m))
@front
def mshape():
    """M 字碎发：中间一束落到眉心，两边各拱一个弯"""
    m = Mesh(); frontcap(m); sides(m, 1.668, az=(68, 77))
    for az, y, sw, w in ((2, 1.668, 11, .0185), (-12, 1.690, -9, .0125), (15, 1.697, 9, .0100)): fall(m, az, y, sw, w=w, puff=.007, lift=.016, n=11, twist=.2)
    for s in (-1, 1):
        for a, y, w, p in ((58, 1.672, .0195, .008), (47, 1.684, .0180, .010), (36, 1.706, .0125, .010)): P = path((s * 120, 78, .006), (s * a * .22, 78, .030), (s * a * .36, 52, .026 + p), (s * a * .62, 34, .022 + p), (s * (a - 2), 14, .020), (s * (a + 3), y2el(a, y), .010)); lock(m, P, w, .0086, out, 11, z=R(0, 1), keep=.34, roll=[0, -s * .1, s * .25])
    return dict(parts=dict(hair=m))
@front
def tendrils():
    """龙须：前面梳开露额头，耳朵前面垂下来两缕"""
    m = Mesh(); frontcap(m, lambda a, e: VF(a, e) * .55)
    for s in (-1, 1):
        for e0, p, tip, w in ((80, (52, 62, .019), (100, 34, .007), .0205), (64, (48, 50, .023), (92, 20, .008), .0205), (50, (42, 40, .022), (84, 10, .007), .0195), (39, (34, 32, .017), (76, 0, .005), .0170), (32, (24, 28, .010), (66, 2, .004), .0130)): P = path((s * 1.5, e0, .006), (s * p[0] * .45, e0 * .84 + 7, p[2] - .004), p[:0] or (s * p[0], p[1], p[2]), (s * (p[0] + tip[0]) / 2, (p[1] + tip[1]) / 2 + 2, .017), (s * tip[0], tip[1], tip[2])); lock(m, P, w, .0082, out, 10, z=R(0, 1), keep=.34)
        for a, y, w, k in ((57, 1.556, .0092, 0), (62, 1.590, .0070, 5)): P = path((s * (a - 14), 30, .008), (s * (a - 7), 22, .024), (s * (a - 1 + k), 2, .017), (s * (a + 2 + k), y2el(a, 1.63), .016), (s * (a - 8 + k), -44, .010 + (1.60 - y) * .1)); lock(m, P, w, .0052, out, 12, z=R(0, 1), keep=.34, wp=([0, .25, .6, .88, 1], [.5, 1, .9, .5, 0]))
    return dict(parts=dict(hair=m))
@front
def spiky():
    """前刺：短，一簇一簇往前上方立着"""
    m = Mesh(); frontcap(m, lambda a, e: ip(e, [25, 45, 70, 90], [.006, .014, .018, .018]))
    for e0, azs, L, f, w in ((78, (-120, -60, 0, 60, 120), .056, .30, .0230), (62, (-74, -46, -16, 14, 44, 72), .060, .45, .0225), (46, (-60, -36, -12, 13, 38, 62), .056, .65, .0205), (30, (-46, -27, -8, 11, 30, 47), .046, .95, .0165)):
        for i, az in enumerate(azs):
            a = az + R(-3, 3); o = ray(a, e0); l = L * (1.12 if i % 2 else .88) * R(.94, 1.06); d = nz(o * .8 + np.array([.26, .28, f])); p = at(a, e0, .003); P = spline([p, p + nz(tan(o, np.array([.1, .1, 1])) * .9 + o * .55) * l * .42, p + d * l], 12); lock(m, P, w, .0115, out, 8, z=R(0, 1), keep=.40, wp=([0, .3, .6, .85, 1], [.80, 1, .74, .36, 0]))
    sides(m, 1.684, w=.0125, lift=.004)
    return dict(parts=dict(hair=m))
@front
def crop():
    """短寸前沿：短短一排，齐齐地搭在额头上半截"""
    V = lambda a, e: ip(e, [20, 35, 60, 90], [.010, .014, .018, .018]); m = Mesh(); frontcap(m, lambda a, e: V(a, e) - .007)
    for e0, azs, tip, w in ((80, np.linspace(-120, 120, 7), 48, .0185), (64, np.linspace(-78, 78, 9), 33, .0170), (50, np.linspace(-64, 64, 10), 19, .0140)):
        for az in azs: a = az + R(-3, 3); b = a * (1 if e0 < 70 else .75) + R(-5, 5); P = path((a, e0, V(a, e0) - .006), (b, (e0 + tip) / 2 + 3, V(a, 45) + .003), (b, tip + R(-3, 3), .010 if e0 < 60 else V(a, tip) + .003)); lock(m, P, w * R(.9, 1.1), .0085, out, 7, z=R(0, 1), keep=.38, wp=([0, .3, .7, .92, 1], [.8, 1, .85, .45, 0]))
    sides(m, 1.690, w=.0120, lift=.003)
    return dict(parts=dict(hair=m))
def curl(m, p, o, r, turn=1., w=.010, h=.0085, n=9, tilt=None, z=None):
    """一个小卷：绕着自己转一圈多，贴在 p，朝外 o"""
    a = nz(np.cross(o, [.02, 1., .01] if tilt is None else tilt)); b = np.cross(o, a); f = R(0, 6.28); t = np.linspace(0, 1, 16); g = f + t * 2 * np.pi * turn * (1 if R(0, 1) < .5 else -1); q = r * ip(t, [0, .35, 1], [1.0, .92, .38])
    P = p + q[:, None] * (np.cos(g)[:, None] * a + np.sin(g)[:, None] * b) + (o * r * 1.1) * (t[:, None] - .35); lock(m, P, w, h, lambda X: nz(X - p + o * r * .7), n, z=R(0, 1) if z is None else z, keep=.40, soft=out, wp=([0, .2, .7, 1], [.55, 1, .9, 0]), cup=0, t0=.35, t1=.9, ao=(.40, .54, .64))
@front
def curls():
    """卷刘海：一个个小卷堆在额头上"""
    m = Mesh(); V = lambda a, e: ip(e, [10, 30, 60, 90], [.014, .020, .028, .030]); frontcap(m, lambda a, e: V(a, e) - .006); D = []
    for el, n, sp in ((8, 7, 50), (22, 8, 66), (38, 8, 76), (55, 7, 84), (73, 5, 100)):
        for i, a in enumerate(np.linspace(-sp, sp, n)): D.append((a + R(-4, 4), el + R(-4, 4)))
    for a, e in D: o = ray(a, e); curl(m, at(a, e, V(a, e)), nz(o + [0, .15 if e > 20 else -.1, 0]), R(.0125, .0165), R(1.05, 1.35), R(.0088, .0108))
    sides(m, 1.678, w=.0120)
    return dict(parts=dict(hair=m))


# ———————————————— 后发。先是没有刘海时露额头的那片头顶（top）
def updo(t, knot, puff=.026, n=8, span=54, w=.0185):
    """往后梳到 knot（方位角、仰角）去"""
    for az in np.linspace(-span, span, n): comb(t, az, line(az) + .5, knot, puff * ip(abs(az), [0, 60], [1, .8]), w)
def comb(m, az, el, knot, puff, w, hk=.012, wp=([0, .12, .3, .6, .85, 1], [.25, .72, 1, .94, .55, .35]), n=10, k=1., z0=0.):
    """从发际线贴着头梳到结上的一束"""
    a, b = ray(az, el), ray(*knot); g = np.arccos(np.clip(a @ b, -1, 1)); t = np.array([0, .12, .3, .55, .8, 1]) * k; o = (np.sin((1 - t) * g)[:, None] * a + np.sin(t * g)[:, None] * b) / np.sin(g); h = np.interp(t, [0, .12, .35, .65, 1], [.0005 + z0 * puff, puff * max(.5, z0 * 2.4), puff * .95, puff * (1 - .15 * z0), hk])
    P = spline(C + o * (K(o) + h)[:, None], 26); lock(m, P, w * R(.92, 1.08), .0075, out, n, z=R(0, 1), keep=.34, wp=wp, t1=.4)
def parted(t, s0=0., puff=.036, low=0.):
    """分开披到两边，别在耳后"""
    for s in (-1, 1):
        for e0, p, tip, w in ((80, (52, 60, 1.), (104, 30, .020), .0215), (65, (48, 48, 1.), (98, 16, .020), .0215), (51, (42, 38, .96), (92, 6, .018), .0210), (39, (34, 30, .80), (84, 0, .015), .0185), (30, (22, 26, .55), (74, -2, .010), .0140)):
            P = path((s0 + s * 1.5, e0, .008), (s0 * .6 + s * p[0] * .45, e0 * .84 + 7, puff * p[2] - .003), (s * p[0], p[1], puff * p[2]), (s * (p[0] + tip[0]) / 2, (p[1] + tip[1]) / 2 + 1, puff * .72), (s * tip[0], tip[1] + low, tip[2])); lock(t, P, w * R(.96, 1.04), .0088, out, 11, z=R(0, 1), keep=.34)
def liftup(t, L=1., w=1.):
    """短发往上、往一边拨开"""
    fl = lambda p, o, t_: tan(o, np.array([.55, .55, -.35 + .2 * t_]))
    for el, azs, l in ((27, np.linspace(-52, 50, 7), .080), (42, np.linspace(-66, 60, 7), .088), (60, np.linspace(-84, 72, 6), .080)):
        for az in azs: p = at(az, el, .002 if el < 35 else .014); q = grow(p, ray(az, el) * .9 + fl(p, nz(p - C), 0), l * L * R(.9, 1.1), fl, lambda t, A, E: .012 + .028 * np.sin(np.pi * min(1, t * 1.1) * .62) * L, body=False); lock(t, q, .0205 * w * R(.9, 1.1), .0095, out, 8, z=R(0, 1), keep=.36)
thin = lambda V, d=.013, least=.003: lambda a, e: max(least, V(a, e) - d)

NEAR = ([0, 18, 34, 46, 54, 60, 66, 72, 80, 86, 92, 104, 114, 126, 150, 180], [26.5, 27.5, 26.5, 22, 12, -4, -15, -20, -18, 2, 7, 5, -12, -29, -40, -43])   # 贴头皮的短发：鬓角留到耳朵前面
def dash(m, p, d, o):
    L = R(.010, .018); lock(m, spline([p, p + d * L * .5 + o * .0014, p + d * L + o * .0008], 6), R(.0013, .0020), .0014, out, 3, z=.45, keep=0, line=0, cup=0, ao=(.05, .05, .05))
def shaven(m, V, dots=46, seed=5):
    """推短的一层：密一点的底子，上面散几笔短毛茬，不然像顶帽子"""
    cap(m, V, NEAR, n=90, rows=(0, .02, .08, .18, .30, .42, .54, .66, .78, .90), z=.45, ao=.58, rim=.6)
    for a, e in scatter(dots, NEAR, 9, seed=seed) + scatter(dots, NEAR, 9, True, seed=seed):
        o = ray(a, e); d = tan(o, around(o, WHORL) + DOWN * .3); p = at(a, e, V(a, e) + .0006); dash(m, p, d, o)
@back
def buzz():
    """寸头：三四毫米，发际线是推子推出来的"""
    m = Mesh(); shaven(m, lambda a, e: .0058); return dict(parts=dict(hair=m))
SHAVE = ([0, 30, 44, 54, 66, 90, 120, 150, 180], [25, 24, 21, 20, 23, 27, 24, 15, 9])        # 推光的上沿，和头皮上画的青茬对着
@back
def fade():
    """两边推短：上面一层层短碎，两鬓和后脑勺是青茬"""
    V = vol(.026, (.010, .012, .018, .024), (.004, .006, .010, .020), (.004, .006, .014, .024)); m = Mesh(); cap(m, thin(V, .009), SHAVE, 40); t = Mesh(); fl = lambda p, o, t: nz(around(o, WHORL) + np.array([.15, -.25, .1]))
    for el, azs, L in ((36, np.linspace(76, 284, 13), .040), (52, np.linspace(72, 288, 11), .056), (70, np.linspace(70, 290, 8), .060)):
        for az in azs: a = az + R(-4, 4); p = at(a, el, V(a, el) - .009); q = grow(p, around(nz(p - C), WHORL), L * R(.85, 1.2), fl, lambda t, A, E: V(A, E) - .008 * (1 - t) ** 2 + .006 * t ** 2, body=False); lock(m, q, .0165 * R(.85, 1.15), .0085, out, 7, z=R(0, 1), keep=.38)
    tufts(t); return dict(parts=dict(hair=m, top=t), shaved=1)
def tufts(t, L=1.):
    """头顶短碎：一簇簇往前上方"""
    for e0, azs, l, f in ((74, (-130, -65, 0, 65, 130), .048, .30), (56, (-76, -46, -15, 16, 48, 76), .050, .45), (40, (-58, -34, -11, 13, 37, 60), .048, .62), (26.5, (-42, -21, 0, 21, 42), .038, .8)):
        for i, az in enumerate(azs): a = az + R(-4, 4); o = ray(a, e0); k = l * L * (1.12 if i % 2 else .9) * R(.92, 1.08); p = at(a, e0, .002); d = nz(o * .62 + np.array([.22, .22, f])); P = spline([p, p + nz(tan(o, np.array([.1, .1, 1])) + o * .55) * k * .45, p + d * k], 12); lock(t, P, .0235, .0115, out, 8, z=R(0, 1), keep=.38, wp=([0, .3, .65, .88, 1], [.85, 1, .72, .34, 0]))
@back
def flat():
    """平头：顶上一刀平，两边推短"""
    def V(a, e): k = float(K(ray(a, e))); se, ce = np.sin(np.radians(e)), np.cos(np.radians(e)); q = np.array([(.0935 - k * se) / max(se, .12), (ip(abs(a), [0, 40, 90, 140, 180], [.082, .087, .082, .097, .099]) - k * ce) / max(ce, .12)]); return max(.0035, float(-np.log(np.exp(-q * 190).sum()) / 190)) if e > 12 else .0035
    m = Mesh(); cap(m, V, NEAR, n=72, rows=(0, .02, .08, .18, .28, .36, .43, .50, .58, .70, .86), ao=.58, z=.2, rim=.6)
    for a, e in scatter(60, NEAR, 9, seed=8):
        if V(a, e) > .012: continue
        o = ray(a, e); d = tan(o, DOWN); p = at(a, e, V(a, e) + .0006); dash(m, p, d, o)
    return dict(parts=dict(hair=m))
@back
def block():
    """两边剃短、上面盖下来（两段式）"""
    V = vol(.037, (.010, .016, .026, .034), (.004, .012, .026, .034), (.004, .012, .031, .038)); m = Mesh(); cap(m, lambda a, e: .0045 + max(0, V(a, e) - .016) * sm((e - 24) / 14)); t = Mesh()
    fl = lambda p, o, t: nz(around(o, WHORL) + DOWN * (.15 + .3 * t))
    for el, azs, L, w in ((44, np.linspace(70, 290, 15), .066, .0195), (62, np.linspace(66, 294, 12), .080, .0210), (76, np.linspace(60, 300, 8), .070, .0215)):
        for az in azs: a = az + R(-3, 3); p = at(a, el, V(a, el) - .014); q = grow(p, around(nz(p - C), WHORL), L * R(.9, 1.12), fl, lambda t, A, E: max(.012, V(A, E) * (1 - .18 * t * t) - .013 * (1 - t) ** 2), ears=False, body=False); lock(m, q, w * R(.9, 1.1), .0090, out, 8, z=R(0, 1), keep=.34, roll=R(-.1, .1))
    liftup(t); return dict(parts=dict(hair=m, top=t))
@back
def short():
    """短碎：一层压一层，盖住后颈，露耳朵"""
    m = Mesh(); cap(m, thin(VS)); short_rows(m, VS); t = Mesh(); liftup(t); return dict(parts=dict(hair=m, top=t))
def share2(k=.045): return lambda X: (lambda r: np.stack([1 - r, r], 1))(sm(X[:, 0] / k * .5 + .5))
@back
def wolf():
    """狼尾：上面短碎，后颈留长，发尾往外翘"""
    V = vol(.039, (.008, .013, .026, .036), (.007, .015, .025, .034), (.006, .018, .033, .038)); m = Mesh(); cap(m, thin(V)); short_rows(m, V, 1.08, 1.4, (0, 0, 11, 12, 9), 1.06); t = Mesh(); parted(t, 14, .038)
    for s in (-1, 1):       # 耳朵后面、鬓角
        for a, y, x, z in ((104, 1.612, .100, -.050), (118, 1.585, .092, -.075)): P = path((s * a, 40, .024), (s * a, 12, .020), (s * a, -10, .015), ((s * x, y + .03, z),), ((s * (x + .012), y, z - .012),)); lock(m, P, .0165, .0085, outl, 10, z=R(0, 1), keep=.34)
    m.free = 1.
    for L, n, y0, w, h in ((0, 5, 1.545, .0185, .006), (1, 7, 1.515, .0185, .015)):
        for i, u in enumerate(np.linspace(-1, 1, n)): k = .012 * (i % 2); x = .066 * u; P = path((180 - u * 58, 22 if L else 5, .020 + h * .5), (180 - u * 54, -8, .013 + h * .6), (180 - u * 50, -28, .008 + h * .7), ((x * 1.02, 1.600, -.084 - h * .7 + .028 * abs(u)),), ((x * 1.1, 1.555, -.103 - h * .7 + .025 * abs(u)),), ((x * 1.28 + R(-.006, .006), y0 + k, -.140 - h + .030 * abs(u)),)); lock(m, P, w * R(.9, 1.1), .0082, outl, 12, z=R(0, 1), keep=.34, wp=([0, .15, .45, .72, .9, 1], [.7, .95, 1, .70, .32, 0]))
    return dict(parts=dict(hair=m, top=t), ropes=[Rope([(0, 1.635, -.112), (0, 1.590, -.112), (0, 1.545, -.128), (0, 1.505, -.150)], .012, 18, .60, 1.6)])
def curtain_fall(m, V, ends, azs, w, inner=False, crown=66, n=12, ear=.012, z0=None, **k):
    """从头顶披下来的一层：头上贴着 V，过了耳朵按 ends(u) 给的几个点落下去。u：−1 右边 … 1 左边"""
    for i, az in enumerate(azs):
        u = (180 - az) / 90; a = az + R(-2, 2); s = np.sign(np.sin(np.radians(a))); d = .012 if inner else 0; side = sm((abs(u) - .55) / .35); e = ends(u, i); P = path((180 - u * 120, crown + (14 if inner else 12), V(az, 80) - (.012 if inner else .026)), (180 - u * 96, crown - 6, V(az, 60) - .001 - d), (a, 40, V(a, 40) - d), (a, 18, V(a, 18) - d + .004 * side), (a, -6, V(a, 0) - d + ear * side), *[(q,) for q in e]); lock(m, P, w * R(.93, 1.07), .0092, outl, n, z=R(0, 1) if z0 is None else z0, keep=.34, **k)
TIPS = ([0, .12, .4, .72, .9, 1], [.7, .95, 1, .86, .46, 0])
@back
def bob():
    """波波头：盖住耳朵，发尾往下巴里扣"""
    V = vol(.037, (.010, .016, .026, .035), (.010, .018, .024, .032), (.008, .021, .032, .035)); m = Mesh(); cap(m, thin(V)); t = Mesh(); parted(t, 12, .038, -4); m.free = 0
    def ends(u, i): g = np.radians(u * 90); f = sm((abs(u) - .5) / .5); y = 1.586 - .020 * f; return ((.121 * np.sin(g), 1.632, -.020 - .110 * np.cos(g) + .012 * f), (.122 * np.sin(g), y + .018, -.018 - .106 * np.cos(g) + .018 * f), (.100 * np.sin(g), y - .008 * (i % 2), -.014 - .090 * np.cos(g) + .024 * f))
    curtain_fall(m, V, lambda u, i: [np.array(q) * [.9, 1, .9] + [0, .008, 0] for q in ends(u, 0)], np.linspace(92, 268, 9), .0200, True, 40); curtain_fall(m, V, ends, np.linspace(74, 286, 15), .0215, wp=([0, .12, .4, .75, .93, 1], [.7, .95, 1, .96, .70, 0]), n=13); return dict(parts=dict(hair=m, top=t))
def fallen(y1, spread=1., out_=0.):
    """披到背上的几个落点：先离开后脑勺，再搭在背上。y1 = 发尾多高"""
    def ends(u, i):
        g = np.radians(np.clip(u, -1, 1) * 86); q = [(.116 * np.sin(g), 1.640, -.018 - .112 * np.cos(g)), (.114 * np.sin(g), 1.580, -.034 - .108 * np.cos(g)), (.106 * u, 1.510, -.095 - .062 * np.cos(g))]
        if y1 < 1.46: q.append((.098 * u * spread, 1.440, -.188 + .026 * u * u))
        if y1 < 1.40: q.append((.092 * u * spread, 1.375, -.206 + .020 * u * u))
        y = y1 + .014 * (i % 3) - .010 * np.cos(g); q.append((.086 * u * spread, y, (-.150 + .045 * abs(u) if y1 > 1.46 else -.206 + .016 * u * u) - out_)); return q
    return ends
LR = lambda ys, x=.052: [Rope([(s * x, y, z) for y, z in ys], .014, 17, .65, 1.6) for s in (-1, 1)]
BACKFALL = ((1.620, -.112), (1.555, -.128), (1.490, -.158), (1.425, -.190), (1.360, -.203), (1.300, -.204))
@back
def lob():
    """齐肩：发尾往里收"""
    V = vol(.037, (.010, .016, .026, .035), (.010, .018, .024, .032), (.008, .021, .032, .035)); m = Mesh(); cap(m, thin(V)); t = Mesh(); parted(t, 0, .038, -4); m.free = 1.
    def ends(u, i): g = np.radians(u * 88); f = sm((abs(u) - .5) / .5); y = 1.508 + .010 * f; return ((.119 * np.sin(g), 1.640, -.020 - .112 * np.cos(g) + .008 * f), (.122 * np.sin(g), 1.585, -.024 - .112 * np.cos(g) + .012 * f), (.118 * np.sin(g), y + .024, -.028 - .118 * np.cos(g) + .012 * f), (.098 * np.sin(g), y - .008 * (i % 2), -.026 - .108 * np.cos(g) + .014 * f))
    curtain_fall(m, V, lambda u, i: [np.array(q) * [.9, 1, .92] + [0, .010, 0] for q in ends(u, 0)], np.linspace(90, 270, 9), .0205, True, 40); curtain_fall(m, V, ends, np.linspace(76, 284, 14), .0220, wp=([0, .12, .4, .75, .93, 1], [.7, .95, 1, .96, .68, 0]), n=14)
    return dict(parts=dict(hair=m, top=t), ropes=[Rope([(s * .026, 1.640, -.100), (s * .028, 1.590, -.110), (s * .028, 1.545, -.118), (s * .026, 1.500, -.116)], .012, 17, .64, 1.4) for s in (-1, 1)], share=share2(.05))
@back
def long():
    """长直：披到背中间"""
    V = vol(.036, (.010, .015, .025, .034), (.009, .017, .023, .031), (.008, .021, .031, .034)); m = Mesh(); cap(m, thin(V)); t = Mesh(); parted(t, 0, .037, -4); m.free = 1.
    curtain_fall(m, V, fallen(1.345, .92), np.linspace(100, 260, 7), .0215, True, 40, n=14, wp=TIPS); curtain_fall(m, V, fallen(1.300), np.linspace(80, 280, 13), .0220, n=17, wp=TIPS)
    return dict(parts=dict(hair=m, top=t), ropes=LR(BACKFALL), share=share2())
def waved(P, amp, long_, ph, start=.35):
    """让一条线左右弯：越往下弯得越大"""
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]; t = s / s[-1]; U = nz(np.gradient(P, axis=0)); O = outl(P); S = np.cross(U, O); k = amp * sm((t - start * .6) / .45); return P + S * (k * np.sin(2 * np.pi * s / long_ + ph))[:, None] + O * (k * .55 * np.cos(2 * np.pi * s / long_ + ph))[:, None]
@back
def wave():
    """长波浪：大卷，发尾打弯"""
    V = vol(.038, (.010, .017, .028, .037), (.010, .019, .026, .034), (.008, .024, .034, .037)); m = Mesh(); cap(m, thin(V)); t = Mesh(); parted(t, 10, .040, -4); m.free = 1.
    for inner, y1, azs, w, n in ((True, 1.375, np.linspace(104, 256, 6), .0230, 17), (False, 1.330, np.linspace(80, 280, 11), .0250, 21)):
        for i, az in enumerate(azs):
            u = (180 - az) / 90; d = .012 if inner else 0; side = sm((abs(u) - .55) / .35); e = fallen(y1, 1.12)(u, i); P = path((180 - u * 120, 54 if inner else 78, V(az, 78) - (.012 if inner else .026)), (180 - u * 96, 40 if inner else 60, V(az, 60) - .001 - d), (az, 40 if not inner else 30, V(az, 40) - d), (az, 18, V(az, 18) - d + .004 * side), (az, -6, V(az, 0) - d + .013 * side), *[(q,) for q in e], n=44)
            P = waved(P, .0150, .115, i * 2.1 + (2 if inner else 0)); lock(m, P + outl(P) * .004, w * R(.94, 1.08), .0100, outl, n, z=R(0, 1), keep=.36, wp=([0, .12, .4, .74, .92, 1], [.7, .95, 1, .92, .55, 0]), roll=[0, 0, .3 * (-1) ** i, -.3 * (-1) ** i])
    return dict(parts=dict(hair=m, top=t), ropes=LR(((1.620, -.112), (1.560, -.130), (1.500, -.156), (1.440, -.188), (1.380, -.203), (1.325, -.204)), .054), share=share2())

# ———— 扎起来的
CROWN = lambda a, e: ip(e, [-40, 0, 25, 45, 65, 90], [.004, .008, .0145, .019, .025, .030])
def angle(a, e, b, f): return np.degrees(np.arccos(np.clip(ray(a, e) @ ray(b, f), -1, 1)))
def tied(m, knot, n=17, w=.0175, puff=(.013, .017), azs=None, k=1., V=None):
    """后半个头梳到结上"""
    cap(m, V or CROWN)
    for az in (-150, -105, -68, 68, 105, 150):
        if angle(az, 66, *knot) > 26: comb(m, az, 72, knot, .0275, .0205, z0=.3)
    for az in ([60, 65, 70, 75, 80, *np.linspace(92, 268, n - 6), 280, 285, 290, 295, 300] if azs is None else azs): e = line(az if az <= 180 else 360 - az); comb(m, az, e + .5, knot, R(*puff), w, k=k)
def band(m, c, ax, r, th, col=.02, seg=14):
    """皮筋"""
    ax = nz(np.asarray(ax, float)); u = nz(np.cross(ax, [.03, .1, 1])); v = np.cross(ax, u); a = np.arange(seg) * 2 * np.pi / seg; tube(m, c + r * (np.cos(a)[:, None] * u + np.sin(a)[:, None] * v), th, 5, z=col, p=(0, .6, col, 0), closed=True, up=ax)
def tail(m, G, rad, n=9, inner=4, w=.017, turn=0., cut=(.86, 1.04), n_=12, flick=.010, h=.0095, wav=0.):
    """一把头发：G 中间那条线，rad(t) 多粗。外面一圈大束，里面几束填满"""
    G = spline(G, 40); U = nz(np.gradient(G, axis=0)); A = [nz(np.cross(U[0], [1., .02, .03]))]
    for i in range(1, len(G)): A.append(nz(A[-1] - U[i] * (A[-1] @ U[i])))
    A = np.array(A); B_ = np.cross(U, A); t = np.linspace(0, 1, 40); r = np.array([rad(x) for x in t]); T_ = cKDTree(G); o = lambda X: X - G[T_.query(X)[1]] + 1e-6
    for k in range(n + inner):
        big = k < n; a = 2 * np.pi * ((k + .5 * (not big)) / (n if big else inner)) + R(-.12, .12); q = .80 if big else .38; g = a + turn * t; kick = flick * t ** 3 * R(.3, 1.4); P = G + ((np.cos(g) * (r * q + kick))[:, None] * A + (np.sin(g) * (r * q + kick))[:, None] * B_)
        if wav: P = P + (np.cross(U, nz(o(P))) * (wav * sm(t * 2) * np.sin(t * 13 + a * 3))[:, None])
        c = R(*cut) if big else R(cut[0] * .9, cut[1] * .95); j = int(np.clip(c, 0, 1) * 39) + 1; lock(m, P[:j], w * R(.92, 1.1), h, o, n_, z=R(0, 1), keep=.45, soft=lambda X: nz(nz(o(X)) + outl(X) * .5), wp=([0, .12, .4, .74, .92, 1], [.42, .78, 1, .80, .40, 0]), cup=.004, ao=(.34, .54, .62))
HEFT = lambda R0, R1, R2: lambda t: ip(t, [0, .06, .35, .72, 1], [R0 * .8, R0, R1, R2, R2 * .35])
@back
def low():
    """低马尾：后颈上方扎一把，顺着背垂下来"""
    kn = (180, -16); m = Mesh(); tied(m, kn); t = Mesh(); updo(t, kn, .024); k = at(180, -16, .014); m.free = 1.
    tail(m, [k, k + [0, -.010, -.020], (0, 1.625, -.158), (0, 1.560, -.166), (0, 1.480, -.180), (0, 1.400, -.207), (0, 1.335, -.212)], HEFT(.012, .025, .019), 7, 2, .0155); m.free = 0; band(m, k + [0, -.004, -.006], [0, -.5, -1], .0140, .0042)
    return dict(parts=dict(hair=m, top=t), ropes=[Rope([k, (0, 1.625, -.156), (0, 1.560, -.166), (0, 1.480, -.180), (0, 1.400, -.206), (0, 1.335, -.212)], .020, 17, .70, 1.4)])
@back
def pony():
    """高马尾：脑后偏高扎一把，甩起来最好看"""
    kn = (180, 34); m = Mesh(); tied(m, kn, puff=(.015, .020)); t = Mesh(); updo(t, kn, .028); k = at(180, 34, .014); G = [k, k + [0, .024, -.030], k + [0, .016, -.070], k + [0, -.045, -.100], k + [0, -.125, -.108], k + [0, -.205, -.098], k + [0, -.262, -.112]]; m.free = 1.
    tail(m, G, HEFT(.013, .034, .029), 9, 3, .0190, .5); m.free = 0; band(m, k + [0, .005, -.007], [0, .7, -1], .0148, .0046); g = spline(G, 60); j = [4, 16, 27, 38, 49, 59]
    return dict(parts=dict(hair=m, top=t), ropes=[Rope(g[j], .024, 16.5, .67, 1.4)])
@back
def sidepony():
    """侧马尾：扎在一边耳朵后上方"""
    kn = (118, 8); m = Mesh(); tied(m, kn, azs=[60, 66, 72, 78, 92, *np.linspace(128, 276, 11), 282, 288, 294, 300], w=.0170); t = Mesh(); updo(t, kn, .026, 8); k = at(118, 8, .016); G = [k, k + [.026, .012, -.020], (.150, 1.690, -.092), (.158, 1.630, -.104), (.146, 1.560, -.112), (.138, 1.500, -.128), (.146, 1.452, -.150)]; m.free = 1.
    tail(m, G, HEFT(.012, .030, .024), 8, 3, .0175, .5); m.free = 0; band(m, k + [.005, .002, -.004], [1, .3, -.7], .0140, .0045); g = spline(G, 60); return dict(parts=dict(hair=m, top=t), ropes=[Rope(g[[4, 18, 32, 46, 59]], .022, 17, .68, 1.4)])
def two(m, knot, puff=(.014, .019), w=.0165, n=9):
    """从中间分开，两边各梳到一个结"""
    cap(m, CROWN)
    for s in (-1, 1):
        for az in (60, 65, 70, 75, 80, *np.linspace(90, 176, n - 3)): comb(m, s * az, line(az) + .5, (s * knot[0], knot[1]), R(*puff), w)
        for e in (80, 62, 40, 16, -6): comb(m, s * 178, e, (s * knot[0], knot[1]), ip(e, [0, 80], [puff[0], .026]), w * 1.05, z0=.3)
def twofront(t, knot, puff=.028):
    for s in (-1, 1):
        for az, e in ((53, 0), (42, 0), (31, 0), (19, 0), (8, 0)): comb(t, s * az, line(az) + .5, (s * knot[0], knot[1]), puff * ip(az, [0, 60], [1, .7]), .0175)
        for e in (44, 62, 80): comb(t, s * 3, e, (s * knot[0], knot[1]), puff, .0185)
@back
def twin():
    """双马尾"""
    kn = (112, 32); m = Mesh(); two(m, kn); t = Mesh(); twofront(t, kn); ropes = []
    for s in (-1, 1):
        k = at(s * kn[0], kn[1], .016); G = [k, k + [s * .026, .020, -.012], (s * .147, 1.758, -.070), (s * .160, 1.690, -.080), (s * .155, 1.605, -.096), (s * .146, 1.525, -.124), (s * .156, 1.462, -.152)]; m.free = 1.; tail(m, G, HEFT(.012, .030, .025), 8, 2, .0178, .5 * s); m.free = 0; band(m, k + [s * .006, .004, -.002], [s, .5, -.3], .0140, .0046); ropes.append(Rope(spline(G, 60)[[4, 18, 32, 46, 59]], .022, 17, .68, 1.4))
    return dict(parts=dict(hair=m, top=t), ropes=ropes, share=share2(.03))
def plait(m, G, r, n=9, w=1.):
    """麻花辫：左一股右一股往中间压，下面细，最后一小撮发尾"""
    G = spline(G, 80); U = nz(np.gradient(G, axis=0)); N = outl(G); N = nz(N - (N * U).sum(1)[:, None] * U); S = np.cross(U, N); L = np.linspace(0, 78, 2 * n + 3); o = lambda X: X - G[cKDTree(G).query(X)[1]] + 1e-6
    for i in range(2 * n):
        s = -1 if i % 2 else 1; a, b = L[i], L[i + 3]; f = r(i / (2 * n)); j = np.clip(np.array([a, a + (b - a) * .25, a + (b - a) * .55, b]).round().astype(int), 0, 79); P = np.stack([G[j[0]] + S[j[0]] * s * f * .15 - N[j[0]] * f * .25, G[j[1]] + S[j[1]] * s * f * .95 + N[j[1]] * f * .15, G[j[2]] + S[j[2]] * s * f * .78 + N[j[2]] * f * .55, G[j[3]] - S[j[3]] * s * f * .22 + N[j[3]] * f * .30])
        lock(m, spline(P, 14), f * .74 * w, f * .62, lambda X: nz(o(X)), 7, z=R(0, 1), keep=.55, wp=([0, .3, .65, .9, 1], [.45, 1, .92, .5, 0]), cup=0, t0=i / (2 * n) * .8, t1=i / (2 * n) * .8 + .1, ao=(.30, .56, .50)); Q = spline(P, 14); lock(m, Q - (N[j].mean(0)) * f * .85, f * .70 * w, f * .5, lambda X: nz(o(X)), 5, z=R(0, 1), keep=.55, wp=([0, .3, .65, .9, 1], [.45, 1, .92, .5, 0]), cup=0, t0=.3, t1=.4, ao=(.24, .4, .4))
    e = G[-1]; f = r(1.); u = U[-1]
    for k in range(5): a = k * 1.2566; d = np.cos(a) * S[-1] + np.sin(a) * N[-1]; lock(m, spline([e - u * .004, e + u * .018 + d * f * .75, e + u * .046 + d * f * .35], 8), f * .62, f * .4, lambda X: nz(o(X)), 6, z=R(0, 1), keep=.5, t0=.85, t1=1.)
    band(m, e + u * .003, u, f * .62, .0036)
@back
def braid():
    """单麻花辫"""
    kn = (180, -14); m = Mesh(); tied(m, kn); t = Mesh(); updo(t, kn, .024); k = at(180, -14, .015); G = [k, (0, 1.650, -.150), (0, 1.590, -.162), (0, 1.520, -.172), (0, 1.445, -.196), (0, 1.385, -.212), (0, 1.345, -.214)]; m.free = 1.; plait(m, G, lambda t: ip(t, [0, .12, .6, 1], [.016, .0205, .0180, .0120]), 9)
    return dict(parts=dict(hair=m, top=t), ropes=[Rope([k, (0, 1.625, -.156), (0, 1.560, -.166), (0, 1.480, -.184), (0, 1.400, -.208), (0, 1.310, -.216)], .020, 17, .70, 1.2)])
@back
def braids():
    """双麻花辫"""
    kn = (138, -20); m = Mesh(); two(m, kn, w=.0160); t = Mesh(); twofront(t, kn, .026); ropes = []
    for s in (-1, 1): k = at(s * kn[0], kn[1], .013); G = [k, (s * .092, 1.630, -.112), (s * .098, 1.575, -.118), (s * .098, 1.515, -.128), (s * .092, 1.455, -.168), (s * .088, 1.410, -.196)]; m.free = 1.; plait(m, G, lambda t: ip(t, [0, .12, .6, 1], [.0125, .0165, .0145, .0095]), 7); ropes.append(Rope([k, (s * .095, 1.600, -.114), (s * .098, 1.530, -.126), (s * .092, 1.455, -.168), (s * .087, 1.375, -.206)], .016, 17.5, .68, 1.2))
    return dict(parts=dict(hair=m, top=t), ropes=ropes, share=share2(.03))
def bunny(m, c, ax, r, n=9, wisps=2):
    """丸子：几束绕着结盘成一团"""
    ax = nz(np.asarray(ax, float)); u = nz(np.cross(ax, [1., .02, .1])); v = np.cross(ax, u); ball(m, c, r * .90, 2, z=.3, ao=.36)
    for k in range(n):
        t = np.linspace(0, 1, 16); a = 2 * np.pi * (k / n + t * .62); lat = np.radians(ip(t, [0, .5, 1], [-46, 10 + 26 * np.sin(k * 2.4), 78])); P = c + r * (np.cos(lat)[:, None] * (np.cos(a)[:, None] * u + np.sin(a)[:, None] * v) + .92 * np.sin(lat)[:, None] * ax); lock(m, P, r * .42, r * .26, lambda X: nz(X - c), 9, z=R(0, 1), keep=.42, wp=([0, .2, .6, .9, 1], [.55, 1, .9, .45, 0]), cup=.002, t0=.15, t1=.4, ao=(.32, .56, .62))
    for k in range(wisps): s = (-1) ** k; p = c - ax * r * .5 + u * s * r * .7; lock(m, spline([p, p + u * s * r * .75 + ax * r * .30, p + u * s * r * 1.25 - ax * r * .1 + v * r * .5], 10), .0052, .0036, lambda X: nz(X - c), 7, z=R(0, 1), keep=.4, t0=.3)
@back
def bun():
    """丸子头：头顶偏后一团"""
    kn = (180, 50); m = Mesh(); tied(m, kn, puff=(.014, .019)); t = Mesh(); updo(t, kn, .027); o = ray(*kn); bunny(m, at(*kn, .039), o, .038, 9); band(m, at(*kn, .013), o, .021, .0045)
    for s in (-1, 1): P = path((s * 172, -36, .003), (s * 170, -44, .009), ((s * .020, 1.605, -.100),)); lock(m, P, .0055, .004, out, 6, z=.7, keep=.34)
    return dict(parts=dict(hair=m, top=t))
@back
def lowbun():
    """低丸子：后颈上方盘一团"""
    kn = (180, -14); m = Mesh(); tied(m, kn, puff=(.014, .018)); t = Mesh(); updo(t, kn, .025); o = ray(180, -14); bunny(m, at(*kn, .026), o, .034, 9); band(m, at(*kn, .008), o, .020, .0042); return dict(parts=dict(hair=m, top=t))
@back
def buns():
    """双丸子"""
    kn = (100, 50); m = Mesh(); two(m, kn, w=.0165); t = Mesh(); twofront(t, kn)
    for s in (-1, 1): o = ray(s * kn[0], kn[1]); bunny(m, at(s * kn[0], kn[1], .040), o, .030, 8, 1); band(m, at(s * kn[0], kn[1], .019), o, .019, .0042)
    return dict(parts=dict(hair=m, top=t))
@back
def half():
    """半扎：上半边盘个小丸子，下半边披着"""
    kn = (180, 46); V = vol(.030, (.008, .013, .020, .026), (.008, .014, .020, .025), (.007, .018, .024, .028)); m = Mesh(); cap(m, thin(V, .011)); t = Mesh(); updo(t, kn, .028); m.free = 1.; E = fallen(1.462, 1.05)
    for inner, azs, w in ((True, np.linspace(104, 256, 7), .0200), (False, np.linspace(86, 274, 13), .0205)):
        for i, az in enumerate(azs): u = (180 - az) / 90; d = .008 if inner else 0; side = sm((abs(u) - .55) / .35); P = path((az, 14, V(az, 14) - .012), (az, 0, V(az, 0) - d + .006 * side), (az, -12, V(az, -10) + .004 - d + .013 * side), *[(q,) for q in E(u, i)]); lock(m, P, w * R(.93, 1.07), .0088, outl, 12, z=R(0, 1), keep=.34, wp=TIPS)
    m.free = 0
    for az in np.linspace(64, 296, 14): b = az if az <= 180 else 360 - az; comb(m, az, max(line(b) + .5, ip(b, [60, 90, 120, 180], [10, 12, 8, 4])), kn, R(.017, .022), .0180)
    o = ray(*kn); bunny(m, at(*kn, .031), o, .028, 8); band(m, at(*kn, .012), o, .017, .0042); return dict(parts=dict(hair=m, top=t), ropes=[Rope([(s * .030, 1.630, -.112), (s * .032, 1.572, -.126), (s * .034, 1.515, -.148), (s * .034, 1.450, -.178)], .012, 17, .64, 1.4) for s in (-1, 1)], share=share2(.05))

# ———— 卷的、立的
def curly(m, V, dots, r=(.0125, .0170), w=(.0092, .0114)):
    for a, e in dots: o = ray(a, e); curl(m, at(a, e, V(a, e)), nz(o + [0, -.12 if e < 15 else .05, 0]), R(*r), R(1.0, 1.3), R(*w), .0088, 8)
def scatter(n, edge, pad, front=False, seed=3):
    """头皮上匀匀撒点；front：只要刘海管的那一片，否则只要别的地方"""
    i = np.arange(n) + .5; o = np.stack([np.cos(np.pi * (1 + 5 ** .5) * i) * np.sin(np.arccos(1 - 2 * i / n)), 1 - 2 * i / n, np.sin(np.pi * (1 + 5 ** .5) * i) * np.sin(np.arccos(1 - 2 * i / n))], 1); a, e = angles(o); k = e > np.interp(np.abs(a), *edge) + pad; f = (np.abs(a) < 72) & (e < 78); return [(x, y) for x, y in zip(a[k & (f == front)], e[k & (f == front)])]
@back
def curls():
    """小卷（羊毛卷）：短，一个个小卷贴着头"""
    V = vol(.034, (.012, .018, .026, .032), (.007, .014, .024, .031), (.006, .018, .030, .035)); m = Mesh(); cap(m, thin(V, .007, .004)); t = Mesh(); curly(m, V, scatter(150, LINE, 7)); curly(t, V, scatter(150, LINE, 5, True)); return dict(parts=dict(hair=m, top=t))
@back
def afro():
    """爆炸头：又圆又蓬"""
    def V(a, e): q = ray(a, e); c_ = np.array([0, .018, -.012]); b = q @ c_; return max(.012, b + np.sqrt(max(0, b * b - c_ @ c_ + .150 ** 2)) - float(K(q))) * float(sm((e - line(a) + 16) / 26) * .55 + .45)
    m = Mesh(); cap(m, lambda a, e: V(a, e) - .010, rows=(0, .06, .16, .30, .46, .64, .82)); curly(m, V, scatter(170, LINE, 5) + scatter(170, LINE, 4, True), (.0165, .0215), (.0120, .0145)); return dict(parts=dict(hair=m))
@back
def dreads():
    """脏辫：一根根往后拢，披在肩后"""
    m = Mesh(); cap(m, lambda a, e: .003); t = Mesh()
    def rope(m, P, r, n): P = resample(P, n); q = r * (1 + .13 * np.sin(np.arange(n) * 2.4)) * ip(np.linspace(0, 1, n), [0, .08, .9, 1], [.8, 1, .95, .55]); z = R(0, 1); tube(m, P, q, 6, z=z, p=(.2, .56, z, .4), line=.85); i = m.X[-1]; m.N[-1] = nz(m.N[-1] * .6 + outl(i) * .4); m.P[-1][:, 3] = np.repeat(np.linspace(0, 1, n), 6); m.P[-1][:, 0] = np.tile([0, .5, 1, 1, 1, .5], n)
    m.free = 1.
    for L, azs, y1, h in ((0, np.linspace(98, 262, 11), 1.470, .010), (1, np.linspace(78, 282, 12), 1.440, .020)):
        for i, az in enumerate(azs): u = (180 - az) / 90; g = np.radians(np.clip(u, -1, 1) * 80); P = path((az, 46 + 10 * L, .006 + h * .4), (180 - u * 74, 16, .008 + h), (180 - u * 66, -8, .010 + h), ((.098 * np.sin(g), 1.615, -.030 - (.088 + h) * np.cos(g)),), ((.100 * np.sin(g), 1.545, -.050 - (.088 + h) * np.cos(g)),), ((.098 * u + R(-.006, .006), y1 + R(-.012, .022), -.160 - h * .6 + .055 * abs(u)),), n=40); rope(m, P, R(.0096, .0116), 16)
    m.free = 0
    for az in (62, 76, 284, 298): b = az if az < 180 else az - 360; rope(m, path((b, line(b) + 1, .004), (b * 1.18, 30, .012), (b * 1.7, 46, .014)), .0088, 9)
    for az in np.linspace(-54, 54, 8): rope(t, path((az, line(az) + 1, .004), (az * 1.05, 46, .014), (az * 1.3, 66, .018), (az * 2.1 if abs(az) > 20 else np.sign(az) * 120, 72, .016), (np.sign(az) * 160, 52, .012)), .0092, 15)
    return dict(parts=dict(hair=m, top=t), ropes=[Rope([(s * .052, 1.625, -.095), (s * .054, 1.570, -.108), (s * .054, 1.510, -.130), (s * .052, 1.445, -.165)], .012, 17, .62, 1.2) for s in (-1, 1)], share=share2(.06))
@back
def mohawk():
    """莫霍克：两边推光，中间一道立起来"""
    m = Mesh(); t = Mesh(); half_ = lambda e: ip(e, [-40, 0, 60, 90], [9, 11, 13, 15])
    for g, rows in ((m, [(180, e) for e in (-32, -20, -8, 4, 16, 28, 40, 52, 64, 76)]), (t, [(0, e) for e in (86, 74, 62, 50, 38, 28)])):
        for i, (a, e) in enumerate(rows):
            o = ray(a, e); L = ip(e, [-35, 0, 40, 80], [.046, .060, .070, .074]) if a else ip(e, [28, 45, 86], [.052, .072, .074]); f = np.array([0, .35, -.45 if a else .05])
            for x in (-1, 0, 1): p = C + nz(o + [x * .085, 0, 0]) * (K(o) + (.001 if x else .004)); d = nz(o + f + [x * .07 + R(-.05, .05), 0, 0]); k = L * (1 if x == 0 else .82) * R(.92, 1.08); lock(g, spline([p, p + nz(o + f * .3 + [x * .10, 0, 0]) * k * .5, p + d * k], 10), .0165, .0100, lambda X, x=x: np.array([x + .001 + (0 if x else .3), .15, .2 if a == 0 else -.2]) * np.ones((len(X), 1)), 8, z=R(0, 1), keep=.45, soft=lambda X: nz(out(X) + [0, .2, 0]), wp=([0, .25, .55, .8, 1], [.95, 1, .66, .30, 0]), cup=0)
    return dict(parts=dict(hair=m, top=t), shaved=1)


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True); total = 0
    for kind, table in (('front', FRONTS), ('back', BACKS)):
        for name, f in table.items():
            n = f'{kind}-{name}'
            if ONLY and n not in ONLY: continue
            rng = np.random.default_rng(zlib.crc32(n.encode())); size, info = pack(os.path.join(OUT, n + '.bin'), K, **f()); total += size; print(f'{n:18s} {size / 1024:6.1f} KB', info)
    print('total KB', total // 1024)
