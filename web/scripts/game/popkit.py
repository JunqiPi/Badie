"""潮玩人物的工具：用“体积”捏形状（点到表面的距离），再取出表面。

为什么这样做：平涂的明暗只有亮、暗两档，法线歪一点就是一块脏影子。体积的法线是算出来的，处处光滑；
几块东西挨在一起，缝也自然干净。坐标（米）和 athlete.bin 一样：x = 自己的左边，y 上，z 朝前。"""
import gzip, json, os, struct, subprocess
import numpy as np
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import reverse_cuthill_mckee
from scipy.spatial import cKDTree
from hairlib import fan, nz, planes, sm
from lod import lod

ln = lambda v: np.linalg.norm(v, axis=-1)
V = lambda *a: np.array(a, float)


# ———— 形状：都是 P(N×3) → 距离，里面是负的
def ell(c, r):
    c, r = np.asarray(c, float), np.asarray(r, float)
    def f(P): q = (P - c) / r; a = ln(q); b = ln(q / r); return np.where(b > 1e-9, a * (a - 1) / np.maximum(b, 1e-9), -r.min())
    return f
def supe(c, r, n):
    """方一点的椭球：n = 2 是椭球，越大越方"""
    c, r = np.asarray(c, float), np.asarray(r, float); n = np.asarray(n, float) * np.ones(3)
    def f(P): q = np.abs((P - c) / r) + 1e-9; a = (q ** n).sum(-1) ** (1 / n.mean()); return (a - 1) * r.min()
    return f
def cone(a, b, ra, rb):
    """两头粗细不同的胶囊"""
    a, b = np.asarray(a, float), np.asarray(b, float); d = b - a; L = d @ d
    def f(P): t = np.clip((P - a) @ d / L, 0, 1); return ln(P - a - t[:, None] * d) - (ra + (rb - ra) * t)
    return f
def smin(a, b, k):
    h = np.clip(.5 + .5 * (b - a) / k, 0, 1); return b + (a - b) * h - k * h * (1 - h)
def smax(a, b, k): return -smin(-a, -b, k)
def join(*fs, k=0.):
    def f(P):
        d = fs[0](P)
        for g in fs[1:]: d = smin(d, g(P), k) if k else np.minimum(d, g(P))
        return d
    return f
def cut(a, b, k=.004):
    """a 里挖掉 b"""
    return lambda P: smax(a(P), -b(P), k)
def half(p, n):
    """平面：n 那一侧留着"""
    p, n = np.asarray(p, float), nz(np.asarray(n, float)); return lambda P: -((P - p) @ n)
def keep(a, *hs, k=.004):
    def f(P):
        d = a(P)
        for h in hs: d = smax(d, h(P), k)
        return d
    return f
def curve(C, n):
    """过每个点的光滑曲线。C 每行可以多带几个数（粗细），一起插"""
    C = np.asarray(C, float); K = np.r_[[2 * C[0] - C[1]], C, [2 * C[-1] - C[-2]]]; out = []
    for i in range(len(C) - 1):
        a, b, c, d = K[i:i + 4]; t = np.linspace(0, 1, 13)[:-1, None]; out.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t ** 2 + (3 * b - a - 3 * c + d) * t ** 3))
    Q = np.r_[np.concatenate(out), C[-1:]]; s = np.r_[0, np.cumsum(ln(np.diff(Q[:, :3], axis=0)))]; u = np.linspace(0, s[-1], n)
    return np.stack([np.interp(u, s, Q[:, j]) for j in range(Q.shape[1])], 1)
def sweep(C, n=28, flat=None, k=0.):
    """顺着曲线扫一条，C 每行 x y z 粗细。flat = (方向, 倍数)：那个方向压扁"""
    Q = curve(C, n); A, R = Q[:, :3], np.maximum(Q[:, 3], .0015)
    F = np.eye(3)
    if flat is not None: u = nz(np.asarray(flat[0], float)); F = np.eye(3) + (1 / flat[1] - 1) * np.outer(u, u)
    B = A @ F
    def f(P):
        P = P @ F; best = None
        for i in range(n - 1):
            d = B[i + 1] - B[i]; L = d @ d + 1e-12; t = np.clip((P - B[i]) @ d / L, 0, 1); e = ln(P - B[i] - t[:, None] * d) - (R[i] + (R[i + 1] - R[i]) * t)
            best = e if best is None else (smin(best, e, k) if k else np.minimum(best, e))
        return best
    f.line = Q; return f
def lathe(o, axis, prof, squash=1., k=.010):
    """绕一根轴转出来的：prof = [(离 o 多远, 半径)…]。squash：前后方向（z）压扁"""
    o, u = np.asarray(o, float), nz(np.asarray(axis, float)); y, r = np.array(prof, float).T
    def f(P):
        q = P - o; t = q @ u; w = q - t[:, None] * u; w = w * V(1, 1, 1 / squash); return smax(ln(w) - np.interp(t, y, r), np.maximum(y[0] - t, t - y[-1]), k)
    return f


# ———— 取出表面：每个跨过表面的格子放一个点（surface nets），再把点推到真正的表面上
def grad(f, P, e=4e-4):
    g = np.stack([f(P + d) - f(P - d) for d in np.eye(3) * e], -1) / (2 * e); return g
def nets(f, lo, hi, h, relax=3):
    lo, hi = np.asarray(lo, float), np.asarray(hi, float); n = np.ceil((hi - lo) / h).astype(int) + 1; ax = [lo[i] + h * np.arange(n[i]) for i in range(3)]
    # 先每 4 格看一眼，离表面远的整块跳过
    b = 4; cs = [np.arange(0, n[i], b) for i in range(3)]; C = np.stack(np.meshgrid(*[lo[i] + h * (cs[i] + (b - 1) / 2) for i in range(3)], indexing='ij'), -1); D = f(C.reshape(-1, 3)).reshape(C.shape[:3]); up = np.ix_(*[np.arange(n[i]) // b for i in range(3)]); F = D[up]; at = np.argwhere((np.abs(D) < h * b * 1.5)[up])
    G = lo + at * h; F[tuple(at.T)] = np.concatenate([f(G[i:i + 200000]) for i in range(0, len(G), 200000)]); S = F < 0
    cor = [(i, j, k) for i in (0, 1) for j in (0, 1) for k in (0, 1)]; sl = lambda c: tuple(slice(c[a], n[a] - 1 + c[a]) for a in range(3)); s8 = np.stack([S[sl(c)] for c in cor]); mix = s8.any(0) & ~s8.all(0)
    idx = -np.ones(mix.shape, int); at = np.argwhere(mix); idx[mix] = np.arange(len(at)); acc = np.zeros((len(at), 3)); cnt = np.zeros(len(at)); f8 = np.stack([F[sl(c)][mix] for c in cor])
    for a in range(8):
        for b in range(a + 1, 8):
            ca, cb = np.array(cor[a]), np.array(cor[b])
            if abs(ca - cb).sum() != 1: continue
            u, v = f8[a], f8[b]; m = (u < 0) != (v < 0); t = np.where(m, u / np.where(m, u - v, 1), 0); acc += np.where(m[:, None], ca + (cb - ca) * t[:, None], 0); cnt += m
    X = lo + (at + acc / cnt[:, None]) * h; T = []
    for a in range(3):
        b, c = (a + 1) % 3, (a + 2) % 3; s0 = [slice(None)] * 3; s1 = [slice(None)] * 3; s0[a] = slice(0, -1); s1[a] = slice(1, None); e = np.argwhere(S[tuple(s0)] != S[tuple(s1)]); e = e[(e[:, b] > 0) & (e[:, c] > 0) & (e[:, b] < n[b] - 1) & (e[:, c] < n[c] - 1)]
        inside = S[e[:, 0], e[:, 1], e[:, 2]]; q = []
        for db, dc in ((0, 0), (1, 0), (1, 1), (0, 1)): g = e.copy(); g[:, b] -= db; g[:, c] -= dc; q.append(idx[g[:, 0], g[:, 1], g[:, 2]])
        q = np.stack(q, 1); q[~inside] = q[~inside][:, ::-1]; T.append(q)
    Q = np.concatenate(T); assert (Q >= 0).all(), '形状碰到格子的边了'
    e = np.unique(np.sort(np.concatenate([Q[:, [0, 1]], Q[:, [1, 2]], Q[:, [2, 3]], Q[:, [3, 0]]]), 1), axis=0); m = len(X); A = csr_matrix((np.ones(2 * len(e)), (np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]])), (m, m)); A = A.multiply(1 / np.maximum(A.sum(1), 1)).tocsr()
    def onto(X, times):
        for _ in range(times): g = grad(f, X); d = f(X); X = X - np.clip(d / np.maximum((g * g).sum(1), .05), -h * .6, h * .6)[:, None] * g
        return X
    X = onto(X, 3)
    for _ in range(relax): N = nz(grad(f, X)); d = A @ X - X; d -= (d * N).sum(1)[:, None] * N; X = onto(X + .6 * d, 1)
    X = onto(X, 2); N = nz(grad(f, X, h * .22))
    # 每个四边形沿短的那条对角线剪开
    s = ln(X[Q[:, 0]] - X[Q[:, 2]]) <= ln(X[Q[:, 1]] - X[Q[:, 3]]); T = np.concatenate([Q[s][:, [0, 1, 2]], Q[s][:, [0, 2, 3]], Q[~s][:, [0, 1, 3]], Q[~s][:, [1, 2, 3]]])
    c = np.cross(X[T[:, 1]] - X[T[:, 0]], X[T[:, 2]] - X[T[:, 0]])
    if (c * (N[T].sum(1))).sum() < 0: T = T[:, ::-1]
    return X, N, T


# ———— 省三角形：先用很细的格子取，再让 Blender 把平的地方并掉，边角留着。所有零件一次送进去
BLENDER = os.environ.get('BLENDER', 'C:/Program Files/Blender Foundation/Blender 5.2/blender.exe')
def fewer(meshes, goals, folder):
    """meshes：名字 → (X, T)；goals：名字 → 留多少个三角形"""
    a, b = f'{folder}/pop_in.npz', f'{folder}/pop_out.npz'; np.savez(a, names=list(meshes), goals=[goals[k] for k in meshes], **{f'X{i}': m[0] for i, m in enumerate(meshes.values())}, **{f'T{i}': m[1] for i, m in enumerate(meshes.values())})
    code = f"""
import bpy, numpy as np
z = np.load({a!r}); out = {{}}
for i, goal in enumerate(z['goals']):
    X, T = z[f'X{{i}}'], z[f'T{{i}}']; me = bpy.data.meshes.new('m'); n = len(T); me.vertices.add(len(X)); me.vertices.foreach_set('co', X.astype(np.float32).ravel()); me.loops.add(n * 3); me.loops.foreach_set('vertex_index', T.astype(np.int32).ravel()); me.polygons.add(n); me.polygons.foreach_set('loop_start', np.arange(0, n * 3, 3, dtype=np.int32)); me.polygons.foreach_set('loop_total', np.full(n, 3, np.int32)); me.update(calc_edges=True); ob = bpy.data.objects.new('m', me); bpy.context.collection.objects.link(ob)
    m = ob.modifiers.new('d', 'DECIMATE'); m.ratio = min(1, float(goal) / len(T)); m.use_collapse_triangulate = True; e = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
    v = np.empty(len(e.vertices) * 3, np.float32); e.vertices.foreach_get('co', v); e.calc_loop_triangles(); t = np.empty(len(e.loop_triangles) * 3, np.int32); e.loop_triangles.foreach_get('vertices', t); out[f'X{{i}}'] = v.reshape(-1, 3); out[f'T{{i}}'] = t.reshape(-1, 3); bpy.data.objects.remove(ob)
np.savez({b!r}, **out)
"""
    r = subprocess.run([BLENDER, '-b', '--factory-startup', '--python-exit-code', '1', '--python-expr', code], capture_output=True, text=True, errors='replace'); assert r.returncode == 0, r.stdout[-1500:] + r.stderr[-1500:]
    z = np.load(b); return {k: (z[f'X{i}'].astype(float), z[f'T{i}'].astype(int)) for i, k in enumerate(meshes)}
def settle(f, X, T, h=.0012):
    """并完以后把点放回真正的表面，法线照表面算"""
    for _ in range(3): g = grad(f, X); X = X - np.clip(f(X) / np.maximum((g * g).sum(1), .05), -.003, .003)[:, None] * g
    N = nz(grad(f, X, h)); c = np.cross(X[T[:, 1]] - X[T[:, 0]], X[T[:, 2]] - X[T[:, 0]]); T = T[ln(c) > 1e-10]
    return X, N, T


# ———— 法线：匀一匀，再照细网格反推粗网格每个点该写多少
def even(T, A, k):
    e = np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]); e = np.concatenate([e, e[:, ::-1]]); G = csr_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), (len(A), len(A))); G = G.multiply(1 / np.maximum(np.asarray(G.sum(1)), 1)).tocsr()
    for _ in range(k): A = A * .5 + (G @ A) * .5
    return A
def fitted(rough, X, T, k=.12):
    """三角形大了，点上的法线插值出来和真的面对不上，明暗交界就一折一折。每个三角形里取几点算真法线，反过来解点上该写多少"""
    B = np.array([[4, 1, 1], [1, 4, 1], [1, 1, 4], [2, 2, 2], [3, 3, 0], [0, 3, 3], [3, 0, 3]], float) / 6; c = np.cross(X[T[:, 1]] - X[T[:, 0]], X[T[:, 2]] - X[T[:, 0]]); w = np.sqrt(np.repeat(ln(c) / 2 + 1e-9, len(B))); w /= w.mean(); P = np.einsum('ij,tjk->tik', B, X[T]).reshape(-1, 3); tree = cKDTree(rough[0])
    def look(P): d, i = tree.query(P, 5); return nz((rough[1][i] / (d + 5e-4)[..., None]).sum(1))
    M = look(P); N = look(X); n = len(X); r = np.arange(len(P))
    A_ = csr_matrix(((np.tile(B, (len(T), 1)) * w[:, None]).ravel(), (np.repeat(r, 3), np.repeat(T, len(B), 0).ravel())), (len(P), n)); from scipy.sparse.linalg import splu
    d = np.asarray(A_.multiply(A_).sum(0)).ravel(); from scipy.sparse import diags; D = diags(d * k + 1e-6); return nz(splu((A_.T @ A_ + D).tocsc()).solve(A_.T @ (M * w[:, None]) + D @ N))


# ———— 打包：和 athlete.bin 第 3 版一样
def weights4(W):
    if W.shape[1] < 4: W = np.pad(W, ((0, 0), (0, 4 - W.shape[1])))
    j = np.argsort(-W, 1, kind='stable')[:, :4]; w = np.take_along_axis(W, j, 1); w[w < .02] = 0; w /= w.sum(1, keepdims=True); b = np.floor(w * 255).astype(int); b[:, 0] += 255 - b.sum(1); j[b == 0] = 0; return j.astype(np.uint8), b.astype(np.uint8)
def pack(path, head, parts, lite=.34):
    """parts：名字 → (X, N, T, P 四个 0…1 的数, A 描边粗细, W 权重)"""
    allx = np.concatenate([p[0] for p in parts.values()]); lo = allx.min(0) - .001; size = float((allx.max(0) - lo).max() + .002); blob = b''; meta = []; info = {}
    for name, (X, N, T, P, A, W) in parts.items():
        n = len(X); assert n < 65536; e = np.r_[T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]; g = csr_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), (n, n)); o = np.asarray(reverse_cuthill_mckee((g + g.T).tocsr(), True), int); m = np.empty(n, int); m[o] = np.arange(n)
        X, N, P, A, W, T = X[o], N[o], P[o], A[o], W[o], m[T]; small = lod(X, T, W, lite) if lite else T[:0]; j, b = weights4(W); q = np.round((X - lo) / size * 65535); a = np.round(np.clip(A, 0, 1) * 65535)
        d = b''.join(planes(c) for c in (np.c_[q, a].astype('<u2'), np.round(nz(N) * 127).astype('i1').astype('u1'), j, b, np.round(np.clip(P, 0, 1) * 255).astype(np.uint8))) + fan(T) + fan(small)
        meta.append(dict(name=name, at=len(blob), count=n, indices=int(T.size), lite=int(small.size))); blob += d; info[name] = (n, len(T), len(small))
    head = dict(head, version=3, lo=[float(x) for x in lo], size=size, parts=meta); h = json.dumps(head, separators=(',', ':')).encode(); h += b' ' * (-len(h) % 4)
    z = gzip.compress(b'BADI' + struct.pack('<I', len(h)) + h + blob, 9, mtime=0); open(path, 'wb').write(z); return len(z) // 1024, info


def unplanes(b, rows, cols, wide):
    a = np.frombuffer(b, np.uint8).reshape(cols, wide, rows).astype(np.uint16); a = a[:, 0] if wide == 1 else a[:, 0] | (a[:, 1] << 8); return np.cumsum(a, 1, dtype=np.uint8 if wide == 1 else np.uint16).T
def load(path):
    """读回第 3 版的文件：头、名字 → (X, N, T, 权重 N×骨头数)"""
    raw = gzip.decompress(open(path, 'rb').read()); n = struct.unpack('<I', raw[4:8])[0]; h = json.loads(raw[8:8 + n]); b = raw[8 + n:]; out = {}
    for p in h['parts']:
        at, c, t = p['at'], p['count'], p['indices'] // 3
        def take(cols, wide):
            nonlocal at; k = c * cols * wide; v = unplanes(b[at:at + k], c, cols, wide); at += k; return v
        X = take(4, 2)[:, :3] / 65535 * h['size'] + np.array(h['lo']); N = nz(take(3, 1).astype(np.int8).astype(float)); j = take(4, 1); w = take(4, 1); take(4, 1)
        d = np.frombuffer(b[at:at + t * 6], np.uint8).reshape(3, 2, t).astype(int); d = d[:, 0] | (d[:, 1] << 8); T0 = np.cumsum(d[0]) & 65535; T = np.stack([T0, T0 + d[1], T0 + d[2]], 1)
        W = np.zeros((c, len(h['bones']))); np.add.at(W, (np.arange(c)[:, None], j), w / 255.); out[p['name']] = (X, N, T, W)
    return h, out
