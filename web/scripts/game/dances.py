"""庆祝和落寞用哪几段、怎么调。

D(片段, 从第几秒, 多长, 几拍)：swap = 后半圈是前半圈的镜像；times = 连做几遍；goes = 本来就走来走去。
gain 把起伏放大几倍（spine 腰背、head 头颈、arms 上臂、hands 小臂和手、sway 骨盆左右、bounce 骨盆上下）；
lag 比身子晚几秒到；snap 拍点上顿得多狠（0–1）；pose 整段多转几度。"""
D = lambda clip, start, long, beats, **more: dict(clip=clip, long=long, beats=beats, **{'from': start}, **more)
UP = dict(Neck1=(-10, 0, 0), Neck2=(-10, 0, 0), Head=(-12, 0, 0))
PAWS = dict(RightArm=(16, 0, 0), LeftArm=(16, 0, 0), RightForeArm=(12, 0, 0), LeftForeArm=(12, 0, 0))
DANCES = [
    # 弯腰左右捞，捞六下，突然两条胳膊甩开
    dict(id='monkey', bpm=120, parts=[
        D('54_14', 11.57, .47, 2, swap=1, fade=.2, times=6, snap=.35, pose=UP, gain=dict(spine=1.35, arms=1.1, sway=1.5, bounce=1.3), lag=dict(hands=.03)),
        D('54_14', 4.40, 1.03, 4, swap=1, fade=.25, snap=.4, gain=dict(bounce=1.2))]),
    # 夹着膝盖扭三下，然后双手捧杯过头
    dict(id='trophy', bpm=124, parts=[
        D('54_19', 24.90, .97, 4, swap=1, fade=.25, times=3, snap=.4, gain=dict(spine=1.5, head=1.3, arms=1.2, sway=1.8, bounce=2.2), lag=dict(head=.04, hands=.04)),
        D('54_19', 11.60, 2.70, 4, per=2, snap=.5, gain=dict(spine=1.2, arms=1.15, bounce=1.4))]),
    # 小短手，左右晃三下，再吼一嗓子
    dict(id='dino', bpm=132, parts=[
        D('28_19', 8.27, .90, 4, swap=1, fade=.25, times=3, snap=.4, pose=PAWS, gain=dict(spine=1.2, head=1.25, sway=1.8, bounce=2.5), lag=dict(head=.05)),
        D('28_19', 33.55, 2.20, 4, snap=.4, pose=PAWS | dict(RightArm=(30, 0, 0), LeftArm=(30, 0, 0)), gain=dict(spine=1.3, bounce=2))]),
    # 走台步：走过来，仰头大笑，转身走回去
    dict(D('91_33', .95, 20.95, 48, goes=1, face=355, snap=.12, gain=dict(spine=1.12, head=1.1, bounce=1.25)), id='strut', bpm=140, start=20),
    # 输了：低着头来回走。真人一整圈，没改过
    dict(D('142_15', 3.40, 23.10, 40, goes=1, face=0, snap=0), id='sad', bpm=104, lose=1),
    # 不跳舞，就是站着：两脚平行、手垂着，重心左右轻轻换。大厅、捏人、更衣室用。
    # 真人那段含胸、探脖子、屈膝；整段摆正：胸挺起来、脖子收回来、头放平、腿伸直、手贴近身子
    dict(D('54_03', 18.55, 1.45, 4, swap=1, fade=.25, snap=0, gain=dict(sway=2.2, spine=1.3, head=.35), pose=dict(Spine1=(-2.5, 0, 0), Chest=(-4, 0, 0), Neck1=(-4, 0, 0), Neck2=(2, 0, 0), Head=(29, 0, 0), RightArm=(20, 0, -3), LeftArm=(16, 0, 5), RightForeArm=(-28, 0, 0))), id='stand', bpm=52, apart=.036, tall=.02, room=.055, idle=1),
]
