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
def hug(high, lo, hi=HIGH + .03): return keep(lambda P: leg_l(P) - high, half(shaft(lo), KN - AN if lo < KN[1] else HIP - KN), half(shaft(hi), KN - HIP), k=.004)
tights_ = hug(.0062, .200); capri = join(hug(.0062, .455), ring(shaft(.462), KN - AN, .0478, .0088), k=.005); brief = join(hug(.0062, .645), ring(shaft(.650), HIP - KN, .0600, .0085), k=.005)
calf = join(hug(.0062, .262, .520), ring(shaft(.514), KN - AN, .0470, .0095), ring(shaft(.268), KN - AN, .0395, .0088), k=.005)
long_s = keep(lambda P: leg_l(P) - .0080, half(shaft(.500), AN - KN), half(shaft(.20), KN - AN), k=.004); long_s = join(long_s, ring(shaft(.490), KN - AN, .0475, .0120), k=.006)
short_s = join(keep(lambda P: leg_l(P) - .0075, half(shaft(.290), AN - KN), half(shaft(.20), KN - AN), k=.004), ring(shaft(.286), KN - AN, .0430, .0125), k=.006)
under_s = hug(.0098, .768, .868)   # 裙子里面的安全裤，压力裤外面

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

# ———— 裙子：直接折出来，不用体积捏（体积捏的褶子是圆的，像硬壳）。
# 轮廓先贴着胯，过了胯再往外撇；褶上窄下宽，每一片宽窄深浅都不一样；折边压着旁边那片，压住的地方是深色
def hipline(u): return np.interp(u, np.linspace(0, 1, 21), np.convolve(np.pad(np.interp(np.linspace(0, 1, 21), [0, .13, .27, .50, .75, 1], [.120, .1275, .1510, .1770, .1970, .2300]), 2, 'edge'), [.1, .2, .4, .2, .1], 'valid'))
FLAT = lambda u: np.interp(u, [0, .45, 1], [.845, .80, .86])
def cloth(columns, hem, rows=15, thick=.0042):
    """columns(u) → 一圈每个点的 (角度, 半径, 深浅 0–.6)，从腰（u=0）到裙边（u=1）；hem(角度) → 裙边高低。
    外面一层、里面一层、裙边缝上"""
    U = np.linspace(0, 1, rows) ** 1.15; grid, tone = [], []
    for u in U:
        a, r, t = columns(u); y = .978 + (.758 - .978) * u + hem(a) * u ** 3; f = FLAT(u); q = np.c_[np.sin(a) * r, y, TZ + np.cos(a) * r * f]; q[:, 1] -= .10 * (q[:, 2] - TZ) * (1 - .45 * u); grid.append(q); tone.append(t)
    G = np.array(grid); R, C = G.shape[:2]; idx = lambda i, j: i * C + j % C
    quads = np.array([[idx(i, j), idx(i + 1, j), idx(i + 1, j + 1), idx(i, j + 1)] for i in range(R - 1) for j in range(C)]); T = np.r_[quads[:, [0, 1, 2]], quads[:, [0, 2, 3]]]; X = G.reshape(-1, 3)
    axis = lambda X: nz((X - V(0, 0, TZ)) * V(1, 0, 1 / .85 ** 2))
    FN = np.cross(X[T[:, 1]] - X[T[:, 0]], X[T[:, 2]] - X[T[:, 0]])
    if (FN * axis(X)[T[:, 0]]).sum() < 0: T = T[:, ::-1]; FN = -FN
    N = np.zeros_like(X); front = (nz(FN) * axis(X)[T[:, 0]]).sum(1) > .25   # 折回去的背面不参加，折边才不会糊
    for k in range(3): np.add.at(N, T[front, k], FN[front])
    N = nz(nz(N + 1e-12) * .62 + axis(X) * .38); lo = int(R * .30)
    inn = X[lo * C:] - axis(X[lo * C:]) * thick; n = len(X); m = len(inn); T2 = T[(T >= lo * C).all(1)] - lo * C + n; T2 = T2[:, ::-1]
    e = np.arange(C); a, b = (R - 1) * C + e, (R - 1) * C + (e + 1) % C; a2, b2 = a - lo * C + n, b - lo * C + n; rim = np.r_[np.c_[a, a2, b], np.c_[b, a2, b2]]
    if (np.cross(X[b[0]] - X[a[0]], inn[a[0] - lo * C] - X[a[0]]) @ V(0, 1, 0)) < 0: rim = rim[:, ::-1]
    return dict(X=np.r_[X, inn], N=np.r_[N, -axis(inn)], T=np.r_[T, T2, rim], tone=np.r_[np.concatenate(tone), np.full(m, .02)], u=np.r_[np.repeat(U, C), np.repeat(U[lo:], C)], inside=np.r_[np.zeros(n), np.ones(m)], grid=G)
def pleated(count=11, seed=4):
    """顺风褶：一片压一片，每片左边塞在前一片底下，右边是折边"""
    g = np.random.default_rng(seed); w = 1 + g.uniform(-.20, .20, count); e = np.r_[0, np.cumsum(w)] / w.sum() * 2 * np.pi + .16; deep = g.uniform(.78, 1.25, count); lean = g.uniform(-.5, .5, count)
    def columns(u):
        R = hipline(u); h = .0006 + .0148 * u ** 1.1; d = .0008 + .0165 * u ** 1.1; A, Q, T = [], [], []
        for i in range(count):
            a, b = e[i], e[i + 1]; o = .26 * (e[i] - (e[i - 1] if i else e[-2] - 2 * np.pi)); k = deep[i]; w_ = b - a; r = R * (1 + .020 * np.cos(3 * a + 1.) * u)
            # 塞进去的头、刚露出来的地方（深色）、中间、快到折边、折边
            for t, dr, s in ((-o, -d * k, .02), (.02 * w_, -d * k * .62, .02), ((.10 + .14 * u) * w_, -d * k * .30, .10), ((.34 + .10 * u) * w_, h * k * .10, .58), (.72 * w_, h * k * .72, .60), (.965 * w_, h * k, .60), (w_, h * k * .93, .60)): A.append(a + t); Q.append(r + dr); T.append(s)
        return np.array(A), np.array(Q), np.array(T)
    dips = np.interp
    def hem(a):
        i = np.arange(len(a)) % 7; k = np.arange(len(a)) // 7; return np.array([.010, .008, .005, -.001, -.006, -.010, -.008])[i] * deep[k % count] + .006 * np.cos(2 * a + .6)
    m = cloth(columns, hem); m['folds'] = [m['grid'][:, i * 7 + 5] for i in range(count)]; return m
def circled(count=8, seed=11):
    """伞裙：布往下垂出一个个圆筒，筒和筒之间夹出一道深沟，起头有高有低"""
    g = np.random.default_rng(seed); w = 1 + g.uniform(-.28, .28, count); e = np.r_[0, np.cumsum(w)] / w.sum() * 2 * np.pi + .30; deep = g.uniform(.75, 1.3, count); start = g.uniform(.12, .42, count); S_ = np.array([-1, -.90, -.72, -.45, 0, .45, .72, .90])
    def columns(u):
        R = hipline(u); A, Q, T = [], [], []
        for i in range(count):
            a, b = e[i], e[i + 1]
            for s in S_:
                j = i if s > 0 else (i if abs(s) < 1 else i); g_ = np.clip((u - start[i]) / (1 - start[i]), 0, 1) ** 1.25; edge = np.clip((u - min(start[i], start[i - 1] if s < 0 else start[(i + 1) % count])) / .7, 0, 1) ** 1.25; k = abs(s)
                amp = .0225 * deep[i] * g_; dr = amp * (.55 - 1.0 * k ** 2.2) * (1 - (k > .95)) + (k > .95) * -.0125 * edge
                A.append((a + b) / 2 + s * (b - a) / 2 * (1 - .10 * (k in (.72, .90)) * u * -1)); Q.append(R * (1 + .024 * np.cos(2 * a + .4) * u) + dr); T.append(.60 - (.60 - .02) * sm((k - .62) / .22) * np.clip(edge * 1.7, 0, 1))
        return np.array(A), np.array(Q), np.array(T)
    def hem(a): i = np.arange(len(a)) % 8; k = np.arange(len(a)) // 8; return (np.array([.012, .008, .002, -.005, -.009, -.005, .002, .008])[i]) * deep[k % count] + .007 * np.cos(2 * a + .8)
    m = cloth(columns, hem); m['folds'] = [m['grid'][int(15 * start[i] * .8) + 2:, i * 8] for i in range(count)]; return m
def ribbon(P, N, width):
    """沿着折边描一笔：越往裙边越粗"""
    n = len(P); w = (width * np.linspace(.12, 1, n) ** .8)[:, None]; S_ = nz(np.cross(np.gradient(P, axis=0), N)); X = np.stack([P - S_ * w, P + S_ * w], 1).reshape(-1, 3) + np.repeat(N, 2, 0) * .0016; i = np.arange(n - 1) * 2
    T = np.concatenate([np.stack([i, i + 1, i + 2], 1), np.stack([i + 1, i + 3, i + 2], 1)]); NN = np.repeat(N, 2, 0)
    if (np.cross(X[T[:, 1]] - X[T[:, 0]], X[T[:, 2]] - X[T[:, 0]]) * NN[T[:, 0]]).sum() < 0: T = T[:, ::-1]
    return X, NN, T
def tuck(X, N, deep): return X - N * (deep * sm((X[:, 1] - .792) / .055))[:, None]   # 盖在裙子、裤子里面的上沿往里收：弯腿的时候不顶出来
SKIRTS = {'bottom-skirt': pleated, 'bottom-swing': circled}
# 裙子上的斜腰带：贴着胯
hip_s = dip(lathe((0, 0, TZ), (0, 1, 0), [(.86, .176), (.890, .1755), (.915, .166), (.945, .150), (.972, .1345), (.984, .129)], .83, .006))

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
        m = SKIRTS[name](); X, N, T = m['X'], m['N'], m['T']; extra = np.c_[w_skirt(X), m['tone'], m['inside'], m['u']]; k = len(NAMES)
        def put_(q, colour):
            X, N, T, E = q; P = np.zeros((len(X), 4)); P[:, 1] = E[:, k]; P[:, 2] = (E[:, k + 1] < .5) * (E[:, k] > .3); P[:, 3] = COLOURS.index(colour) / 255; wear.p.append((X, N, T, P, np.where(E[:, k + 1] > .5, .10, .85), E[:, :k]))
        main, hem = split(X, N, T, extra, m['u'] - .88); put_(main, 'shorts'); put_(hem, 'stripe')
        for F in m['folds']: F = F[3:]; F = np.array([np.interp(np.linspace(0, len(F) - 1, 16), np.arange(len(F)), F[:, i]) for i in range(3)]).T; q = ribbon(F, nz((F - V(0, 0, TZ)) * V(1, 0, 1.3)), .0030); P = np.zeros((len(q[0]), 4)); P[:, 1] = .6; P[:, 3] = COLOURS.index('ink') / 255; wear.p.append((*q, P, np.zeros(len(q[0])), w_skirt(q[0])))
        X, N, T = M['safe']; X = tuck(X, N, .026); wear.add('pad', mirror((X, N, T), w_leg(X)), .5)
        if name == 'bottom-swing': wear.add('stripe', got('swingbelt', w_hips), .6); wear.add('sock', got('swingbuckle', w_hips), .5)
    if name.startswith('legs'):
        for k in ('tightsleg', 'capri', 'brief'):
            if k in M: M[k] = (tuck(M[k][0], M[k][1], .014), *M[k][1:])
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
        for k in need:
            if k in ('legs', 'pad'): continue
            here = PIECES[k][0](ab(X)) < (-.014 if k == 'sock' else -.0035)
            if kind == 'single': here &= right if k in ('brief', 'short') else ~right
            hid |= here
        if 'pad' in need: hid |= pad(X) < -.004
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
