# 模拟一股火往 +x 喷出去：三维网格，热的往外冲、卷、撕开、凉掉。输出每一帧从侧面看的“热”图
import torch, sys, time, json, math
import numpy as np
import torch.nn.functional as F
dev = 'cuda'
def run(seed=1, N=(288, 176, 176), frames=20, sub=3, fps=30, push=5.2, burst=9.0, cool=2.6, buoy=1.2, curl=0.5, spread=0.5, noisy=0.55, feed=0.05, wide=0.075, drag=2.4, ox=0.3, jets=0, fan=0.45, run_=0.0, long=1.0, wind=0.0, pull=0.0, gust=0.0):
    torch.manual_seed(seed)
    X, Y, Z = N; L = 2.0; h = L / X; dt = 1 / fps / sub
    x = (torch.arange(X, device=dev) + .5) * h; y = (torch.arange(Y, device=dev) + .5 - Y / 2) * h; z = (torch.arange(Z, device=dev) + .5 - Z / 2) * h
    gx, gy, gz = torch.meshgrid(x, y, z, indexing='ij')
    # 频率：投影用
    kx = torch.fft.fftfreq(X, device=dev) * 2 * math.pi; ky = torch.fft.fftfreq(Y, device=dev) * 2 * math.pi; kz = torch.fft.rfftfreq(Z, device=dev) * 2 * math.pi
    KX, KY, KZ = torch.meshgrid(torch.sin(kx), torch.sin(ky), torch.sin(kz), indexing='ij'); K2 = KX**2 + KY**2 + KZ**2; K2[K2 < 1e-9] = 1
    def noise(scales):
        n = 0
        for s, a in scales:
            g = torch.randn(1, 1, max(2, int(X / s)), max(2, int(Y / s)), max(2, int(Z / s)), device=dev)
            n = n + a * F.interpolate(g, size=N, mode='trilinear', align_corners=False)[0, 0]
        return n
    base = torch.stack(torch.meshgrid(torch.linspace(-1 + 1 / X, 1 - 1 / X, X, device=dev), torch.linspace(-1 + 1 / Y, 1 - 1 / Y, Y, device=dev), torch.linspace(-1 + 1 / Z, 1 - 1 / Z, Z, device=dev), indexing='ij')[::-1], -1)
    scale = torch.tensor([2 / (Z * h), 2 / (Y * h), 2 / (X * h)], device=dev)
    def adv(q, u, t):
        # MacCormack：来回各走一次，把糊掉的补回来
        go = (base - u.permute(1, 2, 3, 0).flip(-1) * scale * t)[None]
        a = F.grid_sample(q[None], go, mode='bilinear', padding_mode='zeros', align_corners=False)
        back = (base + u.permute(1, 2, 3, 0).flip(-1) * scale * t)[None]
        b = F.grid_sample(a, back, mode='bilinear', padding_mode='zeros', align_corners=False)
        r = a + 0.5 * (q[None] - b)
        lo = -F.max_pool3d(-a, 3, 1, 1); hi = F.max_pool3d(a, 3, 1, 1)
        return torch.minimum(torch.maximum(r, lo), hi)[0]
    def d(q, ax): return (torch.roll(q, -1, ax) - torch.roll(q, 1, ax)) * .5
    def project(u, div=None):
        f = [torch.fft.rfftn(c) for c in u]
        D = 1j * (KX * f[0] + KY * f[1] + KZ * f[2])
        if div is not None: D = D - torch.fft.rfftn(div * h)
        P = -D / K2
        return torch.stack([torch.fft.irfftn(f[0] - 1j * KX * P, s=N), torch.fft.irfftn(f[1] - 1j * KY * P, s=N), torch.fft.irfftn(f[2] - 1j * KZ * P, s=N)])
    n1 = noise([(28, 1.0), (13, .6), (7, .35)]); n1 = n1 / n1.std()
    r = torch.sqrt(((gx - ox) / 1.25)**2 + gy**2 + gz**2)
    rj = torch.rand(16, 4).numpy()
    ball = torch.sigmoid((1.6 * wide * (1 + noisy * 0.35 * n1) - r) / 0.012)
    heat = ball * (1.0 + 0.25 * n1).clamp(.4, 1.6)
    wob = torch.stack([noise([(30, 1.), (12, .6)]) for _ in range(3)]); wob = wob / wob.std()
    cone = torch.exp(-(r / (2.4 * wide))**2)
    u = torch.zeros(3, *N, device=dev)
    u[0] += push * cone * (0.3 if jets else 1); u += wob * push * noisy * cone
    if wind or pull:
        # 拍子带起来的风：往前吹，越往前越快，两边往中间收，火就被扯成尖的
        lane = torch.exp(-((gy**2 + gz**2) / 0.55**2)) * torch.sigmoid((gx - 0.08) / 0.05) * torch.sigmoid((L - 0.1 - gx) / 0.05)
        u[0] += lane * (wind + pull * (gx - ox)); u[1] -= lane * pull * .5 * gy; u[2] -= lane * pull * .5 * gz
        big = torch.stack([noise([(44, 1.), (22, .8), (11, .5), (6, .3)]) for _ in range(3)]); u += lane * gust * big / big.std()
    u = project(u)
    pics = []; t0 = time.time()
    for f in range(frames):
        for s in range(sub):
            t = (f * sub + s) * dt
            u = adv(u, u, dt); heat = adv(heat[None], u, dt)[0]
            if t < feed:
                # 还在喷：喷口一直给热、给速度，方向一直抖
                k = 1 - 0.5 * t / feed
                if jets:
                    mask = 0; dirx = 0; diry = 0; dirz = 0
                    for q in range(jets):
                        a0 = 2 * math.pi * (q + .5 * float(rj[q, 0])) / jets; tilt = fan * (0.35 + 0.65 * rj[q, 1]) * (0 if q == 0 else 1); fast = (0.55 + 0.6 * rj[q, 2]) if q else 1.15
                        dx, dy, dz = math.cos(tilt), math.sin(tilt) * math.cos(a0), math.sin(tilt) * math.sin(a0)
                        far = run_ * fast * (t / feed)
                        px, py, pz = gx - ox - dx * far, gy - dy * (far + .03), gz - dz * (far + .03)
                        along = px * dx + py * dy + pz * dz; off2 = px**2 + py**2 + pz**2 - along**2
                        m = torch.exp(-((along / (wide * 2.2))**2 + off2 / (wide * (0.55 + 0.5 * rj[q, 3]))**2))
                        mask = torch.maximum(m, mask) if q else m
                        dirx = dirx + m * dx * fast; diry = diry + m * dy * fast; dirz = dirz + m * dz * fast
                    heat = torch.maximum(heat, (mask * 1.5 * (1 + .2 * n1)).clamp(0, 1.3))
                    for c, dd in enumerate((dirx, diry, dirz)): u[c] = u[c] * (1 - mask) + dd * push * k * (1 + noisy * .4 * torch.roll(n1, (f * sub + s) * 7, 1))
                    mask = mask * 0
                else:
                    mask = torch.exp(-(((gx - ox) / 0.09)**2 + (gy**2 + gz**2) / wide**2))
                heat = torch.maximum(heat, (mask * 1.5 * (1 + .2 * n1)).clamp(0, 1.3))
                j = f * sub + s
                u[0] = u[0] + mask * (push * k * (1 + noisy * .5 * torch.roll(n1, j * 7, 1)) - u[0]).clamp(0)
                u[1] = u[1] + mask * push * spread * torch.roll(wob[1], j * 5, 0) * .5; u[2] = u[2] + mask * push * spread * torch.roll(wob[2], j * 5, 0) * .5
            # 火越烧越大：头几帧往外撑
            grow = burst * math.exp(-t / 0.045) * heat.clamp(0, 1)
            u[1] += buoy * heat * dt * 6
            w = torch.stack([d(u[2], 1) - d(u[1], 2), d(u[0], 2) - d(u[2], 0), d(u[1], 0) - d(u[0], 1)])
            m = w.norm(dim=0); g = torch.stack([d(m, 0), d(m, 1), d(m, 2)]); g = g / (g.norm(dim=0) + 1e-4)
            u += curl * dt * 60 * torch.stack([g[1] * w[2] - g[2] * w[1], g[2] * w[0] - g[0] * w[2], g[0] * w[1] - g[1] * w[0]]) * .1
            u = project(u, grow); u *= math.exp(-dt * drag)
            heat = (heat - dt * cool * (0.35 + (1 - heat).clamp(0, 1))).clamp(0) 
        tau = (heat.clamp(0)**1.3).sum(2) * h
        pics.append((1 - torch.exp(-tau * 14)).cpu().numpy())
    print('秒', round(time.time() - t0, 1))
    return np.stack(pics)          # 帧, x, y
