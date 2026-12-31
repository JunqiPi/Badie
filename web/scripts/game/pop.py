"""潮玩人物：大头、大鞋、蓬裤子、几大块胖头发。工具在 popkit.py。

跑：python scripts/game/pop.py（在 web/ 下），出 public/game/pop/athlete.bin。头发在 pophair.py。
坐标（米）：x = 自己的左边（右手在 −x），y 上，z 朝前。骨头的朝向和标准身材一样、只改长短，真人动作直接能用。"""
import os, sys, time
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from scipy.interpolate import PchipInterpolator
from hairlib import nz, sm
from popkit import *
from scipy.sparse import csr_matrix

OUT = 'public/game/pop'; WORK = os.environ.get('POPWORK', '.pop')
DRAFT = 'draft' in sys.argv   # 试形状时用：格子粗一点，不做省面数的那一档
FINE = 1.6 if DRAFT else 1.0
old, _ = load('public/game/athlete.bin'); NAMES = [b['name'] for b in old['bones']]; I = {n: i for i, n in enumerate(NAMES)}; O = {b['name']: V(*b['at']) for b in old['bones']}


# ———— 骨架：每节骨头照原来的方向，长短改成潮玩的比例。鞋底厚，脚踝比标准身材高 LIFT（athlete.ts 的 fit 会补上）
LIFT = .036
# 头和脖子坐在身子正上方：侧面看，耳朵、肩膀、胯在一条竖线上。头往前探一点，站得再直也像驼背
BACK = V(0, 0, -.046)
def skeleton():
    A = dict(O); A['Hips'] = O['Hips'].copy()
    for n, y, z in (('Spine1', 1.045, -.0495), ('Spine2', 1.105, -.050), ('Chest', 1.165, -.052), ('Neck1', 1.375, -.050), ('Neck2', 1.415, -.049), ('Head', 1.462, -.018 + BACK[2])): A[n] = V(0, y, z)
    for s in ('Left', 'Right'):
        x = 1 if s == 'Left' else -1; d = lambda b, a: O[s + b] - O[s + a]
        A[s + 'Shoulder'] = V(.016 * x, 1.340, -.010); A[s + 'Arm'] = A[s + 'Shoulder'] + d('Arm', 'Shoulder') * .80 + V(-.006 * x, -.020, .004)  # 肩头低、往里收一点：高了平了就像耸肩
        A[s + 'ForeArm'] = A[s + 'Arm'] + d('ForeArm', 'Arm') * .88; A[s + 'Hand'] = A[s + 'ForeArm'] + d('Hand', 'ForeArm') * .88
        A[s + 'Leg'] = V(.086 * x, O[s + 'Leg'][1], O[s + 'Leg'][2]); A[s + 'Shin'] = A[s + 'Leg'] + d('Shin', 'Leg') * .73
        A[s + 'Foot'] = A[s + 'Shin'] + d('Foot', 'Shin') * ((A[s + 'Shin'][1] - LIFT - O[s + 'Foot'][1]) / -d('Foot', 'Shin')[1]); A[s + 'ToeBase'] = A[s + 'Foot'] + d('ToeBase', 'Foot')
    for b in old['bones'][23:]: A[b['name']] = A[b['name'].split('~')[0]]
    return A
A = skeleton(); L = lambda n: A['Left' + n]; mir = V(-1, 1, 1)
# 裙骨：一张布网，一圈 16 条，每条四节，站着时的位置照 drape.py 垂出来的样子（Skirt.cs / skirt.ts 每帧算）。
# 排在所有骨头后面，不改别的编号
SK_N, SK_L = 16, 4
SHEETS = 'scripts/game/drape.npz'
def sheet(n):
    """垂好的布：(行, 一圈, 3)"""
    return np.load(SHEETS)[n] / 1e4
def spread(G, wide):
    """沿着一圈抹匀：褶子没了，只剩裙子的轮廓。wide 是几成圈"""
    c = G.shape[1]; d = np.minimum(np.arange(c), c - np.arange(c)) / c; w = np.exp(-(d / wide) ** 2 / 2); return np.real(np.fft.ifft(np.fft.fft(G, axis=1) * np.fft.fft(w / w.sum())[None, :, None], axis=1))
def skirt_nodes():
    if not os.path.exists(SHEETS): a = np.arange(SK_N) * 2 * np.pi / SK_N; return np.array([np.c_[np.sin(a) * (.12 + .02 * j), a * 0 + .966 - .075 * j, -.048 + np.cos(a) * (.10 + .02 * j)] for j in range(SK_L + 1)])
    G = np.mean([spread(sheet(n), .030) for n in ('pleat', 'swing')], 0); r, c = G.shape[:2]; return G[np.linspace(0, r - 1, SK_L + 1).round().astype(int)][:, np.arange(SK_N) * c // SK_N]
NODES = skirt_nodes()
def skirt_at(k, j): return NODES[j, k]
SKIRT = [f'Skirt~{k}~{j}' for k in range(SK_N) for j in range(SK_L)]
for n in SKIRT: A[n] = skirt_at(*map(int, n.split('~')[1:])); I[n] = len(NAMES); NAMES.append(n)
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
small = lambda X: HP + (np.asarray(X, float) - BACK - HP) / HS   # 从放好的位置回到做头时的位置
def big(f): return lambda P: f(small(P)) * HS
grow = lambda X: HP + BACK + (np.asarray(X, float) - HP) * HS
HC = V(0, 1.655, .002)
skull = supe(HC, (.194, .206, .186), (2.45, 2.2, 2.5))
def bump_(c, r, h):
    """脸上鼓一点（h 正）或凹一点（h 负），左右一起。用高斯，边上没有棱，法线不脏"""
    c, r = V(*c), V(*r); one = lambda P, o: np.exp(-(((P - o) / r) ** 2).sum(1)); return (lambda P: -h * (one(P, c) + one(P, c * mir))) if c[0] else (lambda P: -h * one(P, c))
# 脸的几个面：眉骨、眼窝、眼球撑起的眼皮、脸颊、嘴、下唇底下、下巴、下颌斜面。头顶和后脑还是 skull，头发照旧贴得住
FACE_ = [bump_((.078, 1.668, .178), (.058, .020, .060), .0020), bump_((.084, 1.634, .178), (.050, .020, .060), -.0032), bump_((.084, 1.604, .174), (.042, .024, .050), .0018), bump_((.104, 1.540, .143), (.050, .036, .060), .0048),
         bump_((0, 1.544, .168), (.040, .024, .050), .0030), bump_((0, 1.519, .155), (.030, .014, .050), -.0022), bump_((0, 1.494, .132), (.036, .022, .050), .0050), bump_((.086, 1.490, .108), (.040, .028, .060), -.0035),
         # 正侧面：下巴往前下方探出来，耳朵底下往上收，下颌才有一条斜线，不是一个球
         bump_((0, 1.470, .104), (.062, .036, .050), .0105), bump_((0, 1.446, -.012), (.150, .034, .062), -.0125)]
face_lit = lambda P: skull(P) + sum(b(P) for b in FACE_)   # 只拿来算明暗：正面的影子照圆脸走，干净
# 真正的脸，照 Q 版来：侧面一条很简单的线，圆额头、眼睛那里轻轻凹一下、一个软软的小尖（鼻子和嘴合在一起）、斜着顺到下巴往脖子收。
# 不做鼻梁、嘴唇，下巴也不往前伸。只在前后方向上推，正面的轮廓一点不动。两条线都是 (高, 往前几米)：BASE 整张脸，NOSE 那个小尖
BASE = [(1.400, 0), (1.430, .006), (1.449, .016), (1.465, .023), (1.480, .0225), (1.500, .0178), (1.520, .0138), (1.540, .0112), (1.556, .0088), (1.566, .0050), (1.585, -.0040), (1.607, -.0100), (1.632, -.0100), (1.662, -.0048), (1.692, -.0010), (1.725, 0), (1.900, 0)]
NOSE = [(1.400, 0), (1.5440, 0), (1.5540, .0026), (1.5640, .0085), (1.5710, .0124), (1.5762, .0116), (1.5850, .0066), (1.5960, .0028), (1.6120, 0), (1.900, 0)]   # 鼻尖翘一点：底下斜着上去，上面收得快
_line = lambda q: PchipInterpolator(*np.array(q, float).T, extrapolate=False); BASE_, NOSE_ = map(_line, (BASE, NOSE))
def ahead(P):
    """这个地方的脸往前推多少"""
    x, y = np.abs(P[:, 0]), np.clip(P[:, 1], 1.401, 1.899); b = BASE_(y); w = np.where(b < 0, 1 - sm((x - .105) / .075), np.exp(-(x / .080) ** 2))
    side = -.012 * (1 - np.exp(-(x / .045) ** 2)) * (1 - sm((x - .105) / .075)) * sm((y - 1.470) / .05) * (1 - sm((y - 1.560) / .03))   # 嘴角跟着脸往后绕
    return (b * w + side + NOSE_(y) * np.exp(-(x / .019) ** 2)) * sm((P[:, 2] - .01) / .09)
CHEEK_ = [FACE_[3], FACE_[-1]]
def jaw(P):
    """下颌：从下巴往耳朵那边慢慢提起来，侧面才有一条斜线。只动中间，两腮的宽窄不变"""
    return .026 * sm((.088 - P[:, 2]) / .10) * np.exp(-(P[:, 0] / .10) ** 2) * (1 - sm((P[:, 1] - 1.45) / .08))
def face_(P):
    d = ahead(P); u = jaw(P); return skull(np.c_[P[:, 0], P[:, 1] - u, P[:, 2] - d]) + sum(b(P) for b in CHEEK_)
# 耳朵自己的坐标：x 往外，y 上，z 往脸那边。一片耳廓挖出耳窝，外面一圈卷边，再加耳垂和耳屏
HELIX_ = [[.008, .006, .030, .0060], [.010, .030, .027, .0075], [.010, .044, .004, .0085], [.008, .030, -.024, .0085], [.006, .002, -.034, .0080], [.005, -.024, -.024, .0075], [.005, -.038, -.004, .0080]]
ear = both(turned(join(cut(ell((0, 0, 0), (.022, .050, .042)), ell((.030, -.003, .006), (.020, .026, .021)), .008), sweep(HELIX_, 20), ell((.004, -.040, .008), (.012, .015, .016)), ell((.012, -.006, .028), (.009, .011, .007)), k=.006), (.192, 1.542, .000), nz(V((.90, 0, .43), (0, 1, 0), (-.43, 0, .90)))))
head_smooth = join(face_lit, ear, k=.008); head = join(face_, ear, k=.008)


# ———— 四肢：圆润，粗细只有一点变化
def limb(*pts): return sweep(pts, 26, k=.0)
def along(a, b, t, off=(0, 0, 0)): return A[a] * (1 - t) + A[b] * t + np.asarray(off, float)
arm = both(limb([*along('LeftArm', 'LeftForeArm', .015, (-.004, -.004, 0)), .0415], [*along('LeftArm', 'LeftForeArm', .13), .0435], [*along('LeftArm', 'LeftForeArm', .28), .0385], [*along('LeftArm', 'LeftForeArm', .5), .0325], [*L('ForeArm'), .032], [*along('LeftForeArm', 'LeftHand', .35), .036], [*along('LeftForeArm', 'LeftHand', .75), .033], [*along('LeftForeArm', 'LeftHand', 1.06), .029]))
# 左腿：膝盖上下各收一点，前面一块髌骨，小腿肚靠后，脚踝先细下去、进鞋口再粗回来。袜子、护膝、紧身裤都照它做
leg_l = join(sweep([[*along('LeftLeg', 'LeftShin', .10), .050], [*along('LeftLeg', 'LeftShin', .20), .0590], [*along('LeftLeg', 'LeftShin', .33, (0, 0, -.008)), .0670], [*along('LeftLeg', 'LeftShin', .47, (0, 0, -.008)), .0675], [*along('LeftLeg', 'LeftShin', .62), .0625], [*along('LeftLeg', 'LeftShin', .84), .0535], [*along('LeftLeg', 'LeftShin', .98, (0, 0, .003)), .0500], [*along('LeftShin', 'LeftFoot', .10, (0, 0, -.002)), .0490], [*along('LeftShin', 'LeftFoot', .25, (0, 0, -.009)), .0550], [*along('LeftShin', 'LeftFoot', .48, (0, 0, -.003)), .0475], [*along('LeftShin', 'LeftFoot', .66), .0415], [*along('LeftShin', 'LeftFoot', .92), .0430]], 36),
             ell(L('Shin') + V(0, .004, .031), (.034, .046, .023)), k=.030)
# 腰、胯、臀：和侧脸一样，照两张轮廓做。正面一条（半宽），侧面两条（后背到臀、肚子）。
# 腰最细在肚脐上面；胯往下慢慢放宽，最宽在大腿根外侧那个骨点，和裆差不多高，不能一出裤腰就顶出去；
# 侧面后腰往里收，臀从腰下面圆出来，最鼓的地方比裆高一点，底下收回大腿
#         高     半宽    后      前
PELVIS = [(.700, .1405, -.0810, .0400), (.730, .1455, -.0925, .0410), (.760, .1505, -.1085, .0420), (.790, .1545, -.1260, .0432), (.820, .1550, -.1395, .0446), (.850, .1518, -.1465, .0460), (.880, .1458, -.1475, .0470), (.910, .1385, -.1440, .0474),
          (.940, .1305, -.1382, .0466), (.970, .1222, -.1318, .0446), (1.000, .1142, -.1260, .0416), (1.030, .1070, -.1218, .0382), (1.060, .1010, -.1200, .0350), (1.095, .0965, -.1212, .0327), (1.130, .0965, -.1260, .0322), (1.170, .0920, -.1250, .0290)]
_pel = [PchipInterpolator(*np.array(PELVIS).T[[0, i]], extrapolate=True) for i in (1, 2, 3)]
def pelvis(g=0., lo=.700, hi=1.170):
    """身子这一截，往外长 g。横着切是个圆角的扁圆，前面平一点、后面圆一点"""
    def f(P, g=g):
        y = np.clip(P[:, 1], .700, 1.170); g = g(y) if callable(g) else g; w, b, a = (q(y) for q in _pel); c = b * .46 + a * .54; z = P[:, 2] - c; d = np.where(z > 0, a - c, c - b) + g; w = w + g; k = (np.abs(P[:, 0] / w) ** 2.15 + np.abs(z / d) ** 2.15) ** (1 / 2.15)
        return smax((k - 1) * np.minimum(w, d) * np.clip(np.sqrt(P[:, 0] ** 2 + z ** 2) / np.maximum(k * np.minimum(w, d), 1e-6), 1, 1.4), np.maximum(lo - P[:, 1], P[:, 1] - hi), .008)
    return f
leg = join(both(leg_l), pelvis(0, .765, .985), k=.030)
neck = sweep([[0, 1.300, -.052, .052], [0, 1.345, -.051, .048], [0, 1.395, -.049, .0435], [0, 1.445, -.047, .0425], [0, 1.500, -.046, .0440]], 16)
# 领口里露出来的那块胸口：比衣服小几毫米，前后的中心和衣服的 TZ 一样。宽不过 .075，免得跟着手臂走
bust_ = join(lathe((0, 0, -.048), (0, 1, 0), [(1.300, .058), (1.314, .068), (1.328, .067), (1.350, .054), (1.374, .034)], .95, .010), both(cone((.014, 1.342, -.050), (.038, 1.330, -.051), .030, .029)), k=.020)

# 右手：胖拳头握着拍柄。u 拍柄方向，w 从手腕到拍柄，v 指尖绕过去的那一侧
g = V(*old['grip']); u = nz(V(.013, .179, .984)); w = nz(g - (g @ u) * u); v = np.cross(u, w); v = v * np.sign(v[0])
HR, HL = A['RightHand'], A['LeftHand']; at = lambda s, a, b: HR + g + u * s + v * a + w * b
def finger(s, r, far=1.0):
    a = np.radians(np.linspace(188, -62 * far, 7)); return sweep([[*at(s, .031 * np.cos(t), .031 * np.sin(t) - .002), r * q] for t, q in zip(a, (1, 1.03, .97, 1.04, .98, .95, .87))], 20)
palm = turned(supe((0, 0, 0), (.0225, .049, .049), 2.4), at(-.002, -.032, -.030), [v, w, u])
fist = join(join(palm, cone(HR - w * .008, HR + w * .030 - v * .006, .030, .034), k=.02), join(finger(.040, .0160), finger(.0145, .0165), finger(-.0110, .0160), finger(-.0345, .0145, .9)), k=.006)
thumb = sweep([[*(HR + w * .026 + v * .016 + u * .010), .019], [*at(.034, .026, -.034), .0175], [*at(.058, .024, -.012), .0155], [*at(.070, .012, .006), .0135]], 16)
fist = join(fist, thumb, k=.008)
def digit(rows, n):
    """左手一根手指，三个点：指根、关节、指尖。关节鼓一点，两节中间细一点，指尖收圆"""
    a, b, c = np.asarray(rows, float); m, e = (a + b) / 2, (b + c) / 2; m[3] *= .95; b[3] *= 1.04; e[3] *= .96; c[3] *= .90; return sweep([a, m, b, e, c], n + 4)
hl = lambda *p: [[HL[0] + a, HL[1] + b, HL[2] + c, r] for a, b, c, r in p]
hand = join(join(turned(supe((0, 0, 0), (.021, .046, .044), 2.4), HL + V(.030, -.056, .030), nz(V((.945, .276, -.175), (.261, -.96, -.106), (-.197, .055, -.979)))), cone(HL + V(0, .008, 0), HL + V(.018, -.034, .018), .030, .033), k=.02),
            join(digit(hl((.040, -.074, .058, .0165), (.049, -.104, .092, .0155), (.032, -.111, .120, .013)), 14), digit(hl((.043, -.088, .036, .017), (.054, -.128, .058, .016), (.044, -.157, .070, .0135)), 14), digit(hl((.040, -.092, .010, .0165), (.050, -.132, .022, .0155), (.040, -.160, .031, .013)), 14), digit(hl((.034, -.088, -.012, .0155), (.041, -.120, -.012, .0145), (.033, -.142, -.006, .012)), 14)), k=.007)
hand = join(hand, digit(hl((.012, -.030, .040, .019), (.002, -.062, .084, .017), (.014, -.090, .118, .0135)), 14), k=.009)
hands = lambda P: np.where(P[:, 0] < 0, fist(P), hand(P))
skin_ = join(join(neck, bust_, k=.020), join(arm, hands, k=.012))


# ———— 衣服
TZ = -.048
def tube_(a, b, ra, rb): return cone(a, b, ra, rb)
S, E = L('Arm'), L('ForeArm'); ad = nz(E - S); S0 = S - ad * .022
torso = join(lathe((0, 0, TZ), (0, 1, 0), [(1.040, .092), (1.045, .116), (1.058, .125), (1.090, .122), (1.130, .121), (1.164, .123), (1.198, .122), (1.236, .116), (1.268, .110), (1.298, .100), (1.324, .085), (1.350, .066), (1.374, .053), (1.396, .046)], .82, .012), both(cone((.030, 1.346, -.050), S, .032, .043)), k=.034)
sleeve_out = keep(cone(S0, S0 + ad * .180, .043, .076), half(S0 + ad * .172, -ad), k=.014)
sleeve_in = cone(S0 + ad * .08, S0 + ad * .24, .028, .080)
shirt = join(torso, both(cut(sleeve_out, sleeve_in, .006)), k=.030); shirt = cut(shirt, both(sleeve_in), .005)
collar = keep(sweep([[0, 1.318, -.050, .062], [0, 1.345, -.050, .062], [0, 1.385, -.046, .0575], [0, 1.440, -.038, .0530]], 14), lambda P: P[:, 1] - 1.418 - .16 * (P[:, 2] + .04), k=.009)
# 裤腰卡在胯上（WAIST 是上沿），往上是露出来的腰。提到肋骨底下就成了连体裤
WAIST = .986
dip = lambda f: lambda P: f(P + np.c_[P[:, 0] * 0, .10 * (P[:, 2] - TZ), P[:, 0] * 0])   # 裤腰前面低、后面高，卡在胯骨上
def girdle(g, lo, hi, k=.003): return lambda P: smax(pelvis(g)(P), (lambda y: np.maximum(lo - y, y - hi))(P[:, 1] + .10 * (P[:, 2] - TZ)), k)   # 贴着腰胯的一圈，前面低后面高
waist = girdle(.0060, .900, .984, .006)
belly = pelvis(0, .900, 1.170)
waistband = girdle(.0135, .950, WAIST, .005)

# 灯笼裤：一瓣一瓣鼓出来，从腰里往外翻，底下收住
N_ = 9; lobes = []
for i in range(N_):
    a = i * 2 * np.pi / N_; o = V(np.sin(a), 0, np.cos(a) * .92)
    lobes.append(sweep([[*(o * .070 + V(0, .930, TZ)), .020], [*(o * .114 + V(0, .908, TZ)), .042], [*(o * .150 + V(0, .880, TZ)), .072], [*(o * .156 + V(0, .828, TZ)), .076], [*(o * .108 + V(0, .786, TZ)), .060]], 18, flat=(V(0, 1, 0), 1.0)))
bubble = join(join(*lobes, k=.010), ell((0, .875, TZ), (.150, .095, .140)), waist, k=.012)

pad = both(keep(lambda P: leg(P) - .0055, half(along('LeftLeg', 'LeftShin', .66), A['LeftShin'] - A['LeftLeg']), half(along('LeftShin', 'LeftFoot', .165), A['LeftShin'] - A['LeftFoot']), k=.007))

# 堆堆袜：几圈胖褶摞在一起，每圈歪一点
def donut(c, R, r, tilt, flat=1.15):
    n = nz(V(tilt[0], 1, tilt[1])); c = np.asarray(c, float)
    def f(P): q = P - c; h = q @ n; d = ln(q - h[:, None] * n); return np.sqrt((d - R) ** 2 + (h * flat) ** 2) - r
    return f
kn, an = L('Shin'), L('Foot'); sp = lambda y: kn + (an - kn) * ((kn[1] - y) / (kn[1] - an[1]))
sock = both(join(join(donut(sp(.382) + V(.003, 0, 0), .043, .030, (.10, .05)), donut(sp(.330) + V(.005, 0, .002), .046, .024, (-.13, -.04)), donut(sp(.277) + V(.005, 0, .004), .053, .035, (.08, .10)), k=.010), cone(sp(.37), sp(.20), .050, .056), k=.004))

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


# ———— 遮蔽：往外走一步两步，看有没有东西挡着。下巴底下、裤子底下、袜子的褶里自己就暗了
body_all = [big(head), neck, leg, belly, shoe(join(upper, sole_))]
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
    W = np.zeros((len(X), len(NAMES))); ax = np.c_[np.abs(X[:, 0]), X[:, 1:]]; t = (ax - S) @ ad; arm_ = sm((t + .045) / .12) * sm((ax[:, 0] - .070) / .05) * sm((.150 - ln(ax - S - t[:, None] * ad)) / .045)
    # 腋下往下，贴着身子的那一面归身子：跟着手臂走的话，手一放下腰侧就陷进去，露出里面的裤子
    side = ln(np.c_[ax[:, 0], (ax[:, 2] - TZ) / .81]) - np.interp(X[:, 1], [1.06, 1.10, 1.15, 1.19, 1.236, 1.268], [.128, .123, .128, .130, .121, .112]); arm_ = arm_ * (1 - sm((1.27 - X[:, 1]) / .07) * (1 - sm((side - .006) / .030))); cl = sm((ax[:, 0] - .045) / .07) * sm((X[:, 1] - 1.20) / .10) * (1 - arm_) * .7; every = np.ones(len(X), bool)
    for s in ('Left', 'Right'):
        q = (X[:, 0] > 0) == (s == 'Left'); twist(W, q, s + 'Arm', seg(X, s + 'Arm', s + 'ForeArm'), arm_); put(W, q, s + 'Shoulder', cl)
    # 上衣最多跟到脖子根，不跟着头转
    Y = X.copy(); Y[:, 1] = np.minimum(Y[:, 1], 1.36); spine(Y, W, every, 1 - arm_ - cl); return W
def w_collar(X): W = np.zeros((len(X), len(NAMES))); Y = X.copy(); Y[:, 1] = np.minimum(Y[:, 1], 1.418); spine(Y, W, np.ones(len(X), bool), 1.); return W
def w_bubble(X):
    W = np.zeros((len(X), len(NAMES))); every = np.ones(len(X), bool); down = sm((.975 - X[:, 1]) / .20) * .66; left = sm((X[:, 0] + .085) / .17)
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
    'sole': (shoe(sole_), *FEET, .0055, 5200), 'shank': (shoe(shank), *FEET, .0062, 700), 'upper': (shoe(upper), *FEET, .0050, 4200), 'tongue': (shoe(tongue), *FEET, .0042, 5200), 'patch': (shoe(patch), *FEET, .0040, 1100), 'heelcap': (shoe(heelcap), *FEET, .0044, 900),
    'skin': (skin_, (-.64, .70, -.21), (.64, 1.53, .30), .0056, 10500), 'head': (big(head), *HEADBOX((-.25, 1.42, -.22), (.25, 1.89, .24)), .0046, 6400),
}
def raw(piece): f, lo, hi, h, _ = piece; return nets(f, lo, hi, h * FINE)
def shapes(names, tag, pieces=None):
    """取表面（几个进程一起）→ 省三角形 → 点放回表面、算法线"""
    Q = pieces or PIECES
    with ProcessPoolExecutor(4) as pool: got = {k: f.result() for k, f in [(k, pool.submit(job, tag, k)) for k in names]}
    os.makedirs(f'{WORK}/{tag}', exist_ok=True); m = fewer({k: (v[0], v[2]) for k, v in got.items()}, {k: Q[k][4] for k in names}, f'{WORK}/{tag}'); out = {}
    for k in names: X, N, T = settle(Q[k][0], *m[k]); rough = (got[k][0], nz(even(got[k][2], got[k][1], 22 if k in ('zip', 'jersey', 'hooded', 'vest', 'tee', 'jacket') else 9 if pieces else 3)), got[k][2]); out[k] = (X, fitted(rough, X, T), T)   # 衣服的影子边要顺，手和鞋的棱留着
    return out
def job(tag, k):
    """在另一个进程里：形状是函数，传不过去，按名字找"""
    if tag == 'body': return raw(PIECES[k])
    import popwear
    if k not in popwear.PIECES: import popstreet   # 新的几款在另一个文件里，读进来就登记上了
    return raw(popwear.PIECES[k])


COLOURS = ['shirt', 'collar', 'shorts', 'stripe', 'pad', 'sock', 'upper', 'tongue', 'sole', 'tread', 'patch', 'ink', 'heel', 'hose']
NEAR = lambda P: np.min([f(P) for f in body_all], 0)
def evened(T, v, rounds=4):
    """遮蔽沿着表面抹匀：一个点一个点算出来的，单个点会冒黑点、边上会成锯齿"""
    n = len(v); e = np.r_[T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]; g = csr_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), (n, n)); g = g + g.T; g.data[:] = 1; d = np.maximum(np.asarray(g.sum(1)).ravel(), 1)
    for _ in range(rounds): v = .4 * v + .6 * (g @ v) / d
    return v
class Wear:
    """衣服、鞋全在一块网格里，每个点记着用调色板的第几格：画一次就够"""
    def __init__(s): s.p = []
    def add(s, colour, m, line=.9, inside=None, own=None):
        X, N, T, W = m; P = np.zeros((len(X), 4)); P[:, 1] = shade_(X, N); P[:, 1] = evened(T, P[:, 1]); in_ = inside(X, N) if inside else np.zeros(len(X)); P[:, 1] = np.where(in_ > .5, .02, P[:, 1])
        P[:, 2] = open_(own or NEAR, X, N) * (in_ < .5); P[:, 3] = COLOURS.index(colour) / 255; s.p.append((X, N, T, P, np.full(len(X), line) * (1 - .9 * in_), W))
    def draw(s, f, lines, w, width):
        for l in lines: X, N, T = stroke(f, l, width); P = np.zeros((len(X), 4)); P[:, 1] = .6; P[:, 3] = COLOURS.index('ink') / 255; s.p.append((X, N, T, P, np.zeros(len(X)), w(X)))
    def all(s):
        n = np.cumsum([0] + [len(p[0]) for p in s.p]); return tuple(np.concatenate([p[i] + n[k] if i == 2 else p[i] for k, p in enumerate(s.p)]) for i in range(6))
def blocks():
    """挡马尾的身体：头、肩膀、两条手臂。头要小一点，不然静止时就把马尾顶开了"""
    out = [['Head', *grow(HC).round(4).tolist(), 'Head', 0, 1.67, round(-.02 + BACK[2], 4), .19]]
    for s, x in (('Left', 1), ('Right', -1)):
        a, b, c = A[s + 'Arm'], A[s + 'ForeArm'], A[s + 'Hand']; out += [[s + 'Arm', *a.round(4).tolist(), s + 'ForeArm', *b.round(4).tolist(), .052], [s + 'ForeArm', *b.round(4).tolist(), s + 'Hand', *c.round(4).tolist(), .055], ['Chest', x * .10, 1.30, -.05, 'Neck1', x * .03, 1.35, -.05, .055]]
    return out


def pick(M, *names): return [k for k in M if k in names]
def write(path, parts, **more):
    """部件文件：骨头和身体一样，网页里和鞋子拼成一块"""
    os.makedirs(os.path.dirname(path), exist_ok=True); return pack(path, dict(pop=1, bones=BONES, moving=23, grip=old['grip'], colours=COLOURS, **more), parts, None if DRAFT else .34)
BONES = [dict(name=n, parent=old['bones'][i]['parent'] if i < len(old['bones']) else 0, at=A[n].round(5).tolist()) for i, n in enumerate(NAMES)]
ab = lambda X: np.c_[np.abs(X[:, 0]), X[:, 1:]]
def flesh(m, W, hid, near):
    """皮肤：衣服里面看不见的不要"""
    X, N, T = m; ok = ~hid[T].all(1); u_, k = np.unique(T[ok], return_inverse=True); X, N, W, T = X[u_], N[u_], W[u_], k.reshape(-1, 3)
    P = np.zeros((len(X), 4)); P[:, 1] = evened(T, shade_(X, N)); P[:, 2] = open_(near, X, N)
    for s in ('Left', 'Right'): P[:, 3] = np.maximum(P[:, 3], .7 * np.exp(-(ln(X - A[s + 'ForeArm'] - V(0, 0, -.03)) / .035) ** 2)); P[:, 3] = np.maximum(P[:, 3], .55 * sm((ln(X - A[s + 'Hand']) - .075) / .05) * (ln(X - A[s + 'Hand']) < .2))
    return X, N, T, P, np.full(len(X), .85), W


def body():
    t0 = time.time(); M = shapes(list(PIECES), 'body'); t1 = time.time(); wear = Wear(); got = lambda k, w: (*M[k], w(M[k][0]))
    X, N, T, W = got('sole', w_shoe); Q = (ab(X) - FO) @ FR.T; tread, mid = split(X, N, T, W, X[:, 1] - np.interp(Q[:, 2], [-.12, .02, .06, .11, .19, .26], [.014, .014, .014, .017, .043, .054])); wear.add('tread', tread); wear.add('sole', mid)
    solef = shoe(sole_); place = lambda q, x: (FO + np.asarray(q, float) @ FR) * V(x, 1, 1)
    wear.draw(solef, [[cast(solef, place((0, y, z), x), (place((e, 0, 0), x) - place((0, 0, 0), x)), .14) for y in (.012, .036, .062, .086)] for z in GROOVES for x in (1, -1) for e in (1, -1)], w_shoe, .0020)
    for k, c, l in (('shank', 'tread', .6), ('upper', 'upper', .9), ('tongue', 'tongue', .7), ('patch', 'patch', .6), ('heelcap', 'heel', .7)): wear.add(c, got(k, w_shoe), l)
    # 脖子和手臂。腿跟着裤子走，在 popwear.py 里。领口最低的是背心，照它来藏：别的上衣领口里也不会缺一截脖子
    X = M['skin'][0]; from popwear import tank; hid = (tank(X) < -.004) & (np.abs(X[:, 0]) < .13); near_ = lambda Q: np.minimum(NEAR(Q), skin_(Q)); up_ = ((ab(X) - S) @ ad < .095) & (np.abs(X[:, 0]) > .055) & (X[:, 1] < 1.40); skin = flesh(M['skin'], w_skin(X), hid | up_, near_)
    # 从袖口往上的手臂单独一块：长袖盖着的时候不画。小臂比袖子还粗的地方会从袖子里顶出来
    e_ = A['LeftForeArm']; h_ = A['LeftHand']; f_ = nz(h_ - e_); reach = lambda X: ((ab(X) - e_) @ f_ < ln(h_ - e_) * .80) & (np.abs(X[:, 0]) > .13)
    # 下巴落在脖子上的影子：一段匀的深浅，交界是一条顺的弧。按遮蔽算出来的一格一格，边上会歪
    X = skin[0]; m = (np.abs(X[:, 0]) < .085) & (X[:, 1] > 1.300); skin[3][m, 1] = np.clip(.16 - 6 * (X[m, 1] + .30 * np.clip(X[m, 2] + .058, 0, 1) - 1.434), 0, .9)
    # 肩膀单独一块：袖子盖着的时候不画，免得从衣服里顶出来
    T_ = M['skin'][2]; X_, N_s, _ = M['skin']; shoulders = flesh((X_, N_s, T_[(up_)[T_].all(1)]), w_skin(X_), tank(ab(X_)) < -.003, near_)
    q = reach(skin[0])[skin[2]].all(1)
    def some(p, T): k = np.unique(T); to = np.zeros(len(p[0]), int); to[k] = np.arange(len(k)); return (p[0][k], p[1][k], to[T], *(x[k] for x in p[3:]))
    arms, skin = some(skin, skin[2][q]), some(skin, skin[2][~q])
    X, _, T = M['head']; N = nz(grad(big(head_smooth), X, .002)); q = sm((.178 - np.abs(small(X)[:, 0])) / .02)[:, None] * .92; N = nz(N * (1 - q) + nz(grad(big(skull), X, .008)) * q); N[:, 1] = np.where(N[:, 1] < 0, N[:, 1] * .35, N[:, 1]); N = nz(N); P = np.zeros((len(X), 4)); o = small(X); P[:, 1] = .6; P[:, 2] = N[:, 2] > .02; P[:, 3] = np.maximum(.45 * np.exp(-((np.abs(o[:, 0]) - .205) / .03) ** 2) * (o[:, 1] < 1.61), .35 * np.exp(-ln((o - V(0, 1.567, .190)) / V(.018, .015, .030)) ** 2)); W = np.zeros((len(X), len(NAMES))); W[:, I['Head']] = 1
    hd = (X, N, T, P, np.full(len(X), .95), W); t2 = time.time()
    top_ = dict(skirt=dict(links=SK_L, ends=[skirt_at(k, SK_L).round(5).tolist() for k in range(SK_N)]), base=[O[n].round(5).tolist() for n in NAMES[:23]], blocks=blocks(), face=dict(eye=grow(V(.084, 1.604, .16)).round(4).tolist(), mouth=grow(V(0, 1.546, .18)).round(4).tolist(), centre=grow(HC).round(4).tolist(), span=.42 * HS))
    print('body', write(f'{OUT}/athlete.bin', dict(skin=skin, arms=arms, shoulders=shoulders, head=hd, wear=wear.all()), **top_), f'形状 {t1 - t0:.0f} 上色 {t2 - t1:.0f} 打包 {time.time() - t2:.0f} 秒')


if __name__ == '__main__': body()
