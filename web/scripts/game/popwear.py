"""潮玩人物的衣服：上衣几款、下装几款，随便搭。网页里（src/game/scene/popwear.ts）和鞋子拼成一块网格，画一次。

跑：python scripts/game/popwear.py [draft] [top-tee bottom-pants …]（在 web/ 下），不写名字就全做，出 public/game/pop/wear/*.bin。
下装的文件里还有 legs：露在外面的腿。"""
from pop import *

COL = COLOURS.index
Y = lambda lo, hi: [lambda P: lo - P[:, 1], lambda P: P[:, 1] - hi]
def ring(c, axis, R, r, flat=1.):
    """一圈圆边"""
    c = np.asarray(c, float); n = nz(np.asarray(axis, float))
    def f(P): q = P - c; h = q @ n; d = ln(q - h[:, None] * n); return np.sqrt((d - R) ** 2 + (h * flat) ** 2) - r
    return f
def around(f, y, turn, out=.40, z=TZ, x=0., dy=0.):
    """从外面往轴心照：高 y、朝 turn 度（0 = 正前，90 = 左）那个方向上，衣服表面的点"""
    a = np.radians(turn); return cast(f, (x, y, z), (np.sin(a), dy, np.cos(a)), out)
def mirror(m, W):
    """左边做好了，右边照镜子"""
    X, N, T = m; n = len(X); L_, R_ = [I[k] for k in NAMES if k.startswith('Left')], [I[k.replace('Left', 'Right')] for k in NAMES if k.startswith('Left')]; W2 = W.copy(); W2[:, L_], W2[:, R_] = W[:, R_], W[:, L_]
    return np.r_[X, X * mir], np.r_[N, N * mir], np.r_[T, T[:, ::-1] + n], np.r_[W, W2]


# ———— 上衣
def tank_body(prof, k=.034): return join(lathe((0, 0, TZ), (0, 1, 0), prof, .81, .012), both(cone((.030, 1.346, -.050), S, .032, .043)), k=k)
LONG = [(.968, .100), (.973, .131), (.986, .144), (1.006, .146), (1.028, .137), (1.060, .128), (1.100, .123), (1.150, .128), (1.190, .130), (1.236, .121), (1.268, .112), (1.298, .101), (1.324, .085), (1.350, .066), (1.374, .053), (1.396, .046)]
long_ = tank_body(LONG); out2 = keep(cone(S0, S0 + ad * .195, .044, .076), half(S0 + ad * .184, -ad), k=.014); in2 = cone(S0 + ad * .09, S0 + ad * .26, .028, .081)
def tee_(body_, out_, in_): f = join(body_, both(cut(out_, in_, .006)), k=.030); return cut(f, both(in_), .005)
zip_ = tee_(long_, out2, in2)
collar2 = keep(sweep([[0, 1.316, -.050, .066], [0, 1.340, -.050, .066], [0, 1.385, -.046, .0625], [0, 1.445, -.036, .0590]], 14), lambda P: P[:, 1] - 1.424 - .16 * (P[:, 2] + .04), k=.009)
front = lambda f, x, y: cast(f, (x, y, 0), (0, 0, 1), .2)
both_f = join(zip_, collar2)
ZIP = np.array([front(both_f, 0, y) for y in np.linspace(1.250, 1.402, 9)])
zipper = join(sweep(np.c_[ZIP + V(0, 0, .0005), np.full(9, .0072)], 18, flat=(V(0, 0, 1), .75)), supe(ZIP[-1] + V(0, -.012, .0085), (.0095, .0200, .0065), 3.2), sweep([[*(ZIP[-1] + V(0, .006, .010)), .0052], [*(ZIP[-1] + V(0, .017, .007)), .0045]], 5), k=.002)
# 背心：袖窿和领口各一圈边
arm_hole = both(cone(S + V(.002, .004, 0), S + ad * .20, .050, .080)); whole = join(lathe((0, 0, TZ), (0, 1, 0), LONG[:-4] + [(1.318, .090), (1.346, .068), (1.368, .042)], .81, .012), both(cone((.028, 1.344, -.050), (.092, 1.314, -.052), .032, .037)), k=.030)
rim_ = lambda hole, w_: lambda P: smax(np.abs(whole(P)) - .0085, np.abs(hole(P)) - w_, .006)
# 左右肩带不同宽，下摆斜裁。保留 whole 给另一款高领背心使用。
scoop = ell((.013, 1.377, -.023), (.061, .056, .079))
tank = keep(cut(cut(whole, arm_hole, .006), scoop, .008),
            half((0, 1.062, 0), (-.115, 1, 0)), k=.009)
tank_trim = join(rim_(arm_hole, .0095), rim_(scoop, .0095))
# 无袖高领：身子和袖窿跟背心一样，只是不挖领口。以前肩膀贴着皮肤盖到头，手一垂就碎成一条条
vest = keep(cut(whole, arm_hole, .006), half((0, 1.004, 0), (0, 1, 0)), k=.012); vest_trim = rim_(arm_hole, .0095)
# 长袖外套：袖子一直到手腕，袖口收一圈
W_ = L('Hand'); slv = lambda a, b, t: a * (1 - t) + b * t
sleeve_long = both(cut(sweep([[*S0, .044], [*slv(S, E, .35), .056], [*slv(S, E, .8), .064], [*slv(E, W_, .15), .064], [*slv(E, W_, .55), .064], [*slv(E, W_, .74), .054], [*slv(E, W_, .80), .046]], 24, k=.0), half(slv(E, W_, .765), W_ - E), .004)); jacket = join(keep(long_, half((0, 1.040, 0), (0, 1, 0)), k=.014), sleeve_long, k=.030)
wrist = both(keep(sweep([[*slv(E, W_, .72), .046], [*slv(E, W_, .90), .043]], 8), half(slv(E, W_, .745), W_ - E), half(slv(E, W_, .875), E - W_), k=.008))
# 球衣：长 T 恤，圆领，袖口一圈撞色
jersey = cut(zip_, ell((0, 1.408, -.026), (.060, .062, .066)), .008); jersey_trim = lambda P: smax(np.abs(zip_(P)) - .0085, np.abs(ell((0, 1.408, -.026), (.060, .062, .066))(P)) - .0100, .006)
# 帽衫：帽子搭在背上，前面两根绳子
hood_ = tee_(long_, out2, in2)
HOOD = np.array([[.012, 1.322, .030, .021], [.050, 1.350, .012, .030], [.076, 1.380, -.045, .035], [.058, 1.394, -.105, .041], [0, 1.390, -.132, .045]]); hood = join(both(sweep(HOOD, 26)), ell((0, 1.338, -.140), (.080, .062, .048)), k=.030); hood = cut(hood, cone((0, 1.345, -.050), (0, 1.485, -.030), .046, .080), .012)
def cord(x): Q = [front(hood_, x * (1 + .15 * t), 1.338 - .092 * t) for t in np.linspace(0, 1, 6)]; return join(sweep([[*(q + V(0, 0, .003)), .0052] for q in Q], 14), ell(Q[-1] + V(0, -.006, .005), (.0085, .013, .0085)), k=.003)
cords = join(cord(.026), cord(-.026))


# ———— 下装。左腿单独做、右腿照镜子：两条腿各走各的，跨大步裤裆不会拉成一片
KN, AN = L('Shin'), L('Foot'); HIP = L('Leg')
def shaft(y):
    """腿的中线：高 y 的地方在哪"""
    return HIP + (KN - HIP) * ((HIP[1] - y) / (HIP[1] - KN[1])) if y > KN[1] else KN + (AN - KN) * ((KN[1] - y) / (KN[1] - AN[1]))
OWN = lambda gap: [lambda P: gap - P[:, 0]]
# 裤子从胯上开始，上沿塞在裤腰（waistband）里面
belt = dip(lathe((0, 0, TZ), (0, 1, 0), [(.850, .110), (.905, .124), (.945, .130), (.975, .128), (.982, .118)], .84, .008))
def leg_(rows): return sweep([[*(shaft(y) + V(x, 0, z)), r] for y, x, z, r in rows], 30, k=.0)
pants = join(leg_([(.872, .006, -.010, .094), (.800, .012, -.004, .107), (.700, .018, .006, .117), (.590, .026, .014, .133), (.490, .026, .014, .149), (.420, .018, .010, .147), (.365, .008, .006, .112), (.335, .002, .002, .072)]), belt, k=.045)
# 布堆在脚踝上面：几道斜褶
def fold(y, turn, deep, wide, slope): a0 = np.radians(turn); return lambda P: deep * np.exp(-((P[:, 1] - y - slope * wrap(np.arctan2(P[:, 0] - .13, P[:, 2] + .03) - a0)) / wide) ** 2) * np.exp(-(wrap(np.arctan2(P[:, 0] - .13, P[:, 2] + .03) - a0) / .85) ** 2)
wrap = lambda a: (a + np.pi) % (2 * np.pi) - np.pi
FOLDS = [fold(.560, 10, .013, .022, .09), fold(.460, -20, .012, .020, -.08), fold(.600, 120, .012, .022, -.08), fold(.480, 170, .012, .022, .09), fold(.390, 60, .010, .017, .05), fold(.780, 170, .010, .024, .05)]
pants = (lambda g: lambda P: g(P) + sum(f(P) for f in FOLDS))(pants); pants = keep(pants, *OWN(.0022), k=.004)
cuff = keep(join(sweep([[*shaft(.345), .064], [*shaft(.262), .064]], 8), ring(shaft(.274), KN - AN, .056, .017), k=.010), half(shaft(.250), KN - AN), k=.010)
fork = lambda y0, y1, w: lambda P: np.interp(P[:, 1], [y1, y0], [w, 0]) - P[:, 0] - (P[:, 1] > y0) * .05   # 两条裤腿中间分开：从裆往下越来越宽的一道口子，正面看才是裤子，不是裙子
# 宽短裤：到膝盖上面，裤脚敞着
wide = join(leg_([(.872, .006, -.009, .094), (.800, .017, .001, .102), (.730, .024, .006, .108), (.640, .032, .010, .114), (.560, .036, .010, .118)]), belt, k=.045)
wide = keep(wide, half(shaft(.640) + V(.04, 0, 0), KN * 0 + HIP - KN + V(.0, 0, 0)), *OWN(.0022), fork(.835, .625, .026), k=.006); hollow = keep(leg_([(.760, .026, .006, .060), (.690, .030, .008, .088), (.560, .036, .010, .102)]), *OWN(.014), k=.004); wide = cut(wide, hollow, .005)
# 运动短裤：直筒，到大腿中间，外侧提起来一点再开一道小衩，裤脚敞着
SHEM = shaft(.700) + V(.02, 0, 0); SUP = nz(V(-.20, 1, .05))
sport = join(leg_([(.872, .005, -.008, .093), (.790, .017, .001, .094), (.720, .023, .006, .093), (.640, .029, .012, .094)]), belt, k=.045)
sport_in = keep(leg_([(.790, .020, .003, .040), (.750, .022, .005, .064), (.700, .025, .008, .077), (.600, .030, .013, .080)]), *OWN(.020), k=.004)
sport = keep(sport, half(SHEM, SUP), *OWN(.0022), fork(.868, .690, .034), k=.005); sport = cut(sport, sport_in, .004); sport = cut(sport, cone(SHEM + V(.108, -.020, .004), SHEM + V(.108, .046, .004), .017, .004), .004)
# 直筒长裤：到脚踝
slacks = join(leg_([(.872, .005, -.010, .094), (.800, .012, -.003, .106), (.700, .016, .002, .106), (.585, .016, .004, .102), (.440, .012, .002, .100), (.300, .006, -.004, .103), (.150, .000, -.010, .112)]), belt, k=.045); slacks = keep(slacks, half(shaft(.200), KN - AN), *OWN(.0022), k=.006); slacks = cut(slacks, keep(leg_([(.420, .010, .002, .030), (.300, .006, -.004, .084), (.120, .000, -.010, .100)]), *OWN(.012), k=.004), .005)
tube = keep(lambda P: leg_l(P) - .0065, half(shaft(.470), AN - KN), half(shaft(.20), KN - AN), k=.004); tube = join(tube, ring(shaft(.462), KN - AN, .0475, .0105), k=.006)
# leg_l（左腿）在 pop.py 里：袜子、护膝和光腿用同一条，不会一个改了一个没改
guard = keep(lambda P: leg_l(P) - .0062, half(along('LeftLeg', 'LeftShin', .70), KN - HIP), half(along('LeftShin', 'LeftFoot', .16), KN - AN), k=.007); guard = join(guard, ell(KN + V(.002, -.004, .043), (.042, .056, .021)), k=.028)
# 百褶裙和紧身裤
PLEATS = 11
def pleat(P):
    q = P - V(0, 0, TZ); a = np.arctan2(q[:, 0], q[:, 2] / .92); p = (a * PLEATS / (2 * np.pi)) % 1; saw = np.where(p < .74, p / .74, (1 - p) / .26); y = P[:, 1] + .10 * (P[:, 2] - TZ); t = np.clip((.980 - y) / .195, 0, 1); return ln(q[:, [0, 2]] / V(1, .92)), .126 + .134 * t ** .72 + (saw - .5) * .036 * t, t
skirt = lambda P: (lambda r, R, t: smax(smax((r - R) * .72, P[:, 1] + .10 * (P[:, 2] - TZ) - .982, .008), .788 + .085 * P[:, 0] - P[:, 1], .006))(*pleat(P)); under_ = lambda P: (lambda r, R, t: smax((r - R + .026) * .72, P[:, 1] - .915, .01))(*pleat(P)); skirt = join(cut(skirt, under_, .004), waist, k=.008)
tights = keep(join(lambda P: leg_l(P) - .0042, keep(ell((0, .895, TZ), (.112, .075, .092)), k=.01), k=.02), half(shaft(.170), KN - AN), *OWN(.0016), k=.003)


# ———— 权重
def w_top(X): return w_shirt(X)
def w_tank(X):
    """没有袖子：肩带跟着肩膀走，不跟手臂甩"""
    W = np.zeros((len(X), len(NAMES))); cl = sm((np.abs(X[:, 0]) - .045) / .07) * sm((X[:, 1] - 1.18) / .12) * .85
    for s_, x in (('Left', 1), ('Right', -1)): put(W, X[:, 0] * x > 0, s_ + 'Shoulder', cl)
    Y_ = X.copy(); Y_[:, 1] = np.minimum(Y_[:, 1], 1.36); spine(Y_, W, np.ones(len(X), bool), 1 - cl); return W
def w_jacket(X):
    """长袖：上半截照短袖，出了身子就跟着手臂一节一节弯"""
    W = w_shirt(X); out = sm((np.abs(X[:, 0]) - .175) / .05) * (X[:, 1] < 1.34); W *= (1 - out)[:, None]; armw(X, W, out > 0, out)
    # 站着时袖子贴着身侧，光看离手臂多远会把腰侧也算进去，一抬手就扯出尖角。离哪一块布近就跟哪一块
    own = sm((long_(X) - sleeve_long(X) + .012) / .040)[:, None]; return W * own + w_tank(X) * (1 - own)
def w_wrist(X): W = np.zeros((len(X), len(NAMES))); armw(X, W, np.ones(len(X), bool), 1.); return W
def w_neck(X): return w_collar(X)
def w_pants(X, top=.985, low=.835, foot=False):
    """左腿那一半。胯上面跟骨盆，往下交给大腿；中缝上左右两半要粘在一起"""
    W = np.zeros((len(X), len(NAMES))); every = np.ones(len(X), bool); down = sm((top - X[:, 1]) / (top - low)); a, b = seg(X, 'LeftLeg', 'LeftShin'), seg(X, 'LeftShin', 'LeftFoot'); kn_ = sm((b + .16) / .32); own = .5 + .5 * sm(X[:, 0] / np.interp(X[:, 1], [.80, .86, 1.0], [.002, .02, .10]))
    twist(W, every, 'LeftLeg', a, down * (1 - kn_) * own); twist(W, every, 'RightLeg', a, down * (1 - kn_) * (1 - own)); twist(W, every, 'LeftShin', b, down * kn_); Y_ = X.copy(); Y_[:, 1] = np.minimum(Y_[:, 1], 1.12); spine(Y_, W, every, 1 - down); return W
def w_hips(X):
    """两边一起：左右各照自己那条腿"""
    W = w_pants(ab(X)); other = mirror((X * 0, X * 0, np.zeros((0, 3), int)), W)[3][len(X):]; return np.where((X[:, 0] > 0)[:, None], W, other)
def w_belly(X): W = np.zeros((len(X), len(NAMES))); spine(X, W, np.ones(len(X), bool), 1.); return W
def w_shin(X): W = np.zeros((len(X), len(NAMES))); legw(X, W, np.ones(len(X), bool), 1., foot=False); return W

LEFT = lambda lo, hi: ((-.012, lo, -.28), (.36, hi, .22))
PIECES = {
    'tee': (shirt, (-.38, 1.02, -.21), (.38, 1.43, .13), .0060, 8000), 'collar': (collar, (-.09, 1.27, -.14), (.09, 1.50, .06), .0050, 1500),
    'zip': (zip_, (-.40, .95, -.21), (.40, 1.43, .13), .0062, 9000), 'collar2': (collar2, (-.10, 1.26, -.15), (.10, 1.51, .07), .0050, 1600), 'zipper': (zipper, (-.03, 1.21, -.02), (.03, 1.45, .10), .0030, 900),
    'vesttrim': (vest_trim, (-.25, 1.18, -.17), (.25, 1.44, .07), .0040, 2000), 'vest': (vest, (-.25, .98, -.21), (.25, 1.43, .13), .0060, 7500), 'jacket': (jacket, (-.52, .98, -.21), (.52, 1.43, .16), .0072, 12000), 'wrist': (wrist, (-.50, .98, -.06), (.50, 1.12, .13), .0052, 1800),
    'jersey': (jersey, (-.40, .95, -.21), (.40, 1.43, .13), .0062, 9000), 'jerseytrim': (jersey_trim, (-.12, 1.30, -.15), (.12, 1.44, .08), .0042, 1500),
    'tank': (tank, (-.22, 1.02, -.21), (.22, 1.42, .13), .0060, 6500), 'tanktrim': (tank_trim, (-.22, 1.22, -.16), (.22, 1.44, .06), .0042, 2600),
    'hooded': (hood_, (-.40, .95, -.21), (.40, 1.43, .13), .0062, 9000), 'hood': (hood, (-.17, 1.24, -.24), (.17, 1.49, .09), .0060, 3400), 'cords': (cords, (-.06, 1.20, -.02), (.06, 1.37, .11), .0032, 1000),
    'bubble': (bubble, (-.30, .69, -.32), (.30, 1.02, .23), .0070, 11000), 'pad': (pad, (-.22, .42, -.15), (.22, .76, .12), .0070, 3600), 'sock': (sock, (-.29, .16, -.23), (.29, .45, .07), .0056, 6400),
    'pants': (pants, *LEFT(.20, 1.01), .0072, 6500), 'cuff': (cuff, (.02, .20, -.21), (.27, .43, .06), .0054, 1500),
    'sport': (sport, *LEFT(.60, 1.01), .0058, 6200), 'slacks': (slacks, *LEFT(.15, 1.01), .0072, 5600),
    'wide': (wide, *LEFT(.52, 1.01), .0066, 6000), 'tube': (tube, (.03, .17, -.20), (.24, .51, .08), .0042, 3000), 'guard': (guard, (.0, .42, -.12), (.22, .76, .11), .0062, 1700),
    'skirt': (skirt, (-.32, .74, -.34), (.32, 1.01, .24), .0062, 11000), 'tights': (tights, *LEFT(.14, 1.00), .0064, 4000),
    'waistband': (waistband, (-.16, .935, -.18), (.16, 1.00, .09), .0042, 1300), 'belly': (belly, (-.15, .88, -.17), (.15, 1.19, .08), .0080, 900),
    'legs': (leg_l, (-.02, .20, -.20), (.24, 1.01, .10), .0060, 2600),
}


def dark_sleeve(in_): return lambda X, N: ((in_(ab(X)) < .004) & (((ab(X) - S0) @ ad) > .09) & (((ab(X) - S0) @ ad) < .186)).astype(float)
def hem_ring(wear, f, m, w, y=1.026):
    """下摆收口上面那道缝：绕一整圈，按省完三角形的实际表面抬起来，不会断成虚线。胸口、腋下不另画短褶线：两头没着落的短线看着像划痕"""
    from popforms import lifted
    n = 110; X, N, T = stroke(f, [around(f, y, a) for a in np.linspace(-200, 200, 81)], .0026, n); o = np.r_[np.arange(n) * 2, np.arange(n) * 2 + 1]
    for V_, M_, E in lifted(*m, [(X[o], N[o], T // 2 + T % 2 * n)]): P = np.zeros((len(V_), 4)); P[:, 1] = .6; P[:, 3] = COLOURS.index('ink') / 255; wear.p.append((V_, M_, E, P, np.zeros(len(V_)), w(V_)))

def soft(x, xs, ys):
    """插值，拐弯处是圆的"""
    g_ = np.linspace(xs[0], xs[-1], 400); v_ = np.interp(g_, xs, ys); k = np.hanning(91); v_ = np.convolve(np.pad(v_, 45, 'edge'), k / k.sum(), 'valid'); return np.interp(x, g_, v_)
SKIN = list(body_all)
def make(name):
    t0 = time.time(); need = dict(zip(('top-tee', 'top-zip', 'top-tank', 'top-hood', 'top-jersey', 'bottom-bubble', 'bottom-pants', 'bottom-wide', 'bottom-skirt', 'top-vest', 'top-jacket', 'bottom-widepad', 'bottom-puff', 'bottom-puffpad', 'bottom-pufftall', 'bottom-slacks'), (['tee', 'collar'], ['zip', 'collar2', 'zipper'], ['tank', 'tanktrim'], ['hooded', 'hood', 'cords'], ['jersey', 'jerseytrim'], ['bubble', 'pad', 'sock', 'legs'], ['pants', 'cuff'], ['wide', 'tube', 'legs'], ['skirt', 'tights'], ['vest', 'vesttrim', 'collar2', 'zipper'], ['jacket', 'collar2', 'zipper', 'wrist'], ['wide', 'tube', 'pad', 'legs'], ['sport', 'sock', 'legs'], ['sport', 'pad', 'sock', 'legs'], ['sport', 'tube', 'legs'], ['slacks', 'tube'])))[name]
    if name.startswith('bottom'): need = [*need, 'waistband', 'belly']
    # 只被自己这一件挡光，别的款式不算
    body_all[:] = SKIN + [(lambda f, one: (lambda P: f(ab(P))) if one else f)(PIECES[k][0], PIECES[k][1][0] > -.1) for k in need if k not in ('legs', 'belly')]
    M = shapes(need, name, PIECES); wear = Wear(); got = lambda k, w: (*M[k], w(M[k][0])); twin = lambda k, w: mirror(M[k], w(M[k][0])); parts = {}; near = lambda P: np.min([PIECES[k][0](ab(P) if PIECES[k][1][0] > -.1 else P) for k in need if k not in ('legs', 'belly')], 0)
    def legs(hide, lo):
        """露在外面的腿"""
        m = mirror(M['legs'], w_leg(M['legs'][0])); X = ab(m[0]); parts['legs'] = flesh(m[:3], m[3], hide(X) | (X[:, 1] < lo), lambda Q: np.minimum(NEAR(Q), near(Q)))
    if name == 'top-tee':
        wear.add('shirt', got('tee', w_top), inside=dark_sleeve(sleeve_in)); wear.add('collar', got('collar', w_neck), .8)
    if name == 'top-zip':
        wear.add('shirt', got('zip', w_top), inside=dark_sleeve(in2)); wear.add('collar', got('collar2', w_neck), .8); wear.add('sock', got('zipper', w_neck), .5)
        hem_ring(wear, zip_, M['zip'], w_top)
    if name == 'top-jersey':
        X, N, T, W = got('jersey', w_top); body_, cuffs = split(X, N, T, W, np.where(np.abs(X[:, 0]) > .15, (ab(X) - S0) @ ad - .166, -.05)); wear.add('shirt', body_, inside=dark_sleeve(in2)); wear.add('collar', cuffs, inside=dark_sleeve(in2)); wear.add('collar', got('jerseytrim', w_neck), .6)
        hem_ring(wear, jersey, M['jersey'], w_top)
    if name == 'top-tank':
        X, N, T = M['tank']
        # 分两次切，避免窄色带直接跳过长三角形。
        band, above = split(X, N, T, w_tank(X), X[:, 1] - .115 * X[:, 0] - 1.085)
        def edge(m, y):
            return split(*m, m[0][:, 1] - .38 * m[0][:, 0] - y)
        lower, upper = edge(above, 1.191)
        stripe, upper = edge(upper, 1.224)
        wear.add('shirt', lower)
        wear.add('shirt', upper)
        wear.add('collar', stripe)
        wear.add('collar', band)
        wear.add('collar', got('tanktrim', w_tank), .6)
    if name == 'top-vest':
        wear.add('shirt', got('vest', w_tank)); wear.add('shirt', got('vesttrim', w_tank), .5); wear.add('collar', got('collar2', w_neck), .8); wear.add('sock', got('zipper', w_neck), .5)
        hem_ring(wear, vest, M['vest'], w_tank, 1.034)
    if name == 'top-jacket':
        X, N, T = M['jacket']
        x, y = abs(X[:, 0]), X[:, 1]
        # 插肩嵌条，袖子与袖口沿用原来的蒙皮权重。
        seam = .012 - abs(x - .065 - (1.367 - y) * .90)
        hem = np.minimum(.158 - x, 1.070 - y)
        shell, tape = split(X, N, T, w_jacket(X), np.maximum(hem, seam))
        wear.add('shirt', shell)
        wear.add('collar', tape)
        wear.add('collar', got('collar2', w_neck), .8)
        wear.add('collar', got('wrist', w_wrist), .7)
        wear.add('sock', got('zipper', w_neck), .5)
        wear.draw(jacket, [[front(jacket, 0, y) for y in np.linspace(1.055, 1.235, 9)]], w_jacket, .0028)
    if name == 'top-hood':
        wear.add('shirt', got('hooded', w_top), inside=dark_sleeve(in2)); wear.add('collar', got('hood', w_neck), .8); wear.add('sock', got('cords', w_top), .5)
        hem_ring(wear, hood_, M['hooded'], w_top); wear.draw(hood_, [[front(hood_, x * p, y) for p, y in ((.040, 1.165), (.050, 1.140), (.066, 1.108), (.072, 1.076), (.074, 1.046))] for x in (1, -1)] + [[front(hood_, x, 1.166) for x in np.linspace(-.040, .040, 5)]], w_top, .0030)
    if name == 'bottom-bubble':
        wave = lambda X: -.010 * np.cos(np.arctan2(X[:, 0], X[:, 2] - TZ) * N_); X, N, T, W = got('bubble', w_bubble); low, rest = split(X, N, T, W, X[:, 1] - .806 + wave(X)); X, N, T, W = rest; band, top = split(X, N, T, W, X[:, 1] - .888 + wave(X))
        for c, q in (('shorts', low), ('stripe', band), ('shorts', top)): wear.add(c, q)
        wear.draw(bubble, [[cast(bubble, (0, y, TZ), (np.sin((i + .5) * 2 * np.pi / N_), -g_, np.cos((i + .5) * 2 * np.pi / N_) * .92), .34) for y, g_ in ((.945, 0), (.92, 0), (.88, 0), (.84, 0), (.83, .35))] for i in range(N_)], w_bubble, .0032)
        wear.add('pad', got('pad', w_leg), .8); wear.add('sock', got('sock', w_sock)); legs(lambda X: (bubble(X) < -.012) | (pad(X) < -.004) | (sock(X) < -.014), .385)
    if name in ('bottom-pants', 'bottom-wide', 'bottom-widepad', 'bottom-puff', 'bottom-puffpad', 'bottom-pufftall', 'bottom-slacks'):
        k = need[0]; f = PIECES[k][0]; X, N, T = M[k]; W = w_pants(X); c = np.array([shaft(y) for y in np.linspace(1.12, .25, 60)]); cx = np.interp(-X[:, 1], -c[:, 1], c[:, 0]) * np.interp(X[:, 1], [.86, 1.05], [1, .2]); cz = np.interp(-X[:, 1], -c[:, 1], c[:, 2])
        a = np.arctan2(X[:, 2] - cz, X[:, 0] - cx + .02); a0 = np.radians(soft(X[:, 1], [.30, .38, .47, .58, .72, 1.08], [58, 58, 40, 24, 30, 56]) if k in ('pants', 'slacks') else soft(X[:, 1], [.5, .7, 1.08], [16, 22, 46])); r = np.hypot(X[:, 0] - cx + .02, X[:, 2] - cz); side_, on = split(X, N, T, W, .0235 - np.abs(wrap(a - a0)) * np.maximum(r, .05))
        inner = (lambda X, N: (hollow(X) < .003) & (X[:, 1] < .755)) if k == 'wide' else (lambda X, N: (sport_in(X) < .003) & (X[:, 1] < .82)) if k == 'sport' else None
        full = lambda m: mirror(m[:3], m[3])
        dark = (lambda X, N: inner(ab(X), N).astype(float)) if inner else None
        # 裤袋采用裤腿表面裁片，沿用每个顶点的权重，抬腿时袋口不会悬空。
        panel = full(side_)
        wear.add('shorts', panel, inside=dark)
        wear.add('stripe', full(on), inside=dark)
        both_leg = both(f); w2 = w_hips
        def on_leg(y, turn, x): q = cast(f, shaft(y) + V(.02, 0, 0), (np.sin(np.radians(turn)), 0, np.cos(np.radians(turn))), .26); return q * V(x, 1, 1)
        lines = [[(.560, 44), (.585, 28), (.615, 14)], [(.440, 10), (.462, 24), (.500, 36)], [(.400, 78), (.440, 100), (.500, 116)], [(.600, 140), (.640, 152), (.680, 158)], [(.430, 160), (.462, 150), (.510, 140)]] if k == 'pants' else [[(.745, 34), (.775, 14), (.815, -4)], [(.750, 146), (.785, 156), (.815, 160)]] if k == 'sport' else [[(.560, 20), (.590, 4), (.620, -10)], [(.560, 170), (.590, 184), (.620, 196)], [(.860, 24), (.700, 4), (.400, 2), (.220, 2)]] if k == 'slacks' else [[(.690, -30), (.730, -22), (.790, -20)], [(.700, 40), (.750, 34), (.800, 34)], [(.690, 150), (.740, 158), (.800, 164)]]
        wear.draw(both_leg, [[on_leg(y, t, x) for y, t in q] for q in lines for x in (1, -1)], w2, .0036)
        if k == 'pants': wear.add('shorts', twin('cuff', w_shin), .8)
        else:
            if 'tube' in need: X, N, T = M['tube']; wear.add('hose', mirror((X, N, T), w_sock(X)))
            if 'sock' in need: wear.add('hose', got('sock', w_sock))
            if 'pad' in need: wear.add('pad', got('pad', w_leg), .8)
            on_ = [f for q, f in (('tube', lambda X: tube(X) < -.0035), ('sock', lambda X: sock(X) < -.014), ('pad', lambda X: pad(X) < -.004)) if q in need]
            if 'legs' in need: legs(lambda X: np.any([f(X) for f in on_], 0) | (X[:, 1] > .80), .30 if 'tube' in need else .385)
    if name == 'bottom-skirt':
        X, N, T = M['skirt']
        # 腰在形状里已经是该有的粗细，这里不用再撑
        W = w_bubble(X)
        outer, belt_ = split(X, N, T, W, X[:, 1] + .10 * (X[:, 2] - TZ) - .948)
        wear.add('shorts', outer, inside=lambda X, N: ((X[:, 1] < .93) & ((N[:, [0, 2]] * (X - V(0, 0, TZ))[:, [0, 2]]).sum(1) < 0)).astype(float))
        wear.add('stripe', belt_)
        # 同一组权重做短内摆，顺着上层的褶线向内收，露出一圈亮边。
        U, Vn, F, weights = split(X, N, T, W, X[:, 1] - .862)[0]
        U = U.copy()
        U[:, 0] *= .984
        U[:, 2] = TZ + (U[:, 2] - TZ) * .984
        U[:, 1] -= .022 + .08 * U[:, 0]
        wear.add('stripe', (U, Vn, F, weights), .65)
        X, N, T = M['tights']
        tights_mesh = mirror((X, N, T), w_leg(X))
        hose, shorts = split(*tights_mesh, tights_mesh[0][:, 1] - .720)
        wear.add('hose', hose, .8)
        wear.add('pad', shorts, .7)
        wear.draw(skirt, [[cast(skirt, (0, y, TZ), (np.sin(a_), 0, np.cos(a_) * .92), .40) for y in (.925, .895, .865, .835)] for a_ in [(i + .87) * 2 * np.pi / PLEATS for i in range(PLEATS)]], w_bubble, .0030)
    if name.startswith('bottom'):
        # 裤腰一圈，和露在短上衣底下的那截腰
        wear.add('shorts' if name == 'bottom-skirt' else 'stripe', got('waistband', w_bubble if name in ('bottom-skirt', 'bottom-bubble') else w_hips), .8)
        X, N, T = M['belly']; skin_ = flesh((X, N, T), w_belly(X), (X[:, 1] + .10 * (X[:, 2] - TZ) < .978) | (X[:, 1] > 1.160), lambda Q: np.minimum(NEAR(Q), near(Q)))
        if 'legs' in parts:
            old_ = parts['legs']; n = len(old_[0]); skin_ = tuple(np.concatenate([a, b + n if i == 2 else b]) for i, (a, b) in enumerate(zip(old_, skin_)))
        parts['legs'] = skin_
    print(name, write(f'{OUT}/wear/{name}.bin', dict(wear=wear.all(), **parts)), f'{time.time() - t0:.0f} 秒', flush=True)


if __name__ == '__main__':
    for k in [k for k in sys.argv[1:] if k != 'draft'] or ['top-tee', 'top-zip', 'top-tank', 'top-hood', 'top-jersey', 'bottom-bubble', 'bottom-pants', 'bottom-wide', 'bottom-skirt', 'top-vest', 'top-jacket', 'bottom-widepad', 'bottom-puff', 'bottom-puffpad', 'bottom-pufftall', 'bottom-slacks']: make(k)
