# 模拟两股火，拼成一张灰度图：每组 16 帧、每行 8 格、每格 256×160，喷口在格子横着 0.146、竖着正中。
# 要带 CUDA 的 torch。用法：python make.py 输出文件夹
# 出来的 fire.webp 放 web/public/game/pop/，fire.png 放 Badie-Game-Unity/Assets/Game/Resources/art/
import sys
import numpy as np
from PIL import Image
from sim import run

BASE = dict(push=7, burst=24, cool=3.6, buoy=.3, drag=6, curl=1.2, noisy=1.2, jets=8, fan=1.0, wide=.06, wind=3.5, pull=8, gust=3.4, feed=.1, ox=.26, frames=16)
PICKED = [dict(seed=15, fan=1.3, burst=34), dict(seed=9)]
W, H, COLS, FRAMES = 256, 160, 8, 16

sheet = np.zeros((len(PICKED) * FRAMES // COLS * H, COLS * W), np.float32)
# 边上收干净，免得隔壁格子漏过来
edge = lambda n: np.minimum(1, np.minimum(np.arange(n), np.arange(n)[::-1]) / 6)
soft = edge(H)[:, None] * edge(W)[None]
for v, more in enumerate(PICKED):
    film = run(**{**BASE, **more})
    top = (film.shape[2] - H) // 2
    for f in range(FRAMES):
        r, c = divmod(v * FRAMES + f, COLS)
        sheet[r * H:(r + 1) * H, c * W:(c + 1) * W] = film[f, :W, top:top + H].T[::-1] * soft
im = Image.fromarray((sheet.clip(0, 1) * 255 + .5).astype('uint8'), 'L')
im.save(sys.argv[1] + '/fire.png', optimize=True)
im.save(sys.argv[1] + '/fire.webp', quality=82, method=6)
