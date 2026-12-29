"""潮玩人物的头发：每一样刘海、后发是一个文件，随便搭。

跑：python scripts/game/pophair.py [draft] [front-curls back-bob …]（在 web/ 下），不写名字就全做，出 public/game/pop/hair/*.bin。
坐标是没放大的头（pop.py 的 skull），出文件前一起过 big() / grow()。

做法：头皮一层薄壳（scalp，照发际线），上面长几大块胖锁（lock：一头圆、一头尖）。每块锁是单独一片曲面，
叠在一起的地方自然有一道缝，外面的墨线也一块一块勾。款式都在 STYLES 里，每款几行。"""
import os, sys, time
from concurrent.futures import ProcessPoolExecutor
import numpy as np
import hashlib
from scipy.interpolate import PchipInterpolator
from scipy.ndimage import map_coordinates, spline_filter
from pop import *

# ———— 最早的两款（front-doll、back-horns）：帽子一样的后发 + 三块齐刘海 + 两条鬓角 + 两根翘起来的粗马尾
cap_ = supe((0, 1.652, -.012), (.252, .226, .238), (2.25, 2.1, 2.2)); front_ = supe((0, 1.656, .004), (.226, .230, .222), (2.4, 2.15, 2.45))
opening = lambda P: smax(-(P[:, 2] - np.interp(P[:, 1], [1.40, 1.56, 1.63, 1.74, 1.80], [-.050, -.030, .010, .075, .110])), P[:, 1] - 1.775, .02)
crease = lambda P: .013 * np.exp(-(P[:, 0] / .009) ** 2) * sm((.02 - P[:, 2]) / .1)
cap = lambda P: smax(cap_(P) + crease(P), -opening(P), .012)
cap = keep(cap, lambda P: 1.442 + .030 * np.clip((P[:, 2] + .24) / .24, 0, 1) - P[:, 1], k=.030)
XY = lambda P: P[:, :2]
def lock(pts, r, out=0., k=.012, zlo=.0): R = poly(pts, r); return lambda P: smax(smax(front_(P) - out + .65 * np.clip(P[:, 1] - 1.768, 0, 1), R(XY(P)), k), zlo - P[:, 2], .004)
fringe = [lock([(-.100, 1.812), (-.112, 1.676), (-.186, 1.652), (-.206, 1.730), (-.170, 1.800)], .006, .002),
          lock([(-.094, 1.806), (-.073, 1.678), (.047, 1.686), (.036, 1.816), (-.03, 1.85)], .006, .009),
          lock([(.044, 1.812), (.072, 1.690), (.148, 1.682), (.166, 1.740), (.120, 1.810)], .006, .003)]
def side(s):
    """鬓角：贴着头侧面的一片，前头收成一个尖，扫到脸颊上"""
    o = supe((0, 1.652, .000), (.244, .226, .224), (2.3, 2.1, 2.3)); R = poly([(.115, 1.815), (.168, 1.700), (.166, 1.630), (.146, 1.572), (.100, 1.524), (.178, 1.548), (.244, 1.600), (.296, 1.662), (.330, 1.750), (.260, 1.825)], .006)
    return lambda P: smax(smax(o(P) + .30 * np.clip(P[:, 1] - 1.755, 0, 1), R(np.c_[np.arctan2(P[:, 0] * s, P[:, 2] + .02) * .2, P[:, 1]]), .014), skull(P) * -1 - .030, .010)
sides = [side(1), side(-1)]
TAIL = np.array([[.148, 1.822, -.030, .046], [.192, 1.866, -.036, .074], [.262, 1.856, -.044, .096], [.334, 1.782, -.052, .096], [.372, 1.684, -.056, .074], [.342, 1.598, -.052, .045], [.284, 1.578, -.044, .019], [.243, 1.603, -.038, .002]])
tail = both(sweep(TAIL, 40, flat=(V(0, 0, 1), .86), k=0)); tie = both(turned(supe((0, 0, 0), (.030, .072, .066), 2.3), (.156, 1.834, -.031), nz(V((.80, .60, -.05), (-.60, .80, 0), (.04, .03, 1)))))
def pin(f, x, y, turn, out):
    """别在头发上：找到表面上那一点，顺着表面的朝向立一块板"""
    z = np.linspace(.30, 0, 600); P = np.c_[np.full(600, x), np.full(600, y), z]; p = P[np.argmax(f(P) < 0)]; n = nz(grad(f, p[None]))[0]; a = nz(np.cross(V(0, 1, 0), n)); b = np.cross(n, a); c, s = np.cos(turn), np.sin(turn); return p + n * out, np.stack([a * c + b * s, b * c - a * s, n])
CLIP = turned(lambda P: smax(star((0, 0), .060, 0, .54, .007)(P[:, :2]), np.abs(P[:, 2]) - .013, .011), *pin(fringe[0], -.146, 1.768, .16, .010))

PIECES = {
    'fringe0': (big(fringe[0]), *HEADBOX((-.28, 1.50, -.03), (.28, 1.92, .27)), .0050, 900), 'fringe1': (big(fringe[1]), *HEADBOX((-.28, 1.50, -.03), (.28, 1.92, .27)), .0050, 1100), 'fringe2': (big(fringe[2]), *HEADBOX((-.28, 1.50, -.03), (.28, 1.92, .27)), .0050, 900),
    'side0': (big(sides[0]), *HEADBOX((-.03, 1.48, -.16), (.29, 1.92, .27)), .0050, 1500), 'side1': (big(sides[1]), *HEADBOX((-.29, 1.48, -.16), (.03, 1.92, .27)), .0050, 1500),
    'clip': (big(CLIP), *HEADBOX((-.26, 1.66, .02), (-.03, 1.88, .27)), .0036, 700), 'cap': (big(cap), *HEADBOX((-.29, 1.39, -.29), (.29, 1.92, .27)), .0068, 3600), 'tail': (big(tail), *HEADBOX((-.49, 1.53, -.18), (.49, 2.0, .10)), .0064, 7000), 'tie': (big(tie), *HEADBOX((-.27, 1.72, -.13), (.27, 1.94, .07)), .0050, 1100),
}


HAIR = list(PIECES)
def raw(name): f, lo, hi, h, _ = PIECES[name]; return nets(f, lo, hi, h * FINE)
def shapes(names, tag):
    with ProcessPoolExecutor(3) as pool: got = dict(zip(names, pool.map(raw, names)))
    os.makedirs(f'{WORK}/{tag}', exist_ok=True); m = fewer({k: (v[0], v[2]) for k, v in got.items()}, {k: PIECES[k][4] for k in names}, f'{WORK}/{tag}'); return {k: settle(PIECES[k][0], *m[k]) for k in names}
def project(line, X):
    """离曲线最近的地方：走到几成（0…1）、在曲线外侧多远"""
    best = np.full(len(X), 1e9); s = np.zeros(len(X)); off = np.zeros(len(X)); n = len(line) - 1
    for i in range(n):
        d = line[i + 1] - line[i]; t = np.clip((X - line[i]) @ d / (d @ d), 0, 1); q = X - line[i] - t[:, None] * d; l = ln(q); m = l < best; best[m] = l[m]; s[m] = (i + t[m]) / n; off[m] = q[m] @ np.cross(nz(d), V(0, 0, 1))
    return s, off
def classic(only):
    """最早做的两款：洋娃娃刘海、冲天双马尾。形状定了，不再改"""
    t0 = time.time(); M = shapes(HAIR, 'hair'); every = [big(f) for f in (cap, *fringe, *sides, tail, tie, skull)] + [shirt]; os.makedirs(f'{OUT}/hair', exist_ok=True); lite = None if DRAFT else .34
    def ao(X, N):
        o = np.zeros(len(X))
        for d, k in ((.012, .7), (.03, .7), (.07, .5)): o += k * np.clip(1 - np.min([f(X + N * d) for f in every], 0) / d, 0, 1.2)
        return np.clip(.6 - .30 * np.clip(o - .25, 0, 2), .05, .6)
    def done(X, N, T, W, line=1.): P = np.zeros((len(X), 4)); P[:, 1] = ao(X, N); P[:, 2] = open_(lambda Q: np.min([f(Q) for f in every], 0), X, N); return X, N, T, P, np.full(len(X), line), W
    def both_(ps): n = np.cumsum([0] + [len(p[0]) for p in ps]); return tuple(np.concatenate([p[i] + n[j] if i == 2 else p[i] for j, p in enumerate(ps)]) for i in range(6))
    one = lambda k, line, wide=1: done(*M[k], np.eye(wide)[np.zeros(len(M[k][0]), int)], line)
    b = [dict(name='Head', parent=-1, at=A['Head'].round(5).tolist())]
    if 'front-doll' in only: print('front-doll', pack(f'{OUT}/hair/front-doll.bin', dict(bones=b, moving=1), dict(hair=both_([one(k, .85) for k in ('fringe0', 'fringe1', 'fringe2', 'side0', 'side1')]), clip=one('clip', .8)), lite))
    # 马尾：发圈里面那一截跟着头，外面三节会甩
    links = []; bones = list(b); line = grow(curve(TAIL, 40)[:, :3]); at_ = V(5, 14, 23, 33); stops = line[at_.astype(int)]
    for s, x in (('a', 1), ('b', -1)):
        first = len(bones); bones += [dict(name=f'{s}{i}', parent=0 if not i else first + i - 1, at=(stops[i] * V(x, 1, 1)).round(5).tolist()) for i in range(3)]; links.append(dict(bones=[first, first + 1, first + 2], end=(stops[3] * V(x, 1, 1)).round(5).tolist(), radius=[0, .03, .03, .02], speed=34., damp=.45, air=.35))
    X, N, T = M['tail']; s, off = project(line, np.c_[np.abs(X[:, 0]), X[:, 1:]]); k = np.interp(s * 39, at_, [0, 1, 2, 3]) - .5; W = np.zeros((len(X), 7)); base = np.where(X[:, 0] > 0, 1, 4); r = np.arange(len(X)); j = np.clip(np.floor(k).astype(int), 0, 1); f = np.clip(k - j, 0, 1); own = sm((s - .06) / .14); W[r, base + j] += (1 - f) * own; W[r, base + j + 1] += f * own; W[:, 0] = 1 - own
    sign = np.sign(off[np.argmax(np.abs(X[:, 0]))]); a, tip = split(X, N, T, W, s - .65 + 1.3 * off * sign)
    if 'back-horns' in only: print('back-horns', pack(f'{OUT}/hair/back-horns.bin', dict(bones=bones, moving=1, links=links), dict(hair=both_([one('cap', 1., 7), done(*a)]), tip=done(*tip), tie=one('tie', .9, 7)), lite), f'{time.time() - t0:.0f} 秒')



# ———— 新的一套。头上的位置写成 (方位, 仰角, 离头皮多高)：方位 0 是正前、90 是自己的左耳、180 是后脑勺，仰角 90 是头顶；高和粗细都是厘米
_az, _el = np.meshgrid(np.radians(np.arange(-180, 181, 2.)), np.radians(np.arange(-90, 91, 2.)), indexing='ij'); _D = np.stack([np.sin(_az) * np.cos(_el), np.sin(_el), np.cos(_az) * np.cos(_el)], -1).reshape(-1, 3); _lo, _hi = np.zeros(len(_D)), np.full(len(_D), .4)
for _ in range(30): _m = (_lo + _hi) / 2; _in = skull(HC + _D * _m[:, None]) < 0; _lo, _hi = np.where(_in, _m, _lo), np.where(_in, _hi, _m)
RAD = spline_filter(np.pad(_lo.reshape(_az.shape), ((8, 8), (0, 0)), mode='reflect'), order=3, mode='nearest')
DOME = lambda el: .024 * sm((el - 38) / 50)   # 头顶上的头发厚一点，圆起来；所有写成方位仰角的点都跟着抬
def polar(P):
    q = P - HC; r = ln(q) + 1e-9; return np.degrees(np.arctan2(q[:, 0], q[:, 2])), np.degrees(np.arcsin(np.clip(q[:, 1] / r, -1, 1))), r
def radius(az, el): return map_coordinates(RAD, [(az + 180) / 2 + 8, (el + 90) / 2], order=3, mode='nearest', prefilter=False)
def on(az, el, h):
    a, e = np.radians(az), np.radians(el); az = (az + 180) % 360 - 180; return HC + V(np.sin(a) * np.cos(e), np.sin(e), np.cos(a) * np.cos(e)) * (radius(V(az), V(el))[0] + h / 100 + DOME(el))


class Lock:
    """一块胖锁：沿一条线，开头圆、中间最胖、末尾收成尖。
    pts：头上的位置（方位, 仰角, 高），也可以直接给坐标（V(x, y, z)，米）；wide 半宽、thick 半厚（厘米）；fat 走到几成最胖；end 末尾留几成粗（0 是尖）；
    tip：从几成开始是发梢；roll：绕自己拧多少度；chain：跟哪条骨头链；wrap：横截面顺着头弯多少"""
    def __init__(s, pts, wide, thick=None, fat=.36, end=0., tip=.70, roll=0., chain=None, part='hair', root=.0, n=14, m=12, line=1., sharp=1.7, out=None, wrap=None):
        s.wrap = (1.7 if out is None else 0.) if wrap is None else wrap; s.part, s.tip, s.chain, s.n, s.m, s.line = part, tip, chain, n, m, line; C = np.array([p if isinstance(p, np.ndarray) else on(*p) for p in pts], float); s.C = curve(C, 60); w, h = wide / 100, (thick if thick is not None else wide * .62) / 100
        t = np.linspace(0, 1, 60); a = np.clip(t / fat, 0, 1); b = np.clip((t - fat) / (1 - fat), 0, 1); up = root + (1 - root) * np.sqrt(np.clip(1 - (1 - a) ** 2, 0, 1)); down = end + (1 - end) * (1 - b ** sharp)
        if end: down = down * np.sqrt(np.clip(1 - np.clip((t - .93) / .07, 0, 1) ** 2, 0, 1))
        s.r = np.where(t < fat, up, down); D = nz(np.gradient(s.C, axis=0)); O = s.C - (HC - V(0, .03, 0)) if out is None else np.tile(np.asarray(out, float), (60, 1)); N = nz(O - (O * D).sum(1)[:, None] * D); S = np.cross(D, N)
        c, k = np.cos(np.radians(roll)), np.sin(np.radians(roll)); s.N, s.S = N * c + S * k, S * c - N * k; s.D, s.w, s.h = D, w, h; s.mid = s.C.mean(0); s.far = ln(s.C - s.mid).max() + max(w, h)
    def __call__(s, P):
        out = ln(P - s.mid) - s.far; m = out < .04
        if m.any():
            Q = P[m]; best = np.full(len(Q), 1e9)
            for i in range(0, 57, 3):
                j = min(i + 3, 59); a, b = s.C[i], s.C[j]; d = b - a; t = np.clip((Q - a) @ d / (d @ d + 1e-12), 0, 1)[:, None]; q = Q - a - t * d; N = s.N[i] * (1 - t) + s.N[j] * t; S = s.S[i] * (1 - t) + s.S[j] * t; r = np.maximum(s.r[i] + (s.r[j] - s.r[i]) * t[:, 0], .02)
                x, y0 = (q * S).sum(1), (q * N).sum(1); y = y0 + s.wrap * x * x; z = np.sqrt(np.maximum((q * q).sum(1) - x * x - y0 * y0, 0)); u = np.sqrt((x / s.w) ** 2 + (y / s.h) ** 2 + (z / s.h) ** 2) / r; e = (u - 1) * min(s.w, s.h) * r
                if not i: e = np.maximum(e, (a - Q) @ nz(d))   # 发根那头是平的，不往后多算
                best = np.minimum(best, e)
            out[m] = best
        return out
    def mesh(s):
        t = np.linspace(0, 1, s.n + 1); t = np.sort(np.r_[t[1:-1], .03, .975]); g = np.arange(60) / 59; at = lambda F, t: np.stack([np.interp(t, g, F[:, k]) for k in range(3)], 1); a = np.arange(s.m) * 2 * np.pi / s.m
        def X(t, a): r = np.interp(t, g, s.r)[:, None]; x = r * np.cos(a)[:, None] * s.w; return at(s.C, t) + x * at(s.S, t) + (r * np.sin(a)[:, None] * s.h - s.wrap * x * x) * at(s.N, t)
        tt, aa = np.repeat(t, s.m), np.tile(a, len(t)); P = X(tt, aa); N = nz(np.cross(X(tt, aa + .02) - X(tt, aa - .02), X(np.minimum(tt + .012, 1), aa) - X(np.maximum(tt - .012, 0), aa))); k = len(t)
        i = np.arange((k - 1) * s.m); j = i // s.m * s.m + (i + 1) % s.m; T = np.concatenate([np.stack([i, j, i + s.m], 1), np.stack([j, j + s.m, i + s.m], 1)]); A, B = len(P), len(P) + 1; r = np.arange(s.m); r2 = (r + 1) % s.m; T = np.concatenate([T, np.stack([r2, r, r * 0 + A], 1), np.stack([r + (k - 1) * s.m, r2 + (k - 1) * s.m, r * 0 + B], 1)])
        P = np.concatenate([P, s.C[:1], s.C[-1:]]); N = np.concatenate([N, -s.D[:1], s.D[-1:]]); t = np.r_[tt, 0, 1]; ang = np.r_[np.cos(aa), 0, 0]
        c = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]); T = T[ln(c) > 1e-10]; c = c[ln(c) > 1e-10]
        if (N * (P - at(s.C, t))).sum() < 0: N = -N
        if (c * N[T].sum(1)).sum() < 0: T = T[:, ::-1]
        return P, N, T, t, ang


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
def scalps(items):
    """头皮层：取细网格 → Blender 省三角形。形状没变就用上次的"""
    os.makedirs(f'{WORK}/scalp', exist_ok=True); need = {s.key: s for s in items if not os.path.exists(f'{WORK}/scalp/{s.key}.npz')}
    if need:
        m = fewer({k: s.fine() for k, s in need.items()}, {k: s.goal for k, s in need.items()}, f'{WORK}/scalp')
        for k, s in need.items(): X, N, T = settle(s, *m[k]); c = np.cross(X[T[:, 1]] - X[T[:, 0]], X[T[:, 2]] - X[T[:, 0]]); T = T if (c * N[T].sum(1)).sum() > 0 else T[:, ::-1]; np.savez(f'{WORK}/scalp/{k}.npz', X=X, N=N, T=T)


# ———— 会甩的骨头链
class Chain:
    def __init__(s, pts, radius, speed=30., damp=.45, air=.4): s.P = np.asarray(pts, float); s.radius, s.speed, s.damp, s.air = radius, speed, damp, air
    def along(s, X):
        """每个点走到第几节（0 是发根那一点）"""
        best = np.full(len(X), 1e9); out = np.zeros(len(X))
        for i in range(len(s.P) - 1): d = s.P[i + 1] - s.P[i]; t = np.clip((X - s.P[i]) @ d / (d @ d), 0, 1); l = ln(X - s.P[i] - t[:, None] * d); m = l < best; best[m] = l[m]; out[m] = i + t[m]
        return out


MIR = lambda pts: [p * V(-1, 1, 1) if isinstance(p, np.ndarray) else (-p[0], *p[1:]) for p in pts]
def pair(pts, *a, **k):
    """左右各一块"""
    c = k.pop('chain', None); c = c if isinstance(c, tuple) else (c, c); return [Lock(pts, *a, chain=c[0], **k), Lock(MIR(pts), *a, chain=c[1], **k)]


def bare(parts):
    """从头里往外看，发际线里面有几个方向碰不到头发（漏头皮）"""
    X = np.concatenate([v[0][v[2]] for v in parts.values()]).astype(np.float32) - HC.astype(np.float32); az, el = np.meshgrid(np.arange(-180, 180, 2.), np.arange(-60, 90, 2.)); az, el = az.ravel(), el.ravel(); k = np.random.default_rng(1).random(len(az)) < np.cos(np.radians(el)); az, el = az[k], el[k]; k = Scalp(HAIRLINE).inside(az, el) > 3.5; az, el = np.radians(az[k]), np.radians(el[k])
    D = np.stack([np.sin(az) * np.cos(el), np.sin(el), np.cos(az) * np.cos(el)], 1).astype(np.float32); a, b, c = X[:, 0], X[:, 1], X[:, 2]; n1, n2, n3 = np.cross(a, b), np.cross(b, c), np.cross(c, a); hit = np.zeros(len(D), bool)
    for i in range(0, len(D), 500): d = D[i:i + 500]; u, v, w = d @ n1.T, d @ n2.T, d @ n3.T; hit[i:i + 500] = ((((u > -1e-9) & (v > -1e-9) & (w > -1e-9)) | ((u < 1e-9) & (v < 1e-9) & (w < 1e-9))) & (d @ (a + b + c).T > 0)).any(1)
    return int((~hit).sum())
MOST = dict(fron=4500, back=9000)   # 全档最多几个三角形
def make(name, over=1.):
    """把一款拼好、上遮蔽、挂骨头、打包"""
    t0 = time.time(); items = STYLES[name](); chains = []; X_, parts = [], {}
    for it in items:
        if it.chain is not None and it.chain not in chains: chains.append(it.chain)
    every = [i for i in items if i.part != 'top']; bones = [dict(name='Head', parent=-1, at=A['Head'].round(5).tolist())]; links = []; first = {}
    for c in chains:
        first[id(c)] = len(bones); k = len(c.P) - 1; g = grow(c.P); bones += [dict(name=f'c{len(links)}{i}', parent=0 if not i else len(bones) + i - 1, at=g[i].round(5).tolist()) for i in range(k)]; links.append(dict(bones=list(range(first[id(c)], first[id(c)] + k)), end=g[k].round(5).tolist(), radius=[0, *[r / 100 for r in c.radius]], speed=c.speed, damp=c.damp, air=c.air))
    if not DRAFT or 'fine' in sys.argv:   # 面数有富余就把锁切得更细，轮廓更圆
        rough = sum(2 * i.n * i.m for i in items if isinstance(i, (Lock, Ball))) * .78 + sum(i.goal for i in items if isinstance(i, (Scalp, Solid))) * .7; k = float(np.clip(np.sqrt((MOST[name[:4]] * .95) / rough), .7, 1.5)) * over
        for i in items:
            if isinstance(i, (Lock, Ball)): i.n, i.m = round(i.n * k), round(i.m * k)
    B_ = len(bones); base = Scalp(HAIRLINE) if name.startswith('front') else None
    def near(P, but=None): return np.min([f(P) for f in (*[e for e in every if e is not but], skull, *([base] if base else []))], 0)
    for it in items:
        if isinstance(it, (Scalp, Solid)): z = np.load(f'{WORK}/scalp/{it.key}.npz'); X, N, T = z['X'], z['N'], z['T']; t = ang = np.zeros(len(X)); line = .8
        else: X, N, T, t, ang = it.mesh(); line = it.line
        # 埋在别的头发里、整片都看不见的三角形不要
        hid = near(X, it) < (-.012 if isinstance(it, (Scalp, Solid)) else -.0035); k_ = np.flatnonzero(hid[T].all(1)); Y = X[T[k_]]; k_ = k_[(near(np.concatenate([Y.mean(1), (Y[:, 0] + Y[:, 1]) / 2, (Y[:, 1] + Y[:, 2]) / 2, (Y[:, 2] + Y[:, 0]) / 2]), it).reshape(4, -1) < -.002).all(0)] if len(k_) else k_; T = np.delete(T, k_, 0)
        if not len(T): continue
        W = np.zeros((len(X), B_))
        if it.chain is None: W[:, 0] = 1
        else: k = len(it.chain.P) - 1; u = it.chain.along(X); b = first[id(it.chain)]; v = u - .5; j = np.floor(v).astype(int); f = v - j; own = sm(u / .5); r = np.arange(len(X)); W[r, b + np.clip(j, 0, k - 1)] += (1 - f) * own; W[r, b + np.clip(j + 1, 0, k - 1)] += f * own; W[:, 0] += 1 - own
        u_, k_ = np.unique(T, return_inverse=True); X, N, W, t, ang, T = X[u_], N[u_], W[u_], t[u_], ang[u_], k_.reshape(-1, 3)
        def put_(part, X, N, T, W):
            if not len(T): return
            o = np.zeros(len(X)); every_ = near if it.part != 'top' else (lambda P: np.minimum(near(P), it(P)))
            for d, w in ((.012, .7), (.03, .7), (.07, .5)): o += w * np.clip(1 - every_(X + N * d) / d, 0, 1.2)
            P = np.zeros((len(X), 4)); P[:, 1] = np.clip(.6 - .30 * np.clip(o - .25, 0, 2), .05, .6); P[:, 2] = open_(every_, X, N); parts.setdefault(part, []).append((X, N, T, P, np.full(len(X), line), W))
        if getattr(it, 'dip', None): lo, hi = split(X, N, T, W, it.dip(X)); put_('hair', *lo); put_('tip', *hi)
        elif it.tip and it.tip < 1 and it.part == 'hair': lo, hi = split(X, N, T, W, t - it.tip - .10 * ang); put_('hair', *lo); put_('tip', *hi)
        else: put_(it.part, X, N, T, W)
    def all_(ps): n = np.cumsum([0] + [len(p[0]) for p in ps]); return tuple(np.concatenate([p[i] + n[j] if i == 2 else p[i] for j, p in enumerate(ps)]) for i in range(6))
    out = {k: all_(parts[k]) for k in ('hair', 'tip', 'tie', 'clip', 'under', 'top') if k in parts}; holes = 0 if DRAFT or name.startswith('front') else bare({k: v for k, v in out.items() if k != 'top'}); out = {k: (grow(v[0]), *v[1:]) for k, v in out.items()}; os.makedirs(f'{OUT}/hair', exist_ok=True)
    n_ = sum(len(v[2]) for v in out.values())
    if not DRAFT and n_ > MOST[name[:4]] and over > .6: return make(name, over * np.sqrt(MOST[name[:4]] * .96 / n_))
    kb, info = pack(f'{OUT}/hair/{name}.bin', dict(bones=bones, moving=1, links=links), out, None if DRAFT else .34); return name, kb, sum(i[1] for i in info.values()), {k: i[1] for k, i in info.items()}, '' if DRAFT or name.startswith('front') else f'漏 {holes}', round(time.time() - t0, 1)

# ———— 款式。每款几行：头皮一层 + 几块胖锁
HAIRLINE = [(0, 40), (30, 41), (48, 34), (57, 16), (64, -8), (69, -20), (75, -14), (84, -6), (106, -8), (118, -30), (136, -42), (180, -46)]
STYLES = {}
def style(name):
    def add(f): STYLES[name] = f; return f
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
_edge = PchipInterpolator(*np.array(HAIRLINE, float).T); edge_of = lambda az: float(_edge(abs((az + 180) % 360 - 180)))
def pull(to, n=10, turn=0., wide=6.2, thick=2.7, lift=.9, half=0, far=128, skip=()):
    """往一个地方梳：绕着 to 一圈分 n 块，每块从发际线收进来。half=±1：只管左边或右边，到中缝为止"""
    t = nz(np.asarray(to, float) - HC); a = nz(np.cross(t, V(0, 1, 0) if abs(t[1]) < .9 else V(1, 0, 0))); b = np.cross(t, a); o = []
    for i in range(n):
        if i in skip: continue
        g = np.radians(turn + i * 360 / n); e = a * np.cos(g) + b * np.sin(g); th = 12
        for th in range(12, far):
            d = t * np.cos(np.radians(th)) + e * np.sin(np.radians(th)); az, el = np.degrees(np.arctan2(d[0], d[2])), np.degrees(np.arcsin(d[1]))
            if el < edge_of(az) + 4 or (half and d[0] * half < .03): break
        if th < 26: continue
        k = min(1., (th + 25) / 100); P = []
        for f, h in ((1, .2), (.72, lift), (.42, lift + .2), (.10, lift + .4)): d = t * np.cos(np.radians(th * f)) + e * np.sin(np.radians(th * f)); P.append((np.degrees(np.arctan2(d[0], d[2])), np.degrees(np.arcsin(d[1])), h))
        o.append(Lock(P, wide * k, thick * (.6 + .4 * k), fat=.42, tip=None, root=.3, end=.22, m=10))
    return o
def parted(to, x, lift=.9):
    """中缝分两边：从中线（额头→头顶→后颈）一条一条斜着梳到一侧的发圈"""
    return [Lock(arc((x * a, e), to, (.3, lift + .3, lift + .5, lift + .5)), w, 2.9, fat=.24, tip=None, root=.55, end=.20, m=11, sharp=1.4) for a, e, w in ((5, 45, 5.6), (9, 68, 6.0), (150, 87, 6.2), (174, 60, 6.4), (176, 33, 6.4), (176, 6, 6.4), (175, -20, 6.0), (167, -40, 4.8), (46, 38, 5.2), (62, 5, 4.2))]
def back_top(h=2.2):
    """没有刘海的时候，额头上面这几块往后梳"""
    return [Lock(arc((a, 43 - abs(a) * .12), (180 if not a else 180 - a * .6, 84), (.4, h, h + .4, h - .8)), 5.6, 2.8, fat=.4, tip=None, root=.35, part='top', m=10) for a in (0, -30, 30, -56, 56)]
WH = (180, 84)   # 发旋：头顶稍微偏后，锁都从这儿往外长
def whorl(rows, **k):
    """从发旋往四周长：rows = [(方位, 结束仰角, 中间多高, 发梢多高, 半宽)…]"""
    return [Lock([(*WH, .8), (az, 74 - (74 - el) * .36, h), (az, 74 - (74 - el) * .74, h), (az, el, flick)], w, w * .62, **k) for az, el, h, flick, w in rows]
def tuft(az, el0, el1, h, flick, w, lean=0., **k): return Lock([(az, el0 + 8 if el0 > 70 else el0, 1.), (az + lean * .3, el0 - (el0 - el1) * .4, h), (az + lean * .7, el0 - (el0 - el1) * .78, h), (az + lean, el1, flick)], w, k.pop('thick', w * .62), **k)
ring_ = lambda c, d, r, w: Ball(c, (r, r * w, r), np.stack([nz(np.cross(d, V(.3, .1, 1))), nz(np.asarray(d, float)), nz(np.cross(np.cross(d, V(.3, .1, 1)), d))]), 'tie', n=8, m=14)   # 发圈：扁球，d 是头发穿过去的方向
def bun(c, r, turn=0., up=(0, 1, 0)):
    """丸子：一颗球，外面盘着几块胖锁"""
    c, u = np.asarray(c, float), nz(np.asarray(up, float)); a = nz(np.cross(u, V(0, 0, 1) if abs(u[2]) < .9 else V(1, 0, 0))); b = np.cross(u, a); o = [Ball(c, r * .92, n=8, m=12)]
    for i in range(3):
        g = np.radians(turn + i * 120 + np.linspace(0, 185, 6)); e = np.radians(np.linspace(-38, 62, 6)); P = [c + ((a * np.cos(x) + b * np.sin(x)) * np.cos(y) + u * np.sin(y)) * r * .0088 for x, y in zip(g, e)]; o.append(Lock(P, r * .52, r * .30, fat=.45, tip=.72, out=None, n=12, m=10, root=.2)); L_ = o[-1]; O = L_.C - c; L_.N = nz(O - (O * L_.D).sum(1)[:, None] * L_.D); L_.S = np.cross(L_.D, L_.N)
    return o
def plait(pts, w0, w1, knots, chain=None, out=(0, 0, -1)):
    """辫子：一节一节，左右两瓣交叉压着，末尾一个发圈、一撮发梢"""
    Q = curve(np.array(pts, float), 80); o = []; D = nz(np.gradient(Q, axis=0)); out = nz(np.asarray(out, float)); at = lambda t: V(*[np.interp(t, np.linspace(0, 1, 80), Q[:, k]) for k in range(3)])
    end = .82
    for i in range(knots * 2):   # 一左一右错开半节，每瓣从外侧往中间压过去
        x = 1 if i % 2 else -1; t0, t1 = i / 2 / knots * end - .02, (i / 2 + 1.25) / knots * end; w = (w0 + (w1 - w0) * i / max(1, knots * 2 - 1)) / 100; t0 = max(t0, 0); d = nz(at(min(1, t1)) - at(t0)); n = nz(out - (out @ d) * d); q = np.cross(d, n)
        o.append(Lock([at(t0) + q * x * w * .42 - n * w * .15, at(t0 * .55 + t1 * .45) + q * x * w * .62 + n * w * .22, at(t0 * .15 + t1 * .85) - q * x * w * .05 + n * w * .30, at(t1) - q * x * w * .42 + n * w * .02], w * 72, w * 62, fat=.42, tip=None, out=n, chain=chain, n=8, m=9, root=.3, end=.15))
    p, d = at(end + .015), nz(at(1.) - at(end)); o.append(ring_(p, d, w1 * .72, .55)); o[-1].chain = chain; o.append(Lock([at(end), at(end + .08), at(1.)], w1 * 1.05, w1 * .8, fat=.4, tip=.35, chain=chain, n=9, m=10, root=.3, out=out)); return o


# —— 刘海
@style('front-crumb')
def _(): return [tuft(-10, 78, 15, 5.0, 2.4, 5.0, 5), tuft(14, 78, 10, 5.2, 2.6, 5.2, 6), tuft(-33, 76, 10, 5.0, 2.4, 4.8, 5), tuft(38, 76, 16, 5.0, 2.6, 4.8, 4), tuft(-56, 72, 14, 4.6, 2.6, 4.6, 2), tuft(60, 72, 2, 4.8, 2.6, 4.8, 3), tuft(-76, 68, -6, 4.4, 2.6, 4.6, 4)]
@style('front-airy')
def _(): return [tuft(-24, 78, 13, 3.8, 2.2, 3.0, 8), tuft(-8, 79, 9, 3.9, 2.2, 2.9, 5), tuft(8, 79, 12, 3.9, 2.2, 2.8, -4), tuft(24, 78, 9, 3.8, 2.2, 3.0, -8), *pair([(48, 74, 2), (50, 48, 4.2), (54, 14, 3.6), (57, -30, 2.4)], 4.0, 2.6), *pair([(74, 68, 2), (76, 42, 4.4), (74, 12, 3.6), (68, -14, 2.4)], 4.6, 2.8)]
@style('front-blunt')
def _(): return [*[Lock([(a * .6, 87, 1.), (a, 54, 4.4), (a, 30, 4.8), (a, 13.5, 3.6)], 6.4, 2.8, fat=.55, end=.88, tip=None) for a in (0, -31, 31)], Lock([(75, 85, 1.), (62, 46, 5.2), (64, 6, 6.6), (66, -36, 9.0)], 6.4, 3.0, fat=.6, end=.92, tip=None), Lock([(-60, 86, 1.6), (-54, 48, 6.4), (-60, 6, 8.0), (-64, -44, 11.0)], 6.0, 3.0, fat=.6, end=.92, part='tip')]
@style('front-mshape')
def _(): return [Lock([(-60, 88, 1.), (-11, 58, 5.0), (-7, 30, 4.4), (2, 3, 2.4)], 4.4, 3.0), Lock([(60, 88, 1.), (14, 58, 5.0), (13, 32, 4.4), (4, 12, 2.6)], 4.4, 3.0), *pair([(70, 87, 1.), (36, 58, 5.2), (43, 34, 5.0), (52, 12, 2.8)], 6.0, 3.4), *pair([(95, 84, 1.), (70, 46, 5.0), (70, 14, 4.2), (64, -16, 2.6)], 5.6, 3.0)]
@style('front-wings')
def _(): return [*pair([(170, 86, .8), (12, 62, 7.4), (32, 40, 8.8), (56, 20, 9.4), (76, 6, 11.5), (90, 0, 16.5), (96, 3, 22.0)], 7.4, 4.4, fat=.50, n=22, sharp=1.6), *pair([(120, 82, 1.), (64, 48, 5.4), (70, 16, 5.0), (78, -12, 5.0), (92, -20, 8.6)], 6.4, 3.4, fat=.48, tip=None)]
@style('front-curtain')
def _(): return [*pair([(170, 86, .8), (12, 62, 6.6), (32, 38, 7.8), (54, 10, 7.2), (60, -24, 3.6)], 7.0, 4.0, fat=.50), *pair([(120, 82, 1.), (68, 48, 4.8), (71, 14, 4.6), (70, -24, 3.6), (64, -42, 2.6)], 5.8, 3.0, fat=.45)]
@style('front-comma')
def _(): return [Lock([(-120, 86, 1.), (-32, 58, 6.0), (-24, 30, 6.4), (-8, 9, 5.0), (7, 9, 3.4)], 6.8, 4.0, fat=.42, n=17), Lock([(120, 86, 1.), (20, 60, 6.6), (35, 36, 6.2), (50, 16, 3.4)], 6.8, 3.8), Lock([(-110, 80, 1.), (-66, 48, 5.4), (-62, 20, 4.8), (-52, -2, 2.6)], 5.6, 3.2), Lock([(110, 80, 1.), (68, 46, 5.6), (70, 16, 4.8), (64, -8, 2.8)], 6.0, 3.4)]
@style('front-side')
def _(): return [Lock([(-40, 66, 1.8), (-18, 56, 5.8), (14, 38, 6.0), (44, 14, 3.4)], 6.2, 3.6, fat=.45), Lock([(-120, 80, 1.), (0, 70, 6.2), (36, 46, 6.4), (62, 8, 4.8), (68, -14, 3.0)], 6.2, 3.8, fat=.45), Lock([(-44, 58, 1.6), (-28, 44, 4.6), (-6, 27, 4.8), (16, 15, 2.6)], 4.4, 2.8, fat=.45), Lock([(-120, 74, 1.), (-68, 48, 4.8), (-70, 20, 4.4), (-66, -10, 2.6)], 5.4, 3.2)]
@style('front-sweep')
def _(): return [Lock([(-30, 70, 1.8), (2, 60, 7.4), (30, 40, 8.6), (54, 16, 8.4), (72, -8, 9.0), (84, -20, 13.0), (92, -18, 18.5)], 6.0, 3.6, fat=.42, part='tip', n=22, sharp=1.4), Lock([(-120, 80, 1.), (20, 74, 7.0), (52, 50, 6.8), (72, 10, 5.4), (76, -26, 3.6)], 6.6, 3.6, fat=.48, tip=None), Lock([(8, 62, 1.6), (-16, 50, 5.6), (-34, 34, 5.8), (-48, 14, 3.0)], 5.6, 3.4, fat=.46, tip=None), Lock([(-60, 70, 1.), (-64, 44, 5.8), (-74, 20, 6.0), (-86, 4, 9.0), (-92, 8, 14.0)], 5.6, 3.4, fat=.44, tip=None, sharp=1.5)]
@style('front-tendrils')
def _(): return [*pair([(170, 86, .8), (24, 62, 3.4), (50, 38, 3.8), (72, 14, 3.0)], 6.6, 2.6, fat=.45, tip=None), *pair([(12, 62, 1.6), (30, 42, 4.6), (50, 16, 5.0), (58, -20, 4.6), (52, -52, 3.4), (58, -66, 4.4)], 3.0, 2.4, fat=.45)]
@style('front-crop')
def _(): return [*[tuft(a, 74, e, 3.6, 2.4, 3.7, l, thick=2.7, n=10, m=10) for a, e, l in ((0, 27, 5), (-20, 30, 4), (20, 25, 5), (-40, 24, 4), (40, 27, 3), (-58, 14, 3), (58, 12, 2))], *[tuft(a, 84, 46, 4.8, 4.4, 4.0, l, thick=2.8, n=10, m=10) for a, l in ((-12, 6), (24, 6), (-44, 4))]]
@style('front-spiky')
def _(): return [*[Lock([on(a0, e0, .3), on(a0, e0, 7.0), on((a0 + a1) / 2, (e0 + e1) / 2, h * .62), on(a1, e1, h)], w, w * .78, fat=.30, sharp=1.35, tip=.56, n=17) for a0, e0, a1, e1, h, w in ((14, 60, 6, 74, 27, 9.2), (-40, 48, -62, 54, 25, 8.8), (42, 48, 64, 50, 25, 8.8), (-74, 26, -90, 22, 21, 8.0), (74, 24, 90, 18, 21, 8.0))], Lock([(-20, 62, 1.), (-12, 46, 6.0), (-8, 28, 5.4), (-2, 12, 3.0)], 5.4, 3.4, fat=.42, tip=None), Lock([(24, 62, 1.), (22, 46, 6.0), (24, 28, 5.2), (30, 14, 2.8)], 5.2, 3.4, fat=.42, tip=None), *pair([(60, 54, .8), (58, 34, 4.8), (62, 10, 4.2), (62, -8, 2.6)], 5.0, 3.0, tip=None)]
_quiff = [sweep([[-.010, 1.800, .070, .128], [-.045, 1.915, .070, .132], [-.045, 2.020, .040, .118], [.020, 2.110, .005, .086], [.105, 2.155, -.020, .054], [.170, 2.120, -.035, .026], [.192, 2.075, -.040, .006]], 40, k=.0), sweep([[.110, 1.830, .060, .092], [.175, 1.915, .030, .074], [.235, 1.975, .000, .044], [.292, 1.985, -.020, .008]], 24, k=.0), sweep([[-.120, 1.825, .050, .088], [-.188, 1.880, .020, .064], [-.246, 1.915, -.005, .038], [-.302, 1.965, -.020, .006]], 24, k=.0)]
quiff_f = lambda P: np.maximum(smin(smin(_quiff[0](P), _quiff[1](P), .010), _quiff[2](P), .010), -(skull(P) + .010))
@style('front-pomp')
def _():
    """一整团往上冲、往左耳那边甩的飞机头，一道挑染顺着走"""
    line = curve(np.array([(-.075, 1.800, 0), (-.125, 1.940, 0), (-.095, 2.055, 0), (.010, 2.130, 0), (.110, 2.150, 0), (.175, 2.105, 0)]), 40)[:, :2]
    s = Solid('quiff', quiff_f, (-.32, 1.70, -.16), (.34, 2.24, .27), .0085, 3000); s.dip = lambda X: np.interp(X[:, 1], [1.80, 1.95, 2.12], [.034, .031, .020]) - np.min([ln(X[:, :2] - a) for a in line], 0) - 2. * (X[:, 1] < 1.795); return [s, *pair([(58, 34, .5), (62, 34, 4.0), (76, 36, 5.2), (100, 32, 5.6)], 5.2, 3.2, fat=.42, tip=None)]
@style('front-slick')
def _(): return [Lock(arc((a, edge_of(a) + 1), (180 - a * .55, 62), (.4, 3.2, 3.6, 2.4)), 5.8, 3.0, fat=.40, tip=.80, root=.35) for a in (-52, 52, -27, 27, 0)] + pair([(57, 24, .3), (74, 26, 2.2), (96, 22, 2.6), (118, 16, 3.4)], 4.8, 2.4, fat=.45, root=.3)


@style('front-curls')
def _(): return [
    Lock([(-70, 86, 1.5), (-18, 62, 7.6), (-9, 36, 7.4), (0, 16, 4.6), (5, 9, 3.0)], 7.6, 5.0, fat=.44, sharp=1.9),
    Lock([(80, 82, 1.5), (39, 54, 6.8), (35, 28, 6.6), (20, 5, 4.6), (12, -4, 3.4)], 7.0, 4.6, fat=.44, sharp=1.9),
    Lock([(-80, 78, 1.5), (-52, 48, 6.8), (-46, 28, 5.8), (-35, 12, 2.8)], 5.8, 4.0, fat=.42),
    Lock([(-104, 72, 1.5), (-80, 42, 6.8), (-75, 18, 6.0), (-63, -8, 2.8)], 6.0, 3.8, fat=.42),
    Lock([(104, 74, 1.5), (68, 44, 7.0), (70, 14, 6.0), (60, -14, 2.8)], 6.4, 4.0, fat=.42)]


# —— 后发
@style('back-buzz')
def _(): return [Scalp(HAIRLINE, .9, 4., 'hair', 4200, .25), *[Lock([(a, 30 - i * 3, .75), (a + 5, 16 - i * 3, .75), (a + 2, 1 - i * 2, .75)], .75, .5, fat=.5, part='under', n=10, m=8, line=.2) for i, a in enumerate((88, 98, 108))]]
@style('back-fade')
def _(): return [under(), crown(1.8, [(0, 50), (40, 48), (70, 36), (100, 30), (140, 24), (180, 18)]), *whorl([(180, 20, 4.0, 3.4, 5.6), (138, 26, 4.0, 3.6, 5.4), (-138, 22, 4.0, 3.4, 5.4), (98, 34, 4.2, 3.8, 5.4), (-98, 30, 4.2, 3.6, 5.4), (58, 46, 4.4, 4.0, 5.0), (-58, 44, 4.4, 4.0, 5.0)], tip=.74), *back_top(2.8)]
@style('back-block')
def _(): return [under(), crown(2.2), *[Lock([(*WH, 1.0), (a, 54, 5.8), (a, 30, 6.4), (a, e, 4.6)], w, 3.8, fat=.55, end=.55, tip=.80) for a, e, w in ((180, 6, 7.2), (142, 9, 7.0), (-142, 7, 7.0), (105, 14, 7.0), (-105, 12, 7.0), (72, 20, 6.4), (-72, 20, 6.4))], *back_top(3.2)]
def flat_f(P):
    comb = sum(np.exp(-((P[:, 0] - x) / .0085) ** 2) for x in (-.135, -.045, .045, .135)); return smax(supe((0, 1.808, -.014), (.222, .176, .200), (6, 8, 6))(P) + .012 * comb, 1.725 + .052 * sm((P[:, 2] - .02) / .12) - P[:, 1], .022)
@style('back-flat')
def _(): return [under(.6), Solid('flat', flat_f, (-.26, 1.69, -.25), (.26, 2.02, .22), .0080, 3400)]
@style('back-short')
def _(): return [full(), *whorl([(160, 10, 5.0, 4.0, 6.2), (-160, 14, 5.0, 4.4, 6.2), (118, 8, 5.0, 4.6, 6.0), (-118, 6, 5.0, 4.4, 6.0), (80, 12, 5.0, 4.6, 5.6), (-80, 10, 5.0, 4.4, 5.6), (46, 46, 4.6, 4.4, 5.0), (-46, 44, 4.6, 4.4, 5.0)]), Lock([(184, 34, 1.2), (181, 6, 4.4), (176, -22, 4.2), (166, -45, 5.6)], 7.0, 3.6), *pair([(150, 32, 1.2), (146, 2, 4.4), (139, -22, 4.0), (128, -40, 5.6)], 6.6, 3.4), *pair([(114, 20, 1.2), (112, 4, 4.0), (110, -8, 3.8), (104, -20, 5.4)], 4.6, 2.8, m=10), *back_top()]
@style('back-wolf')
def _(): return [full(), *whorl([(180, 26, 6.0, 9.5, 6.4), (134, 28, 6.0, 9.5, 6.2), (-134, 26, 6.0, 9.5, 6.2), (92, 28, 6.0, 9.0, 6.0), (-92, 30, 6.0, 9.0, 6.0), (54, 46, 5.4, 6.4, 5.0), (-54, 46, 5.4, 6.4, 5.0)]), *pair([(118, 30, 1.4), (112, 6, 5.4), (108, -12, 5.6), (98, -22, 9.0)], 5.2, 3.4), Lock([(176, 26, 1.4), (178, -8, 5.4), at_(178, 15.5, 1.485), at_(180, 15.0, 1.40), at_(188, 18.5, 1.335)], 5.4, 3.4), *pair([(148, 26, 1.4), (146, -8, 5.2), at_(144, 16.5, 1.49), at_(138, 17.0, 1.415), at_(126, 21.5, 1.365)], 5.2, 3.2), *back_top()]
@style('back-mohawk')
def _():
    """一道低鸡冠，中间一条闪电"""
    up = lambda e, h: (0, e, h) if e <= 90 else (180, 180 - e, h); R = ((42, 11, 8.0), (60, 17, 9.0), (84, 18, 9.0), (109, 15, 8.6), (134, 12, 8.0), (158, 10, 7.4), (181, 8, 6.6), (203, 5.5, 5.6))
    return [under(.6), *[Lock([up(e, .3), up(e + 5, h * .45), up(e + 13, h * .85), up(e + 28, h * 1.22)], w * .92, 6.4, fat=.40, sharp=1.4, out=(1, 0, 0), roll=90, tip=None) for e, h, w in R],
        *[Lock([up(e - 3, .6), up(e + 2, h * .62 + 2.4), up(e + 12, h * 1.02 + 2.2), up(e + 27, h * 1.26 + 2.0)], w * .34, 5.0, fat=.42, sharp=1.5, out=(1, 0, 0), roll=90, part='tip') for e, h, w in R]]
@style('back-curls')
def _(): return [under(), crown(),
    Lock([(-100, 72, 2), (-70, 82, 8.5), (60, 84, 12), (72, 64, 14), (70, 54, 16.5)], 7.6, 6.2, fat=.46, tip=.72, n=17),
    *pair([(175, 80, 2), (112, 64, 7.4), (92, 48, 10.5), (83, 40, 15), (80, 42, 20)], 7.6, 5.6, fat=.44, tip=.70, n=17, sharp=1.5),
    *pair([(175, 62, 2), (126, 42, 7.4), (106, 22, 9.4), (96, 12, 13.5), (92, 13, 18.5)], 7.6, 5.2, fat=.44, tip=.70, n=17, sharp=1.5),
    Lock([(160, 78, 2), (174, 50, 8.4), (166, 26, 9.6), (153, 12, 12.5), (142, 9, 17)], 8.2, 5.8, fat=.44, tip=.72, n=17, sharp=1.5),
    Lock([(-172, 56, 2), (-172, 32, 7.4), (-164, 9, 8.4), (-151, -4, 11), (-139, -6, 15.5)], 7.6, 5.2, fat=.44, tip=.72, n=17, sharp=1.5),
    *pair([(152, 32, 1.5), (130, 10, 6.2), (115, -8, 6.4), (104, -15, 9.4), (98, -13, 13.5)], 6.4, 4.4, fat=.44, tip=.70, sharp=1.5),
    Lock([(164, 22, 1.5), (172, 0, 6.4), (180, -20, 6.6), (-170, -31, 9), (-160, -32, 13)], 7.0, 4.8, fat=.44, tip=.70, sharp=1.5), *back_top(3.0)]
PUFF = [Ball(on(a, e, 3.6), r) for a, e, r in ((0, 88, 14.5), (0, 50, 9.6), (46, 48, 11), (-46, 48, 11), (100, 48, 13.5), (-100, 48, 13.5), (156, 48, 13), (-156, 48, 13), (72, 16, 10), (-72, 16, 10), (110, 10, 13), (-110, 10, 13), (152, 6, 12.5), (-152, 6, 12.5), (180, 24, 11.5), (120, -24, 7.6), (-120, -24, 7.6), (156, -30, 8.4), (-156, -30, 8.4), (180, -36, 6.4))]
def afro_f(P):
    d = PUFF[0](P)
    for b in PUFF[1:]: d = smin(d, b(P), .004)
    return d
@style('back-afro')
def _(): return [full(2.0), Solid('afro' + repr([(*b.c.round(3), *b.r.round(3)) for b in PUFF]), afro_f, (-.46, 1.36, -.48), (.46, 2.24, .36), .012, 6000), Lock([V(.000, 1.990, -.030), V(-.026, 2.075, -.022), V(-.012, 2.150, -.012), V(.050, 2.182, -.004), V(.112, 2.160, .002), V(.132, 2.105, .004)], 5.6, 4.6, fat=.50, sharp=1.8, tip=None, n=20, root=.55)]
@style('back-dreads')
def _():
    o = [full(1.0)]
    for i, a in enumerate(range(70, 291, 20)): e = (-30, -44, -36, -50)[i % 4]; o.append(Lock([(180 + (a - 180) * .62, 60, 1.6), (a, 30, 4.4), (a, -4, 4.8), (a, e, 4.8)], 2.9, 2.9, fat=.2, end=.86, tip=.80, n=11, m=9))
    for i, a in enumerate(range(60, 301, 30)): o.append(Lock([(*WH, 1.2), (a, 58, 5.2), (a, 26, 7.2), (a, (0, 10, -6)[i % 3], 7.0)], 3.1, 3.1, fat=.2, end=.86, tip=.78, n=11, m=9))
    return o + [Lock([(180, 80, 2), (a * 2.2, 78, 5.0), (a, 58, 5.2), (a, 42, 3.4)], 3.0, 3.0, fat=.2, end=.86, tip=None, part='top', n=10, m=9) for a in (-36, -12, 12, 36)]
def hang(rows, chains=None, end=.0, fat=.5, tip=.80, **k):
    """披下来的一圈：rows = [(方位, 半宽, 离中轴…(肩上), 高, 离中轴(发梢), 高, 发梢偏多少度)…]"""
    o = []
    for i, (a, w, r1, y1, r2, y2, d) in enumerate(rows): o.append(Lock([(*WH, .8), (a, 48, 4.2), (a, 10, 4.6), at_(a, r1, y1), at_(a + d, r2, y2)], w, 3.4, fat=fat, end=end, tip=tip, chain=chains[i] if chains else None, n=15, **k))
    return o
@style('back-bob')
def _():
    """斜着往外张的钟形，下边一刀齐"""
    return [full(), *hang([(180, 10.6, 26.0, 1.55, 30.5, 1.440, 0), (141, 10.4, 26.5, 1.55, 31.5, 1.436, 0), (-141, 10.4, 26.5, 1.55, 31.5, 1.436, 0), (102, 9.8, 26.5, 1.55, 32.5, 1.430, 0), (-102, 9.8, 26.5, 1.55, 32.5, 1.430, 0), (70, 6.0, 25.0, 1.55, 28.5, 1.430, -4), (-70, 6.0, 25.0, 1.55, 28.5, 1.430, 4)], end=.92, fat=.8, tip=None), *[Lock([(a, 10, 1.0), at_(a, 23.0, 1.54), at_(a, 25.0, 1.455)], 8.6, 2.0, fat=.4, end=.8, tip=None, n=8, m=8) for a in (160, -160, 121, -121)], *back_top()]
@style('back-lob')
def _():
    c = [Chain([at_(s * 150, 21, 1.60), at_(s * 148, 21.5, 1.50), at_(s * 144, 21, 1.41), at_(s * 140, 24, 1.33)], (2, 2, 2), 34, .5, .3) for s in (1, -1)]
    return [full(), *hang([(180, 7.8, 21.0, 1.48, 24.5, 1.335, 12)], [c[0]]), *hang([(143, 7.6, 21.5, 1.48, 26.5, 1.345, -10), (106, 7.4, 23.5, 1.49, 29.5, 1.375, -10), (74, 5.8, 23.5, 1.50, 26.5, 1.395, -8)], [c[0], c[0], None]), *hang([(-143, 7.6, 21.5, 1.48, 26.5, 1.335, 10), (-106, 7.4, 23.5, 1.49, 29.5, 1.365, 10), (-74, 5.8, 23.5, 1.50, 26.5, 1.395, 8)], [c[1], c[1], None]), *[Lock([(a, 10, 1.0), at_(a, 19.5, 1.53), at_(a, 19.0, 1.42)], 7.0, 1.8, fat=.4, end=.3, tip=None, n=8, m=8, chain=c[0 if a > 0 else 1]) for a in (161, -161, 124, -124)], *back_top()]
def tress(a, w, ys, rs, chain, **k): return Lock([(*WH, .8), (a, 48, 4.2), (a, 10, 4.4), *[at_(x, r, y) for y, (x, r) in zip(ys, rs)]], w, k.pop('thick', 3.2), chain=chain, n=18, **k)
@style('back-long')
def _():
    c = [Chain([at_(s * 160, 20, 1.60), at_(s * 158, 20, 1.44), at_(s * 158, 21, 1.26), at_(s * 158, 21.5, 1.08)], (2, 2.5, 2.5), 24, .5, .5) for s in (1, -1)]; ys = (1.50, 1.32, 1.17, 1.06)
    return [full(), *[tress(a, w, ys, [(a, 20.5), (180 + (a - 180) * .72, 20.5), (180 + (a - 180) * .66, 21), (180 + (a - 180) * .62, 21)], c[0 if a < 181 else 1], fat=.55, end=.55, tip=.86) for a, w in ((180, 6.2), (150, 6.2), (210, 6.2), (122, 6.2), (238, 6.2))], *hang([(88, 6.6, 23.0, 1.50, 19.5, 1.415, 6), (-88, 6.6, 23.0, 1.50, 19.5, 1.415, -6), (68, 4.6, 22.5, 1.52, 19.0, 1.42, -6), (-68, 4.6, 22.5, 1.52, 19.0, 1.42, 6)], end=.45, fat=.6), *back_top()]
@style('back-wave')
def _():
    c = [Chain([at_(s * 158, 21, 1.60), at_(s * 156, 22, 1.44), at_(s * 156, 22, 1.28), at_(s * 154, 25, 1.12)], (2, 2.5, 2.5), 24, .5, .5) for s in (1, -1)]; o = [full()]
    for a, w, k, y in ((180, 7.4, 1, 1.10), (147, 7.4, -1, 1.13), (213, 7.4, 1, 1.13), (113, 7.0, -1, 1.20), (247, 7.0, 1, 1.20)): b = 180 + (a - 180) * .80; h = 1.52 - y; o.append(Lock([(*WH, .8), (a, 48, 4.2), (a - 3 * k, 12, 5.4), at_(a - 5 * k, 22.5, 1.52), at_(b + 6 * k, 21.5, 1.52 - h * .34), at_(b - 1 * k, 24.5, 1.52 - h * .66), at_(b + 9 * k, 25.5, y + .03), at_(b + 22 * k, 30, y + .02)], w, 4.2, chain=c[0 if a < 181 else 1], fat=.62, tip=.80, n=24, sharp=2.2))
    return o + [*pair([(*WH, .8), (86, 44, 5.0), (78, 10, 5.4), at_(82, 25.5, 1.51), at_(78, 24.5, 1.44), at_(88, 28.5, 1.395), at_(97, 32, 1.40)], 6.4, 3.8, fat=.5, tip=.8, n=20, sharp=2.0), *back_top()]
@style('back-half')
def _():
    c = [Chain([at_(s * 158, 20, 1.60), at_(s * 156, 20.5, 1.47), at_(s * 154, 21, 1.33), at_(s * 152, 23, 1.21)], (2, 2.5, 2.5), 26, .5, .4) for s in (1, -1)]; ys = (1.50, 1.36, 1.25, 1.19)
    return [full(), *[tress(a, w, ys, [(a, 21), (180 + (a - 180) * .8, 21), (180 + (a - 180) * .76, 21.5), (180 + (a - 180) * .84, 25)], c[0 if a < 181 else 1], fat=.55, tip=.80) for a, w in ((180, 7.0), (148, 7.0), (212, 7.0), (116, 6.8), (244, 6.8))], *hang([(82, 5.8, 23.5, 1.50, 22.5, 1.40, -6), (-82, 5.8, 23.5, 1.50, 22.5, 1.40, 6)]), *[Lock(arc((a, edge_of(a) + 3), (180, 76), (.3, 2.6, 3.2, 2.4)), 5.8, 2.8, fat=.42, tip=None, root=.3, end=.25, m=10) for a in (0, 36, -36, 66, -66)], ring_(on(180, 74, 2.8), on(180, 74, 1) - HC, 4.8, .5), *bun(on(180, 75, 8.2), 7.6, 20)]
def tail_(root, pts, w, chain, side=(1, 0, 0), spread=.62, tip=.66, thick=.66):
    """马尾：三块胖锁并着，中间那块最长"""
    P = [np.asarray(root, float), *[np.asarray(p, float) for p in pts]]; s = np.asarray(side, float); o = []
    for k, m, l in ((0, 1., 1.), (1, .82, .86), (-1, .82, .78)):
        Q = [P[0]] + [p + s * k * w * spread / 100 * (.35, .8, 1.15, 1.2, 1.35, 1.9)[min(i, 5)] for i, p in enumerate(P[1:])]; Q = np.array(Q); C = curve(Q, 60)[:max(8, int(60 * l))]; o.append(Lock([C[int(i)] for i in np.linspace(0, len(C) - 1, 6)], w * m, w * m * thick, fat=.42, tip=tip, chain=chain, n=17, root=.25))
    return o
@style('back-low')
def _():
    """低马尾从右边肩膀后面绕出来，发梢往外卷"""
    r = V(-.030, 1.535, -.205); p = [V(-.075, 1.515, -.262), V(-.190, 1.440, -.255), V(-.245, 1.320, -.215), V(-.215, 1.200, -.200), V(-.225, 1.115, -.200), V(-.300, 1.100, -.200)]; c = Chain([r, V(-.17, 1.45, -.26), V(-.24, 1.30, -.21), V(-.225, 1.12, -.20)], (2, 2.5, 2.5), 28, .45, .4)
    return [full(), *pull(r, 11, 90), ring_(V(-.055, 1.524, -.236), V(-.6, -.35, -1), 5.0, .6), *tail_(V(-.05, 1.52, -.23), p, 9.0, c, side=(.25, .15, 1))]
@style('back-pony')
def _():
    """高马尾：冲上去再甩到左边，一整道大弧"""
    r = V(.020, 1.845, -.140); p = [V(.080, 1.985, -.190), V(.215, 2.050, -.215), V(.345, 1.945, -.225), V(.375, 1.740, -.215), V(.320, 1.560, -.205), V(.365, 1.440, -.210)]; c = Chain([V(.06, 1.94, -.18), V(.27, 2.02, -.215), V(.375, 1.78, -.215), V(.34, 1.50, -.205)], (3, 3.5, 2.5), 32, .45, .35)
    return [full(), *pull(r, 11, 90), ring_(V(.040, 1.888, -.158), V(.45, 1, -.35), 6.4, .62), *tail_(V(.035, 1.885, -.155), p, 11.0, c, side=(.35, .25, 1), spread=.5)]
@style('back-sidepony')
def _():
    r = V(.200, 1.700, -.060); p = [V(.285, 1.745, -.075), V(.355, 1.690, -.070), V(.370, 1.560, -.050), V(.330, 1.430, -.020), V(.290, 1.330, .015), V(.310, 1.255, .040)]; c = Chain([V(.25, 1.73, -.07), V(.36, 1.66, -.065), V(.355, 1.50, -.035), V(.30, 1.29, .02)], (3, 3, 2), 32, .45, .35)
    return [full(), *pull(r, 11, 0, far=150), ring_(V(.232, 1.718, -.066), V(.9, .4, 0), 5.0, .6), *tail_(V(.23, 1.715, -.065), p, 7.8, c, side=(0, .3, 1))]
@style('back-twin')
def _():
    o = [full()]
    for x in (1, -1): r = V(.190 * x, 1.585, -.085); p = [V(.262 * x, 1.590, -.110), V(.300 * x, 1.500, -.115), V(.295 * x, 1.370, -.105), V(.275 * x, 1.250, -.100), V(.300 * x, 1.160, -.110)]; c = Chain([V(.23 * x, 1.59, -.10), V(.30 * x, 1.50, -.115), V(.295 * x, 1.36, -.105), V(.285 * x, 1.19, -.105)], (2, 2.5, 2), 28, .45, .4); o += [*parted(r, x), ring_(V(.222 * x, 1.588, -.094), V(x, -.1, -.3), 4.4, .6), *tail_(V(.215 * x, 1.588, -.092), p, 7.0, c, side=(0, 0, 1))]
    return o
@style('back-braid')
def _():
    """一根很重的大辫子搭在右肩外面：四团胖的，越往下越小"""
    r = V(-.080, 1.560, -.190); K = [(V(-.165, 1.520, -.205), 9.6), (V(-.262, 1.400, -.180), 10.0), (V(-.300, 1.250, -.150), 9.2), (V(-.292, 1.115, -.135), 8.0)]; c = Chain([r, V(-.225, 1.45, -.19), V(-.300, 1.25, -.150), V(-.280, .935, -.13)], (2, 3, 3), 22, .55, .25); o = [full(), *pull(r, 11, 90)]
    for i, (q, w) in enumerate(K): b = Ball(q, (w, w * .86, w * .92), n=10, m=15); b.chain = c; o.append(b)
    t = ring_(V(-.286, 1.040, -.130), V(.02, -1, 0), 4.8, .7); t.chain = c; o.append(t)
    return o + [Lock([V(-.286, 1.050, -.130), V(-.282, .985, -.128), V(-.262, .905, -.126), V(-.225, .885, -.124)], 6.6, 5.6, fat=.42, tip=.5, chain=c, n=11, m=12, root=.5, out=(0, 0, -1))]
@style('back-braids')
def _():
    o = [full()]
    for x in (1, -1): r = V(.165 * x, 1.525, -.110); p = [V(.170 * x, 1.525, -.120), V(.225 * x, 1.44, -.125), V(.245 * x, 1.32, -.105), V(.240 * x, 1.21, -.100), V(.240 * x, 1.09, -.105)]; c = Chain([r, V(.23 * x, 1.42, -.12), V(.245 * x, 1.27, -.10), V(.24 * x, 1.09, -.105)], (2, 2.5, 2.5), 24, .5, .3); o += [*parted(r, x), *plait(p, 4.8, 3.2, 5, c, out=(x * .5, 0, -.86))]
    return o
@style('back-bun')
def _(): r = V(0, 1.845, -.075); return [full(), *pull(r, 11, 90, far=150), ring_(V(0, 1.888, -.085), V(0, 1, -.12), 6.0, .5), *bun(V(0, 1.965, -.095), 9.4, 10)]
@style('back-lowbun')
def _(): r = V(0, 1.560, -.200); return [full(), *pull(r, 11, 90), ring_(V(0, 1.550, -.222), V(0, -.25, -1), 5.4, .5), *bun(V(0, 1.535, -.292), 8.2, 30, (0, -.2, -1))]
@style('back-buns')
def _():
    o = [full()]
    for x in (1, -1):
        r = V(.135 * x, 1.815, -.045); q = V(.222 * x, 1.950, -.058); o += [*parted(r, x), ring_(V(.158 * x, 1.862, -.050), V(.62 * x, 1, -.1), 5.6, .5)]
        for b in bun(q, 11.4, 40, (.62 * x, 1, -.1)): b.dip = lambda X, q=q, x=x: (X - q) @ V(.55 * x, -.84, 0) - .016 + .014 * np.cos(np.arctan2(X[:, 2] - q[2], (X - q) @ V(.84 * x, .55, 0)) * 5); o.append(b)
    return o
@style('front-notch')
def _(): return [tuft(-27, 78, 13, 4.6, 3.0, 4.4, 4, tip=None), tuft(0, 79, 17, 4.8, 3.2, 4.6, 0, tip=None), tuft(27, 78, 13, 4.6, 3.0, 4.4, -4, tip=None), *pair([(48, 74, 2), (50, 48, 4.8), (56, 14, 5.0), (60, -34, 5.6)], 4.4, 2.8, tip=None), *pair([(74, 68, 2), (76, 42, 4.6), (76, 12, 4.4), (74, -14, 3.4)], 4.8, 2.8, tip=None)]
@style('front-scallop')
def _(): return [Lock([(-150, 84, 1.), (-6, 62, 7.0), (0, 34, 7.0), (2, 13, 3.6)], 7.6, 4.2, fat=.62, sharp=2.6), Lock([(-120, 80, 1.), (-40, 54, 6.6), (-38, 28, 6.4), (-32, 8, 3.4)], 6.6, 3.8, fat=.6, sharp=2.4), Lock([(120, 80, 1.), (40, 54, 6.6), (40, 28, 6.4), (34, 9, 3.4)], 6.6, 3.8, fat=.6, sharp=2.4), *pair([(110, 74, 1.), (70, 46, 6.4), (74, 14, 6.6), (68, -12, 4.0)], 6.8, 3.8, fat=.55, sharp=2.2)]
def bell_f(P):
    """蘑菇盖：上面圆、耳朵下面最鼓、底下往里收；只有靠下的一截分瓣，不从头顶分到底（会像南瓜）"""
    x, y, z = P[:, 0], P[:, 1], P[:, 2] + .020; r = np.hypot(x, z); a = np.arctan2(x, -z); low = np.clip((1.585 - y) / .13, 0, 1); lobe = np.abs(np.cos(a * 2.5)) ** .5
    R = (1 + .06 * np.exp(-((y - 1.545) / .075) ** 2)) * (1 - .27 * low * (1 - lobe)); up = y > 1.565; h = np.where(up, .345, .172); d = (np.sqrt((r / (.296 * R)) ** 2 + ((y - 1.565) / h) ** 2) - 1) * np.where(up, .29, .165)
    d = smax(d, .205 - np.hypot(x, z - .075) - .9 * np.clip(y - 1.60, 0, 1), .018); return smax(d, z - .080 + .35 * np.clip(y - 1.74, 0, 1), .030)
@style('back-bell')
def _():
    """圆蘑菇头往里收，头顶一根翘着的芽"""
    return [full(), Solid('bell', bell_f, (-.33, 1.37, -.35), (.33, 1.94, .12), .0085, 3000), *back_top(3.2), Lock([(180, 82, 1.), V(-.012, 1.945, -.030), V(-.022, 2.020, -.022), V(.020, 2.085, -.012), V(.088, 2.080, -.004), V(.122, 2.022, .004)], 5.4, 4.2, fat=.58, tip=None, sharp=1.7, n=20, root=.30)]
@style('front-flick')
def _(): return [Lock([(-128, 78, 1.), (-6, 66, 6.2), (30, 42, 6.4), (52, 14, 5.0), (62, -14, 4.0)], 6.6, 3.8, fat=.46), Lock([(-50, 60, 1.6), (-30, 46, 5.4), (0, 28, 5.6), (24, 14, 3.0)], 5.0, 3.2, fat=.46), Lock([(-110, 74, 1.), (-62, 48, 5.8), (-72, 18, 6.2), (-86, -4, 9.0), (-92, 6, 14.0), (-88, 18, 15.5)], 6.0, 3.6, fat=.46, sharp=1.5, n=18)]
@style('back-spiky')
def _(): return [full(1.6), *[Lock([on(a0, e0, .3), on(a0, e0, 6.0), on((a0 + a1) / 2, (e0 + e1) / 2, h * .62), on(a1, e1, h)], w, w * .74, fat=.32, sharp=1.35, tip=.60, n=16) for a0, e0, a1, e1, h, w in ((180, 62, 180, 72, 22, 9.0), (140, 44, 122, 44, 19, 8.4), (-140, 44, -122, 44, 19, 8.4), (178, 34, 182, 52, 19, 8.4))], *whorl([(150, -8, 5.0, 4.4, 6.6), (-150, -8, 5.0, 4.4, 6.6), (180, -26, 5.0, 4.0, 6.6), (112, 4, 5.0, 4.4, 6.0), (-112, 4, 5.0, 4.4, 6.0)], tip=None), *back_top(3.4)]
@style('front-tower')
def _(): return [Ball(on(a, e, h), r, n=10, m=15) for a, e, h, r in ((-24, 44, 4.6, 6.6), (18, 40, 4.4, 6.8), (52, 48, 3.6, 5.8), (-58, 50, 3.6, 5.8), (-2, 24, 3.6, 5.0))]
@style('back-tower')
def _():
    """两边推平，上面一大串圆卷往前倾"""
    return [under(.6), crown(1.8, [(0, 52), (40, 50), (70, 40), (100, 36), (140, 32), (180, 28)]), *[Ball(on(a, e, h), r, n=10, m=15) for a, e, h, r in ((0, 66, 9.0, 7.6), (-52, 64, 8.0, 7.4), (56, 64, 8.0, 7.4), (0, 88, 13.5, 8.2), (-96, 60, 8.0, 7.4), (98, 60, 8.0, 7.4), (180, 72, 10.0, 7.8), (148, 52, 6.4, 7.2), (-148, 52, 6.4, 7.2), (180, 42, 5.2, 6.8), (-78, 42, 5.2, 5.8), (80, 42, 5.2, 5.8), (120, 38, 4.4, 5.6), (-120, 38, 4.4, 5.6))]]
@style('back-knot')
def _():
    """往后梳光，头顶一个小发髻"""
    r = V(0, 1.872, -.070); return [full(), *pull(r, 13, 90, wide=5.8, thick=2.2, lift=.7, far=150), ring_(V(0, 1.900, -.074), V(0, 1, -.12), 4.6, .5), *bun(V(0, 1.962, -.080), 7.0, 10)]
@style('back-sidebun')
def _():
    """斜着梳到左耳后面的低发髻"""
    r = V(.150, 1.560, -.150); return [full(), *pull(r, 11, 60, far=150), ring_(V(.172, 1.550, -.165), V(.8, -.2, -.7), 5.2, .5), *bun(V(.232, 1.530, -.205), 9.0, 30, (.8, -.1, -.6))]
@style('back-wild')
def _():
    """乱长的鬃毛：头顶参差，脖子两边一层一层往外翘"""
    o = [full(), *whorl([(180, 34, 7.0, 12.0, 7.4), (134, 34, 7.0, 12.0, 7.2), (-134, 32, 7.0, 12.0, 7.2), (92, 36, 7.0, 11.5, 6.8), (-92, 38, 7.0, 11.5, 6.8), (54, 50, 6.2, 9.0, 5.8), (-54, 52, 6.2, 9.0, 5.8)]), Lock([on(-20, 56, .6), on(-22, 62, 6.5), V(-.070, 2.000, .050), V(-.030, 2.085, .010)], 8.0, 5.2, fat=.42, sharp=1.5, tip=None, n=17), Lock([on(30, 56, .6), on(34, 60, 6.5), V(.120, 1.975, .040), V(.185, 2.035, .000)], 7.8, 5.0, fat=.42, sharp=1.5, tip=None, n=17), Lock([on(-66, 50, .6), on(-70, 54, 6.0), V(-.205, 1.950, .000), V(-.285, 1.985, -.030)], 7.4, 4.8, fat=.42, sharp=1.5, tip=None, n=17), Lock([on(80, 46, .6), on(84, 50, 6.0), V(.235, 1.905, -.010), V(.315, 1.915, -.040)], 7.0, 4.6, fat=.42, sharp=1.5, tip=None, n=17), Lock([on(180, 66, .6), on(180, 70, 7.0), V(.020, 2.000, -.110), V(.050, 2.070, -.150)], 8.0, 5.0, fat=.42, sharp=1.5, tip=None, n=17)]
    c = [Chain([at_(s * 150, 21, 1.58), at_(s * 140, 25, 1.48), at_(s * 132, 31, 1.38), at_(s * 126, 38, 1.32)], (2, 2.5, 2), 30, .5, .3) for s in (1, -1)]
    for s in (1, -1):
        k = c[0 if s > 0 else 1]
        for a, y, r2, w in ((112, 1.470, 38.0, 8.6), (128, 1.360, 42.0, 9.6), (148, 1.245, 37.0, 9.4)): o.append(Lock([(a * s, 26, 1.4), (a * s, -8, 6.0), at_(a * s, 21, y + .075), at_((a - 5) * s, 29.0, y + .004), at_((a - 10) * s, r2 - 3, y + .022), at_((a - 13) * s, r2, y + .062)], w, 4.8, fat=.52, sharp=2.0, tip=None, chain=k, n=17))
    return o + [Lock([(180, 26, 1.4), (180, -8, 6.0), at_(180, 21, 1.44), at_(181, 23, 1.32), at_(184, 27, 1.215)], 8.4, 4.4, fat=.46, sharp=1.5, tip=.76, chain=c[0], n=17), *back_top(3.2)]
@style('back-mane')
def _():
    """冠军的长发：几大片往左肩后面甩，外面一片挑染"""
    c = [Chain([at_(160, 21, 1.58), at_(150, 25, 1.40), at_(142, 31, 1.22), at_(134, 40, 1.06)], (2.5, 3, 3), 24, .5, .45), Chain([at_(-150, 21, 1.58), at_(-154, 22, 1.44), at_(-150, 25, 1.30), at_(-140, 31, 1.20)], (2.5, 3, 3), 24, .5, .45)]
    o = [full(), *whorl([(180, 36, 6.6, 9.5, 7.0), (134, 38, 6.6, 9.5, 7.0), (-134, 34, 6.6, 10.5, 7.0), (92, 38, 6.6, 9.0, 6.6), (-92, 32, 6.6, 11.5, 6.6)], tip=None), Lock([on(-8, 50, .6), on(-12, 56, 6.8), V(-.060, 1.985, .110), V(-.085, 2.090, .050), V(-.060, 2.180, .010)], 9.4, 6.0, fat=.42, sharp=1.5, tip=None, n=17), Lock([on(-44, 46, .6), on(-50, 52, 6.2), V(-.185, 1.945, .060), V(-.265, 2.000, .010), V(-.300, 2.075, -.020)], 8.4, 5.4, fat=.42, sharp=1.5, tip=None, n=17), Lock([on(26, 60, .6), on(30, 66, 6.8), V(.070, 2.015, .030), V(.075, 2.105, -.040), V(.130, 2.155, -.080)], 8.6, 5.4, fat=.42, sharp=1.5, tip=None, n=17), Lock([on(-86, 36, .6), on(-88, 40, 5.8), V(-.285, 1.850, -.010), V(-.360, 1.880, -.030)], 7.2, 4.6, fat=.42, sharp=1.5, tip=None, n=17)]
    for a, ys, rs, w, k, q in ((112, (1.46, 1.33, 1.235), ((114, 25), (112, 32), (106, 43)), 7.6, 0, 'tip'), (138, (1.44, 1.25, 1.09), ((138, 24), (136, 31), (128, 43)), 9.2, 0, 'hair'), (166, (1.42, 1.20, 1.02), ((164, 22.5), (156, 27), (146, 35)), 9.4, 0, 'hair'), (-166, (1.42, 1.22, 1.07), ((-168, 22), (-176, 23.5), (172, 26)), 9.2, 0, 'hair'), (-138, (1.44, 1.30, 1.195), ((-142, 22), (-148, 24), (-140, 31)), 8.0, 1, 'hair'), (-112, (1.48, 1.40, 1.350), ((-114, 23), (-116, 27), (-108, 35)), 6.8, 1, 'hair')):
        o.append(Lock([(*WH, .8), (a, 44, 4.6), (a, 8, 5.4), *[at_(x, r, y) for y, (x, r) in zip(ys, rs)]], w, 4.4, fat=.58, sharp=1.7, tip=None, chain=c[k], n=20, part=q))
    return o + back_top(3.0)
@style('back-quiff')
def _():
    """飞机头的后半边：两边推短，头顶往后收"""
    return [under(), crown(1.8, [(0, 50), (40, 48), (70, 36), (100, 30), (140, 24), (180, 18)]), *whorl([(180, 16, 4.6, 3.6, 6.4), (138, 22, 4.6, 3.8, 6.2), (-138, 20, 4.6, 3.6, 6.2), (98, 32, 4.8, 4.0, 6.0), (-98, 28, 4.8, 3.8, 6.0)], tip=None), Lock([(0, 74, 4.0), (90, 86, 11.0), (180, 70, 10.0), (180, 44, 4.0)], 9.6, 5.4, fat=.46, tip=None, sharp=1.8), *pair([(40, 66, 3.0), (90, 66, 8.4), (140, 56, 7.0), (160, 40, 3.4)], 7.4, 4.6, fat=.46, tip=None, sharp=1.8)]

def go(name):
    try: return make(name)
    except Exception as e: import traceback; return name, traceback.format_exc()[-900:]
if __name__ == '__main__':
    todo = [k for k in sys.argv[1:] if k not in ('draft', 'fine')] or ['front-doll', 'back-horns', *STYLES]
    if old_ := {'front-doll', 'back-horns'} & set(todo): classic(old_)
    todo = [k for k in todo if k in STYLES]; scalps([i for k in todo for i in STYLES[k]() if isinstance(i, (Scalp, Solid))])
    with ProcessPoolExecutor(min(3, max(1, len(todo)))) as pool:
        for r in pool.map(go, todo): print(*r)
