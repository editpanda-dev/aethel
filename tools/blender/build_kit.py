# AETHEL 에셋 킷 생성기 — Blender를 헤드리스로 돌려 캐릭터·몬스터·자연물·소품 메시를 만들고 GLB로 내보낸다.
#   /Applications/Blender.app/Contents/MacOS/Blender -b --python tools/blender/build_kit.py -- <glb 경로> [미리보기 png] [blend 경로]
# 좌표는 전부 게임(three.js)과 같은 Y-up·+Z 정면으로 적고, 내부에서 Blender(Z-up)로 바꾼다.
# 각 파트는 게임 리그의 관절 원점을 기준으로 만들며, 재질 슬롯 이름(skin·top·hair…)이 곧 게임에서 색을 입히는 역할 이름이다.
# 모든 파트에는 꼭짓점 색으로 앰비언트 오클루전을 구워 넣는다.
import bpy, bmesh, math, sys
from mathutils import Vector, Matrix, Euler, noise
from mathutils.bvhtree import BVHTree

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT_GLB = ARGS[0]; OUT_PNG = ARGS[1] if len(ARGS) > 1 else None; OUT_BLEND = ARGS[2] if len(ARGS) > 2 else None
PI = math.pi

def T(v): return Vector((v[0], -v[2], v[1]))      # three → blender
def Ti(v): return Vector((v[0], v[2], -v[1]))     # blender → three
def X(pos=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
    if isinstance(scale, (int, float)): scale = (scale,) * 3
    return Matrix.LocRotScale(Vector(pos), Euler(rot, 'ZYX'), Vector(scale))
I4 = Matrix.Identity(4)

def _fin(bm, xf):
    xf = xf or I4
    for v in bm.verts: v.co = T(xf @ Ti(v.co))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); return bm

def loft(rings, seg=12, sq=1.0, caps=(True, True), xf=None, arc=None, axis='y'):
    """단면 고리를 이어 만든 몸통. rings: (축 위치, 반지름a, 반지름b[, 오프셋a, 오프셋b])"""
    bm = bmesh.new(); xf = xf or I4; loops = []
    a0, a1 = arc if arc else (0.0, 2 * PI); closed = arc is None; n = seg if closed else seg + 1
    for r in rings:
        t, ra, rb = r[0], r[1], r[2]; oa = r[3] if len(r) > 3 else 0.0; ob = r[4] if len(r) > 4 else 0.0; vs = []
        for i in range(n):
            a = a0 + (a1 - a0) * i / seg; c, s = math.cos(a), math.sin(a)
            if sq != 1.0: c = math.copysign(abs(c) ** sq, c); s = math.copysign(abs(s) ** sq, s)
            p = Vector((oa + ra * c, t, ob + rb * s)) if axis == 'y' else Vector((oa + ra * c, ob + rb * s, t))
            vs.append(bm.verts.new(T(xf @ p)))
        loops.append(vs)
    for a, b in zip(loops, loops[1:]):
        for i in range(n if closed else n - 1):
            j = (i + 1) % n; bm.faces.new((a[i], a[j], b[j], b[i]))
    if closed:
        if caps[0]: bm.faces.new(loops[0])
        if caps[1]: bm.faces.new(list(reversed(loops[-1])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); return bm

def sphere(r=1.0, xf=None, u=14, v=9):
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=u, v_segments=v, radius=r); return _fin(bm, xf)
def ico(r=1.0, sub=2, xf=None):
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r); return _fin(bm, xf)
def box(w, h, d, xf=None):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts: v.co = Vector((v.co.x * w, v.co.y * d, v.co.z * h))
    return _fin(bm, xf)
def cone(r_bottom, r_top, h, seg=12, xf=None):
    bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg, radius1=max(r_bottom, 1e-4), radius2=max(r_top, 1e-4), depth=h); return _fin(bm, xf)
def torus(R, r, seg=20, tseg=6, xf=None):
    """XZ 평면에 누운 고리(축 = Y)"""
    bm = bmesh.new(); xf = xf or I4; rings = []
    for i in range(seg):
        a = 2 * PI * i / seg; ring = []
        for j in range(tseg):
            b = 2 * PI * j / tseg; rr = R + r * math.cos(b)
            ring.append(bm.verts.new(T(xf @ Vector((rr * math.cos(a), r * math.sin(b), rr * math.sin(a))))))
        rings.append(ring)
    for i in range(seg):
        a, b = rings[i], rings[(i + 1) % seg]
        for j in range(tseg): k = (j + 1) % tseg; bm.faces.new((a[j], a[k], b[k], b[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); return bm

def modify(bm, kind, **kw):
    me = bpy.data.meshes.new('tmp'); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new('tmp', me); bpy.context.scene.collection.objects.link(ob)
    m = ob.modifiers.new('m', kind)
    for k, v in kw.items(): setattr(m, k, v)
    ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()); em = ev.to_mesh()
    out = bmesh.new(); out.from_mesh(em); ev.to_mesh_clear()
    bpy.data.objects.remove(ob); bpy.data.meshes.remove(me); return out
def sub(bm, lv=1): return modify(bm, 'SUBSURF', levels=lv)
def bev(bm, w=0.015, seg=2): return modify(bm, 'BEVEL', width=w, segments=seg, limit_method='ANGLE', angle_limit=0.6)
def deci(bm, ratio): return modify(bm, 'DECIMATE', ratio=ratio)
def solid(bm, t=0.012): return modify(bm, 'SOLIDIFY', thickness=t, offset=0.0)
def disp(bm, amp, freq=1.0, seed=0.0):
    bm.normal_update(); off = Vector((seed * 3.1, seed * 1.7, seed * 0.37))
    for v in bm.verts: v.co += v.normal * noise.noise(v.co * freq + off) * amp
    return bm
def band(bm, co, no, half):
    """평면 co·no에서 ±half 안쪽 띠만 남긴다(깨끗한 절단면)"""
    n = T(Vector(no)).normalized(); c = T(Vector(co))
    for sgn in (1, -1):
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=c + n * half * sgn, plane_no=n * sgn, clear_outer=True)
    return bm
def cut(bm, pred):
    """three 좌표 기준 조건에 맞는 꼭짓점 삭제"""
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if pred(Ti(v.co))], context='VERTS'); return bm
def warp(bm, fn):
    for v in bm.verts: v.co = T(fn(Ti(v.co)))
    return bm

# ── 재질(역할) ────────────────────────────────────────────────────────────────
PREVIEW = {'skin': '#e2b998', 'top': '#3f5a8a', 'bottom': '#3a3530', 'accent': '#c9a64e', 'hair': '#4a2c18', 'boot': '#2e2118', 'eyewhite': '#f4f0e8', 'eye': '#14121a', 'cloak': '#5a2a3a',
           'leather': '#6b4a2e', '_strap': '#5a3d26', 'lip': '#a8605a', 'blade': '#c9ced8', 'fuller': '#8f96a3', 'guard': '#8a8f9a', 'grip': '#4a3020', 'gem': '#7ad8ff', 'metal': '#9aa0aa', 'gold': '#d8b45a', 'glow': '#7ad8ff', 'dark': '#1c1a1e', 'fur': '#77726c', 'furdark': '#3a3634', 'stone': '#8f8a98', 'cloth': '#241a36', 'void': '#050308',
           'bark': '#e6e1d4', 'barkdark': '#5a4030', 'leaf': '#7fb04e', 'pine': '#2f6b4a', 'wood': '#8a6a42', 'wooddark': '#5a4030', 'iron': '#2b2622', 'rock': '#9a978f'}
MATS = {}
def material(role):
    if role in MATS: return MATS[role]
    m = bpy.data.materials.new(role); m.use_nodes = True; h = PREVIEW.get(role, '#888888')
    rgb = [pow(int(h[i:i + 2], 16) / 255, 2.2) for i in (1, 3, 5)]
    bsdf = m.node_tree.nodes.get('Principled BSDF')
    if bsdf:
        bsdf.inputs['Base Color'].default_value = (*rgb, 1); bsdf.inputs['Roughness'].default_value = 0.35 if role in ('metal', 'gold', 'iron') else 0.8
        bsdf.inputs['Metallic'].default_value = 1.0 if role in ('metal', 'gold', 'iron') else 0.0
        if role == 'glow':
            bsdf.inputs['Emission Color'].default_value = (*rgb, 1); bsdf.inputs['Emission Strength'].default_value = 4.0
    m.diffuse_color = (*rgb, 1); MATS[role] = m; return m

def fib_dirs(n):
    out = []; g = PI * (3 - math.sqrt(5))
    for i in range(n):
        y = 1 - 2 * (i + 0.5) / n; r = math.sqrt(1 - y * y); out.append(Vector((math.cos(g * i) * r, y, math.sin(g * i) * r)))
    return out
DIRS = fib_dirs(56)

def bake_ao(bm, strength, dist):
    bm.verts.ensure_lookup_table(); bm.faces.ensure_lookup_table(); bm.normal_update()
    bvh = BVHTree.FromBMesh(bm); layer = bm.loops.layers.float_color.new('Color'); vals = {}
    for v in bm.verts:
        n = v.normal; o = v.co + n * 0.006; hit = 0; tot = 0
        for d in DIRS:
            if d.dot(n) < 0.12: continue
            tot += 1
            if bvh.ray_cast(o, d, dist)[0] is not None: hit += 1
        vals[v.index] = (1.0 - strength * (hit / max(tot, 1)) ** 0.85) * (0.95 + 0.05 * noise.noise(v.co * 11.0))
    for f in bm.faces:
        for l in f.loops: c = vals[l.vert.index]; l[layer] = (c, c, c, 1.0)

def box_uv(bm, scale):
    uv = bm.loops.layers.uv.new('UVMap')
    for f in bm.faces:
        n = Ti(f.normal); ax = max(range(3), key=lambda i: abs(n[i]))
        for l in f.loops:
            p = Ti(l.vert.co)
            if ax == 1: l[uv].uv = (p.x * scale, p.z * scale)
            elif ax == 0: l[uv].uv = (p.z * scale, p.y * scale)
            else: l[uv].uv = (p.x * scale, p.y * scale)

PARTS = []
SKIP = set()
def refit(p):  # 옛 머리 치수로 만든 모자를 새 머리(더 작고 갸름한)에 맞춘다
    return Vector((p.x * 0.57, 0.212 + (p.y - 0.2) * 0.76, p.z * 0.64 - 0.006))
def part(name, pieces, flat=False, sharp=42, uv=0.0, ao=0.7, ao_dist=None):
    if name in SKIP:
        for bm, _ in pieces: bm.free()
        return None
    if name.startswith('hat_') or name == 'mask':
        for bm, _ in pieces: warp(bm, refit)
    final = bmesh.new(); roles = []
    for bm, role in pieces:
        if role not in roles: roles.append(role)
        me = bpy.data.meshes.new('t'); bm.to_mesh(me); bm.free()
        me.polygons.foreach_set('material_index', [roles.index(role)] * len(me.polygons)); final.from_mesh(me); bpy.data.meshes.remove(me)
    bmesh.ops.triangulate(final, faces=[f for f in final.faces if len(f.verts) > 4])
    final.normal_update(); lim = math.radians(sharp)
    for f in final.faces: f.smooth = not flat
    for e in final.edges:
        if len(e.link_faces) == 2: e.smooth = (not flat) and e.calc_face_angle(0.0) < lim
    if ao > 0:
        if ao_dist is None:
            xs = [v.co for v in final.verts]; mn = Vector((min(c.x for c in xs), min(c.y for c in xs), min(c.z for c in xs))); mx = Vector((max(c.x for c in xs), max(c.y for c in xs), max(c.z for c in xs)))
            ao_dist = (mx - mn).length * 0.3
        bake_ao(final, ao, ao_dist)
    if uv > 0: box_uv(final, uv)
    me = bpy.data.meshes.new(name); final.to_mesh(me); tris = sum(len(f.verts) - 2 for f in final.faces); final.free()
    for r in roles: me.materials.append(material(r))
    if 'Color' in me.color_attributes:
        me.color_attributes.active_color = me.color_attributes['Color']; me.color_attributes.render_color_index = me.color_attributes.find('Color')
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob); PARTS.append((name, tris)); return ob

bpy.ops.wm.read_factory_settings(use_empty=True)

# ═══════════════════════════════ 인간형 ═══════════════════════════════
def humanoid():
    part('pelvis', [
        (sub(loft([(-0.14, 0.13, 0.10), (-0.08, 0.178, 0.122), (0.0, 0.184, 0.126), (0.07, 0.172, 0.116), (0.1, 0.16, 0.108)], seg=12)), 'bottom'),
        (bev(loft([(0.04, 0.19, 0.132), (0.105, 0.186, 0.128)], seg=16), 0.008), 'accent'),
        (bev(box(0.075, 0.066, 0.022, X((0, 0.072, 0.13))), 0.008), 'metal'),
        (bev(box(0.085, 0.1, 0.05, X((0.15, -0.01, 0.075), (0, 0.5, 0))), 0.015), 'leather'),
    ])
    part('torso', [
        (sub(loft([(-0.08, 0.168, 0.114), (0.0, 0.166, 0.113), (0.1, 0.155, 0.105), (0.22, 0.18, 0.121), (0.34, 0.21, 0.133, 0, 0.008), (0.44, 0.228, 0.124), (0.505, 0.236, 0.112), (0.55, 0.15, 0.092), (0.6, 0.08, 0.074)], seg=14)), 'top'),
        (torus(0.088, 0.026, 16, 6, X((0, 0.585, 0.004), scale=(1, 1, 0.95))), 'accent'),
        (bev(box(0.03, 0.26, 0.012, X((0, 0.43, 0.118), (0.12, 0, 0))), 0.004), 'accent'),
    ])
    part('head', [
        (loft([(-0.1, 0.07, 0.068), (0.05, 0.066, 0.066)], seg=10), 'skin'),
        (sub(loft([(0.005, 0.07, 0.085, 0, 0.02), (0.05, 0.118, 0.125, 0, 0.012), (0.12, 0.148, 0.155), (0.2, 0.158, 0.166), (0.28, 0.15, 0.16), (0.335, 0.11, 0.12), (0.36, 0.05, 0.055)], seg=14)), 'skin'),
        (sub(box(0.036, 0.062, 0.05, X((0, 0.13, 0.158), (-0.3, 0, 0)))), 'skin'),
        (sphere(0.036, X((0.152, 0.16, 0.0), scale=(0.45, 1, 0.75)), 8, 6), 'skin'), (sphere(0.036, X((-0.152, 0.16, 0.0), scale=(0.45, 1, 0.75)), 8, 6), 'skin'),
        (sphere(0.03, X((0.058, 0.188, 0.128), scale=(1, 0.78, 0.55)), 10, 6), 'eyewhite'), (sphere(0.03, X((-0.058, 0.188, 0.128), scale=(1, 0.78, 0.55)), 10, 6), 'eyewhite'),
        (sphere(0.0165, X((0.058, 0.188, 0.141), scale=(1, 1, 0.5)), 8, 5), 'eye'), (sphere(0.0165, X((-0.058, 0.188, 0.141), scale=(1, 1, 0.5)), 8, 5), 'eye'),
        (bev(box(0.058, 0.012, 0.02, X((0.058, 0.224, 0.142), (0, 0, 0.14))), 0.004), 'hair'), (bev(box(0.058, 0.012, 0.02, X((-0.058, 0.224, 0.142), (0, 0, -0.14))), 0.004), 'hair'),
        (box(0.05, 0.008, 0.012, X((0, 0.078, 0.132))), 'eye'),
    ], ao=0.55)
    def hair_shell():
        h = ico(0.172, 3, X((0, 0.2, -0.012), scale=(1.0, 1.0, 1.05)))
        cut(h, lambda p: (p.z > 0.075 and p.y < 0.27) or p.y < 0.105 or (p.z > 0.0 and p.y < 0.17))
        return disp(h, 0.012, 14.0, 2.0)
    bangs = lambda: [(cone(0.05, 0.0, 0.11, 5, X((sx * 0.07, 0.275, 0.135), (2.2, 0, sx * 0.4), (1, 1, 0.45))), 'hair') for sx in (-1, 0.1, 1)]
    part('hair_short', [(hair_shell(), 'hair')] + bangs() + [(cone(0.06, 0.0, 0.1, 5, X((0.02, 0.385, -0.02), (-0.5, 0, 0.2))), 'hair')], ao=0.5)
    part('hair_long', [(hair_shell(), 'hair')] + bangs() + [
        (disp(sub(loft([(0.24, 0.15, 0.075, 0, -0.095), (0.06, 0.165, 0.07, 0, -0.115), (-0.12, 0.155, 0.055, 0, -0.125), (-0.27, 0.1, 0.03, 0, -0.115)], seg=10)), 0.012, 12.0), 'hair'),
        (sub(loft([(0.2, 0.03, 0.045, 0.15, 0.02), (0.02, 0.028, 0.04, 0.16, 0.03), (-0.14, 0.012, 0.02, 0.15, 0.04)], seg=6)), 'hair'),
        (sub(loft([(0.2, 0.03, 0.045, -0.15, 0.02), (0.02, 0.028, 0.04, -0.16, 0.03), (-0.14, 0.012, 0.02, -0.15, 0.04)], seg=6)), 'hair'),
    ], ao=0.5)
    part('beard', [(disp(sub(loft([(0.135, 0.125, 0.07, 0, 0.075), (0.06, 0.12, 0.085, 0, 0.08), (-0.02, 0.09, 0.07, 0, 0.09), (-0.09, 0.035, 0.03, 0, 0.1)], seg=10)), 0.01, 16.0), 'hair'),
                   (bev(box(0.11, 0.022, 0.03, X((0, 0.098, 0.15))), 0.008), 'hair')], ao=0.5)
    hood = ico(0.207, 3, X((0, 0.2, -0.02), scale=(1, 1.03, 1.1))); cut(hood, lambda p: (p.z > 0.1 and p.y < 0.31) or p.y < 0.02)
    part('hat_hood', [(solid(hood, 0.014), 'cloak'), (sub(cone(0.1, 0.0, 0.26, 6, X((0, 0.3, -0.21), (-1.05, 0, 0)))), 'cloak'),
                      (solid(sub(loft([(0.04, 0.12, 0.125), (-0.07, 0.21, 0.165), (-0.15, 0.275, 0.195)], seg=12, caps=(False, False))), 0.012), 'cloak')], ao=0.6)
    dome = sphere(0.186, X((0, 0.2, 0), scale=(1, 1, 1.06)), 16, 10); cut(dome, lambda p: p.y < 0.185)
    part('hat_helm', [(solid(dome, 0.012), 'metal'), (torus(0.187, 0.015, 18, 5, X((0, 0.2, 0), scale=(1, 1, 1.06))), 'accent'),
                      (bev(box(0.03, 0.1, 0.02, X((0, 0.17, 0.192))), 0.006), 'metal'),
                      (bev(box(0.02, 0.14, 0.12, X((0.17, 0.115, 0.04))), 0.008), 'metal'), (bev(box(0.02, 0.14, 0.12, X((-0.17, 0.115, 0.04))), 0.008), 'metal'),
                      (solid(loft([(0.2, 0.188, 0.2), (0.05, 0.205, 0.215)], seg=10, arc=(PI * 1.05, PI * 1.95)), 0.012), 'metal'),
                      (sub(loft([(0.36, 0.014, 0.1, 0, 0.03), (0.44, 0.02, 0.17, 0, -0.03), (0.48, 0.012, 0.12, 0, -0.1)], seg=8)), 'accent')], ao=0.6)
    part('hat_cap', [(bev(cone(0.186, 0.165, 0.1, 16, X((0, 0.33, -0.01))), 0.02), 'accent'), (bev(box(0.2, 0.016, 0.13, X((0, 0.292, 0.19), (0.18, 0, 0))), 0.007), 'accent'),
                     (torus(0.187, 0.012, 16, 5, X((0, 0.292, -0.01))), 'dark')], ao=0.6)
    part('hat_wide', [(solid(sub(loft([(0.3, 0.165, 0.165), (0.275, 0.3, 0.3), (0.3, 0.4, 0.4)], seg=16, caps=(False, False))), 0.014), 'accent'),
                      (sub(loft([(0.285, 0.172, 0.172), (0.4, 0.14, 0.14), (0.52, 0.075, 0.075, 0, -0.035), (0.63, 0.015, 0.015, 0, -0.1)], seg=10)), 'accent'),
                      (torus(0.172, 0.016, 16, 5, X((0, 0.312, 0))), 'dark'), (bev(box(0.04, 0.045, 0.012, X((0.02, 0.316, 0.178))), 0.005), 'gold')], ao=0.6)
    part('hat_crown', [(solid(loft([(0.3, 0.158, 0.164), (0.355, 0.166, 0.172)], seg=16, caps=(False, False)), 0.012), 'gold')] +
         [(cone(0.03, 0.0, 0.09, 4, X((math.cos(i / 6 * 2 * PI) * 0.166, 0.39, math.sin(i / 6 * 2 * PI) * 0.172))), 'gold') for i in range(6)] +
         [(ico(0.018, 1, X((math.cos((i + 0.5) / 6 * 2 * PI) * 0.17, 0.33, math.sin((i + 0.5) / 6 * 2 * PI) * 0.176))), 'glow') for i in range(6)], ao=0.4)
    part('hat_bandana', [(solid(loft([(0.235, 0.162, 0.17), (0.3, 0.158, 0.166)], seg=16, caps=(False, False)), 0.01), 'accent'), (sphere(0.03, X((0.0, 0.265, -0.172)), 8, 6), 'accent'),
                         (bev(box(0.05, 0.14, 0.012, X((0.03, 0.19, -0.185), (0.25, 0, 0.3))), 0.004), 'accent'), (bev(box(0.045, 0.11, 0.012, X((-0.03, 0.2, -0.185), (0.3, 0, -0.25))), 0.004), 'accent')], ao=0.5)
    part('mask', [(solid(loft([(0.055, 0.135, 0.15, 0, 0.004), (0.15, 0.162, 0.175)], seg=10, arc=(PI * -0.1, PI * 1.1)), 0.01), 'accent')], ao=0.4)
    part('upper_arm', [(sphere(0.084, X(scale=(1, 0.9, 1)), 12, 8), 'top'),
                       (sub(loft([(0.03, 0.07, 0.07), (-0.1, 0.075, 0.077), (-0.25, 0.064, 0.066), (-0.35, 0.056, 0.058)], seg=10)), 'top')])
    part('forearm', [(sub(loft([(0.03, 0.058, 0.06), (-0.1, 0.058, 0.06), (-0.22, 0.05, 0.053), (-0.25, 0.048, 0.051)], seg=10)), 'top'),
                     (sub(loft([(-0.2, 0.04, 0.044), (-0.285, 0.036, 0.04)], seg=8)), 'skin'),
                     (bev(loft([(-0.17, 0.057, 0.06), (-0.245, 0.053, 0.056)], seg=12), 0.006), 'accent'),
                     (sub(loft([(-0.265, 0.03, 0.04), (-0.32, 0.034, 0.052), (-0.37, 0.03, 0.048), (-0.405, 0.016, 0.03)], seg=8)), 'skin'),
                     (sphere(0.02, X((0, -0.325, 0.056), scale=(0.8, 1.6, 0.9)), 6, 5), 'skin')])
    part('thigh', [(sub(loft([(0.03, 0.09, 0.095), (-0.1, 0.096, 0.1), (-0.3, 0.078, 0.082), (-0.47, 0.066, 0.07)], seg=10)), 'bottom')])
    part('shin', [(sub(loft([(0.03, 0.068, 0.072), (-0.12, 0.07, 0.074, 0, -0.006), (-0.3, 0.052, 0.056)], seg=10)), 'bottom'),
                  (sub(loft([(-0.16, 0.08, 0.084), (-0.2, 0.075, 0.079), (-0.38, 0.066, 0.07), (-0.43, 0.07, 0.08, 0, 0.01)], seg=10)), 'boot'),
                  (torus(0.08, 0.016, 12, 5, X((0, -0.17, 0), scale=(1, 1, 1.05))), 'boot'),
                  (sub(loft([(-0.09, 0.05, 0.035, 0, -0.432), (-0.02, 0.066, 0.046, 0, -0.426), (0.1, 0.067, 0.04, 0, -0.434), (0.17, 0.056, 0.03, 0, -0.443), (0.205, 0.03, 0.018, 0, -0.452)], seg=10, axis='z')), 'boot'),
                  (bev(box(0.125, 0.02, 0.28, X((0, -0.474, 0.052))), 0.008), 'dark')])
    ck = sub(loft([(0.565, 0.12, 0.095, 0, 0.0), (0.48, 0.245, 0.145, 0, -0.01), (0.2, 0.275, 0.195, 0, -0.03), (-0.2, 0.33, 0.265, 0, -0.06), (-0.64, 0.4, 0.335, 0, -0.1)], seg=14, arc=(PI * 0.86, PI * 2.14)))
    warp(ck, lambda p: Vector((p.x, p.y + (0.035 * math.sin(math.atan2(p.z, p.x) * 7) if p.y < -0.5 else 0), p.z)))
    part('cloak', [(disp(ck, 0.018, 5.0), 'cloak'), (sphere(0.028, X((0.09, 0.53, 0.1)), 8, 6), 'gold'), (sphere(0.028, X((-0.09, 0.53, 0.1)), 8, 6), 'gold'),
                   (bev(box(0.18, 0.02, 0.014, X((0, 0.53, 0.108))), 0.005), 'gold')], ao=0.5)
    rb = sub(loft([(0.06, 0.188, 0.132), (-0.2, 0.225, 0.172), (-0.55, 0.29, 0.24), (-0.9, 0.36, 0.31)], seg=16, caps=(False, False)))
    part('robe', [(disp(rb, 0.02, 4.0), 'top'), (bev(loft([(-0.86, 0.362, 0.312), (-0.9, 0.366, 0.316)], seg=16, caps=(False, False)), 0.004), 'accent')], ao=0.5)
    part('apron', [(solid(sub(loft([(0.42, 0.11, 0.135), (0.1, 0.165, 0.128), (-0.1, 0.195, 0.14), (-0.5, 0.2, 0.155)], seg=8, arc=(PI * 0.12, PI * 0.88))), 0.012), 'leather'),
                   (bev(box(0.12, 0.09, 0.02, X((0, 0.02, 0.145))), 0.006), 'leather')], ao=0.5)

# ═══════════════════════════════ 인간형 v2: 7.5등신 체형 ═══════════════════════════════
# 관절(게임 리그와 동일): 골반 0.98 → 척추 +0.08 → 어깨 (±0.19, +0.44) → 팔꿈치 -0.29 → 손 -0.31, 목 +0.52, 고관절 (±0.085, -0.04) → 무릎 -0.46 → 바닥 -0.48
def humanoid2():
    part('pelvis', [
        (sub(loft([(-0.17, 0.05, 0.06), (-0.11, 0.135, 0.1, 0, -0.006), (-0.03, 0.158, 0.112, 0, -0.01), (0.05, 0.15, 0.104), (0.1, 0.142, 0.098)], seg=14)), 'bottom'),
        (solid(sub(loft([(0.07, 0.152, 0.106), (-0.02, 0.17, 0.122, 0, -0.004), (-0.11, 0.188, 0.136, 0, -0.006), (-0.15, 0.194, 0.14, 0, -0.006)], seg=16, caps=(False, False))), 0.012), 'top'),
        (loft([(-0.118, 0.196, 0.142, 0, -0.006), (-0.15, 0.198, 0.144, 0, -0.006)], seg=16, caps=(False, False)), 'accent'),
        (bev(loft([(0.03, 0.166, 0.118), (0.085, 0.162, 0.115)], seg=16), 0.006), 'leather'),
        (bev(box(0.06, 0.056, 0.02, X((0, 0.058, 0.118))), 0.006), 'metal'),
        (bev(box(0.075, 0.09, 0.045, X((0.125, 0.0, 0.07), (0, 0.6, 0))), 0.012), 'leather'), (box(0.079, 0.02, 0.049, X((0.125, 0.03, 0.07), (0, 0.6, 0))), 'accent'),
    ])
    part('torso', [
        (sub(loft([(-0.1, 0.15, 0.104), (0.0, 0.142, 0.098), (0.09, 0.146, 0.098, 0, 0.004), (0.2, 0.17, 0.112, 0, 0.012), (0.31, 0.192, 0.124, 0, 0.018), (0.39, 0.2, 0.116, 0, 0.008), (0.44, 0.175, 0.098, 0, 0.0), (0.485, 0.11, 0.08, 0, -0.004), (0.52, 0.062, 0.064, 0, -0.006)], seg=16)), 'top'),
        (torus(0.062, 0.01, 14, 5, X((0, 0.512, -0.004), (0.2, 0, 0), (1, 1, 1.05))), 'accent'),
        (sub(loft([(0.5, 0.03, 0.012, 0, 0.06), (0.44, 0.02, 0.01, 0, 0.083), (0.39, 0.004, 0.006, 0, 0.108)], seg=6)), 'skin'),
        # 가슴을 가로지르는 가죽 멜빵과 버클
        (solid(band(sub(loft([(0.5, 0.1, 0.085, 0, -0.004), (0.45, 0.176, 0.101, 0, 0.0), (0.39, 0.204, 0.12, 0, 0.008), (0.31, 0.196, 0.128, 0, 0.018), (0.2, 0.174, 0.116, 0, 0.012), (0.09, 0.15, 0.102, 0, 0.004), (0.0, 0.147, 0.103)], seg=24, caps=(False, False))),
                    (0.13, 0.44, 0), (0.823, -0.569, 0), 0.028), 0.008), 'leather'),
        (bev(box(0.05, 0.05, 0.014, X((0.0, 0.255, 0.142), (0, 0, 0.6))), 0.006, 1), 'metal'),
    ])
    part('head', [
        (loft([(-0.07, 0.052, 0.054, 0, -0.012), (0.08, 0.046, 0.05, 0, -0.004)], seg=10), 'skin'),
        (sub(loft([(0.03, 0.026, 0.03, 0, 0.04), (0.055, 0.054, 0.066, 0, 0.014), (0.1, 0.072, 0.086, 0, 0.005), (0.15, 0.081, 0.095, 0, 0.0), (0.2, 0.086, 0.101, 0, -0.004), (0.25, 0.084, 0.101, 0, -0.008), (0.292, 0.066, 0.082, 0, -0.01), (0.314, 0.03, 0.04, 0, -0.01)], seg=16)), 'skin'),
        (sub(loft([(0.2, 0.011, 0.012, 0, 0.094), (0.165, 0.014, 0.02, 0, 0.1), (0.14, 0.019, 0.026, 0, 0.1), (0.128, 0.012, 0.014, 0, 0.096)], seg=6)), 'skin'),      # 코
        (sub(box(0.15, 0.022, 0.03, X((0, 0.214, 0.086)))), 'skin'),                                                                                              # 눈썹뼈
        (sub(box(0.07, 0.03, 0.03, X((0, 0.096, 0.08)))), 'skin'),                                                                                                # 입가
        (sphere(0.02, X((0.086, 0.165, -0.004), (0, 0.3, 0), (0.4, 1.25, 0.8)), 8, 6), 'skin'), (sphere(0.02, X((-0.086, 0.165, -0.004), (0, -0.3, 0), (0.4, 1.25, 0.8)), 8, 6), 'skin'),
        (sphere(0.016, X((0.036, 0.192, 0.083), scale=(1.15, 0.62, 0.5)), 8, 5), 'eyewhite'), (sphere(0.016, X((-0.036, 0.192, 0.083), scale=(1.15, 0.62, 0.5)), 8, 5), 'eyewhite'),
        (sphere(0.0085, X((0.036, 0.192, 0.089), scale=(1, 1, 0.5)), 8, 5), 'eye'), (sphere(0.0085, X((-0.036, 0.192, 0.089), scale=(1, 1, 0.5)), 8, 5), 'eye'),
        (box(0.04, 0.005, 0.01, X((0.036, 0.203, 0.09))), 'eye'), (box(0.04, 0.005, 0.01, X((-0.036, 0.203, 0.09))), 'eye'),                                          # 속눈썹 선
        (bev(box(0.046, 0.009, 0.014, X((0.04, 0.222, 0.094), (0, 0, 0.16))), 0.003, 1), 'hair'), (bev(box(0.046, 0.009, 0.014, X((-0.04, 0.222, 0.094), (0, 0, -0.16))), 0.003, 1), 'hair'),
        (box(0.036, 0.006, 0.01, X((0, 0.099, 0.094))), 'lip'),
    ], ao=0.6, ao_dist=0.12)
    def cap():
        h = ico(1.0, 3, X((0, 0.212, -0.014), scale=(0.097, 0.112, 0.115)))
        cut(h, lambda p: (p.z > 0.062 and p.y < 0.262) or p.y < 0.125 or (p.z > -0.005 and p.y < 0.19))
        return disp(h, 0.003, 26.0, 2.0)
    def tuft(base, rot, ln, w, th=0.45):
        return sub(cone(w, 0.0, ln, 5, X(base, rot) @ X((0, ln / 2, 0), scale=(1, 1, th))))
    fringe = lambda: [(tuft((x, 0.288, 0.066), (2.05 + abs(x) * 3, 0, z), 0.085, 0.034), 'hair') for x, z in ((-0.058, -0.5), (-0.03, -0.2), (0.0, 0.15), (0.03, 0.35), (0.058, 0.6))]
    crown = lambda: [(tuft((x, 0.3, z), (rx, 0, rz), 0.09, 0.04, 0.6), 'hair') for x, z, rx, rz in ((0.02, -0.02, -1.0, -0.3), (-0.035, 0.0, -0.8, 0.5), (0.04, 0.03, 0.4, -0.7), (-0.01, -0.06, -1.5, 0.1), (0.0, 0.04, 0.9, 0.2))]
    nape = lambda: [(tuft((x, 0.15, -0.1), (-2.75, 0, x * 4), 0.085, 0.036), 'hair') for x in (-0.05, -0.017, 0.017, 0.05)]
    part('hair_short', [(cap(), 'hair')] + fringe() + crown() + nape(), ao=0.55, ao_dist=0.1)
    part('hair_long', [(cap(), 'hair')] + fringe() + crown() + [
        (disp(sub(loft([(0.24, 0.088, 0.05, 0, -0.068), (0.1, 0.098, 0.05, 0, -0.082), (-0.03, 0.105, 0.045, 0, -0.092), (-0.16, 0.092, 0.035, 0, -0.1), (-0.26, 0.05, 0.016, 0, -0.1)], seg=10)), 0.008, 18.0), 'hair'),
        (sub(loft([(0.2, 0.02, 0.034, 0.088, 0.02), (0.06, 0.02, 0.03, 0.094, 0.03), (-0.06, 0.017, 0.024, 0.1, 0.05), (-0.15, 0.006, 0.01, 0.1, 0.062)], seg=6)), 'hair'),
        (sub(loft([(0.2, 0.02, 0.034, -0.088, 0.02), (0.06, 0.02, 0.03, -0.094, 0.03), (-0.06, 0.017, 0.024, -0.1, 0.05), (-0.15, 0.006, 0.01, -0.1, 0.062)], seg=6)), 'hair'),
    ], ao=0.55, ao_dist=0.1)
    part('beard', [
        (disp(sub(loft([(0.15, 0.084, 0.098, 0, 0.0), (0.1, 0.078, 0.094, 0, 0.004), (0.055, 0.06, 0.076, 0, 0.012), (0.015, 0.034, 0.04, 0, 0.036), (-0.02, 0.012, 0.014, 0, 0.044)], seg=12, arc=(-0.25, PI + 0.25))), 0.006, 30.0), 'hair'),
        (bev(box(0.064, 0.012, 0.016, X((0, 0.118, 0.094))), 0.004, 1), 'hair'),
    ], ao=0.5, ao_dist=0.1)
    # 팔: 삼각근 → 이두 → 팔꿈치, 소매·팔 보호대·손
    part('upper_arm', [
        (sub(loft([(0.066, 0.018, 0.02, -0.01), (0.05, 0.05, 0.05, 0.002), (0.012, 0.066, 0.066, 0.01), (-0.07, 0.058, 0.064, 0.007, 0.004), (-0.16, 0.05, 0.055, 0.002, 0.002), (-0.25, 0.043, 0.046), (-0.31, 0.041, 0.043)], seg=12)), 'top'),
    ])
    part('forearm', [
        (sub(loft([(0.03, 0.044, 0.046), (-0.05, 0.047, 0.05), (-0.085, 0.045, 0.048)], seg=10)), 'top'),
        (loft([(-0.062, 0.0475, 0.0505), (-0.088, 0.0465, 0.0495)], seg=12), 'accent'),
        (sub(loft([(-0.06, 0.038, 0.041), (-0.14, 0.037, 0.04), (-0.25, 0.027, 0.031)], seg=8)), 'skin'),
        (sub(loft([(-0.115, 0.042, 0.045), (-0.17, 0.04, 0.043), (-0.235, 0.032, 0.036)], seg=10, sq=0.85)), 'leather'),
        (bev(box(0.03, 0.014, 0.01, X((0.0, -0.15, 0.044))), 0.003, 1), 'metal'), (bev(box(0.03, 0.014, 0.01, X((0.0, -0.2, 0.04))), 0.003, 1), 'metal'),
        (sub(loft([(-0.245, 0.02, 0.03), (-0.285, 0.022, 0.04, 0, 0.004), (-0.33, 0.021, 0.04, 0, 0.008)], seg=8, sq=0.7)), 'skin'),                                  # 손바닥
        (sub(loft([(-0.325, 0.019, 0.036, 0, 0.008), (-0.365, 0.018, 0.032, 0, 0.018), (-0.395, 0.014, 0.024, 0, 0.034), (-0.4, 0.01, 0.016, 0, 0.05)], seg=8, sq=0.7)), 'skin'),  # 말아 쥔 손가락
        (sub(loft([(-0.275, 0.011, 0.012, 0, 0.04), (-0.315, 0.011, 0.012, -0.004, 0.056), (-0.35, 0.007, 0.008, -0.008, 0.058)], seg=6)), 'skin'),                 # 엄지
    ])
    part('thigh', [(sub(loft([(0.05, 0.08, 0.088), (-0.05, 0.086, 0.094, 0.004), (-0.19, 0.077, 0.086, 0.002, 0.004), (-0.34, 0.062, 0.067), (-0.43, 0.054, 0.058), (-0.48, 0.052, 0.055)], seg=12)), 'bottom')])
    part('shin', [
        (sub(loft([(0.03, 0.054, 0.057), (-0.03, 0.055, 0.06, 0, 0.006), (-0.1, 0.053, 0.058)], seg=10)), 'bottom'),
        (sub(loft([(-0.07, 0.064, 0.068), (-0.1, 0.06, 0.066, 0, -0.004), (-0.17, 0.058, 0.066, 0, -0.012), (-0.3, 0.045, 0.05, 0, -0.004), (-0.4, 0.04, 0.046), (-0.445, 0.044, 0.052, 0, 0.004)], seg=12)), 'boot'),
        (torus(0.064, 0.012, 12, 5, X((0, -0.078, 0), scale=(1, 1, 1.06))), 'boot'),
        (bev(box(0.03, 0.02, 0.01, X((0.0, -0.2, 0.062))), 0.003, 1), 'metal'), (bev(box(0.03, 0.02, 0.01, X((0.0, -0.3, 0.052))), 0.003, 1), 'metal'),
        (sub(loft([(-0.075, 0.036, 0.03, 0, -0.44), (-0.02, 0.047, 0.04, 0, -0.432), (0.07, 0.05, 0.036, 0, -0.44), (0.14, 0.046, 0.027, 0, -0.448), (0.185, 0.03, 0.018, 0, -0.455)], seg=10, axis='z')), 'boot'),
        (bev(box(0.098, 0.018, 0.255, X((0, -0.471, 0.052))), 0.007, 1), 'dark'), (bev(box(0.08, 0.016, 0.06, X((0, -0.468, -0.045))), 0.006, 1), 'dark'),
    ])
    ck = sub(loft([(0.5, 0.1, 0.08, 0, 0.0), (0.44, 0.218, 0.125, 0, -0.006), (0.2, 0.236, 0.168, 0, -0.03), (-0.2, 0.275, 0.215, 0, -0.06), (-0.7, 0.33, 0.27, 0, -0.1)], seg=16, arc=(PI * 0.9, PI * 2.1)))
    warp(ck, lambda p: Vector((p.x, p.y + (0.04 * math.sin(math.atan2(p.z, p.x) * 7) if p.y < -0.55 else 0), p.z)))
    part('cloak', [(disp(ck, 0.016, 6.0), 'cloak'), (solid(loft([(0.52, 0.085, 0.085), (0.47, 0.17, 0.11), (0.43, 0.222, 0.13)], seg=16, caps=(False, False)), 0.012), 'cloak'),
                   (sphere(0.022, X((0.05, 0.455, 0.118)), 8, 6), 'gold'), (sphere(0.022, X((-0.05, 0.455, 0.118)), 8, 6), 'gold'), (bev(box(0.1, 0.014, 0.012, X((0, 0.455, 0.124))), 0.004, 1), 'gold')], ao=0.5)
    rb = sub(loft([(0.06, 0.162, 0.116), (-0.2, 0.195, 0.15), (-0.55, 0.245, 0.205), (-0.93, 0.3, 0.26)], seg=16, caps=(False, False)))
    warp(rb, lambda p: Vector((p.x * (1 + 0.04 * math.sin(math.atan2(p.z, p.x) * 9) * min(1, -p.y)), p.y, p.z * (1 + 0.04 * math.sin(math.atan2(p.z, p.x) * 9) * min(1, max(0, -p.y))))) if p.y < 0 else p)
    part('robe', [(rb, 'top'), (bev(loft([(-0.88, 0.302, 0.262), (-0.93, 0.308, 0.268)], seg=16, caps=(False, False)), 0.004), 'accent')], ao=0.5)
    part('apron', [(solid(sub(loft([(0.36, 0.1, 0.138, 0, 0.008), (0.1, 0.15, 0.108), (-0.02, 0.16, 0.118), (-0.2, 0.18, 0.14), (-0.5, 0.185, 0.15)], seg=8, arc=(PI * 0.14, PI * 0.86))), 0.01), 'leather'),
                   (bev(box(0.1, 0.07, 0.016, X((0, -0.08, 0.132))), 0.005, 1), 'leather')], ao=0.5)

def weapons():
    # 검: 능선이 선 양날 검신(길이 1 기준) + 손잡이(가드·가죽 감개·폼멜)
    part('wpn_blade', [(loft([(0.0, 0.046, 0.011), (0.05, 0.05, 0.012), (0.78, 0.04, 0.01), (0.93, 0.028, 0.008), (1.0, 0.002, 0.002)], seg=4), 'blade'),
                       (box(0.012, 0.62, 0.026, X((0, 0.36, 0))), 'fuller')], flat=True, ao=0)
    hilt = [(loft([(-0.115, 0.019, 0.016), (-0.02, 0.022, 0.018), (0.1, 0.019, 0.016)], seg=8), 'grip')] + [(torus(0.021, 0.005, 8, 4, X((0, y, 0), scale=(1, 1, 0.85))), 'grip') for y in (-0.08, -0.04, 0.0, 0.04, 0.08)]
    hilt += [(sub(sphere(1.0, X((0, -0.14, 0), scale=(0.034, 0.03, 0.026)), 8, 6)), 'guard'), (bev(box(0.3, 0.034, 0.05, X((0, 0.12, 0))), 0.01, 1), 'guard'),
             (bev(box(0.05, 0.06, 0.056, X((0.15, 0.108, 0), (0, 0, 0.35))), 0.01, 1), 'guard'), (bev(box(0.05, 0.06, 0.056, X((-0.15, 0.108, 0), (0, 0, -0.35))), 0.01, 1), 'guard'),
             (bev(box(0.085, 0.04, 0.036, X((0, 0.152, 0))), 0.008, 1), 'guard'), (sphere(0.014, X((0, 0.12, 0.028)), 6, 4), 'gem')]
    part('wpn_hilt', hilt, ao=0)
    part('wpn_katana', [(loft([(0.0, 0.03, 0.009, 0.0), (0.4, 0.029, 0.008, -0.012), (0.8, 0.026, 0.007, -0.05), (0.95, 0.02, 0.006, -0.078), (1.0, 0.002, 0.002, -0.1)], seg=4), 'blade'),
                        (cone(0.062, 0.062, 0.012, 10, X((0, -0.006, 0))), 'guard'), (bev(box(0.05, 0.03, 0.03, X((0, 0.012, 0))), 0.005, 1), 'guard')], flat=True, ao=0)

# ═══════════════════════════════ 몬스터 ═══════════════════════════════
def rock(r, seed, xf=None, detail=3, amp=0.3, ratio=0.45):
    b = ico(r, detail); disp(b, r * amp, 1.5 / r, seed)
    if ratio < 1: b = deci(b, ratio)
    return _fin(b, None) if xf is None else warp(b, lambda p: xf @ p)

def monsters():
    # 늑대 (척추 기준, 정면 +Z)
    part('wolf_body', [
        (sub(loft([(-0.64, 0.1, 0.11, 0, 0.04), (-0.5, 0.2, 0.21, 0, 0.02), (-0.2, 0.24, 0.25, 0, 0.0), (0.15, 0.27, 0.3, 0, -0.02), (0.4, 0.25, 0.29, 0, 0.02), (0.56, 0.17, 0.2, 0, 0.1), (0.68, 0.12, 0.14, 0, 0.15)], seg=12, axis='z')), 'fur'),
        (disp(sub(loft([(-0.5, 0.09, 0.06, 0, 0.19), (0.0, 0.14, 0.08, 0, 0.23), (0.42, 0.17, 0.11, 0, 0.27), (0.66, 0.1, 0.07, 0, 0.27)], seg=8, axis='z')), 0.03, 9.0), 'furdark'),
        (disp(sub(loft([(0.25, 0.2, 0.12, 0, -0.2), (0.48, 0.19, 0.16, 0, -0.12), (0.62, 0.1, 0.1, 0, 0.0)], seg=8, axis='z')), 0.025, 10.0), 'furdark'),
    ], ao=0.6)
    part('wolf_head', [
        (sub(loft([(-0.1, 0.13, 0.13, 0, 0.02), (0.05, 0.158, 0.152, 0, 0.02), (0.18, 0.13, 0.125, 0, 0.0), (0.27, 0.078, 0.072, 0, -0.03), (0.44, 0.056, 0.05, 0, -0.05), (0.51, 0.034, 0.034, 0, -0.056)], seg=10, axis='z')), 'fur'),
        (sub(loft([(0.08, 0.09, 0.03, 0, -0.125), (0.3, 0.05, 0.022, 0, -0.112), (0.46, 0.034, 0.018, 0, -0.1)], seg=8, axis='z')), 'furdark'),
        (sphere(0.03, X((0, -0.04, 0.505)), 8, 6), 'eye'),
        (cone(0.07, 0.0, 0.22, 6, X((0.105, 0.21, -0.01), (-0.22, 0, -0.28), (1, 1, 0.5))), 'furdark'), (cone(0.07, 0.0, 0.22, 6, X((-0.105, 0.21, -0.01), (-0.22, 0, 0.28), (1, 1, 0.5))), 'furdark'),
        (sphere(0.027, X((0.088, 0.065, 0.2), scale=(0.8, 1, 0.6)), 8, 6), 'glow'), (sphere(0.027, X((-0.088, 0.065, 0.2), scale=(0.8, 1, 0.6)), 8, 6), 'glow'),
        (cone(0.0, 0.013, 0.055, 4, X((0.034, -0.092, 0.42))), 'eyewhite'), (cone(0.0, 0.013, 0.055, 4, X((-0.034, -0.092, 0.42))), 'eyewhite'),
        (disp(sub(loft([(-0.14, 0.15, 0.16, 0, 0.0), (-0.02, 0.185, 0.18, 0, 0.0), (0.06, 0.15, 0.14, 0, 0.0)], seg=8, axis='z')), 0.035, 11.0), 'furdark'),
    ], ao=0.6)
    part('wolf_leg_upper', [(sub(loft([(0.07, 0.09, 0.115), (-0.1, 0.076, 0.092), (-0.36, 0.05, 0.056)], seg=8)), 'fur')])
    part('wolf_leg_lower', [(sub(loft([(0.02, 0.048, 0.052), (-0.2, 0.036, 0.04), (-0.28, 0.04, 0.046)], seg=8)), 'furdark'), (sphere(0.056, X((0, -0.295, 0.03), scale=(1, 0.6, 1.4)), 8, 6), 'furdark')])
    part('wolf_tail', [(disp(sub(loft([(-0.3, 0.05, 0.05), (-0.1, 0.105, 0.105), (0.12, 0.09, 0.09), (0.31, 0.02, 0.02)], seg=8)), 0.03, 9.0), 'furdark')])
    # 골렘 / 성식의 수문장
    kw = dict(flat=True, uv=0.45, ao=0.75)
    part('golem_pelvis', [(rock(0.5, 1.0), 'stone'), (rock(0.22, 1.5, X((0.3, 0.2, 0.25))), 'stone'), (rock(0.2, 1.8, X((-0.32, 0.15, -0.2))), 'stone')], **kw)
    part('golem_chest', [(rock(0.85, 2.0, X((0, 0.55, 0), scale=(1.2, 1, 0.9)), 4, 0.28, 0.25), 'stone'), (rock(0.42, 2.4, X((0.72, 1.02, -0.05))), 'stone'), (rock(0.42, 2.9, X((-0.72, 1.02, -0.05))), 'stone'),
                         (rock(0.3, 3.3, X((0.3, 1.25, -0.35))), 'stone'), (rock(0.34, 3.6, X((-0.25, 1.2, -0.4))), 'stone'),
                         (ico(0.27, 1, X((0, 0.6, 0.6), scale=(1, 1.25, 0.7))), 'glow'),
                         (cone(0.11, 0.0, 0.6, 5, X((0.5, 1.5, -0.3), (-0.4, 0, -0.35))), 'glow'), (cone(0.09, 0.0, 0.5, 5, X((-0.45, 1.5, -0.35), (-0.5, 0, 0.3))), 'glow'), (cone(0.07, 0.0, 0.4, 5, X((0.05, 1.45, -0.6), (-0.8, 0, 0))), 'glow')], **kw)
    part('golem_head', [(rock(0.38, 4.0, X((0, 0.1, 0))), 'stone'), (rock(0.2, 4.4, X((0, -0.12, 0.2), scale=(1.3, 0.7, 1))), 'stone'),
                        (box(0.15, 0.06, 0.08, X((0.13, 0.15, 0.31), (0, 0, 0.28))), 'glow'), (box(0.15, 0.06, 0.08, X((-0.13, 0.15, 0.31), (0, 0, -0.28))), 'glow')], **kw)
    part('golem_upper_arm', [(rock(0.42, 5.0), 'stone'), (rock(0.3, 5.5, X((0, -0.55, 0), scale=(0.9, 1.5, 0.9))), 'stone')], **kw)
    part('golem_fist', [(rock(0.46, 6.0, X((0, -0.4, 0), scale=(1, 1.5, 1))), 'stone'), (rock(0.22, 6.3, X((0.12, -0.95, 0.2))), 'stone'), (rock(0.22, 6.6, X((-0.14, -0.95, 0.15))), 'stone'), (rock(0.2, 6.9, X((0, -0.9, -0.2))), 'stone'),
                        (torus(0.4, 0.05, 10, 4, X((0, 0.02, 0))), 'glow')], **kw)
    part('golem_thigh', [(rock(0.32, 7.0, X((0, -0.25, 0), scale=(0.95, 1.15, 0.95))), 'stone')], **kw)
    part('golem_foot', [(rock(0.38, 8.0, X((0, -0.25, 0.06), scale=(0.85, 0.8, 1.05))), 'stone'), (rock(0.2, 8.4, X((0.12, -0.42, 0.36), scale=(1, 0.6, 1))), 'stone'), (rock(0.2, 8.8, X((-0.12, -0.42, 0.36), scale=(1, 0.6, 1))), 'stone')], **kw)
    # 망령
    body = loft([(-1.25, 0.64, 0.64), (-0.7, 0.44, 0.44), (-0.1, 0.31, 0.27), (0.42, 0.37, 0.25), (0.64, 0.2, 0.2)], seg=20, caps=(False, False))
    warp(body, lambda p: Vector((p.x, p.y - (0.3 * (0.5 + 0.5 * math.sin(math.atan2(p.z, p.x) * 10)) if p.y < -1.2 else 0), p.z)))
    hood = ico(0.34, 3, X((0, 0.8, 0.0), scale=(1, 1.1, 1.08))); cut(hood, lambda p: p.z > 0.17 and p.y < 0.98 and abs(p.x) < 0.24)
    part('wraith_body', [(disp(sub(body), 0.05, 3.0), 'cloth'), (solid(hood, 0.02), 'cloth'), (sphere(0.27, X((0, 0.78, 0.0)), 12, 8), 'void'),
                         (sub(cone(0.13, 0.0, 0.4, 6, X((0, 1.08, -0.28), (-1.1, 0, 0)))), 'cloth'),
                         (sphere(0.045, X((0.1, 0.82, 0.25)), 8, 6), 'glow'), (sphere(0.045, X((-0.1, 0.82, 0.25)), 8, 6), 'glow')], ao=0.55)
    sl = loft([(0.06, 0.1, 0.1), (-0.35, 0.13, 0.13), (-0.66, 0.18, 0.17)], seg=10, caps=(True, False))
    warp(sl, lambda p: Vector((p.x, p.y - (0.14 * (0.5 + 0.5 * math.sin(math.atan2(p.z, p.x) * 5)) if p.y < -0.6 else 0), p.z)))
    part('wraith_arm', [(disp(sub(sl), 0.02, 6.0), 'cloth')], ao=0.5)
    part('wraith_claw', [(cone(0.0, 0.024, 0.5, 4, X((math.sin(a) * 0.09, -0.22, 0.02 + math.cos(a) * 0.05), (0.25 * math.cos(a), 0, -0.3 * math.sin(a)))), 'glow') for a in (-1.2, -0.4, 0.4, 1.2)], ao=0)

# ═══════════════════════════════ 자연물 ═══════════════════════════════
def branch(base, rot, length, r):
    return cone(r, r * 0.25, length, 5, X(base, rot) @ X((0, length / 2, 0)))

def nature():
    trunk = sub(loft([(-0.3, 0.4, 0.4), (0.25, 0.27, 0.27), (1.5, 0.2, 0.2, 0.05, 0.02), (3.5, 0.165, 0.165, -0.05, 0.07), (5.5, 0.12, 0.12, 0.07, -0.03), (7.2, 0.07, 0.07, 0.0, 0.03), (8.3, 0.02, 0.02, -0.06, 0)], seg=8))
    br = [branch((0.02, 4.6, 0.04), (0.0, 0.0, -0.85), 1.7, 0.07), branch((-0.03, 5.3, 0.05), (0.0, 0.0, 0.95), 1.6, 0.065), branch((0.04, 5.9, -0.02), (0.9, 0.0, 0.1), 1.5, 0.06),
          branch((0.03, 6.4, 0.0), (-0.85, 0.0, -0.15), 1.4, 0.055), branch((0.0, 6.9, 0.02), (0.3, 0.0, -0.6), 1.2, 0.045)]
    roots = [cone(0.16, 0.05, 0.75, 5, X((math.cos(a) * 0.3, 0.1, math.sin(a) * 0.3), (math.sin(a) * 1.1, 0, -math.cos(a) * 1.1))) for a in (0.3, 1.9, 3.4, 4.9)]
    part('tree_birch_trunk', [(trunk, 'bark')] + [(b, 'bark') for b in br + roots], uv=0.3, ao=0.5, ao_dist=1.2)
    blobs = [(0.0, 8.0, 0.0, 1.5), (1.4, 7.0, 0.3, 1.25), (-1.3, 7.3, -0.2, 1.3), (0.2, 7.0, 1.4, 1.15), (-0.1, 7.2, -1.35, 1.2), (1.7, 5.8, -0.6, 0.9), (-1.7, 6.0, 0.7, 0.95), (0.6, 5.9, -1.5, 0.8), (-0.3, 9.1, 0.2, 0.95), (-0.9, 5.7, 1.5, 0.75)]
    part('tree_birch_leaves', [(deci(disp(ico(r, 3, X((x, y, z), scale=(1, 0.82, 1))), r * 0.32, 1.5 / r, i * 1.3), 0.3), 'leaf') for i, (x, y, z, r) in enumerate(blobs)], flat=True, ao=0.8, ao_dist=2.2)
    part('tree_pine_trunk', [(loft([(-0.3, 0.42, 0.42), (0.3, 0.3, 0.3), (4.0, 0.2, 0.2, 0.04, 0.02), (9.6, 0.03, 0.03)], seg=7), 'barkdark')] +
         [(cone(0.15, 0.04, 0.7, 5, X((math.cos(a) * 0.3, 0.1, math.sin(a) * 0.3), (math.sin(a) * 1.1, 0, -math.cos(a) * 1.1))), 'barkdark') for a in (0.8, 2.6, 4.4)], uv=0.3, ao=0.5, ao_dist=1.2)
    tiers = []
    for i in range(7):
        k = i / 6; y0 = 2.0 + i * 1.15; rad = 2.55 - k * 1.95; h = 1.9 - k * 0.5; bm = bmesh.new(); n = 9
        top = bm.verts.new(T(Vector((0, y0 + h, 0)))); mid = bm.verts.new(T(Vector((0, y0 + 0.28, 0)))); rim = []
        for j in range(n * 2):
            a = 2 * PI * j / (n * 2) + i * 0.7; out = j % 2 == 0; rr = rad * (1.0 if out else 0.66) * (0.9 + 0.2 * noise.noise(Vector((i * 3.1, j * 1.7, 0.5))))
            rim.append(bm.verts.new(T(Vector((math.cos(a) * rr, y0 - (0.32 if out else 0.0), math.sin(a) * rr)))))
        for j in range(n * 2): a, b = rim[j], rim[(j + 1) % (n * 2)]; bm.faces.new((top, a, b)); bm.faces.new((mid, b, a))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces); tiers.append((bm, 'pine'))
    part('tree_pine_leaves', tiers, flat=True, ao=0.8, ao_dist=2.5)
    for i in range(3):
        part(f'rock_{i}', [(rock(1.0, 20.0 + i * 3.7, None, 3, 0.34, 0.5), 'rock')] + ([(rock(0.5, 31.0 + i, X((0.75, -0.35, 0.4)), 3, 0.3, 0.4), 'rock')] if i else []), flat=True, uv=0.5, ao=0.7)

# ═══════════════════════════════ 소품 ═══════════════════════════════
def props():
    staves = sub(loft([(0.0, 0.44, 0.44), (0.1, 0.5, 0.5), (0.55, 0.575, 0.575), (1.0, 0.5, 0.5), (1.1, 0.44, 0.44)], seg=16, caps=(True, False)))
    warp(staves, lambda p: Vector((p.x * (1 - 0.018 * (0.5 + 0.5 * math.cos(math.atan2(p.z, p.x) * 12))), p.y, p.z * (1 - 0.018 * (0.5 + 0.5 * math.cos(math.atan2(p.z, p.x) * 12))))))
    part('prop_barrel', [(staves, 'wood'), (cone(0.44, 0.44, 0.03, 16, X((0, 1.03, 0))), 'wooddark'),
                         (bev(loft([(0.22, 0.545, 0.545), (0.3, 0.558, 0.558)], seg=16, caps=(False, False)), 0.004), 'iron'), (bev(loft([(0.8, 0.558, 0.558), (0.88, 0.545, 0.545)], seg=16, caps=(False, False)), 0.004), 'iron'),
                         (cone(0.04, 0.035, 0.08, 6, X((0.57, 0.55, 0), (0, 0, PI / 2))), 'wooddark')], uv=0.5, ao=0.75)
    cr = [(bev(box(1.12, 1.12, 1.12, X((0, 0.6, 0))), 0.01), 'wood')]
    for sx in (-1, 1):
        for sz in (-1, 1): cr.append((bev(box(0.14, 1.24, 0.14, X((sx * 0.55, 0.6, sz * 0.55))), 0.012), 'wooddark'))
        for sy in (0.08, 1.12):
            cr.append((bev(box(0.14, 0.14, 1.0, X((sx * 0.55, sy, 0))), 0.012), 'wooddark')); cr.append((bev(box(1.0, 0.14, 0.14, X((0, sy, sx * 0.55))), 0.012), 'wooddark'))
        cr.append((bev(box(1.36, 0.1, 0.05, X((0, 0.6, sx * 0.575), (0, 0, sx * PI / 4))), 0.008), 'wooddark')); cr.append((bev(box(0.05, 0.1, 1.36, X((sx * 0.575, 0.6, 0), (sx * PI / 4, 0, 0))), 0.008), 'wooddark'))
    part('prop_crate', cr, uv=0.5, ao=0.8)
    bn = []
    for i in range(3): bn.append((bev(box(1.9, 0.05, 0.16, X((0, 0.5, -0.18 + i * 0.18))), 0.012), 'wood'))
    for i in range(2): bn.append((bev(box(1.9, 0.17, 0.045, X((0, 0.74 + i * 0.2, -0.3 - i * 0.04), (-0.2, 0, 0))), 0.012), 'wood'))
    for sx in (-1, 1):
        bn.append((bev(box(0.06, 0.5, 0.07, X((sx * 0.82, 0.25, 0.2))), 0.012), 'iron')); bn.append((bev(box(0.06, 1.0, 0.07, X((sx * 0.82, 0.5, -0.29), (-0.16, 0, 0))), 0.012), 'iron'))
        bn.append((bev(box(0.06, 0.06, 0.56, X((sx * 0.82, 0.46, -0.04))), 0.012), 'iron')); bn.append((sub(box(0.08, 0.05, 0.5, X((sx * 0.82, 0.72, -0.02)))), 'iron'))
        bn.append((bev(box(0.05, 0.24, 0.05, X((sx * 0.82, 0.6, 0.2))), 0.01), 'iron'))
    part('prop_bench', bn, uv=0.5, ao=0.8)
    lp = [(bev(cone(0.4, 0.3, 0.3, 8, X((0, 0.15, 0))), 0.03), 'rock'), (bev(cone(0.24, 0.14, 0.5, 8, X((0, 0.55, 0))), 0.02), 'iron'),
          (loft([(0.8, 0.1, 0.1), (2.2, 0.07, 0.07), (4.1, 0.055, 0.055)], seg=8), 'iron'), (torus(0.105, 0.03, 10, 5, X((0, 0.85, 0))), 'iron'), (torus(0.08, 0.025, 10, 5, X((0, 2.3, 0))), 'iron'),
          (sphere(0.08, X((0, 4.14, 0)), 8, 6), 'iron')]
    for i in range(8):  # 백조목 팔
        a0 = i / 8 * PI * 0.55; a1 = (i + 1) / 8 * PI * 0.55; x0, y0 = 0.62 - 0.62 * math.cos(a0), 3.55 + 0.6 * math.sin(a0); x1, y1 = 0.62 - 0.62 * math.cos(a1), 3.55 + 0.6 * math.sin(a1)
        ln = math.hypot(x1 - x0, y1 - y0); lp.append((cone(0.032, 0.032, ln * 1.08, 6, X(((x0 + x1) / 2, (y0 + y1) / 2, 0), (0, 0, math.atan2(y1 - y0, x1 - x0) - PI / 2))), 'iron'))
    lp += [(cone(0.012, 0.012, 0.16, 4, X((0.62, 4.03, 0))), 'iron'), (bev(cone(0.05, 0.3, 0.2, 6, X((0.62, 3.9, 0))), 0.01), 'iron'), (sphere(0.04, X((0.62, 4.02, 0)), 6, 4), 'iron'),
           (cone(0.13, 0.2, 0.46, 6, X((0.62, 3.58, 0))), 'glow'), (bev(cone(0.16, 0.13, 0.06, 6, X((0.62, 3.33, 0))), 0.01), 'iron'), (cone(0.0, 0.05, 0.1, 6, X((0.62, 3.26, 0))), 'iron')]
    for i in range(6): a = i / 6 * 2 * PI + PI / 6; lp.append((cone(0.012, 0.012, 0.5, 4, X((0.62 + math.cos(a) * 0.185, 3.58, math.sin(a) * 0.185), (math.sin(a) * 0.15, 0, -math.cos(a) * 0.15))), 'iron'))
    part('prop_lamp', lp, uv=0.5, ao=0.6, ao_dist=0.5)

# ═══════════════════════════════ 건물 부품 ═══════════════════════════════
def prism(poly, x0, x1, xf=None):
    """(z, y) 단면 다각형을 x축으로 밀어낸 기둥"""
    bm = bmesh.new(); xf = xf or I4
    a = [bm.verts.new(T(xf @ Vector((x0, y, z)))) for z, y in poly]; b = [bm.verts.new(T(xf @ Vector((x1, y, z)))) for z, y in poly]; n = len(poly)
    for i in range(n): j = (i + 1) % n; bm.faces.new((a[i], a[j], b[j], b[i]))
    bm.faces.new(a); bm.faces.new(list(reversed(b))); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); return bm

def buildings():
    # 박공지붕(단위 크기: 용마루 x축 길이 1, 깊이 1, 높이 1 → 게임에서 크기에 맞춰 늘린다). 기와 단이 계단처럼 겹친다.
    P = lambda t, sgn: (sgn * 0.5 * (1 - t), t); Tn = (0.05, 0.03); n = 7; roof = []
    for sgn in (1, -1):
        off = lambda p, k: (p[0] + sgn * Tn[0] * k, p[1] + Tn[1] * k)
        for i in range(n):
            t0 = -0.05 if i == 0 else i / n; t1 = (i + 1) / n
            roof.append((prism([P(t0, sgn), off(P(t0, sgn), 1.7), off(P(t1, sgn), 1.0), P(t1, sgn)], -0.5, 0.5), 'roof'))
        for x0, x1 in ((-0.512, -0.497), (0.497, 0.512)):
            roof.append((prism([off(P(-0.06, sgn), -0.25), off(P(-0.06, sgn), 1.75), off(P(1, sgn), 1.4), off(P(1, sgn), -0.25)], x0, x1), 'wood'))
        for k in range(11): roof.append((box(0.012, 0.035, 0.07, X((-0.46 + k * 0.092, -0.03, sgn * 0.465))), 'wood'))
    roof.append((box(1.03, 0.05, 0.045, X((0, 1.045, 0))), 'wood'))
    part('bld_roof', roof, flat=True, ao=0.55, ao_dist=0.25)
    part('bld_gable_fill', [(prism([(-0.5, 0), (0.5, 0), (0, 1)], -0.5, 0.5), 'wall')] +
         [(box(0.012, 0.93, 0.035, X((sx * 0.5, 0.465, 0))), 'wood') for sx in (-1, 1)] + [(box(0.012, 0.05, 0.5, X((sx * 0.5, 0.47, 0))), 'wood') for sx in (-1, 1)] +
         [(box(0.012, 0.6, 0.03, X((sx * 0.5, 0.22, sz * 0.2), (sz * 0.5, 0, 0))), 'wood') for sx in (-1, 1) for sz in (-1, 1)], flat=True, ao=0.4, ao_dist=0.3)
    # 창(유리 0.9×1.2 기준. 유리는 게임이 따로 그린다): 창틀·창살·돌 창대·덧문
    win = [(box(1.14, 0.12, 0.17, X((0, 0.66, 0.085))), 'wood'), (box(1.14, 0.12, 0.17, X((0, -0.66, 0.085))), 'wood'), (box(0.12, 1.2, 0.17, X((0.51, 0, 0.085))), 'wood'), (box(0.12, 1.2, 0.17, X((-0.51, 0, 0.085))), 'wood'),
           (box(0.05, 1.2, 0.04, X((0, 0, 0.13))), 'wood'), (box(0.9, 0.05, 0.04, X((0, 0.16, 0.13))), 'wood'), (bev(box(1.34, 0.12, 0.2, X((0, 0.79, 0.1))), 0.02, 1), 'wood'),
           (bev(box(1.44, 0.11, 0.34, X((0, -0.765, 0.15))), 0.025, 1), 'stone')]
    for sx in (-1, 1):
        win.append((box(0.4, 1.22, 0.05, X((sx * 0.79, 0, 0.045))), 'shutter'))
        for y in (-0.4, 0.4): win.append((box(0.4, 0.08, 0.02, X((sx * 0.79, y, 0.08))), 'wood'))
        for k in range(3): win.append((box(0.012, 1.22, 0.012, X((sx * (0.69 + k * 0.1), 0, 0.072))), 'dark'))
    part('bld_window', win, flat=True, ao=0.6, ao_dist=0.4)
    # 문(1.5×2.4 기준, 원점 = 바닥·벽면): 아치 돌테, 널문, 철띠, 고리 손잡이, 디딤돌
    door = [(bev(box(0.32, 2.4, 0.32, X((sx * 0.92, 1.2, 0.1))), 0.03, 1), 'stone') for sx in (-1, 1)]
    for i in range(7):
        a = PI * (i + 0.5) / 7; door.append((bev(box(0.44, 0.36, 0.34 if i != 3 else 0.42, X((math.cos(a) * 0.92, 2.4 + math.sin(a) * 0.92, 0.1), (0, 0, a - PI / 2))), 0.03, 1), 'stone'))
    door += [(box(1.52, 2.4, 0.12, X((0, 1.2, 0.08))), 'door'), (cone(0.76, 0.76, 0.12, 18, X((0, 2.4, 0.08), (PI / 2, 0, 0))), 'door'),
             (box(1.44, 0.1, 0.02, X((0, 0.55, 0.15))), 'iron'), (box(1.44, 0.1, 0.02, X((0, 1.95, 0.15))), 'iron'), (torus(0.09, 0.02, 12, 5, X((0.45, 1.2, 0.17), (PI / 2, 0, 0))), 'gold'), (sphere(0.035, X((0.45, 1.3, 0.16)), 6, 4), 'gold'),
             (bev(box(2.5, 0.2, 0.95, X((0, 0.1, 0.45))), 0.04, 1), 'stone'), (bev(box(2.0, 0.12, 0.5, X((0, 0.26, 0.28))), 0.03, 1), 'stone')]
    for x in (-0.375, 0.0, 0.375): door.append((box(0.02, 3.0, 0.012, X((x, 1.5, 0.142))), 'dark'))
    part('bld_door', door, ao=0.65, ao_dist=0.6)
    part('bld_chimney_cap', [(bev(box(1.42, 0.3, 1.42, X((0, 0.15, 0))), 0.04, 1), 'stone'), (box(0.95, 0.3, 0.95, X((0, 0.45, 0))), 'brick'), (bev(box(1.1, 0.12, 1.1, X((0, 0.66, 0))), 0.03, 1), 'stone'),
                             (cone(0.2, 0.15, 0.5, 8, X((0.24, 0.97, 0))), 'clay'), (cone(0.2, 0.15, 0.5, 8, X((-0.24, 0.97, 0))), 'clay'), (torus(0.16, 0.03, 8, 4, X((0.24, 1.2, 0))), 'clay'), (torus(0.16, 0.03, 8, 4, X((-0.24, 1.2, 0))), 'clay')], ao=0.6)
    lan = [(cone(0.1, 0.16, 0.4, 6), 'glow'), (bev(cone(0.25, 0.04, 0.16, 6, X((0, 0.28, 0))), 0.01, 1), 'iron'), (cone(0.12, 0.09, 0.05, 6, X((0, -0.225, 0))), 'iron'), (sphere(0.035, X((0, 0.38, 0)), 6, 4), 'iron'),
           (box(0.05, 0.05, 0.6, X((0, 0.46, -0.24))), 'iron'), (box(0.025, 0.1, 0.025, X((0, 0.41, 0))), 'iron'), (box(0.04, 0.04, 0.5, X((0, 0.27, -0.33), (0.8, 0, 0))), 'iron'), (bev(box(0.14, 0.55, 0.04, X((0, 0.25, -0.5))), 0.01, 1), 'iron')]
    for i in range(6): a = i / 6 * 2 * PI + PI / 6; lan.append((box(0.014, 0.4, 0.014, X((math.cos(a) * 0.135, 0, math.sin(a) * 0.135))), 'iron'))
    part('bld_lantern', lan, ao=0)
    # 지붕창(원점 = 정면 아래 가운데, 뒤쪽은 지붕 속에 묻힌다)
    dm = [(box(1.3, 1.2, 1.7, X((0, 0.6, -0.85))), 'wall'), (prism([(-0.65, 1.2), (0.65, 1.2), (0, 1.78)], 0.0, 1.7, X(rot=(0, PI / 2, 0))), 'wall'), (box(0.7, 0.8, 0.05, X((0, 0.66, 0.01))), 'window'),
          (box(0.86, 0.08, 0.1, X((0, 1.1, 0.04))), 'wood'), (box(0.94, 0.09, 0.16, X((0, 0.22, 0.06))), 'wood'), (box(0.08, 0.84, 0.1, X((0.39, 0.66, 0.04))), 'wood'), (box(0.08, 0.84, 0.1, X((-0.39, 0.66, 0.04))), 'wood'),
          (box(0.035, 0.8, 0.035, X((0, 0.66, 0.045))), 'wood'), (box(0.7, 0.035, 0.035, X((0, 0.72, 0.045))), 'wood'),
          (box(1.08, 0.08, 2.0, X((0.4, 1.56, -0.75), (0, 0, -0.73))), 'roof'), (box(1.08, 0.08, 2.0, X((-0.4, 1.56, -0.75), (0, 0, 0.73))), 'roof'), (box(0.07, 0.07, 2.02, X((0, 1.93, -0.75))), 'wood')]
    part('bld_dormer', dm, flat=True, ao=0.6, ao_dist=0.5)

SKIP.update(('pelvis', 'torso', 'head', 'hair_short', 'hair_long', 'beard', 'upper_arm', 'forearm', 'thigh', 'shin', 'cloak', 'robe', 'apron'))
humanoid(); SKIP.clear(); humanoid2(); weapons(); monsters(); nature(); props(); buildings()
print('PARTS', len(PARTS), 'TRIS', sum(t for _, t in PARTS)); print(' '.join(f'{n}:{t}' for n, t in PARTS))

keys = set(bpy.ops.export_scene.gltf.get_rna_type().properties.keys())
opts = dict(filepath=OUT_GLB, export_format='GLB', export_yup=True, export_apply=True, export_normals=True, export_texcoords=True, export_materials='EXPORT', export_animations=False,
            export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_active_vertex_color_when_no_material=True, export_cameras=False, export_lights=False, use_selection=False)
bpy.ops.export_scene.gltf(**{k: v for k, v in opts.items() if k in keys})

# ── 확인용: 격자로 펼쳐 놓고 .blend 저장 + 미리보기 렌더 ──
if OUT_BLEND or OUT_PNG:
    objs = [o for o in bpy.context.scene.collection.objects if o.type == 'MESH']; x = 0.0; row = 0.0
    for o in objs:
        w = max(o.dimensions.x, 0.5) + 0.5
        if x + w > 26: x = 0.0; row -= 6.0
        o.location = (x + w / 2, row, 0); x += w
    if OUT_BLEND: bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
