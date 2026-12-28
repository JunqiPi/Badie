"""头发的工具：头皮、长一束、束成形、辫子、发圈、打包。款式在 hair.py。

坐标（米）和 athlete.bin 一样：x = 自己的左边，y 上，z 朝前。方向常用两个角：
az 方位角（0 正前，90 左耳，180 正后），el 仰角（0 = 头心的高度，90 头顶）。"""
import gzip, json, struct
import numpy as np
from scipy.ndimage import gaussian_filter
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import reverse_cuthill_mckee
from scipy.spatial import cKDTree
from lod import lod

nz = lambda v: v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)
sm = lambda x: (lambda y: y * y * (3 - 2 * y))(np.clip(x, 0, 1))
ip = np.interp


# ———— 头：从做好的人身上读，不用再跑一遍人体
def read(path):
    raw = gzip.decompress(open(path, 'rb').read()); n = struct.unpack('<I', raw[4:8])[0]; h = json.loads(raw[8:8 + n]); b = raw[8 + n:]; out = {}
    for p in h['parts']:
        at, c = p['at'], p['count']; a = np.frombuffer(b[at:at + c * 8], np.uint8).reshape(4, 2, c).astype(np.uint16); q = np.cumsum(a[:, 0] | (a[:, 1] << 8), 1, dtype=np.uint16).T
        out[p['name']] = q[:, :3] / 65535 * h['size'] + np.array(h['lo'])
    return h, out


class Skull:
    """头皮离头心多远。耳朵不算，左右对称，抹平"""
    def __init__(s, path):
        s.h, parts = read(path); s.c = np.array(s.h['face']['centre']); s.bone = np.array(next(b['at'] for b in s.h['bones'] if b['name'] == 'Head'))
        X = parts['head']; X = X[np.abs(X[:, 0]) < .083]; X = np.r_[X, X * [-1, 1, 1]] - s.c; r = np.linalg.norm(X, axis=1); t = cKDTree(X / r[:, None])
        s.az = np.arange(-180, 181, 6.); s.el = np.arange(-60, 91, 6.); A, E = np.meshgrid(s.az, s.el, indexing='ij'); d, i = t.query(ray(A, E).reshape(-1, 3), k=14); w = np.exp(-(d / .10) ** 2) + 1e-9
        g = ((r[i] * w).sum(1) / w.sum(1)).reshape(A.shape); s.g = gaussian_filter(g, (1.2, 1.0), mode=('wrap', 'nearest'))
    def __call__(s, o):
        """o：从头心往外的方向"""
        o = np.asarray(o, float); az = np.degrees(np.arctan2(o[..., 0], o[..., 2])); el = np.degrees(np.arcsin(np.clip(o[..., 1], -1, 1)))
        u = (az + 180) / 6; v = np.clip((el + 60) / 6, 0, len(s.el) - 1.001); i = np.clip(u.astype(int), 0, len(s.az) - 2); j = v.astype(int); u = u - i; v = v - j; g = s.g
        return (g[i, j] * (1 - u) + g[i + 1, j] * u) * (1 - v) + (g[i, j + 1] * (1 - u) + g[i + 1, j + 1] * u) * v


def ray(az, el):
    a, e = np.radians(az), np.radians(el); return np.stack([np.sin(a) * np.cos(e), np.sin(e), np.cos(a) * np.cos(e)], -1)
def angles(o): return np.degrees(np.arctan2(o[..., 0], o[..., 2])), np.degrees(np.arcsin(np.clip(o[..., 1], -1, 1)))


# ———— 身体：头发长下来要绕开的地方。胶囊 = 两头 + 半径；和 scene/hair.ts 的 BLOCKS 是同一套
BLOCKS = [((0, 1.44, -.075), (0, 1.575, -.022), .062), ((.145, 1.402, -.062), (.055, 1.452, -.056), .057), ((-.145, 1.402, -.062), (-.055, 1.452, -.056), .057),
          ((.07, 1.375, -.078), (.06, 1.12, -.066), .106), ((-.07, 1.375, -.078), (-.06, 1.12, -.066), .106)]
EARS = [(np.array([s * .094, 1.667, -.016]), np.array([.017, .036, .030])) for s in (-1, 1)]
def clear(p, gap, ears=True):
    for a, b, r in BLOCKS:
        a, b = np.array(a), np.array(b); u = np.clip((p - a) @ (b - a) / ((b - a) @ (b - a)), 0, 1); d = p - a - (b - a) * u; l = np.linalg.norm(d)
        if l < r + gap: p = a + (b - a) * u + d / max(l, 1e-9) * (r + gap)
    if ears:
        for c, r in EARS:
            q = (p - c) / (r + gap); l = np.linalg.norm(q)
            if l < 1: q = q * [1, .55, .55] + [np.sign(c[0]) * .02, 0, 0]; p = c + q / np.linalg.norm(q) * (r + gap)
    return p


class Mesh:
    """一堆束拼起来。p：横向位置（中间 0，边上 1）、遮蔽、束的编号、离发根多远。free：接下来加的束跟不跟骨头链走"""
    def __init__(s): s.X, s.N, s.T, s.P, s.A, s.F, s.n, s.free = [], [], [], [], [], [], 0, 0.
    def add(s, X, N, T, P, A):
        s.X.append(X); s.N.append(N); s.T.append(np.asarray(T) + s.n); s.P.append(P); s.A.append(A); s.F.append(np.full(len(X), s.free)); s.n += len(X); return s
    def all(s): return [np.concatenate(v) for v in (s.X, s.N, s.T, s.P, s.A, s.F)]


def normals(X, T):
    n = np.zeros_like(X); f = np.cross(X[T[:, 1]] - X[T[:, 0]], X[T[:, 2]] - X[T[:, 0]])
    for i in range(3): np.add.at(n, T[:, i], f)
    return nz(n)


def resample(P, n, ends=None):
    """沿线等距取 n 个点；ends > 1 时越往后越密"""
    P = np.asarray(P, float); s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]; u = np.linspace(0, 1, n) ** (1 / ends if ends else 1); return np.stack([ip(u * s[-1], s, P[:, k]) for k in range(3)], 1)
def spline(C, n=40):
    """过每个点的光滑曲线"""
    C = np.asarray(C, float); K = np.r_[[2 * C[0] - C[1]], C, [2 * C[-1] - C[-2]]]; out = []
    for i in range(len(C) - 1):
        a, b, c, d = K[i:i + 4]; t = np.linspace(0, 1, 9)[:-1, None]; out.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t ** 2 + (3 * b - a - 3 * c + d) * t ** 3))
    return resample(np.r_[np.concatenate(out), C[-1:]], n)


WP = ([0, .15, .45, .72, .9, 1], [.62, .95, 1, .74, .36, 0]); HP = ([0, .3, .7, 1], [.7, 1, .8, .25])
BLUNT = ([0, .15, .5, .9, 1], [.7, .95, 1, .98, .90]); LEAF = ([0, .2, .5, .8, 1], [.35, .8, 1, .6, 0])
def lock(m, P, w, h, out, n=8, wp=WP, hp=HP, z=.5, t0=0., t1=1., keep=.30, soft=None, roll=0., ao=(.30, .56, .62), line=.85, cup=None, ends=None):
    """一束：P 中心线；w、h 半宽、厚；out(X) 每个点该朝哪边是外面；soft(X) 明暗按哪个光滑的形状算。
    截面是中间鼓、两边薄的叶子，外面 5 个点、里面 1 个"""
    P = resample(P, n, ends); t = np.linspace(0, 1, n); U = nz(np.gradient(P, axis=0)); O = nz(out(P)); O = nz(O - (O * U).sum(1)[:, None] * U); S = np.cross(U, O)
    if roll: r = np.asarray(roll) * np.ones(n) if np.ndim(roll) == 0 else ip(t, np.linspace(0, 1, len(roll)), roll); O, S = O * np.cos(r)[:, None] + S * np.sin(r)[:, None], S * np.cos(r)[:, None] - O * np.sin(r)[:, None]
    W = w * ip(t, *wp); H = h * ip(t, *hp); point = W[-1] < 1e-6; m_ = n - 1 if point else n; W, H = W[:, None], H[:, None]
    c = (w * w / .11 / 2 if cup is None else cup) * (W / w) ** 2                      # 宽的束顺着头弯过去，边不翘
    ring = np.stack([P - S * W - O * c, P - S * W * .52 + O * (H * .74 - c * .27), P + O * H, P + S * W * .52 + O * (H * .74 - c * .27), P + S * W - O * c, P - O * (H * .30 + c * .5)], 1)
    X = ring[:m_].reshape(-1, 3); T = []
    for a in range(m_ - 1):
        for b in range(6): i, j, k, l = a * 6 + b, a * 6 + (b + 1) % 6, a * 6 + 6 + (b + 1) % 6, a * 6 + 6 + b; T += [(i, j, k), (i, k, l)]
    p = np.zeros((len(X), 4)); p[:, 0] = np.tile([1, .5, 0, .5, 1, 1], m_); p[:, 3] = np.repeat(t0 + (t1 - t0) * t[:m_], 6); p[:, 1] = np.repeat(ip(t[:m_], [0, .35, 1], ao), 6) - np.tile([.05, 0, .02, 0, .05, .25], m_); p[:, 2] = z
    a_ = np.repeat(line * ip(t[:m_], [0, .2, .7, 1], [.35, .9, 1, .55]), 6)
    if point: X = np.r_[X, P[-1:]]; q = len(X) - 1; e = (m_ - 1) * 6; T += [(e + b, e + (b + 1) % 6, q) for b in range(6)]; p = np.r_[p, [[0, ao[2], z, t1]]]; a_ = np.r_[a_, line * .35]
    else: e = (m_ - 1) * 6; T += [(e, e + 4, e + 5), (e, e + 1, e + 4), (e + 1, e + 3, e + 4), (e + 1, e + 2, e + 3)]
    T = np.array(T); N = normals(X, T); C = np.repeat(P[:m_], 6, 0); C = np.r_[C, P[-1:]] if point else C
    if (N * (X - C)).sum() < 0: T = T[:, ::-1]; N = -N
    G = nz(soft(X)) if soft else np.r_[np.repeat(O[:m_], 6, 0), O[-1:]] if point else np.repeat(O[:m_], 6, 0)
    m.add(X, nz(N * keep + G * (1 - keep)), T, p, a_); return m


def tube(m, C, r, seg=6, z=.1, p=(0, .6, .1, 0), closed=False, up=(0, 1, 0), line=.8, flat=1.):
    """一根管子：发圈、皮筋"""
    C = np.asarray(C, float); n = len(C); U = nz(np.gradient(C, axis=0)) if not closed else nz(np.roll(C, -1, 0) - np.roll(C, 1, 0)); O = nz(np.cross(U, np.asarray(up, float))); V = np.cross(U, O); a = np.arange(seg) * 2 * np.pi / seg; r = np.ones(n) * r
    X = (C[:, None] + (O[:, None] * np.cos(a)[None, :, None] + V[:, None] * np.sin(a)[None, :, None] * flat) * r[:, None, None]).reshape(-1, 3); T = []
    for i in range(n if closed else n - 1):
        for b in range(seg): j = (i + 1) % n; q = (i * seg + b, i * seg + (b + 1) % seg, j * seg + (b + 1) % seg, j * seg + b); T += [(q[0], q[1], q[2]), (q[0], q[2], q[3])]
    T = np.array(T); N = normals(X, T)
    if (N * (X - np.repeat(C, seg, 0))).sum() < 0: T = T[:, ::-1]; N = -N
    m.add(X, N, T, np.tile(np.array(p, float), (len(X), 1)), np.full(len(X), line)); return m


def ico(n):
    t = (1 + 5 ** .5) / 2; V = nz(np.array([(-1, t, 0), (1, t, 0), (-1, -t, 0), (1, -t, 0), (0, -1, t), (0, 1, t), (0, -1, -t), (0, 1, -t), (t, 0, -1), (t, 0, 1), (-t, 0, -1), (-t, 0, 1)], float))
    F = np.array([(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6), (7, 1, 8), (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1)])
    for _ in range(n):
        e = np.sort(np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]), 1); u, inv = np.unique(e, axis=0, return_inverse=True); inv = inv.ravel(); k = len(V) + inv.reshape(3, -1).T; V = np.r_[V, nz(V[u[:, 0]] + V[u[:, 1]])]
        F = np.concatenate([np.c_[F[:, 0], k[:, 0], k[:, 2]], np.c_[F[:, 1], k[:, 1], k[:, 0]], np.c_[F[:, 2], k[:, 2], k[:, 1]], k])
    return V, F
def ball(m, c, r, n=2, sq=(1, 1, 1), z=.3, w=.3, ao=.42, line=.8):
    D, F = ico(n); m.add(np.asarray(c) + D * r * np.array(sq), nz(D / np.array(sq)), F, np.tile([0, ao, z, w], (len(D), 1)), np.full(len(D), line)); return m


# ———— 打包：和 athlete.bin 第 3 版一样，头里多一项 links（骨头链）
def planes(a):   # 每一列存和上一行的差，高低字节分开放
    a = np.asarray(a); d = np.diff(a, axis=0, prepend=np.zeros((1, a.shape[1]), a.dtype)).astype(a.dtype); return b''.join(np.ascontiguousarray(d[:, k]).view('u1').reshape(len(d), -1)[:, b].tobytes() for k in range(a.shape[1]) for b in range(a.dtype.itemsize))
def fan(T):      # 三角形：先转到最小的点打头，再排好；存 第一个点和上一行的差、另两个点和第一个点的差
    T = np.asarray(T); k = T.argmin(1); r = np.arange(len(T)); T = np.stack([T[r, k], T[r, (k + 1) % 3], T[r, (k + 2) % 3]], 1); T = T[np.lexsort((T[:, 2], T[:, 1], T[:, 0]))]; d = np.stack([np.diff(T[:, 0], prepend=0), T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]], 1).astype('<u2'); return b''.join(np.ascontiguousarray(d[:, i]).view('u1').reshape(len(d), 2)[:, b].tobytes() for i in range(3) for b in range(2))


class Rope:
    """一条骨头链：at 从发根到发梢的点"""
    def __init__(s, at, radius=.02, speed=11., damp=.5, air=1.2): s.at = np.asarray(at, float); s.radius, s.speed, s.damp, s.air = radius, speed, damp, air; s.L = np.r_[0, np.cumsum(np.linalg.norm(np.diff(s.at, axis=0), axis=1))]
    def where(s, X):
        """每个点对着链子的第几节（带小数）、离链子多远"""
        best = np.full(len(X), 1e9); u = np.zeros(len(X)); n = len(s.at) - 1
        for i in range(n):
            a, b = s.at[i], s.at[i + 1]; k = (X - a) @ (b - a) / ((b - a) @ (b - a)); k = np.clip(k, 0, 1); d = np.linalg.norm(X - a - k[:, None] * (b - a), axis=1); j = d < best - 1e-6; best[j] = d[j]; u[j] = i + k[j]
        return u, best


def skin(X, ropes, share=None, free=None):
    """每个点跟哪几根骨头：0 = 头，后面依次是各条链子。free：0 的点只跟头"""
    count = 1 + sum(len(r.at) - 1 for r in ropes); W = np.zeros((len(X), count)); base = 1; k = np.ones((len(X), len(ropes))) / max(1, len(ropes)) if share is None else share
    for j, r in enumerate(ropes):
        n = len(r.at) - 1; u, _ = r.where(X); x = np.clip(u - .5, 0, n - 1); i = np.minimum(x.astype(int), max(0, n - 2)); f = x - i if n > 1 else x * 0; on = sm(u / .7) * (1 if free is None else free) * k[:, j]
        np.add.at(W, (np.arange(len(X)), base + i), (1 - f) * on)
        if n > 1: np.add.at(W, (np.arange(len(X)), base + i + 1), f * on)
        base += n
    W[:, 0] = 1 - W[:, 1:].sum(1); return W


def pack(path, skull, parts, ropes=(), shaved=0, share=None, keep=.34):
    """parts：名字 → Mesh"""
    bones = [dict(name='Head', parent=-1, at=skull.bone.round(5).tolist())]; links = []
    for j, r in enumerate(ropes):
        n = len(r.at) - 1; first = len(bones); bones += [dict(name=f'{"ab"[j]}{i}', parent=0 if not i else first + i - 1, at=r.at[i].round(5).tolist()) for i in range(n)]
        rad = [0 if i == 0 else round(min(r.radius, slack(r.at[i], r.at[i - 1])), 4) for i in range(n + 1)]; links.append(dict(bones=list(range(first, first + n)), end=r.at[-1].round(5).tolist(), radius=rad, speed=r.speed, damp=r.damp, air=r.air))
    done = {}
    for name, m in parts.items():
        X, N, T, P, A, F = m.all(); W = skin(X, ropes, share(X) if share else None, F) if ropes else np.ones((len(X), 1)); done[name] = [X, N, T, P, A, W]
    allx = np.concatenate([d[0] for d in done.values()]); lo = allx.min(0) - .001; size = float((allx.max(0) - lo).max() + .002); blob = b''; meta = []; info = {}
    for name, (X, N, T, P, A, W) in done.items():
        n = len(X); assert n < 65536; e = np.r_[T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]; g = csr_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), (n, n)); o = np.asarray(reverse_cuthill_mckee((g + g.T).tocsr(), True), int); m = np.empty(n, int); m[o] = np.arange(n)
        X, N, P, A, W, T = X[o], N[o], P[o], A[o], W[o], m[T]; small = lod(X, T, W, keep); j = np.argsort(-W, 1, kind='stable')[:, :4]; w = np.take_along_axis(W, j, 1); j = np.pad(j, ((0, 0), (0, 4 - j.shape[1]))); w = np.pad(w, ((0, 0), (0, 4 - w.shape[1])))
        w[w < .02] = 0; w /= w.sum(1, keepdims=True); b = np.floor(w * 255).astype(int); b[:, 0] += 255 - b.sum(1); j[b == 0] = 0
        q = np.round((X - lo) / size * 65535); a = np.round(np.clip(A, 0, 1) * 65535)
        d = b''.join(planes(c) for c in (np.c_[q, a].astype('<u2'), np.round(nz(N) * 127).astype('i1').astype('u1'), j.astype(np.uint8), b.astype(np.uint8), np.round(np.clip(P, 0, 1) * 255).astype(np.uint8))) + fan(T) + fan(small)
        meta.append(dict(name=name, at=len(blob), count=n, indices=int(T.size), lite=int(small.size))); blob += d; info[name] = (n, len(T), len(small))
    head = dict(version=3, bones=bones, moving=1, lo=[float(x) for x in lo], size=size, parts=meta)
    if links: head['links'] = links
    if shaved: head['shaved'] = shaved
    h = json.dumps(head, separators=(',', ':')).encode(); h += b' ' * (-len(h) % 4); z = gzip.compress(b'BADI' + struct.pack('<I', len(h)) + h + blob, 9, mtime=0); open(path, 'wb').write(z); return len(z), info


def slack(p, q):
    """静止时离身体最近还有多远：碰撞按这个算，站着不动时不会被自己的身体顶开"""
    best = 9.
    for x in (p, (np.asarray(p) + q) / 2):
        for a, b, r in [*BLOCKS, ((0, 1.712, -.022), (0, 1.70, .01), .088)]:
            a, b = np.array(a), np.array(b); u = np.clip((x - a) @ (b - a) / ((b - a) @ (b - a)), 0, 1); best = min(best, float(np.linalg.norm(x - a - (b - a) * u)) - r)
    return best
