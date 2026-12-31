"""潮玩人物的头发：每一样刘海、后发是一个文件，随便搭。

跑：python scripts/game/pophair.py [draft] [front-curls back-bob …]（在 web/ 下），不写名字就全做，出 public/game/pop/hair/*.bin。
坐标是没放大的头（pop.py 的 skull），出文件前一起过 big() / grow()。

做法：几片宽刃（Blade）和头皮壳融成一整个大形（Mass，见 popforms.py），发缝另做一条两头尖的细带子。
款式都在 popstyles.py，每款几行。Lock、Ball 是以前一根一根的锁，现在只剩挑染、发圈和剃痕还用。细碎的一律不加：远看是脏，近看是断线。
高光不在这儿，在 Pop.shader 里按法线画。"""
import os, sys, time
from concurrent.futures import ProcessPoolExecutor
import numpy as np
import hashlib
from scipy.interpolate import PchipInterpolator
from scipy.ndimage import map_coordinates, spline_filter
from pop import *
from popforms import Blade, Mass, Stain, sculpt, sculpted

def relax(T, A, k):
    """跟旁边的点匀一匀：遮蔽、法线一个点一个样的话，明暗交界会起毛"""
    e = np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]); e = np.concatenate([e, e[:, ::-1]]); n = np.bincount(e[:, 0], minlength=len(A)); A = np.asarray(A, float)
    for _ in range(k): B = np.zeros_like(A); np.add.at(B, e[:, 0], A[e[:, 1]]); q = np.maximum(n, 1); B = B / (q[:, None] if A.ndim > 1 else q); A = np.where((n > 0)[:, None] if A.ndim > 1 else n > 0, A * .5 + B * .5, A)
    return A
# ———— 新的一套。头上的位置写成 (方位, 仰角, 离头皮多高)：方位 0 是正前、90 是自己的左耳、180 是后脑勺，仰角 90 是头顶；高和粗细都是厘米
_az, _el = np.meshgrid(np.radians(np.arange(-180, 181, 2.)), np.radians(np.arange(-90, 91, 2.)), indexing='ij'); _D = np.stack([np.sin(_az) * np.cos(_el), np.sin(_el), np.cos(_az) * np.cos(_el)], -1).reshape(-1, 3); _lo, _hi = np.zeros(len(_D)), np.full(len(_D), .4)
for _ in range(30): _m = (_lo + _hi) / 2; _in = skull(HC + _D * _m[:, None]) < 0; _lo, _hi = np.where(_in, _m, _lo), np.where(_in, _hi, _m)
RAD = spline_filter(np.pad(_lo.reshape(_az.shape), ((8, 8), (0, 0)), mode='reflect'), order=3, mode='nearest')
DOME = lambda el: .024 * sm((el - 38) / 50)   # 头顶上的头发厚一点，圆起来；所有写成方位仰角的点都跟着抬
def polar(P):
    q = P - HC; r = ln(q) + 1e-9; return np.degrees(np.arctan2(q[:, 0], q[:, 2])), np.degrees(np.arcsin(np.clip(q[:, 1] / r, -1, 1))), r
def radius(az, el): return map_coordinates(RAD, [(az + 180) / 2 + 8, (el + 90) / 2], order=3, mode='nearest', prefilter=False)
LOWER = [None]   # 正在做的这款刘海：(原来发尖在几度, 要落到几度)。发尖要落在眼睛那个高度，眉毛盖住，发际线不露
def low(az, el):
    """整片刘海往下拉：发尖那一段拉得最多，头顶不动；过了眼角往两边慢慢不拉，鬓角还是原来的长短"""
    if LOWER[0] is None: return el
    t, to = LOWER[0]; w = 1 - .85 * sm((np.abs((np.asarray(az, float) + 180) % 360 - 180) - 46) / 24); return el + w * (np.interp(el, [-90, -52, t - 26, t, t + 24, 64, 90], [-90, -52, min(t - 26, to - 19), to, to + 19, 59, 90]) - el)
def on(az, el, h):
    el = low(az, el)
    a, e = np.radians(az), np.radians(el); az = (az + 180) % 360 - 180; return HC + V(np.sin(a) * np.cos(e), np.sin(e), np.cos(a) * np.cos(e)) * (radius(V(az), V(el))[0] + h / 100 + DOME(el))


class Lock:
    """一块胖锁：沿一条线，开头圆、中间最胖、末尾收成尖。横截面是两边收薄的叶子（扁的锁），一样粗的（脏辫）还是圆的。
    sharp：收尖的快慢，大过 2.3 就是故意收圆的尖。
    pts：头上的位置（方位, 仰角, 高），也可以直接给坐标（V(x, y, z)，米）；wide 半宽、thick 半厚（厘米）；fat 走到几成最胖；end 末尾留几成粗（0 是尖）；
    tip：从几成开始是发梢；roll：绕自己拧多少度；chain：跟哪条骨头链；wrap：横截面顺着头弯多少；
    vee：发梢的分界中间往上尖多少；strokes：面上画的墨线，每条是几个 (走到几成, 绕到几度)，90 是正面"""
    def __init__(s, pts, wide, thick=None, fat=.36, end=0., tip=.70, roll=0., chain=None, part='hair', root=.0, n=14, m=12, line=1., sharp=1.7, out=None, wrap=None, vee=.10, strokes=()):
        s.vee, s.strokes = vee, strokes; s.wrap = (1.7 if out is None else 0.) if wrap is None else wrap; s.part, s.tip, s.chain, s.n, s.m, s.line = part, tip, chain, n, m + m % 2, line; s.fat, s.end, s.sharp = fat, end, sharp; C = np.array([p if isinstance(p, np.ndarray) else on(*p) for p in pts], float); s.C = curve(C, 60); w, h = wide / 100, (thick if thick is not None else wide * .62) / 100; s.leaf = 1 + .28 * float(np.clip((.95 - h / w) / .35, 0, 1))
        t = np.linspace(0, 1, 60); a = np.clip(t / fat, 0, 1); b = np.clip((t - fat) / (1 - fat), 0, 1); up = root + (1 - root) * np.clip(1 - (1 - a) ** 2, 0, 1) ** .58; down = end + (1 - end) * np.clip(1 - b ** sharp, 0, 1) ** (1. if end else .82 if sharp > 2.3 else 1.14)
        if end: down = down * np.sqrt(np.clip(1 - np.clip((t - .93) / .07, 0, 1) ** 2, 0, 1))
        s.r = np.where(t < fat, up, down); D = nz(np.gradient(s.C, axis=0)); O = s.C - (HC - V(0, .03, 0)) if out is None else np.tile(np.asarray(out, float), (60, 1)); N = nz(O - (O * D).sum(1)[:, None] * D); S = np.cross(D, N)
        c, k = np.cos(np.radians(roll)), np.sin(np.radians(roll)); s.N, s.S = N * c + S * k, S * c - N * k; s.D, s.w, s.h = D, w, h; s.mid = s.C.mean(0); s.far = ln(s.C - s.mid).max() + max(w, h)
    def __call__(s, P):
        out = ln(P - s.mid) - s.far; m = out < .04
        if m.any():
            Q = P[m]; best = np.full(len(Q), 1e9)
            for i in range(0, 57, 3):
                j = min(i + 3, 59); a, b = s.C[i], s.C[j]; d = b - a; t = np.clip((Q - a) @ d / (d @ d + 1e-12), 0, 1)[:, None]; q = Q - a - t * d; N = s.N[i] * (1 - t) + s.N[j] * t; S = s.S[i] * (1 - t) + s.S[j] * t; r = np.maximum(s.r[i] + (s.r[j] - s.r[i]) * t[:, 0], .02)
                x, y0 = (q * S).sum(1), (q * N).sum(1); y = y0 + s.wrap * x * x; z = np.sqrt(np.maximum((q * q).sum(1) - x * x - y0 * y0, 0)); x2 = (x / s.w / r) ** 2; y2 = ((y / s.h) ** 2 + (z / s.h) ** 2) / r ** 2; e = np.maximum(np.sqrt(x2 + y2) - 1, (np.sqrt(x2 + y2 ** (1 / s.leaf)) - 1) * s.leaf) * min(s.w, s.h) * r   # 叶子形的面，远处按椭圆算
                if not i: e = np.maximum(e, (a - Q) @ nz(d))   # 发根那头是平的，不往后多算
                best = np.minimum(best, e)
            out[m] = best
        return out
    def mesh(s):
        t = np.linspace(0, 1, s.n + 1); t = np.sort(np.r_[t[1:-1], .03, .975, [.955, .992] if s.end > .4 else []]); g = np.arange(60) / 59; at = lambda F, t: np.stack([np.interp(t, g, F[:, k]) for k in range(3)], 1); a = np.arange(s.m) * 2 * np.pi / s.m
        X = s.skin
        tt, aa = np.repeat(t, s.m), np.tile(a, len(t)); P = X(tt, aa); N = nz(np.cross(X(tt, aa + .02) - X(tt, aa - .02), X(np.minimum(tt + .012, 1), aa) - X(np.maximum(tt - .012, 0), aa))); k = len(t)
        i = np.arange((k - 1) * s.m); j = i // s.m * s.m + (i + 1) % s.m; T = np.concatenate([np.stack([i, j, i + s.m], 1), np.stack([j, j + s.m, i + s.m], 1)]); A, B = len(P), len(P) + 1; r = np.arange(s.m); r2 = (r + 1) % s.m; T = np.concatenate([T, np.stack([r2, r, r * 0 + A], 1), np.stack([r + (k - 1) * s.m, r2 + (k - 1) * s.m, r * 0 + B], 1)])
        P = np.concatenate([P, s.C[:1], s.C[-1:]]); N = np.concatenate([N, -s.D[:1], s.D[-1:]]); t = np.r_[tt, 0, 1]; ang = np.r_[np.cos(aa), 0, 0]
        c = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]); T = T[ln(c) > 1e-10]; c = c[ln(c) > 1e-10]
        if (N * (P - at(s.C, t))).sum() < 0: N = -N
        if (c * N[T].sum(1)).sum() < 0: T = T[:, ::-1]
        return P, N, T, t, ang
    def skin(s, t, a):
        g = np.arange(60) / 59; at = lambda F: np.stack([np.interp(t, g, F[:, k]) for k in range(3)], 1); r = np.interp(t, g, s.r)[:, None]; x = r * np.cos(a)[:, None] * s.w; y = np.sin(a)[:, None]; y = np.sign(y) * np.abs(y) ** s.leaf; return at(s.C) + x * at(s.S) + (r * y * s.h - s.wrap * x * x) * at(s.N)
    def drawn(s, w=.0021):
        """面上的墨线：一条贴着面、两头尖的细带子"""
        o = []
        for q in s.strokes:
            q = curve(np.c_[np.array(q, float), np.zeros(len(q))], 26); t, a = q[:, 0], np.radians(q[:, 1]); C = s.skin(t, a); N = nz(np.cross(s.skin(t, a + .02) - s.skin(t, a - .02), s.skin(t + .01, a) - s.skin(t - .01, a))); out = nz(C - np.stack([np.interp(t, np.arange(60) / 59, s.C[:, k]) for k in range(3)], 1)); N = N * np.sign((N * out).sum(1))[:, None]
            D = nz(np.gradient(C, axis=0)); S = np.cross(D, N); n = len(C); r = w * np.sin(np.pi * np.linspace(.03, .97, n)) ** .7; C = C + N * .0016; X = np.concatenate([C - S * r[:, None], C + S * r[:, None]]); i = np.arange(n - 1); T = np.concatenate([np.stack([i, i + 1, i + n], 1), np.stack([i + 1, i + n + 1, i + n], 1)]); c = np.cross(X[T[:, 1]] - X[T[:, 0]], X[T[:, 2]] - X[T[:, 0]]); T = T if (c * np.tile(N, (2, 1))[T[:, 0]]).sum() > 0 else T[:, ::-1]; o.append((X, np.concatenate([N, N]), T))
        return o


class Ball:
    """一颗球（椭球）：c 圆心（米），r 三个半径（厘米），R 三行是自己的轴"""
    def __init__(s, c, r, R=None, part='hair', chain=None, n=9, m=14, line=1.):
        s.c = np.asarray(c, float); s.r = np.asarray(r, float) * np.ones(3) / 100; s.R = np.eye(3) if R is None else np.asarray(R, float); s.part, s.chain, s.n, s.m, s.line, s.tip = part, chain, n, m, line, None
    def __call__(s, P): q = (P - s.c) @ s.R.T / s.r; return (ln(q) - 1) * s.r.min()
    def mesh(s):
        e = np.linspace(-np.pi / 2, np.pi / 2, s.n + 1)[1:-1]; a = np.arange(s.m) * 2 * np.pi / s.m; E, A_ = np.repeat(e, s.m), np.tile(a, len(e)); U = np.stack([np.cos(E) * np.cos(A_), np.sin(E), np.cos(E) * np.sin(A_)], 1); U = np.concatenate([U, [[0, -1, 0]], [[0, 1, 0]]]); k = len(e)
        i = np.arange((k - 1) * s.m); j = i // s.m * s.m + (i + 1) % s.m; r = np.arange(s.m); r2 = (r + 1) % s.m; T = np.concatenate([np.stack([i, i + s.m, j], 1), np.stack([j, i + s.m, j + s.m], 1), np.stack([r, r2, r * 0 + k * s.m], 1), np.stack([r2 + (k - 1) * s.m, r + (k - 1) * s.m, r * 0 + k * s.m + 1], 1)])
        P = s.c + U * s.r @ s.R; N = nz(U / s.r @ s.R); c = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]])
        if (c * N[T].sum(1)).sum() < 0: T = T[:, ::-1]
        return P, N, T, np.zeros(len(P)), np.zeros(len(P))


class Scalp:
    """贴着头皮的一层：line 是发际线 [(方位, 仰角)…]（左右对称），high 多厚（厘米），soft 边上几度之内厚起来；dome 头顶圆起来几成"""
    def __init__(s, line, high=1.2, soft=6., part='hair', goal=2400, dome=1.):
        s.line, s.high, s.soft, s.part, s.goal, s.dome, s.chain, s.tip = line, high / 100, soft, part, goal, dome, None, None; s.edge = PchipInterpolator(*np.array(line, float).T); s.far_ = None; s.key = hashlib.md5(repr((line, high, soft, goal, dome, 7)).encode()).hexdigest()[:12]
    def __call__(s, P):
        az, el, r = polar(P); u = sm(s.inside(az, el) / s.soft + .35); h = -.014 + (s.high + .014) * u + DOME(el) * s.dome * u
        return (r - radius(az, el) - h) * .8
    def inside(s, az, el):
        """在发际线里面多少度（外面是负的）"""
        if s.far_ is None:
            a = np.linspace(-180, 180, 1441); L_ = np.radians(np.stack([a, s.edge(np.abs(a))], 1)); D = np.stack([np.sin(L_[:, 0]) * np.cos(L_[:, 1]), np.sin(L_[:, 1]), np.cos(L_[:, 0]) * np.cos(L_[:, 1])], 1); g, e = np.meshgrid(np.radians(np.arange(0, 181, 1.5)), np.radians(np.arange(-90, 91, 1.5)), indexing='ij'); Q = np.stack([np.sin(g) * np.cos(e), np.sin(e), np.cos(g) * np.cos(e)], -1); d = np.degrees(np.arccos(np.clip((Q.reshape(-1, 3) @ D.T).max(1), -1, 1))).reshape(g.shape); s.far_ = d * np.where(np.degrees(e) > s.edge(np.degrees(g)), 1, -1)
        return map_coordinates(s.far_, [np.abs(az) / 1.5, (el + 90) / 1.5], order=1, mode='nearest')
    def fine(s, k=60):
        g = np.tan(np.linspace(-np.pi / 4, np.pi / 4, k + 1)); a, b = np.meshgrid(g, g, indexing='ij'); X, T = [], []; i = (np.arange(k)[:, None] * (k + 1) + np.arange(k)).ravel(); q = np.stack([i, i + k + 1, i + k + 2, i + 1], 1)
        for ax in range(3):
            for sg in (1, -1): F = np.zeros((k + 1, k + 1, 3)); F[..., ax] = sg; F[..., (ax + 1) % 3] = a * sg; F[..., (ax + 2) % 3] = b; T.append(np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]]) + len(X) * (k + 1) ** 2); X.append(nz(F.reshape(-1, 3)))
        U, T = np.concatenate(X), np.concatenate(T); _, u, back_ = np.unique(np.round(U, 6), axis=0, return_index=True, return_inverse=True); U = U[u]; T = back_.ravel()[T]; P = HC + U * .2
        for _ in range(6): r = ln(P - HC); P = HC + U * np.clip(r - s(P) / .8, .1, .45)[:, None]
        d = skull(P); ok = (d[T] > -.006).any(1); T = T[ok]; used, T = np.unique(T, return_inverse=True); return P[used], T.reshape(-1, 3)
class Solid:
    """随便一个形状：取表面、省三角形"""
    def __init__(s, name, f, lo, hi, h, goal, part='hair'): s.f, s.lo, s.hi, s.h, s.goal, s.part, s.chain, s.tip = f, lo, hi, h, goal, part, None, None; import inspect; s.key = hashlib.md5((name + inspect.getsource(f) + repr((lo, hi, h, goal))).encode()).hexdigest()[:12]
    def __call__(s, P): return s.f(P)
    def fine(s): X, _, T = nets(s.f, s.lo, s.hi, s.h); return X, T
class Sheet:
    """一大片头发：先画平面外形，再给厚度。直边是直的、尖角是尖的，切口一头尖（Mass 融出来的边天生是圆的，做不出这个）。
    line：外形，一圈 (方位, 仰角)，第三个数是这个点到下一个点的边往外鼓多少度；high：(仰角, 离头皮几厘米)…；thick 厚几厘米，round 边上倒圆几度。"""
    chain = tip = dip = None
    def __init__(s, line, high, thick=2.6, round_=3.0, part='hair', ink=1., lean=None):
        if LOWER[0]: m_ = float(np.mean([p[0] for p in line])); line = [(p[0], float(low(p[0], p[1])), *p[2:]) for p in line]; high = [(float(low(m_, q)), h) for q, h in high]
        c_ = [np.array(p[:2], float) for p in line]; cos_ = [float(nz((c_[i - 1] - p)[None])[0] @ nz((c_[(i + 1) % len(c_)] - p)[None])[0]) for i, p in enumerate(c_)]; s.tips = np.array([p for p, c in zip(c_, cos_) if c > .3] or [V(999., 999.)])   # 尖角：越到尖越薄
        s.part, s.line, s.thick, s.round = part, ink, thick / 100, round_; e = []; n = len(line)
        for i, p in enumerate(line):
            a, b = np.array(p[:2], float), np.array(line[(i + 1) % n][:2], float); k = max(1, int(np.ceil(ln((b - a)[None])[0] / 3.6))); t = np.arange(k)[:, None] / k; d = b - a; out = V(-d[1], d[0]) / (ln(d[None])[0] + 1e-9); e.append(a + d * t + out * (p[2] if len(p) > 2 else 0.) * 4 * t * (1 - t))
        s.E = np.concatenate(e); s.mid = (s.E[:, 0].min() + s.E[:, 0].max()) / 2; s.flat = poly(s.E); s.up = PchipInterpolator(*np.array(sorted(high), float).T); s.lean = lean or (lambda a, e: 0.)
        s.key = hashlib.md5(repr((np.round(s.E, 3).tolist(), high, thick, round_)).encode()).hexdigest()[:12]
    def out(s, az, el, d):
        """外面那层离头心多远。d：离外形的边几度"""
        k = 1 - np.clip(d / s.round, 0, 1); return radius((np.asarray(az) + 180) % 360 - 180, el) + DOME(el) + (s.up(el) + s.lean(az, el)) / 100 - s.round * .0034 * (1 - np.sqrt(np.clip(1 - k * k, 0, 1)))
    def __call__(s, P):
        az, el, r = polar(P); az = (az - s.mid + 180) % 360 - 180 + s.mid; d = s.flat(np.stack([az, el], 1)); o = s.out(az, el, np.full(len(P), 99.)); return np.maximum(d * .0034, np.abs(r - o + s.thick / 2) - s.thick / 2)
    def mesh(s):
        from scipy.spatial import Delaunay
        E = s.E; n = len(E); D = np.roll(E, -1, 0) - np.roll(E, 1, 0); I = V(D[:, 1], -D[:, 0]).T / (ln(D)[:, None] + 1e-9); I = I if s.flat(E + I * .2).mean() < 0 else -I
        ring = np.concatenate([E + I * s.round * f for f in (.34, 1.)]); w = np.repeat([.34, 1.], n) * s.round; q = -s.flat(ring); ring = ring[q > w * .86]
        lo, hi = E.min(0), E.max(0); g = np.stack(np.meshgrid(np.arange(lo[0], hi[0], 7.), np.arange(lo[1], hi[1], 7.), indexing='ij'), -1).reshape(-1, 2); g = g[-s.flat(g) > s.round * 1.7]
        ring = ring[np.unique(np.round(ring / 1.4).astype(int), axis=0, return_index=True)[1]]; Q = np.concatenate([E, ring, g]); T = Delaunay(Q * V(.93, 1.)).simplices; T = T[s.flat(Q[T].mean(1)) < -.02]
        a, b, c = Q[T[:, 0]], Q[T[:, 1]], Q[T[:, 2]]; z = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0]); T = T[np.abs(z) > 1e-3]; z = z[np.abs(z) > 1e-3]; T = np.where((z > 0)[:, None], T, T[:, ::-1])
        az, el = np.radians(Q).T; U = np.stack([np.sin(az) * np.cos(el), np.sin(el), np.cos(az) * np.cos(el)], 1); d = np.maximum(-s.flat(Q), 0); d[:n] = 0; r = s.out(Q[:, 0], Q[:, 1], d); mid = s.out(Q[:, 0], Q[:, 1], np.full(len(Q), 99.)) - s.thick * np.clip(ln(Q[:, None] - s.tips[None]).min(1) / 13, .12, 1)
        F, K = HC + U * r[:, None], HC + U * np.minimum(mid + s.round * .0020 * np.clip(1 - d / s.round, 0, 1), r - .001)[:, None]; m = len(Q); i = np.arange(n); j = (i + 1) % n; X = np.concatenate([F, K])
        ccw = ((E[:, 0] * np.roll(E[:, 1], -1) - np.roll(E[:, 0], -1) * E[:, 1]).sum() > 0); wall = np.concatenate([np.stack([i, i + m, j], 1), np.stack([j, i + m, j + m], 1)]); wall = wall if ccw else wall[:, ::-1]
        T = np.concatenate([T, T[:, ::-1] + m, wall]); c = np.cross(X[T[:, 1]] - X[T[:, 0]], X[T[:, 2]] - X[T[:, 0]]); N = np.zeros_like(X)
        for k in range(3): np.add.at(N, T[:, k], c)
        N = nz(N); f = (d / s.round > .5)[:, None]; N[:m] = np.where(f, nz(N[:m] * .5 + U * .5), N[:m]); return X, N, T, np.zeros(len(X)), np.zeros(len(X))
def scalps(items):
    """头皮层：取细网格 → Blender 省三角形。形状没变就用上次的"""
    os.makedirs(f'{WORK}/scalp', exist_ok=True); need = {s.key: s for s in items if not os.path.exists(f'{WORK}/scalp/{s.key}.npz')}
    if need:
        m = fewer({k: s.fine() for k, s in need.items()}, {k: s.goal for k, s in need.items()}, f'{WORK}/scalp')
        for k, s in need.items(): X, N, T = settle(s, *m[k]); c = np.cross(X[T[:, 1]] - X[T[:, 0]], X[T[:, 2]] - X[T[:, 0]]); T = T if (c * N[T].sum(1)).sum() > 0 else T[:, ::-1]; np.savez(f'{WORK}/scalp/{k}.npz', X=X, N=N, T=T)


# ———— 会甩的骨头链
class Chain:
    """by：和哪条连成一片（只在 App 里起作用），弯腰时才不会各往一边滑、把中间那片绷直了从背里穿过去"""
    by = None
    def __init__(s, pts, radius, speed=30., damp=.45, air=.4): s.P = np.asarray(pts, float); s.radius, s.speed, s.damp, s.air = radius, speed, damp, air
    def along(s, X):
        """每个点走到第几节（0 是发根那一点）"""
        best = np.full(len(X), 1e9); out = np.zeros(len(X))
        for i in range(len(s.P) - 1): d = s.P[i + 1] - s.P[i]; t = np.clip((X - s.P[i]) @ d / (d @ d), 0, 1); l = ln(X - s.P[i] - t[:, None] * d); m = l < best; best[m] = l[m]; out[m] = i + t[m]
        return out


MIR = lambda pts: [p * V(-1, 1, 1) if isinstance(p, np.ndarray) else (-p[0], *p[1:]) for p in pts]


def ink_(it, X, t, d, line):
    """墨线粗细：埋进别的头发里的点不勾（不然交界处冒出一截一截的碎线），根上细、尖上收。头皮层贴着皮肤的边也不勾：那条线会离开头发浮在脖子上"""
    w = line * sm((d + .004) / .005)
    if isinstance(it, Scalp): az, el, _ = polar(X); return w * sm((it.inside(az, el) - 2.5) / 4) * sm((skull(X) - .003) / .004)
    return w * np.interp(t, [0, .10, .72, 1], [.35, 1, 1, .60]) if isinstance(it, Lock) and not it.end else w


def bare(parts):
    """从头里往外看，发际线里面有几个方向碰不到头发（漏头皮）"""
    X = np.concatenate([v[0][v[2]] for v in parts.values()]).astype(np.float32) - HC.astype(np.float32); az, el = np.meshgrid(np.arange(-180, 180, 2.), np.arange(-60, 90, 2.)); az, el = az.ravel(), el.ravel(); k = np.random.default_rng(1).random(len(az)) < np.cos(np.radians(el)); az, el = az[k], el[k]; k = Scalp(HAIRLINE).inside(az, el) > 3.5; az, el = np.radians(az[k]), np.radians(el[k])
    D = np.stack([np.sin(az) * np.cos(el), np.sin(el), np.cos(az) * np.cos(el)], 1).astype(np.float32); a, b, c = X[:, 0], X[:, 1], X[:, 2]; n1, n2, n3 = np.cross(a, b), np.cross(b, c), np.cross(c, a); hit = np.zeros(len(D), bool)
    for i in range(0, len(D), 500): d = D[i:i + 500]; u, v, w = d @ n1.T, d @ n2.T, d @ n3.T; hit[i:i + 500] = ((((u > -1e-9) & (v > -1e-9) & (w > -1e-9)) | ((u < 1e-9) & (v < 1e-9) & (w < 1e-9))) & (d @ (a + b + c).T > 0)).any(1)
    return int((~hit).sum())
MOST = dict(fron=5000, back=11000)   # 全档最多几个三角形
def make(name, over=1.):
    """把一款拼好、上遮蔽、挂骨头、打包"""
    t0 = time.time(); items = STYLES[name](); chains = []; X_, parts = [], {}
    for it in items:
        for c in ([b.chain for b in (*it.blades, *it.more)] if isinstance(it, Mass) else [it.chain]):
            if c is not None and c not in chains: chains.append(c)
    deep = lambda c: 0 if c.by is None else 1 + deep(c.by); chains.sort(key=deep)   # 牵着别人的排在后面
    every = [i for i in items if i.part != 'top']; bones = [dict(name='Head', parent=-1, at=A['Head'].round(5).tolist())]; links = []; first = {}
    for c in chains:
        first[id(c)] = len(bones); k = len(c.P) - 1; g = grow(c.P); bones += [dict(name=f'c{len(links)}{i}', parent=0 if not i else len(bones) + i - 1, at=g[i].round(5).tolist()) for i in range(k)]; links.append(dict(bones=list(range(first[id(c)], first[id(c)] + k)), end=g[k].round(5).tolist(), radius=[0, *[r / 100 for r in c.radius]], speed=c.speed, damp=c.damp, air=c.air, **({} if c.by is None else dict(by=chains.index(c.by)))))
    if not DRAFT or 'fine' in sys.argv:   # 面数有富余就把锁切得更细，轮廓更圆
        rough = sum(2 * i.n * i.m for i in items if isinstance(i, (Lock, Ball))) * .78 + sum(i.goal for i in items if isinstance(i, (Scalp, Solid, Mass))) * .7; k = float(np.clip(np.sqrt((MOST[name[:4]] * .95) / max(rough, 1)), .7, 1.5)) * over
        for i in items:
            if isinstance(i, (Lock, Ball)): i.n, i.m = max(5, round(i.n * k)), max(6, 2 * round(i.m * k / 2))   # 一圈是双数，两条薄边上才都有点
    B_ = len(bones); RIB = []
    def hung(X, c):
        # 挂在一条链上的权重
        W = np.zeros((len(X), B_)); k = len(c.P) - 1; u = c.along(X); b = first[id(c)]; v = u - .5; j = np.floor(v).astype(int); f = v - j; own = sm(u / .5); r = np.arange(len(X)); W[r, b + np.clip(j, 0, k - 1)] += (1 - f) * own; W[r, b + np.clip(j + 1, 0, k - 1)] += f * own; W[:, 0] += 1 - own; return W
    def swung(it, X):
        # 大形：靠着哪几片刃就跟哪几片，交界处慢慢过渡
        if all(b.chain is None for b in (*it.blades, *it.more)): W = np.zeros((len(X), B_)); W[:, 0] = 1; return W
        F = np.stack([b(X) for b in (*it.blades, *it.more)] + ([it.cap(X) + .004] if it.cap is not None else [])); K = np.exp(-(F - F.min(0)) / .010); K /= K.sum(0); W = np.zeros((len(X), B_)); own = {id(c): hung(X, c) for c in chains}
        for i, w in enumerate(K): c = (*it.blades, *it.more)[i].chain if i < len(it.blades) + len(it.more) else None; W += w[:, None] * (own[id(c)] if c is not None else np.eye(B_)[0])
        return W
    base = Scalp(HAIRLINE) if name.startswith('front') else None
    def near(P, but=None): return np.min([f(P) for f in (*[e for e in every if e is not but], skull, *([base] if base else []))], 0)
    for it in items:
        if isinstance(it, (Scalp, Solid)): z = np.load(f'{WORK}/scalp/{it.key}.npz'); X, N, T = z['X'], z['N'], z['T']; N = nz(relax(T, N, 8 if isinstance(it, Solid) else 5)) if isinstance(it, Scalp) or isinstance(it, Solid) and it.part != 'clip' and it.f is not flat_f else N; t = ang = np.zeros(len(X)); line = .8
        elif isinstance(it, Mass): X, N, T, rib = sculpted(it, DRAFT); t = ang = np.zeros(len(X)); line = it.line; RIB += [(it, *q) for q in rib]
        else: X, N, T, t, ang = it.mesh(); line = it.line; RIB += [(it, *q) for q in it.drawn()] if isinstance(it, Lock) else []
        # 埋在别的头发里、整片都看不见的三角形不要
        d_ = near(X, it); hid = d_ < (-.012 if isinstance(it, (Scalp, Solid, Mass)) else -.0035); k_ = np.flatnonzero(hid[T].all(1)); Y = X[T[k_]]; k_ = k_[(near(np.concatenate([Y.mean(1), (Y[:, 0] + Y[:, 1]) / 2, (Y[:, 1] + Y[:, 2]) / 2, (Y[:, 2] + Y[:, 0]) / 2]), it).reshape(4, -1) < -.002).all(0)] if len(k_) else k_; T = np.delete(T, k_, 0)
        if not len(T): continue
        W = np.zeros((len(X), B_))
        if isinstance(it, Mass): W = swung(it, X)
        elif it.chain is None: W[:, 0] = 1
        else: k = len(it.chain.P) - 1; u = it.chain.along(X); b = first[id(it.chain)]; v = u - .5; j = np.floor(v).astype(int); f = v - j; own = sm(u / .5); r = np.arange(len(X)); W[r, b + np.clip(j, 0, k - 1)] += (1 - f) * own; W[r, b + np.clip(j + 1, 0, k - 1)] += f * own; W[:, 0] += 1 - own
        u_, k_ = np.unique(T, return_inverse=True); X, N, W, t, ang, T = X[u_], N[u_], W[u_], t[u_], ang[u_], k_.reshape(-1, 3)
        W = np.c_[W, ink_(it, X, t, d_[u_], line)]   # 墨线粗细跟着权重一起过 split，put_ 里再拆开
        def put_(part, X, N, T, W):
            if not len(T): return
            o = np.zeros(len(X)); every_ = near if it.part != 'top' else (lambda P: np.minimum(near(P), it(P)))
            for d, w in ((.012, .7), (.03, .7), (.07, .5)): o += w * np.clip(1 - every_(X + N * d) / d, 0, 1.2)
            P = np.zeros((len(X), 4)); P[:, 1] = np.clip(.6 - .30 * np.clip(o - .25, 0, 2), .05, .6); P[:, 2] = open_(every_, X, N); P[:, 1] = relax(T, P[:, 1], 16 if isinstance(it, Scalp) else 6 if isinstance(it, Mass) else 3); W[:, -1] *= sm((P[:, 1] - .16) / .16) if isinstance(it, Solid) or getattr(it, 'dry', False) else 1; parts.setdefault(part, []).append((X, N, T, P, W[:, -1], W[:, :-1]))
        if isinstance(it, Mass) and any(b.dip for b in it.blades):   # 几瓣都挑染的，分界统一照最大那一瓣，不然瓣和瓣之间错开，露出一小条
            A_ = [b.at(X) for b in it.blades]; i_ = np.stack([a[2] for a in A_]).argmin(0) * (len({b.dip for b in it.blades}) > 1); r_ = np.arange(len(X)); dip = np.array([b.dip or 9. for b in it.blades])[i_]; v_ = np.stack([a[0] for a in A_])[i_, r_] - dip - np.array([b.vee for b in it.blades])[i_] * np.minimum(np.abs(np.stack([a[1] for a in A_])[i_, r_]), 1); lo, hi = split(X, N, T, W, np.maximum(v_, -.5)); put_('hair', *lo); put_('tip', *hi)
        elif getattr(it, 'dip', None): lo, hi = split(X, N, T, W, it.dip(X)); put_('hair', *lo); put_('tip', *hi)
        elif it.tip and it.tip < 1 and it.part == 'hair': lo, hi = split(X, N, T, W, t - it.tip - it.vee * np.abs(ang)); put_('hair', *lo); put_('tip', *hi)
        else: put_(it.part, X, N, T, W)
    for it, X, N, T in RIB: P = np.zeros((len(X), 4)); parts.setdefault(it.part, []).append((X, N, T, P, np.zeros(len(X)), swung(it, X) if isinstance(it, Mass) else hung(X, it.chain) if it.chain else np.eye(B_)[np.zeros(len(X), int)]))   # 发缝（跟着自己那一层走，没刘海才露的那几片藏起来时一起藏）：遮蔽写 0，画的时候就是一条深色的线
    def all_(ps): n = np.cumsum([0] + [len(p[0]) for p in ps]); return tuple(np.concatenate([p[i] + n[j] if i == 2 else p[i] for j, p in enumerate(ps)]) for i in range(6))
    out = {k: all_(parts[k]) for k in ('hair', 'tip', 'tie', 'clip', 'under', 'top') if k in parts}; holes = 0 if DRAFT or name.startswith('front') else bare({k: v for k, v in out.items() if k != 'top'}); out = {k: (grow(v[0]), *v[1:]) for k, v in out.items()}; os.makedirs(f'{OUT}/hair', exist_ok=True)
    n_ = sum(len(v[2]) for v in out.values())
    if not DRAFT and n_ > MOST[name[:4]] and over > .6: return make(name, over * np.sqrt(MOST[name[:4]] * .96 / n_))
    kb, info = pack(f'{OUT}/hair/{name}.bin', dict(bones=bones, moving=1, links=links), out, None if DRAFT else .34); return name, kb, '超面数！' if n_ > MOST[name[:4]] else '', sum(i[1] for i in info.values()), {k: i[1] for k, i in info.items()}, '' if DRAFT or name.startswith('front') else f'漏 {holes}', round(time.time() - t0, 1)

# ———— 款式要用的几样：发际线、头皮层、贴着头走的弧、发圈
HAIRLINE = [(0, 21.5), (12, 24), (30, 25), (46, 21), (56, 11), (64, -9), (69, -20), (75, -14), (84, -6), (106, -8), (118, -30), (136, -42), (158, -46), (168, -45), (180, -48)]   # 压得低：眉毛上面只露一小截额头。正中一个小尖，后颈中间一个尖
_edge = PchipInterpolator(*np.array(HAIRLINE, float).T); edge_of = lambda az: float(_edge(abs((az + 180) % 360 - 180)))
STYLES = {}
def style(name, low=None):
    def add(f):
        def made():
            LOWER[0] = low
            try: return f()
            finally: LOWER[0] = None
        STYLES[name] = made; return made
    return add
full = lambda high=1.5, line=HAIRLINE, **k: Scalp(line, high, **k)
under = lambda high=.55, line=HAIRLINE: Scalp(line, high, 5., 'under', 2000, 0.)
CROWN = [(0, 58), (35, 56), (70, 42), (100, 34), (140, 26), (180, 20)]   # 推短的两边上面，长头发盖到哪儿
crown = lambda high=1.6, line=CROWN, **k: Scalp(line, high, 10., 'hair', 1000, **k)
at_ = lambda az, rho, y: V(np.sin(np.radians(az)) * rho / 100, y, np.cos(np.radians(az)) * rho / 100 - .012)   # 绕着脖子：方位、离中轴多远（厘米）、多高（米）
def arc(a, b, hs):
    """贴着头从 a 走到 b（方位仰角，或者直接一个点），每一步离头皮 hs 厘米"""
    d = [nz(p - HC) if isinstance(p, np.ndarray) else nz(on(*p, 0) - HC) for p in (a, b)]; w = np.arccos(np.clip(d[0] @ d[1], -1, 1)); out = []
    for t, h in zip(np.linspace(0, 1, len(hs)), hs): u = (np.sin((1 - t) * w) * d[0] + np.sin(t * w) * d[1]) / np.sin(w); out.append((np.degrees(np.arctan2(u[0], u[2])), np.degrees(np.arcsin(np.clip(u[1], -1, 1))), h))
    return out
WH = (180, 84)   # 发旋：头顶稍微偏后，锁都从这儿往外长
ring_ = lambda c, d, r, w: Ball(c, (r, r * w, r), np.stack([nz(np.cross(d, V(.3, .1, 1))), nz(np.asarray(d, float)), nz(np.cross(np.cross(d, V(.3, .1, 1)), d))]), 'tie', n=8, m=14)   # 发圈：扁球，d 是头发穿过去的方向
def bun(c, r, turn=0., up=(0, 1, 0)):
    """丸子：一颗球，外面盘着几块胖锁"""
    c, u = np.asarray(c, float), nz(np.asarray(up, float)); a = nz(np.cross(u, V(0, 0, 1) if abs(u[2]) < .9 else V(1, 0, 0))); b = np.cross(u, a); o = [Ball(c, r * .92, n=8, m=12)]
    for i in range(3):
        g = np.radians(turn + i * 120 + np.linspace(0, 185, 6)); e = np.radians(np.linspace(-38, 62, 6)); P = [c + ((a * np.cos(x) + b * np.sin(x)) * np.cos(y) + u * np.sin(y)) * r * .0088 for x, y in zip(g, e)]; o.append(Lock(P, r * .52, r * .30, fat=.45, tip=.72, out=None, n=12, m=10, root=.2)); L_ = o[-1]; L_.kids = False; O = L_.C - c; L_.N = nz(O - (O * L_.D).sum(1)[:, None] * L_.D); L_.S = np.cross(L_.D, L_.N)
    return o


# —— 刘海




# —— 后发
def flat_f(P):
    comb = sum(np.exp(-((P[:, 0] - x) / .0085) ** 2) for x in (-.135, -.045, .045, .135)); return smax(supe((0, 1.808, -.014), (.205, .176, .190), (6, 8, 6))(P * V(1, 1, 1) / (V(1, 1, 1) + V(1, 0, .6) * (P[:, 1:2] - 1.80) * .55)) + .000 * comb, 1.725 + .014 * sm((P[:, 2] - .02) / .12) - P[:, 1], .022)

def go(name):
    sys.modules.setdefault('pophair', sys.modules[__name__]); import popstyles
    try: return make(name)
    except Exception as e: import traceback; return name, traceback.format_exc()[-900:]
if __name__ == '__main__':
    sys.modules['pophair'] = sys.modules['__main__']; import popstyles
    todo = [k for k in sys.argv[1:] if k not in ('draft', 'fine')] or [*STYLES]
    todo = [k for k in todo if k in STYLES]; scalps([i for k in todo for i in STYLES[k]() if isinstance(i, (Scalp, Solid))])
    with ProcessPoolExecutor(min(3, max(1, len(todo)))) as pool:
        sculpt([i for k in todo for i in STYLES[k]() if isinstance(i, Mass)], DRAFT, pool)
        for r in pool.map(go, todo): print(*r)
