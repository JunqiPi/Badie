"""动作库：把清洗过的真实比赛动作（两名球员、整个回合）打包成 public/game/moves.bin。
每一拍记下：对手击球那刻 → 自己击球 → 对手下一次击球，以及击球点、跑动、脚踩地的时段。
关键帧按误差挑：挥拍处自动密、站着时自动稀。

用法：python moves.py <clean.pkl 和 raw_*.npz 所在目录> <athlete.bin> <输出.bin>"""
import gzip, json, pickle, struct, sys
import numpy as np
from scipy.spatial.transform import Rotation as Ro

D, ath, outf = sys.argv[1:4]; HZ = 240
C = pickle.load(open(D + '/clean.pkl', 'rb')); b = gzip.decompress(open(ath, 'rb').read()); H = json.loads(b[8:8 + struct.unpack('<I', b[4:8])[0]])
names = [x['name'] for x in H['bones'][:H['moving']]]; par = [x['parent'] for x in H['bones'][:H['moving']]]; rest = np.array([x['at'] for x in H['bones'][:H['moving']]]); BI = {n: i for i, n in enumerate(names)}
# 有突跳的地方（秒），碰到的那几拍不用
BAD = {'34S': [(1.9, 2.35)], '23O': [(6.40, 6.56)], '24O': [(6.40, 6.56)], '22O': [(6.35, 6.5), (7.88, 8.04)], '43O': [(2.38, 2.52), (5.85, 6.5)], '36O': [(6.86, 7.0)], '29S': [(8.95, 9.1)], '36S': [(10.1, 10.26)]}
# 真人的鱼跃和全力伸展救球：（哪一侧，对手击球，拍子够到最远，爬起来）。43S 那次整个人扑倒、滑出去再起身
DIVE = {'43S': [('dive-back', 6.5, 7.06, 9.9)], '16S': [('dive-back', 3.536, 3.99, 4.7)], '12S': [('dive-fore', 6.827, 7.375, 8.75)], '24S': [('dive-fore', 4.508, 4.93, 5.6)]}
GRIP = {'smash': 'over', 'clear': 'over', 'drop': 'over', 'half': 'over', 'bhsmash': 'back-over', 'bhdrop': 'back-over', 'serve': 'serve'}

def fk(q, hips):
    R = Ro.from_quat(q.reshape(-1, 4)).as_matrix().reshape(len(q), -1, 3, 3); P = np.zeros((len(q), len(names), 3)); P[:, 0] = hips
    for i in range(1, len(names)): P[:, i] = P[:, par[i]] + np.einsum('nij,j->ni', R[:, par[i]], rest[i] - rest[par[i]])
    return R, P
# 拍子和手是刚性的：量一个固定的相对朝向
rel, gp, ax = [], [], []
for nm, c in C.items():
    z = np.load(f'{D}/raw_{nm}.npz'); h = list(z['bones']).index('RightHand'); Rh, Rr = z['R'][:, h], z['rac']; rel.append(np.einsum('nji,njk->nik', Rh, Rr)[::40]); ax.append(np.einsum('nji,nj->ni', Rr, z['sweet'] - z['racp'])[::40])
rel = np.concatenate(rel); ax = np.concatenate(ax); M = Ro.from_matrix(rel).mean(); print('racket in hand: spread deg', np.degrees((Ro.from_matrix(rel) * M.inv()).magnitude()).max().round(2), 'sweet in racket', ax.mean(0).round(3), ax.std(0).round(4))
REACH = .47; up = ax.mean(0) / np.linalg.norm(ax.mean(0)); print('head axis', up.round(3))
# 模型里拍子 +y 指向拍头、+z 是拍面
z_ = np.array([0, 0, 1.]); z_ = z_ - up * (z_ @ up); z_ /= np.linalg.norm(z_); B = np.stack([np.cross(up, z_), up, z_], 1); RQ = (M * Ro.from_matrix(B)).as_quat(); grip = np.array(H['grip'])
def sweet(R, P): h = BI['RightHand']; Rr = R[:, h] @ Ro.from_quat(RQ).as_matrix(); return P[:, h] + R[:, h] @ grip + Rr[:, :, 1] * REACH

def between(a, b):      # 把 a 转到 b 的旋转矩阵，逐帧
    c = np.cross(a, b); d = (a * b).sum(1); K = np.zeros((len(a), 3, 3)); K[:, 0, 1], K[:, 0, 2], K[:, 1, 0], K[:, 1, 2], K[:, 2, 0], K[:, 2, 1] = -c[:, 2], c[:, 1], c[:, 2], -c[:, 0], -c[:, 1], c[:, 0]; return np.eye(3) + K + K @ K / (1 + d)[:, None, None]
def pin(q, hips, ball):
    """腿反解一遍，让脚掌严格落在清洗时钉住的位置"""
    R, P = fk(q, hips); nz = lambda v: v / np.linalg.norm(v, axis=1, keepdims=True); q = q.copy()
    for s, w in enumerate(('Right', 'Left')):
        a, k, f, t = [BI[w + x] for x in ('Leg', 'Shin', 'Foot', 'ToeBase')]; goal = ball[:, s] - np.einsum('nij,j->ni', R[:, f], rest[t] - rest[f]); l1, l2 = np.linalg.norm(rest[k] - rest[a]), np.linalg.norm(rest[f] - rest[k])
        v = goal - P[:, a]; full = np.linalg.norm(v, axis=1); d = np.clip(full, .1, (l1 + l2) * .999); u = v / full[:, None]; was = nz(P[:, f] - P[:, a]); M0 = between(was, u); bend = np.einsum('nij,nj->ni', M0, P[:, k] - P[:, a]) + .03 * R[:, f][:, :, 2]; bend = nz(bend - (bend * u).sum(1)[:, None] * u)
        x = (l1 ** 2 - l2 ** 2 + d ** 2) / (2 * d); h = np.sqrt(np.maximum(0, l1 ** 2 - x ** 2)); mid = P[:, a] + u * x[:, None] + bend * h[:, None]; end = P[:, a] + u * d[:, None]
        q[:, a] = (Ro.from_matrix(between(nz(P[:, k] - P[:, a]), nz(mid - P[:, a]))) * Ro.from_quat(q[:, a])).as_quat(); q[:, k] = (Ro.from_matrix(between(nz(P[:, f] - P[:, k]), nz(end - mid))) * Ro.from_quat(q[:, k])).as_quat()
    return q
def keys(q, X, dense, tol):
    n = len(q); K = [0]; i = 0
    def err(i, j):
        k = np.unique(np.linspace(i + 1, j - 1, min(9, j - i - 1)).astype(int)); u = ((k - i) / (j - i))[:, None]; lin = X[i] * (1 - u[..., None]) + X[j] * u[..., None]; return (np.linalg.norm(lin - X[k], axis=-1) / tol).max()
    while i < n - 1:
        lo, hi = 1, min(36, n - 1 - i)
        while lo < hi:
            m = (lo + hi + 1) // 2
            if err(i, i + m) <= 1 if m > 1 else True: lo = m
            else: hi = m - 1
        i += lo; K.append(i)
    return np.array(K)
def pack_q(q):
    q = q / np.linalg.norm(q, axis=-1, keepdims=True); k = np.argmax(np.abs(q), -1); s = np.sign(np.take_along_axis(q, k[..., None], -1)); s[s == 0] = 1; q = q * s; o = np.zeros(q.shape[:-1], np.uint32) | (k.astype(np.uint32) << 30); j = 0
    idx = np.array([[1, 2, 3], [0, 2, 3], [0, 1, 3], [0, 1, 2]])[k]; v = np.take_along_axis(q, idx, -1); v = np.clip(np.round((v / np.sqrt(.5) * .5 + .5) * 1023), 0, 1023).astype(np.uint32); return o | (v[..., 0] << 20) | (v[..., 1] << 10) | v[..., 2]

streams, strokes, rests, blob, tot, sec, slid = [], [], [], b'', 0, 0, []
r2 = lambda v: [round(float(x), 3) for x in np.atleast_1d(v)]
for nm, c in C.items():
    t = c['t']; hips = c['hips']; q = pin(c['q'], hips, c['ball']); R, P = fk(q, hips); sw = sweet(R, P); raw = np.load(f'{D}/raw_{nm}.npz')
    bad = BAD.get(nm, []); ev = c['ev']; opp = sorted(c['opp']); ix = lambda x: int(np.clip(round((x - t[0]) * HZ), 0, len(t) - 1)); si = len(streams); mine = []
    for i, e in enumerate(ev):
        tc = e['t']; o0 = [x for x in opp if x < tc - .05]; o1 = [x for x in opp if x > tc + .05]; t0 = max(o0) if o0 else max(t[0], tc - .9); t1 = min(o1) if o1 else None; nx = [x['t'] for x in ev if x['t'] > tc + .05]; end = (nx[0] - .25) if nx else t[-1]; end = max(end, (t1 or tc) + .05); end = min(end, t[-1])
        lim = t1 if t1 else end
        if any(a < lim + .02 and b_ > t0 - .02 for a, b_ in bad): continue
        if e['kind'] != 'serve' and tc - t0 < .28: continue
        k = ix(tc); face = (R[k, BI['RightHand']] @ Ro.from_quat(RQ).as_matrix())[:, 2]
        g = GRIP.get(e['kind']) or (('back' if e['kind'].startswith('bh') or e['kind'] in ('lift', 'net') else 'fore'))
        front = -sw[k][2]
        if g in ('fore', 'back') and front < 2.6: g += '-net'
        mine.append(dict(s=si, g=g, k=e['kind'], t=r2([t0, tc, t1 if t1 else -1, end]), at=r2(sw[k] - P[k, 0]), h=round(float(sw[k][1]), 3), go=r2((P[k, 0] - P[ix(t0), 0])[[0, 2]]), back=r2((P[ix(lim), 0] - P[k, 0])[[0, 2]]), pos=r2(P[ix(t0), 0][[0, 2]]), jump=round(float(min(P[k, BI['RightToeBase'], 1], P[k, BI['LeftToeBase'], 1])), 3)))
        # 发球：拿球的左手离击球点多远
        if g == 'serve': mine[-1]['hand'] = round(float(np.linalg.norm(P[ix(tc - .1), BI['LeftHand']] - sw[k])), 2)
    for g, t0, tc, end in DIVE.get(nm, []):
        k = ix(tc); mine.append(dict(s=si, g=g, k='dive', t=r2([t0, tc, -1, min(end, t[-1])]), at=r2(sw[k] - P[k, 0]), h=round(float(sw[k][1]), 3), go=r2((P[k, 0] - P[ix(t0), 0])[[0, 2]]), back=r2((P[ix(end), 0] - P[k, 0])[[0, 2]]), pos=r2(P[ix(t0), 0][[0, 2]]), jump=0.0))
    if not mine: continue
    # 发球前站着等、一分结束后走开：也是真人的，留给没有球打的时候用。wait 接发、serve 自己发、after 打完
    seen = sorted([e['t'] for e in ev] + opp); face = lambda x: float(np.arctan2(*R[ix(x), 0][[0, 2], 2])); clean = lambda a, b_: not any(p < b_ and q_ > a for p, q_ in bad); down = [d[3] for d in DIVE.get(nm, []) if d[3] > seen[-1]]
    for kind, u, v in (('serve' if ev and ev[0]['t'] == seen[0] else 'wait', t[0] + .04, seen[0] - .34), ('after', max([seen[-1] + .5] + down), t[-1] - .04)):
        if v - u < .45 or not clean(u, v): continue
        # 骨头忽然抽一下的那几帧不要，留最长的一截；站着等的只留最后站定以后的（不超过 16 厘米）
        a, z = ix(u), ix(v); w = np.degrees(2 * np.arccos(np.clip(np.abs((q[a + 1:z + 1] * q[a:z]).sum(-1)), 0, 1))) * HZ; bump = np.abs(np.diff(w, axis=0)).max(1) > 450
        cuts = [-1, *np.nonzero(bump)[0], len(bump)]; i0, i1 = max(zip(cuts[:-1], cuts[1:]), key=lambda p: p[1] - p[0]) if kind == 'after' else (cuts[-2], cuts[-1])
        u, v = float(t[a + i0 + 2]) if i0 >= 0 else u, float(t[a + i1]) if i1 < len(bump) else v
        if kind != 'after': far = np.nonzero(np.linalg.norm((P[ix(u):ix(v) + 1, 0] - P[ix(v), 0])[:, [0, 2]], axis=1) > .16)[0]; u = float(t[ix(u) + far[-1] + 1]) if len(far) else u
        if v - u > (.9 if kind == 'after' else .45): rests.append(dict(s=si, k=kind, t=r2([u, v]), go=r2((P[ix(v), 0] - P[ix(u), 0])[[0, 2]]), yaw=r2([face(u), face(v)])))
    a, z = (t[0], t[-1]) if clean(t[0], min(m['t'][0] for m in mine)) else (max(t[0], min(m['t'][0] for m in mine) - .3), t[-1]); ia, iz = ix(a), ix(z); X = np.concatenate([P[ia:iz + 1], sw[ia:iz + 1, None]], 1); tol = np.full(X.shape[1], .007); tol[-1] = .022; tol[BI['RightHand']] = .010
    K = keys(q[ia:iz + 1], X, None, tol); fr = K + ia; T = np.round((t[fr] - a) * HZ).astype('<u2'); hp = np.round(hips[fr] * 2000).astype('<i2')
    # 连续帧保持同号，压缩更好
    feet = [[(float(t[p[0]]), float(t[min(len(t) - 1, p[1] - 1)])) for p in side] for side in c['plants']]
    for w, side in enumerate(feet):
        for p in side: v = P[ix(p[0]):ix(p[1]) + 1, BI[('Right', 'Left')[w] + 'ToeBase']]; slid.append(np.abs(v - v.mean(0)).max())
    streams.append(dict(n=len(K), at=len(blob), t0=round(float(a), 4), id=nm, plants=[[r2([max(p[0], a), min(p[1], z)]) for p in side if p[1] > a and p[0] < z] for side in feet]))
    pq = pack_q(q[fr]).astype('<u4'); blob += T.tobytes() + b'\0' * (-len(T.tobytes()) % 4) + np.c_[hp, np.zeros(len(hp), '<i2')].astype('<i2').T.tobytes() + pq.T.tobytes(); tot += len(K); sec += z - a; strokes += mine
head = dict(hz=HZ, bones=names, racket=dict(q=[round(float(x), 6) for x in RQ], reach=round(REACH, 4)), streams=streams, strokes=strokes, rests=rests)
h = json.dumps(head, separators=(',', ':')).encode(); h += b' ' * (-len(h) % 4); raw = b'MOVE' + struct.pack('<I', len(h)) + h + blob; gz = gzip.compress(raw, 9, mtime=0); open(outf, 'wb').write(gz)
from collections import Counter
print('planted foot moves at most (m) p50/p99/max', np.percentile(slid, [50, 99, 100]).round(4))
print('rests', Counter(r['k'] for r in rests), [(streams[r['s']]['id'], r['k'], round(r['t'][1] - r['t'][0], 1), r['go'], r['yaw']) for r in rests])
print('streams', len(streams), 'strokes', len(strokes), Counter(s['g'] for s in strokes), 'sec', round(sec), 'frames', tot, 'fps', round(tot / sec, 1), 'raw', len(raw), 'gz', len(gz))
