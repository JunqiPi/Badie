"""庆祝和落寞：把公开的动作捕捉（CMU Graphics Lab，mocap.cs.cmu.edu，可商用）变成一圈圈接得上的舞，打包成 public/game/cheers.bin。

动作都是真人做的；这里只做动画师会做的几件事：
1. 找一段首尾一样的，接成一圈；2. 对到拍子上，拍点上顿一下；3. 起伏放大，手和头比身子晚一点到；
4. 脚踩着地的时候钉死，不滑；5. 拍子不穿过身体。

用法：python cheer.py <BVH 目录> <athlete.bin> <moves.bin> <输出.bin> [只做哪几段]"""
import os, gzip, json, struct, sys
import numpy as np
from scipy.ndimage import gaussian_filter1d, median_filter
from scipy.interpolate import PchipInterpolator
from scipy.spatial.transform import Rotation as Ro
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from dances import DANCES

src, ath, lib, outf = sys.argv[1:5]; only = sys.argv[5:]; HZ = 240; FPS = 120
def head(path): b = gzip.decompress(open(path, 'rb').read()); return json.loads(b[8:8 + struct.unpack('<I', b[4:8])[0]])
H = head(ath); M = H['moving']; names = [x['name'] for x in H['bones'][:M]]; par = [x['parent'] for x in H['bones'][:M]]; rest = np.array([x['at'] for x in H['bones'][:M]], float); BI = {n: i for i, n in enumerate(names)}; grip = np.array(H['grip'])
L = head(lib)['racket']; RQ = Ro.from_quat(L['q']).as_matrix()
mat = lambda q: Ro.from_quat(q.reshape(-1, 4)).as_matrix().reshape(q.shape[:-1] + (3, 3))
quat = lambda R: Ro.from_matrix(R.reshape(-1, 3, 3)).as_quat().reshape(R.shape[:-2] + (4,))
vec = lambda R: Ro.from_matrix(R.reshape(-1, 3, 3)).as_rotvec().reshape(R.shape[:-2] + (3,))
unvec = lambda v: Ro.from_rotvec(v.reshape(-1, 3)).as_matrix().reshape(v.shape[:-1] + (3, 3))
smooth = lambda x: (lambda t: t * t * (3 - 2 * t))(np.clip(x, 0, 1))
about = lambda a: Ro.from_euler('y', a).as_matrix()
T_ = lambda R: np.swapaxes(R, -1, -2)

# ———— 读 BVH，转到我们的骨架上
MAP = dict(Hips='Hips', Spine1='LowerBack', Spine2='Spine', Chest='Spine1', Neck1='Neck', Neck2='Neck1', Head='Head')
for s in ('Right', 'Left'): MAP |= {s + a: s + b for a, b in dict(Shoulder='Shoulder', Arm='Arm', ForeArm='ForeArm', Hand='Hand', Leg='UpLeg', Shin='Leg', Foot='Foot', ToeBase='ToeBase').items()}
def read(path):
    l = open(path).read().split('\n'); joints, stack, i, cur = [], [], 0, None
    while not l[i].startswith('MOTION'):
        w = l[i].split(); i += 1
        if not w: continue
        if w[0] in ('ROOT', 'JOINT'): joints.append(dict(name=w[1], parent=stack[-1] if stack else -1)); cur = len(joints) - 1
        elif w[0] == 'End': cur = None
        elif w[0] == '{': stack.append(cur)
        elif w[0] == '}': stack.pop()
        elif w[0] == 'OFFSET' and stack[-1] is not None: joints[stack[-1]]['off'] = [float(x) for x in w[1:]]
        elif w[0] == 'CHANNELS': joints[stack[-1]]['n'] = int(w[1])
    D = np.array([[float(x) for x in r.split()] for r in l[i + 3:] if r.strip()]); c, W, P = 0, {}, {}
    for j in joints:
        R = Ro.from_euler('ZYX', D[:, c + j['n'] - 3:c + j['n']], degrees=True).as_matrix()
        if j['parent'] < 0: P[j['name']] = D[:, c:c + 3]; W[j['name']] = R
        else: p = joints[j['parent']]['name']; W[j['name']] = W[p] @ R; P[j['name']] = P[p] + W[p] @ np.array(j['off'])
        c += j['n']
    return W, P
def turn(a, b):
    a, b = a / np.linalg.norm(a), b / np.linalg.norm(b); v = np.cross(a, b); s = np.linalg.norm(v); return np.eye(3) if s < 1e-6 else Ro.from_rotvec(v / s * np.arctan2(s, a @ b)).as_matrix()
clips = {}
def clip(nm):
    """第 0 帧是两手平举的站姿：每根骨头的朝向 = 从那个站姿转了多少 × 我们的站姿摆成那样要转多少"""
    if nm in clips: return clips[nm]
    W, P = read(f'{src}/{nm}.bvh'); T = {k: v[0] for k, v in P.items()}; f = np.cross(T['LeftArm'] - T['RightArm'], [0, 1, 0]); Y = about(-np.arctan2(f[0], f[2])); kid = dict(Shoulder='Arm', Arm='ForeArm', ForeArm='Hand', Leg='Shin', Shin='Foot')
    R = np.zeros((len(P['Hips']), M, 3, 3)); A = {}
    for n in names:
        s = 'Right' if n.startswith('Right') else 'Left' if n.startswith('Left') else ''; part = n[len(s):]; a = np.eye(3)
        if s and part in kid: a = turn(rest[BI[s + kid[part]]] - rest[BI[n]], Y @ (T[MAP[s + kid[part]]] - T[MAP[n]]))
        elif part == 'Hand': a = A[s + 'ForeArm']
        elif s: u = rest[BI[s + 'ToeBase']] - rest[BI[s + 'Foot']]; v = Y @ (T[MAP[s + 'ToeBase']] - T[MAP[s + 'Foot']]); a = about(np.arctan2(v[0], v[2]) - np.arctan2(u[0], u[2]))
        A[n] = a; R[:, BI[n]] = Y @ W[MAP[n]] @ W[MAP[n]][0].T @ Y.T @ a
    toe = min(T['LeftToeBase'][1], T['RightToeBase'][1]); own = min(rest[BI['LeftToeBase']][1], rest[BI['RightToeBase']][1]); k = (rest[0][1] - own) / (T['Hips'][1] - toe); hips = (P['Hips'] - T['Hips'] * [1, 0, 1]) @ Y.T * k; hips[:, 1] += own - toe * k
    # 标记点偶尔抖一两帧：先取中位数，再轻轻抹平
    R = R[1:]; hips = hips[1:]; q = quat(local(R)); sign = np.sign((q[1:] * q[:-1]).sum(-1)); sign[sign == 0] = 1; q[1:] *= np.cumprod(sign, 0)[..., None]; q = gaussian_filter1d(median_filter(q, (7, 1, 1)), 1.3, axis=0); R = world(mat(q / np.linalg.norm(q, axis=-1, keepdims=True))); hips = gaussian_filter1d(hips, 1.3, axis=0)
    # 有的人拍的时候地面高度没对准：踩得最低的时候正好在地上
    P = fk(R, hips); hips[:, 1] += own - np.percentile(np.minimum(P[:, BI['LeftToeBase'], 1], P[:, BI['RightToeBase'], 1]), 4)
    clips[nm] = (R, hips); return clips[nm]
def fk(R, hips):
    P = np.zeros((len(R), M, 3)); P[:, 0] = hips
    for i in range(1, M): P[:, i] = P[:, par[i]] + R[:, par[i]] @ (rest[i] - rest[par[i]])
    return P
local = lambda R: np.stack([R[:, i] if par[i] < 0 else T_(R[:, par[i]]) @ R[:, i] for i in range(M)], 1)
def world(Lo):
    R = Lo.copy()
    for i in range(1, M): R[:, i] = R[:, par[i]] @ Lo[:, i]
    return R
mix = lambda A, B, u: A @ unvec(vec(T_(A) @ B) * u.reshape(-1, *[1] * (A.ndim - 2)))
FLIP = np.array([BI[('Left' + n[5:]) if n.startswith('Right') else ('Right' + n[4:]) if n.startswith('Left') else n] for n in names]); S = np.diag([-1., 1, 1])
def at(R, hips, t):
    """在第 t 帧（可以是小数）的姿势"""
    t = np.clip(t, 0, len(hips) - 1.001); i = t.astype(int); u = t - i; return mix(R[i], R[i + 1], u), hips[i] * (1 - u[:, None]) + hips[i + 1] * u[:, None]
def round_(R, hips, w):
    """最后 w 帧慢慢换成开头之前的那几帧：首尾就一样了。传进来的前面要多带 w 帧"""
    n = len(hips) - w; A, h = R[w:].copy(), hips[w:].copy(); u = smooth(np.arange(1, w + 1) / (w + 1)); A[n - w:] = mix(A[n - w:], R[:w], u); h[n - w:] = h[n - w:] * (1 - u[:, None]) + hips[:w] * u[:, None]; return A, h

def between(a, b): c = np.cross(a, b); d = (a * b).sum(1); K = np.zeros((len(a), 3, 3)); K[:, 0, 1], K[:, 0, 2], K[:, 1, 0], K[:, 1, 2], K[:, 2, 0], K[:, 2, 1] = -c[:, 2], c[:, 1], c[:, 2], -c[:, 0], -c[:, 1], c[:, 0]; return np.eye(3) + K + K @ K / (1 + d)[:, None, None]
nz = lambda v: v / np.linalg.norm(v, axis=-1, keepdims=True)
def limb(R, P, a, k, e, goal, pole):
    """两节骨头反解：末端到 goal，关节朝 pole 那边弯"""
    l1, l2 = np.linalg.norm(rest[k] - rest[a]), np.linalg.norm(rest[e] - rest[k]); v = goal - P[:, a]; d = np.clip(np.linalg.norm(v, axis=1), .1, (l1 + l2) * .998); u = nz(v); was = nz(P[:, e] - P[:, a]); bend = np.einsum('nij,nj->ni', between(was, u), P[:, k] - P[:, a]) + .03 * pole; bend = nz(bend - (bend * u).sum(1)[:, None] * u)
    x = (l1 ** 2 - l2 ** 2 + d ** 2) / (2 * d); h = np.sqrt(np.maximum(0, l1 ** 2 - x ** 2)); mid = P[:, a] + u * x[:, None] + bend * h[:, None]; end = P[:, a] + u * d[:, None]
    R[:, a] = between(nz(P[:, k] - P[:, a]), nz(mid - P[:, a])) @ R[:, a]; R[:, k] = between(nz(P[:, e] - P[:, k]), nz(end - mid)) @ R[:, k]
def runs(on):
    """一圈里连着踩地的几段（可以跨过接头）"""
    n = len(on)
    if on.all(): return [np.arange(n)]
    k = np.nonzero(on & ~np.roll(on, 1))[0]; out = []
    for a in k:
        j = a
        while on[(j + 1) % n]: j += 1
        out.append(np.arange(a, j + 1) % n)
    return [r for r in out if len(r) > 7]

# ———— 拍子、手臂会碰到的地方，和画面里用的一样
BODY = [('RightLeg', 'RightShin', .092, 1), ('LeftLeg', 'LeftShin', .092, 1), ('RightShin', 'RightFoot', .062, 1), ('LeftShin', 'LeftFoot', .062, 1), ('Hips', 'Chest', .15, 1), ('Chest', 'Neck1', .12, 1), ('Neck2', 'Head', .115, 2.2)]
PROBE = [(.1, 0), (.22, 0), (.36, .1), (.36, -.1), (.47, .11), (.47, -.11), (.6, 0)]
# 离腿再远多少（米）：潮玩人物的裤腿和鞋比这里量的粗，站着的那段要让开
ROOM = [0]
def deep(P, pts, parts=BODY):
    """这些点扎进身体多深（米），逐帧取最深"""
    worst = np.zeros(len(P))
    for i, j, r, more in parts:
        r += ROOM[0] if 'Leg' in i or 'Shin' in i else 0
        p0 = P[:, BI[i]][:, None]; ax = (P[:, BI[j]] - P[:, BI[i]])[:, None] * more; t = np.clip(((pts - p0) * ax).sum(-1) / (ax ** 2).sum(-1), 0, 1); worst = np.maximum(worst, (r - np.linalg.norm(pts - p0 - ax * t[..., None], axis=-1)).max(1))
    return worst
def bat(R, P): h = BI['RightHand']; Rr = R[:, h] @ RQ; g = P[:, h] + R[:, h] @ grip; return np.stack([g + Rr[:, :, 1] * r + Rr[:, :, 0] * o for r, o in PROBE], 1)

PARTS = dict(spine=['Spine1', 'Spine2', 'Chest'], head=['Neck1', 'Neck2', 'Head'], arms=['RightShoulder', 'LeftShoulder', 'RightArm', 'LeftArm'], hands=['RightForeArm', 'LeftForeArm', 'RightHand', 'LeftHand'], hips=['Hips'], legs=['RightLeg', 'LeftLeg', 'RightShin', 'LeftShin', 'RightFoot', 'LeftFoot', 'RightToeBase', 'LeftToeBase'])
def loop(d, bpm):
    """一个小动作：剪出来、接成一圈、对到拍子上、放大。返回 beats 拍长的一圈"""
    R, hips = clip(d['clip']); w = round(d.get('fade', .3) * FPS); a, n = round(d['from'] * FPS), round(d['long'] * FPS)
    if a < w: raise SystemExit(f"{d['clip']} {d['from']}: 开头前面不够 {w} 帧")
    R, hips = R[a - w:a + n].copy(), hips[a - w:a + n].copy(); P = fk(R, hips); hips[:, 1] += rest[BI['LeftToeBase']][1] - np.percentile(np.minimum(P[:, BI['LeftToeBase'], 1], P[:, BI['RightToeBase'], 1]), 6)
    # 哪只脚哪几帧踩着地：趁还没动过位置先认好（前掌又低又慢）
    P = fk(R, hips); down = np.stack([(gaussian_filter1d(np.linalg.norm(np.gradient(P[:, BI[s + 'ToeBase']], 1 / FPS, axis=0), axis=1), 2) < d.get('still', .45)) & (P[:, BI[s + 'ToeBase'], 1] < rest[BI[s + 'ToeBase']][1] + d.get('low', .05)) for s in ('Right', 'Left')], 1)
    if d.get('swap'):
        # 半圈以后正好是开头的镜像：左边一下、右边一下，接起来就是完全对称的一圈
        yaw = lambda i: np.arctan2(R[i, 0, 0, 2], R[i, 0, 2, 2]); y0, y1 = yaw(w), yaw(-1); Y = about(-(y0 + ((y1 - y0 + np.pi) % (2 * np.pi) - np.pi) / 2)); R, hips = Y @ R, hips @ Y.T; hips -= (hips[w] + hips[-1]) / 2 * [1, 0, 1]; hips[:, 2] -= (hips[-1, 2] - hips[w, 2]) * (np.arange(len(hips)) - w) / n
        Rm, hm = S @ R[:, FLIP] @ S, hips * [-1, 1, 1]; u = smooth(np.arange(1, w + 1) / (w + 1)); A, h = R[w:].copy(), hips[w:].copy(); A[n - w:] = mix(A[n - w:], Rm[:w], u); h[n - w:] = h[n - w:] * (1 - u[:, None]) + hm[:w] * u[:, None]; R, hips = np.concatenate([A, S @ A[:, FLIP] @ S]), np.concatenate([h, h * [-1, 1, 1]]); down = np.concatenate([down[w:], down[w:, ::-1]])
    else:
        if not d.get('goes'): u = (np.arange(len(hips)) - w)[:, None] / n; hips -= (hips[-1] - hips[len(hips) - 1 - n]) * [1, 0, 1] * u
        R, hips = round_(R, hips, w); down = down[w:]; f = R[:, 0, :, 2].mean(0) if 'face' not in d else np.array([np.sin(np.radians(d['face'])), 0, np.cos(np.radians(d['face']))]); Y = about(-np.arctan2(f[0], f[2])); R, hips = Y @ R, hips @ Y.T; c = hips[:, [0, 2]]; hips[:, [0, 2]] -= (c.max(0) + c.min(0)) / 2
    # 对拍子：动作甩到头、停一下的那一刻落在拍点上；拍点附近慢、中间快，一下一下的
    n = len(hips); beats = d['beats']; N = round(beats * 60 / bpm * FPS); X = np.concatenate([R, R[:2]]), np.concatenate([hips, hips[:2]]); P = fk(R, hips) - hips[:, None] * [1, 0, 1]; v = np.linalg.norm(np.roll(P, -1, 0) - np.roll(P, 1, 0), axis=2)[:, [BI[x] for x in ('Head', 'RightHand', 'LeftHand', 'Chest', 'RightShin', 'LeftShin')]].sum(1); v = gaussian_filter1d(v, n / beats * .07, mode='wrap'); per = d.get('per', 1)
    shifts = np.arange(0, n, 1); score = [np.mean([v[int(k + j * n * per / beats) % n] for j in range(round(beats / per))]) for k in shifts]; phase = d['phase'] if 'phase' in d else shifts[int(np.argmin(score[:round(n * per / beats)]))] / n
    snap, late = d.get('snap', .45), d.get('late', .06); b = np.arange(N) / N * beats; b = b - snap / (2 * np.pi) * (np.sin(2 * np.pi * (b - late)) + np.sin(2 * np.pi * late)); when = ((b / beats + phase) % 1) * n; R, hips = at(*X, when); down = down[np.round(when).astype(int) % n]
    gain, lag = d.get('gain', {}), d.get('lag', {}); Lo = local(R)
    for part, bones in PARTS.items():
        for nm in bones if part not in ('legs', 'hips') else ():
            i = BI[nm]; g, l = gain.get(part, 1), round(lag.get(part, 0) * FPS); Q = np.roll(Lo[:, i], l, 0)
            if g != 1: m = Ro.from_matrix(Q).mean().as_matrix(); Q = m @ unvec(vec(m.T @ Q) * g)
            Lo[:, i] = Q @ Ro.from_euler('xyz', d.get('pose', {}).get(nm, (0, 0, 0)), degrees=True).as_matrix()
    legs = [BI[x] for x in PARTS['legs']]; Q = world(Lo); Q[:, legs] = R[:, legs]; m = hips.mean(0); w_ = np.array([gain.get('sway', 1), gain.get('bounce', 1), 1]); P0 = fk(R, hips)
    # 脚原来在哪，记下来：骨盆放大以后脚还踩在原来的地方
    return Q, m + (hips - m) * w_, np.stack([P0[:, BI['RightToeBase']], P0[:, BI['LeftToeBase']]], 1), down
def make(d):
    ROOM[0] = d.get('room', 0); parts = d.get('parts') or [d]; bpm = d['bpm']; w = round(d.get('join', .24) * FPS); L_ = []
    for p in parts: k = p.get('times', 1); L_.append(tuple(np.concatenate([x] * k) for x in loop(p, bpm)))
    if len(L_) > 1:
        u = smooth(np.arange(1, w + 1) / (w + 1)); src_ = [tuple(x.copy() for x in q) for q in L_]
        for i, (R, h, b, g) in enumerate(L_): Rn, hn, bn, gn = src_[(i + 1) % len(L_)]; g[-w:] &= gn[-w:] & (np.linalg.norm(b[-w:] - bn[-w:], axis=2) < .03); R[-w:] = mix(R[-w:], Rn[-w:], u); h[-w:] = h[-w:] * (1 - u[:, None]) + hn[-w:] * u[:, None]; b[-w:] = b[-w:] * (1 - u[:, None, None]) + bn[-w:] * u[:, None, None]
    R, hips, balls, down = [np.concatenate([q[i] for q in L_]) for i in range(4)]; N = len(hips); beats = sum(p['beats'] * p.get('times', 1) for p in parts); on, most, goals = [], [], []
    for s, w_ in enumerate(('Right', 'Left')):
        t, f = BI[w_ + 'ToeBase'], BI[w_ + 'Foot']; ball = balls[:, s].copy(); ball[:, 0] += d.get('apart', 0) * (1 if s else -1); hold = down[:, s]; spot = [np.median(ball[r], 0) * [1, 0, 1] + [0, rest[t][1], 0] for r in runs(hold)]; R_ = runs(hold)
        # 挪一步要有挪一步的时间：两次踩地离得远、又隔得太短，就早点抬、晚点落
        for i in range(len(R_)):
            j = (i + 1) % len(R_); far = np.linalg.norm(spot[j] - spot[i]); need = max(.15, far / 2.6) * FPS if far > .03 else 0; gap = (R_[j][0] - R_[i][-1]) % N - 1; cut = int(max(0, need - gap))
            if cut and len(R_) > 1: x = min(cut // 2, len(R_[i]) - 4); y = min(cut - x, len(R_[j]) - 4); R_[i] = R_[i][:len(R_[i]) - max(0, x)]; R_[j] = R_[j][max(0, y):]
        off = np.zeros_like(ball); fixed = np.zeros(N, bool); on.append(R_)
        # 踩着的时候钉在一个地方；离地的时候把差的一点点匀过去，挪得远的要抬起来，不在地上蹭
        for r, c in zip(R_, spot): off[r] = c - ball[r]; fixed[r] = True; most.append(np.linalg.norm(ball[r] - c, axis=1).max())
        if fixed.all(): ball = ball + off  # 一圈都踩着
        if fixed.any() and not fixed.all():
            k = np.nonzero(fixed)[0]; X = np.concatenate([k - N, k, k + N]); lo = X[np.searchsorted(X, np.arange(N), 'right') - 1]; hi = X[np.minimum(np.searchsorted(X, np.arange(N)), len(X) - 1)]; u = np.clip((np.arange(N) - lo) / np.maximum(1, hi - lo), 0, 1)[:, None]; own = ball + np.where(fixed[:, None], off, off[lo % N] * (1 - smooth(u)) + off[hi % N] * smooth(u)); A_, B_ = own[lo % N], own[hi % N]
            # 真人自己抬得够高就照他的；太低太急的，改成干净的一步
            far = np.linalg.norm((B_ - A_)[:, [0, 2]], axis=1); arc = np.where(fixed, 0, np.minimum(.1, .02 + far * .35) * np.sin(np.pi * u[:, 0]) * (far > .03)); ball = own; ball[:, 1] = np.maximum(ball[:, 1], rest[t][1] + arc)
        ball[:, 1] = np.maximum(ball[:, 1], rest[t][1]); heel = np.array([0, -rest[f][1], -.055]); goal = ball - R[:, f] @ (rest[t] - rest[f]); low = np.minimum(0, (R[:, f] @ heel)[:, 1] + goal[:, 1])
        # 脚跟进地了：脚掌踩着不动，把脚放平一点
        if low.min() < -.004: tip = gaussian_filter1d(np.arcsin(np.clip(-low / .19, 0, .9)), 2, mode='wrap'); ax = R[:, f][:, :, 0]; turn_ = unvec(ax * tip[:, None]); R[:, f] = turn_ @ R[:, f]; R[:, t] = turn_ @ R[:, t]; goal = ball - R[:, f] @ (rest[t] - rest[f])
        goals.append((goal, fixed))
    # 站直：骨盆抬高这么多，膝盖就伸开了；够不着的下面会自己放低
    hips[:, 1] += d.get('tall', 0)
    # 腿不够长：重心放低一点
    P = fk(R, hips); sag = np.zeros(N)
    for (goal, fixed), w_ in zip(goals, ('Right', 'Left')): a, k, f = [BI[w_ + x] for x in ('Leg', 'Shin', 'Foot')]; full = (np.linalg.norm(rest[k] - rest[a]) + np.linalg.norm(rest[f] - rest[k])) * (.9985 if d.get('tall') else .992); flat = np.linalg.norm((P[:, a] - goal)[:, [0, 2]], axis=1); sag = np.maximum(sag, np.where(fixed, P[:, a, 1] - goal[:, 1] - np.sqrt(np.maximum(0, full ** 2 - flat ** 2)), 0))
    if sag.max() > .002: big = np.max([np.roll(sag, k) for k in range(-10, 11)], 0); hips[:, 1] -= gaussian_filter1d(big, 5, mode='wrap')
    for (goal, fixed), w_ in zip(goals, ('Right', 'Left')): P = fk(R, hips); limb(R, P, BI[w_ + 'Leg'], BI[w_ + 'Shin'], BI[w_ + 'Foot'], goal, R[:, BI[w_ + 'Foot']][:, :, 2])
    if d.get('idle'):
        # BVH 的锁骨基准和游戏角色不同。只校准站姿的平均朝向，保留胸口带动的起伏。
        # 上臂以下仍用原来的世界旋转，避免改锁骨时把手和拍子也一起转进大腿。
        chest = R[:, BI['Chest']]
        for side in ('Right', 'Left'):
            i = BI[side + 'Shoulder']
            shoulder = T_(chest) @ R[:, i]
            neutral = Ro.from_matrix(shoulder).mean().as_matrix()
            R[:, i] = chest @ neutral.T @ shoulder
    # 拍子碰到身体：手腕朝外别一点，每个小动作各挑一个别得最少又不碰的
    P = fk(R, hips); h = BI['RightHand']; hit = deep(P, bat(R, P)); before = hit.max(); twist = np.zeros((N, 3)); best = []; i0 = 0
    for q in L_:
        i1 = i0 + len(q[1])
        if hit[i0:i1].max() > .004:
            found = []; Q0, P0 = R[i0:i1:6], P[i0:i1:6]
            for x in range(-80, 81, 10):
                for z in range(-80, 81, 10):
                    for y in (-60, -30, 0, 30, 60): E_ = Ro.from_euler('yxz', [y, x, z], degrees=True).as_matrix(); Q = Q0.copy(); Q[:, h] = Q[:, h] @ E_; found.append((max(0, deep(P0, bat(Q, P0)).max() - .002) * 90 + np.degrees(np.linalg.norm(vec(E_))) / 60, x, z, y))
            f_ = min(found); best.append(f_[1:]); twist[i0:i1] = vec(Ro.from_euler('yxz', [f_[3], f_[1], f_[2]], degrees=True).as_matrix())
        else: best.append(0)
        i0 = i1
    if len(L_) > 1: twist = gaussian_filter1d(twist, .06 * FPS, axis=0, mode='wrap')
    R[:, h] = R[:, h] @ unvec(twist)
    # 还差一点点的，把手往外推开
    for _ in range(4):
        P = fk(R, hips); pts = bat(R, P); push = np.zeros((N, 3))
        for i, j, size, more in BODY:
            size += ROOM[0] if 'Leg' in i or 'Shin' in i else 0
            p0 = P[:, BI[i]][:, None]; ax = (P[:, BI[j]] - P[:, BI[i]])[:, None] * more; t = np.clip(((pts - p0) * ax).sum(-1) / (ax ** 2).sum(-1), 0, 1); out = pts - p0 - ax * t[..., None]; far = np.linalg.norm(out, axis=-1); k = (size - far).argmax(1); I = np.arange(N); push += out[I, k] / far[I, k][:, None] * np.maximum(0, size + .003 - far[I, k])[:, None]
        if np.linalg.norm(push, axis=1).max() < .004: break
        near = np.linalg.norm(push, axis=1); wide = np.max([np.roll(near, k) for k in range(-5, 6)], 0); goal = P[:, h] + gaussian_filter1d(push, 5, axis=0, mode='wrap') * np.clip(wide / np.maximum(1e-4, np.linalg.norm(gaussian_filter1d(push, 5, axis=0, mode='wrap'), axis=1)), 1, 2.2)[:, None]; own = R[:, h].copy(); limb(R, P, BI['RightArm'], BI['RightForeArm'], h, goal, R[:, BI['Chest']] @ np.array([-.5, -.7, -.4])); R[:, h] = own
    P = fk(R, hips); after = deep(P, bat(R, P)).max(); hands = max(deep(P, np.stack([P[:, BI[s + 'Hand']], (P[:, BI[s + 'ForeArm']] + P[:, BI[s + 'Hand']]) / 2], 1), BODY[4:]).max() for s in ('Right', 'Left')); toes = np.concatenate([np.linalg.norm(P[r, BI[w_ + 'ToeBase']] - np.median(P[r, BI[w_ + 'ToeBase']], 0), axis=1) for s, w_ in zip(on, ('Right', 'Left')) for r in s] or [np.zeros(1)])
    v = np.linalg.norm(np.roll(P, -1, 0) - P, axis=2) * FPS; j = np.abs(np.roll(v, -1, 0) - v); jt, jb = np.unravel_index(np.argmax(j), j.shape); sp = np.concatenate([np.linalg.norm(np.diff(P[:, BI[w_ + 'ToeBase']][:, [0, 2]], axis=0), axis=1)[(P[:-1, BI[w_ + 'ToeBase'], 1] < rest[BI[w_ + 'ToeBase']][1] + .012)] for w_ in ('Right', 'Left')]) * FPS
    sl = np.nonzero(np.linalg.norm(np.diff(P[:, BI['RightToeBase']][:, [0, 2]], axis=0), axis=1) * FPS * (P[:-1, BI['RightToeBase'], 1] < rest[BI['RightToeBase']][1] + .012) > .5)[0]; print(f"{d['id']:9s} {beats}拍 {bpm}/分 {N / FPS:.2f}秒 重心低 {sag.max() * 100:.1f}cm 踩地时脚动 {toes.max() * 100:.1f}cm（原来 {max(most or [0]) * 100:.1f}） 贴地滑 90%{np.percentile(sp, 90):.2f} 最快{sp.max():.2f}m/s 拍子进身体 {before * 100:.1f}→{after * 100:.1f}cm 手腕别 {best} 手进身体 {hands * 100:.1f}cm 最猛一顿 {j.max():.1f}@{jt / FPS * bpm / 60:.1f}拍 {names[jb]} 最低脚 {min(P[:, BI['LeftToeBase'], 1].min(), P[:, BI['RightToeBase'], 1].min()) * 100:.1f}cm", flush=True)
    # 从第几拍开始演
    k = round(d.get('start', 0) * 60 / bpm * FPS); return np.roll(R, -k, 0), np.roll(hips, -k, 0), beats
def keys(X, tol):
    n = len(X); K = [0]; i = 0
    def err(i, j): k = np.arange(i + 1, j); u = ((k - i) / (j - i))[:, None, None]; return (np.linalg.norm(X[i] * (1 - u) + X[j] * u - X[k], axis=-1) / tol).max()
    while i < n - 1:
        j = i + 1
        while j < n - 1 and j - i < 24 and err(i, j + 1) <= 1: j += 1
        i = j; K.append(i)
    return np.array(K)
def pack(q): k = np.argmax(np.abs(q), -1); s = np.sign(np.take_along_axis(q, k[..., None], -1)); s[s == 0] = 1; idx = np.array([[1, 2, 3], [0, 2, 3], [0, 1, 3], [0, 1, 2]])[k]; v = np.clip(np.round((np.take_along_axis(q * s, idx, -1) / np.sqrt(.5) * .5 + .5) * 1023), 0, 1023).astype(np.uint32); return (k.astype(np.uint32) << 30) | (v[..., 0] << 20) | (v[..., 1] << 10) | v[..., 2]

if __name__ == '__main__':
    streams, dances, blob = [], [], b''
    for d in DANCES:
        if only and d['id'] not in only: continue
        R, hips, beats = make(d); R, hips = np.concatenate([R, R[:1]]), np.concatenate([hips, hips[:1]]); P = fk(R, hips); tol = np.full(M, .006); tol[[BI[s + x] for s in ('Right', 'Left') for x in ('Foot', 'ToeBase')]] = .003
        X = np.concatenate([P, bat(np.asarray(R), P)[:, -1:]], 1); K = keys(X, np.append(tol, .015)); t = (K * HZ // FPS).astype('<u2').tobytes(); hp = np.round(hips[K] * 2000).astype('<i2')
        streams.append(dict(n=len(K), at=len(blob), t0=0, id=d['id'], plants=[[], []])); dances.append(dict(id=d['id'], s=len(streams) - 1, long=round((len(R) - 1) / FPS, 4), beats=beats, lose=bool(d.get('lose'))))
        blob += t + b'\0' * (-len(t) % 4) + np.c_[hp, np.zeros(len(hp), '<i2')].astype('<i2').T.tobytes() + pack(quat(R[K])).astype('<u4').T.tobytes()
    h = json.dumps(dict(hz=HZ, bones=names, racket=L, streams=streams, dances=dances), separators=(',', ':')).encode(); h += b' ' * (-len(h) % 4); gz = gzip.compress(b'MOVE' + struct.pack('<I', len(h)) + h + blob, 9, mtime=0); open(outf, 'wb').write(gz); print('一共', len(dances), '段', len(gz) // 1024, 'KB')
