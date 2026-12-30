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
def tank_body(prof, k=.034): return join(lathe((0, 0, TZ), (0, 1, 0), prof, .81, .012), both(cone((.035, 1.352, -.050), S - ad * .005, .036, .046)), k=k)
LONG = [(1.022, .092), (1.030, .124), (1.046, .147), (1.072, .150), (1.096, .136), (1.118, .134), (1.150, .139), (1.190, .135), (1.240, .121), (1.285, .110), (1.320, .103), (1.348, .088), (1.368, .066), (1.392, .048)]
long_ = tank_body(LONG); out2 = keep(cone(S0, S0 + ad * .200, .045, .094), half(S0 + ad * .190, -ad), k=.014); in2 = cone(S0 + ad * .09, S0 + ad * .26, .028, .100)
def tee_(body_, out_, in_): f = join(body_, both(cut(out_, in_, .006)), k=.030); return cut(f, both(in_), .005)
zip_ = tee_(long_, out2, in2)
collar2 = keep(sweep([[0, 1.340, -.050, .067], [0, 1.385, -.046, .0625], [0, 1.445, -.036, .0590]], 14), lambda P: P[:, 1] - 1.424 - .16 * (P[:, 2] + .04), k=.009)
front = lambda f, x, y: cast(f, (x, y, 0), (0, 0, 1), .2)
both_f = join(zip_, collar2)
ZIP = np.array([front(both_f, 0, y) for y in np.linspace(1.250, 1.402, 9)])
zipper = join(sweep(np.c_[ZIP + V(0, 0, .0005), np.full(9, .0072)], 18, flat=(V(0, 0, 1), .75)), supe(ZIP[-1] + V(0, -.012, .0085), (.0095, .0200, .0065), 3.2), sweep([[*(ZIP[-1] + V(0, .006, .010)), .0052], [*(ZIP[-1] + V(0, .017, .007)), .0045]], 5), k=.002)
# 背心：袖窿和领口各一圈边
arm_hole = both(cone(S + V(-.002, .012, 0), S + ad * .20, .052, .084)); whole = join(lathe((0, 0, TZ), (0, 1, 0), LONG[:-3] + [(1.340, .092), (1.362, .070), (1.378, .040)], .81, .012), both(cone((.030, 1.350, -.050), (.090, 1.338, -.052), .034, .038)), k=.030)
rim_ = lambda hole, w_: lambda P: smax(np.abs(whole(P)) - .0085, np.abs(hole(P)) - w_, .006)
# 左右肩带不同宽，下摆斜裁。保留 whole 给另一款高领背心使用。
scoop = ell((.013, 1.393, -.023), (.061, .056, .079))
tank = keep(cut(cut(whole, arm_hole, .006), scoop, .008),
            half((0, 1.123, 0), (-.115, 1, 0)), k=.009)
tank_trim = join(rim_(arm_hole, .0095), rim_(scoop, .0095))
# 无袖高领：身子和袖窿跟背心一样，只是不挖领口。以前肩膀贴着皮肤盖到头，手一垂就碎成一条条
vest = cut(whole, arm_hole, .006); vest_trim = rim_(arm_hole, .0095)
# 长袖外套：袖子一直到手腕，袖口收一圈
W_ = L('Hand'); slv = lambda a, b, t: a * (1 - t) + b * t
sleeve_long = both(cut(sweep([[*S0, .046], [*slv(S, E, .35), .060], [*slv(S, E, .8), .064], [*slv(E, W_, .15), .064], [*slv(E, W_, .55), .064], [*slv(E, W_, .74), .054], [*slv(E, W_, .80), .046]], 24, k=.0), half(slv(E, W_, .765), W_ - E), .004)); jacket = join(keep(long_, half((0, 1.086, 0), (0, 1, 0)), k=.014), sleeve_long, k=.030)
wrist = both(keep(sweep([[*slv(E, W_, .72), .046], [*slv(E, W_, .90), .043]], 8), half(slv(E, W_, .745), W_ - E), half(slv(E, W_, .875), E - W_), k=.008))
# 球衣：长 T 恤，圆领，袖口一圈撞色
jersey = cut(zip_, ell((0, 1.424, -.026), (.060, .062, .066)), .008); jersey_trim = lambda P: smax(np.abs(zip_(P)) - .0085, np.abs(ell((0, 1.424, -.026), (.060, .062, .066))(P)) - .0100, .006)
# 帽衫：帽子搭在背上，前面两根绳子
hood_ = tee_(long_, out2, in2)
HOOD = np.array([[.012, 1.338, .030, .021], [.052, 1.366, .012, .030], [.082, 1.396, -.045, .036], [.060, 1.408, -.105, .042], [0, 1.402, -.132, .046]]); hood = join(both(sweep(HOOD, 26)), ell((0, 1.352, -.140), (.082, .062, .048)), k=.030); hood = cut(hood, cone((0, 1.36, -.050), (0, 1.50, -.030), .046, .080), .012)
def cord(x): Q = [front(hood_, x * (1 + .15 * t), 1.338 - .092 * t) for t in np.linspace(0, 1, 6)]; return join(sweep([[*(q + V(0, 0, .003)), .0052] for q in Q], 14), ell(Q[-1] + V(0, -.006, .005), (.0085, .013, .0085)), k=.003)
cords = join(cord(.026), cord(-.026))


# ———— 下装。左腿单独做、右腿照镜子：两条腿各走各的，跨大步裤裆不会拉成一片
KN, AN = L('Shin'), L('Foot'); HIP = L('Leg')
def shaft(y):
    """腿的中线：高 y 的地方在哪"""
    return HIP + (KN - HIP) * ((HIP[1] - y) / (HIP[1] - KN[1])) if y > KN[1] else KN + (AN - KN) * ((KN[1] - y) / (KN[1] - AN[1]))
OWN = lambda gap: [lambda P: gap - P[:, 0]]
belt = lathe((0, 0, TZ), (0, 1, 0), [(.86, .108), (.93, .122), (1.00, .116), (1.04, .100), (1.080, .086), (1.110, .080), (1.135, .076)], .86, .010)
def leg_(rows): return sweep([[*(shaft(y) + V(x, 0, z)), r] for y, x, z, r in rows], 30, k=.0)
pants = join(leg_([(.930, .006, -.012, .100), (.820, .012, -.004, .107), (.700, .018, .006, .117), (.590, .026, .014, .133), (.490, .026, .014, .149), (.420, .018, .010, .147), (.365, .008, .006, .112), (.335, .002, .002, .072)]), belt, k=.045)
# 布堆在脚踝上面：几道斜褶
def fold(y, turn, deep, wide, slope): a0 = np.radians(turn); return lambda P: deep * np.exp(-((P[:, 1] - y - slope * wrap(np.arctan2(P[:, 0] - .13, P[:, 2] + .03) - a0)) / wide) ** 2) * np.exp(-(wrap(np.arctan2(P[:, 0] - .13, P[:, 2] + .03) - a0) / .85) ** 2)
wrap = lambda a: (a + np.pi) % (2 * np.pi) - np.pi
FOLDS = [fold(.560, 10, .013, .022, .09), fold(.460, -20, .012, .020, -.08), fold(.600, 120, .012, .022, -.08), fold(.480, 170, .012, .022, .09), fold(.390, 60, .010, .017, .05), fold(.780, 170, .010, .024, .05)]
pants = (lambda g: lambda P: g(P) + sum(f(P) for f in FOLDS))(pants); pants = keep(pants, *OWN(.0022), k=.004)
cuff = keep(join(sweep([[*shaft(.345), .064], [*shaft(.262), .064]], 8), ring(shaft(.274), KN - AN, .056, .017), k=.010), half(shaft(.250), KN - AN), k=.010)
# 宽短裤：到膝盖上面，裤脚敞着
wide = join(leg_([(.930, .004, -.010, .100), (.820, .020, .000, .108), (.730, .032, .006, .120), (.640, .042, .010, .132), (.560, .046, .010, .138)]), belt, k=.045)
wide = keep(wide, half(shaft(.640) + V(.04, 0, 0), KN * 0 + HIP - KN + V(.0, 0, 0)), *OWN(.0022), k=.007); hollow = keep(leg_([(.760, .034, .006, .066), (.690, .040, .008, .100), (.560, .046, .010, .116)]), k=.004); wide = cut(wide, keep(hollow, *OWN(.012), k=.004), .005)
# 气球短裤：两个胖裤腿，膝盖上面收口
puff = join(leg_([(.930, .004, -.012, .104), (.880, .016, -.006, .122), (.835, .021, .002, .123), (.764, .029, .006, .128), (.715, .024, .006, .115), (.665, .010, .003, .082)]), belt, k=.045)
puff = (lambda g: lambda P: g(P) + sum(f(P) for f in (fold(.700, 20, .013, .020, .08), fold(.760, -40, .011, .022, -.08), fold(.700, 150, .013, .020, -.08), fold(.780, 200, .010, .022, .08), fold(.690, 90, .012, .018, .05))))(puff); puff = keep(puff, half(shaft(.632), HIP - KN), *OWN(.0022), k=.005)
puffcuff = keep(join(ring(shaft(.628), KN - HIP, .066, .0165), cone(shaft(.660), shaft(.612), .072, .072), k=.006), half(shaft(.606), HIP - KN), k=.006)
# 直筒长裤：到脚踝
slacks = join(leg_([(.930, .004, -.012, .100), (.820, .012, -.004, .106), (.700, .016, .002, .106), (.585, .016, .004, .102), (.440, .012, .002, .098), (.300, .006, .000, .096), (.150, .000, .000, .098)]), belt, k=.045); slacks = keep(slacks, half(shaft(.185), KN - AN), *OWN(.0022), k=.006); slacks = cut(slacks, keep(leg_([(.420, .010, .002, .030), (.300, .006, .000, .076), (.120, .000, .000, .086)]), *OWN(.012), k=.004), .005)
tube = keep(lambda P: leg_l(P) - .0065, half(shaft(.470), AN - KN), half(shaft(.20), KN - AN), k=.004); tube = join(tube, ring(shaft(.462), KN - AN, .0475, .0105), k=.006)
leg_l = limb([*along('LeftLeg', 'LeftShin', .10), .074], [*along('LeftLeg', 'LeftShin', .60), .063], [*along('LeftLeg', 'LeftShin', .98, (0, 0, .004)), .051], [*along('LeftShin', 'LeftFoot', .24, (0, 0, -.008)), .0545], [*along('LeftShin', 'LeftFoot', .48), .047], [*along('LeftShin', 'LeftFoot', .92), .040])
guard = keep(lambda P: leg_l(P) - .0062, half(along('LeftLeg', 'LeftShin', .70), KN - HIP), half(along('LeftShin', 'LeftFoot', .16), KN - AN), k=.007); guard = join(guard, ell(KN + V(.002, -.004, .046), (.036, .046, .020)), k=.014)
# 百褶裙和紧身裤
PLEATS = 11
def pleat(P):
    q = P - V(0, 0, TZ); a = np.arctan2(q[:, 0], q[:, 2] / .92); p = (a * PLEATS / (2 * np.pi)) % 1; saw = np.where(p < .74, p / .74, (1 - p) / .26); t = np.clip((1.085 - P[:, 1]) / .245, 0, 1); return ln(q[:, [0, 2]] / V(1, .92)), .086 + .165 * t ** .86 + (saw - .5) * .036 * t, t
skirt = lambda P: (lambda r, R, t: smax(smax((r - R) * .72, P[:, 1] - 1.090, .008), .855 + .085 * P[:, 0] - P[:, 1], .006))(*pleat(P)); under_ = lambda P: (lambda r, R, t: smax((r - R + .026) * .72, P[:, 1] - 1.00, .01))(*pleat(P)); skirt = join(cut(skirt, under_, .004), waist, k=.008)
tights = keep(join(lambda P: leg_l(P) - .0042, keep(ell((0, .950, TZ), (.112, .100, .092)), k=.01), k=.02), half(shaft(.170), KN - AN), *OWN(.0016), k=.003)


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
def w_pants(X, top=1.04, low=.86, foot=False):
    """左腿那一半。胯上面跟骨盆，往下交给大腿；中缝上左右两半要粘在一起"""
    W = np.zeros((len(X), len(NAMES))); every = np.ones(len(X), bool); down = sm((top - X[:, 1]) / (top - low)); a, b = seg(X, 'LeftLeg', 'LeftShin'), seg(X, 'LeftShin', 'LeftFoot'); kn_ = sm((b + .16) / .32); own = .5 + .5 * sm(X[:, 0] / np.interp(X[:, 1], [.80, .86, 1.0], [.002, .02, .10]))
    twist(W, every, 'LeftLeg', a, down * (1 - kn_) * own); twist(W, every, 'RightLeg', a, down * (1 - kn_) * (1 - own)); twist(W, every, 'LeftShin', b, down * kn_); Y_ = X.copy(); Y_[:, 1] = np.minimum(Y_[:, 1], 1.12); spine(Y_, W, every, 1 - down); return W
def w_shin(X): W = np.zeros((len(X), len(NAMES))); legw(X, W, np.ones(len(X), bool), 1., foot=False); return W

LEFT = lambda lo, hi: ((-.012, lo, -.28), (.36, hi, .22))
PIECES = {
    'tee': (shirt, (-.38, 1.08, -.21), (.38, 1.43, .13), .0060, 8000), 'collar': (collar, (-.09, 1.27, -.14), (.09, 1.50, .06), .0050, 1500),
    'zip': (zip_, (-.40, 1.02, -.21), (.40, 1.43, .13), .0062, 9000), 'collar2': (collar2, (-.10, 1.26, -.15), (.10, 1.51, .07), .0050, 1600), 'zipper': (zipper, (-.03, 1.21, -.02), (.03, 1.45, .10), .0030, 900),
    'vesttrim': (vest_trim, (-.25, 1.18, -.17), (.25, 1.44, .07), .0040, 2000), 'vest': (vest, (-.25, 1.02, -.21), (.25, 1.43, .13), .0060, 7500), 'jacket': (jacket, (-.52, .98, -.21), (.52, 1.43, .16), .0072, 12000), 'wrist': (wrist, (-.50, .98, -.06), (.50, 1.12, .13), .0052, 1800),
    'jersey': (jersey, (-.40, 1.02, -.21), (.40, 1.43, .13), .0062, 9000), 'jerseytrim': (jersey_trim, (-.12, 1.30, -.15), (.12, 1.44, .08), .0042, 1500),
    'tank': (tank, (-.22, 1.02, -.21), (.22, 1.42, .13), .0060, 6500), 'tanktrim': (tank_trim, (-.22, 1.22, -.16), (.22, 1.44, .06), .0042, 2600),
    'hooded': (hood_, (-.40, 1.02, -.21), (.40, 1.43, .13), .0062, 9000), 'hood': (hood, (-.17, 1.24, -.24), (.17, 1.49, .09), .0060, 3400), 'cords': (cords, (-.06, 1.20, -.02), (.06, 1.37, .11), .0032, 1000),
    'bubble': (bubble, (-.30, .73, -.32), (.30, 1.22, .23), .0070, 11000), 'pad': (pad, (-.22, .42, -.15), (.22, .76, .12), .0070, 3600), 'sock': (sock, (-.29, .16, -.23), (.29, .45, .07), .0056, 6400),
    'pants': (pants, *LEFT(.20, 1.13), .0072, 6500), 'cuff': (cuff, (.02, .20, -.21), (.27, .43, .06), .0054, 1500),
    'puff': (puff, *LEFT(.59, 1.13), .0068, 6200), 'puffcuff': (puffcuff, (.0, .57, -.13), (.24, .68, .12), .0050, 1300), 'slacks': (slacks, *LEFT(.15, 1.13), .0072, 5600),
    'wide': (wide, *LEFT(.52, 1.13), .0066, 6000), 'tube': (tube, (.03, .17, -.20), (.24, .51, .08), .0042, 3000), 'guard': (guard, (.0, .42, -.12), (.22, .76, .11), .0062, 1700),
    'skirt': (skirt, (-.32, .80, -.34), (.32, 1.21, .24), .0062, 11000), 'tights': (tights, *LEFT(.14, 1.08), .0064, 4000),
    'legs': (leg_l, (-.02, .20, -.20), (.24, 1.01, .10), .0060, 2600),
}


def dark_sleeve(in_): return lambda X, N: ((in_(ab(X)) < .004) & (((ab(X) - S0) @ ad) > .09) & (((ab(X) - S0) @ ad) < .186)).astype(float)
def pits(f, full=False): return [[cast(f, (x * p, y, 0), (0, 0, q), .2) for p, y in (((.110, 1.226), (.106, 1.250), (.098, 1.272), (.086, 1.288)) if full else ((.116, 1.196), (.108, 1.214), (.094, 1.228), (.078, 1.236)))] for x in (1, -1) for q in (1, -1)]
def hem_line(f, y, a0, a1, bend=.004): return [around(f, y + bend * np.sin(t * np.pi), a) for t, a in zip(np.linspace(0, 1, 9), np.linspace(a0, a1, 9))]

def soft(x, xs, ys):
    """插值，拐弯处是圆的"""
    g_ = np.linspace(xs[0], xs[-1], 400); v_ = np.interp(g_, xs, ys); k = np.hanning(91); v_ = np.convolve(np.pad(v_, 45, 'edge'), k / k.sum(), 'valid'); return np.interp(x, g_, v_)
SKIN = list(body_all)
def make(name):
    t0 = time.time(); need = dict(zip(('top-tee', 'top-zip', 'top-tank', 'top-hood', 'top-jersey', 'bottom-bubble', 'bottom-pants', 'bottom-wide', 'bottom-skirt', 'top-vest', 'top-jacket', 'bottom-widepad', 'bottom-puff', 'bottom-puffpad', 'bottom-pufftall', 'bottom-slacks'), (['tee', 'collar'], ['zip', 'collar2', 'zipper'], ['tank', 'tanktrim'], ['hooded', 'hood', 'cords'], ['jersey', 'jerseytrim'], ['bubble', 'pad', 'sock', 'legs'], ['pants', 'cuff'], ['wide', 'tube', 'legs'], ['skirt', 'tights'], ['vest', 'vesttrim', 'collar2', 'zipper'], ['jacket', 'collar2', 'zipper', 'wrist'], ['wide', 'tube', 'pad', 'legs'], ['puff', 'puffcuff', 'sock', 'legs'], ['puff', 'puffcuff', 'pad', 'sock', 'legs'], ['puff', 'puffcuff', 'tube', 'legs'], ['slacks', 'tube'])))[name]
    # 只被自己这一件挡光，别的款式不算
    body_all[:] = SKIN + [(lambda f, one: (lambda P: f(ab(P))) if one else f)(PIECES[k][0], PIECES[k][1][0] > -.1) for k in need if k != 'legs']
    M = shapes(need, name, PIECES); wear = Wear(); got = lambda k, w: (*M[k], w(M[k][0])); twin = lambda k, w: mirror(M[k], w(M[k][0])); parts = {}; near = lambda P: np.min([PIECES[k][0](ab(P) if PIECES[k][1][0] > -.1 else P) for k in need if k != 'legs'], 0)
    def legs(hide, lo):
        """露在外面的腿"""
        m = mirror(M['legs'], w_leg(M['legs'][0])); X = ab(m[0]); parts['legs'] = flesh(m[:3], m[3], hide(X) | (X[:, 1] < lo), lambda Q: np.minimum(NEAR(Q), near(Q)))
    if name == 'top-tee':
        wear.add('shirt', got('tee', w_top), inside=dark_sleeve(sleeve_in)); wear.add('collar', got('collar', w_neck), .8); wear.draw(shirt, pits(shirt, True), w_top, .0026)
    if name == 'top-zip':
        wear.add('shirt', got('zip', w_top), inside=dark_sleeve(in2)); wear.add('collar', got('collar2', w_neck), .8); wear.add('sock', got('zipper', w_neck), .5)
        wear.draw(zip_, pits(zip_) + [hem_line(zip_, 1.105, a, b) for a, b in ((-70, -8), (12, 66), (110, 168), (-172, -118))] + [[around(zip_, y, a) for y, a in q] for q in (((1.150, 58), (1.176, 46), (1.196, 30)), ((1.150, -60), (1.172, -50), (1.190, -38)))], w_top, .0028)
    if name == 'top-jersey':
        X, N, T, W = got('jersey', w_top); body_, cuffs = split(X, N, T, W, np.where(np.abs(X[:, 0]) > .15, (ab(X) - S0) @ ad - .166, -.05)); wear.add('shirt', body_, inside=dark_sleeve(in2)); wear.add('collar', cuffs, inside=dark_sleeve(in2)); wear.add('collar', got('jerseytrim', w_neck), .6)
        wear.draw(jersey, pits(jersey) + [hem_line(jersey, 1.105, a, b) for a, b in ((-70, -8), (12, 66), (110, 168), (-172, -118))], w_top, .0028)
    if name == 'top-tank':
        X, N, T = M['tank']
        # 分两次切，避免窄色带直接跳过长三角形。
        band, above = split(X, N, T, w_tank(X), X[:, 1] - .115 * X[:, 0] - 1.146)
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
        wear.draw(vest, [hem_line(vest, 1.105, a, b) for a, b in ((-70, -8), (12, 66), (110, 168), (-172, -118))] + [[around(vest, y, a) for y, a in q] for q in (((1.150, 58), (1.176, 46), (1.196, 30)), ((1.150, -60), (1.172, -50), (1.190, -38)))], w_tank, .0028)
    if name == 'top-jacket':
        X, N, T = M['jacket']
        x, y = abs(X[:, 0]), X[:, 1]
        # 插肩嵌条，袖子与袖口沿用原来的蒙皮权重。
        seam = .012 - abs(x - .065 - (1.367 - y) * .90)
        hem = np.minimum(.158 - x, 1.115 - y)
        shell, tape = split(X, N, T, w_jacket(X), np.maximum(hem, seam))
        wear.add('shirt', shell)
        wear.add('collar', tape)
        wear.add('collar', got('collar2', w_neck), .8)
        wear.add('collar', got('wrist', w_wrist), .7)
        wear.add('sock', got('zipper', w_neck), .5)
        wear.draw(jacket, pits(jacket) + [[front(jacket, 0, y) for y in np.linspace(1.098, 1.245, 9)]], w_jacket, .0028)
    if name == 'top-hood':
        wear.add('shirt', got('hooded', w_top), inside=dark_sleeve(in2)); wear.add('collar', got('hood', w_neck), .8); wear.add('sock', got('cords', w_top), .5)
        wear.draw(hood_, pits(hood_) + [hem_line(hood_, 1.105, a, b) for a, b in ((-70, -44), (44, 66), (110, 168), (-172, -118))] + [[front(hood_, x * p, y) for p, y in ((.040, 1.215), (.050, 1.190), (.066, 1.160), (.070, 1.136))] for x in (1, -1)] + [[front(hood_, x, 1.216) for x in np.linspace(-.040, .040, 5)]], w_top, .0030)
    if name == 'bottom-bubble':
        wave = lambda X: -.010 * np.cos(np.arctan2(X[:, 0], X[:, 2] - TZ) * N_); X, N, T, W = got('bubble', w_bubble); low, rest = split(X, N, T, W, X[:, 1] - .876 + wave(X)); X, N, T, W = rest; band, top = split(X, N, T, W, X[:, 1] - .968 + wave(X))
        for c, q in (('shorts', low), ('stripe', band), ('shorts', top)): wear.add(c, q)
        wear.draw(bubble, [[cast(bubble, (0, y, TZ), (np.sin((i + .5) * 2 * np.pi / N_), -g_, np.cos((i + .5) * 2 * np.pi / N_) * .92), .34) for y, g_ in ((1.066, 0), (1.03, 0), (.97, 0), (.91, 0), (.90, .35))] for i in range(N_)], w_bubble, .0032)
        wear.add('pad', got('pad', w_leg), .8); wear.add('sock', got('sock', w_sock)); legs(lambda X: (bubble(X) < -.012) | (pad(X) < -.004) | (sock(X) < -.014), .385)
    if name in ('bottom-pants', 'bottom-wide', 'bottom-widepad', 'bottom-puff', 'bottom-puffpad', 'bottom-pufftall', 'bottom-slacks'):
        k = need[0]; f = PIECES[k][0]; X, N, T = M[k]; W = w_pants(X); c = np.array([shaft(y) for y in np.linspace(1.12, .25, 60)]); cx = np.interp(-X[:, 1], -c[:, 1], c[:, 0]) * np.interp(X[:, 1], [.86, 1.05], [1, .2]); cz = np.interp(-X[:, 1], -c[:, 1], c[:, 2])
        a = np.arctan2(X[:, 2] - cz, X[:, 0] - cx + .02); a0 = np.radians(soft(X[:, 1], [.30, .38, .47, .58, .72, 1.08], [58, 58, 40, 24, 30, 56]) if k in ('pants', 'slacks') else soft(X[:, 1], [.60, .66, .74, .84, 1.08], [62, 44, 26, 30, 56]) if k == 'puff' else soft(X[:, 1], [.5, .7, 1.08], [16, 22, 46])); r = np.hypot(X[:, 0] - cx + .02, X[:, 2] - cz); side_, on = split(X, N, T, W, (.032 if k == 'puff' else .0235) - np.abs(wrap(a - a0)) * np.maximum(r, .05))
        inner = (lambda X, N: (hollow(X) < .003) & (X[:, 1] < .755)) if k == 'wide' else None
        full = lambda m: mirror(m[:3], m[3])
        dark = (lambda X, N: inner(ab(X), N).astype(float)) if inner else None
        # 裤袋采用裤腿表面裁片，沿用每个顶点的权重，抬腿时袋口不会悬空。
        panel = full(side_)
        if name == 'bottom-puff':
            U = panel[0]
            x, y, z = U.T
            field = np.maximum.reduce([abs(x - .114) - .048, abs(y - .807 - .12 * (x - .114)) - .046, .062 - z])
            pocket, panel = split(*panel, field)
            U = pocket[0]
            pouch, flap = split(*pocket, U[:, 1] - .818 - .12 * (U[:, 0] - .114))
            wear.add('pad', pouch)
            wear.add('stripe', flap)
        wear.add('shorts', panel, inside=dark)
        wear.add('stripe', full(on), inside=dark)
        both_leg = both(f); w2 = lambda X: (lambda a_, b_: np.where((X[:, 0] > 0)[:, None], a_, b_))(w_pants(ab(X)), mirror((X * 0, X * 0, np.zeros((0, 3), int)), w_pants(ab(X)))[3][len(X):])
        def on_leg(y, turn, x): q = cast(f, shaft(y) + V(.02, 0, 0), (np.sin(np.radians(turn)), 0, np.cos(np.radians(turn))), .26); return q * V(x, 1, 1)
        lines = [[(.560, 30), (.590, 8), (.640, -14), (.690, -22)], [(.455, -34), (.480, -12), (.520, 6), (.545, 26)], [(.400, 78), (.440, 100), (.500, 116)], [(.600, 150), (.640, 168), (.690, 176)], [(.420, 196), (.460, 178), (.520, 160)]] if k == 'pants' else [[(.690, 26), (.715, 8), (.755, -8)], [(.680, -36), (.700, -20), (.730, -8)], [(.690, 150), (.720, 166), (.770, 176)], [(.700, 90), (.730, 100), (.780, 104)]] if k == 'puff' else [[(.560, 20), (.590, 4), (.620, -10)], [(.560, 170), (.590, 184), (.620, 196)], [(.860, 24), (.700, 4), (.400, 2), (.220, 2)]] if k == 'slacks' else [[(.690, -30), (.730, -22), (.790, -20)], [(.700, 40), (.750, 34), (.800, 34)], [(.690, 150), (.740, 158), (.800, 164)]]
        wear.draw(both_leg, [[on_leg(y, t, x) for y, t in q] for q in lines for x in (1, -1)], w2, .0036)
        if k == 'pants': wear.add('shorts', twin('cuff', w_shin), .8)
        else:
            if k == 'puff': wear.add('stripe', twin('puffcuff', w_leg), .8)
            if 'tube' in need: X, N, T = M['tube']; wear.add('hose', mirror((X, N, T), w_sock(X)))
            if 'sock' in need: wear.add('hose', got('sock', w_sock))
            if 'pad' in need: wear.add('pad', got('pad', w_leg), .8)
            on_ = [f for q, f in (('tube', lambda X: tube(X) < -.0035), ('sock', lambda X: sock(X) < -.014), ('pad', lambda X: pad(X) < -.004)) if q in need]
            if 'legs' in need: legs(lambda X: np.any([f(X) for f in on_], 0) | (X[:, 1] > .80), .30 if 'tube' in need else .385)
    if name == 'bottom-skirt':
        X, N, T = M['skirt']
        X = X.copy()
        widen = 1 + .16 * np.clip((X[:, 1] - .982) / .093, 0, 1)
        X[:, 0] *= widen
        X[:, 2] = TZ + (X[:, 2] - TZ) * widen
        W = w_bubble(X)
        outer, belt_ = split(X, N, T, W, X[:, 1] - 1.026 - .12 * X[:, 0])
        wear.add('shorts', outer, inside=lambda X, N: ((X[:, 1] < 1.04) & ((N[:, [0, 2]] * (X - V(0, 0, TZ))[:, [0, 2]]).sum(1) < 0)).astype(float))
        wear.add('stripe', belt_)
        # 同一组权重做短内摆，顺着上层的褶线向内收，露出一圈亮边。
        U, Vn, F, weights = split(X, N, T, W, X[:, 1] - .935)[0]
        U = U.copy()
        U[:, 0] *= .966
        U[:, 2] = TZ + (U[:, 2] - TZ) * .966
        U[:, 1] -= .022 + .08 * U[:, 0]
        wear.add('stripe', (U, Vn, F, weights), .65)
        X, N, T = M['tights']
        tights_mesh = mirror((X, N, T), w_leg(X))
        hose, shorts = split(*tights_mesh, tights_mesh[0][:, 1] - .765)
        wear.add('hose', hose, .8)
        wear.add('pad', shorts, .7)
        wear.draw(skirt, [[cast(skirt, (0, y, TZ), (np.sin(a_), 0, np.cos(a_) * .92), .40) for y in (1.0, .96, .92, .885)] for a_ in [(i + .87) * 2 * np.pi / PLEATS for i in range(PLEATS)]], w_bubble, .0030)
    print(name, write(f'{OUT}/wear/{name}.bin', dict(wear=wear.all(), **parts)), f'{time.time() - t0:.0f} 秒', flush=True)


if __name__ == '__main__':
    for k in [k for k in sys.argv[1:] if k != 'draft'] or ['top-tee', 'top-zip', 'top-tank', 'top-hood', 'top-jersey', 'bottom-bubble', 'bottom-pants', 'bottom-wide', 'bottom-skirt', 'top-vest', 'top-jacket', 'bottom-widepad', 'bottom-puff', 'bottom-puffpad', 'bottom-pufftall', 'bottom-slacks']: make(k)
