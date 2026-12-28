"""第一步：身体（高模）和两件衣服的裁片。衣服裁片还没有褶皱，下一步 drape.py 在 Blender 里垂下来。
用法：python tailor.py <工作目录> <skin.npz> <hands.json> <SOMA_neutral.npz> <shoe 模块所在目录> [体型.npz]"""
import os, pickle, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__)); WORK = sys.argv[1]
src = open(os.path.join(HERE, 'athlete.py'), encoding='utf-8').read()
sys.argv = ['athlete.py', *sys.argv[2:6], os.path.join(WORK, 'base.bin'), *sys.argv[6:]]
# 沿用底稿里算身体、裁衣服的那几段（到短裤裁好为止）
exec(compile(src[:src.index('# ———— 皮肤：只留露在外面的')], 'athlete', 'exec'))
def tidy(P): return dict(X=P.X, W=P.W[:, :len(BONES)], T=P.T)
# 衣服更松、下摆更长一点；袖口到上臂六成五
S0 = patch(cloth, keep); S0 = slice_(S0, coll(S0.X) + .004); S0 = slice_(S0, S0.X[:, 1] - .872); S0 = slice_(S0, sl(S0, .66))
P0 = patch(pants, kp); P0 = slice_(P0, 1.035 - P0.X[:, 1]); P0 = slice_(P0, lg(P0.X, .66))
pickle.dump(dict(co=co, QF=QF, WB=WB, W0=W0, G=G, HEAD=HEAD, BONES=BONES, shirt=tidy(S0), shorts=tidy(P0), zc=(yc, cen)), open(os.path.join(WORK, 'fit.pkl'), 'wb'))
print(len(S0.X), len(S0.T), len(P0.X), len(P0.T))
# 垂布料用的身体：胸口和肚子抹平，衣服不勾出身体的小起伏
b2 = relax(co, (torso > .5) & (co[:, 1] > .9) & (co[:, 1] < 1.40), 14, .6)
np.savez(os.path.join(WORK, 'fit.npz'), co=b2, QF=QF, sX=S0.X, sT=S0.T, pX=P0.X, pT=P0.T)
