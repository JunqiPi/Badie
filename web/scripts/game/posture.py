"""不驼背：动作还是真人的，只改骨盆、上背和头的角度。

捕捉来的人骨盆一直是直的，弯腰全折在腰上，看着就是夹着屁股弓着背，脖子还往前探。真打球的人是从胯那儿折：骨盆跟着往前倾、屁股往后，背是平的，眼睛看着前面。
每个关键帧量腰比骨盆多弯多少，大半还给骨盆（绕着两个髋关节的中点转，腿和脚不动）；上背比腰多弯的大半去掉；整个人压得太低的收回一点；脖子跟着上背走，不再往前探；低着的头抬平。
后仰、抬头看高球的不动。手臂在场地上的朝向不变（挥拍和拍面一点不变），只是跟着肩膀挪一点，击球点照着重算。

用法（在 web/ 下）：python scripts/game/posture.py [原来的文件夹]。moves.py 之后跑；做过的会认出来，不会做两遍。"""
import gzip, json, struct, sys
import numpy as np
from scipy.spatial.transform import Rotation as Ro

HERE = 'public/game/'; FROM = (sys.argv[1].rstrip('/') + '/') if len(sys.argv) > 1 else HERE
HINGE, LEAN, BACK, NECK, HEAD = .65, .30, .80, .70, 9.   # 腰上折的还给骨盆几成；整个人往前压超过 10 度的收回几成；上背多弯的去掉几成；脖子多探的去掉几成；低头最多抬几度
SKIP = ('sad', 'dino', 'monkey')  # 故意弓着的舞
def read(f):
    b = gzip.decompress(open(f, 'rb').read()); n = struct.unpack('<I', b[4:8])[0]; return json.loads(b[8:8 + n]), b[8 + n:]
A = read(HERE + 'athlete.bin')[0]; NAMES = [x['name'] for x in A['bones'][:A['moving']]]; I = {n: i for i, n in enumerate(NAMES)}; PAR = [x['parent'] for x in A['bones'][:A['moving']]]; REST = np.array([x['at'] for x in A['bones'][:A['moving']]]); GRIP = np.array(A['grip'])
over = lambda d, soft=3.: np.where(d <= -soft, 0, np.where(d >= soft, d, (d + soft) ** 2 / (4 * soft)))   # 只留正的，0 附近圆过去，不然一帧里会折一下

def unpack(v):
    k = v >> 30; q = np.stack([(v >> 20) & 1023, (v >> 10) & 1023, v & 1023], -1) / 1023. * 2 - 1; q *= np.sqrt(.5); w = np.sqrt(np.maximum(0, 1 - (q ** 2).sum(-1))); o = np.zeros(v.shape + (4,)); idx = np.array([[1, 2, 3], [0, 2, 3], [0, 1, 3], [0, 1, 2]])[k]; np.put_along_axis(o, idx, q, -1); np.put_along_axis(o, k[..., None].astype(int), w[..., None], -1); return o
def pack_q(q):
    q = q / np.linalg.norm(q, axis=-1, keepdims=True); k = np.argmax(np.abs(q), -1); s = np.sign(np.take_along_axis(q, k[..., None], -1)); s[s == 0] = 1; q = q * s; idx = np.array([[1, 2, 3], [0, 2, 3], [0, 1, 3], [0, 1, 2]])[k]
    v = np.clip(np.round((np.take_along_axis(q, idx, -1) / np.sqrt(.5) * .5 + .5) * 1023), 0, 1023).astype(np.uint32); return (k.astype(np.uint32) << 30) | (v[..., 0] << 20) | (v[..., 1] << 10) | v[..., 2]

def pose(q, hips):
    R = Ro.from_quat(q.reshape(-1, 4)).as_matrix().reshape(len(q), -1, 3, 3); P = np.zeros((len(q), len(NAMES), 3)); P[:, 0] = hips
    for i in range(1, len(NAMES)): P[:, i] = P[:, PAR[i]] + np.einsum('nij,j->ni', R[:, PAR[i]], REST[i] - REST[PAR[i]])
    return R, P
def stand(q, hips):
    """q：每帧每根骨头在场地上的朝向"""
    R, P = pose(q, hips); f = R[:, 0, :, 2].copy(); f[:, 1] = 0; n = np.linalg.norm(f, axis=1, keepdims=True); f = f / np.maximum(n, 1e-6); side = np.stack([f[:, 2], 0 * f[:, 0], -f[:, 0]], 1); up = np.minimum(1, n[:, 0] / .35)   # 人快趴平了，往前是哪边就不准了：慢慢不管
    lean = lambda b: np.degrees(np.arctan2((R[:, b, :, 1] * f).sum(1), R[:, b, 1, 1]))
    fold = over(lean(I['Spine1']) - lean(0) - 4) * HINGE * up; low, chest = lean(I['Spine1']), lean(I['Chest']); bend = over(chest - low) * BACK * up; x = np.clip((chest - 32) / 26, 0, 1); ease = over(chest - 10) * LEAN * up * (1 - x * x * (3 - 2 * x));   # 扑出去、弯腰捞球的不收，那是够球要的
    mid = np.clip(over(lean(I['Spine2']) - low) * BACK * up, 0, bend)
    poke = [np.clip(over(lean(I[k]) - chest) * NECK * up, 0, 25) for k in ('Neck1', 'Neck2')]; nod = -np.degrees(np.arcsin(np.clip(R[:, I['Head'], 1, 2], -1, 1))); lift = np.minimum(over(nod + 2, 8.), HEAD + over(nod - 30) * .3) * up
    q = q.copy(); turn = lambda b, a: q.__setitem__((slice(None), I[b]), (Ro.from_rotvec(-side * np.radians(a)[:, None]) * Ro.from_quat(q[:, I[b]])).as_quat())
    root = (REST[I['LeftLeg']] + REST[I['RightLeg']]) / 2 - REST[0]; at = lambda: Ro.from_quat(q[:, 0]).apply(root); o = at(); turn('Hips', ease * .6 - fold); hips = hips + o - at()
    bend = bend + ease; turn('Spine1', ease); turn('Spine2', mid + ease)
    for k in ('Chest', 'LeftShoulder', 'RightShoulder'): turn(k, bend)
    turn('Neck1', bend + poke[0]); turn('Neck2', bend + poke[1]); turn('Head', lift); return q, hips, fold, bend, lift

for name in ('moves', 'cheers'):
    h, blob = read(FROM + name + '.bin')
    if h.get('posture'): print(name, '做过了'); continue
    blob = bytearray(blob); rq, reach = Ro.from_quat(h['racket']['q']), h['racket']['reach']; was, now, T, seen = [], [], [], []
    for s in h['streams']:
        n, at = s['n'], s['at']; t = np.frombuffer(blob, '<u2', n, at) / h['hz'] + s['t0']; at += (2 * n + 3) // 4 * 4; hips = np.frombuffer(blob, '<i2', 4 * n, at).reshape(4, n).T[:, :3] / 2000.; at += 8 * n; q = unpack(np.frombuffer(blob, '<u4', len(NAMES) * n, at).reshape(-1, n).T.copy())
        new, moved_, *got = stand(q, hips) if s['id'] not in SKIP else (q, hips, *np.zeros((3, n))); seen.append(got)
        if s['id'] not in SKIP: blob[at:at + 4 * len(NAMES) * n] = pack_q(new).astype('<u4').T.tobytes(); blob[at - 8 * n:at] = np.c_[np.round(moved_ * 2000), np.zeros(n)].astype('<i2').T.tobytes()
        T.append(t); was.append((q, hips)); now.append((new, moved_))
    def spot(pair, t, x):
        """x 秒时拍面甜区、左手、骨盆在哪"""
        q, hips = pair; i = int(np.clip(np.searchsorted(t, x) - 1, 0, len(t) - 2)); u = np.clip((x - t[i]) / (t[i + 1] - t[i]), 0, 1); a, b = q[i], q[i + 1] * np.sign((q[i] * q[i + 1]).sum(-1, keepdims=True)); R, P = pose((a + (b - a) * u)[None] / np.linalg.norm(a + (b - a) * u, axis=-1)[None, :, None], (hips[i] + (hips[i + 1] - hips[i]) * u)[None]); k = I['RightHand']
        return P[0, k] + R[0, k] @ GRIP + (R[0, k] @ rq.as_matrix())[:, 1] * reach, P[0, I['LeftHand']], P[0, 0]
    moved = []
    for m in h.get('strokes', []):
        k, x = m['s'], m['t'][1]; (a, _, p), (b, _, o) = spot(was[k], T[k], x), spot(now[k], T[k], x); moved.append(np.linalg.norm(b - a)); m['at'] = [round(float(v + e), 3) for v, e in zip(m['at'], b - o - a + p)]; m['h'] = round(float(m['h'] + (b - a)[1]), 3)
        slip = lambda y: (spot(now[k], T[k], y)[2] - spot(was[k], T[k], y)[2])[[0, 2]]; t0, t2 = m['t'][0], m['t'][2] if m['t'][2] > 0 else m['t'][3]   # 骨盆挪了一点，走过的路也跟着改
        for key, d in (('go', slip(x) - slip(t0)), ('back', slip(t2) - slip(x)), ('pos', slip(t0))): m[key] = [round(float(v + e), 3) for v, e in zip(m[key], d)]
        if 'hand' in m: d = [np.linalg.norm(spot(w[k], T[k], x - .1)[1] - spot(w[k], T[k], x)[0]) for w in (was, now)]; m['hand'] = round(float(m['hand'] + d[1] - d[0]), 2)
    h['posture'] = 1; j = json.dumps(h, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4); open(HERE + name + '.bin', 'wb').write(gzip.compress(b'MOVE' + struct.pack('<I', len(j)) + j + bytes(blob), 9, mtime=0))
    b, l = (np.concatenate([x[i] for x in seen]) for i in (1, 2)); f = np.concatenate([x[0] for x in seen]); print(name, '骨盆前倾 中位 %.1f° 最多 %.1f°，' % (np.median(f), f.max()), '背放平 中位 %.1f° 最多 %.1f°，头抬 中位 %.1f° 最多 %.1f°' % (np.median(b), b.max(), np.median(l), l.max()), '击球点挪 中位 %.1f 厘米 最多 %.1f 厘米' % (np.median(moved) * 100, max(moved) * 100) if moved else '')
