"""潮玩人物：大头、大鞋、蓬裤子、几大块胖头发。工具在 popkit.py。

跑：python scripts/game/pop.py（在 web/ 下），出 public/game/pop/athlete.bin 和 pop/hair/*.bin。
坐标（米）：x = 自己的左边（右手在 −x），y 上，z 朝前。骨头的朝向和标准身材一样、只改长短，真人动作直接能用。"""
import os, sys, time
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from hairlib import nz, sm
from popkit import *

OUT = 'public/game/pop'; WORK = os.environ.get('POPWORK', '.pop')
DRAFT = 'draft' in sys.argv   # 试形状时用：格子粗一点，不做省面数的那一档
FINE = 1.6 if DRAFT else 1.0
old, _ = load('public/game/athlete.bin'); NAMES = [b['name'] for b in old['bones']]; I = {n: i for i, n in enumerate(NAMES)}; O = {b['name']: V(*b['at']) for b in old['bones']}


# ———— 骨架：每节骨头照原来的方向，长短改成潮玩的比例。鞋底厚，脚踝比标准身材高 LIFT（athlete.ts 的 fit 会补上）
LIFT = .036
def skeleton():
    A = dict(O); A['Hips'] = O['Hips'].copy()
    for n, y, z in (('Spine1', 1.045, -.0495), ('Spine2', 1.105, -.050), ('Chest', 1.165, -.052), ('Neck1', 1.375, -.050), ('Neck2', 1.415, -.034), ('Head', 1.462, -.018)): A[n] = V(0, y, z)
    for s in ('Left', 'Right'):
        x = 1 if s == 'Left' else -1; d = lambda b, a: O[s + b] - O[s + a]
        A[s + 'Shoulder'] = V(.016 * x, 1.350, -.010); A[s + 'Arm'] = A[s + 'Shoulder'] + d('Arm', 'Shoulder') * .80
        A[s + 'ForeArm'] = A[s + 'Arm'] + d('ForeArm', 'Arm') * .88; A[s + 'Hand'] = A[s + 'ForeArm'] + d('Hand', 'ForeArm') * .88
        A[s + 'Leg'] = V(.086 * x, O[s + 'Leg'][1], O[s + 'Leg'][2]); A[s + 'Shin'] = A[s + 'Leg'] + d('Shin', 'Leg') * .73
        A[s + 'Foot'] = A[s + 'Shin'] + d('Foot', 'Shin') * ((A[s + 'Shin'][1] - LIFT - O[s + 'Foot'][1]) / -d('Foot', 'Shin')[1]); A[s + 'ToeBase'] = A[s + 'Foot'] + d('ToeBase', 'Foot')
    for b in old['bones'][23:]: A[b['name']] = A[b['name'].split('~')[0]]
    return A
A = skeleton(); L = lambda n: A['Left' + n]; mir = V(-1, 1, 1)
def both(f):
    """左边做好，右边照镜子"""
    return lambda P: f(np.c_[np.abs(P[:, 0]), P[:, 1:]])
def turned(f, c, R):
    """R 的三行是形状自己的三个轴"""
    c, R = np.asarray(c, float), np.asarray(R, float); return lambda P: f((P - c) @ R.T)


# ———— 二维图案：多边形（圆角），用来在表面上切出刘海、鞋上的补丁
def poly(pts, r=0.):
    Q = np.asarray(pts, float)
    def f(p):
        d = np.full(len(p), 1e9); s = np.ones(len(p))
        for i in range(len(Q)):
            a, b = Q[i], Q[i - 1]; e = b - a; w = p - a; t = np.clip(w @ e / (e @ e), 0, 1); q = w - t[:, None] * e; d = np.minimum(d, (q * q).sum(1))
            c = np.stack([p[:, 1] >= a[1], p[:, 1] < b[1], e[0] * w[:, 1] > e[1] * w[:, 0]]); s = np.where(c.all(0) | (~c).all(0), -s, s)
        return s * np.sqrt(d) - r
    return f
def star(c, r, turn=0., deep=.50, r0=.004):
    a = np.arange(10) * np.pi / 5 + np.pi / 2 + turn; k = np.where(np.arange(10) % 2, deep, 1) * r; return poly(np.c_[c[0] + np.cos(a) * k, c[1] + np.sin(a) * k], r0)


# ———— 头。做好以后连头发一起放大 HS 倍（以下巴为准）
HS, HP = 1.06, V(0, 1.448, -.010)
def big(f): return lambda P: f(HP + (P - HP) / HS) * HS
grow = lambda X: HP + (np.asarray(X, float) - HP) * HS
HC = V(0, 1.655, .002)
skull = supe(HC, (.194, .206, .186), (2.45, 2.2, 2.5)); nose = ell((0, 1.566, .188), (.013, .011, .013))
ear = both(cut(turned(ell((0, 0, 0), (.027, .052, .044)), (.192, 1.542, .000), nz(V((.90, 0, .43), (0, 1, 0), (-.43, 0, .90)))), ell((.222, 1.541, .026), (.018, .028, .022)), .010))
earpit = lambda P: np.exp(-(ln((np.c_[np.abs(P[:, 0]), P[:, 1:]] - V(.203, 1.552, .006)) / V(.016, .022, .018))) ** 4)
head_smooth = join(skull, ear, k=.008); head = join(skull, nose, ear, k=.008)


# ———— 四肢：圆润，粗细只有一点变化
def limb(*pts): return sweep(pts, 26, k=.0)
def along(a, b, t, off=(0, 0, 0)): return A[a] * (1 - t) + A[b] * t + np.asarray(off, float)
arm = both(limb([*along('LeftArm', 'LeftForeArm', -.05), .036], [*along('LeftArm', 'LeftForeArm', .5), .0325], [*L('ForeArm'), .032], [*along('LeftForeArm', 'LeftHand', .35), .036], [*along('LeftForeArm', 'LeftHand', .75), .033], [*along('LeftForeArm', 'LeftHand', 1.06), .029]))
leg = both(limb([*along('LeftLeg', 'LeftShin', .10), .074], [*along('LeftLeg', 'LeftShin', .60), .063], [*along('LeftLeg', 'LeftShin', .98, (0, 0, .004)), .051], [*along('LeftShin', 'LeftFoot', .24, (0, 0, -.008)), .0545], [*along('LeftShin', 'LeftFoot', .48), .047], [*along('LeftShin', 'LeftFoot', .92), .040]))
neck = cone((0, 1.30, -.050), (0, 1.50, -.020), .040, .037)

# 右手：胖拳头握着拍柄。u 拍柄方向，w 从手腕到拍柄，v 指尖绕过去的那一侧
g = V(*old['grip']); u = nz(V(.013, .179, .984)); w = nz(g - (g @ u) * u); v = np.cross(u, w); v = v * np.sign(v[0])
HR, HL = A['RightHand'], A['LeftHand']; at = lambda s, a, b: HR + g + u * s + v * a + w * b
def finger(s, r, far=1.0):
    a = np.radians(np.linspace(188, -62 * far, 7)); return sweep([[*at(s, .031 * np.cos(t), .031 * np.sin(t) - .002), r] for t in a], 20)
palm = turned(supe((0, 0, 0), (.0225, .049, .049), 2.4), at(-.002, -.032, -.030), [v, w, u])
fist = join(join(palm, cone(HR - w * .008, HR + w * .030 - v * .006, .030, .034), k=.02), join(finger(.040, .0160), finger(.0145, .0165), finger(-.0110, .0160), finger(-.0345, .0145, .9)), k=.006)
thumb = sweep([[*(HR + w * .026 + v * .016 + u * .010), .019], [*at(.034, .026, -.034), .0175], [*at(.058, .024, -.012), .0155], [*at(.070, .012, .006), .0135]], 16)
fist = join(fist, thumb, k=.008)
hl = lambda *p: [[HL[0] + a, HL[1] + b, HL[2] + c, r] for a, b, c, r in p]
hand = join(join(turned(supe((0, 0, 0), (.021, .046, .044), 2.4), HL + V(.030, -.056, .030), nz(V((.945, .276, -.175), (.261, -.96, -.106), (-.197, .055, -.979)))), cone(HL + V(0, .008, 0), HL + V(.018, -.034, .018), .030, .033), k=.02),
            join(sweep(hl((.040, -.074, .058, .0165), (.049, -.104, .092, .0155), (.032, -.111, .120, .013)), 14), sweep(hl((.043, -.088, .036, .017), (.054, -.128, .058, .016), (.044, -.157, .070, .0135)), 14), sweep(hl((.040, -.092, .010, .0165), (.050, -.132, .022, .0155), (.040, -.160, .031, .013)), 14), sweep(hl((.034, -.088, -.012, .0155), (.041, -.120, -.012, .0145), (.033, -.142, -.006, .012)), 14)), k=.007)
hand = join(hand, sweep(hl((.012, -.030, .040, .019), (.002, -.062, .084, .017), (.014, -.090, .118, .0135)), 14), k=.009)
hands = lambda P: np.where(P[:, 0] < 0, fist(P), hand(P))
skin_ = join(neck, join(arm, hands, k=.012), leg)


# ———— 衣服
TZ = -.048
def tube_(a, b, ra, rb): return cone(a, b, ra, rb)
S, E = L('Arm'), L('ForeArm'); ad = nz(E - S); S0 = S - ad * .035
torso = join(lathe((0, 0, TZ), (0, 1, 0), [(1.134, .056), (1.139, .078), (1.150, .097), (1.168, .108), (1.198, .113), (1.240, .106), (1.285, .104), (1.320, .102), (1.348, .088), (1.368, .066), (1.392, .048)], .80, .012), both(cone((.035, 1.352, -.050), S - ad * .005, .036, .046)), k=.034)
sleeve_out = keep(cone(S0, S0 + ad * .180, .043, .092), half(S0 + ad * .172, -ad), k=.014)
sleeve_in = cone(S0 + ad * .08, S0 + ad * .24, .028, .098)
shirt = join(torso, both(cut(sleeve_out, sleeve_in, .006)), k=.030); shirt = cut(shirt, both(sleeve_in), .005)
collar = keep(sweep([[0, 1.345, -.050, .062], [0, 1.385, -.046, .0575], [0, 1.440, -.038, .0530]], 14), lambda P: P[:, 1] - 1.418 - .16 * (P[:, 2] + .04), k=.009)
waist = lathe((0, 0, TZ), (0, 1, 0), [(1.060, .084), (1.085, .079), (1.105, .076), (1.180, .074)], .82, .006)

# 灯笼裤：一瓣一瓣鼓出来，从腰里往外翻，底下收住
N_ = 9; lobes = []
for i in range(N_):
    a = i * 2 * np.pi / N_; o = V(np.sin(a), 0, np.cos(a) * .92)
    lobes.append(sweep([[*(o * .050 + V(0, 1.086, TZ)), .028], [*(o * .108 + V(0, 1.040, TZ)), .062], [*(o * .152 + V(0, .975, TZ)), .084], [*(o * .158 + V(0, .905, TZ)), .083], [*(o * .108 + V(0, .855, TZ)), .064]], 18, flat=(V(0, 1, 0), 1.0)))
bubble = join(join(*lobes, k=.010), ell((0, .965, TZ), (.150, .130, .140)), waist, k=.012)

pad = both(keep(lambda P: leg(P) - .0055, half(along('LeftLeg', 'LeftShin', .66), A['LeftShin'] - A['LeftLeg']), half(along('LeftShin', 'LeftFoot', .165), A['LeftShin'] - A['LeftFoot']), k=.007))

# 堆堆袜：几圈胖褶摞在一起，每圈歪一点
def donut(c, R, r, tilt, flat=1.15):
    n = nz(V(tilt[0], 1, tilt[1])); c = np.asarray(c, float)
    def f(P): q = P - c; h = q @ n; d = ln(q - h[:, None] * n); return np.sqrt((d - R) ** 2 + (h * flat) ** 2) - r
    return f
kn, an = L('Shin'), L('Foot'); sp = lambda y: kn + (an - kn) * ((kn[1] - y) / (kn[1] - an[1]))
sock = both(join(join(donut(sp(.382), .045, .034, (.10, .05)), donut(sp(.330) + V(.003, 0, .002), .050, .026, (-.13, -.04)), donut(sp(.275) + V(-.002, 0, .004), .060, .041, (.08, .10)), k=.010), cone(sp(.37), sp(.20), .050, .056), k=.004))

# 厚底大鞋：自己的坐标，x 往外侧，y 上，z 顺着脚往鞋尖；原点在脚踝正下方的地面
fd = L('ToeBase') - L('Foot'); fd = nz(V(fd[0], 0, fd[2])); FR = np.stack([V(fd[2], 0, -fd[0]), V(0, 1, 0), fd]); FO = V(L('Foot')[0], 0, L('Foot')[2])
def shoe(f): return both(lambda P: f((P - FO) @ FR.T))
flat_ = lambda P: .026 * np.clip((P[:, 2] - .175) / .08, 0, 1) ** 2 + .010 * np.clip((-.065 - P[:, 2]) / .045, 0, 1) ** 2 - P[:, 1]
def groove(z0, d=.0035, w=.0035): return lambda P: d * np.exp(-((P[:, 2] - z0) / w) ** 2)
fore = supe((-.002, .058, .150), (.097, .066, .110), (2.7, 2.6, 2.5)); rear = supe((0, .062, -.042), (.076, .070, .072), (2.7, 2.8, 2.7)); arch = supe((0, .094, .045), (.070, .036, .085), 2.4)
g1, g2, g3 = groove(-.076), groove(-.014), groove(.092); GROOVES = (-.076, -.014, .092); dents = lambda P: (g1(P) + g2(P) + g3(P)) * sm((.085 - P[:, 1]) / .05)
sole_ = lambda P: smax(join(fore, rear, arch, k=.014)(P) + dents(P), flat_(P), .012)
shank = keep(supe((0, .040, .036), (.060, .050, .060), 3), flat_, k=.008)
toe = supe((-.002, .108, .146), (.084, .054, .092), (2.4, 2.2, 2.3)); heel = supe((0, .150, -.040), (.063, .070, .062), 2.4); instep = sweep([[0, .125, .135, .054], [0, .155, .075, .057], [0, .185, .024, .058]], 12); ankle_ = sweep([[0, .15, -.004, .062], [0, .225, -.006, .064]], 8)
rimtop = lambda P: P[:, 1] - (.238 - .30 * np.abs(P[:, 2] + .012) * (P[:, 2] < -.012) + .10 * np.clip(P[:, 2] + .012, 0, .05))
upper = keep(join(toe, heel, instep, ankle_, k=.022), lambda P: .070 - P[:, 1], rimtop, k=.012)
upper = cut(upper, lambda P: smax(.185 - P[:, 1], ln((P - V(0, 0, .002)) * V(1, 0, 1)) - .051, .006), .010)
def plate(high, *region, k=.006): return lambda P: smax(upper(P) - high, np.max([r(P) for r in region], 0), k)
ZY = lambda P: P[:, [2, 1]]
# 鞋头一块奶白、脚背三条绑带、鞋舌；外侧一片黄色的闪电，后跟再包一块
cap1 = plate(.0065, lambda P: supe((0, 0, 0), (.058, 1, .034), 2.6)((P - V(-.002, .15, .150)) * V(1, .02, 1)), lambda P: .10 - P[:, 1], k=.007)
def strap(z0, y0, tilt, wide, high, low, half_): return plate(high, lambda P: np.abs((P[:, 2] - z0) * np.cos(tilt) + (P[:, 1] - y0) * np.sin(tilt)) - wide, lambda P: low - P[:, 1], lambda P: np.abs(P[:, 0]) - half_, lambda P: -.02 - P[:, 2], k=.009)
straps = join(strap(.122, .172, .62, .0115, .010, .14, .044), strap(.092, .192, .62, .0115, .011, .155, .046), strap(.056, .216, .55, .0165, .0105, .176, .068))
tongue = join(join(ell((0, .234, .042), (.046, .044, .034)), ell((0, .200, .062), (.046, .040, .034)), k=.012), straps, cap1, k=.005)
bolt = [(-.044, .214), (-.010, .205), (.016, .186), (.034, .214), (.070, .176), (.050, .124), (.004, .132), (-.026, .160)]
patch = plate(.0075, lambda P: poly(bolt, .003)(ZY(P)), lambda P: .015 - P[:, 0], k=.005)
heelcap = plate(.0090, lambda P: poly([(-.12, .085), (-.030, .085), (-.040, .150), (-.066, .172), (-.12, .172)], .006)(ZY(P)), k=.008)


# ———— 头发。帽子一样的后发 + 三块齐刘海 + 两条鬓角 + 两根翘起来的粗马尾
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

# ———— 遮蔽：往外走一步两步，看有没有东西挡着。下巴底下、裤子底下、袜子的褶里自己就暗了
body_all = [big(head), neck, leg, shirt, bubble, sock, shoe(join(upper, sole_)), collar]
def shade_(X, N, others=()):
    near = lambda P: np.min([f(P) for f in (*body_all, *others)], 0); o = np.zeros(len(X))
    for d, k in ((.012, .9), (.03, .8), (.07, .6), (.12, .35)): o += k * np.clip(1 - near(X + N * d) / d, 0, 1.2)
    return np.clip(.6 - .30 * np.clip(o - .30, 0, 2), .05, .6)


def open_(f, X, N, d=.045):
    """往四周斜着看，旁边有没有东西挡着。边缘的光只打在没挡着的地方，不会钻进褶子和指缝里"""
    a = nz(np.cross(N, np.where(np.abs(N[:, 1:2]) < .9, V(0, 1, 0), V(1, 0, 0)))); b = np.cross(N, a); m = np.min([f(X + (N * .35 + (a * np.cos(t) + b * np.sin(t)) * .94) * d) for t in np.arange(8) * np.pi / 4], 0); return sm(m / .010)
def cast(f, o, d, far):
    """从外面往里照，落在表面哪儿"""
    o, d = np.asarray(o, float), nz(np.asarray(d, float)); s = np.linspace(far, 0, 500); return o + d * s[np.argmax(f(o + s[:, None] * d) < 0)]
def stroke(f, pts, width, n=22):
    """贴着表面画一笔：两头尖、中间粗"""
    C = curve(np.asarray(pts, float), n); N = nz(grad(f, C)); t = np.linspace(0, 1, n); w_ = (width * np.sin(np.pi * np.clip(t, .02, .98)) ** .6)[:, None]; S_ = nz(np.cross(np.gradient(C, axis=0), N)); X = np.stack([C - S_ * w_, C + S_ * w_], 1).reshape(-1, 3)
    for _ in range(2): X = X - f(X)[:, None] * nz(grad(f, X))
    NN = nz(grad(f, X)); i = np.arange(n - 1) * 2; T = np.concatenate([np.stack([i, i + 1, i + 2], 1), np.stack([i + 1, i + 3, i + 2], 1)]); X = X + NN * .0012
    if (np.cross(X[T[:, 1]] - X[T[:, 0]], X[T[:, 2]] - X[T[:, 0]]) * NN[T[:, 0]]).sum() < 0: T = T[:, ::-1]
    return X, NN, T


# ———— 跟哪几根骨头走
def seg(X, a, b): d = A[b] - A[a]; return (X - A[a]) @ d / (d @ d)
def put(W, m, name, w): W[:, I[name]] += np.where(m, w, 0)
def twist(W, m, bone, t, w):
    t = np.clip(t, 0, 1) * 2; i = np.minimum(t.astype(int), 1); f = t - i
    for k in range(3): put(W, m, f'{bone}~{k}', w * np.where(i == k, 1 - f, np.where(i + 1 == k, f, 0)))
def spine(X, W, m, w, top='Head'):
    chain = ['Hips', 'Spine1', 'Spine2', 'Chest', 'Neck1', 'Neck2', 'Head']; ys = np.array([A[n][1] for n in chain]); c = np.r_[ys[0], (ys[1:]) + .0]; u = np.interp(X[:, 1], [c[0] - .01, c[1] + .03, c[2] + .03, c[3] + .05, c[4] + .01, c[5] + .015, c[6] + .02], range(7)); i = np.minimum(u.astype(int), 5); f = u - i
    for k, n in enumerate(chain): put(W, m, n, w * np.where(i == k, 1 - f, np.where(i + 1 == k, f, 0)))
def armw(X, W, m, w):
    for s in ('Left', 'Right'):
        q = m & ((X[:, 0] > 0) == (s == 'Left')); a, b = seg(X, s + 'Arm', s + 'ForeArm'), seg(X, s + 'ForeArm', s + 'Hand'); el = sm((b + .14) / .28); wr = sm((b - .90) / .20)
        twist(W, q, s + 'Arm', a, w * (1 - el)); twist(W, q, s + 'ForeArm', b, w * el * (1 - wr)); put(W, q, s + 'Hand', w * el * wr)
def legw(X, W, m, w, foot=True):
    for s in ('Left', 'Right'):
        q = m & ((X[:, 0] > 0) == (s == 'Left')); a, b = seg(X, s + 'Leg', s + 'Shin'), seg(X, s + 'Shin', s + 'Foot'); kn = sm((b + .13) / .26); an = sm((b - .80) / .24) if foot else 0 * b
        twist(W, q, s + 'Leg', a, w * (1 - kn)); twist(W, q, s + 'Shin', b, w * kn * (1 - an)); put(W, q, s + 'Foot', w * kn * an)
def w_skin(X):
    W = np.zeros((len(X), len(NAMES))); n = (np.abs(X[:, 0]) < .075) & (X[:, 1] > 1.2); a = ~n & (np.abs(X[:, 0]) > np.interp(X[:, 1], [.75, .95, 1.2], [.26, .26, .12])); l = ~n & (X[:, 1] < 1.04) & (np.abs(X[:, 0]) < .27); a = ~n & ~l
    spine(X, W, n, 1.); armw(X, W, a, 1.); legw(X, W, l, 1.); return W
def w_shirt(X):
    W = np.zeros((len(X), len(NAMES))); ax = np.c_[np.abs(X[:, 0]), X[:, 1:]]; t = (ax - S) @ ad; arm_ = sm((t + .045) / .12) * sm((ax[:, 0] - .070) / .05); cl = sm((ax[:, 0] - .045) / .07) * sm((X[:, 1] - 1.20) / .10) * (1 - arm_) * .7; every = np.ones(len(X), bool)
    for s in ('Left', 'Right'):
        q = (X[:, 0] > 0) == (s == 'Left'); twist(W, q, s + 'Arm', seg(X, s + 'Arm', s + 'ForeArm'), arm_); put(W, q, s + 'Shoulder', cl)
    # 上衣最多跟到脖子根，不跟着头转
    Y = X.copy(); Y[:, 1] = np.minimum(Y[:, 1], 1.36); spine(Y, W, every, 1 - arm_ - cl); return W
def w_collar(X): W = np.zeros((len(X), len(NAMES))); Y = X.copy(); Y[:, 1] = np.minimum(Y[:, 1], 1.418); spine(Y, W, np.ones(len(X), bool), 1.); return W
def w_bubble(X):
    W = np.zeros((len(X), len(NAMES))); every = np.ones(len(X), bool); down = sm((1.06 - X[:, 1]) / .22) * .66; left = sm((X[:, 0] + .085) / .17)
    for s, k in (('Left', left), ('Right', 1 - left)): twist(W, every, s + 'Leg', seg(X, s + 'Leg', s + 'Shin') * 0, down * k)
    Y = X.copy(); Y[:, 1] = np.minimum(Y[:, 1], 1.15); spine(Y, W, every, 1 - down); return W
def w_sock(X):
    W = np.zeros((len(X), len(NAMES)))
    for s in ('Left', 'Right'): q = (X[:, 0] > 0) == (s == 'Left'); f = sm((.37 - X[:, 1]) / .17) * .9; twist(W, q, s + 'Shin', seg(X, s + 'Shin', s + 'Foot'), 1 - f); put(W, q, s + 'Foot', f)
    return W
def w_leg(X): W = np.zeros((len(X), len(NAMES))); legw(X, W, np.ones(len(X), bool), 1.); return W
def w_shoe(X):
    W = np.zeros((len(X), len(NAMES)))
    for s in ('Left', 'Right'):
        q = (X[:, 0] > 0) == (s == 'Left'); Q = (X * (V(1, 1, 1) if s == 'Left' else mir) - FO) @ FR.T; t = sm((Q[:, 2] - .085) / .10) * .62; put(W, q, s + 'ToeBase', t); put(W, q, s + 'Foot', 1 - t)
    return W


# ———— 颜色分界：沿一条线把三角形切开，两边各上各的颜色，多近看边都是齐的
def split(X, N, T, W, value):
    """value 每个点一个数；返回 (负的那半, 正的那半)"""
    s = np.where(np.abs(value) < 1e-7, 1e-7, value); add = {}; NX, NN, NW = [X], [N], [W]; n = len(X); lo, hi = [], []
    def mid(a, b):
        nonlocal n
        k = (min(a, b), max(a, b))
        if k not in add: a, b = k; t = s[a] / (s[a] - s[b]); NX.append((X[a] * (1 - t) + X[b] * t)[None]); NN.append(nz(N[a] * (1 - t) + N[b] * t)[None]); NW.append((W[a] * (1 - t) + W[b] * t)[None]); add[k] = n; n += 1
        return add[k]
    for t in T:
        p = s[t] > 0
        if p.all(): hi.append(t)
        elif not p.any(): lo.append(t)
        else:
            i = int(np.argmax(p if p.sum() == 1 else ~p)); a, b, c = t[i], t[(i + 1) % 3], t[(i + 2) % 3]; ab, ac = mid(a, b), mid(a, c); one, two = (hi, lo) if p[i] else (lo, hi); one.append((a, ab, ac)); two += [(ab, b, c), (ab, c, ac)]
    X, N, W = np.concatenate(NX), np.concatenate(NN), np.concatenate(NW)
    def take(F):
        F = np.array(F, int).reshape(-1, 3); u, k = np.unique(F, return_inverse=True); return X[u], N[u], k.reshape(-1, 3), W[u]
    return take(lo), take(hi)


# ———— 每个零件：形状、范围、格子多细、最后留多少三角形
FEET = ((-.36, -.02, -.26), (.36, .31, .22)); HEADBOX = lambda lo, hi: (grow(lo) - .01, grow(hi) + .01)
PIECES = {
    'shirt': (shirt, (-.38, 1.08, -.21), (.38, 1.43, .13), .0060, 8000), 'collar': (collar, (-.09, 1.27, -.14), (.09, 1.50, .06), .0050, 1500),
    'bubble': (bubble, (-.30, .73, -.32), (.30, 1.22, .23), .0070, 11000), 'pad': (pad, (-.22, .42, -.15), (.22, .76, .12), .0070, 3600), 'sock': (sock, (-.29, .16, -.23), (.29, .45, .07), .0056, 6400),
    'sole': (shoe(sole_), *FEET, .0055, 5200), 'shank': (shoe(shank), *FEET, .0062, 700), 'upper': (shoe(upper), *FEET, .0050, 4200), 'tongue': (shoe(tongue), *FEET, .0042, 5200), 'patch': (shoe(patch), *FEET, .0040, 1100), 'heelcap': (shoe(heelcap), *FEET, .0044, 900),
    'skin': (skin_, (-.64, .20, -.21), (.64, 1.53, .30), .0056, 15000), 'head': (big(head), *HEADBOX((-.25, 1.42, -.22), (.25, 1.89, .24)), .0060, 5200),
    'fringe0': (big(fringe[0]), *HEADBOX((-.28, 1.50, -.03), (.28, 1.92, .27)), .0050, 900), 'fringe1': (big(fringe[1]), *HEADBOX((-.28, 1.50, -.03), (.28, 1.92, .27)), .0050, 1100), 'fringe2': (big(fringe[2]), *HEADBOX((-.28, 1.50, -.03), (.28, 1.92, .27)), .0050, 900),
    'side0': (big(sides[0]), *HEADBOX((-.03, 1.48, -.16), (.29, 1.92, .27)), .0050, 1500), 'side1': (big(sides[1]), *HEADBOX((-.29, 1.48, -.16), (.03, 1.92, .27)), .0050, 1500),
    'clip': (big(CLIP), *HEADBOX((-.26, 1.66, .02), (-.03, 1.88, .27)), .0036, 700), 'cap': (big(cap), *HEADBOX((-.29, 1.39, -.29), (.29, 1.92, .27)), .0068, 3600), 'tail': (big(tail), *HEADBOX((-.49, 1.53, -.18), (.49, 2.0, .10)), .0064, 7000), 'tie': (big(tie), *HEADBOX((-.27, 1.72, -.13), (.27, 1.94, .07)), .0050, 1100),
}
HAIR = ['fringe0', 'fringe1', 'fringe2', 'side0', 'side1', 'clip', 'cap', 'tail', 'tie']
def raw(name): f, lo, hi, h, _ = PIECES[name]; return nets(f, lo, hi, h * FINE)
def shapes(names, tag):
    """取表面（几个进程一起）→ 省三角形 → 点放回表面、算法线"""
    with ProcessPoolExecutor(5) as pool: got = dict(zip(names, pool.map(raw, names)))
    os.makedirs(f'{WORK}/{tag}', exist_ok=True); m = fewer({k: (v[0], v[2]) for k, v in got.items()}, {k: PIECES[k][4] for k in names}, f'{WORK}/{tag}'); return {k: settle(PIECES[k][0], *m[k]) for k in names}


COLOURS = ['shirt', 'collar', 'shorts', 'stripe', 'pad', 'sock', 'upper', 'tongue', 'sole', 'tread', 'patch', 'ink']
NEAR = lambda P: np.min([f(P) for f in body_all], 0)
class Wear:
    """衣服、鞋全在一块网格里，每个点记着用调色板的第几格：画一次就够"""
    def __init__(s): s.p = []
    def add(s, colour, m, line=.9, inside=None, own=None):
        X, N, T, W = m; P = np.zeros((len(X), 4)); P[:, 1] = shade_(X, N); in_ = inside(X, N) if inside else np.zeros(len(X)); P[:, 1] = np.where(in_ > .5, .02, P[:, 1])
        P[:, 2] = open_(own or NEAR, X, N) * (in_ < .5); P[:, 3] = COLOURS.index(colour) / 255; s.p.append((X, N, T, P, np.full(len(X), line) * (1 - .9 * in_), W))
    def draw(s, f, lines, w, width):
        for l in lines: X, N, T = stroke(f, l, width); P = np.zeros((len(X), 4)); P[:, 1] = .6; P[:, 3] = COLOURS.index('ink') / 255; s.p.append((X, N, T, P, np.zeros(len(X)), w(X)))
    def all(s):
        n = np.cumsum([0] + [len(p[0]) for p in s.p]); return tuple(np.concatenate([p[i] + n[k] if i == 2 else p[i] for k, p in enumerate(s.p)]) for i in range(6))
def blocks():
    """挡马尾的身体：头、肩膀、两条手臂。头要小一点，不然静止时就把马尾顶开了"""
    out = [['Head', *grow(HC).round(4).tolist(), 'Head', 0, 1.67, -.02, .19]]
    for s, x in (('Left', 1), ('Right', -1)):
        a, b, c = A[s + 'Arm'], A[s + 'ForeArm'], A[s + 'Hand']; out += [[s + 'Arm', *a.round(4).tolist(), s + 'ForeArm', *b.round(4).tolist(), .045], [s + 'ForeArm', *b.round(4).tolist(), s + 'Hand', *c.round(4).tolist(), .055], ['Chest', x * .10, 1.33, -.05, 'Neck1', x * .03, 1.36, -.05, .06]]
    return out


def body():
    t0 = time.time(); M = shapes([k for k in PIECES if k not in HAIR], 'body'); t1 = time.time(); wear = Wear(); got = lambda k, w: (*M[k], w(M[k][0]))
    ab = lambda X: np.c_[np.abs(X[:, 0]), X[:, 1:]]
    wear.add('shirt', got('shirt', w_shirt), inside=lambda X, N: ((sleeve_in(ab(X)) < .004) & (((ab(X) - S0) @ ad) > .09) & (((ab(X) - S0) @ ad) < .168)).astype(float))
    wear.add('collar', got('collar', w_collar), .8)
    wear.draw(shirt, [[cast(shirt, (x * p, y, 0), (0, 0, q), .2) for p, y in ((.106, 1.226), (.103, 1.250), (.096, 1.272), (.085, 1.288))] for x in (1, -1) for q in (1, -1)], w_shirt, .0026)
    wave = lambda X: -.010 * np.cos(np.arctan2(X[:, 0], X[:, 2] - TZ) * N_); X, N, T, W = got('bubble', w_bubble); low, rest = split(X, N, T, W, X[:, 1] - .876 + wave(X)); X, N, T, W = rest; band, top = split(X, N, T, W, X[:, 1] - .968 + wave(X))
    for c, q in (('shorts', low), ('stripe', band), ('shorts', top)): wear.add(c, q)
    wear.draw(bubble, [[cast(bubble, (0, y, TZ), (np.sin((i + .5) * 2 * np.pi / N_), -g_, np.cos((i + .5) * 2 * np.pi / N_) * .92), .34) for y, g_ in ((1.066, 0), (1.03, 0), (.97, 0), (.91, 0), (.90, .35))] for i in range(N_)], w_bubble, .0032)
    wear.add('pad', got('pad', w_leg), .8); wear.add('sock', got('sock', w_sock))
    X, N, T, W = got('sole', w_shoe); Q = (ab(X) - FO) @ FR.T; tread, mid = split(X, N, T, W, X[:, 1] - np.interp(Q[:, 2], [-.12, .02, .06, .11, .19, .26], [.014, .014, .014, .017, .043, .054])); wear.add('tread', tread); wear.add('sole', mid)
    solef = shoe(sole_); place = lambda q, x: (FO + np.asarray(q, float) @ FR) * V(x, 1, 1)
    wear.draw(solef, [[cast(solef, place((0, y, z), x), (place((e, 0, 0), x) - place((0, 0, 0), x)), .14) for y in (.012, .036, .062, .086)] for z in GROOVES for x in (1, -1) for e in (1, -1)], w_shoe, .0020)
    for k, c, l in (('shank', 'tread', .6), ('upper', 'upper', .9), ('tongue', 'tongue', .7), ('patch', 'patch', .6), ('heelcap', 'upper', .7)): wear.add(c, got(k, w_shoe), l)
    # 皮肤：衣服里面看不见的不要
    X, N, T = M['skin']; W = w_skin(X); hid = (np.min([bubble(X), both(sleeve_out)(X), torso(X), collar(X)], 0) < -.012) & ~((sleeve_in(ab(X)) < 0) & (((ab(X) - S0) @ ad) > .13)) | (pad(X) < -.004) | (sock(X) < -.014) | ((X[:, 1] < .385) & (np.abs(X[:, 0]) < .3)); ok = ~hid[T].all(1); u_, k = np.unique(T[ok], return_inverse=True); X, N, W, T = X[u_], N[u_], W[u_], k.reshape(-1, 3)
    P = np.zeros((len(X), 4)); P[:, 1] = shade_(X, N); P[:, 2] = open_(lambda Q: np.minimum(NEAR(Q), skin_(Q)), X, N)
    for s in ('Left', 'Right'): P[:, 3] = np.maximum(P[:, 3], .7 * np.exp(-(ln(X - A[s + 'ForeArm'] - V(0, 0, -.03)) / .035) ** 2)); P[:, 3] = np.maximum(P[:, 3], .55 * sm((ln(X - A[s + 'Hand']) - .075) / .05) * (ln(X - A[s + 'Hand']) < .2))
    skin = (X, N, T, P, np.full(len(X), .85), W)
    X, _, T = M['head']; N = nz(grad(big(head_smooth), X, .002)); N[:, 1] = np.where(N[:, 1] < 0, N[:, 1] * .35, N[:, 1]); N = nz(N); P = np.zeros((len(X), 4)); o = HP + (X - HP) / HS; P[:, 1] = .6 - .35 * earpit(o); P[:, 2] = N[:, 2] > .02; P[:, 3] = .45 * np.exp(-((np.abs(o[:, 0]) - .205) / .03) ** 2) * (o[:, 1] < 1.61); W = np.zeros((len(X), len(NAMES))); W[:, I['Head']] = 1
    hd = (X, N, T, P, np.full(len(X), .95), W); bones = [dict(name=n, parent=b['parent'], at=A[n].round(5).tolist()) for n, b in zip(NAMES, old['bones'])]
    top_ = dict(pop=1, bones=bones, moving=23, base=[O[n].round(5).tolist() for n in NAMES[:23]], grip=old['grip'], blocks=blocks(), face=dict(eye=grow(V(.084, 1.604, .16)).round(4).tolist(), mouth=grow(V(0, 1.546, .18)).round(4).tolist(), centre=grow(HC).round(4).tolist(), span=.42 * HS), colours=COLOURS); t2 = time.time()
    print('body', pack(f'{OUT}/athlete.bin', top_, dict(skin=skin, head=hd, wear=wear.all()), None if DRAFT else .34), f'形状 {t1 - t0:.0f} 上色 {t2 - t1:.0f} 打包 {time.time() - t2:.0f} 秒')


def project(line, X):
    """离曲线最近的地方：走到几成（0…1）、在曲线外侧多远"""
    best = np.full(len(X), 1e9); s = np.zeros(len(X)); off = np.zeros(len(X)); n = len(line) - 1
    for i in range(n):
        d = line[i + 1] - line[i]; t = np.clip((X - line[i]) @ d / (d @ d), 0, 1); q = X - line[i] - t[:, None] * d; l = ln(q); m = l < best; best[m] = l[m]; s[m] = (i + t[m]) / n; off[m] = q[m] @ np.cross(nz(d), V(0, 0, 1))
    return s, off
def hair():
    t0 = time.time(); M = shapes(HAIR, 'hair'); every = [big(f) for f in (cap, *fringe, *sides, tail, tie, skull)] + [shirt]; os.makedirs(f'{OUT}/hair', exist_ok=True); lite = None if DRAFT else .34
    def ao(X, N):
        o = np.zeros(len(X))
        for d, k in ((.012, .7), (.03, .7), (.07, .5)): o += k * np.clip(1 - np.min([f(X + N * d) for f in every], 0) / d, 0, 1.2)
        return np.clip(.6 - .30 * np.clip(o - .25, 0, 2), .05, .6)
    def done(X, N, T, W, line=1.): P = np.zeros((len(X), 4)); P[:, 1] = ao(X, N); P[:, 2] = open_(lambda Q: np.min([f(Q) for f in every], 0), X, N); return X, N, T, P, np.full(len(X), line), W
    def both_(ps): n = np.cumsum([0] + [len(p[0]) for p in ps]); return tuple(np.concatenate([p[i] + n[j] if i == 2 else p[i] for j, p in enumerate(ps)]) for i in range(6))
    one = lambda k, line, wide=1: done(*M[k], np.eye(wide)[np.zeros(len(M[k][0]), int)], line)
    b = [dict(name='Head', parent=-1, at=A['Head'].round(5).tolist())]
    print('front', pack(f'{OUT}/hair/front-doll.bin', dict(bones=b, moving=1), dict(hair=both_([one(k, .85) for k in ('fringe0', 'fringe1', 'fringe2', 'side0', 'side1')]), clip=one('clip', .8)), lite))
    # 马尾：发圈里面那一截跟着头，外面三节会甩
    links = []; bones = list(b); line = grow(curve(TAIL, 40)[:, :3]); at_ = V(5, 14, 23, 33); stops = line[at_.astype(int)]
    for s, x in (('a', 1), ('b', -1)):
        first = len(bones); bones += [dict(name=f'{s}{i}', parent=0 if not i else first + i - 1, at=(stops[i] * V(x, 1, 1)).round(5).tolist()) for i in range(3)]; links.append(dict(bones=[first, first + 1, first + 2], end=(stops[3] * V(x, 1, 1)).round(5).tolist(), radius=[0, .03, .03, .02], speed=34., damp=.45, air=.35))
    X, N, T = M['tail']; s, off = project(line, np.c_[np.abs(X[:, 0]), X[:, 1:]]); k = np.interp(s * 39, at_, [0, 1, 2, 3]) - .5; W = np.zeros((len(X), 7)); base = np.where(X[:, 0] > 0, 1, 4); r = np.arange(len(X)); j = np.clip(np.floor(k).astype(int), 0, 1); f = np.clip(k - j, 0, 1); own = sm((s - .06) / .14); W[r, base + j] += (1 - f) * own; W[r, base + j + 1] += f * own; W[:, 0] = 1 - own
    sign = np.sign(off[np.argmax(np.abs(X[:, 0]))]); a, tip = split(X, N, T, W, s - .65 + 1.3 * off * sign)
    print('back', pack(f'{OUT}/hair/back-horns.bin', dict(bones=bones, moving=1, links=links), dict(hair=both_([one('cap', 1., 7), done(*a)]), tip=done(*tip), tie=one('tie', .9, 7)), lite), f'{time.time() - t0:.0f} 秒')


if __name__ == '__main__':
    todo = [k for k in sys.argv[1:] if k != 'draft'] or ['body', 'hair']
    for k in todo: dict(body=body, hair=hair)[k]()
