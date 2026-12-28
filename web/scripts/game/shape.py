"""体型：把真人体型数据变成滑杆，打包成 public/game/shape.bin。

数据是 SOMA 的体型主成分（Apache 2.0，来自近万个真人扫描）。随机抽几千个身体，在网格上量肩宽、腰围这些，
再按统计关系求“这一项变、别的项不变时，最可能的身体变化”（Allen 2003 那种做法）。骨头方向一律摆回标准站姿，
只留长短粗细，所以同一套动作谁都能用。主成分里没有的（肌肉块、脸型）用手捏的小鼓包补。

存法：身体、上衣、短裤各有一张只有左半边的粗网格，每根滑杆存粗网格上每个点挪多少；模型上的点落在哪个
粗三角形里也存着，运行时插值（src/game/scene/shape.ts）。

用法：python shape.py <SOMA_neutral.npz> <工作目录（要有 tailor.py 出的 fit.pkl）> <athlete.bin> <输出 shape.bin>
athlete.bin 重新打包以后，只要皮肤、头、衣服的点变了，就要重跑一次。"""
import gzip, json, os, pickle, struct, sys
import numpy as np
from scipy.ndimage import gaussian_filter
from scipy.sparse import coo_matrix, csr_matrix, eye as speye
from scipy.sparse.linalg import factorized
from scipy.spatial import cKDTree

somaf, WORK, binf, outf = sys.argv[1:5]
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE); sys.dont_write_bytecode = True
from lod import lod
nz = lambda v: v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)
sm = lambda x: (lambda y: y * y * (3 - 2 * y))(np.clip(x, 0, 1))
MIRROR = np.array([-1., 1, 1])

so = np.load(somaf, allow_pickle=True); FIT = pickle.load(open(os.path.join(WORK, 'fit.pkl'), 'rb'))
T = so['triangles']; mean = so['mean'].astype(float) / 100; co = FIT['co']; HEAD = FIT['HEAD']; WB = FIT['WB']; BN = [b for b, _ in FIT['BONES']]; mir = so['mirror_vert_indices']
MOVING = BN[:23]
sd = so['shapedirs'].reshape(-1, len(mean), 3).astype(float) / 100; sg = np.sqrt(so['eigenvalues']).astype(float)
# 有一小半主成分是“左右不一样”，不要
keep = np.array([np.abs(d[mir] * MIRROR - d).max() < 1e-4 for d in sd]); PC = sd[keep] * sg[keep][:, None, None]; del sd
bone = lambda *names: WB[:, [i for i, b in enumerate(BN) if any(b.split('~')[0].endswith(n) for n in names)]].sum(1)
def normals(X, T):
    n = np.zeros_like(X); f = np.cross(X[T[:, 1]] - X[T[:, 0]], X[T[:, 2]] - X[T[:, 0]])
    for i in range(3): np.add.at(n, T[:, i], f)
    return nz(n)
def edges(T): return np.unique(np.sort(np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]), 1), axis=0)
def around(n, T):
    e = edges(T); i = np.r_[e[:, 0], e[:, 1]]; j = np.r_[e[:, 1], e[:, 0]]; A = csr_matrix((np.ones(len(i)), (i, j)), (n, n)); return A.multiply(1 / np.maximum(np.asarray(A.sum(1)), 1)).tocsr()
E_ = edges(T); RING = around(len(co), T)

# ———— 量身体
def pivot(p, n=360):
    """关节在哪：附近的点加权平均，权重只跟着点走，换个身体照样能用"""
    d = np.linalg.norm(co - p, axis=1); i = np.argsort(d)[:n]; A = np.r_[(co[i] - p).T, np.ones((1, n))]; w = np.exp(-(d[i] / d[i].mean()) ** 2); return i, w * (A.T @ np.linalg.solve((A * w) @ A.T, np.r_[0, 0, 0, 1.]))
LEFT = [b for b in MOVING if not b.startswith('Right')]; PIV = {b: pivot(HEAD[b]) for b in LEFT}; JM = {b: w @ mean[i] for b, (i, w) in PIV.items()}
def loop(p, ax, mask):
    ax = nz(np.asarray(ax, float)); s = (mean - p) @ ax; e = E_[mask[E_].all(1)]; e = e[(s[e[:, 0]] > 0) != (s[e[:, 1]] > 0)]; u = s[e[:, 0]] / (s[e[:, 0]] - s[e[:, 1]]); P = mean[e[:, 0]] * (1 - u)[:, None] + mean[e[:, 1]] * u[:, None]
    a = nz(np.cross(ax, [.3, .1, 1.])); q = P - P.mean(0); o = np.argsort(np.arctan2(q @ np.cross(ax, a), q @ a)); return e[o, 0], e[o, 1], u[o]
at = lambda a, b, f: (JM[a] + (JM[b] - JM[a]) * f, JM[b] - JM[a])
la = bone('LeftArm', 'LeftForeArm') > .5; ll = bone('LeftLeg', 'LeftShin') > .5; trunk = bone('Arm', 'ForeArm', 'Hand') < .4; Y = [0, 1., 0]
GIRTH = dict(arm=loop(*at('LeftArm', 'LeftForeArm', .45), la), forearm=loop(*at('LeftForeArm', 'LeftHand', .2), la), thigh=loop(at('LeftLeg', 'LeftShin', .28)[0], Y, ll), calf=loop(*at('LeftShin', 'LeftFoot', .27), ll),
             chest=loop([0, JM['Chest'][1] + .115, 0], Y, trunk), waist=loop([0, JM['Spine1'][1] + .055, 0], Y, trunk), hips=loop([0, JM['LeftLeg'][1] - .03, 0], Y, trunk), neck=loop((JM['Neck1'] + JM['Neck2']) / 2 + [0, .02, 0], JM['Neck2'] - JM['Neck1'], trunk & (mean[:, 1] > JM['Neck1'][1] - .02)), head=loop([0, mean[:, 1].max() - .075, 0], Y, bone('Head') > .5))
def measure(X):
    o = {}
    for k, (i, j, u) in GIRTH.items(): P = X[..., i, :] * (1 - u)[:, None] + X[..., j, :] * u[:, None]; o[k] = np.linalg.norm(P - np.roll(P, -1, -2), axis=-1).sum(-1)
    q = {b: (X[..., i, :] * w[:, None]).sum(-2) for b, (i, w) in PIV.items()}; d = lambda a, b: np.linalg.norm(q[a] - q[b], axis=-1)
    o.update(height=X[..., 1].max(-1) - X[..., 1].min(-1), leg=d('LeftLeg', 'LeftShin') + d('LeftShin', 'LeftFoot'), reach=d('LeftArm', 'LeftForeArm') + d('LeftForeArm', 'LeftHand'), shoulder=2 * q['LeftArm'][..., 0], hipw=2 * q['LeftLeg'][..., 0]); return o
cache = os.path.join(WORK, 'people.npz')
if not os.path.exists(cache):
    g = np.random.default_rng(1).normal(size=(4000, len(PC))); out = [measure(mean + np.tensordot(g[s:s + 25], PC, 1)) for s in range(0, len(g), 25)]; np.savez(cache, g=g, **{k: np.concatenate([o[k] for o in out]) for k in out[0]})
ST = np.load(cache); ALL = [k for k in ST.files if k != 'g']
def likely(change, given=ALL):
    """given 里的每一项，没写的不变、写了的变这么多（米）：最可能的身体"""
    M = np.stack([ST[k] for k in given], 1); s = M.std(0); Z = (M - M.mean(0)) / s; g = ST['g'] - ST['g'].mean(0); C = Z.T @ Z / len(Z) + np.eye(len(s)) * 2e-3
    return mean + np.tensordot((np.array([change.get(k, 0.) for k in given]) / s) @ np.linalg.solve(C, Z.T @ g / len(Z)), PC, 1)

# ———— 摆回标准站姿：骨头方向不变，只换长短、肩宽、胯宽，脚底不动，头顶不动
SIDES = ('Left', 'Right'); far = lambda q, a, b: np.linalg.norm(q[a] - q[b]); LIMBS = (('Arm', 'ForeArm'), ('ForeArm', 'Hand'), ('Leg', 'Shin'), ('Shin', 'Foot')); NEXT = dict(LIMBS)
def stand(shoulder=1., hip=1., long={}):
    def build(t):
        o = {'Hips': HEAD['Hips'].copy()}
        for a, b in (('Hips', 'Spine1'), ('Spine1', 'Spine2'), ('Spine2', 'Chest'), ('Chest', 'Neck1')): o[b] = o[a] + (HEAD[b] - HEAD[a]) * t
        for a, b in (('Neck1', 'Neck2'), ('Neck2', 'Head')): o[b] = o[a] + HEAD[b] - HEAD[a]
        for s in SIDES:
            for b, k in ((s + 'Shoulder', 1 + (shoulder - 1) * .35), (s + 'Arm', shoulder)): o[b] = o['Chest'] + (HEAD[b] - HEAD['Chest']) * [k, t, 1]
            o[s + 'Leg'] = o['Hips'] + (HEAD[s + 'Leg'] - HEAD['Hips']) * [hip, 1, 1]
            for a, b in LIMBS: o[s + b] = o[s + a] + (HEAD[s + b] - HEAD[s + a]) * long.get(a, 1.)
            o[s + 'ToeBase'] = o[s + 'Foot'] + HEAD[s + 'ToeBase'] - HEAD[s + 'Foot']
        up = HEAD['LeftFoot'][1] - o['LeftFoot'][1]; return {b: v + [0, up, 0] for b, v in o.items()}
    t = 1.; o = build(t)
    for _ in range(5): t += (HEAD['Head'][1] - o['Head'][1]) / (HEAD['Neck1'][1] - HEAD['Hips'][1]); o = build(t)
    return o
def turn(a, b): a, b = nz(a), nz(b); v = np.cross(a, b); K = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]]); return np.eye(3) + K + K @ K / (1 + a @ b)
CHAIN = ['Hips', 'Spine1', 'Spine2', 'Chest', 'Neck1', 'Neck2', 'Head']; AFTER = dict(zip(CHAIN, CHAIN[1:])) | {s + a: s + b for s in SIDES for a, b in (('Shoulder', 'Arm'), *LIMBS)}
def stretch(X, J, move):
    """骨架长短一变，肉怎么跟：每一段从这头到那头匀着拉"""
    d = np.zeros_like(X)
    for i, b in enumerate(BN):
        n = b.split('~')[0]; w = WB[:, i:i + 1]
        if not w.any(): continue
        if n in AFTER: c = AFTER[n]; ax = J[c] - J[n]; u = np.clip((X - J[n]) @ ax / (ax @ ax), 0, 1)[:, None]; d += w * (move[n] * (1 - u) + move[c] * u)
        else: d += w * move[n]
    return d
def pose(X, free=()):
    """这个身体和平均身体差多少，按骨头的坐标算，加到模型上。free：哪几样骨架尺寸跟着变"""
    q = {b: w @ X[i] for b, (i, w) in PIV.items()}; q.update({'Right' + b[4:]: v * MIRROR for b, v in list(q.items()) if b.startswith('Left')}); m = {**JM, **{'Right' + b[4:]: v * MIRROR for b, v in JM.items() if b.startswith('Left')}}
    r = lambda a, b: far(q, 'Left' + a, 'Left' + b) / far(m, 'Left' + a, 'Left' + b)
    o = stand(q['LeftArm'][0] / m['LeftArm'][0] if 'shoulder' in free else 1., q['LeftLeg'][0] / m['LeftLeg'][0] if 'hipw' in free else 1., {a: r(a, b) for a, b in LIMBS if ('leg' if a in ('Leg', 'Shin') else 'reach') in free}); d = np.zeros_like(co)
    for i, b in enumerate(BN):
        n = b.split('~')[0]; w = WB[:, i:i + 1]; s = next((x for x in SIDES if n.startswith(x)), ''); k = n[len(s):]
        if not w.any() or k in ('Hand', 'Foot', 'ToeBase', 'Head'): continue            # 手脚头不变形：拍子、鞋、五官都按它们对的位置
        R = turn(q[n] - q[s + NEXT[k]], m[n] - m[s + NEXT[k]]) if k in NEXT else np.eye(3); c = AFTER[n]; ax = m[c] - m[n]; u = np.clip((mean - m[n]) @ ax / (ax @ ax), 0, 1)[:, None]
        d += w * ((X - q[n]) @ R.T - (mean - m[n]) - u * (R @ (q[c] - q[n]) - ax))
    return d, stretch(co, HEAD, {b: v - HEAD[b] for b, v in o.items()}), o
def ironed(d, n=24):
    """抹平扫描里的小疙瘩；手脚头和它们的接缝不动"""
    lock = np.clip(1 - 1.6 * bone('Hand', 'Foot', 'ToeBase', 'Head'), 0, 1)[:, None]; d = (d + d[mir] * MIRROR) / 2
    for _ in range(n): d = d + .5 * lock * (RING @ d - d)
    return d

# ———— 手捏的鼓包：主成分里没有的肌肉和脸型
N0 = normals(co, T); N0 = nz(N0 + N0[mir] * MIRROR); joint = lambda b, *off: HEAD[b] + np.array(off or (0, 0, 0), float)
def lump(c, r, h, way=None, sq=(1, 1, 1)):
    """以 c 为心、r 大小的一团，往外鼓 h（负的是瘪）；左右都做"""
    d = np.zeros_like(co); c = np.asarray(c, float)
    for s in ((1, -1) if abs(c[0]) > 1e-6 else (1,)): m_ = np.array([s, 1, 1.]); w = np.exp(-(np.linalg.norm((co - c * m_) * sq, axis=1) / r) ** 2)[:, None]; d += w * h * (N0 if way is None else nz(np.asarray(way, float)) * m_)
    return d
mid = lambda a, b, f, *off: joint(a) + (joint(b) - joint(a)) * f + np.array(off or (0, 0, 0), float)
A, F, H, L, K, AN = ('Left' + b for b in ('Arm', 'ForeArm', 'Hand', 'Leg', 'Shin', 'Foot'))
def muscles(k):
    d = lump(joint(A, .028, -.01, .0), .070, .017) + lump(mid(A, F, .50, .0, .02, .035), .062, .010) + lump(mid(A, F, .45, .0, -.02, -.035), .062, .011) + lump(mid(F, H, .20), .060, .009)       # 三角肌、二头、三头、小臂
    d += lump([.125, 1.27, -.07], .085, .020, (1, 0, -.35)) + lump([.075, 1.33, .05], .075, .010) + lump([.065, 1.475, -.055], .050, .016, (.3, 1, -.1))                                          # 背阔肌撑出 V 形、胸、斜方肌
    d += lump(mid(L, K, .38, .035, 0, .04), .105, .014) + lump(mid(L, K, .78, -.02, 0, .035), .060, .009) + lump(mid(K, AN, .22, .018, 0, -.045), .075, .013) + lump(mid(K, AN, .28, -.028, 0, -.030), .070, .011) # 大腿、膝盖上的那块、小腿肚两头
    return d * k
low = sm((1.662 - co[:, 1]) / .064) * bone('Head', 'Neck2') * sm((co[:, 1] - 1.500) / .030)      # 发际线、耳朵以上不动
def face(k): return (np.stack([np.sign(co[:, 0]) * sm(np.abs(co[:, 0]) / .060) * .0125, 0 * low, 0 * low], 1) * sm((co[:, 2] + .040) / .06)[:, None]) * low[:, None] * k
def jaw(k): return (lump([.050, 1.562, .022], .034, .0135, (1, -.38, .12)) + lump([.028, 1.540, .072], .024, .0050, (1, -.2, .2))) * low[:, None] * k
def chin(k): return (lump([0, 1.538, .070], .042, .0120, (0, -1, .22)) + lump([.026, 1.538, .062], .028, .0055, (.15, -1, .1))) * sm((co[:, 1] - 1.490) / .030)[:, None] * bone('Head', 'Neck2')[:, None] * k
def cheeks(k): return (lump([.052, 1.590, .045], .036, .0120, (1, -.1, .30)) + lump([.050, 1.555, .015], .036, .0130, (1, -.3, .1))) * low[:, None] * k
def flanks(k): return lump([.150, 1.090, -.010], .125, .040, (1, 0, .1)) * np.clip(body_, 0, 1)[:, None] * k      # 腰两侧：宽松的球衣要鼓出这么多才看得出来
def under(k): return lump([0, 1.520, .045], .040, .0170, (0, -.75, .65)) * sm((co[:, 1] - 1.455) / .03)[:, None] * k    # 双下巴
SKULL = np.array([0, 1.548, -.012]); crown = sm((co[:, 1] - 1.50) / .06) * bone('Head', 'Neck1', 'Neck2')
def skull(k): return crown[:, None] * (co - SKULL) * k

# ———— 每根滑杆拉到两头是什么样
band = lambda a, b, soft=.05: sm((co[:, 1] - a) / soft + .5) * sm((b - co[:, 1]) / soft + .5); arms_ = bone('LeftArm', 'RightArm'); fore = bone('ForeArm'); legs_ = bone('LeftLeg', 'RightLeg'); shin = bone('Shin'); body_ = np.clip(1 - arms_ - fore - bone('Hand', 'Head'), 0, 1); high = co[:, 1]
def slide(change, free=(), mask=None, given=ALL, extra=None, times=1.):
    d, base, o = pose(likely(change, given), free); d = d if mask is None else d * mask[:, None]      # mask：粗细只留该动的那一块；骨架的部分整个留下
    d = ironed((d + base) * times); d[:, 2] -= .5 * np.maximum(d[:, 2], 0) * np.clip(body_, 0, 1) * sm(co[:, 2] / .06) * band(1.17, 1.42, .10)      # 样本男女都有：胸围变大时少往前鼓，多往两边和背后走
    return d if extra is None else d + ironed(extra, 6), {b: (o[b] - HEAD[b]) * times for b in MOVING}, 0.
def only(d, k=0.): return (d + d[mir] * MIRROR) / 2, {b: (crownj(b) * k) for b in MOVING}, k
def crownj(b): return (HEAD[b] - SKULL) * sm((HEAD[b][1] - 1.50) / .06)
FAT = dict(waist=.72, hips=.40, chest=.44, thigh=.24, calf=.115, arm=.160, forearm=.070, neck=.085, shoulder=.024, hipw=.030); THIN = dict(waist=-.095, hips=-.100, chest=-.155, thigh=-.140, calf=-.095, arm=-.080, forearm=-.055, neck=-.050, shoulder=-.020, hipw=-.006)
BIG = dict(chest=.17, arm=.085, forearm=.045, thigh=.100, calf=.070, shoulder=.046, waist=-.045, neck=.055); SOFT = dict(chest=-.110, arm=-.055, forearm=-.035, thigh=-.080, calf=-.060, shoulder=-.030, waist=.020, neck=-.030)
top_ = sm((high - 1.08) / .10) * body_; hipz = np.clip(body_ + legs_, 0, 1) * band(.70, 1.06, .14); up_ = np.clip(top_ + arms_, 0, 1); thz = legs_ * sm((.96 - high) / .10); nkz = bone('Neck1', 'Neck2', 'Chest', 'Head', 'Shoulder') * sm((high - 1.40) / .06)
SLIDERS = {
    'weight': (slide(FAT, ('shoulder', 'hipw'), extra=cheeks(1.35) + under(1.1) + face(.35) + flanks(1)), slide(THIN, ('shoulder', 'hipw'), extra=cheeks(-.70) + face(-.20))),
    'muscle': (slide(BIG, ('shoulder',), extra=muscles(1.2)), slide(SOFT, ('shoulder',), extra=muscles(-.55))),
    'shoulders': (slide(dict(shoulder=.088), ('shoulder',), up_), slide(dict(shoulder=-.080), ('shoulder',), up_)),
    'chest': (slide(dict(chest=.29), mask=body_ * band(1.12, 1.46, .10)), slide(dict(chest=-.20), mask=body_ * band(1.12, 1.46, .10))),
    'waist': (slide(dict(waist=.36), mask=body_ * band(.92, 1.25, .12)), slide(dict(waist=-.17), mask=body_ * band(.92, 1.25, .12))),
    'hips': (slide(dict(hips=.26, hipw=.020), ('hipw',), hipz), slide(dict(hips=-.18, hipw=-.018), ('hipw',), hipz)),
    'arms': (slide(dict(arm=.130), mask=arms_), slide(dict(arm=-.095), mask=arms_)),
    'forearms': (slide(dict(forearm=.115), mask=fore), slide(dict(forearm=-.090), mask=fore)),
    'thighs': (slide(dict(thigh=.23, hipw=.034), ('hipw',), thz), slide(dict(thigh=-.17), mask=thz)),
    'calves': (slide(dict(calf=.17), mask=shin), slide(dict(calf=-.140), mask=shin)),
    'legs': (slide(dict(leg=.092), ('leg',), legs_ + shin), slide(dict(leg=-.092), ('leg',), legs_ + shin)),
    'reach': (slide(dict(reach=.075), ('reach',), arms_ + fore), slide(dict(reach=-.070), ('reach',), arms_ + fore)),
    'neck': (slide(dict(neck=.140), mask=nkz), slide(dict(neck=-.105), mask=nkz)),
    'head': (only(skull(.15), .15), only(skull(-.12), -.12)),
    'face': (only(face(1.45)), only(face(-1.25))), 'jaw': (only(jaw(1.9)), only(jaw(-1.7))), 'chin': (only(chin(1.5)), only(chin(-1.0))),
}
# 高矮：不是整个放大。高的人腿长、头显得小，矮的人反过来。身高缩放由画面层做，这里只存缩放以外的那一份
def tall(dh, head_):
    X = likely(dict(height=dh), ['height']); X = X * (np.ptp(mean[:, 1]) / np.ptp(X[:, 1])); d, base, o = pose(X, ('shoulder', 'hipw', 'leg', 'reach')); d = ironed(d + base) + skull(head_); j = {b: o[b] - HEAD[b] + crownj(b) * head_ for b in MOVING}; return d, j, head_
SLIDERS['tall'] = (tall(.225, -.075), tall(-.225, .075))
FIELDS = [(k, s, *f) for k, v in SLIDERS.items() for s, f in zip((1, -1), v)]
if __name__ == '__main__' and os.environ.get('LOOK'): pickle.dump(dict(co=co, T=T, fields=FIELDS), open(os.path.join(WORK, 'look.pkl'), 'wb')); sys.exit()

# ———— 读模型：各零件的点和权重（格式见 dress.py 的 pack2）
def unbin(path):
    raw = gzip.decompress(open(path, 'rb').read()); n = struct.unpack('<I', raw[4:8])[0]; hd = json.loads(raw[8:8 + n]); b = np.frombuffer(raw, np.uint8); out = {}
    def rows(at, r, c, wide): return np.stack([np.cumsum(b[at + k * wide * r:at + k * wide * r + r].astype(np.uint32) + (b[at + k * wide * r + r:at + k * wide * r + 2 * r].astype(np.uint32) * 256 if wide == 2 else 0)) for k in range(c)], 1) & (65535 if wide == 2 else 255)
    for p in hd['parts']:
        a, c = 8 + n + p['at'], p['count']; X = np.array(hd['lo']) + rows(a, c, 4, 2)[:, :3] / 65535 * hd['size']; J = rows(a + c * 11, c, 4, 1); W = rows(a + c * 15, c, 4, 1) / 255; D = np.zeros((c, len(BN))); np.add.at(D, (np.repeat(np.arange(c), 4), J.ravel()), W.ravel()); out[p['name']] = (X, D)
    return out
PARTS = unbin(binf)
LAYERS = [('body', ('skin', 'head', 'sock')), ('shirt', ('shirt', 'trim', 'hem')), ('shorts', ('shorts', 'shortsTrim'))]; LAYERS = [(l, [p for p in ps if p in PARTS]) for l, ps in LAYERS]

# ———— 粗网格：只要左半边（左右一样）
def half(X, T):
    X = [x for x in X]; new = {}; out = []; d = np.array([x[0] for x in X]); s = d >= -1e-7
    def cut(i, j):
        k = (min(i, j), max(i, j))
        if k not in new: u = d[k[0]] / (d[k[0]] - d[k[1]]); X.append(X[k[0]] * (1 - u) + X[k[1]] * u); new[k] = len(X) - 1
        return new[k]
    for t in T:
        m = s[t].sum()
        if m == 3: out.append(tuple(t))
        elif m: i = int(np.argmax(s[t]) if m == 1 else np.argmin(s[t])); a, b, c = t[i], t[(i + 1) % 3], t[(i + 2) % 3]; p, q = cut(a, b), cut(a, c); out += [(a, p, q)] if m == 1 else [(p, b, c), (p, c, q)]
    X, T = np.array(X), np.array(out); u, T = np.unique(T, return_inverse=True); X = X[u]; T = T.reshape(-1, 3); X[np.abs(X[:, 0]) < .004, 0] = 0; a = X[T]; return X, T[np.linalg.norm(np.cross(a[:, 1] - a[:, 0], a[:, 2] - a[:, 0]), axis=1) > 1e-9]
def coarse(X, T, goal):
    """塌边，优先塌短的：点匀匀地铺开"""
    X, T = half(X, T); T = lod(X, T, X * 60, goal * 2 / len(T)); u, T = np.unique(T, return_inverse=True); T = T.reshape(-1, 3); X = X[u]
    from scipy.sparse.csgraph import reverse_cuthill_mckee as rcm
    o = np.asarray(rcm(around(len(X), T), True), int); back = np.argsort(o); return X[o], back[T]
sym = np.where((bone('Hand') > .02)[:, None], co, (co + co[mir] * MIRROR) / 2); wide = bone('Hand', 'ForeArm') + bone('Foot', 'Shin')
seen = ((high > 1.33) & (bone('Arm') < .5)) | (bone('LeftArm', 'RightArm') > .5) & (((sym - HEAD[A]) @ (HEAD[F] - HEAD[A]) / far(HEAD, A, F) ** 2 > .30) | (sym[:, 0] < 0)) | (bone('ForeArm', 'Hand') > .3) | (high < .78); seen &= (high > .035) & ~np.isin(np.arange(len(co)), np.r_[so['segment_mouth_bag'], so['segment_eye_bags']])
CAGE = {'body': coarse(sym, T[seen[T].all(1)], 900), 'shirt': coarse(FIT['shirt']['X'], FIT['shirt']['T'], 330), 'shorts': coarse(FIT['shorts']['X'], FIT['shorts']['T'], 150)}
def closest(P, X, T):
    """每个点离哪个三角形最近，落在三角形里哪儿"""
    A_, B_, C_ = X[T[:, 0]], X[T[:, 1]], X[T[:, 2]]; tr = cKDTree((A_ + B_ + C_) / 3); _, cand = tr.query(P, k=24); best = np.full(len(P), 1e9); tri = np.zeros(len(P), int); bar = np.zeros((len(P), 3))
    for c in cand.T:
        w = within(P, A_[c], B_[c], C_[c]); q = A_[c] * w[:, :1] + B_[c] * w[:, 1:2] + C_[c] * w[:, 2:]; d = np.linalg.norm(P - q, axis=1); k = d < best - 1e-9; best[k], tri[k], bar[k] = d[k], c[k], w[k]
    return tri, bar, best
def within(p, a, b, c):
    """最近点的重心坐标，和 shape.ts 的 within 一样"""
    dot = lambda u, v: (u * v).sum(-1); ab, ac, ap = b - a, c - a, p - a; d00, d01, d11, d20, d21 = dot(ab, ab), dot(ab, ac), dot(ac, ac), dot(ap, ab), dot(ap, ac); q = np.maximum(d00 * d11 - d01 * d01, 1e-18); v, w = (d11 * d20 - d01 * d21) / q, (d00 * d21 - d01 * d20) / q; out = np.stack([1 - v - w, v, w], 1); bad = (out < 0).any(1)
    if bad.any():
        P = np.stack([a, b, c], 1)[bad]; pp = p[bad]; bd = np.full(len(pp), 1e9); bw = np.zeros((len(pp), 3))
        for i in range(3):
            j = (i + 1) % 3; e = P[:, j] - P[:, i]; t = np.clip(dot(pp - P[:, i], e) / np.maximum(dot(e, e), 1e-18), 0, 1); d = np.linalg.norm(P[:, i] + e * t[:, None] - pp, axis=1); k = d < bd - 1e-12; bd[k] = d[k]; bw[k] = 0; bw[k, i] = 1 - t[k]; bw[k, j] = t[k]
        out[bad] = bw
    return out
BIND = {}
for l, ps in LAYERS:
    X, T_ = CAGE[l]
    for p in ps: P = PARTS[p][0] * 1.; side = np.where(P[:, 0] < 0, -1., 1.); P[:, 0] = np.abs(P[:, 0]); BIND[p] = (*closest(P, X, T_), side)
    print(l, 'cage', len(X), len(T_), {p: 'off mm %.1f %.1f' % tuple(np.quantile(BIND[p][2], [.5, .99]) * 1000) for p in ps})

# ———— 衣服怎么跟：先跟着附近一片皮肤的平均走；肚子大了，布从最鼓的地方直直垂下来，不往里收
tree = cKDTree(co)
def cover(p, r=.028, k=70):
    X, D = PARTS[p]; d, i = tree.query(X, k=k); like = np.einsum('nb,nkb->nk', D, WB[i]) / np.maximum(np.linalg.norm(D, axis=1)[:, None] * np.linalg.norm(WB[i], axis=2), 1e-9); w = np.exp(-(d - d[:, :1]) ** 2 / (2 * r * r)) * (like + .02) ** 3; return i, w / w.sum(1, keepdims=True)
COVER = {p: cover(p) for _, ps in LAYERS[1:] for p in ps}
yc = np.linspace(.78, 1.50, 59); TH = 64; tors = bone('Hips', 'Spine1', 'Spine2', 'Chest', 'Shoulder', 'LeftLeg', 'RightLeg') > .5; zc = np.interp(yc, np.linspace(.8, 1.5, 15), [np.median(co[tors & (abs(high - y) < .03), 2]) for y in np.linspace(.8, 1.5, 15)])
def polar(X): z = X[:, 2] - np.interp(X[:, 1], yc, zc); return np.arctan2(X[:, 0], z), np.hypot(X[:, 0], z)
def bell(X):
    """衣服垂下来的外廓：每个方向、每个高度离中轴多远"""
    th, r = polar(X); g = np.zeros((len(yc), TH)); a = -np.pi + (np.arange(TH) + .5) * 2 * np.pi / TH; near = np.abs((th[None] - a[:, None] + np.pi) % (2 * np.pi) - np.pi) < .16
    for i, y in enumerate(yc):
        k = tors & (abs(X[:, 1] - y) < .022); v = np.where(near[:, k], r[k], 0).max(1); bad = v <= 0
        if bad.any() and not bad.all(): v[bad] = np.interp(np.arange(TH)[bad], np.arange(TH)[~bad], v[~bad], period=TH)
        g[i] = v
    g = gaussian_filter(g, (1, 1.6), mode=('nearest', 'wrap')); dy = yc[1] - yc[0]
    for i in range(int(np.argmin(abs(yc - 1.30))) - 1, -1, -1): g[i] = np.maximum(g[i], g[i + 1] - .13 * dy)
    return gaussian_filter(g, (3, 2), mode=('nearest', 'wrap'))
def look_up(g, th, y):
    v = np.clip((y - yc[0]) / (yc[1] - yc[0]), 0, len(yc) - 1.001); i = v.astype(int); f = v - i; h = ((th + np.pi) / (2 * np.pi) * TH - .5) % TH; j = h.astype(int) % TH; e = h - np.floor(h); j2 = (j + 1) % TH; return (g[i, j] * (1 - e) + g[i, j2] * e) * (1 - f) + (g[i + 1, j] * (1 - e) + g[i + 1, j2] * e) * f
BELL0 = bell(co)
def worn(p, d, g):
    X, D = PARTS[p]; i, w = COVER[p]; q = (d[i] * w[:, :, None]).sum(1)
    if p in ('shorts', 'shortsTrim'): return q
    th, _ = polar(X); out = np.stack([np.sin(th), 0 * th, np.cos(th)], 1); arm = D[:, [k for k, b in enumerate(BN) if 'Arm' in b]].sum(1); hang = (sm((1.36 - X[:, 1]) / .13) * sm(1 - arm * 2.2))[:, None]; mine = (q * out).sum(1); r = np.maximum(look_up(g, th, X[:, 1] + q[:, 1]) - look_up(BELL0, th, X[:, 1]), mine); r = np.where(r < 0, r * (1 + .8 * sm((X[:, 1] - 1.06) / .09)) * (.35 + .65 * sm((X[:, 1] - 1.0) / .09)), r)      # 瘦的人衣服也收一收，不然全藏在布里
    return q * (1 - hang) + (out * r[:, None] + q * [0, 1, 0] + (q - out * mine[:, None]) * [.6, 0, .6]) * hang

def spread(p, a, b, lo_, hi_):
    """这一段肢体粗了多少（米）：离骨头的平均距离"""
    ax = HEAD[b] - HEAD[a]; u = (co - HEAD[a]) @ ax / (ax @ ax); k = (bone(a) > .5) & (u > lo_) & (u < hi_); q = nz(co[k] - HEAD[a] - u[k, None] * ax); return float((p[k] * q).sum(1).mean())
def thick(d, g):
    """躯干两侧、前后各鼓出去多少，大腿、小腿、上臂粗了多少：手臂和拍子要让开"""
    a = np.abs(-np.pi + (np.arange(TH) + .5) * 2 * np.pi / TH); e = (g - BELL0)[(yc > .95) & (yc < 1.32)]; return [round(float(x), 4) for x in (np.quantile(e[:, np.abs(a - np.pi / 2) < .5], .8), np.quantile(e[:, a < .5], .8), np.quantile(e[:, a > np.pi - .5], .8), spread(d, L, K, .15, .6), spread(d, K, AN, .1, .6), spread(d, A, F, .3, .8))]

# ———— 压到粗网格上：挑粗网格上每个点挪多少，让插值出来的最像
def solver(l, ps):
    X, T_ = CAGE[l]; n = len(X); at_ = 0; I, J_, V = [], [], []
    for p in ps: tri, bar, _, _ = BIND[p]; r = np.repeat(np.arange(len(tri)) + at_, 3); I.append(r); J_.append(T_[tri].ravel()); V.append(bar.ravel()); at_ += len(tri)
    B = coo_matrix((np.concatenate(V), (np.concatenate(I), np.concatenate(J_))), (at_, n)).tocsr(); Lp = speye(n) - around(n, T_); mean_w = B.multiply(B).sum() / n; M = (B.T @ B + (.20 if l == 'shirt' else .06) * mean_w * (Lp.T @ Lp) + 1e-6 * mean_w * speye(n)).tocsc(); return B, factorized(M), X[:, 0] == 0
SOLVE = {l: solver(l, ps) for l, ps in LAYERS}; STEP = .0003; bi, bw = zip(*(lambda b: [(b[p][0], b[p][1]) for p in LAYERS[0][1]])({p: (lambda t: (T[t[0]], t[1]))(closest(PARTS[p][0], co, T)[:2]) for p in LAYERS[0][1]}))
SKIN = dict(zip(LAYERS[0][1], zip(bi, bw))); PACK = []; worst = {}
for k, s, d, j, h in FIELDS:
    g = bell(co + d); one = []
    for l, ps in LAYERS:
        want = np.concatenate([(d[SKIN[p][0]] * SKIN[p][1][:, :, None]).sum(1) if l == 'body' else worn(p, d, g) for p in ps]); side = np.concatenate([BIND[p][3] for p in ps]); want = want * np.stack([side, side * 0 + 1, side * 0 + 1], 1); B, solve, seam = SOLVE[l]; c = np.stack([solve(B.T @ want[:, i]) for i in range(3)], 1); c[seam, 0] = 0
        c = np.round(c / STEP).astype(int); e = np.linalg.norm(B @ (c * STEP) - want, axis=1); worst[k, s, l] = np.quantile(e, .98); one.append(c)
    PACK.append(dict(k=k, s=s, c=one, j=np.round(np.array([j[b] for b in MOVING]) / 1e-5).astype(int), h=h, t=thick(d, g)))
print('fit p98 mm', {f'{k}{"+" if s > 0 else "-"}/{l}': round(float(v) * 1000, 1) for (k, s, l), v in sorted(worst.items(), key=lambda x: -x[1])[:12]})
# 有的滑杆往两头是对称的：只存一头，另一头乘个负数
fields = []; data = []
for i, f in enumerate(PACK):
    if f['s'] < 0:
        p = PACK[i - 1]; a, b = (np.concatenate([x.ravel() for x in q['c']]).astype(float) for q in (p, f)); gain = float(a @ b / max(a @ a, 1e-9)); ja, jb = p['j'] * 1e-5, f['j'] * 1e-5
        if np.abs(a * gain - b).max() * STEP < .0016 and np.abs(ja * gain - jb).max() < .0012: fields.append(dict(k=f['k'], s=-1, of=fields[-1]['of'], gain=round(gain, 4), head=round(f['h'], 4), thick=f['t'])); continue
    fields.append(dict(k=f['k'], s=f['s'], of=len(data), gain=1, head=round(f['h'], 4), thick=f['t'])); data.append(f)
def planes(a, wide='<i2'):   # 每一列存和上一行的差，高低字节分开放
    a = np.asarray(a); d = np.diff(a, axis=0, prepend=np.zeros((1, a.shape[1]), a.dtype)).astype(wide); return b''.join(np.ascontiguousarray(d[:, k]).view('u1').reshape(len(d), -1)[:, b].tobytes() for k in range(a.shape[1]) for b in range(d.dtype.itemsize))
blob = b''.join(planes(np.round(CAGE[l][0] / 1e-4).astype(int)) + planes(CAGE[l][1]) for l, _ in LAYERS) + b''.join(planes(BIND[p][0][:, None]) for _, ps in LAYERS for p in ps) + b''.join(b''.join(planes(c) for c in f['c']) + planes(f['j']) for f in data)
head = dict(version=1, step=STEP, skull=[round(float(x), 5) for x in SKULL], bones=MOVING, fields=fields, stored=len(data), layers=[dict(name=l, points=len(CAGE[l][0]), tris=len(CAGE[l][1]), parts=[dict(name=p, count=len(BIND[p][0])) for p in ps]) for l, ps in LAYERS])
h = json.dumps(head, separators=(',', ':')).encode(); h += b' ' * (-len(h) % 4); out = gzip.compress(b'BADS' + struct.pack('<I', len(h)) + h + blob, 9, mtime=0); open(outf, 'wb').write(out); print('KB', round(len(out) / 1024, 1), 'raw', len(blob) // 1024, 'stored', len(data), 'of', len(fields))
