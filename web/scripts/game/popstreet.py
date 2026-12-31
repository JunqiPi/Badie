"""街头几款上衣（短款大夹克、撞色风衣、宽领卫衣、泡泡袖、护臂上衣）、两条裙子、系带短裤，
和单独一栏的腿部：袜子、压力裤、护膝、腿套，跟哪条下装都能搭（legs-….bin）。

跑：python scripts/game/popstreet.py [draft] [top-bomber legs-tights …]（在 web/ 下），不写名字就全做。
形状和权重的办法都在 popwear.py，这里只写新的。"""
from popwear import *
import popwear as PW

HD = L('Hand')
def arm_at(t):
    """手臂中线：0–1 上臂，1–2 小臂"""
    return slv(S0, E, t) if t <= 1 else slv(E, HD, t - 1)
def sleeve(rows, end):
    """一条袖子：(走到哪, 多粗, 往下垂多少)。end 以后切掉，交给袖口"""
    return both(cut(sweep([[*(arm_at(t) - V(0, d, 0)), r] for t, r, d in rows], 40, k=.0), half(arm_at(end), HD - E), .004))
def along_arm(X):
    """每个点在手臂的第几段：0 肩头，1 手肘，2 手腕"""
    P = ab(X); u = (P - S0) @ (E - S0) / ((E - S0) @ (E - S0)); v = (P - E) @ (HD - E) / ((HD - E) @ (HD - E)); return np.where(u < 1, np.minimum(u, 1), 1 + np.clip(v, 0, 1.2))
def body_of(prof, a=.036, b=.050, k=.034): return join(lathe((0, 0, TZ), (0, 1, 0), prof, .81, .012), both(cone((.030, 1.346, -.050), S, a, b)), k=k)
cuffs_ = lambda a, b, r0, r1, bulge=.006: both(keep(sweep([[*arm_at(a - .04), r0], [*arm_at((a + b) / 2), max(r0, r1) + bulge * .5], [*arm_at(b + .04), r1]], 12), half(arm_at(a), HD - E), half(arm_at(b), E - HD), k=.008))
def w_sleeved(body_, arm_):
    """长袖：身子归身子，袖子跟着手臂一节一节弯；离哪一块布近就跟哪一块"""
    def w(X):
        W = w_shirt(X); out = sm((np.abs(X[:, 0]) - .165) / .05) * (X[:, 1] < 1.34); W *= (1 - out)[:, None]; armw(X, W, out > 0, out)
        own = sm((body_(X) - arm_(X) + .012) / .040)[:, None]; return W * own + w_tank(X) * (1 - own)
    return w
def on(f, y, turn, x=0., z=TZ, out=.40): return around(f, y, turn, out, z, x)


# ———— 短款大夹克：敞着穿，里面一件高领。肩和领子一圈撞色，下摆、袖口收紧
BOMB = [(1.026, .118), (1.032, .139), (1.050, .143), (1.066, .141), (1.080, .147), (1.112, .160), (1.160, .164), (1.205, .156), (1.245, .142), (1.275, .127), (1.302, .111), (1.326, .094), (1.350, .075), (1.374, .062), (1.392, .054)]
bomb_b = body_of(BOMB, .040, .054); bomb_s = sleeve([(0, .052, 0), (.30, .063, 0), (.66, .074, .004), (1.0, .080, .006), (1.34, .080, .008), (1.60, .070, .004), (1.75, .053, 0), (1.84, .045, 0)], 1.765)
gape = lambda P: np.where(P[:, 2] > TZ, np.abs(P[:, 0]) - np.interp(P[:, 1], [1.02, 1.12, 1.26, 1.40], [.072, .064, .046, .040]), .05)
bomb_in = keep(lathe((0, 0, TZ), (0, 1, 0), [(1.00, .128)] + [(y, r - .013) for y, r in BOMB[2:]], .81, .012), half((0, 0, TZ - .010), (0, 0, 1)), k=.006)
bomber = cut(cut(join(bomb_b, bomb_s, k=.030), bomb_in, .004), gape, .009)
bomb_c = cut(cut(sweep([[0, 1.322, -.052, .080], [0, 1.352, -.052, .0795], [0, 1.412, -.047, .0760]], 14), sweep([[0, 1.300, -.052, .066], [0, 1.352, -.052, .0660], [0, 1.440, -.045, .0640]], 14), .005), gape, .009)
bomb_c = keep(bomb_c, lambda P: P[:, 1] - 1.398 - .16 * (P[:, 2] + .04), half((0, 1.326, 0), (0, 1, 0)), k=.009)
bomb_w = cuffs_(1.735, 1.885, .046, .043)
under = keep(torso, half((0, 1.052, 0), (0, 1, 0)), k=.010)

# ———— 撞色风衣：立领拉到下巴，灯笼袖，胸前一道折线
SHELL = [(1.026, .114), (1.031, .134), (1.046, .138), (1.062, .137), (1.076, .141), (1.108, .150), (1.156, .151), (1.200, .145), (1.240, .133), (1.270, .119), (1.298, .104), (1.324, .087), (1.350, .068), (1.374, .055), (1.396, .048)]
shell_b = body_of(SHELL, .034, .046); shell_s = sleeve([(0, .046, 0), (.30, .058, 0), (.70, .069, .003), (1.0, .076, .005), (1.32, .083, .008), (1.56, .080, .006), (1.72, .060, 0), (1.82, .045, 0)], 1.765)
shell = join(shell_b, shell_s, k=.030)
funnel = cut(sweep([[0, 1.312, -.050, .0735], [0, 1.345, -.050, .0735], [0, 1.395, -.045, .0700], [0, 1.470, -.034, .0670]], 14), sweep([[0, 1.385, -.045, .0590], [0, 1.480, -.033, .0580]], 8), .005)
funnel = keep(funnel, lambda P: P[:, 1] - 1.434 - .16 * (P[:, 2] + .04), k=.008)
shell_f = join(shell, funnel); SZ = np.array([front(shell_f, 0, y) for y in np.linspace(1.040, 1.412, 24)])
shell_z = join(sweep(np.c_[SZ + V(0, 0, .0005), np.full(24, .0062)], 40, flat=(V(0, 0, 1), .75)), supe(SZ[-1] + V(0, -.014, .0085), (.0100, .0220, .0065), 3.2), k=.002)
shell_w = cuffs_(1.735, 1.885, .046, .043)

# ———— 宽领卫衣：松松垮垮，领口开到肩膀边上，里面一件背心
SLOU = [(1.018, .110), (1.024, .130), (1.042, .135), (1.058, .136), (1.078, .147), (1.112, .156), (1.160, .153), (1.206, .146), (1.245, .138), (1.275, .129), (1.302, .117), (1.326, .101), (1.350, .083), (1.374, .066), (1.392, .056)]
slou_b = body_of(SLOU, .043, .055)
slou_s = sleeve([(0, .053, 0), (.30, .060, .002), (.66, .066, .006), (1.0, .069, .009), (1.22, .073, .010), (1.38, .068, .006), (1.52, .074, .007), (1.66, .064, .003), (1.77, .050, 0), (1.85, .044, 0)], 1.785)
wide_neck = turned(ell((0, 0, 0), (.140, .094, .112)), (.020, 1.398, -.020), [[np.cos(.14), -np.sin(.14), 0], [np.sin(.14), np.cos(.14), 0], [0, 0, 1]])
slouch = cut(join(slou_b, slou_s, k=.030), wide_neck, .008)
slou_t = lambda P: smax(np.abs(slouch(P)) - .0085, np.abs(wide_neck(P)) - .0125, .006)
slou_w = cuffs_(1.755, 1.900, .045, .043)

# ———— 泡泡袖：身子短而合身，袖子一节一节鼓三个包，每节一个颜色
puff_s = sleeve([(0, .043, 0), (.10, .055, 0), (.42, .077, .002), (.72, .068, .002), (.815, .051, 0), (.92, .067, .003), (1.10, .083, .006), (1.27, .069, .004), (1.345, .049, 0), (1.43, .064, .003), (1.57, .075, .005), (1.71, .058, .001), (1.80, .043, 0)], 1.765)
puffer = join(torso, puff_s, k=.026)
crew = keep(cut(sweep([[0, 1.330, -.050, .0670], [0, 1.352, -.050, .0660], [0, 1.390, -.046, .0620]], 12), sweep([[0, 1.300, -.050, .0540], [0, 1.410, -.044, .0530]], 6), .004), lambda P: P[:, 1] - 1.372 - .20 * (P[:, 2] + .04), half((0, 1.332, 0), (0, 1, 0)), k=.008)

# ———— 护臂上衣：贴身无袖，侧面一片撞色；手上一副护臂，肘上垫一块
trim_b = keep(cut(whole, arm_hole, .006), half((0, 1.046, 0), (0, 1, 0)), k=.012)
arm_l = lambda P: arm(ab(P))
grip_ = keep(lambda P: arm_l(P) - .0062, both(half(arm_at(.52), E - S)), both(half(arm_at(1.80), E - HD)), k=.005)
grip_ = join(grip_, both(ring(arm_at(.545), E - S, .0355, .0095)), both(ring(arm_at(1.775), HD - E, .0335, .0090)), k=.005)
elbow = both(ell(E + nz(V(.62, .10, -.78)) * .026, (.036, .040, .036)))


# ———— 腿部。压力裤贴着腿，比皮肤厚几毫米；短裤、裙子盖在外面
HIGH = .835   # 腿上的东西到这儿为止，再往上在裤子里
hip_l = lambda P: smin(leg_l(P), pelvis(0, .765, .985)(P), .030)   # 左腿连着胯：贴身的都照它长
def hug(high, lo, hi=HIGH + .03): return keep(lambda P: hip_l(P) - high, lambda P: np.interp(P[:, 1], [.74, .825], [.030, -.001]) - P[:, 0], half(shaft(lo), KN - AN if lo < KN[1] else HIP - KN), half(shaft(hi), KN - HIP), k=.004)
tights_ = hug(.0062, .200); capri = join(hug(.0062, .455), ring(shaft(.462), KN - AN, .0478, .0088), k=.005); brief = join(hug(.0062, .645), ring(shaft(.650), HIP - KN, .0600, .0085), k=.005)
calf = join(hug(.0062, .262, .520), ring(shaft(.514), KN - AN, .0470, .0095), ring(shaft(.268), KN - AN, .0395, .0088), k=.005)
long_s = keep(lambda P: leg_l(P) - .0080, half(shaft(.500), AN - KN), half(shaft(.20), KN - AN), k=.004); long_s = join(long_s, ring(shaft(.490), KN - AN, .0475, .0120), k=.006)
short_s = join(keep(lambda P: leg_l(P) - .0075, half(shaft(.290), AN - KN), half(shaft(.20), KN - AN), k=.004), ring(shaft(.286), KN - AN, .0430, .0125), k=.006)
under_s = hug(.0084, .768, .868)   # 裙子里面的安全裤，压力裤外面

# ———— 系带短裤：运动短裤，斜着一条织带腰带，扣子，左边垂下来一截
tip_ = lambda f, c, s: lambda P: f(np.c_[P[:, 0], P[:, 1] - c + s * P[:, 0], P[:, 2]])
both_sport = both(sport)
def strip(f, high, y, slope, wide):
    """贴着 f 外面的一圈带子，歪一点"""
    return lambda P: smax(f(P) - high, np.abs(P[:, 1] + .10 * (P[:, 2] - TZ) + slope * P[:, 0] - y) - wide, .0035)
belt_b = strip(join(both_sport, belt, k=.02), .0075, .944, .10, .0125)
BK = around(belt_b, .9300, 24); BN = nz(grad(belt_b, BK[None]))[0]
def frame(n, up=V(0, 1, 0)): n = nz(np.asarray(n, float)); r = nz(np.cross(up, n)); return np.stack([r, np.cross(n, r), n])
buckle = cut(turned(supe((0, 0, 0), (.0240, .0185, .0060), 4.), BK + BN * .0035, frame(BN)), turned(supe((0, 0, 0), (.0125, .0085, .02), 4.), BK + BN * .0035, frame(BN)), .002)
def hang(turn, y0, y1, n=12):
    """一截垂下来的带子：贴着短裤外面，末尾稍微离开一点"""
    out = []
    for i, y in enumerate(np.linspace(y0, y1, n)):
        q = cast(both_sport, (.055, y, TZ), (np.sin(np.radians(turn)), 0, np.cos(np.radians(turn))), .34); m = nz(grad(both_sport, q[None]))[0]; out.append(q + m * (.0035 + .004 * (i / n) ** 2))
    return np.array(out)
HG = hang(52, .935, .742); HN = nz(V(np.sin(np.radians(52)), 0, np.cos(np.radians(52))))
strap_ = sweep(np.c_[HG, np.full(len(HG), .0125)], 40, flat=(HN, .30))
tag = turned(supe((0, 0, 0), (.0155, .0175, .0062), 3.6), HG[-1] + V(0, .004, 0), frame(HN))

# ———— 裙子。形状是真的裁一块布垂出来的（drape.py）：先贴着胯和臀，过了最鼓的地方就直着往下掉，不是一把撑开的伞。
# 这里只把它做成模型：点多放在褶子上，褶里压暗，裙边缝上里子
def cloth(G, tone, a, thick=.0042):
    """G：(行, 一圈, 3)；tone：每个点多亮；a：每一列在一圈的第几成。外面一层、里面一层、裙边缝上"""
    # 裙边上再加窄窄一行，法线朝下撇：描边往下推，底下才有一圈黑线；影子不受影响
    G = np.concatenate([G[:-1], G[-1:] * .985 + G[-2:-1] * .015, G[-1:]]); tone = np.concatenate([tone, tone[-1:]]); R, C = G.shape[:2]; X = G.reshape(-1, 3); idx = lambda i, j: i * C + j % C; quads = np.array([[idx(i, j), idx(i + 1, j), idx(i + 1, j + 1), idx(i, j + 1)] for i in range(R - 1) for j in range(C)]); T = np.r_[quads[:, [0, 1, 2]], quads[:, [0, 2, 3]]]
    base = spread(G, .05); side = np.roll(base, -1, 1) - np.roll(base, 1, 1); out = nz(np.cross(np.broadcast_to(V(0, 1, 0), side.shape), side)); out = (out * np.where(((base - V(0, 0, TZ)) * V(1, 0, 1) * out).sum(-1, keepdims=True) < 0, -1, 1)).reshape(-1, 3)
    FN = np.cross(X[T[:, 1]] - X[T[:, 0]], X[T[:, 2]] - X[T[:, 0]])
    if (FN * out[T[:, 0]]).sum() < 0: T = T[:, ::-1]; FN = -FN
    N = np.zeros_like(X); front = (nz(FN) * out[T[:, 0]]).sum(1) > .2   # 折回去的背面不参加，折边才不会糊
    for k in range(3): np.add.at(N, T[front, k], FN[front])
    N = nz(nz(N + 1e-12) * .60 + out * .40); N[-C:] = nz(N[-C:] * V(1, 0, 1) + V(0, -1.1, 0)); lo = int(R * .25); inn = X[lo * C:] - out[lo * C:] * thick; n = len(X); m = len(inn); T2 = T[(T >= lo * C).all(1)] - lo * C + n; T2 = T2[:, ::-1]
    e = np.arange(C); p, q = (R - 1) * C + e, (R - 1) * C + (e + 1) % C; p2, q2 = p - lo * C + n, q - lo * C + n; rim = np.r_[np.c_[p, p2, q], np.c_[q, p2, q2]]
    if (np.cross(X[q[0]] - X[p[0]], inn[p[0] - lo * C] - X[p[0]]) @ V(0, 1, 0)) < 0: rim = rim[:, ::-1]
    U = np.repeat(np.r_[np.linspace(0, 1, R - 1)[:-1], .995, 1], C); a = np.tile(a, R); both2 = lambda q: np.r_[q, q[lo * C:]]
    return dict(X=np.r_[X, inn], N=np.r_[N, -out[lo * C:]], T=np.r_[T, T2, rim], tone=np.r_[tone.ravel(), np.full(m, .02)], u=both2(U), a=both2(a), out=both2(out), inside=np.r_[np.zeros(n), np.ones(m)], grid=G)
def at_(G, a):
    """一圈里第几成的地方（可以不是整数列）"""
    c = G.shape[1]; q = (np.asarray(a) % 1) * c; i = q.astype(int) % c; f = (q - np.floor(q))[None, :, None]; return G[:, i] * (1 - f) + G[:, (i + 1) % c] * f
def rowed(G, rows): r = G.shape[0]; q = np.linspace(0, r - 1, rows); i = np.minimum(q.astype(int), r - 2); f = (q - i)[:, None, None]; return G[i] * (1 - f) + G[i + 1] * f
# 百褶裙的裁片：左半边每条折边在一圈的第几成，右半边照镜子。正面一块宽的平片盖在最上面，往两侧一片压一片，
# 后面也是中间那片在上。侧面那片也盖在上面：轮廓上只有它一条边，不会几层挤在一起
EDGES = [.078, .140, .200, .298, .362, .432]
PROUD = [1, 1, 0, 1, 0, 0]   # 折边归前面那片（1）还是后面那片（0）
def pleated(rows=16):
    """胯以上缝平，往下慢慢张开；每片中间是平的，只在折边上转弯"""
    G = rowed(sheet('pleat'), rows); u = np.linspace(0, 1, rows); hem = np.linalg.norm(np.diff(np.r_[G[-1], G[-1, :1]], axis=0), axis=1).sum(); go = np.clip((u - .20) / .80, 0, 1); high, deep = .0008 + .0115 * go ** .95, .0052 + .0143 * go ** .95; flat = sm((u - .34) / .45)
    e = np.r_[-np.array(EDGES)[::-1], EDGES]; up = np.r_[1 - np.array(PROUD)[::-1], PROUD]; n = len(e); L, D, S_, H, K, ends = [], [], [], [], [], []   # up：折边归左手边那片
    for i in range(n):
        a, b = e[i], e[(i + 1) % n] + (i == n - 1); w = b - a; lay = lambda m: m / hem / w; left, right = not up[i], up[(i + 1) % n]
        under = [(-lay(.020), -1, .02, .006), (lay(.002), -.80, .02, .005), (lay(.013), -.50, .06, .003), (lay(.030), -.12, .58, .001)]; over = [(0, .92, .60, -.004), (lay(.004), 1, .60, -.005), (.24, .62, .60, -.002)]
        row = (over if left else under) + [(.5, .30, .60, 0)] + [(1 - q, x, s, y) for q, x, s, y in (over if right else under)[::-1]]
        for q, x, s, y in row: L.append(a + q * w); D.append(x); S_.append(s); H.append(y); K.append((a, b, q))
        for q, on in ((1, left), (len(row) - 2, right)):
            if on: ends.append(len(L) - len(row) + q)
    A = np.array(L); D = np.array(D); a, b, q = np.array(K).T; r, c = G.shape[:2]; near = np.minimum(q, 1 - q); lean = np.where((near > 0) & (near < .5) & (np.abs(D) < .9) & (D < 0), .12 + .88 * go[:, None], np.where((q < 0) | (q > 1), .30 + .70 * go[:, None], 1.))   # 褶里的影子从一个尖慢慢变宽
    q = np.where(q < .5, q * lean, 1 - (1 - q) * lean); W_ = a + (b - a) * q; z = (W_ % 1) * c; i = z.astype(int) % c; z = (z - np.floor(z))[..., None]; k = np.arange(r)[:, None]; P = G[k, i] * (1 - z) + G[k, (i + 1) % c] * z
    q = q[..., None]; chord = at_(G, a) * (1 - q) + at_(G, b) * q; P = P + (chord - P) * (flat * .80)[:, None, None]
    s = at_(np.roll(G, -2, 1) - np.roll(G, 2, 1), (a + b) / 2 * .6 + A * .4); out = nz(np.cross(np.broadcast_to(V(0, 1, 0), s.shape), s)); out *= np.where(((P - V(0, 0, TZ)) * V(1, 0, 1) * out).sum(-1, keepdims=True) < 0, -1, 1)
    P = P + out * np.where(D > 0, D * high[:, None], D * deep[:, None])[..., None]; P[..., 1] += np.array(H)[None] * (u ** 3)[:, None]; tone = np.where(u[:, None] < .31, .60, np.broadcast_to(np.array(S_)[None], P.shape[:2])); m = cloth(P, tone, A); r0 = 5; m['folds'] = [(P[r0:, k], A[k], u[r0:]) for k in ends]; return m
def swung(cols=104, rows=15):
    """伞裙：褶子就是布自己垂出来的那几道，照原样，只把点挪到弯得急的地方"""
    G = rowed(sheet('swing'), rows); c = G.shape[1]; low = G[rows // 2:]; e = np.roll(low, -1, 1) - low; turn = np.linalg.norm(np.roll(e, -1, 1) - e, axis=-1).max(0); turn = np.convolve(np.r_[turn[-3:], turn, turn[:3]], np.ones(7) / 7, 'valid'); w = .35 + turn / turn.mean(); q = np.r_[0, np.cumsum(w)] / w.sum(); A = np.interp(np.arange(cols) / cols, q, np.arange(c + 1) / c)
    B = spread(G, .040); dip_ = ((np.linalg.norm((B - V(0, 0, TZ)) * V(1, 0, 1), axis=-1) - np.linalg.norm((G - V(0, 0, TZ)) * V(1, 0, 1), axis=-1))); u = np.linspace(0, 1, rows); P = at_(G, A); D = at_(dip_[..., None], A)[..., 0]; P[..., 1] += np.clip(D, -.012, .012) * .9 * (u ** 2)[:, None]
    tone = .60 - .58 * sm((D - (.0150 - .0085 * u)[:, None]) / .0040); m = cloth(P, tone, A); last = dip_[-1]; m['folds'] = []
    for k in np.flatnonzero((last > np.roll(last, 1)) & (last >= np.roll(last, -1)) & (last > .010)):
        j, path = k, []
        for r in range(rows - 1, 1, -1):
            j = (j + np.argmax(dip_[r, (j + np.arange(-3, 4)) % c]) - 3) % c
            if dip_[r, j] < .0050: break
            path.append((G[r, j], j / c, u[r]))
        if len(path) > 4: path = path[::-1]; m['folds'].append((np.array([q[0] for q in path]), np.array([q[1] for q in path]), np.array([q[2] for q in path])))
    return m
def ribbon(P, N, width):
    """沿着折边描一笔：越往裙边越粗"""
    n = len(P); w = (width * np.linspace(.12, 1, n) ** .8)[:, None]; S_ = nz(np.cross(np.gradient(P, axis=0), N)); X = np.stack([P - S_ * w, P + S_ * w], 1).reshape(-1, 3) + np.repeat(N, 2, 0) * .0016; i = np.arange(n - 1) * 2
    T = np.concatenate([np.stack([i, i + 1, i + 2], 1), np.stack([i + 1, i + 3, i + 2], 1)]); NN = np.repeat(N, 2, 0)
    if (np.cross(X[T[:, 1]] - X[T[:, 0]], X[T[:, 2]] - X[T[:, 0]]) * NN[T[:, 0]]).sum() < 0: T = T[:, ::-1]
    return X, NN, T
def tuck(X, N, deep): return X - N * (deep * sm((X[:, 1] - .748) / .055))[:, None]   # 盖在裙子、裤子里面的上沿往里收：弯腿的时候不顶出来
SKIRTS = {'bottom-skirt': pleated, 'bottom-swing': swung}
# 裙子上的斜腰带：贴着胯
hip_s = pelvis(.0150, .84, 1.0)

belt_s = strip(hip_s, .0070, .944, -.12, .0135)
SK = around(belt_s, .9290, -22); SN = nz(grad(belt_s, SK[None]))[0]
buck_s = cut(turned(supe((0, 0, 0), (.0270, .0210, .0062), 4.), SK + SN * .0035, frame(SN)), turned(supe((0, 0, 0), (.0145, .0100, .02), 4.), SK + SN * .0035, frame(SN)), .002)

# 腿套：罗纹，往下张开盖住鞋口
WARM = [(.530, .056, 0), (.490, .0625, 0), (.430, .066, .001), (.370, .068, .002), (.310, .073, .004), (.258, .084, .008), (.212, .096, .013), (.170, .102, .015)]
def ribs(P):
    c = np.array([shaft(y) for y in np.linspace(.54, .14, 40)]); cx = np.interp(-P[:, 1], -c[:, 1], c[:, 0]); cz = np.interp(-P[:, 1], -c[:, 1], c[:, 2]); return np.cos(15 * np.arctan2(P[:, 0] - cx, P[:, 2] - cz)) * np.interp(P[:, 1], [.17, .28, .48, .52], [.0052, .0042, .0032, 0])
warm_ = sweep([[*(shaft(y) + V(x, 0, .014 * (.52 - y) / .34)), r] for y, r, x in WARM], 34, k=.0)
warmer = (lambda P: warm_(P) - ribs(P))
warmer = keep(warmer, half(shaft(.512), AN - KN), lambda P: .174 - P[:, 1] + .10 * (P[:, 2] - AN[2] - .05), *OWN(.014), k=.008)
warmer = cut(warmer, sweep([[*(shaft(.225) + V(.011, 0, .012)), .074], [*(shaft(.130) + V(.015, 0, .016)), .098]], 8), .006)
warmer = join(warmer, ring(shaft(.508), KN - AN, .0500, .0140), k=.007)


UP = lambda x, lo=.915, hi=1.43: ((-x, lo, -.23), (x, hi, .17))
NEW = {
    'bomber': (bomber, *UP(.54), .0058, 15000), 'bombcollar': (bomb_c, (-.11, 1.28, -.17), (.11, 1.45, .06), .0046, 1800), 'bombcuff': (bomb_w, (-.52, .915, -.08), (.52, 1.12, .15), .0052, 1700), 'under': (under, (-.20, 1.03, -.19), (.20, 1.42, .10), .0070, 3000),
    'shell': (shell, *UP(.54), .0070, 13000), 'funnel': (funnel, (-.11, 1.27, -.16), (.11, 1.51, .07), .0048, 1900), 'shellzip': (shell_z, (-.03, 1.02, -.02), (.03, 1.46, .12), .0030, 1300),
    'slouch': (slouch, *UP(.54), .0070, 13000), 'slouchtrim': (slou_t, (-.20, 1.24, -.19), (.20, 1.44, .10), .0044, 2800), 'slouchcuff': (slou_w, (-.52, .915, -.08), (.52, 1.12, .15), .0052, 1700),
    'puffer': (puffer, *UP(.54), .0068, 13500), 'crew': (crew, (-.09, 1.31, -.14), (.09, 1.42, .05), .0044, 1400),
    'trimbody': (trim_b, (-.25, 1.02, -.21), (.25, 1.43, .13), .0060, 7000), 'armlet': (grip_, (-.50, .94, -.11), (.50, 1.24, .12), .0050, 5200), 'elbow': (elbow, (-.36, 1.03, -.13), (.36, 1.17, .03), .0050, 1100),
    'tightsleg': (tights_, *LEFT(.18, .89), .0058, 4200), 'capri': (capri, *LEFT(.43, .89), .0054, 3400), 'brief': (brief, *LEFT(.61, .89), .0054, 2000), 'calf': (calf, *LEFT(.24, .56), .0048, 2600),
    'long': (long_s, *LEFT(.17, .54), .0050, 3000), 'short': (short_s, *LEFT(.17, .33), .0044, 1700), 'safe': (under_s, *LEFT(.70, .97), .0060, 1500),
    'belt': (belt_b, (-.19, .88, -.21), (.19, 1.00, .12), .0042, 1700), 'buckle': (buckle, tuple(BK - .034), tuple(BK + .034), .0024, 700), 'strap': (strap_, (.02, .72, -.02), (.24, .95, .17), .0034, 700), 'tag': (tag, tuple(HG[-1] - .032), tuple(HG[-1] + .036), .0028, 400),
    'swingbelt': (belt_s, (-.21, .87, -.23), (.21, 1.00, .14), .0042, 1700), 'swingbuckle': (buck_s, tuple(SK - .036), tuple(SK + .036), .0024, 700), 'warmer': (warmer, (.012, .14, -.26), (.29, .55, .09), .0048, 7000),
}
PIECES.update(NEW)
NEED = {
    'top-bomber': ['bomber', 'bombcollar', 'bombcuff', 'under', 'collar'], 'top-shell': ['shell', 'funnel', 'shellzip', 'bombcuff'], 'top-slouch': ['slouch', 'slouchtrim', 'slouchcuff', 'tank', 'tanktrim'],
    'top-puffer': ['puffer', 'crew', 'bombcuff'], 'top-armlet': ['trimbody', 'vesttrim', 'collar2', 'zipper', 'armlet', 'elbow'],
    'bottom-belted': ['sport', 'belt', 'buckle', 'strap', 'tag'], 'bottom-skirt': ['safe'], 'bottom-swing': ['safe', 'swingbelt', 'swingbuckle'],
    'legs-bare': ['short'], 'legs-slouch': ['sock'], 'legs-long': ['long'], 'legs-calf': ['calf', 'short'], 'legs-capri': ['capri', 'short'], 'legs-tights': ['tightsleg'], 'legs-single': ['tightsleg', 'brief', 'short'],
    'legs-pads': ['pad', 'sock'], 'legs-warmers': ['warmer'], 'legs-longpads': ['pad', 'long'],
}
ONE = {'sport', 'tightsleg', 'capri', 'brief', 'calf', 'long', 'short', 'safe', 'warmer', 'legs'}   # 只做了左边的


def w_arm(X): W = np.zeros((len(X), len(NAMES))); armw(X, W, np.ones(len(X), bool), 1.); return W
def w_strap(X): return w_pants(X)
def w_warm(X):
    """腿套：上面跟小腿，张开的裤脚口跟着鞋"""
    W = np.zeros((len(X), len(NAMES))); q = X[:, 0] > 0; f = sm((.36 - X[:, 1]) / .17) * .92; twist(W, q, 'LeftShin', seg(X, 'LeftShin', 'LeftFoot'), 1 - f); put(W, q, 'LeftFoot', f); return W
def make(name):
    t0 = time.time(); need = list(NEED[name]) + (['waistband', 'belly'] if name.startswith('bottom') else ['legs'] if name.startswith('legs') else [])
    solid = [k for k in need if k not in ('legs', 'belly')]; f_ = {k: (lambda g, one: (lambda P: g(ab(P))) if one else g)(PIECES[k][0], k in ONE) for k in solid}
    body_all[:] = SKIN + list(f_.values()); near = lambda P: np.min([g(P) for g in f_.values()], 0)
    M = shapes(need, name, PIECES); wear = Wear(); got = lambda k, w: (*M[k], w(M[k][0])); twin = lambda k, w: mirror(M[k], w(M[k][0])); parts = {}
    def rings(f, m, w, y): hem_ring(wear, f, M[m], w, y)
    if name == 'top-bomber':
        w = w_sleeved(bomb_b, bomb_s); X, N, T = M['bomber']; t = along_arm(X); W = w(X); dark = lambda X, N: ((bomb_in(X) < .004) & ((N[:, [0, 2]] * nz((X - V(0, 0, TZ)) * V(1, 0, 1))[:, [0, 2]]).sum(1) < -.35) & (X[:, 1] < 1.33)).astype(float)
        # 上半截（肩和上臂）撞色，下摆一圈深色
        yoke = np.maximum((ab(X) - S0) @ ad - .100, 1.226 - X[:, 1]); top, rest = split(X, N, T, W, yoke); X, N, T, W = rest; hem, main = split(X, N, T, W, np.where(np.abs(X[:, 0]) < .175, X[:, 1] - 1.069, .05))
        for c, q in (('collar', top), ('shirt', main), ('shorts', hem)): wear.add(c, q, inside=dark)
        wear.add('shorts', got('bombcollar', w_neck), .7); wear.add('shorts', got('bombcuff', w_wrist), .7); X, N, T = M['under']; X = X - N * (.014 * sm((np.abs(X[:, 0]) - .056) / .02))[:, None]; wear.add('stripe', (X, N, T, w_tank(X)), .5); wear.add('stripe', got('collar', w_neck), .7)
    if name == 'top-shell':
        w = w_sleeved(shell_b, shell_s); X, N, T = M['shell']; W = w(X); t = along_arm(X); arm_ = (np.abs(X[:, 0]) > .158) & (X[:, 1] < 1.33); ends = lambda X: (.112 - np.abs(X[:, 0])) * .6   # 折线到胸口两边就收，不伸进袖子底下
        # 胸前折线：上面主色，中间一条奶白，下面主色；袖子手肘上面一圈奶白，下面撞色
        line = X[:, 1] - 1.150 - .52 * np.abs(X[:, 0]); up_ = np.where(arm_, (.62 - t) * .25, line - .046); hi_ = split(X, N, T, W, up_); wear.add('shirt', hi_[1]); X, N, T, W = hi_[0]
        t = along_arm(X); arm_ = (np.abs(X[:, 0]) > .158) & (X[:, 1] < 1.33); lo_ = split(X, N, T, W, np.where(arm_, np.minimum(.86 - t, t - .60) * .25, np.minimum(X[:, 1] - 1.150 - .52 * np.abs(X[:, 0]), ends(X)))); wear.add('sock', lo_[1]); X, N, T, W = lo_[0]; arm_ = np.abs(X[:, 0]) > .158
        low, out_ = split(X, N, T, W, np.where(arm_, .05, -.05)); wear.add('collar', out_); X, N, T, W = low; hem, main = split(X, N, T, W, X[:, 1] - 1.066); wear.add('collar', hem); wear.add('shirt', main)
        X, N, T, W = got('funnel', w_neck); low, top = split(X, N, T, W, X[:, 1] - 1.376 - .16 * (X[:, 2] + .04)); wear.add('collar', low, .8); wear.add('shirt', top, .8, inside=lambda X, N: ((ln((X - V(0, 0, -.040)) * V(1, 0, 1)) < .0625) & (X[:, 1] > 1.38)).astype(float))
        wear.add('sock', got('shellzip', w_neck), .4); wear.add('collar', got('bombcuff', w_wrist), .7)
    if name == 'top-slouch':
        w = w_sleeved(slou_b, slou_s); X, N, T = M['slouch']; W = w(X); hem, main = split(X, N, T, W, np.where(np.abs(X[:, 0]) < .175, X[:, 1] - 1.060, .05))
        wear.add('shirt', main); wear.add('collar', hem); wear.add('collar', got('slouchtrim', w_shirt), .7); wear.add('collar', got('slouchcuff', w_wrist), .7); wear.add('shorts', got('tank', w_tank), .5); wear.add('shorts', got('tanktrim', w_tank), .5)
    if name == 'top-puffer':
        w = w_sleeved(torso, puff_s); X, N, T = M['puffer']; W = w(X); t = along_arm(X); far = (np.abs(X[:, 0]) > .125) & (X[:, 1] < 1.335)
        a, rest = split(X, N, T, W, np.where(far, (t - .815) * .25, -.05)); X, N, T, W = a; t = along_arm(X); s = (ab(X) - S0) @ ad; main, one = split(X, N, T, W, np.where(X[:, 1] < 1.36, np.minimum(s - .012, (np.abs(X[:, 0]) - .108) * 1.), -.05)); wear.add('shirt', main); wear.add('collar', one)
        X, N, T, W = rest; two, three = split(X, N, T, W, (along_arm(X) - 1.345) * .24); wear.add('sock', two); wear.add('stripe', three)
        wear.add('collar', got('crew', w_neck), .7); wear.add('collar', got('bombcuff', w_wrist), .7)
    if name == 'top-armlet':
        X, N, T = M['trimbody']; W = w_tank(X); side = np.abs(X[:, 0]) - np.interp(X[:, 1], [1.04, 1.12, 1.20, 1.27, 1.36], [.072, .084, .094, .072, .040]); mid, out_ = split(X, N, T, W, side); wear.add('collar', out_)
        X, N, T, W = mid; low, up_ = split(X, N, T, W, X[:, 1] - 1.236 + .55 * np.abs(X[:, 0])); wear.add('shirt', low); X, N, T, W = up_; one, two = split(X, N, T, W, X[:, 1] - 1.262 + .55 * np.abs(X[:, 0])); wear.add('sock', one); wear.add('shirt', two)
        wear.add('collar', got('vesttrim', w_tank), .5); wear.add('collar', got('collar2', w_neck), .8); wear.add('sock', got('zipper', w_neck), .5)
        X, N, T = M['armlet']; t = along_arm(X); a, b = split(X, N, T, w_arm(X), (t - 1.42) * .24); wear.add('collar', a, .7); X, N, T, W = b; b, c = split(X, N, T, W, (along_arm(X) - 1.56) * .24); wear.add('sock', b, .7); wear.add('shirt', c, .7); wear.add('shirt', got('elbow', w_arm), .6)
    if name == 'bottom-belted':
        full = lambda m: mirror(m[:3], m[3]); X, N, T = M['sport']; W = w_pants(X); dark = lambda X, N: inleg(X, N, sport_in, .82)
        c = np.array([shaft(y) for y in np.linspace(1.12, .25, 60)]); cx, cz = np.interp(-X[:, 1], -c[:, 1], c[:, 0]), np.interp(-X[:, 1], -c[:, 1], c[:, 2]); a = np.arctan2(X[:, 2] - cz, X[:, 0] - cx)
        # 外侧裤脚一片翻过来的撞色
        off, on_ = split(X, N, T, W, .762 - .16 * np.abs(wrap(a - .15)) - X[:, 1]); wear.add('shorts', full(off), inside=dark); wear.add('stripe', full(on_), inside=dark)
        wear.add('stripe', got('belt', w_hips), .6); wear.add('sock', got('buckle', w_hips), .5); X = M['strap'][0]; wear.add('stripe', (*M['strap'], w_strap(X)), .6); X = M['tag'][0]; wear.add('sock', (*M['tag'], w_strap(X)), .5)
    if name in SKIRTS:
        # 第 0 格：这一点是裙子，画的时候一定要在腿外面（1 外面那层，.6 里子）
        m = SKIRTS[name](); X, N, T = m['X'], m['N'], m['T']; extra = np.c_[w_cloth(m['a'], m['u']), m['tone'], m['inside'], m['u']]; k = len(NAMES)
        def put_(q, colour):
            X, N, T, E = q; P = np.zeros((len(X), 4)); P[:, 0] = np.where(E[:, k + 1] > .5, .6, 1.); P[:, 1] = E[:, k]; P[:, 2] = (E[:, k + 1] < .5) * (E[:, k] > .3); P[:, 3] = COLOURS.index(colour) / 255; wear.p.append((X, N, T, P, np.where(E[:, k + 1] > .5, .10, .85), E[:, :k]))
        main, hem = split(X, N, T, extra, m['u'] - .90); put_(main, 'shorts'); put_(hem, 'stripe')
        for F, a, u in m['folds']:
            z = np.linspace(0, len(F) - 1, 16); s = np.arange(len(F)); a = np.unwrap(np.broadcast_to(a, len(F)) * 2 * np.pi) / 2 / np.pi; F = np.array([np.interp(z, s, F[:, i]) for i in range(3)]).T; q = ribbon(F, nz((F - V(0, 0, TZ)) * V(1, 0, 1.3)), .0030); P = np.zeros((len(q[0]), 4)); P[:, 0] = 1; P[:, 1] = .6; P[:, 3] = COLOURS.index('ink') / 255; wear.p.append((*q, P, np.zeros(len(q[0])), w_cloth(np.repeat(np.interp(z, s, a), 2), np.repeat(np.interp(z, s, u), 2))))
        X, N, T = M['safe']; X = tuck(X, N, .0135); wear.add('pad', mirror((X, N, T), w_leg(X)), .5)
        if name == 'bottom-swing': wear.add('stripe', got('swingbelt', w_hips), .6); wear.add('sock', got('swingbuckle', w_hips), .5)
    if name.startswith('legs'):
        for k in ('tightsleg', 'capri', 'brief'):
            if k in M: M[k] = (tuck(M[k][0], M[k][1], .0135), *M[k][1:])
        kind = name[5:]; full = lambda q: mirror(q[:3], q[3]); one = lambda k, w: (*M[k], w(M[k][0])); hides = [f_[k] for k in need if k in ('tightsleg', 'capri', 'brief', 'calf', 'long', 'short', 'warmer')]
        def swoosh(q):
            """外侧一条撞色：从胯往下，到小腿转到前面来，越来越宽"""
            X, N, T, W = q; c = np.array([shaft(y) for y in np.linspace(1.0, .15, 60)]); cx, cz = np.interp(-X[:, 1], -c[:, 1], c[:, 0]), np.interp(-X[:, 1], -c[:, 1], c[:, 2]); a = np.arctan2(X[:, 2] - cz, X[:, 0] - cx); r = np.hypot(X[:, 0] - cx, X[:, 2] - cz)
            a0 = np.radians(soft(X[:, 1], [.18, .32, .46, .60, .75, 1.0], [62, 58, 34, 8, -4, 8])); wide_ = soft(X[:, 1], [.18, .30, .42, .55, .70, .85, .98], [.066, .064, .046, .026, .032, .030, .016]); return split(X, N, T, W, wide_ - np.abs(wrap(a - a0)) * r)
        def flip(q): X, N, T, W = mirror(q[:3], q[3]); n = len(q[0]); return X[n:], N[n:], T[len(q[2]):] - n, W[n:]
        both_ = lambda c, q, l=.9: wear.add(c, full(q), l)
        if kind in ('tights', 'capri'): off, on_ = swoosh(one('tightsleg' if kind == 'tights' else 'capri', w_leg)); both_('hose', off); both_('stripe', on_)
        if kind == 'single': off, on_ = swoosh(one('tightsleg', w_leg)); wear.add('hose', off); wear.add('stripe', on_); wear.add('hose', flip(one('brief', w_leg))); wear.add('sock', flip(one('short', w_sock)))
        if kind == 'calf': off, on_ = split(*one('calf', w_leg), .030 - np.abs(M['calf'][0][:, 1] - .395 - .22 * (M['calf'][0][:, 0] - shaft(.395)[0]))); both_('hose', off); both_('stripe', on_)
        if kind in ('bare', 'calf', 'capri'): both_('sock' if kind != 'bare' else 'hose', one('short', w_sock), .8)
        if kind in ('slouch', 'pads'): wear.add('hose', got('sock', w_sock))
        if kind in ('long', 'longpads'):
            y = lambda q: q[0][:, 1]; q = one('long', w_sock); low, top = split(*q, y(q) - .468); a_, top2 = split(*low, y(low) - .444); b_, line = split(*a_, y(a_) - .420); both_('hose', b_); both_('stripe', line); both_('hose', top2); both_('stripe', top, .8) if False else both_('hose', top, .8)
        if kind in ('pads', 'longpads'): wear.add('pad', got('pad', w_leg), .8)
        if kind == 'warmers':
            X, N, T = M['warmer']; W = w_warm(X); low, top = split(X, N, T, W, X[:, 1] - .487); both_('hose', low); both_('stripe', top, .8)
            both_w = both(warmer); wear.draw(both_w, [[cast(warmer, shaft(y) + V(.006, 0, .006), (np.cos(g_), 0, np.sin(g_)), .20) * V(x, 1, 1) for y in (.455, .400, .330, .270, .222)] for g_ in (np.arange(15) + .5) * 2 * np.pi / 15 for x in (1, -1)], lambda X: mirror((X * 0, X * 0, np.zeros((0, 3), int)), w_warm(ab(X)))[3][np.where(X[:, 0] > 0, 0, len(X)) + np.arange(len(X))], .0028)
        # 露出来的腿。大腿根上暗一截：那儿总有裤脚、裙边罩着
        m = mirror(M['legs'], w_leg(M['legs'][0])); X = m[0]; right = X[:, 0] < 0; hid = (ab(X)[:, 1] > HIGH) | (X[:, 1] < (.225 if kind != 'warmers' else .30))
        m = (tuck(m[0], m[1], .0140), *m[1:])   # 皮肤也一起往里收，次序不变：皮肤、紧身裤、安全裤
        for k in need:
            if k in ('legs', 'pad'): continue
            here = PIECES[k][0](ab(X)) < (-.014 if k == 'sock' else -.0035)
            if kind == 'single': here &= right if k in ('brief', 'short') else ~right
            hid |= here
        if 'pad' in need: hid |= pad(X) < -.004
        if {'tightsleg', 'capri', 'brief'} & set(need): hid |= (X[:, 1] > .735) & (np.abs(X[:, 0]) < .036)
        parts['legs'] = flesh(m[:3], m[3], hid, lambda Q: np.minimum(NEAR(Q), near(Q)))
        for q in [parts['legs']] + wear.p: P = q[3]; P[:, 1] = np.minimum(P[:, 1], np.interp(q[0][:, 1], [.755, .790], [.6, .05]))
        if not len(parts['legs'][2]): parts.pop('legs')
    if name.startswith('bottom'):
        plain_front(wear)
        wear.add('stripe' if name == 'bottom-skirt' else 'shorts', got('waistband', w_hips), .8)
        X, N, T = M['belly']; skin_ = flesh((X, N, T), w_belly(X), (X[:, 1] + .10 * (X[:, 2] - TZ) < .978) | (X[:, 1] > 1.160), lambda Q: np.minimum(NEAR(Q), near(Q)))
        parts['legs'] = skin_
    print(name, write(f'{OUT}/wear/{name}.bin', dict(wear=wear.all(), **parts)), f'{time.time() - t0:.0f} 秒', flush=True)


if __name__ == '__main__':
    for k in [k for k in sys.argv[1:] if k != 'draft'] or list(NEED): make(k)
