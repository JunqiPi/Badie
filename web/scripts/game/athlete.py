"""球员模型：在 SOMA 人体（Apache 2.0）的布线和权重上裁衣服、做鞋，导出成 public/game/athlete.bin。
衣服是从身体表面往外放出来的，权重和身体同源，动起来跟着走；被衣服盖住的皮肤直接去掉，所以不会穿出来。

坐标（米）：x = 自己的左边（右手在 −x），y 上，z 朝前。
三角形少、衣服没褶皱的底稿；真正进游戏的由 tailor.py → drape.py → dress.py 接着做（用法见 dress.py）。
用法：python athlete.py <skin.npz> <hands.json> <SOMA_neutral.npz> <shoe 模块所在目录> <输出.bin> [体型.npz]"""
import gzip, json, struct, sys
import numpy as np

skinf, handf, somaf, shoed, outf = sys.argv[1:6]
sk = np.load(skinf, allow_pickle=True); HJ = json.load(open(handf)); so = np.load(somaf, allow_pickle=True)
G = [str(x) for x in sk['groups']]; W0 = sk['w'].astype(float); W0 /= W0.sum(1, keepdims=True)
co = sk['co'].astype(float) / 100
if len(sys.argv) > 6: co = co + .55 * np.load(sys.argv[6])['d'].astype(float) / 100
QF = sk['faces']; HEAD = {k: np.array(v) for k, v in HJ['heads'].items()}
nz = lambda v: v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)
sm = lambda x: (lambda y: y * y * (3 - 2 * y))(np.clip(x, 0, 1))

# ———— 骨架：真正动的 23 根 + 每段肢体 3 根分担扭转的（手腕、肩膀拧的时候肉慢慢转过去，不会拧成糖纸）
BONES = [('Hips', None), ('Spine1', 'Hips'), ('Spine2', 'Spine1'), ('Chest', 'Spine2'), ('Neck1', 'Chest'), ('Neck2', 'Neck1'), ('Head', 'Neck2')]
for q in ('Right', 'Left'):
    BONES += [(q + 'Shoulder', 'Chest'), (q + 'Arm', q + 'Shoulder'), (q + 'ForeArm', q + 'Arm'), (q + 'Hand', q + 'ForeArm'), (q + 'Leg', 'Hips'), (q + 'Shin', q + 'Leg'), (q + 'Foot', q + 'Shin'), (q + 'ToeBase', q + 'Foot')]
NB = len(BONES)
for q in ('Right', 'Left'):
    for s in ('Arm', 'ForeArm', 'Leg', 'Shin'):
        for k in (0, 1, 2): BONES.append((f'{q}{s}~{k}', q + s))
BI = {b: i for i, (b, _) in enumerate(BONES)}
MAP = np.zeros((len(G), len(BONES)))
for i, g in enumerate(G):
    q = 'Right' if g.startswith('Right') else 'Left' if g.startswith('Left') else ''
    if 'Twist' in g:
        s, k = g.split('Twist'); k = {1: (1, 0, 0), 2: (.35, .65, 0), 3: (0, .65, .35), 4: (0, 0, 1)}[int(k)]
        for j in range(3): MAP[i, BI[f'{s}~{j}']] = k[j]
    elif 'Hand' in g: MAP[i, BI[q + 'Hand']] = 1
    elif g == 'Jaw' or 'Eye' in g: MAP[i, BI['Head']] = 1
    else: MAP[i, BI[g]] = 1
WB = W0 @ MAP
grp = lambda f: W0[:, [i for i, n in enumerate(G) if f(n)]].sum(1)

# ———— 手：握拍的右手、松开的左手
def pose_hand(X, side, pose):
    R = {b: np.array(v) for b, v in HJ[pose].items()}; out = X * (1 - grp(lambda n: n.startswith(side + 'Hand')))[:, None]; P = {side + 'Hand': HEAD[side + 'Hand']}; RR = {side + 'Hand': np.eye(3), **R}
    def at(b):
        if b not in P: p = HJ['parent'][b]; P[b] = at(p) + RR[p] @ (HEAD[b] - HEAD[p])
        return P[b]
    for i, g in enumerate(G):
        if g.startswith(side + 'Hand'): out += W0[:, i:i + 1] * ((X - HEAD[g]) @ RR[g].T + at(g))
    return out
co = pose_hand(pose_hand(co, 'Right', 'grip'), 'Left', 'open')

# ———— 比例：头和手大一点点，远看读得清
def grow(X, w, c, k): return X + w[:, None] * (X - c) * (k - 1)
nk = HEAD['Neck2']; hw = sm((co[:, 1] - 1.50) / .06) * grp(lambda n: n in ('Head', 'Jaw', 'Neck2', 'Neck1'))
co = grow(co, hw, nk + [0, .0, .01], 1.13)
for q in ('Right', 'Left'): co = grow(co, grp(lambda n: n.startswith(q + 'Hand')), HEAD[q + 'Hand'], 1.10)

def normals(X, T):
    n = np.zeros_like(X); f = np.cross(X[T[:, 1]] - X[T[:, 0]], X[T[:, 2]] - X[T[:, 0]])
    for i in range(3): np.add.at(n, T[:, i], f)
    return nz(n)
tri = lambda Q: np.concatenate([Q[:, [0, 1, 2]], Q[:, [0, 2, 3]]])
# 运动员的身形：三角肌、小臂、小腿肚
_N = normals(co, tri(QF)); _g = lambda c, r: np.exp(-(np.linalg.norm(co - c, axis=1) / r) ** 2)[:, None]
for q in ('Right', 'Left'):
    _s = np.sign(HEAD[q + 'Arm'][0]); A_, F_, H_ = HEAD[q + 'Arm'], HEAD[q + 'ForeArm'], HEAD[q + 'Hand']; K_, T2_ = HEAD[q + 'Shin'], HEAD[q + 'Foot']
    co = co + _N * (_g(A_ + [_s * .035, -.02, .0], .075) * .010 + _g(F_ + (H_ - F_) * .22, .06) * .005 + _g(K_ + (T2_ - K_) * .24 + [_s * .01, 0, -.045], .085) * .007 + _g(K_ + (HEAD[q + 'Leg'] - K_) * .35 + [_s * .02, 0, .06], .11) * .005)
T_ = tri(QF); N_ = normals(co, T_)
E_ = np.unique(np.sort(np.concatenate([QF[:, [i, (i + 1) % 4]] for i in range(4)]), 1), axis=0)

class Part:
    def __init__(s, X, W, T, tint=None): s.X, s.W, s.T = X, W, T; s.a = np.ones(len(X)) if tint is None else tint   # a：描边粗细
    def pack(s):
        u = np.unique(s.T); m = -np.ones(len(s.X), int); m[u] = np.arange(len(u)); return Part(s.X[u], s.W[u], m[s.T], s.a[u])
def slice_(P, d, keep=True):
    """沿 d = 0 切开（d 每个点一个值），留下 d > 0 的那边；切口是直的"""
    X, W, a = [P.X], [P.W], [P.a]; n = len(P.X); new = {}; T = []; c = 0
    def cut(i, j):
        nonlocal c
        k = (min(i, j), max(i, j))
        if k not in new:
            u = d[k[0]] / (d[k[0]] - d[k[1]]); X.append((P.X[k[0]] * (1 - u) + P.X[k[1]] * u)[None]); W.append((P.W[k[0]] * (1 - u) + P.W[k[1]] * u)[None]); a.append(np.array([P.a[k[0]]])); new[k] = n + c; c += 1
        return new[k]
    for t in P.T:
        s = d[t] > 0; m = s.sum()
        if m == 3: T.append(tuple(t))
        elif m == 1: i = int(np.argmax(s)); A, B, C = t[i], t[(i + 1) % 3], t[(i + 2) % 3]; T.append((A, cut(A, B), cut(A, C)))
        elif m == 2: i = int(np.argmin(s)); A, B, C = t[i], t[(i + 1) % 3], t[(i + 2) % 3]; p, q = cut(A, B), cut(A, C); T += [(p, B, C), (p, C, q)]
    return Part(np.concatenate(X), np.concatenate(W), np.array(T), np.concatenate(a)).pack()
def borders(T):
    e = np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]); s = {(int(a), int(b)) for a, b in e}; return [(a, b) for a, b in s if (b, a) not in s]
def rim(P, inward, depth=.012):
    """切口往里翻一圈：看得见布有厚度，里面也不露空"""
    b = borders(P.T); ids = sorted({i for e in b for i in e}); m = {v: len(P.X) + k for k, v in enumerate(ids)}; ids = np.array(ids); I_ = inward(P, ids); Y = P.X[ids] + I_ * depth; Wi = P.W[ids].copy()
    if Wi.shape[1] > len(BONES): Wi[:, len(BONES):] = nz(I_)
    T = [(b_, a_, m[a_]) for a_, b_ in b] + [(b_, m[a_], m[b_]) for a_, b_ in b]
    return Part(np.concatenate([P.X, Y]), np.concatenate([P.W, Wi]), np.concatenate([P.T, np.array(T)]), np.concatenate([P.a, P.a[ids] * .5]))
def withn(P, n=None): return Part(P.X, np.concatenate([P.W[:, :len(BONES)], normals(P.X, P.T) if n is None else n], 1), P.T, P.a)
def patch(X, keep): f = keep[QF].all(1); return Part(X, WB, tri(QF[f]))

# ———— 上衣
torso = grp(lambda n: n in ('Hips', 'Spine1', 'Spine2', 'Chest', 'Neck1') or n.endswith('Shoulder') or 'LegTwist' in n)
def along(q, a, b): A, B = HEAD[q + a], HEAD[q + b]; L = np.linalg.norm(B - A); ax = (B - A) / L; u = (co - A) @ ax / L; return u, co - A - (u * L)[:, None] * ax, ax, L
yc = np.linspace(.80, 1.50, 57); body = (torso > .5); cen = np.stack([np.interp(yc, np.linspace(.8, 1.5, 15), [np.median(co[body & (abs(co[:, 1] - y) < .03), 2]) for y in np.linspace(.8, 1.5, 15)])], 1)[:, 0]
zc = lambda y: np.interp(y, yc, cen)
TH = 64
def polar(X): z = X[:, 2] - zc(X[:, 1]); return np.arctan2(X[:, 0], z), np.hypot(X[:, 0], z)
th, rr = polar(co); grid = np.zeros((len(yc), TH))
for i, y in enumerate(yc):
    k = body & (abs(co[:, 1] - y) < .022)
    for j in range(TH):
        a = -np.pi + (j + .5) * 2 * np.pi / TH; dth = np.abs((th[k] - a + np.pi) % (2 * np.pi) - np.pi); w = dth < .16; grid[i, j] = rr[k][w].max() if w.any() else 0
from scipy.ndimage import gaussian_filter
for i in range(len(yc)):
    g = grid[i]; bad = g <= 0
    if bad.any() and (~bad).any(): idx = np.arange(TH); g[bad] = np.interp(idx[bad], idx[~bad], g[~bad], period=TH)
grid = gaussian_filter(grid, (1.0, 1.6), mode=('nearest', 'wrap')); fall = grid.copy(); dy = yc[1] - yc[0]; top = int(np.argmin(abs(yc - 1.27)))
for i in range(top - 1, -1, -1): fall[i] = np.maximum(grid[i], fall[i + 1] - .16 * dy)
fall = gaussian_filter(fall, (1.5, 1.6), mode=('nearest', 'wrap'))
def rad(tab, X):
    t, _ = polar(X); v = np.clip((X[:, 1] - yc[0]) / dy, 0, len(yc) - 1.001); i = v.astype(int); fv = v - i; h = ((t + np.pi) / (2 * np.pi) * TH - .5) % TH; j = h.astype(int); fh = h - j; j2 = (j + 1) % TH
    return (tab[i, j] * (1 - fh) + tab[i, j2] * fh) * (1 - fv) + (tab[i + 1, j] * (1 - fh) + tab[i + 1, j2] * fh) * fv
def relax(X, keep, n, k=.5, lock=None):
    e = E_[keep[E_].all(1)]; deg = np.zeros(len(X)); np.add.at(deg, e.ravel(), 1); X = X.copy()
    for _ in range(n):
        s = np.zeros_like(X); np.add.at(s, e[:, 0], X[e[:, 1]]); np.add.at(s, e[:, 1], X[e[:, 0]]); m = keep & (deg > 2) & (lock if lock is not None else True); X[m] += k * (s[m] / deg[m, None] - X[m])
    return X
arms = {q: along(q, 'Arm', 'ForeArm') for q in ('Right', 'Left')}; aw = {q: grp(lambda n: n.startswith(q + 'ArmTwist')) for q in arms}
cloth = co + N_ * .010
low = sm((1.30 - co[:, 1]) / .10) * sm(torso * 1.6 - .3)          # 腋下以下：直直垂下来
t, r0 = polar(co); want = rad(fall, co) + .011 + .010 * sm((1.15 - co[:, 1]) / .25); dirn = np.stack([np.sin(t), 0 * t, np.cos(t)], 1); axis = np.stack([0 * t, co[:, 1], zc(co[:, 1])], 1)
cloth = cloth * (1 - low)[:, None] + (axis + dirn * np.maximum(want, r0 + .010)[:, None]) * low[:, None]
for q, (u, off, ax, L) in arms.items():
    w = sm(aw[q] * 1.5 - .25) * sm((u - .08) / .3); d = nz(off); dn = np.clip(-d[:, 1], 0, 1); cloth += (w * (.006 + .012 * sm(u / .62) + .010 * dn))[:, None] * d
sleeve = np.minimum.reduce([np.where(aw[q] > .02, .60 - arms[q][0], 9) for q in arms]); foreq = grp(lambda n: 'ForeArm' in n or 'Hand' in n)
keep = (co[:, 1] > .80) & (co[:, 1] < 1.56) & (grp(lambda n: n in ('Head', 'Jaw', 'Neck2')) < .5) & (sleeve > -.15) & (foreq < .4) & ((torso > .2) | (aw['Right'] + aw['Left'] > .2))
cloth = relax(cloth, keep, 6)
gap = ((cloth - co) * N_).sum(1); cloth += N_ * np.maximum(0, .0075 - gap)[:, None]
S = patch(cloth, keep); HEM = .895
nb = HEAD['Neck1']; coll = lambda X: np.linalg.norm((X - (nb + [0, .030, .012])) * [1, 1.0, .92], axis=1) - .083 + .10 * np.clip(-(X[:, 2] - nb[2]) * .0, 0, 1)
S = slice_(S, coll(S.X)); S = slice_(S, S.X[:, 1] - HEM - .012 * np.cos(polar(S.X)[0]) * 0)
def armw(W, q): return W[:, [BI[f'{q}{s}~{k}'] for s in ('Arm', 'ForeArm') for k in (0, 1, 2)] + [BI[q + 'Hand']]].sum(1)
def sl(P, cut):
    d = np.full(len(P.X), 1.)
    for q in arms:
        A, B = HEAD[q + 'Arm'], HEAD[q + 'ForeArm']; L = np.linalg.norm(B - A); u = (P.X - A) @ (B - A) / L ** 2; d = np.where(armw(P.W, q) > .30, np.minimum(d, cut - u), d)
    return d
S = withn(slice_(S, sl(S, .60)))
def into(P, ids):      # 往里翻：朝躯干或手臂的中心
    X = P.X[ids]; o = np.zeros_like(X); d = sl(P, .60)[ids] < .02; o[~d] = nz(np.stack([-X[~d, 0], 0 * X[~d, 0] + .35, zc(X[~d, 1]) - X[~d, 2]], 1)); hi = (~d) & (X[:, 1] > 1.35); o[hi] = nz(nb + [0, -.02, .0] - X[hi]) + [0, -.4, 0]
    for q in arms:
        A, B = HEAD[q + 'Arm'], HEAD[q + 'ForeArm']; ax = nz(B - A); k = d & (np.sign(A[0]) * X[:, 0] > 0); r = X[k] - A; r -= (r @ ax)[:, None] * ax; o[k] = -nz(r) - ax * .3
    return o
trim = lambda P: np.minimum(coll(P.X) - .013, sl(P, .60 - .055))
SHIRT = slice_(S, trim(S)); TR = rim(S, into, .014); TRIM = slice_(TR, -trim(TR))
hemrim = rim(S, into, .014); SHIRT_R = Part(hemrim.X, hemrim.W, hemrim.T[len(S.T):]).pack(); SHIRT_R = slice_(SHIRT_R, .95 - SHIRT_R.X[:, 1])

# ———— 短裤
legs = {q: along(q, 'Leg', 'Shin') for q in ('Right', 'Left')}; lw = {q: grp(lambda n: n.startswith(q + 'LegTwist')) for q in legs}; CUT = .60
pants = co + N_ * .007
for q, (u, off, ax, L) in legs.items():
    d = nz(off); outer = np.clip(d[:, 0] * np.sign(HEAD[q + 'Leg'][0]) * .5 + .5, 0, 1); w = sm(lw[q] * 1.4 - .2) * sm((u + .05) / .4); pants += (w * (.004 + (.010 + .016 * outer) * sm(u / CUT)))[:, None] * d
kp = (co[:, 1] < 1.06) & (co[:, 1] > .55) & ((torso > .3) | (lw['Right'] + lw['Left'] > .3))
pants = relax(pants, kp, 5); gap = ((pants - co) * N_).sum(1); pants += N_ * np.maximum(0, .0055 - gap)[:, None]
under = np.clip(((cloth - co) * N_).sum(1) - .0065, .004, None); hid = sm((co[:, 1] - .90) / .04); pants = pants * (1 - hid)[:, None] + (co + N_ * np.minimum(under, .008)[:, None]) * hid[:, None]
Pn = patch(pants, kp); Pn = slice_(Pn, 1.04 - Pn.X[:, 1])
def lg(X, cut):
    d = np.full(len(X), 1.)
    for q in legs:
        A, B = HEAD[q + 'Leg'], HEAD[q + 'Shin']; L = np.linalg.norm(B - A); u = (X - A) @ (B - A) / L ** 2; s = np.sign(A[0]) * X[:, 0] > 0; d = np.where(s, cut - u, d)
    return d
Pn = withn(slice_(Pn, lg(Pn.X, CUT)))
def intoleg(P, ids):
    X = P.X[ids]; o = np.zeros_like(X)
    for q in legs:
        A, B = HEAD[q + 'Leg'], HEAD[q + 'Shin']; ax = nz(B - A); k = np.sign(A[0]) * X[:, 0] > 0; r = X[k] - A; r -= (r @ ax)[:, None] * ax; o[k] = -nz(r) - ax * .3
    return o
Pr = rim(Pn, intoleg, .014); SHORTS = slice_(Pr, lg(Pr.X, CUT - .035)); SHTRIM = slice_(Pr, -lg(Pr.X, CUT - .035))

# ———— 皮肤：只留露在外面的
lo = so['lod_mid_to_low']; LT = so['triangles_low']; LP = Part(co[lo], WB[lo], LT)
VIS_ = lambda LP: np.maximum.reduce([np.where(LP.X[:, 1] > 1.36, np.maximum(.030 - coll(LP.X), LP.X[:, 1] - nb[1] - .055), -1), .12 - sl(LP, .60), np.where(LP.X[:, 1] < .8, .10 - lg(LP.X, CUT), -1)])
mouth = np.zeros(len(co), bool)
for k in ('segment_mouth_bag', 'segment_eye_bags'): mouth[so[k]] = True
LP.T = LP.T[~mouth[lo][LP.T].any(1)]
# 眼睛和嘴的洞补平，五官画上去；脸的明暗按一个光滑的鸡蛋算，不出脏影子
eyes = {q: co[so['segment_eye_bags']][np.sign(co[so['segment_eye_bags']][:, 0]) == (1 if q == 'Left' else -1)].mean(0) for q in ('Right', 'Left')}
mc = co[so['segment_mouth_bag']]; mc = np.array([0, np.median(mc[mc[:, 2] > np.quantile(mc[:, 2], .85), 1]), mc[:, 2].max()])
nxt = {}
for a_, b_ in borders(LP.T): nxt[b_] = a_
while nxt:
    k = next(iter(nxt)); loop = [k]; n_ = nxt.pop(k)
    while n_ in nxt: loop.append(n_); n_ = nxt.pop(n_)
    c_ = LP.X[loop].mean(0)
    if c_[1] > 1.55 and len(loop) < 60: LP = Part(np.r_[LP.X, c_[None]], np.r_[LP.W, LP.W[loop].mean(0)[None]], np.r_[LP.T, [(loop[i], loop[(i + 1) % len(loop)], len(LP.X)) for i in range(len(loop))]], np.r_[LP.a, 1.])
def ease(P, zone, n):
    e = np.unique(np.sort(np.concatenate([P.T[:, [0, 1]], P.T[:, [1, 2]], P.T[:, [2, 0]]]), 1), axis=0); X = P.X.copy(); deg = np.zeros(len(X)); np.add.at(deg, e.ravel(), 1)
    for _ in range(n): t_ = np.zeros_like(X); np.add.at(t_, e[:, 0], X[e[:, 1]]); np.add.at(t_, e[:, 1], X[e[:, 0]]); X += (zone * .6)[:, None] * (t_ / np.maximum(deg, 1)[:, None] - X)
    P.X = X
for c_, rad_, n in ((eyes['Right'], .034, 26), (eyes['Left'], .034, 26), (mc, .040, 16)): ease(LP, sm((rad_ - np.linalg.norm((LP.X - c_) * [1, 1, .4], axis=1)) / .012), n)
cap = co[so['segment_haircap']]; HC = np.array([0, (cap[:, 1].max() + eyes['Left'][1]) / 2 - .012, (cap[:, 2].max() + cap[:, 2].min()) / 2 + .004])
egg = nz((LP.X - HC + [0, .03, 0]) * [1, .8, .95]); ear = sm((abs(LP.X[:, 0]) - .078) / .008) * (LP.X[:, 1] > 1.55); fw = .86 * sm((LP.X[:, 1] - 1.545) / .03) * (1 - ear) * LP.W[:, BI['Head']]
ln = normals(LP.X, LP.T); LP = withn(LP, nz(ln * (1 - fw)[:, None] + egg * fw[:, None]))
SK = slice_(LP, VIS_(LP))
FOOT = .115                                                                   # 袜口高度
hy = SK.X[:, 1]; SKIN = slice_(SK, SK.X[:, 1] - (HEAD['RightFoot'][1] + FOOT))
ishead = SKIN.W[:, BI['Head']] > .35; hf = ishead[SKIN.T].all(1); HEADP = Part(SKIN.X, SKIN.W, SKIN.T[hf], SKIN.a * .8).pack(); SKIN = Part(SKIN.X, SKIN.W, SKIN.T[~hf], np.where(SKIN.W[:, BI['RightHand']] + SKIN.W[:, BI['LeftHand']] > .5, .6, 1.)).pack()
SOCKB = Part(co[lo] + normals(co[lo], LT) * .0035, WB[lo], LT); SOCK = slice_(slice_(SOCKB, (HEAD['RightFoot'][1] + FOOT) - SOCKB.X[:, 1]), SOCKB.X[:, 1][:0].sum() + 0 + slice_(SOCKB, (HEAD['RightFoot'][1] + FOOT) - SOCKB.X[:, 1]).X[:, 1] - .045)
SOCK = rim(SOCK, lambda P, i: (lambda X: nz(np.stack([np.where(X[:, 0] > 0, HEAD['LeftFoot'][0], HEAD['RightFoot'][0]) - X[:, 0], 0 * X[:, 0], HEAD['RightFoot'][2] - X[:, 2]], 1)))(P.X[i]), .008)

# ———— 鞋
sys.path.insert(0, shoed); sys.dont_write_bytecode = True
from shoe import shoe
def boots():
    out = {k: [[], [], [], 0] for k in ('upper', 'sole', 'lace')}
    for q in ('Right', 'Left'):
        V, F, mid = shoe(q); V = np.array(V) / 100; c = np.array([HEAD[q + 'Foot'][0], 0, HEAD[q + 'Foot'][2]]); V = c + (V - c) * [1.05, 1.03, 1.04]
        fwd = nz(HEAD[q + 'ToeBase'] * [1, 0, 1] - HEAD[q + 'Foot'] * [1, 0, 1]); b = (V - HEAD[q + 'ToeBase'] * [1, 0, 1]) @ fwd; wt = sm(b / .035 + .5); w = np.zeros((len(V), len(BONES))); w[:, BI[q + 'Foot']] = 1 - wt; w[:, BI[q + 'ToeBase']] = wt
        for f, m in zip(F, mid):
            o = out['sole' if m in (1, 2) else 'lace' if m in (3, 4) else 'upper']; f = list(f)
            for i in range(1, len(f) - 1): o[2].append((q, f[0], f[i], f[i + 1]))
        for o in out.values(): o[0].append((q, V, w))
    res = {}
    for k, (vs, _, ts, _) in out.items():
        off = {}; X = []; W = []; n = 0
        for q, V, w in vs: off[q] = n; n += len(V); X.append(V); W.append(w)
        res[k] = Part(np.concatenate(X), np.concatenate(W), np.array([[off[q] + a, off[q] + b, off[q] + c] for q, a, b, c in ts]), np.full(n, .8)).pack()
    return res
B = boots()
for p in B.values(): p.T = p.T[:, ::-1]

# ———— 头发：以头心为原点的一层起伏，按束分棱；发际线、鬓角、耳后、后颈一圈切出来
def ico(n):
    t = (1 + 5 ** .5) / 2; V = nz(np.array([(-1, t, 0), (1, t, 0), (-1, -t, 0), (1, -t, 0), (0, -1, t), (0, 1, t), (0, -1, -t), (0, 1, -t), (t, 0, -1), (t, 0, 1), (-t, 0, -1), (-t, 0, 1)], float))
    F = np.array([(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6), (7, 1, 8), (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1)])
    for _ in range(n):
        e = np.sort(np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]), 1); u, inv = np.unique(e, axis=0, return_inverse=True); inv = inv.ravel(); m = len(V) + inv.reshape(3, -1).T; V = np.r_[V, nz(V[u[:, 0]] + V[u[:, 1]])]
        F = np.concatenate([np.c_[F[:, 0], m[:, 0], m[:, 2]], np.c_[F[:, 1], m[:, 1], m[:, 0]], np.c_[F[:, 2], m[:, 2], m[:, 1]], m])
    return V, F
from scipy.spatial import cKDTree
hv = LP.X[(LP.X[:, 1] > 1.57) & (abs(LP.X[:, 0]) < .0835)]; ht = cKDTree(nz(hv - HC)); hr = np.linalg.norm(hv - HC, axis=1)
def scalp(D): d, i = ht.query(D, k=8); w = np.exp(-(d / .09) ** 2) + 1e-9; return (hr[i] * w).sum(1) / w.sum(1)
one = np.zeros(len(BONES)); one[BI['Head']] = 1
def solid(X, T, a=.9): return Part(X, np.tile(one, (len(X), 1)), T, np.full(len(X), a))
def merge(*ps):
    n = 0; T = []
    for p in ps: T.append(p.T + n); n += len(p.X)
    return Part(np.concatenate([p.X for p in ps]), np.concatenate([p.W for p in ps]), np.concatenate(T), np.concatenate([p.a for p in ps]))
def hair(thick, locks, amp, line, crown=(.10, 1, -.35), fringe=.0, swirl=.6, sub=4):
    D, F = ico(sub); az = np.arctan2(D[:, 0], D[:, 2]); el = np.arcsin(np.clip(D[:, 1], -1, 1)); c = nz(np.array(crown, float)); a = nz(np.cross(c, [0, 0, 1.])); b = np.cross(c, a); polar_ = np.arccos(np.clip(D @ c, -1, 1)); ph = np.arctan2(D @ a, D @ b) + swirl * polar_
    k = ph * locks / (2 * np.pi); f = np.abs((k % 1) - .5) * 2; ridge = 1 - f ** 1.7                          # 每束中间鼓、两边一道折
    A = np.degrees(np.abs(az)); lim = np.radians(np.interp(A, line[0], line[1])) - fringe * ridge * np.interp(A, [0, 55, 75], [1, 1, 0]) - .035 * ridge * np.interp(A, [100, 130], [0, 1])
    edge = sm((el - lim) / .30); r = scalp(D) + .0035 + (thick(A, el) + amp * (ridge - .5) * sm(polar_ / .5)) * (.35 + .65 * edge); P = solid(HC + D * r[:, None], F); P = slice_(P, el - lim)
    P = withn(P); return rim(P, lambda P, i: nz(HC - P.X[i]), .012)
def ball(c, r, n=2, sq=(1, 1, 1)): D, F = ico(n); return withn(solid(np.array(c) + D * r * np.array(sq), F))
def loft(P, R, seg=12, flat=.75):
    P = np.array(P, float); X = []; T = []
    for i in range(len(P)):
        d = nz(P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]); u = nz(np.cross(d, [1., 0, 0.02])); v = np.cross(d, u)
        for j in range(seg): t = 2 * np.pi * j / seg; g = 1 + .10 * np.cos(3 * t); X.append(P[i] + (u * np.cos(t) * flat + v * np.sin(t)) * R[i] * g)
    for i in range(len(P) - 1):
        for j in range(seg): a_, b_, c_, d_ = i * seg + j, i * seg + (j + 1) % seg, (i + 1) * seg + (j + 1) % seg, (i + 1) * seg + j; T += [(a_, c_, b_), (a_, d_, c_)]
    P_ = solid(np.array(X), np.array(T)); n_ = normals(P_.X, P_.T); k = (n_ * (P_.X - np.repeat(P, seg, 0))).sum() < 0
    if k: P_.T = P_.T[:, ::-1]
    return withn(P_)
SH = ([0, 34, 52, 64, 78, 92, 106, 120, 180], [27, 25, 12, -14, -10, 9, 0, -26, -34])        # 方位角 → 发际线仰角
LG = ([0, 30, 46, 60, 74, 86, 98, 112, 126, 180], [32, 29, 14, -20, -26, -2, 8, -4, -20, -28])
back = HC + [0, .012, -.108]; up = HC + [0, .098, -.058]
HAIR = {
    'short': hair(lambda A, e: .013 + .016 * sm((e - .35) / .7) + .006 * sm((60 - A) / 40), 15, .011, SH, fringe=.20, swirl=.75),
    'crop': hair(lambda A, e: .006 + .008 * sm((e - .4) / .5), 44, .0022, SH, fringe=.03, swirl=.2),
    'curly': hair(lambda A, e: .012 + .010 * sm((e - .2) / .7), 9, .004, SH, fringe=.10, swirl=.3, sub=4),
    'band': hair(lambda A, e: .012 + .020 * sm((e - .45) / .6), 17, .012, SH, fringe=-.02, swirl=.45, crown=(0, .75, .75)),
    'tail': hair(lambda A, e: .008 + .004 * sm(e), 26, .0045, LG, fringe=.02, swirl=0, crown=tuple(back - HC)),
    'bun': hair(lambda A, e: .008 + .004 * sm(e), 26, .0045, LG, fringe=.02, swirl=0, crown=tuple(up - HC)),
}
rng = np.random.default_rng(4); D, _ = ico(2); D = D[(np.degrees(np.arcsin(D[:, 1])) > np.interp(np.degrees(np.abs(np.arctan2(D[:, 0], D[:, 2]))), *SH) + 7)]
HAIR['curly'] = merge(HAIR['curly'], *[ball(HC + d * (scalp(d[None])[0] + .014 + .010 * max(0, d[1])), .021 + .006 * rng.random(), 1) for d in D])
HAIR['tail'] = merge(HAIR['tail'], loft([back + [0, .012, .006], back + [0, .020, -.022], back + [0, .006, -.052], back + [0, -.038, -.070], back + [0, -.095, -.068], back + [0, -.150, -.050], back + [0, -.172, -.040]], [.013, .017, .030, .035, .029, .015, .002]))
HAIR['bun'] = merge(HAIR['bun'], ball(up + nz(up - HC) * .014, .046, 3, (1.08, .92, 1.05)))
Db, Fb = ico(5); ax = nz(np.array([0, 1, .20])); h_ = Db @ ax; rb = scalp(Db) + .010; BAND = solid(HC + Db * rb[:, None], Fb); BAND = slice_(BAND, .47 - (BAND.X - HC) @ ax / np.linalg.norm(BAND.X - HC, axis=1)); BAND = slice_(BAND, (BAND.X - HC) @ ax / np.linalg.norm(BAND.X - HC, axis=1) - .22)
BAND = rim(withn(BAND), lambda P, i: nz(HC - P.X[i]), .008)
PARTS = dict(skin=SKIN, head=HEADP, shirt=SHIRT, trim=TRIM, hem=SHIRT_R, shorts=SHORTS, shortsTrim=SHTRIM, sock=SOCK, **B, band=BAND, **{'hair-' + k: v for k, v in HAIR.items()})

# ———— 导出：位置 uint16×3 + 描边粗细，法线 int8，4 根骨头
def weights(W):
    k = np.argsort(-W, 1)[:, :4]; w = np.take_along_axis(W, k, 1); w[w < .02] = 0; w /= w.sum(1, keepdims=True); b = np.floor(w * 255).astype(int); b[:, 0] += 255 - b.sum(1); return k.astype(np.uint8), b.astype(np.uint8)
allX = np.concatenate([p.X for p in PARTS.values()]); lo_ = allX.min(0) - .001; size = float((allX.max(0) - lo_).max() + .002); blob = b''; meta = []
for n, p in PARTS.items():
    e = p.X; nn = nz(p.W[:, len(BONES):]) if p.W.shape[1] > len(BONES) else normals(e, p.T); p.W = p.W[:, :len(BONES)]; q = np.round((e - lo_) / size * 65535).astype('<u2'); a = np.round(np.clip(p.a, 0, 1) * 65535).astype('<u2'); j, w = weights(p.W); T = p.T.astype('<u2')
    d = np.c_[q, a].astype('<u2').tobytes() + np.c_[np.round(nn * 127), np.zeros(len(nn))].astype('i1').tobytes() + j.tobytes() + w.tobytes() + T.tobytes(); d += b'\0' * (-len(d) % 4); meta.append(dict(name=n, at=len(blob), count=len(e), indices=int(T.size))); blob += d
R7 = [round(float(x), 5) for x in (-.011, -.073, .029)]
head = dict(face=dict(eye=[round(float(x), 4) for x in eyes['Left']], mouth=[round(float(x), 4) for x in mc], centre=[round(float(x), 4) for x in HC]), bones=[dict(name=b, parent=BI[p] if p else -1, at=[round(float(x), 5) for x in HEAD[b.split('~')[0]]]) for b, p in BONES], moving=NB, lo=[float(x) for x in lo_], size=size, grip=R7, ends={b: [round(float(x), 5) for x in HEAD[b]] for b in ('RightToeEnd', 'HeadEnd')}, parts=meta)
h = json.dumps(head, separators=(',', ':')).encode(); h += b' ' * (-len(h) % 4)
raw = b'BADI' + struct.pack('<I', len(h)) + h + blob; packed = gzip.compress(raw, 9, mtime=0); open(outf, 'wb').write(packed); print('packed', len(packed))
print('bytes', 8 + len(h) + len(blob), {n: (len(p.X), len(p.T)) for n, p in PARTS.items()}, 'tris', sum(len(p.T) for p in PARTS.values()))
