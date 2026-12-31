"""头发的大形：几片宽刃（Blade）融成一整个雕塑（Mass），再取表面。

原来一根一根锁各是一片曲面、叠在头皮壳上：每根各勾各的边，接缝处的墨线就断断续续，暗部也碎成一块一块。
现在一个 Mass 只有一个外皮：外轮廓一圈墨，里面的发缝另外做一条两头尖的细带子（seam），粗细自己定。
法线照“磨圆了的大形”算，明暗交界就是顺着发束走的一条整线。"""
import hashlib, os
import numpy as np
from scipy.interpolate import CubicSpline
from scipy.sparse import csr_matrix
from scipy.spatial import cKDTree
from pop import *

SEG = 34
SHORT = .075   # 比这还短的发缝不画：孤零零一截，看着像脏点（米）
class Blade:
    """一片刃：沿一条线走，宽 wide、厚 thick（半径，厘米），中间最胖，末尾收尖。
    fat 走到几成最胖；root 根上几成宽；end 末尾留几成宽（0 是尖的）；sharp 收尖的快慢（大＝尖得晚、像铲子，小＝匕首）；
    p 截面的方圆（2 椭圆，3 是扁平带倒角）；wrap 横截面顺着头弯多少；dip 从几成开始是挑染；seam 要不要勾发缝；bend 截面往一边歪（棱偏左偏右）"""
    def __init__(s, pts, wide, thick=None, fat=.40, root=.45, end=0., sharp=2.0, p=2.5, roll=0., wrap=None, out=None, chain=None, dip=None, seam=1., on_=None, eye=None, vee=.10):
        s.vee = vee
        s.pts = [q if isinstance(q, np.ndarray) else on_(*q) for q in pts]; s.w, s.h = wide / 100, (thick if thick is not None else wide * .55) / 100; s.p, s.chain, s.dip, s.seam = p, chain, dip, seam
        s.args = (np.round(np.array(s.pts), 5).tolist(), wide, thick, fat, root, end, sharp, p, roll, wrap, None if out is None else list(map(float, out)), None if eye is None else list(map(float, eye)), seam); n = SEG + 1
        s.C = C = curve(np.array(s.pts, float), n); t = np.linspace(0, 1, n); s.wrap = (1.7 if out is None and eye is None else 0.) if wrap is None else wrap
        a, b = np.clip(t / fat, 0, 1), np.clip((t - fat) / (1 - fat), 0, 1); up = root + (1 - root) * np.sin(a * np.pi / 2)
        down = end + (1 - end) * (1 - b ** sharp); cap_ = np.sqrt(np.clip(1 - np.clip((t - .90) / .10, 0, 1) ** 2, 0, 1)) if end else 1.
        s.rw = np.maximum(np.where(t < fat, up, down) * cap_, .02); s.rh = np.maximum(np.where(t < fat, .55 + .45 * np.sin(a * np.pi / 2), 1 - (1 - end * .85) * b ** (sharp * 1.5)) * cap_, .05)
        s.D = D = nz(np.gradient(C, axis=0)); O = C - (HC - V(0, .03, 0) if eye is None else eye) if out is None else np.tile(np.asarray(out, float), (n, 1)); N = nz(O - (O * D).sum(1)[:, None] * D); S = np.cross(D, N)
        c, k = np.cos(np.radians(roll)), np.sin(np.radians(roll)); s.N, s.S = N * c + S * k, S * c - N * k; s.mid = C.mean(0); s.far = ln(C - s.mid).max() + max(s.w, s.h)
    def at(s, P):
        """每个点：走到几成、横着偏几成半宽、到面的距离"""
        d2 = np.full(len(P), 1e9); I = np.zeros(len(P), int); F = np.zeros(len(P))
        near_ = cKDTree(s.C).query(P)[1]   # 先找最近的一节，再看它两边那两段
        for o in (0, -1): j = np.clip(near_ + o, 0, SEG - 1); a_ = s.C[j]; d = s.C[j + 1] - a_; t = np.clip(((P - a_) * d).sum(1) / ((d * d).sum(1) + 1e-12), 0, 1); q = P - a_ - t[:, None] * d; e = (q * q).sum(1); m = e < d2; d2[m] = e[m]; I[m] = j[m]; F[m] = t[m]
        mix = lambda A: A[I] * (1 - F)[:, None] + A[I + 1] * F[:, None]; q = P - mix(s.C); N, S = mix(s.N), mix(s.S); x, y0 = (q * S).sum(1), (q * N).sum(1); z = np.sqrt(np.maximum((q * q).sum(1) - x * x - y0 * y0, 0)); y = y0 + s.wrap * x * x
        w = s.w * (s.rw[I] * (1 - F) + s.rw[I + 1] * F); h = s.h * (s.rh[I] * (1 - F) + s.rh[I + 1] * F); p = s.p; a, b, c = np.abs(x) / w + 1e-9, np.abs(y) / h + 1e-9, z / np.minimum(w, h) + 1e-9; g = (a ** p + b ** p + c ** p) ** (1 / p)
        k = g ** (1 - p); G = np.sqrt((k * a ** (p - 1) / w) ** 2 + (k * b ** (p - 1) / h) ** 2 + (k * c ** (p - 1) / np.minimum(w, h)) ** 2); d = np.maximum((g - 1) / np.maximum(G, 1e-6), -np.minimum(w, h)); return (I + F) / SEG, x / w, d
    def __call__(s, P):
        out = ln(P - s.mid) - s.far; m = out < .05
        for i in range(0, m.sum(), 40000): j = np.flatnonzero(m)[i:i + 40000]; out[j] = s.at(P[j])[2]
        return out


class Mass:
    """几片刃（和头皮层 cap）融成一整块。k 融得多开（米）；big 法线照多圆的大形算、占几成；goal 留多少三角形；line 外轮廓的墨；gap 发缝半宽（毫米）；cuts 挖掉的形状；lines 另外指定几条发缝；dry 夹缝深处不勾墨（尖刺的根挤在一起，墨线会从谷底冒出碎点）"""
    chains = True
    def __init__(s, blades, cap=None, k=.007, goal=3000, part='hair', h=.0058, line=1., gap=2.4, big=.045, mix=.55, cuts=(), more=(), soft=26, lines=(), dry=False):
        s.blades, s.cap, s.k, s.goal, s.part, s.h, s.line, s.gap, s.big, s.mix, s.cuts, s.more = blades, cap, k, goal, part, h, line, gap / 1000, big, mix, cuts, more; s.chain = s.tip = None; s.soft = soft; s.lines = lines; s.dry = dry
        s.key = hashlib.md5(repr(([b.args for b in blades], cap and cap.key, k, goal, h, gap, big, mix, soft, [getattr(c, 'key', None) or (np.round(c.c, 4).tolist(), np.round(c.r, 4).tolist()) for c in (*cuts, *more)], 'm6', *([np.round(np.concatenate(lines), 4).tolist()] if len(lines) else []))).encode()).hexdigest()[:12]
    def mixed(s, P, k):
        d = None if s.cap is None else s.cap(P)
        for b in (*s.blades, *s.more): e = b(P); d = e if d is None else smin(d, e, k)
        for c in s.cuts: d = smax(d, -c(P), .003)
        return d
    def __call__(s, P): return s.mixed(P, s.k)
    def box(s):
        X = np.concatenate([b.C for b in s.blades] + [q.c[None] for q in s.more]); m = max([max(b.w, b.h) for b in s.blades] + [.02]) + .03; lo, hi = X.min(0) - m, X.max(0) + m
        for q in s.more: lo, hi = np.minimum(lo, q.c - q.r.max() - .03), np.maximum(hi, q.c + q.r.max() + .03)
        if s.cap is not None: lo, hi = np.minimum(lo, HC - V(.26, .27, .25)), np.maximum(hi, HC + V(.26, .29, .26))
        return lo, hi
    def fine(s, h): lo, hi = s.box(); X, N, T = nets(s, lo, hi, h); ok = (skull(X)[T] > -.008).any(1); T = T[ok]; u, T = np.unique(T, return_inverse=True); return X[u], N[u], T.reshape(-1, 3)
    def normals(s, X):
        """近的一层（发束自己的鼓）掺上大形的一层：发缝里不脏，明暗交界是整线"""
        N = nz(grad(s, X, .0035)); f = lambda P: s.mixed(P, s.big); B = nz(grad(f, X, .006)); return nz(N * (1 - s.mix) + B * s.mix)
    def seams(s, X, N, T):
        """发缝：相邻两片刃在表面上相遇的那条线 → 一条贴着面的细带子，两头尖。lines 是另外指定的几条（扎起来的头发：刃都不勾，只画顺着梳的那几条，不交叉）"""
        own = [q for q in (ribbon(s, onto(s, l), s.gap * min(1., .35 + ln(np.diff(l, axis=0)).sum() / .16)) for l in s.lines) if q is not None]
        B_ = [*s.blades, *s.more]
        if s.gap <= 0 or len(B_) < 2: return own
        F = np.stack([b(X) for b in B_]); i = F.argmin(0); e = np.unique(np.sort(np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]), 1), axis=0); a, b = i[e[:, 0]], i[e[:, 1]]; m = (a != b); e, a, b = e[m], a[m], b[m]; r = np.arange(len(X)); near_ = F.min(0) < .012; out = []
        for p in range(len(B_)):
            for q in range(p + 1, len(B_)):
                if not (getattr(B_[p], 'seam', 1) and getattr(B_[q], 'seam', 1)): continue
                j = ((a == p) & (b == q) | (a == q) & (b == p)) & near_[e].all(1)
                if j.sum() < 12: continue
                u, v = e[j].T; g = F[p] - F[q]; t = (g[u] / (g[u] - g[v] + 1e-12))[:, None]; M = X[u] * (1 - t) + X[v] * t
                # 相连的点归成一条一条
                from scipy.sparse.csgraph import connected_components, dijkstra
                k = cKDTree(M).query_pairs(s.h * 2.2, output_type='ndarray')
                if not len(k): continue
                G = csr_matrix((ln(M[k[:, 0]] - M[k[:, 1]]) + 1e-6, (k[:, 0], k[:, 1])), (len(M), len(M))); G = G + G.T; left = np.ones(len(M), bool)
                # 一条一条描：最长的先走，描过的附近擦掉再找下一条。马尾上的发缝绕一整圈，正面背面要分开描，不能平均到头发肚子里
                for _ in range(40):
                    w = np.flatnonzero(left)
                    if len(w) < 10: break
                    H = G[w][:, w]; _, lab = connected_components(H, False); w_ = np.flatnonzero(lab == np.argmax(np.bincount(lab))); w, H = w[w_], H[w_][:, w_]
                    if len(w) < 10: break
                    d = dijkstra(H, indices=0); d = dijkstra(H, indices=int(np.argmax(d))); d, pre = dijkstra(H, indices=int(np.argmax(d)), return_predecessors=True); z_ = int(np.argmax(d)); long_ = d[z_]; way = [z_]
                    while pre[way[-1]] >= 0: way.append(pre[way[-1]])
                    way = M[w[way[::-1]]]; left[w[cKDTree(way).query(M[w])[0] < .014]] = False
                    if long_ < SHORT: continue
                    L = np.r_[0, np.cumsum(ln(np.diff(way, axis=0)))]; n = int(np.clip(long_ / .014, 6, 30)); q_ = np.stack([np.interp(np.linspace(0, L[-1], n), L, way[:, a]) for a in range(3)], 1); r2 = ((q_[:, None] - M[w][None]) ** 2).sum(2); g_ = np.exp(-r2 / .008 ** 2) + 1e-9; Q = (g_[:, :, None] * M[w][None]).sum(1) / g_.sum(1)[:, None]
                    out.append(ribbon(s, Q, s.gap * min(1., .35 + long_ / .16)))
        return own + [r for r in out if r is not None]
def flowing(line):
    """一圈点：两头的尖角留着，中间的点顺着连"""
    Q = np.array([p[:2] for p in line], float); n = len(Q); a, b = nz(np.roll(Q, 1, 0) - Q), nz(np.roll(Q, -1, 0) - Q); k = np.flatnonzero((a * b).sum(1) > .3); o = []
    for i, j in zip(k, np.roll(k, -1)):
        q = Q[np.arange(i, j + 1 if j > i else j + n + 1) % n]; t = np.r_[0, np.cumsum(np.hypot(*np.diff(q, axis=0).T))]; m = max(2, int(t[-1] / 1.3)); f = CubicSpline(t, q) if len(q) > 2 else (lambda u: q[0] + (q[1] - q[0]) * (u / t[-1])[:, None]); o += [tuple(v) for v in f(np.linspace(0, t[-1], m, endpoint=False))]
    return o
class Stain:
    """挑染、闪电：照外形平着投到一整块头发 on 的表面上，只换颜色，不鼓包、不勾边。
    line：外形，一圈 (x, y)，厘米，头心是原点；第三个数是到下一个点的边往外鼓几厘米。side：从哪边投，1 正面、-1 背面、(x, y, z) 别的方向（x 还是朝自己左边量）"""
    chain = tip = dip = None; line = 0.
    def __init__(s, on, line, side=1, part='tip', step=1.3, lift=.0026, flow=False):
        if flow: line = flowing(line)   # 尖角之间连成顺的弧
        s.on, s.part, s.lift, s.step = on, part, lift, step; s.d = nz(V(0, 0, side) if np.isscalar(side) else np.asarray(side, float)); s.a = nz(np.cross(V(0, 1, 0), s.d)); s.b = np.cross(s.d, s.a); e = []; n = len(line)
        if s.a[0] < 0: s.a = -s.a
        for i, p in enumerate(line):
            a, b = np.array(p[:2], float), np.array(line[(i + 1) % n][:2], float); d = b - a; k = max(1, int(np.ceil(np.hypot(*d) / step))); t = np.arange(k)[:, None] / k; e.append(a + d * t + V(-d[1], d[0]) / (np.hypot(*d) + 1e-9) * (p[2] if len(p) > 2 else 0.) * 4 * t * (1 - t))
        s.E = np.concatenate(e)
    def __call__(s, P): return np.full(len(P), 1.)
    def mesh(s):
        from scipy.spatial import Delaunay
        flat = poly(s.E); lo, hi = s.E.min(0), s.E.max(0); g = np.stack(np.meshgrid(np.arange(lo[0], hi[0], s.step), np.arange(lo[1], hi[1], s.step), indexing='ij'), -1).reshape(-1, 2); Q = np.concatenate([s.E, g[flat(g) < -s.step * .45]]); T = Delaunay(Q).simplices; T = T[flat(Q[T].mean(1)) < -.01]
        o = HC + (s.a[None] * Q[:, :1] + s.b[None] * Q[:, 1:]) / 100; u = np.arange(.42, -.16, -.006); F = np.stack([s.on(o + s.d * t) for t in u]); hit = (F < 0).any(0); i = np.maximum((F < 0).argmax(0), 1); a, b = u[i], u[i - 1]
        for _ in range(12): m = (a + b) / 2; q = s.on(o + s.d * m[:, None]) < 0; a, b = np.where(q, m, a), np.where(q, b, m)
        X = o + s.d * a[:, None]; e = np.stack([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]], 1); T = T[hit[T].all(1) & (np.abs(a[e[..., 0]] - a[e[..., 1]]).max(1) < .05)]; N = nz(s.on.normals(X)); N = np.where((N @ s.d)[:, None] < .05, nz(N + s.d * .3), N); X = X + N * s.lift
        c = np.cross(X[T[:, 1]] - X[T[:, 0]], X[T[:, 2]] - X[T[:, 0]]); T = np.where((c @ s.d > 0)[:, None], T, T[:, ::-1]); return X, N, T, np.zeros(len(X)), np.zeros(len(X))

def onto(f, Q):
    """从头心往外看，把一条线放到表面上"""
    U = nz(Q - HC); r = ln(Q - HC) + .03
    for _ in range(30): r = r - np.clip(f(HC + U * r[:, None]) * .7, -.01, .01)
    return HC + U * r[:, None]
def ribbon(f, Q, w):
    """一条贴着面的带子：Q 是中线，w 半宽，两头收尖"""
    for _ in range(3): g = grad(f, Q); Q = Q - np.clip(f(Q) / np.maximum((g * g).sum(1), .05), -.004, .004)[:, None] * g
    n = len(Q); Q[1:-1] = Q[1:-1] * .5 + (Q[2:] + Q[:-2]) * .25; N = nz(grad(f, Q, .006)); D = nz(np.gradient(Q, axis=0)); S = np.cross(D, N); t = np.linspace(0, 1, n); r = w * np.sin(np.pi * np.clip(t * .92 + .04, 0, 1)) ** .7; C = Q + N * .0022
    X = np.concatenate([C - S * r[:, None], C + S * r[:, None]]); i = np.arange(n - 1); T = np.concatenate([np.stack([i, i + 1, i + n], 1), np.stack([i + 1, i + n + 1, i + n], 1)]); c = np.cross(X[T[:, 1]] - X[T[:, 0]], X[T[:, 2]] - X[T[:, 0]]); T = T if (c * np.tile(N, (2, 1))[T[:, 0]]).sum() > 0 else T[:, ::-1]
    return X, np.concatenate([N, N]), T
def lifted(X, N, T, rib):
    """省完三角形，沟里会被大三角形架平，发缝就埋住、断成几截：量实际的面有多高，把带子抬到面上"""
    A, B, C = X[T[:, 0]], X[T[:, 1]], X[T[:, 2]]; w = np.array([(i, j, 10 - i - j) for i in range(11) for j in range(11 - i)]) / 10; P = (A[:, None] * w[None, :, :1] + B[:, None] * w[None, :, 1:2] + C[:, None] * w[None, :, 2:]).reshape(-1, 3); K = cKDTree(P); out = []
    for V_, M, E in rib:
        n = len(V_) // 2; up = np.zeros(len(V_)); off = np.ones(len(V_), bool)
        for i, js in enumerate(K.query_ball_point(V_, .012)):
            if not js: continue
            q = P[js] - V_[i]; h = q @ M[i]; m = ln(q - h[:, None] * M[i]) < .0028
            if m.any(): up[i] = np.clip(h[m].max() + .0016, 0, .010); off[i] = not -.0045 < h[m].max() < .009
        u = np.maximum(up[:n], up[n:]); u = np.maximum.reduce([u, np.r_[u[1:], u[-1]], np.r_[u[0], u[:-1]]]); u = np.convolve(np.r_[u[0], u, u[-1]], [.25, .5, .25], 'valid'); b = off[:n] & off[n:]; b = np.tile(b, 2); E = E[~b[E].any(1)]   # 绕过发梢的急弯会穿到里面去，那一小段剪掉
        if len(E) > 4: out.append((V_ + M * np.tile(u, 2)[:, None], M, E))
    return out
def rough_(a):
    """细网格、发缝；法线在细网格上匀过，暗部的边才是一条顺的线"""
    s, h = a; X, N, T = s.fine(h); return X, nz(even(T, s.normals(X), int(s.soft * (.0058 / h) ** 2))), T, s.seams(X, N, T)
def sculpt(items, draft, pool):
    """大形：取细网格 → 描发缝 → Blender 省三角形 → 放回表面。形状没变就用上次的"""
    d = f'{popkit_work()}/mass'; os.makedirs(d, exist_ok=True); h = lambda s: s.h * (1.25 if draft else 1.); path = lambda s: f'{d}/{s.key}{"d" if draft else ""}.npz'; need = {s.key: s for s in items if not os.path.exists(path(s))}
    if not need: return
    raw_ = dict(zip(need, pool.map(rough_, [(s, h(s)) for s in need.values()]))); rib = {k: v[3] for k, v in raw_.items()}; small = fewer({k: (v[0], v[2]) for k, v in raw_.items()}, {k: s.goal for k, s in need.items()}, d)
    for _ in pool.map(done_, [(s, raw_[k], small[k], path(s)) for k, s in need.items()]): pass
def done_(a):
    """省完三角形：点放回表面，法线拟合，存起来"""
    s, raw_, small, path = a; X, N, T = settle(s, *small); N = fitted(raw_, X, T); c = np.cross(X[T[:, 1]] - X[T[:, 0]], X[T[:, 2]] - X[T[:, 0]]); T = T if (c * N[T].sum(1)).sum() > 0 else T[:, ::-1]; rib = lifted(X, N, T, raw_[3]); o = dict(X=X, N=N, T=T, n=len(rib))
    for i, (a, b, e) in enumerate(rib): o[f'a{i}'], o[f'b{i}'], o[f'e{i}'] = a, b, e
    np.savez(path, **o)
def popkit_work(): return WORK
def sculpted(s, draft):
    z = np.load(f'{WORK}/mass/{s.key}{"d" if draft else ""}.npz'); long_ = lambda P: ln(np.diff(P[:len(P) // 2], axis=0)).sum(); return z['X'], z['N'], z['T'], [(z[f'a{i}'], z[f'b{i}'], z[f'e{i}']) for i in range(int(z['n'])) if long_(z[f'a{i}']) > SHORT]
