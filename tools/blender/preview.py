# 킷 파트를 게임 리그와 같은 관절 위치로 조립해 한 장으로 렌더한다(모양 확인용).
#   Blender -b tools/blender/aethel_kit.blend --python tools/blender/preview.py -- out.png
import bpy, sys, math
from mathutils import Vector, Euler
OUT = sys.argv[sys.argv.index('--') + 1]
def T(v): return Vector((v[0], -v[2], v[1]))
src = {o.name: o for o in bpy.data.objects if o.type == 'MESH'}
for o in src.values(): o.hide_render = True
for m in bpy.data.materials:  # 구운 AO(꼭짓점 색)를 미리보기 재질에 곱한다
    nt = m.node_tree; bsdf = nt.nodes.get('Principled BSDF')
    if not bsdf: continue
    col = nt.nodes.new('ShaderNodeVertexColor'); col.layer_name = 'Color'; mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.blend_type = 'MULTIPLY'; mix.inputs[0].default_value = 1.0
    mix.inputs[6].default_value = bsdf.inputs['Base Color'].default_value; nt.links.new(col.outputs['Color'], mix.inputs[7]); nt.links.new(mix.outputs[2], bsdf.inputs['Base Color'])
def put(name, pos, rot=(0, 0, 0), scale=(1, 1, 1), base=(0, 0, 0)):
    o = src[name].copy(); bpy.context.scene.collection.objects.link(o); o.hide_render = False
    o.location = T(Vector(pos) + Vector(base)); o.rotation_euler = Euler((rot[0], -rot[2], rot[1])); o.scale = (scale[0], scale[2], scale[1]); return o
def human(bx, hair='hair_short', hat=None, extra=()):
    b = (bx, 0, 0); put('pelvis', (0, .98, 0), base=b); put('torso', (0, 1.06, 0), base=b); put('head', (0, 1.58, 0), base=b)
    if hair: put(hair, (0, 1.58, 0), base=b)
    if hat: put(hat, (0, 1.58, 0), base=b)
    for e in extra: put(e, (0, 1.58, 0) if e in ('beard', 'mask') else (0, .98, 0) if e == 'robe' else (0, 1.06, 0), base=b)
    for sx in (-1, 1):
        put('upper_arm', (sx * .185, 1.50, 0), rot=(0, 0, sx * 0.1), scale=(sx, 1, 1), base=b); put('forearm', (sx * .214, 1.212, 0), rot=(-0.2, 0, sx * 0.08), scale=(sx, 1, 1), base=b)
        put('thigh', (sx * .085, .94, 0), scale=(sx, 1, 1), base=b); put('shin', (sx * .085, .48, 0), scale=(sx, 1, 1), base=b)
    put('wpn_hilt', (.26, .9, .1), rot=(2.2, 0, 0), base=b); put('wpn_blade', (.26, .9 - .083, .1 + .113), rot=(2.2, 0, 0), scale=(1, 1.05, 1), base=b)
human(-5.2, 'hair_long', None, ('cloak',)); human(-4.2, 'hair_short', 'hat_bandana', ('apron', 'beard')); human(-3.2, None, 'hat_helm', ('cloak',)); human(-2.2, None, 'hat_hood', ('robe',)); human(-1.2, 'hair_short', 'hat_wide', ('cloak', 'beard'))
human(-0.2, 'hair_long', 'hat_crown', ('robe',)); human(0.8, 'hair_short', 'hat_cap', ('mask',))
w = (2.3, 0, 0); put('wolf_body', (0, .72, 0), base=w); put('wolf_head', (0, .88, .62), base=w); put('wolf_tail', (0, .84, -.78), rot=(-2.1, 0, 0), base=w)
for sx in (-1, 1):
    for z in (.42, -.42): put('wolf_leg_upper', (sx * .17, .62, z), base=w); put('wolf_leg_lower', (sx * .17, .28, z), base=w)
g = (4.6, 0, 0); put('golem_pelvis', (0, 1.15, 0), base=g); put('golem_chest', (0, 1.45, 0), base=g); put('golem_head', (0, 2.75, .1), base=g)
for sx in (-1, 1):
    put('golem_upper_arm', (sx * 1.05, 2.4, 0), scale=(sx, 1, 1), base=g); put('golem_fist', (sx * 1.05, 1.4, 0), scale=(sx, 1, 1), base=g); put('golem_thigh', (sx * .42, .95, 0), base=g); put('golem_foot', (sx * .42, .45, 0), scale=(sx, 1, 1), base=g)
r = (7.3, 0, 0); put('wraith_body', (0, 1.3, 0), base=r)
for sx in (-1, 1): put('wraith_arm', (sx * .42, 1.75, 0), rot=(-0.5, 0, sx * 0.3), base=r); put('wraith_claw', (sx * .6, 1.2, .3), rot=(-0.5, 0, 0), base=r)
for i, n in enumerate(('prop_barrel', 'prop_crate', 'prop_bench', 'prop_lamp', 'rock_0', 'rock_1')): put(n, (0, 1.0 if n.startswith('rock') else 0, 0), base=(-5 + i * 2.2, 0, 4.2))
put('tree_birch_trunk', (0, 0, 0), base=(10.5, 0, -1)); put('tree_birch_leaves', (0, 0, 0), base=(10.5, 0, -1)); put('tree_pine_trunk', (0, 0, 0), base=(15, 0, -1)); put('tree_pine_leaves', (0, 0, 0), base=(15, 0, -1))
bpy.ops.mesh.primitive_plane_add(size=200); bpy.context.object.data.materials.append(bpy.data.materials.new('ground')); bpy.context.object.active_material.diffuse_color = (0.25, 0.27, 0.25, 1)
sc = bpy.context.scene; cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
mode = sys.argv[sys.argv.index('--') + 2] if len(sys.argv) > sys.argv.index('--') + 2 else 'wide'
if mode == 'close': cam.location = T((-2.2, 1.5, 4.6)); tgt = T((-2.2, 1.0, 0)); cam.data.lens = 50
elif mode == 'face': cam.location = T((-3.7, 1.72, 1.9)); tgt = T((-3.7, 1.6, 0)); cam.data.lens = 50
elif mode == 'mon': cam.location = T((4.8, 2.4, 9.5)); tgt = T((4.8, 1.5, 0)); cam.data.lens = 50
else: cam.location = T((5, 7, 27)); tgt = T((5, 3.6, 0)); cam.data.lens = 50
cam.rotation_euler = (tgt - cam.location).to_track_quat('-Z', 'Y').to_euler()
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = 4; sun.rotation_euler = (0.9, 0.2, 0.6); sc.collection.objects.link(sun)
wd = bpy.data.worlds.new('w'); sc.world = wd; wd.use_nodes = True; wd.node_tree.nodes['Background'].inputs[0].default_value = (0.55, 0.65, 0.8, 1); wd.node_tree.nodes['Background'].inputs[1].default_value = 0.9
for e in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE'):
    try: sc.render.engine = e; break
    except Exception: pass
sc.render.resolution_x = 1800; sc.render.resolution_y = 800; sc.render.filepath = OUT; bpy.ops.render.render(write_still=True)
