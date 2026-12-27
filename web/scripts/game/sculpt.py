"""小游戏的球员模型：用距离场（SDF）雕出来，再转成网格，带骨骼权重。不用任何现成模型。

    python web/scripts/game/sculpt.py            # 写 web/public/game/player.bin

坐标：y 朝上，人面朝 +z，右手在 −x；T 字姿势（胳膊平举，举过头和放下都只差 90°，蒙皮不容易塌）。
依赖：numpy scikit-image fast-simplification
"""
import json
import struct
import sys
from pathlib import Path

import fast_simplification
import numpy as np
from skimage.measure import marching_cubes

OUT = Path(__file__).resolve().parents[2] / "public" / "game" / "player.bin"

# ———— 骨架：名字、父骨、关节位置
BONES = [
    ("hips", None, (0, 0.95, 0)),
    ("spine", "hips", (0, 1.06, -0.005)),
    ("chest", "spine", (0, 1.2, -0.01)),
    ("neck", "chest", (0, 1.435, -0.02)),
    ("head", "neck", (0, 1.515, -0.005)),
]
for s, k in ((-1, "R"), (1, "L")):
    BONES += [
        (f"clav{k}", "chest", (0.03 * s, 1.385, -0.005)),
        (f"arm{k}", f"clav{k}", (0.168 * s, 1.385, -0.012)),
        (f"fore{k}", f"arm{k}", (0.44 * s, 1.385, -0.012)),
        (f"hand{k}", f"fore{k}", (0.682 * s, 1.385, -0.004)),
        (f"thigh{k}", "hips", (0.088 * s, 0.915, 0)),
        (f"shin{k}", f"thigh{k}", (0.096 * s, 0.505, 0.012)),
        (f"foot{k}", f"shin{k}", (0.1 * s, 0.085, -0.022)),
        (f"toe{k}", f"foot{k}", (0.104 * s, 0.028, 0.092)),
    ]
NAMES = [b[0] for b in BONES]
IDX = {n: i for i, n in enumerate(NAMES)}
J = {n: np.array(p, float) for n, _, p in BONES}

V = lambda *a: np.array(a, float)


# ———— 距离场的基本形状（P 是 N×3）
def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)


def smax(a, b, k):
    return -smin(-a, -b, k)


def union(k, *ds):
    d = ds[0]
    for e in ds[1:]:
        d = smin(d, e, k)
    return d


def sphere(P, c, r):
    return np.linalg.norm(P - c, axis=1) - r


def ell(P, c, r):
    q = P - np.asarray(c, float)
    r = np.asarray(r, float)
    k0 = np.linalg.norm(q / r, axis=1)
    k1 = np.linalg.norm(q / (r * r), axis=1)
    return np.where(k1 > 1e-9, k0 * (k0 - 1) / np.maximum(k1, 1e-9), -r.min())


def cone(P, a, b, ra, rb, squash=None):
    """两头粗细不同的胶囊。squash = (方向, 倍数)：沿这个方向压扁"""
    a, b = np.asarray(a, float), np.asarray(b, float)
    ab = b - a
    t = np.clip(((P - a) @ ab) / (ab @ ab), 0, 1)
    q = P - (a + t[:, None] * ab)
    if squash is not None:
        n, k = np.asarray(squash[0], float), squash[1]
        n = n / np.linalg.norm(n)
        q = q + np.outer(q @ n, n) * (1 / k - 1)
    return np.linalg.norm(q, axis=1) - (ra + (rb - ra) * t)


def tube(P, pts, rs, k=0.02, squash=None):
    """一串胶囊连成的肢体"""
    return union(k, *[cone(P, pts[i], pts[i + 1], rs[i], rs[i + 1], squash) for i in range(len(pts) - 1)])


def plane(P, p, n):
    n = np.asarray(n, float)
    return (P - np.asarray(p, float)) @ (n / np.linalg.norm(n))


def mirror(P):
    """两边一样的部分只写一边（x > 0 那边）"""
    Q = P.copy()
    Q[:, 0] = np.abs(Q[:, 0])
    return Q


# ———— 身体各块
HEAD = V(0, 1.632, 0.006)


def f_head(P):
    Q = mirror(P)
    skull = ell(P, HEAD + V(0, 0.022, -0.012), (0.101, 0.112, 0.116))
    jaw = ell(P, HEAD + V(0, -0.045, 0.022), (0.078, 0.082, 0.088))
    chin = ell(P, HEAD + V(0, -0.104, 0.062), (0.03, 0.022, 0.026))
    cheek = ell(Q, HEAD + V(0.043, -0.03, 0.062), (0.036, 0.034, 0.032))
    face = union(0.045, skull, jaw)
    face = smin(face, cheek, 0.03)
    face = smin(face, chin, 0.035)
    # 眼窝轻轻压进去、鼻子小小一颗、耳朵
    socket = ell(Q, HEAD + V(0.036, 0.006, 0.122), (0.026, 0.018, 0.02))
    face = smax(face, -socket, 0.022)
    nose = union(0.012, cone(P, HEAD + V(0, 0.008, 0.099), HEAD + V(0, -0.026, 0.113), 0.006, 0.0115), ell(Q, HEAD + V(0.0085, -0.031, 0.104), (0.008, 0.007, 0.009)))
    face = smin(face, nose, 0.012)
    ear = ell(Q, HEAD + V(0.101, -0.008, -0.01), (0.013, 0.032, 0.021))
    ear = smax(ear, -ell(Q, HEAD + V(0.115, -0.006, -0.002), (0.012, 0.02, 0.012)), 0.006)
    face = smin(face, ear, 0.01)
    neck = tube(P, [V(0, 1.4, -0.026), V(0, 1.475, -0.018), V(0, 1.56, -0.008)], [0.062, 0.05, 0.05], 0.02)
    trap = tube(Q, [V(0, 1.44, -0.035), V(0.12, 1.4, -0.02)], [0.05, 0.03], 0.03)
    return union(0.025, face, neck, trap)


def f_arm(P):
    """一条胳膊（x > 0），不带手"""
    y = 1.385
    d = tube(P, [V(0.15, y, -0.012), V(0.24, y + 0.004, -0.012), V(0.34, y - 0.002, -0.014), V(0.44, y, -0.014)], [0.05, 0.0445, 0.041, 0.0355], 0.04)
    bicep = ell(P, (0.3, y + 0.004, 0.004), (0.095, 0.034, 0.031))
    fore = tube(P, [V(0.43, y, -0.012), V(0.5, y + 0.002, -0.008), V(0.6, y, -0.004), V(0.69, y, -0.002)], [0.0355, 0.0395, 0.0318, 0.0255], 0.045)
    elbow = sphere(P, V(0.438, y - 0.004, -0.026), 0.024)
    return union(0.045, d, bicep, fore, elbow)


def arc(center, axis, up, radius, a0, a1, n):
    """绕着握把的一段弧"""
    axis = axis / np.linalg.norm(axis)
    u = up - axis * (up @ axis)
    u /= np.linalg.norm(u)
    w = np.cross(axis, u)
    return [center + radius * (np.cos(t) * u + np.sin(t) * w) for t in np.linspace(a0, a1, n)]


# 握把在手里的位置和方向（右手，手在 −x 那头；这里先按 x > 0 写再镜像）
GRIP_C = V(0.765, 1.379, 0.03)
GRIP_AXIS = V(0.62, 0.77, 0.14) / np.linalg.norm(V(0.62, 0.77, 0.14))


def f_grip_hand(P):
    y = 1.385
    palm = cone(P, V(0.705, y, -0.003), V(0.77, y - 0.004, -0.004), 0.027, 0.033, (V(0, 0, 1), 0.56))
    heel = ell(P, (0.722, y - 0.018, 0.01), (0.03, 0.02, 0.018))
    d = smin(palm, heel, 0.015)
    out = V(1, 0, 0)
    # 四根手指：从指根绕过握把
    for i, (s, r, a1) in enumerate([(0.026, 0.0092, 3.75), (0.006, 0.0096, 3.95), (-0.0145, 0.0092, 3.95), (-0.034, 0.0082, 3.75)]):
        c = GRIP_C + GRIP_AXIS * s
        pts = arc(c, GRIP_AXIS, V(0, 0, -1), 0.0235, 0.15, a1, 6)
        root = V(0.752 + 0.003 * i, c[1] - 0.003, -0.004)
        f = tube(P, [root] + pts, [0.0115, r * 1.05, r * 1.03, r, r, r * 0.95, r * 0.88], 0.004)
        d = smin(d, f, 0.0045)
    # 拇指搭在另一侧，顺着握把往上
    thumb = tube(P, [V(0.715, y + 0.018, 0.004), V(0.742, y + 0.034, 0.024), V(0.768, y + 0.04, 0.048), V(0.79, y + 0.047, 0.052)], [0.0145, 0.0125, 0.0108, 0.0092], 0.006)
    d = smin(d, thumb, 0.008)
    return d


def f_open_hand(P):
    """不持拍的手：放松、手指微弯、食指稍伸（抬手找球）"""
    y = 1.385
    palm = cone(P, V(0.703, y, -0.002), V(0.765, y, -0.002), 0.026, 0.036, (V(0, 0, 1), 0.5))
    d = palm
    for (yy, length, bend, r) in [(0.027, 0.078, 0.25, 0.0088), (0.0085, 0.082, 0.5, 0.0092), (-0.0105, 0.075, 0.62, 0.0088), (-0.028, 0.06, 0.7, 0.0078)]:
        p = V(0.778, y + yy, -0.002)
        pts, a = [p], 0.08 + bend * 0.35
        for k in range(3):
            step = length * (0.45, 0.31, 0.24)[k]
            pts.append(pts[-1] + step * V(np.cos(a), yy * 0.9, np.sin(a)))
            a += bend * 0.75
        d = smin(d, tube(P, pts, [r * 1.12, r, r * 0.93, r * 0.8], 0.004), 0.006)
    thumb = tube(P, [V(0.712, y + 0.014, 0.004), V(0.742, y + 0.042, 0.018), V(0.77, y + 0.056, 0.03), V(0.794, y + 0.06, 0.035)], [0.0145, 0.0122, 0.0105, 0.0085], 0.006)
    return smin(d, thumb, 0.009)


def f_leg(P):
    """一条腿（x > 0）"""
    h, k, a = J["thighL"], J["shinL"], J["footL"]
    thigh = tube(P, [h + V(0.004, -0.02, 0), h + V(0.01, -0.17, 0.006), k + V(0, 0.07, 0.004), k], [0.082, 0.073, 0.054, 0.0475], 0.05)
    knee = ell(P, k + V(0, 0.006, 0.02), (0.032, 0.05, 0.032))
    shin = tube(P, [k, k + V(0.002, -0.11, -0.014), k + V(0.002, -0.25, -0.02), a + V(0, 0.02, 0)], [0.0455, 0.0465, 0.0375, 0.031], 0.05)
    calf = ell(P, k + V(0.004, -0.12, -0.036), (0.035, 0.095, 0.03))
    return union(0.05, thigh, knee, shin, calf)


def torso(P, grow=0.0):
    Q = mirror(P)
    chest = ell(P, (0, 1.29, -0.004), (0.156 + grow, 0.165 + grow, 0.102 + grow))
    waist = ell(P, (0, 1.1, 0.002), (0.12 + grow, 0.15, 0.086 + grow))
    pelvis = ell(P, (0, 0.945, -0.006), (0.142 + grow, 0.11, 0.1 + grow))
    shoulder = ell(Q, (0.143, 1.373, -0.012), (0.066 + grow, 0.056 + grow, 0.06 + grow))
    d = union(0.07, chest, waist, pelvis)
    return smin(d, shoulder, 0.06)


HEM = 0.862


def f_shirt(P):
    Q = mirror(P)
    d = torso(P, 0.01)
    # 从胸口直筒垂到胯，下摆略放开
    drape = cone(P, (0, 1.24, 0.0), (0, 0.82, 0.0), 0.143, 0.182, (V(0, 0, 1), 0.76))
    d = smin(d, drape, 0.04)
    sleeve = tube(Q, [V(0.14, 1.38, -0.012), V(0.235, 1.38, -0.012), V(0.335, 1.378, -0.013)], [0.062, 0.0625, 0.066], 0.04)
    d = smin(d, sleeve, 0.035)
    # 褶子：腰侧和袖口很浅的几道，近看有布的感觉
    fold = 0.0022 * np.sin(38 * P[:, 1] + 9 * P[:, 0] + 3.2 * np.sin(14 * P[:, 0])) * np.clip((1.22 - P[:, 1]) / 0.2, 0, 1)
    fold += 0.0016 * np.sin(70 * Q[:, 0] + 16 * P[:, 2]) * np.clip((Q[:, 0] - 0.18) / 0.06, 0, 1)
    d = d + fold
    d = smax(d, plane(P, (0, HEM, 0), (0, -1, 0)), 0.012)
    d = smax(d, plane(Q, (0.318, 1.385, 0), (1, 0.06, 0)), 0.01)
    # 领口
    collar = cone(P, (0, 1.52, 0.03), (0, 1.425, -0.012), 0.078, 0.06)
    d = smax(d, -collar, 0.012)
    return d


def f_trim(P):
    """领口、袖口、下摆的撞色边"""
    Q = mirror(P)
    c = V(0, 1.434, -0.008)
    n = V(0, 0.86, -0.24) / np.linalg.norm(V(0, 0.86, -0.24))
    q = P - c
    h = q @ n
    rad = np.linalg.norm(q - np.outer(h, n), axis=1)
    ring = np.hypot(rad - 0.068, h * 0.8) - 0.0095
    q = Q - V(0.316, 1.384, -0.0125)
    cuff = np.hypot(np.hypot(q[:, 1] + 0.005, q[:, 2]) - 0.0648, q[:, 0] * 0.42) - 0.0058
    return np.minimum(ring, cuff)


def f_shorts(P):
    Q = mirror(P)
    pelvis = union(0.05, ell(P, (0, 0.945, -0.004), (0.146, 0.1, 0.104)), ell(Q, (0.075, 0.9, -0.03), (0.076, 0.09, 0.084)))
    leg = tube(Q, [V(0.088, 0.9, 0.0), V(0.1, 0.76, 0.004), V(0.112, 0.615, 0.008)], [0.088, 0.094, 0.102], 0.05)
    # 两条裤腿分开，中间留缝
    d = smin(pelvis, leg, 0.045)
    gap = cone(P, (0, 0.58, 0.0), (0, 0.80, 0.0), 0.022, 0.002, (V(1, 0, 0), 1))
    d = smax(d, -gap, 0.02)
    d = d + 0.002 * np.sin(44 * Q[:, 0] + 20 * P[:, 1]) * np.clip((0.86 - P[:, 1]) / 0.12, 0, 1)
    d = smax(d, plane(Q, (0.11, 0.632, 0), (-0.1, -1, 0)), 0.008)
    d = smax(d, plane(P, (0, 1.02, 0), (0, 1, 0)), 0.01)
    # 衣服盖住的部分收在衣服里面，不会从衣摆边上露出来
    inside = smax(union(0.05, torso(P, 0.0), cone(P, (0, 1.24, 0.0), (0, 0.8, 0.0), 0.13, 0.17, (V(0, 0, 1), 0.74))), plane(P, (0, HEM - 0.004, 0), (0, -1, 0)), 0.004)
    return np.where(P[:, 1] > HEM - 0.004, np.maximum(d, inside), d)


def f_sock(P):
    a = J["footL"]
    d = tube(P, [a + V(0, 0.115, -0.002), a + V(0, 0.05, 0), a + V(0, -0.02, 0.01)], [0.0425, 0.039, 0.042], 0.02)
    top = a[1] + 0.112
    rib = 0.0012 * np.sin(240 * P[:, 1])
    return smax(d + rib, plane(P, (0, top, 0), (0, 1, 0)), 0.008)


def f_shoe(P):
    x = 0.104
    toe = ell(P, (x + 0.004, 0.04, 0.115), (0.047, 0.036, 0.072))
    mid = ell(P, (x, 0.052, 0.035), (0.042, 0.044, 0.085))
    heel = ell(P, (x - 0.001, 0.056, -0.05), (0.04, 0.05, 0.045))
    d = union(0.04, toe, mid, heel)
    collar = tube(P, [V(x - 0.002, 0.07, -0.028), V(x - 0.003, 0.108, -0.03)], [0.044, 0.046], 0.02)
    d = smin(d, collar, 0.02)
    d = smax(d, -cone(P, (x - 0.003, 0.17, -0.03), (x - 0.003, 0.1, -0.026), 0.046, 0.034), 0.008)
    tongue = ell(P, (x, 0.098, 0.024), (0.024, 0.03, 0.022))
    d = smin(d, tongue, 0.014)
    # 鞋带：横着四道
    lace = np.min([np.hypot(np.hypot(P[:, 1] - (0.094 - 0.011 * i), P[:, 2] - (0.044 + 0.018 * i)) - 0.0, 0) - 0.0052 for i in range(4)], axis=0)
    lace = np.maximum(lace, np.abs(P[:, 0] - x) - 0.022)
    d = smin(d, lace, 0.004)
    return smax(d, plane(P, (0, 0.02, 0), (0, -1, 0)), 0.006)


def f_sole(P):
    x = 0.104
    q = P - V(x, 0.0, 0.03)
    # 鞋底轮廓：前掌宽、后跟窄
    w = 0.0465 + 0.0075 * np.sin(np.clip((q[:, 2] + 0.02) / 0.16, 0, 1) * np.pi)
    L = 0.122
    outline = (np.sqrt((q[:, 0] / w) ** 2 + (q[:, 2] / L) ** 2 * 1.0) - 1) * 0.045
    e = np.abs(q[:, 2] / L)
    outline = np.maximum(outline, (np.power(np.abs(q[:, 0] / w) ** 3 + e ** 3, 1 / 3) - 1) * 0.046) * 0.5 + 0.5 * (np.power(np.abs(q[:, 0] / w) ** 3 + e ** 3, 1 / 3) - 1) * 0.046
    lift = 0.012 * np.clip((q[:, 2] - 0.06) / 0.06, 0, 1) ** 2
    slab = np.abs(P[:, 1] - 0.0155 - lift) - 0.0145
    return smax(outline, slab, 0.008)


# ———— 发型（六种），都跟着头骨走
def scalp(P, grow=0.0):
    return ell(P, HEAD + V(0, 0.03, -0.018), (0.111 + grow, 0.114 + grow, 0.122 + grow))


def cut_face(P, d, brow=0.055, side=-0.03, k=0.014):
    """把脸的部分露出来：前额发际线、鬓角"""
    Q = mirror(P)
    face = ell(P, HEAD + V(0, brow - 0.105, 0.128), (0.092, 0.105, 0.09))
    d = smax(d, -face, k)
    low = plane(P, HEAD + V(0, side, 0.0), (0, -1, 0.35))
    return smax(d, low, k)


def strands(P, amp=0.003, freq=62):
    a = np.arctan2(P[:, 0] - HEAD[0], P[:, 2] - HEAD[2] + 0.02)
    return amp * np.sin(a * freq / 4 + 6 * (P[:, 1] - HEAD[1]) * 4)


def h_short(P):
    d = scalp(P, 0.012)
    top = ell(P, HEAD + V(0.012, 0.115, 0.035), (0.088, 0.038, 0.085))
    fringe = tube(P, [HEAD + V(-0.062, 0.098, 0.082), HEAD + V(0.0, 0.112, 0.108), HEAD + V(0.066, 0.094, 0.086)], [0.024, 0.029, 0.021], 0.02)
    d = union(0.035, d, top, fringe)
    d = cut_face(P, d + strands(P), 0.052, -0.048)
    return d


def h_crop(P):
    d = cut_face(P, scalp(P, 0.004) + strands(P, 0.0012, 120), 0.062, -0.03, 0.01)
    return d


def h_curly(P):
    d = scalp(P, 0.018)
    rng = np.random.RandomState(4)
    for _ in range(70):
        v = rng.normal(size=3)
        v /= np.linalg.norm(v)
        if v[1] < -0.35:
            continue
        c = HEAD + V(0, 0.03, -0.018) + v * V(0.12, 0.125, 0.128)
        d = smin(d, sphere(P, c, 0.026 + 0.008 * rng.rand()), 0.012)
    return cut_face(P, d, 0.045, -0.05, 0.012)


def sleek(P):
    d = scalp(P, 0.007) + strands(P, 0.0018, 90)
    return cut_face(P, d, 0.066, -0.055, 0.012)


def h_bun(P):
    bun = ell(P, HEAD + V(0, 0.118, -0.085), (0.052, 0.046, 0.05))
    swirl = 0.0025 * np.sin(6 * np.arctan2(P[:, 0], P[:, 2] - HEAD[2] + 0.085) + 90 * (P[:, 1] - HEAD[1]))
    fringe = tube(P, [HEAD + V(-0.07, 0.07, 0.088), HEAD + V(-0.02, 0.098, 0.112), HEAD + V(0.05, 0.086, 0.104), HEAD + V(0.084, 0.05, 0.074)], [0.012, 0.016, 0.015, 0.01], 0.012)
    return union(0.014, sleek(P), bun + swirl, fringe)


def h_tail(P):
    pts = [HEAD + V(0, 0.075, -0.115), HEAD + V(0, 0.082, -0.165), HEAD + V(0, 0.02, -0.2), HEAD + V(0, -0.07, -0.2), HEAD + V(0, -0.14, -0.178)]
    tail = tube(P, pts, [0.018, 0.03, 0.036, 0.03, 0.008], 0.03)
    tail += 0.0022 * np.sin(60 * P[:, 0] + 12 * P[:, 1])
    return union(0.014, sleek(P), tail)


def h_band(P):
    pts = [HEAD + V(0, 0.1, -0.105), HEAD + V(0, 0.115, -0.155), HEAD + V(0, 0.05, -0.195), HEAD + V(0, -0.02, -0.19)]
    return union(0.014, h_short(P), tube(P, pts, [0.016, 0.026, 0.028, 0.01], 0.02))


def f_band(P):
    q = P - (HEAD + V(0, 0.062, -0.012))
    n = V(0, 1, -0.16) / np.linalg.norm(V(0, 1, -0.16))
    h = q @ n
    e = np.linalg.norm((q - np.outer(h, n)) / V(0.124, 1, 0.134), axis=1)
    return smax((e - 1) * 0.12 - 0.005, np.abs(h) - 0.0135, 0.006)


# ———— 转网格
def mesh(f, lo, hi, h, faces, smooth=0):
    lo, hi = np.asarray(lo, float), np.asarray(hi, float)
    n = np.ceil((hi - lo) / h).astype(int) + 1
    ax = [lo[i] + h * np.arange(n[i]) for i in range(3)]
    X, Y, Z = np.meshgrid(*ax, indexing="ij")
    P = np.stack([X.ravel(), Y.ravel(), Z.ravel()], 1)
    D = np.concatenate([f(P[i:i + 400000]) for i in range(0, len(P), 400000)]).reshape(n)
    v, t, _, _ = marching_cubes(D, 0, spacing=(h, h, h))
    v = v + lo
    if len(t) > faces:
        v, t = fast_simplification.simplify(v.astype(np.float32), t.astype(np.int32), target_count=faces)
    v = v.astype(float)
    # 减面后贴回真正的表面，法线直接取距离场的梯度
    for _ in range(3):
        g = grad(f, v)
        v = v - g * f(v)[:, None] * 0.9
    g = grad(f, v)
    # marching_cubes 的朝向：让三角形法线和梯度一致
    fn = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]])
    flip = np.einsum("ij,ij->i", fn, g[t].mean(1)) < 0
    t = t.copy()
    t[flip] = t[flip][:, ::-1]
    return v, g, t


def grad(f, v, e=0.0012):
    g = np.zeros_like(v)
    for i in range(3):
        d = np.zeros(3)
        d[i] = e
        g[:, i] = f(v + d) - f(v - d)
    return g / np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-9)


def ss(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


# ———— 权重（按骨架解析地写，比按距离猜的干净）
def blank(v):
    return np.zeros((len(v), len(NAMES)))


def w_trunk(v):
    """躯干：髋 → 腰 → 胸，两边肩膀混进锁骨和大臂"""
    w = blank(v)
    y = v[:, 1]
    a = ss(y, 0.96, 1.08)
    b = ss(y, 1.1, 1.24)
    w[:, IDX["hips"]] = 1 - a
    w[:, IDX["spine"]] = a * (1 - b)
    w[:, IDX["chest"]] = a * b
    # 衣摆跟着大腿抬一点，弓步时裤子不会从衣服里戳出来
    hem = 0.72 * ss(-y, -0.97, -0.84)
    side = ss(v[:, 0], -0.05, 0.05)
    w *= (1 - hem)[:, None]
    w[:, IDX["thighL"]] += hem * side
    w[:, IDX["thighR"]] += hem * (1 - side)
    for s, k in ((-1, "R"), (1, "L")):
        x = v[:, 0] * s
        up = ss(y, 1.2, 1.36)
        arm = ss(x + 0.05 * (y - 1.385), 0.135, 0.225) * ss(y, 1.24, 1.33)
        cl = ss(x, 0.05, 0.14) * up * (1 - arm)
        for n, q in ((f"arm{k}", arm), (f"clav{k}", cl * 0.8)):
            w *= (1 - q)[:, None]
            w[:, IDX[n]] += q
    return w


def w_head(v):
    w = blank(v)
    y = v[:, 1] + 0.35 * np.clip(v[:, 2], 0, 0.1)
    a = ss(y, 1.4, 1.47)
    b = ss(y, 1.485, 1.555)
    w[:, IDX["chest"]] = 1 - a
    w[:, IDX["neck"]] = a * (1 - b)
    w[:, IDX["head"]] = a * b
    for s, k in ((-1, "R"), (1, "L")):
        q = ss(v[:, 0] * s, 0.06, 0.13) * (1 - a)
        w *= (1 - q)[:, None]
        w[:, IDX[f"clav{k}"]] += q
    return w


def w_arm(k):
    s = -1 if k == "R" else 1

    def g(v):
        w = blank(v)
        x = v[:, 0] * s
        a = ss(x, 0.13, 0.2)
        b = ss(x, 0.402, 0.478)
        c = ss(x, 0.655, 0.705)
        w[:, IDX[f"clav{k}"]] = 1 - a
        w[:, IDX[f"arm{k}"]] = a * (1 - b)
        w[:, IDX[f"fore{k}"]] = a * b * (1 - c)
        w[:, IDX[f"hand{k}"]] = a * b * c
        return w

    return g


def w_leg(k):
    def g(v):
        w = blank(v)
        y = v[:, 1]
        a = ss(-y, -0.965, -0.8)
        b = ss(-y, -0.56, -0.455)
        c = ss(-y, -0.125, -0.07)
        w[:, IDX["hips"]] = 1 - a
        w[:, IDX[f"thigh{k}"]] = a * (1 - b)
        w[:, IDX[f"shin{k}"]] = a * b * (1 - c)
        w[:, IDX[f"foot{k}"]] = a * b * c
        return w

    return g


def w_shorts(v):
    w = blank(v)
    a = ss(-v[:, 1], -0.965, -0.8)
    side = ss(v[:, 0], -0.035, 0.035)
    w[:, IDX["hips"]] = 1 - a
    w[:, IDX["thighL"]] = a * side
    w[:, IDX["thighR"]] = a * (1 - side)
    return w


def w_foot(k):
    def g(v):
        w = blank(v)
        t = ss(v[:, 2], 0.06, 0.115)
        w[:, IDX[f"foot{k}"]] = 1 - t
        w[:, IDX[f"toe{k}"]] = t
        return w

    return g


def w_one(name):
    def g(v):
        w = blank(v)
        w[:, IDX[name]] = 1
        return w

    return g


def flip(m):
    v, n, t = m
    return v * V(-1, 1, 1), n * V(-1, 1, 1), t[:, ::-1]


def everything(P):
    """整个人的距离场，用来算环境光遮蔽"""
    Q = mirror(P)
    return np.min([f_head(P), f_arm(Q), f_leg(Q), f_shirt(P), f_shorts(P), f_shoe(Q)], axis=0)


def occlusion(v, n, scene):
    ao = np.zeros(len(v))
    total = 0
    for h, k in ((0.01, 1.0), (0.025, 0.8), (0.05, 0.6), (0.09, 0.4)):
        d = scene(v + n * h)
        ao += k * np.clip(1 - d / h, 0, 1)
        total += k
    return 1 - ao / total


def f_fan_skin(P):
    Q = mirror(P)
    head = ell(P, (0, 0.72, 0.03), (0.1, 0.125, 0.115))
    arm = tube(Q, [V(0.21, 0.36, 0.1), V(0.13, 0.24, 0.3)], [0.045, 0.036], 0.02)
    hand = sphere(Q, V(0.1, 0.235, 0.33), 0.045)
    return union(0.02, head, cone(P, (0, 0.55, 0), (0, 0.64, 0.01), 0.055, 0.05), arm, hand)


def f_fan_shirt(P):
    Q = mirror(P)
    body = union(0.08, ell(P, (0, 0.38, -0.01), (0.2, 0.22, 0.14)), ell(P, (0, 0.14, 0), (0.19, 0.17, 0.15)))
    return smin(body, tube(Q, [V(0.17, 0.5, -0.01), V(0.235, 0.36, 0.07)], [0.07, 0.066], 0.03), 0.05)


def f_fan_legs(P):
    Q = mirror(P)
    return tube(Q, [V(0.09, 0.06, 0.02), V(0.11, 0.07, 0.42), V(0.11, -0.36, 0.44)], [0.092, 0.075, 0.055], 0.03)


def f_fan_hair(P):
    d = ell(P, (0, 0.755, 0.005), (0.118, 0.12, 0.13))
    d = smax(d, -ell(P, (0, 0.69, 0.14), (0.1, 0.11, 0.09)), 0.02)
    return smax(d, plane(P, (0, 0.68, 0), (0, -1, 0.3)), 0.02)


def crowd():
    """看台上的人：遮蔽那一格改记“这块是什么”：0 = 裤子、1/3 = 衣服、2/3 = 皮肤、1 = 头发"""
    out = []
    lo, hi = (-0.32, -0.42, -0.2), (0.32, 0.92, 0.52)
    for kind, f, faces in ((0, f_fan_legs, 70), (1, f_fan_shirt, 90), (2, f_fan_skin, 130), (3, f_fan_hair, 70)):
        v, n, t = mesh(f, lo, hi, 0.016, faces)
        out.append(("fan", v, n, t, w_one("hips")(v), np.full(len(v), kind / 3)))
    return out


def main():
    parts = []

    def add(name, m, weights, scene=everything, fade=1.0):
        v, n, t = m
        ao = 1 - (1 - occlusion(v, n, scene)) * fade
        w = weights(v)
        parts.append((name, v, n, t, w, ao))
        print(f"{name:10s} {len(v):6d} 点 {len(t):6d} 面  遮蔽 {ao.mean():.2f}")

    add("head", mesh(f_head, (-0.18, 1.36, -0.16), (0.18, 1.79, 0.17), 0.0036, 5200), w_head)
    arm = mesh(lambda P: smax(f_arm(P), plane(P, (0.2, 0, 0), (-1, 0, 0)), 0.004), (0.19, 1.3, -0.08), (0.74, 1.46, 0.07), 0.0042, 1500)
    add("skin", arm, w_arm("L"))
    add("skin", flip(arm), w_arm("R"))
    grip = mesh(lambda P: union(0.016, f_grip_hand(P), cone(P, V(0.655, 1.385, -0.003), V(0.71, 1.385, -0.002), 0.027, 0.0262)), (0.64, 1.31, -0.05), (0.84, 1.47, 0.1), 0.0019, 4200)
    own = lambda P: f_grip_hand(P)
    add("skin", flip(grip), w_arm("R"), lambda P: f_grip_hand(mirror(P)))
    hand = mesh(lambda P: union(0.016, f_open_hand(P), cone(P, V(0.655, 1.385, -0.003), V(0.71, 1.385, -0.002), 0.027, 0.0262)), (0.64, 1.31, -0.05), (0.88, 1.47, 0.1), 0.0021, 3000)
    add("skin", hand, w_arm("L"), f_open_hand)
    leg = mesh(lambda P: smax(f_leg(P), plane(P, (0, 0.71, 0), (0, 1, 0)), 0.004), (0.0, 0.08, -0.12), (0.22, 0.72, 0.12), 0.0055, 1500)
    add("skin", leg, w_leg("L"))
    add("skin", flip(leg), w_leg("R"))
    add("shirt", mesh(f_shirt, (-0.35, 0.84, -0.17), (0.35, 1.5, 0.16), 0.0052, 6200), w_trunk)
    add("trim", mesh(f_trim, (-0.34, 1.3, -0.11), (0.34, 1.5, 0.11), 0.0028, 1800), w_trunk, fade=0.35)
    add("shorts", mesh(f_shorts, (-0.24, 0.6, -0.15), (0.24, 1.04, 0.15), 0.0052, 3600), w_shorts)
    sock = mesh(f_sock, (0.04, 0.04, -0.09), (0.16, 0.215, 0.06), 0.0036, 700)
    add("sock", sock, w_leg("L"))
    add("sock", flip(sock), w_leg("R"))
    shoe = mesh(f_shoe, (0.03, 0.005, -0.13), (0.18, 0.14, 0.21), 0.003, 2400)
    add("shoe", shoe, w_foot("L"))
    add("shoe", flip(shoe), w_foot("R"))
    sole = mesh(f_sole, (0.03, -0.01, -0.12), (0.18, 0.055, 0.18), 0.003, 900)
    add("sole", sole, w_foot("L"), fade=0.4)
    add("sole", flip(sole), w_foot("R"), fade=0.4)
    for name, f in (("short", h_short), ("crop", h_crop), ("curly", h_curly), ("bun", h_bun), ("tail", h_tail), ("band", h_band)):
        add(f"hair-{name}", mesh(f, (-0.18, 1.44, -0.26), (0.18, 1.85, 0.17), 0.0034, 2600), w_one("head"), lambda P, f=f: np.minimum(f(P), f_head(P)))
    add("headband", mesh(f_band, (-0.16, 1.62, -0.18), (0.16, 1.76, 0.17), 0.0026, 800), w_one("head"), fade=0.4)
    parts.extend(crowd())
    write(parts)


def write(parts):
    """自己的二进制格式：头是 JSON，后面是压成整数的顶点（每点 20 字节：位置和遮蔽 8、法线 4、骨 4、权重 4）和索引"""
    lo = V(-1, -0.02, -0.3)
    size = 2.0
    head = {"bones": [{"name": n, "parent": IDX[p] if p else -1, "at": [round(float(x), 4) for x in c]} for n, p, c in BONES],
            "lo": lo.tolist(), "size": size, "grip": {"at": (GRIP_C * V(-1, 1, 1)).tolist(), "axis": (GRIP_AXIS * V(-1, 1, 1)).round(5).tolist()}, "parts": []}
    blob = b""
    groups = {}
    for p in parts:
        groups.setdefault(p[0], []).append(p[1:])
    for name, items in groups.items():
        base, V_, N_, T_, W_, A_ = 0, [], [], [], [], []
        for v, n, t, w, ao in items:
            V_.append(v); N_.append(n); T_.append(t + base); W_.append(w); A_.append(ao)
            base += len(v)
        v, n, t, w, ao = map(np.concatenate, (V_, N_, T_, W_, A_))
        order = np.argsort(-w, 1)[:, :4]
        ww = np.take_along_axis(w, order, 1)
        ww = ww / ww.sum(1, keepdims=True)
        wi = np.round(ww * 255).astype(int)
        wi[:, 0] += 255 - wi.sum(1)
        pos = np.zeros((len(v), 4), "<u2")
        pos[:, :3] = np.clip(np.round((v - lo) / size * 65535), 0, 65535)
        pos[:, 3] = np.round(np.clip(ao, 0, 1) * 65535)
        nor = np.zeros((len(v), 4), "i1")
        nor[:, :3] = np.round(np.clip(n, -1, 1) * 127)
        idx = t.astype("<u2").ravel()
        assert len(v) < 65536
        head["parts"].append({"name": name, "at": len(blob), "count": len(v), "indices": len(idx)})
        # 同类的数放一起，压缩率高
        blob += pos.tobytes() + nor.tobytes() + order.astype("u1").tobytes() + wi.astype("u1").tobytes() + idx.tobytes()
        blob += b"\0" * (-len(blob) % 4)
    h = json.dumps(head, separators=(",", ":")).encode()
    h += b" " * (-len(h) % 4)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_bytes(b"BPLY" + struct.pack("<I", len(h)) + h + blob)
    print(OUT, OUT.stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main()
