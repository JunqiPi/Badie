"""第二步（Blender 里跑）：先垂短裤，再把上衣盖在短裤外面垂下来，出真的褶皱。
blender -b --factory-startup --python drape.py -- fit.npz 输出前缀 '{"参数":值}'
X0 是垂之前每个点在裁片上的位置：缝线、滚边、花纹都按它算。"""
import bpy, bmesh, sys, json, numpy as np, time
from mathutils import Vector
from mathutils.bvhtree import BVHTree
a = sys.argv[sys.argv.index('--') + 1:]; inp, out = a[:2]
K = dict(L=.0125, sloose=.10, slong=.03, sbend=3.0, sframes=50, ploose=.13, pbend=3.0, pframes=36, only=''); K.update(json.loads(a[2]) if len(a) > 2 else {})
Z = np.load(inp); up = lambda X: np.stack([X[:, 0], -X[:, 2], X[:, 1]], 1); down = lambda X: np.stack([X[:, 0], X[:, 2], -X[:, 1]], 1)
bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; sc.frame_start = 1
sm = lambda x: (lambda y: y * y * (3 - 2 * y))(np.clip(x, 0, 1))
def add(name, X, F):
    m = bpy.data.meshes.new(name); m.from_pydata(X.tolist(), [], [list(map(int, f)) for f in F]); m.update(); o = bpy.data.objects.new(name, m); sc.collection.objects.link(o); return o
def solid(o, thick=.003):
    o.modifiers.new('c', 'COLLISION'); o.collision.thickness_outer = thick; o.collision.thickness_inner = .02; o.collision.cloth_friction = 14
def remesh(X, T, L, rounds=7):
    """重新布线：三角形大小一样，边口的点只沿着边口走"""
    bm = bmesh.new(); vs = [bm.verts.new(p) for p in X]; [bm.faces.new([vs[i] for i in t]) for t in T]; bm.normal_update(); tree = BVHTree.FromBMesh(bm)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5); 
    for r in range(rounds):
        long = [e for e in bm.edges if e.calc_length() > L * 1.35]
        if long: bmesh.ops.subdivide_edges(bm, edges=long, cuts=1); bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
        used = set(); tm = {}
        for e in sorted(bm.edges, key=lambda e: e.calc_length()):
            if e.calc_length() > L * .72: break
            p, q = e.verts
            if p in used or q in used: continue
            bp, bq = p.is_boundary, q.is_boundary
            if bp and bq and not e.is_boundary: continue
            np_ = {x.other_vert(p) for x in p.link_edges}; nq = {x.other_vert(q) for x in q.link_edges}
            if len(np_ & nq) != (1 if e.is_boundary else 2): continue
            if bp: p, q = q, p           # 并到边口上的那个点
            elif not bq: q.co = (p.co + q.co) / 2
            tm[p] = q; used |= np_ | nq | {p, q}
        if tm: bmesh.ops.weld_verts(bm, targetmap=tm)
        bmesh.ops.beautify_fill(bm, faces=bm.faces, edges=[e for e in bm.edges if not e.is_boundary], method='ANGLE'); bm.normal_update()
        for _ in range(2):
            new = {}
            for v in bm.verts:
                if v.is_boundary:
                    n = [e.other_vert(v).co for e in v.link_edges if e.is_boundary]
                    if len(n) == 2:
                        d = (n[1] - n[0]).normalized(); new[v] = v.co + d * ((n[0] + n[1]) / 2 - v.co).dot(d) * .6
                elif v.link_edges:
                    m = sum((e.other_vert(v).co for e in v.link_edges), Vector()) / len(v.link_edges); d = m - v.co; new[v] = tree.find_nearest(v.co + (d - v.normal * d.dot(v.normal)) * .6)[0]
            for v, c in new.items(): v.co = c
        bm.normal_update()
    # 边口抹平：锯齿去掉
    for _ in range(10):
        new = {}
        for v in bm.verts:
            if v.is_boundary:
                n = [e.other_vert(v).co for e in v.link_edges if e.is_boundary]
                if len(n) == 2: new[v] = v.co * .5 + (n[0] + n[1]) * .25
        for v, c in new.items(): v.co = c
    bm.verts.index_update(); X = np.array([v.co[:] for v in bm.verts]); T = np.array([[v.index for v in f.verts] for f in bm.faces]); bm.free(); return X, T
def drape(name, P, T, R, pin, bend, frames, pinned=1.):
    o = add(name, P, T); o.shape_key_add(name='Basis'); r = o.shape_key_add(name='rest'); r.data.foreach_set('co', R.ravel())
    m = o.modifiers.new('cloth', 'CLOTH'); s = m.settings; s.quality = 7; s.mass = .2; s.tension_stiffness = 20; s.compression_stiffness = 20; s.shear_stiffness = 8; s.bending_stiffness = bend; s.tension_damping = 10; s.compression_damping = 10; s.bending_damping = .8; s.air_damping = 3; s.rest_shape_key = r
    g = o.vertex_groups.new(name='pin'); [g.add([int(i)], float(w), 'REPLACE') for i, w in enumerate(pin) if w > .01]; s.vertex_group_mass = 'pin'; s.pin_stiffness = 1
    q = m.collision_settings; q.collision_quality = 3; q.distance_min = .003; q.use_self_collision = True; q.self_distance_min = .003; q.self_friction = 8; m.point_cache.frame_end = frames; sc.frame_end = frames
    for f in range(1, frames + 1): sc.frame_set(f)
    e = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh(); V = np.zeros(len(e.vertices) * 3); e.vertices.foreach_get('co', V); V = V.reshape(-1, 3); bpy.data.objects.remove(o); return V
t0 = time.time(); body = add('body', up(Z['co']), Z['QF']); solid(body)
P, T = remesh(up(Z['pX']), Z['pT'], K['L']); R = P.copy()
for s in (-1, 1):
    A = np.array([s * .1, .027, .915]); B = np.array([s * .13, .003, .484]); d = (B - A) / np.linalg.norm(B - A); f = sm((.95 - P[:, 2]) / .14) * (np.sign(P[:, 0]) == s) * sm(np.abs(P[:, 0]) / .04); q = P - A; al = (q @ d)[:, None] * d; R += (f * K['ploose'])[:, None] * (q - al) + (f * .04)[:, None] * al
V = drape('shorts', P, T, R, sm((P[:, 2] - .985) / .02), K['pbend'], K['pframes']); np.savez(out + 'shorts.npz', X=down(V), X0=down(P), T=T); print('OUT shorts', len(P), len(T), round(time.time() - t0, 1))
if K['only'] != 'shorts':
    t0 = time.time(); under = add('under', V, T); solid(under, .004)
    P, T = remesh(up(Z['sX']), Z['sT'], K['L']); R = P.copy(); h = P[:, 2]; ax = np.abs(P[:, 0]); arm = sm((ax - .175) / .06) * (h > 1.12)
    f = sm((1.36 - h) / .20) * (1 - arm); R[:, 0] *= 1 + K['sloose'] * f; R[:, 1] = -.02 + (R[:, 1] + .02) * (1 + K['sloose'] * f); R[:, 2] = np.where(h < 1.30, 1.30 + (R[:, 2] - 1.30) * (1 + K['slong']), R[:, 2])
    for s in (-1, 1):
        A = np.array([s * .161, .063, 1.401]); B = np.array([s * .342, .051, 1.176]); d = (B - A) / np.linalg.norm(B - A); m = arm * (np.sign(P[:, 0]) == s); q = P - A; al = (q @ d)[:, None] * d; R += (m * K['sloose'] * 1.2)[:, None] * (q - al) + (m * .04)[:, None] * al
    # 起步时下摆先撑开，盖在短裤外面
    g = sm((1.06 - h) / .10); S = P.copy(); S[:, 0] *= 1 + .10 * g; S[:, 1] = -.02 + (S[:, 1] + .02) * (1 + .12 * g)
    nb = np.array([0, .059 - .012, 1.457 + .030]); col = np.linalg.norm((P - nb) * [1, .92, 1], axis=1) - .083
    V = drape('shirt', S, T, R, 1 - sm((col - .012) / .02), K['sbend'], K['sframes']); np.savez(out + 'shirt.npz', X=down(V), X0=down(P), T=T); print('OUT shirt', len(P), len(T), round(time.time() - t0, 1))
