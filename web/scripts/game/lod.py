"""省面数的那一档：只挑原来的点重连三角形（边塌到其中一头），所以文件里只多一份索引，不用另存点"""
import heapq, numpy as np
def lod(X, T, W, keep, lock=False):   # lock：边口一个点都不动（头和脖子是两块，接缝要对得上）
    n = len(X); T = [tuple(int(i) for i in t) for t in T]; A = X[[t[0] for t in T]]; B_ = X[[t[1] for t in T]]; C = X[[t[2] for t in T]]
    cr = np.cross(B_ - A, C - A); ar = np.linalg.norm(cr, axis=1); N = cr / np.maximum(ar, 1e-12)[:, None]; pl = np.c_[N, -(N * A).sum(1)]; K = pl[:, :, None] * pl[:, None, :] * (ar / 2)[:, None, None]
    Qv = np.zeros((n, 4, 4)); Ti = np.array(T)
    for k in range(3): np.add.at(Qv, Ti[:, k], K)
    edge = {}
    for f, t in enumerate(T):
        for k in range(3): edge.setdefault((min(t[k], t[(k + 1) % 3]), max(t[k], t[(k + 1) % 3])), []).append(f)
    rim = set()
    for (a, b), fs in edge.items():       # 边口：加一堵竖墙，塌的时候不缩进去
        if len(fs) == 1:
            e = X[b] - X[a]; m = np.cross(e, N[fs[0]]); l = np.linalg.norm(m)
            if l > 1e-12: m /= l; p = np.r_[m, -m @ X[a]]; q = np.outer(p, p) * (e @ e) * 12; Qv[a] += q; Qv[b] += q
            rim |= {a, b}
    H = np.c_[X, np.ones(n)]; faces = [set() for _ in range(n)]
    for f, t in enumerate(T):
        for i in t: faces[i].add(f)
    live = [True] * len(T); gone = [False] * n; ver = [0] * n; T = [list(t) for t in T]; count = len(T); goal = int(count * keep)
    def cost(u, v):      # u 塌到 v
        d = X[u] - X[v]; dw = W[u] - W[v]; return float(H[v] @ (Qv[u] + Qv[v]) @ H[v]) + float(d @ d) * (float(dw @ dw) * 4e-3 + 2e-6)
    heap = []
    def push(a, b):
        for u, v in ((a, b), (b, a)):
            if u in rim and (lock or v not in rim): continue
            heapq.heappush(heap, (cost(u, v), u, v, ver[u], ver[v]))
    for a, b in edge: push(a, b)
    while heap and count > goal:
        c, u, v, x, y = heapq.heappop(heap)
        if gone[u] or gone[v] or ver[u] != x or ver[v] != y: continue
        nu = {i for f in faces[u] for i in T[f]} - {u}; nv = {i for f in faces[v] for i in T[f]} - {v}; both = faces[u] & faces[v]
        if not both or len((nu & nv)) != len(both): continue
        if u in rim and len(both) != 1: continue
        ok = True
        for f in faces[u] - both:          # 不许翻面
            p = [X[i] for i in T[f]]; q = [X[v] if i == u else X[i] for i in T[f]]; n0 = np.cross(p[1] - p[0], p[2] - p[0]); n1 = np.cross(q[1] - q[0], q[2] - q[0])
            if n0 @ n1 < .35 * np.sqrt((n0 @ n0) * (n1 @ n1)) or n1 @ n1 < 1e-18: ok = False; break
        if not ok: continue
        for f in both:
            live[f] = False; count -= 1
            for i in T[f]: faces[i].discard(f)
        for f in faces[u]: T[f] = [v if i == u else i for i in T[f]]; faces[v].add(f)
        faces[u] = set(); gone[u] = True; Qv[v] += Qv[u]; ver[v] += 1
        for i in {j for f in faces[v] for j in T[f]} - {v}: push(v, i)
    return np.array([t for f, t in enumerate(T) if live[f]])
