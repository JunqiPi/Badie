"""第三步：高模皮肤 + 垂好的衣服 + 鞋 + 一束一束的头发，打包成 public/game/athlete.bin。
第 3 版：每个点多 4 个字节 paint = 折痕、遮蔽、缝线、泛红；多一份省面数的索引；按列存差值，压得小。

从头做一遍（工作目录先建好）：
  python tailor.py <工作目录> <skin.npz> <hands.json> <SOMA_neutral.npz> <shoe 模块所在目录> [体型.npz]
  blender -b --factory-startup --python drape.py -- <工作目录>/fit.npz <工作目录>/a_ '{"sloose":0.14,"slong":0.05,"sbend":2.2}'
  python dress.py <工作目录> <输出.bin> <skin.npz> <hands.json> <SOMA_neutral.npz> <shoe 模块所在目录> [体型.npz]"""
import os, pickle, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__)); WORK, OUT = sys.argv[1:3]
src = open(os.path.join(HERE, 'athlete.py'), encoding='utf-8').read()
sys.argv = ['athlete.py', *sys.argv[3:7], os.path.join(WORK, 'base.bin'), *sys.argv[7:]]
exec(compile(src, 'athlete', 'exec'))
from scipy.sparse import csr_matrix
sys.path.insert(0, HERE); from lod import lod
from scipy.sparse.csgraph import reverse_cuthill_mckee as rcm
NBN = len(BONES)
def ring(n, T):
    e = np.unique(np.sort(np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]), 1), axis=0); i = np.r_[e[:, 0], e[:, 1]]; j = np.r_[e[:, 1], e[:, 0]]; A = csr_matrix((np.ones(len(i)), (i, j)), (n, n)); return A.multiply(1 / np.maximum(np.asarray(A.sum(1)), 1)).tocsr()
def smooth(A, X, n, k=.5):
    for _ in range(n): X = X + k * (A @ X - X)
    return X
class Q:   # 新的零件：位置、权重、三角形、法线、描边粗细、paint
    def __init__(s, X, W, T, N=None, a=None, paint=None):
        s.X, s.W, s.T = X, W, T; s.N = normals(X, T) if N is None else N; s.a = np.ones(len(X)) if a is None else a; s.p = np.tile([0., .6, 1., 0.], (len(X), 1)) if paint is None else paint
    def cols(s): return np.c_[s.W, s.N, s.p, s.a]
    @staticmethod
    def of(X, C, T): return Q(X, C[:, :NBN], T, nz(C[:, NBN:NBN + 3]), C[:, NBN + 7], C[:, NBN + 3:NBN + 7])
def cutq(q, d):
    P = slice_(Part(q.X, q.cols(), q.T), d); return Q.of(P.X, P.W, P.T)
def cutq2(q, d, extra):
    P = slice_(Part(q.X, np.c_[q.cols(), extra], q.T), d); return Q.of(P.X, P.W[:, :-extra.shape[1]], P.T), P.W[:, -extra.shape[1]:]
def fold(q, depth=.028, thick=.0035):
    """边口往里翻一圈：看得见布的厚度，从底下看也不露空。paint 第一个数记 1 = 里层：法线朝里，加厚削薄、摆动都要跟着外层走"""
    b = borders(q.T); ids = np.array(sorted({i for e in b for i in e})); at = -np.ones(len(q.X), int); at[ids] = np.arange(len(ids)); A = ring(len(q.X), q.T); n0 = normals(q.X, q.T); t = (A @ q.X - q.X)[ids]; 
    nb_ = {}; 
    for a_, b_ in b: nb_.setdefault(a_, []).append(b_); nb_.setdefault(b_, []).append(a_)
    tan = nz(np.array([q.X[nb_[i][0]] - q.X[nb_[i][-1]] for i in ids])); t = nz(t - (t * tan).sum(1)[:, None] * tan - (t * n0[ids]).sum(1)[:, None] * n0[ids])
    Y1 = q.X[ids] - n0[ids] * thick; Y2 = q.X[ids] + t * depth - n0[ids] * thick * 1.6; n = len(q.X); m = len(ids); T = []
    for a_, b_ in b: i, j = at[a_], at[b_]; T += [(b_, a_, n + i), (b_, n + i, n + j), (n + j, n + i, n + m + i), (n + j, n + m + i, n + m + j)]
    C = q.cols()[ids]; C1 = C.copy(); C1[:, NBN:NBN + 3] = -n0[ids]; C1[:, NBN + 3] = 1; C1[:, NBN + 4] = .05; C1[:, NBN + 5] = 1; C1[:, NBN + 7] = 0; C2 = C1.copy()
    return Q.of(np.r_[q.X, Y1, Y2], np.r_[q.cols(), C1, C2], np.r_[q.T, np.array(T)])
def near_weights(X0, src_):
    t = cKDTree(src_['X']); d, i = t.query(X0, k=6); w = 1 / (d + 1e-4) ** 2; w /= w.sum(1, keepdims=True); return (src_['W'][i] * w[:, :, None]).sum(1)
def crease(A, X, N, s=2):
    """布往里折的地方：越深越大。先抹掉碎的，只留大褶"""
    Y = smooth(A, X, s, .5); h = ((A @ Y - Y) * N).sum(1); h = h + (A @ h - h) * .6; return h
FIT = pickle.load(open(os.path.join(WORK, 'fit.pkl'), 'rb'))
def garment(name, src_, n_shade, lo_, hi_):
    z = np.load(os.path.join(WORK, f'a_{name}.npz')); X, X0, T = z['X'], z['X0'], z['T']; X = X.astype(float)
    from scipy.sparse.csgraph import connected_components
    e_ = np.concatenate([T[:, [0, 1]], T[:, [1, 2]]]); lab = connected_components(csr_matrix((np.ones(len(e_)), (e_[:, 0], e_[:, 1])), (len(X), len(X))), directed=False)[1]; T = T[lab[T[:, 0]] == np.bincount(lab).argmax()]; A = ring(len(X), T); W = smooth(A, near_weights(X0, src_), 3); W /= W.sum(1, keepdims=True)
    n1 = normals(X, T)
    if (n1 * (X - [0, 0, -.03]) * [1, 0, 1]).sum() < 0: T = T[:, ::-1]; n1 = -n1
    s3, s40 = smooth(A, X, n_shade, .5), smooth(A, X, 45, .5); N = nz(normals(smooth(A, X, 12, .5), T)); N = nz(smooth(A, N, 4)); c = crease(A, X, n1); k = np.clip((c - lo_) / (hi_ - lo_), 0, 1); print(name, 'crease q', np.quantile(c, [.5, .8, .9, .95, .99]).round(5))
    p = np.tile([0., 1., 1., 0.], (len(X), 1)); p[:, 0] = k * 0; p[:, 3] = np.maximum(armw(W, 'Right'), armw(W, 'Left')) if name == 'shirt' else 0
    # 大褶的凹面压暗、鼓面提亮：褶皱不靠灯也看得出来
    m1, m2 = smooth(A, X, 4), smooth(A, X, 40); rel = ((m1 - m2) * normals(m2, T)).sum(1); rel = rel - smooth(A, rel[:, None], 90)[:, 0]; rel = smooth(A, rel[:, None], 9)[:, 0]; print(name, 'relief mm', (np.quantile(rel, [.02, .1, .5, .9, .98]) * 1000).round(2)); p[:, 1] = np.clip(.6 + rel / .120, .56, .64); return Q(X, W, T, N, None, p), X0
def seam(*ds):   # 几条缝线合成一个带正负的距离：0 就是线，6 厘米封顶
    s = np.prod([np.sign(d) for d in ds], 0); return np.clip(s * np.min([np.abs(d) for d in ds], 0) / .06, -1, 1) * .5 + .5
if True:
    SH_, X0 = garment('shirt', FIT['shirt'], 8, .00030, .0013); fakeP = lambda X, W: Part(X, W, None)
    PN_, P0_ = garment('shorts', FIT['shorts'], 8, .00028, .0013); tp_ = cKDTree(PN_.X); d_, i_ = tp_.query(SH_.X, k=8); w_ = 1 / (d_ + .004) ** 2; w_ /= w_.sum(1, keepdims=True); hem_ = sm((1.01 - SH_.X[:, 1]) / .11)[:, None]; SH_.W = SH_.W * (1 - hem_) + (PN_.W[i_] * w_[:, :, None]).sum(1) * hem_
    dcol = coll(X0); dsl = sl(Part(X0, SH_.W, np.zeros((0, 3), int), np.ones(len(X0))), .66); dhem = X0[:, 1] - .872
    arm_ = (np.maximum(armw(SH_.W, 'Right'), armw(SH_.W, 'Left')) - .42) * .11
    SH_.p[:, 2] = seam(dcol - .021, dsl * .28 - .0185, dhem - .016, arm_)
    def foldx(q, ex, depth, thick=.0035):
        f = fold(q, depth, thick); b_ = borders(q.T); ids = np.array(sorted({i for e in b_ for i in e})); return f, np.r_[ex, ex[ids], ex[ids]]
    SF, ex = foldx(SH_, np.c_[dcol, dsl, dhem], .022)
    a1, e1 = cutq2(SF, ex[:, 0] - .018, ex); collar_ = cutq(SF, .018 - ex[:, 0]); SHIRT2, _ = cutq2(a1, e1[:, 1] - .055, e1); CUFF = cutq(a1, .055 - e1[:, 1])
    dl = lg(P0_, .66); side_ = np.abs(P0_[:, 2] + .02) * 1.0
    PN_.p[:, 2] = seam(dl * .43 - .022, np.where(np.abs(P0_[:, 0]) > .08, P0_[:, 2] + .018, .2))
    PF, ex = foldx(PN_, dl[:, None], .03); sh2 = cutq(PF, ex[:, 0] - .035); shT = cutq(PF, .035 - ex[:, 0])
    print('tris', len(SHIRT2.T), len(collar_.T), len(CUFF.T), len(sh2.T))
# ———— 皮肤：高模，只留露在外面的
def vis(X, W): return np.maximum.reduce([np.where(X[:, 1] > 1.36, np.maximum(.034 - coll(X), X[:, 1] - nb[1] - .055), -1), .10 - sl(Part(X, W, None, np.ones(len(X))), .66), np.where(X[:, 1] < .8, .09 - lg(X, .66), -1)])
bad = np.zeros(len(co), bool)
for k in ('segment_mouth_bag', 'segment_eye_bags'): bad[so[k]] = True
HT = tri(QF); HT = HT[~bad[HT].any(1)]; HX = co.copy(); HW = WB.copy(); loops = []
nx = {}
for a_, b_ in borders(HT): nx[b_] = a_
while nx:
    k = next(iter(nx)); lp = [k]; n_ = nx.pop(k)
    while n_ in nx: lp.append(n_); n_ = nx.pop(n_)
    loops.append(lp)
print('loops', [(len(l), HX[l].mean(0).round(3).tolist()) for l in loops])
for lp in loops:
    c_ = HX[lp].mean(0)
    if c_[1] < 1.5: continue
    prev = lp; rings = 4                                       # 一圈一圈往中间补，补出来的面也匀
    for r in range(1, rings):
        ids = list(range(len(HX), len(HX) + len(lp))); f = r / rings; HX = np.r_[HX, HX[lp] * (1 - f) + c_ * f]; HW = np.r_[HW, HW[lp]]; m = len(lp)
        HT = np.r_[HT, [(prev[i], prev[(i + 1) % m], ids[(i + 1) % m]) for i in range(m)], [(prev[i], ids[(i + 1) % m], ids[i]) for i in range(m)]]; prev = ids
    HX = np.r_[HX, c_[None]]; HW = np.r_[HW, HW[lp].mean(0)[None]]; m = len(lp); HT = np.r_[HT, [(prev[i], prev[(i + 1) % m], len(HX) - 1) for i in range(m)]]
AH = ring(len(HX), HT)
def local(X, c, r, soft, n, k=.6, sq=(1, 1, .45)):
    z = sm((r - np.linalg.norm((X - c) * sq, axis=1)) / soft)[:, None]
    for _ in range(n): X = X + z * k * (AH @ X - X)
    return X
for q in ('Right', 'Left'): HX = local(HX, eyes[q], .034, .014, 90)
HX = local(HX, mc + [0, .002, 0], .034, .016, 40)
jaw = sm((1.632 - HX[:, 1]) / .07) * HW[:, BI['Head']] * sm((HX[:, 2] + .02) / .05); HX[:, 0] *= 1 - .10 * jaw; HX[:, 1] -= .004 * jaw * sm((HX[:, 2] - .04) / .04)
nose_ = sm(1 - np.linalg.norm((HX - [0, 1.622, .128]) * [1.2, .8, 1], axis=1) / .036); HX[:, 2] -= .0045 * nose_
# 全身轻抹一遍：去掉扫描的小疙瘩，手和耳朵不动
hands_ = (HW[:, [BI['RightHand'], BI['LeftHand']]].sum(1) > .3); face_ = HX[:, 1] > 1.52
z = np.where(hands_ | face_, 0, 1)[:, None]
for _ in range(6): HX = HX + z * .5 * (AH @ HX - HX)
hN = normals(HX, HT)
smo = HX.copy()
for _ in range(14): smo = smo + np.where(hands_, .12, .5)[:, None] * (AH @ smo - smo)
sN = nz(normals(smo, HT))
egg2 = nz((HX - HC + [0, .03, 0]) * [1, .8, .95]); ear2 = sm((abs(HX[:, 0]) - .078) / .008) * (HX[:, 1] > 1.55) * sm((.03 - HX[:, 2]) / .02); hd = HW[:, BI['Head']]; fw2 = .80 * sm((HX[:, 1] - 1.545) / .03) * (1 - ear2) * hd
sN = nz(sN * (1 - fw2)[:, None] + egg2 * fw2[:, None]); sN = nz(np.where((ear2 > .3)[:, None], hN, sN))
pp = np.tile([0., .6, 1., 0.], (len(HX), 1))
# 折痕：耳朵、指缝；遮蔽：下巴底下、领口里
cv = ((AH @ HX - HX) * hN).sum(1); cv = cv + (AH @ cv - cv) * .5
pp[:, 0] = np.where(hands_, np.clip((cv - .00022) / .0006, 0, 1), np.where(ear2 > .3, np.clip((cv - .00020) / .0006, 0, 1), 0))
under_ = np.clip((1.560 - HX[:, 1]) / .03, 0, 1) * sm((HX[:, 1] - 1.40) / .05) * sm((HX[:, 2] + .075) / .05) * (1 - .0 * hd); pp[:, 1] = smooth(AH, (.6 - .50 * under_ * (1 - fw2 / .8) + .385 * fw2 / .80)[:, None], 14)[:, 0]
for q in ('Right', 'Left'):
    for j_, r_, s_ in ((HEAD[q + 'ForeArm'], .06, .55), (HEAD[q + 'Shin'] + [0, .02, .03], .07, .5)): pp[:, 3] = np.maximum(pp[:, 3], s_ * sm(1 - np.linalg.norm(HX - j_, axis=1) / r_))
pp[:, 3] = np.maximum(pp[:, 3], np.where(hands_, .45, 0)); pp[:, 3] = np.maximum(pp[:, 3], .6 * ear2); pp[:, 3] = smooth(AH, pp[:, 3:4], 4)[:, 0]
SKQ = Q(HX, HW, HT, sN, None, pp); SKQ = cutq(SKQ, vis(SKQ.X, SKQ.W)); SKQ = cutq(SKQ, SKQ.X[:, 1] - (HEAD['RightFoot'][1] + FOOT))
hh = SKQ.W[:, BI['Head']] > .35; hf = hh[SKQ.T].all(1)
HEADQ = Q(SKQ.X, SKQ.W, SKQ.T[hf], SKQ.N, SKQ.a * .8, SKQ.p); SKQ = Q(SKQ.X, SKQ.W, SKQ.T[~hf], SKQ.N, np.where(SKQ.W[:, BI['RightHand']] + SKQ.W[:, BI['LeftHand']] > .5, .6, 1.), SKQ.p)
def old(P): W_ = P.W[:, :NBN]; return Q(P.X, W_, P.T, nz(P.W[:, NBN:NBN + 3]) if P.W.shape[1] > NBN else None, P.a)
SHIRTQ, CUFFQ, COLQ, SHTQ = SHIRT2, CUFF, collar_, shT
join = lambda *q: Q.of(np.concatenate([a_.X for a_ in q]), np.concatenate([a_.cols() for a_ in q]), np.concatenate([a_.T + sum(len(b_.X) for b_ in q[:i]) for i, a_ in enumerate(q)]))
sockh = Q(HX + hN * .0035, HW, HT, sN); FT = HEAD['RightFoot'][1] + FOOT
sockh = cutq(cutq(sockh, FT - sockh.X[:, 1]), cutq(sockh, FT - sockh.X[:, 1]).X[:, 1] - .045); SOCKQ = fold(sockh, .012, .002); SOCKQ.p[:, 2] = seam(FT - SOCKQ.X[:, 1] - .012, FT - SOCKQ.X[:, 1] - .021)
# ———— 头发：一束一束的。每束是一根有棱的尖锥，贴着头皮长出来，顺着发流走
def tress(line, flow, length, lift, width, thick, step, seed=3, cover=None, seg=7, base=None, keepn=.22):
    rng_ = np.random.default_rng(seed); n = int(4 * np.pi / step ** 2); i = np.arange(n) + .5; ph = np.arccos(1 - 2 * i / n); th_ = np.pi * (1 + 5 ** .5) * i; D_ = np.stack([np.cos(th_) * np.sin(ph), np.cos(ph), np.sin(th_) * np.sin(ph)], 1)
    az_ = np.degrees(np.arctan2(D_[:, 0], D_[:, 2])); el_ = np.degrees(np.arcsin(D_[:, 1])); D_ = D_[el_ > np.interp(np.abs(az_), *line)]; D_ = D_[np.argsort(D_[:, 1] * .3 - D_[:, 2] * 0)]
    Xs, Ts, Ns, Ps, As = [], [], [], [], []; n0 = 0
    for d in D_:
        d = nz(d + rng_.normal(0, step * .16, 3)); az = np.degrees(np.arctan2(d[0], d[2])); el = np.degrees(np.arcsin(d[1])); L = length(az, el) * rng_.uniform(.82, 1.18); w0 = width(az, el) * rng_.uniform(.85, 1.15); r0 = scalp(d[None])[0]; p_ = HC + d * (r0 - .003); li = np.radians(lift(az, el) + rng_.normal(0, 5)); tw = rng_.normal(0, .16); P_ = [p_]; U_ = []
        for k in range(seg):
            o = nz(p_ - HC); f = flow(o, az, el); f = nz(f - o * (f @ o)); sd = np.cross(o, f); f = nz(f + sd * tw); a_ = li * (1 - .75 * k / seg) - .10 * k / seg; st = nz(f * np.cos(a_) + o * np.sin(a_)); p_ = p_ + st * L / seg; o = nz(p_ - HC); lo__ = scalp(o[None])[0] + .004 + .0012 * k; rr_ = np.linalg.norm(p_ - HC); p_ = HC + o * max(rr_, lo__); P_.append(p_); U_.append(st)
        P_ = np.array(P_); U_ = np.array(U_ + [U_[-1]]); O_ = nz(P_ - HC); S_ = nz(np.cross(U_, O_)); O2 = np.cross(S_, U_); t_ = np.linspace(0, 1, seg + 1); wd = w0 * np.interp(t_, [0, .2, .5, .8, 1], [.80, 1, .74, .34, .02]); hd2 = thick * np.interp(t_, [0, .3, .7, 1], [.7, 1, .7, .05])
        R_ = np.stack([P_ - S_ * wd[:, None], P_ + O2 * hd2[:, None], P_ + S_ * wd[:, None], P_ - O2 * (hd2 * .35)[:, None]], 1); X_ = R_.reshape(-1, 3); T_1 = []
        for a in range(seg):
            for b in range(4): i0, i1, i2, i3 = a * 4 + b, a * 4 + (b + 1) % 4, a * 4 + 4 + (b + 1) % 4, a * 4 + 4 + b; T_1 += [(i0, i2, i1), (i0, i3, i2)]
        T_1 += [(0, 1, 2), (0, 2, 3)]; T_1 = np.array(T_1); nn_ = normals(X_, T_1)
        if (nn_ * (X_ - np.repeat(P_, 4, 0))).sum() < 0: T_1 = T_1[:, ::-1]; nn_ = -nn_
        nn_ = nz(nn_ * keepn + np.repeat(O_, 4, 0) * (1 - keepn)); pt = np.tile([0., .6, 1., 0.], (len(X_), 1)); pt[:, 1] = np.repeat(np.interp(t_, [0, .35, 1], [.25, .52, .62]), 4); pt[:, 2] = np.repeat(rng_.uniform(0, 1), len(X_)); pt[:, 3] = np.repeat(t_, 4)
        Xs.append(X_); Ts.append(T_1 + n0); Ns.append(nn_); Ps.append(pt); As.append(np.full(len(X_), .8)); n0 += len(X_)
    X_ = np.concatenate(Xs); q_ = Q(X_, np.tile(one, (len(X_), 1)), np.concatenate(Ts), np.concatenate(Ns), np.concatenate(As), np.concatenate(Ps))
    return join(old(base), q_) if base is not None else q_
crown_ = nz(np.array([.06, .92, -.38]))
def swirl_(o): return nz(o - crown_ * (o @ crown_))                     # 从发旋往外
IP = np.interp
TOPL = ([0, 30, 44, 54, 66, 90, 120, 150, 180], [25, 24, 21, 20, 23, 27, 24, 15, 9])
crop2 = tress(TOPL, lambda o, az, el: swirl_(o) * .8 + np.array([.25, .35 * (abs(az) < 60), .55]), lambda az, el: IP(el, [25, 50, 90], [.070, .086, .076]) * IP(abs(az), [0, 60, 140], [1.12, .74, .70]), lambda az, el: IP(abs(az), [0, 50, 110, 180], [66, 40, 18, 8]) * IP(el, [10, 40, 90], [.6, 1, .75]), lambda az, el: .0165, .0110, .225, 5, base=hair(lambda A, e: .003 + .005 * sm((e - .45) / .6), 30, .001, TOPL, fringe=.02, swirl=.2))
SHL = ([0, 34, 50, 60, 70, 78, 88, 100, 112, 128, 180], [29, 27, 17, -5, -12, -8, 5, 3, -13, -22, -30])
short2 = tress(SHL, lambda o, az, el: swirl_(o) + np.array([.18, 0, .15]), lambda az, el: IP(abs(az), [0, 40, 80, 180], [.074, .066, .050, .050]), lambda az, el: IP(abs(az), [0, 60, 120, 180], [44, 26, 12, 10]) * IP(el, [0, 40, 90], [.5, 1, .7]), lambda az, el: .0135, .0075, .200, 11, base=hair(lambda A, e: .007 + .006 * sm((e - .35) / .7), 15, .003, SHL, fringe=.03, swirl=.75))
band2 = tress(([0, 34, 50, 60, 70, 80, 90, 100, 112, 128, 180], [52, 50, 40, 6, -10, -5, 6, 4, -12, -22, -30]), lambda o, az, el: swirl_(o) + np.array([0, .3, -.5]), lambda az, el: IP(abs(az), [0, 60, 180], [.062, .058, .052]), lambda az, el: IP(abs(az), [0, 60, 120, 180], [58, 40, 16, 10]), lambda az, el: .0135, .0075, .205, 7, base=hair(lambda A, e: .007 + .006 * sm((e - .45) / .6), 17, .003, SH, fringe=-.02, swirl=.45, crown=(0, .75, .75)))
# 往后梳：发流都朝脑后那个结走
def tie_(knot, line, w, thick, step, seed, back):
    k0 = nz(np.array(knot))
    return tress(line, lambda o, az, el: k0 - o * (o @ k0), lambda az, el: .105, lambda az, el: IP(el, [0, 40, 90], [3, 6, 9]), lambda az, el: w, thick, step, seed, base=back, keepn=.18)
SLK = ([0, 26, 40, 52, 62, 70, 78, 88, 100, 112, 128, 180], [39, 38, 31, 15, -6, -13, -8, 5, 3, -13, -24, -33])
def strand(P_, wd, hd2, z, side=None, keepn=.25, w0=0., w1=1., seg=None):
    """顺着给好的一串点长一束；P_ 是中心线，wd、hd2 是每一节的半宽半厚"""
    P_ = np.asarray(P_, float); n_ = len(P_); U_ = nz(np.gradient(P_, axis=0)); ref = np.asarray(side, float); S_ = nz(np.cross(U_, ref)); O2 = np.cross(S_, U_); R_ = np.stack([P_ - S_ * wd[:, None], P_ + O2 * hd2[:, None], P_ + S_ * wd[:, None], P_ - O2 * (hd2 * .5)[:, None]], 1); X_ = R_.reshape(-1, 3); T_1 = []
    for a in range(n_ - 1):
        for b in range(4): i0, i1, i2, i3 = a * 4 + b, a * 4 + (b + 1) % 4, a * 4 + 4 + (b + 1) % 4, a * 4 + 4 + b; T_1 += [(i0, i2, i1), (i0, i3, i2)]
    T_1 += [(0, 1, 2), (0, 2, 3)]; T_1 = np.array(T_1); nn_ = normals(X_, T_1)
    if (nn_ * (X_ - np.repeat(P_, 4, 0))).sum() < 0: T_1 = T_1[:, ::-1]; nn_ = -nn_
    t_ = np.linspace(0, 1, n_); pt = np.tile([0., .6, 1., 0.], (len(X_), 1)); pt[:, 1] = np.repeat(np.interp(t_, [0, .3, 1], [.36, .56, .62]), 4); pt[:, 2] = z; pt[:, 3] = np.repeat(w0 + (w1 - w0) * t_, 4)
    return X_, T_1, nn_, pt
def bundle(list_, keep=None):
    Xs, Ts, Ns, Ps, n0 = [], [], [], [], 0
    for X_, T_1, nn_, pt in list_: Xs.append(X_); Ts.append(T_1 + n0); Ns.append(nn_); Ps.append(pt); n0 += len(X_)
    X_ = np.concatenate(Xs); return Q(X_, np.tile(one, (len(X_), 1)), np.concatenate(Ts), np.concatenate(Ns), np.full(len(X_), .8), np.concatenate(Ps))
rg = np.random.default_rng(4)
def ringtie(c_, ax_, rad, th):   # 皮筋：一小圈
    ax_ = nz(ax_); u_ = nz(np.cross(ax_, [1, 0, 0])); v_ = np.cross(ax_, u_); a_ = np.linspace(0, 2 * np.pi, 15); C_ = c_ + rad * (np.cos(a_)[:, None] * u_ + np.sin(a_)[:, None] * v_); return strand(C_, np.full(15, th), np.full(15, th), .1, side=ax_, w0=0, w1=0)
# 马尾：结在脑后偏上，十几束往下散开，尾巴尖
kt = nz(np.array([0., .30, -1.])); KT = HC + kt * (scalp(kt[None])[0] + .012); tl = []
for k in range(17):
    a = 2 * np.pi * k * .618; r_ = np.sqrt((k + .5) / 17); ox, oy = r_ * np.cos(a), r_ * np.sin(a); L = .235 * (1 - .22 * r_) * rg.uniform(.9, 1.1); t = np.linspace(0, 1, 9); y = .012 * np.sin(t * 2.2) - .72 * L * t ** 1.45 - oy * .004; z = -(.050 * np.sin(np.minimum(t * 2.3, 1.57)) + .16 * L * t) - .018 * oy * np.sin(np.pi * np.minimum(t * 1.1, 1)); x = ox * (.010 + .021 * np.sin(np.pi * np.minimum(t * .95 + .06, 1)))
    tl.append(strand(KT + np.stack([x, y, z], 1), .0145 * np.interp(t, [0, .25, .6, .85, 1], [.55, 1, .85, .42, .03]), .0085 * np.interp(t, [0, .3, .8, 1], [.7, 1, .5, .05]), rg.uniform(.35, 1), side=[ox * .8, .5, -1. - oy * .3]))
tl.append(ringtie(KT + kt * .006, kt, .0125, .0042))
tail2 = join(tie_(kt, SLK, .0135, .0050, .185, 21, hair(lambda A, e: .006 + .003 * sm((e - .3) / .7), 0, 0, SLK, fringe=.0, swirl=0)), bundle(tl))
# 丸子：几束头发绕着结盘成一团，再翘出两小撮
kb = nz(np.array([0., .80, -.62])); KB = HC + kb * (scalp(kb[None])[0] + .024); ub = nz(np.cross(kb, [1, 0, 0])); vb_ = np.cross(kb, ub); bl = []
for k in range(9):
    t = np.linspace(0, 1, 13); a = 2 * np.pi * (k / 9 + t * .92); lat = np.radians(IP(t, [0, .5, 1], [-38, 18 + 30 * np.sin(k * 2.4), 72])); R_ = .031; C_ = KB + R_ * (np.cos(lat)[:, None] * (np.cos(a)[:, None] * ub + np.sin(a)[:, None] * vb_) + .86 * np.sin(lat)[:, None] * kb); out_ = nz(C_ - KB); X_, T_1, nn_, pt = strand(C_, .0128 * np.interp(t, [0, .2, .7, 1], [.7, 1, .8, .1]), .0078 * np.interp(t, [0, .2, .8, 1], [.6, 1, .8, .1]), rg.uniform(.35, 1), side=kb + 1e-3)
    nn_ = nz(nn_ * .35 + nz(X_ - KB) * .65); pt[:, 3] = .25; bl.append((X_, T_1, nn_, pt))
for sx in (-1, 1): t = np.linspace(0, 1, 6); bl.append(strand(KB + kb * .010 + np.stack([sx * (.006 + .030 * t), .022 * t - .012 * t ** 2, -.010 - .030 * t], 1), .0055 * np.interp(t, [0, .4, 1], [1, .8, .03]), .003 * np.interp(t, [0, .4, 1], [1, .8, .03]), .8, side=[0, 1, .2], w0=.3))
ballX = nz(DD_ := np.array([[np.sin(p_) * np.cos(q_), np.cos(p_), np.sin(p_) * np.sin(q_)] for p_ in np.linspace(.02, np.pi - .02, 9) for q_ in np.linspace(0, 2 * np.pi, 15)[:-1]])); bt = []
for i in range(8):
    for j in range(14): a0, a1, b0, b1 = i * 14 + j, i * 14 + (j + 1) % 14, i * 14 + 14 + j, i * 14 + 14 + (j + 1) % 14; bt += [(a0, a1, b0), (a1, b1, b0)]
bt = np.array(bt); bpt = np.tile([0., .42, .2, .25], (len(ballX), 1)); core = Q(KB + ballX * .0285, np.tile(one, (len(ballX), 1)), bt, ballX, np.full(len(ballX), .8), bpt)
if (normals(core.X, core.T) * ballX).sum() < 0: core.T = core.T[:, ::-1]
bun2 = join(tie_(kb, SLK, .0135, .0050, .185, 22, hair(lambda A, e: .006 + .003 * sm((e - .3) / .7), 0, 0, SLK, fringe=.0, swirl=0)), core, bundle(bl))
# 卷发：每一束自己打一个弯再翘起来
CUL = ([0, 34, 50, 60, 70, 80, 90, 100, 112, 128, 180], [31, 28, 18, 0, -8, -4, 6, 4, -12, -20, -27])
def curl_(o, az, el): sd = np.cross(o, crown_); return swirl_(o) + 1.5 * nz(sd) * np.sin(az * .13 + el * .21) + np.array([0, .3, .1])
curly2 = join(tress(CUL, curl_, lambda az, el: IP(abs(az), [0, 70, 180], [.066, .058, .054]), lambda az, el: IP(abs(az), [0, 60, 180], [88, 80, 62]), lambda az, el: .0175, .0130, .225, 31, base=hair(lambda A, e: .016 + .012 * sm((e - .2) / .8), 9, .005, CUL, fringe=.03, swirl=.2), keepn=.35), tress(CUL, lambda o, az, el: -curl_(o, az, el) + np.array([0, .8, .2]), lambda az, el: .060, lambda az, el: 74, lambda az, el: .0155, .0120, .285, 33, keepn=.35))
HAIR2 = {'hair-crop': crop2, 'hair-short': short2, 'hair-band': band2, 'hair-tail': tail2, 'hair-bun': bun2, 'hair-curly': curly2}
# 两边推短：头皮上一层青茬，越往上越深
D_h = nz(HEADQ.X - HC); az_h = np.degrees(np.abs(np.arctan2(D_h[:, 0], D_h[:, 2]))); el_h = np.degrees(np.arcsin(np.clip(D_h[:, 1], -1, 1))); lo_h = np.interp(az_h, [0, 40, 50, 60, 70, 80, 95, 108, 120, 135, 180], [40, 40, 26, 8, -10, -8, 8, 0, -14, -20, -24]); hi_h = np.interp(az_h, *TOPL)
HEADQ.p[:, 2] = np.clip((el_h - lo_h) / np.maximum(hi_h - lo_h, 8), 0, 1) * (1 - np.where(HEADQ.X[:, 1] > 1.55, sm((abs(HEADQ.X[:, 0]) - .083) / .006), 0))
NEW = dict(skin=SKQ, head=HEADQ, shirt=SHIRTQ, trim=join(COLQ, CUFFQ), shorts=sh2, shortsTrim=SHTQ, sock=SOCKQ, **{k: old(PARTS[k]) for k in PARTS if k in ('upper', 'sole', 'lace', 'band') or k.startswith('hair-')}); NEW.update(HAIR2)
KEEP = dict(skin=.24, head=.24, shirt=.26, trim=.5, shorts=.26, shortsTrim=.5, sock=.3, upper=.35, sole=.4, lace=.25, band=.2)
def planes(a):   # 每一列存和上一行的差，高低字节分开放
    a = np.asarray(a); d = np.diff(a, axis=0, prepend=np.zeros((1, a.shape[1]), a.dtype)).astype(a.dtype); return b''.join(np.ascontiguousarray(d[:, k]).view('u1').reshape(len(d), -1)[:, b].tobytes() for k in range(a.shape[1]) for b in range(a.dtype.itemsize))
def fan_(T):     # 三角形：先转到最小的点打头，再排好；存 第一个点和上一行的差、另两个点和第一个点的差
    T = np.asarray(T); k = T.argmin(1); r_ = np.arange(len(T)); T = np.stack([T[r_, k], T[r_, (k + 1) % 3], T[r_, (k + 2) % 3]], 1); T = T[np.lexsort((T[:, 2], T[:, 1], T[:, 0]))]; d = np.stack([np.diff(T[:, 0], prepend=0), T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]], 1).astype('<u2'); return b''.join(np.ascontiguousarray(d[:, i]).view('u1').reshape(len(d), 2)[:, b].tobytes() for i in range(3) for b in range(2))
def pack2(parts, out):
    global blob
    for p in parts.values():
        u = np.unique(p.T); m = -np.ones(len(p.X), int); m[u] = np.arange(len(u)); T_ = m[p.T]; u = u[(o_ := np.asarray(rcm(ring(len(u), T_), True), int))]; m[u] = np.arange(len(u)); p.X, p.W, p.N, p.a, p.p, p.T = p.X[u], p.W[u], p.N[u], p.a[u], p.p[u], m[p.T]   # 相邻的点存在一起，压得小，显卡也省
    allx = np.concatenate([p.X for p in parts.values()]); lo1 = allx.min(0) - .001; size1 = float((allx.max(0) - lo1).max() + .002); blob_ = b''; meta_ = []
    small = {n: lod(p.X, p.T, p.W, KEEP.get(n, .32), n in ('skin', 'head')) for n, p in parts.items()}
    for n, p in parts.items():
        q_ = np.round((p.X - lo1) / size1 * 65535).astype('<u2'); a_ = np.round(np.clip(p.a, 0, 1) * 65535).astype('<u2'); j, w = weights(p.W); T = p.T.astype('<u2')
        d = b''.join(planes(c_) for c_ in (np.c_[q_, a_].astype('<u2'), np.round(nz(p.N) * 127).astype('i1').astype('u1'), j, w, np.round(np.clip(p.p, 0, 1) * 255).astype(np.uint8))) + fan_(p.T) + fan_(small[n]); meta_.append(dict(name=n, at=len(blob_), count=len(p.X), indices=int(T.size), lite=int(small[n].size))); blob_ += d
    hd_ = dict(head, version=3, lo=[float(x) for x in lo1], size=size1, parts=meta_); h = json.dumps(hd_, separators=(',', ':')).encode(); h += b' ' * (-len(h) % 4); raw = b'BADI' + struct.pack('<I', len(h)) + h + blob_; z_ = gzip.compress(raw, 9, mtime=0); open(out, 'wb').write(z_)
    print('packed KB', len(z_) // 1024, {n: (len(p.X), len(p.T), len(small[n])) for n, p in parts.items()})
pack2(NEW, OUT)
