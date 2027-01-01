// 캐릭터 리그: 관절 계층(엉덩이·척추·머리·어깨·팔꿈치·고관절·무릎)을 가진 절차적 인간형 + 몬스터 5종.
// 키프레임 파일 없이 관절 각도를 매 프레임 계산한다(걷기·달리기·공격·회피·공예·시전·사망·수감).
import * as THREE from 'three';
import { factionColor, type AnimState, type MonsterKind } from '@aethel/shared';
import { getTexture } from './proceduralTextures';
import { kitPart, kitReady } from './kit';

export interface Look { skin: string; hair: string; top: string; bottom: string; accent: string; scale?: number; bulk?: number; hat?: 'hood' | 'helm' | 'cap' | 'wide' | 'crown' | 'bandana' | 'none'; beard?: boolean; apron?: boolean; cloak?: string; longHair?: boolean; robe?: boolean }
export interface Rig {
  root: THREE.Group; kind: 'humanoid' | MonsterKind; hips: THREE.Group; spine: THREE.Group; head: THREE.Group;
  armL: THREE.Group; armR: THREE.Group; foreL: THREE.Group; foreR: THREE.Group; legL: THREE.Group; legR: THREE.Group; shinL: THREE.Group; shinR: THREE.Group;
  hand: THREE.Group; extra: THREE.Object3D[]; phase: number; attackT: number; hitT: number; deadT: number; lastAnim: AnimState; height: number; weapon: string;
  /** 검 궤적 잔상(베기 중에만 보인다) */ trail?: BladeTrail; baseY?: number;
}
const BLADES = new Set(['wood_sword', 'iron_sword', 'astral_blade', 'katana', 'justice_blade', 'dagger', 'hammer', 'crown_mace']);
const POLES = new Set(['staff', 'scale_staff', 'spear', 'banner']);
const BLADE_LEN: Record<string, number> = { wood_sword: 1.05, iron_sword: 1.2, astral_blade: 1.35, katana: 1.45, justice_blade: 1.65, dagger: 0.6, hammer: 0.95, crown_mace: 1.1 };
const TRAIL_COLOR: Record<string, string> = { astral_blade: '#8fc0ff', katana: '#c8d0ff', justice_blade: '#8fc8ff', dagger: '#b9a8ff', hammer: '#ffb070', crown_mace: '#ffe08a' };
/** 칼끝이 지나간 자리를 잇는 띠. 루트 로컬 좌표에 그린다 */
class BladeTrail {
  mesh: THREE.Mesh; private pos: Float32Array; private col: Float32Array; private n = 16; private count = 0; private power = 0; private c = new THREE.Color();
  constructor(color: string) {
    const n = this.n; this.pos = new Float32Array(n * 6); this.col = new Float32Array(n * 6); const idx: number[] = [];
    for (let i = 0; i < n - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(this.col, 3)); g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    this.mesh.frustumCulled = false; this.mesh.visible = false; this.c.set(color);
  }
  reset(): void { this.count = 0; }
  push(base: THREE.Vector3, tip: THREE.Vector3): void {
    const p = this.pos, n = this.n;
    if (this.count === 0) for (let i = 0; i < n; i++) { p.set([base.x, base.y, base.z, tip.x, tip.y, tip.z], i * 6); }
    else { p.copyWithin(6, 0, (n - 1) * 6); p.set([base.x, base.y, base.z, tip.x, tip.y, tip.z], 0); }
    this.count = Math.min(n, this.count + 1); this.power = 1; this.paint();
  }
  decay(dt: number): void { if (this.power <= 0) return; this.power = Math.max(0, this.power - dt * 5); this.paint(); }
  private paint(): void {
    const c = this.col, n = this.n;
    for (let i = 0; i < n; i++) { const f = i < this.count ? Math.pow(1 - i / this.count, 1.6) * this.power : 0; c[i * 6] = 0; c[i * 6 + 1] = 0; c[i * 6 + 2] = 0; c[i * 6 + 3] = this.c.r * f * 0.8; c[i * 6 + 4] = this.c.g * f * 0.8; c[i * 6 + 5] = this.c.b * f * 0.8; }
    this.mesh.geometry.attributes.position.needsUpdate = true; this.mesh.geometry.attributes.color.needsUpdate = true; this.mesh.visible = this.power > 0;
  }
}
const matCache = new Map<string, THREE.MeshStandardMaterial>();
function M(color: string, rough = 0.8, metal = 0, emissive?: string, ei = 1): THREE.MeshStandardMaterial {
  const k = `${color}|${rough}|${metal}|${emissive ?? ''}|${ei}`; let m = matCache.get(k);
  if (!m) { m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...(emissive ? { emissive, emissiveIntensity: ei } : {}) }); matCache.set(k, m); } return m;
}
const glowCache = new Map<string, THREE.MeshBasicMaterial>();
const G = (c: string) => { let m = glowCache.get(c); if (!m) { m = new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(2.2), toneMapped: false }); glowCache.set(c, m); } return m; };
function part(parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): THREE.Mesh { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = true; parent.add(m); return m; }
function joint(parent: THREE.Object3D, x: number, y: number, z: number): THREE.Group { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; }
const cap = (r: number, len: number) => new THREE.CapsuleGeometry(r, len, 3, 8);

export function buildWeapon(visual: string, aura = '#9fd0ff'): THREE.Group {
  const g = new THREE.Group(); const steel = M('#c9ced8', 0.3, 0.9), wood = M('#6b4a2e'), gold = M('#d8b45a', 0.35, 0.9), dark = M('#2b2622', 0.5, 0.6);
  const kit = kitReady();
  const blade = (len: number, w: number, mat: THREE.Material, curve = 0) => {
    if (kit) { const fl = (mat as THREE.MeshStandardMaterial).clone(); fl.color.multiplyScalar(0.72); return curve ? kitPart(g, 'wpn_katana', { blade: mat, guard: gold }, mat, 0, 0.15, 0, 1, len, 1) : kitPart(g, 'wpn_blade', { blade: mat, fuller: fl }, mat, 0, 0.15, 0, w / 0.1, len, w / 0.1); }
    const b = part(g, new THREE.BoxGeometry(w, len, 0.03), mat, 0, 0.16 + len / 2, 0, curve); part(g, new THREE.ConeGeometry(w * 0.72, w * 1.6, 4), mat, 0, 0.16 + len + w * 0.7, curve * len * -0.5, 0, Math.PI / 4); return b; };
  const gripM = M('#3d2618', 0.9);
  const hilt = (guard = 0.34, c: THREE.Material = dark) => { if (kit) { kitPart(g, 'wpn_hilt', { grip: gripM, guard: c, gem: G(aura) }, c, 0, 0, 0, guard / 0.3, 1, 1); return; } part(g, new THREE.CylinderGeometry(0.03, 0.035, 0.3, 6), wood, 0, 0, 0); part(g, new THREE.BoxGeometry(guard, 0.05, 0.08), c, 0, 0.16, 0); part(g, new THREE.SphereGeometry(0.045, 6, 5), c, 0, -0.17, 0); };
  switch (visual) {
    case 'wood_sword': hilt(0.26, wood); blade(0.9, 0.09, M('#b08a5e')); break;
    case 'iron_sword': hilt(); blade(1.05, 0.1, steel); break;
    case 'astral_blade': hilt(0.4, gold); blade(1.2, 0.11, M('#cfe2ff', 0.2, 0.9, '#6fa8ff', 1.6)); part(g, new THREE.BoxGeometry(0.03, 1.1, 0.04), G('#bfe0ff'), 0, 0.75, 0); break;
    case 'katana': hilt(0.16, gold); blade(1.3, 0.07, M('#eef2ff', 0.15, 1, '#aab8ff', 0.5), -0.06); break;
    case 'justice_blade': hilt(0.5, gold); blade(1.5, 0.16, M('#dfe8ff', 0.2, 0.9, '#5fa8e8', 0.9)); break;
    case 'dagger': hilt(0.18); blade(0.45, 0.07, M('#b9b3e8', 0.2, 0.9, '#8f7fd6', 0.8)); break;
    case 'chisel': part(g, new THREE.CylinderGeometry(0.035, 0.04, 0.34, 6), wood); part(g, new THREE.BoxGeometry(0.06, 0.42, 0.025), steel, 0, 0.36, 0); part(g, new THREE.BoxGeometry(0.07, 0.05, 0.03), G(aura), 0, 0.58, 0); break;
    case 'hammer': part(g, new THREE.CylinderGeometry(0.035, 0.04, 1.0, 6), wood, 0, 0.3, 0); part(g, new THREE.BoxGeometry(0.42, 0.24, 0.24), M('#4a4d55', 0.4, 0.9), 0, 0.82, 0); part(g, new THREE.BoxGeometry(0.44, 0.06, 0.26), G('#ff8a3c'), 0, 0.82, 0); break;
    case 'crown_mace': part(g, new THREE.CylinderGeometry(0.04, 0.045, 1.1, 6), gold, 0, 0.35, 0); part(g, new THREE.IcosahedronGeometry(0.2, 0), gold, 0, 0.98, 0); for (let i = 0; i < 5; i++) { const a = (i / 5) * 6.28; part(g, new THREE.ConeGeometry(0.05, 0.2, 4), G('#ffd97a'), Math.cos(a) * 0.17, 1.14, Math.sin(a) * 0.17); } break;
    case 'staff': case 'scale_staff': part(g, new THREE.CylinderGeometry(0.03, 0.045, 1.9, 6), visual === 'staff' ? M('#3a2a45') : gold, 0, 0.5, 0); part(g, new THREE.OctahedronGeometry(0.15, 0), G(aura), 0, 1.6, 0);
      if (visual === 'scale_staff') { part(g, new THREE.BoxGeometry(0.7, 0.03, 0.03), gold, 0, 1.38, 0); for (const sx of [-1, 1]) part(g, new THREE.CylinderGeometry(0.12, 0.05, 0.06, 8), gold, sx * 0.34, 1.2, 0); } else part(g, new THREE.TorusGeometry(0.22, 0.02, 4, 16), G(aura), 0, 1.6, 0); break;
    case 'flask': part(g, new THREE.SphereGeometry(0.14, 8, 6), G('#9ad17a'), 0, 0.2, 0); part(g, new THREE.CylinderGeometry(0.04, 0.05, 0.2, 6), M('#cfe6ee', 0.2), 0, 0.4, 0); break;
    case 'bow': { const arc = part(g, new THREE.TorusGeometry(0.75, 0.03, 5, 16, Math.PI), wood, 0, 0.3, 0, 0, 0, -Math.PI / 2); arc.scale.set(1, 0.55, 1); part(g, new THREE.CylinderGeometry(0.006, 0.006, 1.5, 3), M('#e8e8e8'), 0, 0.3, 0); break; }
    case 'cards': for (let i = 0; i < 3; i++) part(g, new THREE.BoxGeometry(0.16, 0.24, 0.01), i === 1 ? G('#6fe0d0') : M('#f4ecd8'), (i - 1) * 0.09, 0.22, 0, 0, 0, (1 - i) * 0.35); break;
    case 'banner': part(g, new THREE.CylinderGeometry(0.03, 0.04, 2.4, 6), wood, 0, 0.8, 0); part(g, new THREE.BoxGeometry(0.02, 0.9, 0.7), M(factionColor('faction_wardens'), 0.9), 0, 1.5, 0.37); part(g, new THREE.ConeGeometry(0.06, 0.2, 4), gold, 0, 2.1, 0); break;
    case 'spear': part(g, new THREE.CylinderGeometry(0.03, 0.03, 2.2, 6), wood, 0, 0.6, 0); part(g, new THREE.ConeGeometry(0.07, 0.36, 4), steel, 0, 1.88, 0); break;
    case 'none': case 'fists': default: break;
  }
  return g;
}

// 킷 재질: 꼭짓점 색(구운 AO)을 곱한다
const kmCache = new Map<string, THREE.MeshStandardMaterial>();
function KM(color: string, rough = 0.8, metal = 0, side: THREE.Side = THREE.FrontSide): THREE.MeshStandardMaterial {
  const k = `${color}|${rough}|${metal}|${side}`; let m = kmCache.get(k);
  if (!m) { m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, vertexColors: true, side }); kmCache.set(k, m); } return m;
}
function buildKitHumanoid(look: Look, weapon: string, aura: string): Rig {
  const root = new THREE.Group(); const s = look.scale ?? 1, b = look.bulk ?? 1;
  const cloakC = look.cloak ?? look.top;
  const mats: Record<string, THREE.Material> = {
    skin: KM(look.skin, 0.65), top: KM(look.top, 0.85), bottom: KM(look.bottom, 0.9), accent: KM(look.accent, 0.5, 0.25), hair: KM(look.hair, 0.95), boot: KM('#33241a', 0.75), eyewhite: KM('#f2ede4', 0.4), eye: KM('#14121a', 0.3),
    cloak: KM(cloakC, 0.95, 0, THREE.DoubleSide), leather: KM('#5a4632', 0.8), metal: KM('#a4aab6', 0.32, 0.9), gold: KM('#d8b45a', 0.35, 0.9), dark: KM('#1c1a1e', 0.7), glow: G('#ffd97a'),
  };
  const fb = mats.top; const K = (parent: THREE.Object3D, name: string, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) => kitPart(parent, name, mats, fb, x, y, z, sx, sy, sz);
  const hips = joint(root, 0, 0.98, 0); K(hips, 'pelvis', 0, 0, 0, b, 1, b);
  const spine = joint(hips, 0, 0.08, 0); K(spine, 'torso', 0, 0, 0, b, 1, b);
  if (look.apron) K(spine, 'apron', 0, 0, 0, b, 1, b);
  if (look.robe) kitPart(hips, 'robe', { ...mats, top: KM(look.top, 0.9, 0, THREE.DoubleSide) }, fb, 0, 0, 0, b, 1, b);
  if (look.cloak) K(spine, 'cloak', 0, 0, 0, b, 1, b);
  const head = joint(spine, 0, 0.52, 0); K(head, 'head');
  if (look.hat !== 'hood' && look.hat !== 'helm') K(head, look.longHair ? 'hair_long' : 'hair_short');
  if (look.beard) K(head, 'beard');
  if (look.hat && look.hat !== 'none') K(head, `hat_${look.hat}`);
  const mkArm = (sx: number) => { const sh = joint(spine, sx * 0.185 * b, 0.44, 0); K(sh, 'upper_arm', 0, 0, 0, sx * b, 1, b); const el = joint(sh, 0, -0.29, 0); K(el, 'forearm', 0, 0, 0, sx * b, 1, b); return [sh, el] as const; };
  const [armL, foreL] = mkArm(-1), [armR, foreR] = mkArm(1);
  const hand = joint(foreR, 0, -0.315, 0.028); hand.rotation.x = Math.PI / 2; hand.add(buildWeapon(weapon, aura));
  const mkLeg = (sx: number) => { const hp = joint(hips, sx * 0.085 * b, -0.04, 0); K(hp, 'thigh', 0, 0, 0, sx * b, 1, b); const kn = joint(hp, 0, -0.46, 0); K(kn, 'shin', 0, 0, 0, sx, 1, 1); return [hp, kn] as const; };
  const [legL, shinL] = mkLeg(-1), [legR, shinR] = mkLeg(1);
  root.scale.setScalar(s);
  return { root, kind: 'humanoid', hips, spine, head, armL, armR, foreL, foreR, legL, legR, shinL, shinR, hand, extra: [], phase: Math.random() * 6, attackT: 9, hitT: 9, deadT: 0, lastAnim: 'idle', height: 1.95 * s, weapon };
}

function buildKitMonster(kind: MonsterKind): Rig | null {
  const base = { hand: new THREE.Group(), phase: Math.random() * 6, attackT: 9, hitT: 9, deadT: 0, lastAnim: 'idle' as AnimState, weapon: 'none' };
  if (kind === 'wolf') {
    const root = new THREE.Group(); const mats: Record<string, THREE.Material> = { fur: KM('#7a746e', 0.95), furdark: KM('#3d3836', 0.95), eye: KM('#14121a', 0.4), eyewhite: KM('#efe9dc', 0.4), glow: G('#ffd24a') }; const fb = mats.fur;
    const hips = joint(root, 0, 0.72, 0); const spine = joint(hips, 0, 0, 0); kitPart(spine, 'wolf_body', mats, fb);
    const head = joint(spine, 0, 0.16, 0.62); kitPart(head, 'wolf_head', mats, fb);
    const tail = kitPart(spine, 'wolf_tail', mats, fb, 0, 0.12, -0.78); tail.rotation.x = -2.1;
    const mkLeg = (sx: number, z: number) => { const hp = joint(spine, sx * 0.17, -0.1, z); kitPart(hp, 'wolf_leg_upper', mats, fb); const kn = joint(hp, 0, -0.34, 0); kitPart(kn, 'wolf_leg_lower', mats, fb); return [hp, kn] as const; };
    const [armL, foreL] = mkLeg(-1, 0.42), [armR, foreR] = mkLeg(1, 0.42), [legL, shinL] = mkLeg(-1, -0.42), [legR, shinR] = mkLeg(1, -0.42);
    return { ...base, root, kind, hips, spine, head, armL, armR, foreL, foreR, legL, legR, shinL, shinR, extra: [tail], height: 1.3 };
  }
  if (kind === 'golem' || kind === 'eclipse_warden') {
    const boss = kind === 'eclipse_warden'; const t = getTexture(boss ? 'runedObsidian' : 'cobblestone');
    const stone = new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normalMap, color: boss ? '#ffffff' : '#b4afc4', roughness: 0.75, vertexColors: true, ...(boss ? { emissive: '#ff2a4a', emissiveMap: t.map, emissiveIntensity: 2.2 } : {}) });
    const eye = G(boss ? '#ff3355' : '#7ad8ff'); const mats = { stone, glow: eye }; const root = new THREE.Group();
    const hips = joint(root, 0, 1.15, 0); kitPart(hips, 'golem_pelvis', mats, stone);
    const spine = joint(hips, 0, 0.3, 0); kitPart(spine, 'golem_chest', mats, stone);
    const head = joint(spine, 0, 1.3, 0.1); kitPart(head, 'golem_head', mats, stone);
    const mkArm = (sx: number) => { const sh = joint(spine, sx * 1.05, 0.95, 0); kitPart(sh, 'golem_upper_arm', mats, stone, 0, 0, 0, sx); const el = joint(sh, 0, -1.0, 0); kitPart(el, 'golem_fist', mats, stone, 0, 0, 0, sx); return [sh, el] as const; };
    const [armL, foreL] = mkArm(-1), [armR, foreR] = mkArm(1);
    const mkLeg = (sx: number) => { const hp = joint(hips, sx * 0.42, -0.2, 0); kitPart(hp, 'golem_thigh', mats, stone, 0, 0, 0, sx); const kn = joint(hp, 0, -0.5, 0); kitPart(kn, 'golem_foot', mats, stone, 0, 0, 0, sx); return [hp, kn] as const; };
    const [legL, shinL] = mkLeg(-1), [legR, shinR] = mkLeg(1); const extra: THREE.Object3D[] = [];
    if (boss) { for (let i = 0; i < 3; i++) { const ring = part(spine, new THREE.TorusGeometry(1.5 + i * 0.3, 0.05, 5, 40), eye, 0, 0.7, 0, 1 + i * 0.8, 0, 0); ring.castShadow = false; extra.push(ring); } for (let i = 0; i < 5; i++) { const a = (i / 5) * 6.28; part(head, new THREE.ConeGeometry(0.08, 0.5, 4), eye, Math.cos(a) * 0.3, 0.5, Math.sin(a) * 0.3); } }
    const sc = boss ? 2.1 : 1.25; root.scale.setScalar(sc);
    return { ...base, root, kind, hips, spine, head, armL, armR, foreL, foreR, legL, legR, shinL, shinR, extra, height: 3.1 * sc };
  }
  if (kind === 'wraith') {
    const root = new THREE.Group(); const cloth = new THREE.MeshStandardMaterial({ color: '#2a2040', roughness: 1, transparent: true, opacity: 0.9, side: THREE.DoubleSide, emissive: '#3a1c66', emissiveIntensity: 0.55, vertexColors: true });
    const mats = { cloth, void: new THREE.MeshBasicMaterial({ color: '#030206' }), glow: G('#c58aff') };
    const hips = joint(root, 0, 1.3, 0); const spine = joint(hips, 0, 0, 0); kitPart(spine, 'wraith_body', mats, cloth); const head = joint(spine, 0, 0.8, 0);
    const mkArm = (sx: number) => { const sh = joint(spine, sx * 0.42, 0.45, 0); kitPart(sh, 'wraith_arm', mats, cloth); const el = joint(sh, 0, -0.6, 0); kitPart(el, 'wraith_claw', mats, mats.glow); return [sh, el] as const; };
    const [armL, foreL] = mkArm(-1), [armR, foreR] = mkArm(1); const d = new THREE.Group();
    return { ...base, root, kind, hips, spine, head, armL, armR, foreL, foreR, legL: d, legR: d, shinL: d, shinR: d, hand: d, extra: [], height: 2.5 };
  }
  return null;
}

export function buildHumanoid(look: Look, weapon = 'none', aura = '#9fd0ff'): Rig {
  if (kitReady()) return buildKitHumanoid(look, weapon, aura);
  const root = new THREE.Group(); const s = look.scale ?? 1, bulk = look.bulk ?? 1;
  const skin = M(look.skin, 0.7), top = M(look.top), bottom = M(look.bottom), acc = M(look.accent, 0.5, 0.3), hair = M(look.hair, 0.9), boot = M('#2e2118');
  const hips = joint(root, 0, 0.98, 0); part(hips, new THREE.BoxGeometry(0.36 * bulk, 0.2, 0.22 * bulk), bottom, 0, 0, 0); part(hips, new THREE.BoxGeometry(0.4 * bulk, 0.07, 0.25 * bulk), acc, 0, 0.1, 0);
  const spine = joint(hips, 0, 0.1, 0); part(spine, cap(0.19 * bulk, 0.26), top, 0, 0.3, 0).scale.set(1.12, 1, 0.78); part(spine, new THREE.BoxGeometry(0.46 * bulk, 0.14, 0.26 * bulk), top, 0, 0.5, 0);
  if (look.apron) part(spine, new THREE.BoxGeometry(0.34 * bulk, 0.62, 0.04), M('#5a4632'), 0, 0.14, 0.15 * bulk);
  if (look.robe) { part(hips, new THREE.CylinderGeometry(0.2 * bulk, 0.36 * bulk, 0.86, 10, 1, true), top, 0, -0.44, 0).material = M(look.top, 0.9); }
  if (look.cloak) { const c = part(spine, new THREE.CylinderGeometry(0.22, 0.42, 1.15, 10, 1, true, Math.PI * 0.55, Math.PI * 0.9), new THREE.MeshStandardMaterial({ color: look.cloak, roughness: 0.9, side: THREE.DoubleSide }), 0, -0.02, -0.03); c.rotation.x = 0.06; }
  const head = joint(spine, 0, 0.66, 0); part(head, new THREE.CylinderGeometry(0.06, 0.07, 0.1, 6), skin, 0, -0.02, 0); part(head, new THREE.SphereGeometry(0.17, 12, 10), skin, 0, 0.16, 0).scale.set(0.94, 1.06, 1);
  part(head, new THREE.SphereGeometry(0.022, 5, 4), M('#14121a', 0.3), -0.06, 0.18, 0.15); part(head, new THREE.SphereGeometry(0.022, 5, 4), M('#14121a', 0.3), 0.06, 0.18, 0.15); part(head, new THREE.BoxGeometry(0.03, 0.05, 0.04), skin, 0, 0.13, 0.17);
  if (look.hat !== 'hood' && look.hat !== 'helm') { part(head, new THREE.SphereGeometry(0.18, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), hair, 0, 0.18, -0.015); if (look.longHair) part(head, new THREE.BoxGeometry(0.28, 0.4, 0.1), hair, 0, -0.02, -0.13); }
  if (look.beard) part(head, new THREE.SphereGeometry(0.11, 8, 6), hair, 0, 0.05, 0.1).scale.set(1.15, 1.2, 0.8);
  switch (look.hat) {
    case 'hood': part(head, new THREE.SphereGeometry(0.21, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.72), M(look.cloak ?? look.top, 0.95), 0, 0.17, -0.03); part(head, new THREE.ConeGeometry(0.1, 0.22, 6), M(look.cloak ?? look.top, 0.95), 0, 0.3, -0.19, -0.9); break;
    case 'helm': part(head, new THREE.SphereGeometry(0.2, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.6), M('#9aa0aa', 0.35, 0.9), 0, 0.18, 0); part(head, new THREE.BoxGeometry(0.03, 0.2, 0.05), M('#9aa0aa', 0.35, 0.9), 0, 0.14, 0.19); part(head, new THREE.BoxGeometry(0.03, 0.14, 0.3), acc, 0, 0.4, -0.02); break;
    case 'cap': part(head, new THREE.CylinderGeometry(0.17, 0.19, 0.1, 10), acc, 0, 0.3, 0); part(head, new THREE.BoxGeometry(0.2, 0.02, 0.14), acc, 0, 0.26, 0.2); break;
    case 'wide': part(head, new THREE.CylinderGeometry(0.36, 0.38, 0.025, 14), acc, 0, 0.29, 0); part(head, new THREE.ConeGeometry(0.17, 0.34, 10), acc, 0, 0.46, 0); break;
    case 'crown': part(head, new THREE.CylinderGeometry(0.16, 0.15, 0.09, 8, 1, true), G('#ffd97a'), 0, 0.33, 0); break;
    case 'bandana': part(head, new THREE.CylinderGeometry(0.178, 0.178, 0.07, 10), acc, 0, 0.25, 0); break;
    default: break;
  }
  const mkArm = (sx: number) => { const sh = joint(spine, sx * 0.3 * bulk, 0.5, 0); part(sh, new THREE.SphereGeometry(0.09 * bulk, 7, 6), top, 0, 0, 0); part(sh, cap(0.065 * bulk, 0.2), top, 0, -0.17, 0);
    const el = joint(sh, 0, -0.33, 0); part(el, cap(0.055 * bulk, 0.19), skin, 0, -0.15, 0); part(el, new THREE.CylinderGeometry(0.068 * bulk, 0.06 * bulk, 0.1, 7), acc, 0, -0.07, 0); part(el, new THREE.SphereGeometry(0.06, 6, 5), skin, 0, -0.31, 0); return [sh, el] as const; };
  const [armL, foreL] = mkArm(-1), [armR, foreR] = mkArm(1);
  const hand = joint(foreR, 0, -0.31, 0.02); hand.rotation.x = Math.PI / 2; hand.add(buildWeapon(weapon, aura));
  const mkLeg = (sx: number) => { const hp = joint(hips, sx * 0.11 * bulk, -0.08, 0); part(hp, cap(0.085 * bulk, 0.26), bottom, 0, -0.22, 0);
    const kn = joint(hp, 0, -0.45, 0); part(kn, cap(0.07 * bulk, 0.26), look.robe ? bottom : bottom, 0, -0.2, 0); part(kn, new THREE.BoxGeometry(0.13, 0.12, 0.26), boot, 0, -0.41, 0.05); part(kn, new THREE.CylinderGeometry(0.085, 0.08, 0.16, 7), boot, 0, -0.3, 0); return [hp, kn] as const; };
  const [legL, shinL] = mkLeg(-1), [legR, shinR] = mkLeg(1);
  root.scale.setScalar(s);
  return { root, kind: 'humanoid', hips, spine, head, armL, armR, foreL, foreR, legL, legR, shinL, shinR, hand, extra: [], phase: Math.random() * 6, attackT: 9, hitT: 9, deadT: 0, lastAnim: 'idle', height: 1.95 * s, weapon };
}
export function setWeapon(rig: Rig, visual: string, aura?: string): void { if (rig.weapon === visual || rig.kind !== 'humanoid') return; rig.weapon = visual; rig.hand.clear(); rig.hand.add(buildWeapon(visual, aura)); }

// ── 몬스터 ─────────────────────────────────────────────────────────────────
export function buildMonster(kind: MonsterKind): Rig {
  if (kind === 'raider') { const r = buildHumanoid({ skin: '#b98a6a', hair: '#1c1512', top: '#5a2a26', bottom: '#2e2622', accent: '#8a2a22', hat: 'bandana', bulk: 1.12, cloak: '#3a1c1a' }, 'iron_sword');
    if (kitReady()) kitPart(r.head, 'mask', { accent: KM('#8a2a22', 0.8) }, KM('#8a2a22', 0.8)); else part(r.head, new THREE.BoxGeometry(0.3, 0.1, 0.2), M('#8a2a22'), 0, 0.1, 0.08); r.kind = 'raider'; return r; }
  if (kitReady()) { const k = buildKitMonster(kind); if (k) return k; }
  if (kind === 'golem' || kind === 'eclipse_warden') {
    const boss = kind === 'eclipse_warden'; const t = getTexture(boss ? 'runedObsidian' : 'cobblestone');
    const stone = new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normalMap, color: boss ? '#ffffff' : '#a9a4b8', roughness: 0.7, flatShading: true, ...(boss ? { emissive: '#ff2a4a', emissiveMap: t.map, emissiveIntensity: 2.2 } : {}) });
    const eye = G(boss ? '#ff3355' : '#7ad8ff'); const root = new THREE.Group();
    const hips = joint(root, 0, 1.15, 0); part(hips, new THREE.DodecahedronGeometry(0.5, 0), stone, 0, 0, 0);
    const spine = joint(hips, 0, 0.3, 0); part(spine, new THREE.DodecahedronGeometry(0.85, 0), stone, 0, 0.55, 0).scale.set(1.2, 1, 0.9); part(spine, new THREE.OctahedronGeometry(0.26, 0), eye, 0, 0.6, 0.62);
    const head = joint(spine, 0, 1.3, 0.1); part(head, new THREE.DodecahedronGeometry(0.38, 0), stone, 0, 0.1, 0); part(head, new THREE.BoxGeometry(0.4, 0.07, 0.05), eye, 0, 0.14, 0.33);
    const mkArm = (sx: number) => { const sh = joint(spine, sx * 1.05, 0.95, 0); part(sh, new THREE.DodecahedronGeometry(0.42, 0), stone); part(sh, new THREE.CylinderGeometry(0.22, 0.28, 0.8, 6), stone, 0, -0.55, 0); const el = joint(sh, 0, -1.0, 0); part(el, new THREE.DodecahedronGeometry(0.46, 0), stone, 0, -0.4, 0).scale.set(1, 1.5, 1); return [sh, el] as const; };
    const [armL, foreL] = mkArm(-1), [armR, foreR] = mkArm(1);
    const mkLeg = (sx: number) => { const hp = joint(hips, sx * 0.42, -0.2, 0); part(hp, new THREE.CylinderGeometry(0.28, 0.24, 0.5, 6), stone, 0, -0.25, 0); const kn = joint(hp, 0, -0.5, 0); part(kn, new THREE.BoxGeometry(0.5, 0.5, 0.6), stone, 0, -0.25, 0.05); return [hp, kn] as const; };
    const [legL, shinL] = mkLeg(-1), [legR, shinR] = mkLeg(1); const extra: THREE.Object3D[] = [];
    if (boss) { for (let i = 0; i < 3; i++) { const ring = part(spine, new THREE.TorusGeometry(1.5 + i * 0.3, 0.05, 5, 40), eye, 0, 0.7, 0, 1 + i * 0.8, 0, 0); ring.castShadow = false; extra.push(ring); } for (let i = 0; i < 5; i++) { const a = (i / 5) * 6.28; part(head, new THREE.ConeGeometry(0.08, 0.5, 4), eye, Math.cos(a) * 0.3, 0.5, Math.sin(a) * 0.3); } }
    const sc = boss ? 2.1 : 1.25; root.scale.setScalar(sc);
    return { root, kind, hips, spine, head, armL, armR, foreL, foreR, legL, legR, shinL, shinR, hand: new THREE.Group(), extra, phase: Math.random() * 6, attackT: 9, hitT: 9, deadT: 0, lastAnim: 'idle', height: 3.1 * sc, weapon: 'none' };
  }
  if (kind === 'wraith') {
    const root = new THREE.Group(); const cloth = new THREE.MeshStandardMaterial({ color: '#1a1426', roughness: 1, transparent: true, opacity: 0.86, side: THREE.DoubleSide, emissive: '#3a1c66', emissiveIntensity: 0.6 });
    const hips = joint(root, 0, 1.3, 0); const spine = joint(hips, 0, 0, 0); part(spine, new THREE.ConeGeometry(0.62, 2.0, 9, 3, true), cloth, 0, -0.2, 0); part(spine, new THREE.SphereGeometry(0.34, 8, 6), cloth, 0, 0.75, 0);
    const head = joint(spine, 0, 0.8, 0); part(head, new THREE.SphereGeometry(0.05, 5, 4), G('#c58aff'), -0.1, 0.02, 0.28); part(head, new THREE.SphereGeometry(0.05, 5, 4), G('#c58aff'), 0.1, 0.02, 0.28);
    const mkArm = (sx: number) => { const sh = joint(spine, sx * 0.42, 0.45, 0); part(sh, new THREE.ConeGeometry(0.12, 0.7, 5), cloth, 0, -0.3, 0); const el = joint(sh, 0, -0.6, 0); part(el, new THREE.ConeGeometry(0.06, 0.6, 4), G('#8f6ad6'), 0, -0.25, 0, Math.PI); return [sh, el] as const; };
    const [armL, foreL] = mkArm(-1), [armR, foreR] = mkArm(1); const d = new THREE.Group();
    return { root, kind, hips, spine, head, armL, armR, foreL, foreR, legL: d, legR: d, shinL: d, shinR: d, hand: d, extra: [], phase: Math.random() * 6, attackT: 9, hitT: 9, deadT: 0, lastAnim: 'idle', height: 2.5, weapon: 'none' };
  }
  // wolf: 네 발 리그 (armL/R = 앞다리, legL/R = 뒷다리)
  const root = new THREE.Group(); const fur = M('#6f6a66', 0.95), dark = M('#3a3634', 0.95);
  const hips = joint(root, 0, 0.72, 0); const spine = joint(hips, 0, 0, 0); part(spine, cap(0.26, 0.8), fur, 0, 0, 0, Math.PI / 2).scale.set(1, 1, 1.05); part(spine, cap(0.2, 0.3), dark, 0, 0.14, -0.1, Math.PI / 2);
  const head = joint(spine, 0, 0.16, 0.62); part(head, new THREE.BoxGeometry(0.3, 0.28, 0.34), fur, 0, 0, 0.08); part(head, new THREE.BoxGeometry(0.16, 0.14, 0.3), dark, 0, -0.05, 0.36); for (const sx of [-1, 1]) { part(head, new THREE.ConeGeometry(0.07, 0.2, 4), dark, sx * 0.1, 0.22, 0.0); part(head, new THREE.SphereGeometry(0.03, 5, 4), G('#ffd24a'), sx * 0.09, 0.06, 0.25); }
  const tail = part(spine, new THREE.ConeGeometry(0.09, 0.6, 5), dark, 0, 0.12, -0.78, -2.1);
  const mkLeg = (sx: number, z: number) => { const hp = joint(spine, sx * 0.17, -0.1, z); part(hp, cap(0.07, 0.24), fur, 0, -0.17, 0); const kn = joint(hp, 0, -0.34, 0); part(kn, cap(0.05, 0.22), dark, 0, -0.14, 0); return [hp, kn] as const; };
  const [armL, foreL] = mkLeg(-1, 0.42), [armR, foreR] = mkLeg(1, 0.42), [legL, shinL] = mkLeg(-1, -0.42), [legR, shinR] = mkLeg(1, -0.42);
  return { root, kind: 'wolf', hips, spine, head, armL, armR, foreL, foreR, legL, legR, shinL, shinR, hand: new THREE.Group(), extra: [tail], phase: Math.random() * 6, attackT: 9, hitT: 9, deadT: 0, lastAnim: 'idle', height: 1.3, weapon: 'none' };
}

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const _tb = new THREE.Vector3(), _tt = new THREE.Vector3();
function ease(o: THREE.Object3D, rx: number, ry: number, rz: number, k: number): void { o.rotation.x = lerp(o.rotation.x, rx, k); o.rotation.y = lerp(o.rotation.y, ry, k); o.rotation.z = lerp(o.rotation.z, rz, k); }

/** 관절 애니메이션. speed = 실제 수평 속도(m/s) */
export function animateRig(r: Rig, anim: AnimState, dt: number, speed: number, t: number): void {
  const k = Math.min(1, dt * 14);
  if (anim === 'attack' && r.lastAnim !== 'attack' && r.attackT > 0.3) r.attackT = 0;
  r.lastAnim = anim; r.attackT += dt; r.hitT += dt;
  const dead = anim === 'dead'; r.deadT = dead ? Math.min(1, r.deadT + dt * 2.2) : Math.max(0, r.deadT - dt * 3);
  const moving = !dead && (anim === 'walk' || anim === 'run' || speed > 0.4); const run = anim === 'run' || speed > 7.5;
  if (moving) r.phase += dt * (run ? 11.5 : 8.2) * Math.max(0.5, Math.min(1.4, speed / (run ? 10 : 6))); else r.phase += dt * 1.6;
  const ph = r.phase, sw = Math.sin(ph), cw = Math.cos(ph); const flinch = r.hitT < 0.18 ? Math.sin((r.hitT / 0.18) * Math.PI) : 0;
  const human = r.kind === 'humanoid' || r.kind === 'raider'; const DUR = human ? 0.62 : 0.42;
  if (r.attackT < dt * 1.5 && r.trail) r.trail.reset();
  const atk = r.attackT < DUR ? r.attackT / DUR : -1;

  if (r.kind === 'wolf') {
    const a = moving ? (run ? 0.95 : 0.6) : 0; ease(r.armL, sw * a, 0, 0, k); ease(r.armR, -sw * a, 0, 0, k); ease(r.legL, -sw * a, 0, 0, k); ease(r.legR, sw * a, 0, 0, k);
    ease(r.foreL, Math.max(0, -cw) * a * 0.9, 0, 0, k); ease(r.foreR, Math.max(0, cw) * a * 0.9, 0, 0, k); ease(r.shinL, -Math.max(0, cw) * a, 0, 0, k); ease(r.shinR, -Math.max(0, -cw) * a, 0, 0, k);
    r.hips.position.y = 0.72 + (moving ? Math.abs(sw) * 0.07 : Math.sin(t * 2 + r.phase) * 0.012) - r.deadT * 0.45; r.root.rotation.z = r.deadT * 1.45;
    ease(r.spine, atk >= 0 ? -Math.sin(atk * Math.PI) * 0.5 : 0, 0, 0, k); ease(r.head, atk >= 0 ? Math.sin(atk * Math.PI) * 0.7 : moving ? 0.1 : Math.sin(t * 0.7 + r.phase) * 0.15 - flinch * 0.5, moving ? 0 : Math.sin(t * 0.5 + r.phase) * 0.4, 0, k);
    if (r.extra[0]) r.extra[0].rotation.z = Math.sin(t * (moving ? 9 : 3) + r.phase) * 0.35; return;
  }
  if (r.kind === 'wraith') {
    r.hips.position.y = 1.3 + Math.sin(t * 2.2 + r.phase) * 0.16 - r.deadT * 1.1; r.root.scale.setScalar(1 - r.deadT * 0.85); ease(r.spine, moving ? 0.3 : 0.05, Math.sin(t * 1.3 + r.phase) * 0.15, 0, k);
    const reach = atk >= 0 ? Math.sin(atk * Math.PI) * 1.7 : 0; ease(r.armL, -0.5 - reach + Math.sin(t * 2) * 0.15, 0, 0.5, k); ease(r.armR, -0.5 - reach - Math.sin(t * 2) * 0.15, 0, -0.5, k); ease(r.foreL, -0.4, 0, 0, k); ease(r.foreR, -0.4, 0, 0, k); return;
  }
  const heavy = r.kind === 'golem' || r.kind === 'eclipse_warden'; const baseY = heavy ? 1.15 : 0.98;
  // ── 이족 보행 공통 ──
  let hipY = baseY, lean = 0, twist = 0, headX = 0, headY = 0;
  let aL = [0, 0, 0.07], aR = [0, 0, -0.07], fL = -0.15, fR = -0.15, lL = 0, lR = 0, sL = 0, sR = 0;
  const blade = BLADES.has(r.weapon), pole = POLES.has(r.weapon); let wrist = blade ? 2.2 : pole ? 0.15 : Math.PI / 2, hipYaw = 0, hipZ = 0, kk = k;
  if (moving) {
    const A = run ? (heavy ? 0.7 : 1.0) : heavy ? 0.45 : 0.55;
    lL = sw * A; lR = -sw * A; sL = Math.max(0, -cw) * A * 1.5; sR = Math.max(0, cw) * A * 1.5;
    aL = [-sw * A * 0.85, 0, 0.1]; aR = [sw * A * 0.85, 0, -0.1]; fL = -0.25 - Math.max(0, sw) * A * (run ? 1.1 : 0.4); fR = -0.25 - Math.max(0, -sw) * A * (run ? 1.1 : 0.4);
    hipY = baseY + Math.abs(cw) * (run ? 0.07 : 0.035) - 0.03; lean = run ? 0.24 : 0.07; twist = sw * 0.13;
  } else { const b = Math.sin(t * 1.9 + r.phase * 0.3); hipY = baseY + b * 0.008; aL = [b * 0.03, 0, 0.09 + b * 0.012]; aR = [-b * 0.03, 0, -0.09 - b * 0.012]; headY = Math.sin(t * 0.45 + r.phase) * 0.22; headX = Math.sin(t * 0.6 + r.phase) * 0.04; }
  if (anim === 'dodge') { lean = 0.75; hipY = baseY - 0.34; lL = 1.2; lR = 0.9; sL = 1.7; sR = 1.5; aL = [0.9, 0, 0.5]; aR = [0.9, 0, -0.5]; fL = fR = -1.4; }
  else if (anim === 'craft') { const h = Math.sin(t * 7); lean = 0.32; aR = [-1.2 + h * 0.55, 0, -0.15]; fR = -1.0 - h * 0.35; aL = [-0.75, 0, 0.3]; fL = -1.0; headX = 0.35; hipY = baseY - 0.04; }
  else if (anim === 'cast') { const h = Math.sin(t * 5); aL = [-2.5 + h * 0.1, 0, 0.5]; aR = [-2.5 - h * 0.1, 0, -0.5]; fL = fR = -0.3; lean = -0.12; headX = -0.35; hipY = baseY + 0.03 + h * 0.012; }
  else if (anim === 'jailed') { hipY = baseY - 0.5; lean = 0.42; lL = lR = -1.45; sL = sR = 1.9; aL = [-0.7, 0, 0.25]; aR = [-0.7, 0, -0.25]; fL = fR = -1.3; headX = 0.5; headY = Math.sin(t * 0.3) * 0.2; }
  // 공격: 준비(0~0.25) → 베기(0.25~0.55) → 회수
  if (atk >= 0 && human) {
    // 사선 베기: 준비(무기 쪽 어깨를 뒤로 감고 검을 어깨 위로) → 베기(몸통을 풀며 앞발을 내딛고 반대쪽 아래로) → 버티기 → 회수
    const ss = (x: number) => { const c = Math.max(0, Math.min(1, x)); return c * c * (3 - 2 * c); };
    const w = 1 - Math.pow(1 - Math.min(1, atk / 0.26), 3), c0 = Math.max(0, Math.min(1, (atk - 0.26) / 0.15)), cut = c0 * c0 * (3 - 2 * c0), rec = ss((atk - 0.62) / 0.38), settle = atk > 0.41 ? Math.sin(Math.min(1, (atk - 0.41) / 0.2) * Math.PI) : 0;
    const m = (base: number, wind: number, strike: number) => lerp(lerp(lerp(base, wind, w), strike, cut), base, rec);
    aR = [m(aR[0], -2.35, -0.95), 0, m(aR[2], -0.85, 0.92)]; fR = m(fR, -1.5, -0.16 - settle * 0.12);
    aL = [m(aL[0], -0.9, 0.6), 0, m(aL[2], 0.35, 0.3)]; fL = m(fL, -1.05, -0.75);
    twist = m(twist, 0.78, -0.82 - settle * 0.08); lean = m(lean, -0.1, 0.34); hipY = m(hipY, baseY - 0.02, baseY - 0.13); hipYaw = m(0, 0.28, -0.3); hipZ = m(0, -0.07, 0.2);
    lL = m(lL, -0.22, -0.72); sL = m(sL, 0.3, 0.85); lR = m(lR, 0.3, 0.55); sR = m(sR, 0.4, 0.25); headY = m(headY, -0.5, 0.45); headX = m(headX, 0, 0.12);
    wrist = pole ? m(wrist, 0.5, 1.5) : m(wrist, 2.75, 2.5); kk = Math.min(1, dt * 36);
  } else if (atk >= 0) {
    const wind = Math.min(1, atk / 0.25), cut = Math.max(0, Math.min(1, (atk - 0.25) / 0.3)), rec = Math.max(0, (atk - 0.55) / 0.45);
    const sx = lerp(lerp(-0.3, -2.7, wind), 0.5, cut * cut * (3 - 2 * cut)); const sz = lerp(lerp(-0.1, -0.5, wind), 0.75, cut);
    aR = [lerp(sx, 0, rec), 0, lerp(sz, -0.07, rec)]; fR = lerp(lerp(-0.2, -1.2, wind), -0.1, cut); twist = lerp(lerp(0, -0.55, wind), 0.6, cut) * (1 - rec); lean = Math.max(lean, 0.16 * cut * (1 - rec));
    if (heavy) { aL = [aR[0], 0, -aR[2]]; fL = fR; }
  }
  if (dead) { hipY = lerp(hipY, heavy ? 0.5 : 0.2, r.deadT); }
  if (blade && !moving && atk < 0 && anim === 'idle') { fR = -0.42; aR = [aR[0] - 0.1, 0, aR[2] - 0.08]; }
  r.hips.position.y = hipY; r.hips.position.z = lerp(r.hips.position.z, hipZ, kk); r.hips.rotation.y = lerp(r.hips.rotation.y, hipYaw, kk); r.root.rotation.x = -r.deadT * 1.5;
  ease(r.spine, lean - flinch * 0.35, twist - hipYaw, 0, kk); ease(r.head, headX - lean * 0.5 + flinch * 0.3, headY - twist * 0.6, 0, k);
  ease(r.armL, aL[0], aL[1], aL[2], kk); ease(r.armR, aR[0], aR[1], aR[2], kk); ease(r.foreL, fL, 0, 0, kk); ease(r.foreR, fR, 0, 0, kk);
  ease(r.legL, lL, 0, 0, kk); ease(r.legR, lR, 0, 0, kk); ease(r.shinL, sL, 0, 0, kk); ease(r.shinR, sR, 0, 0, kk);
  if (human) {
    r.hand.rotation.x = lerp(r.hand.rotation.x, wrist, kk);
    if (blade) {
      const swinging = atk >= 0.25 && atk <= 0.48;
      if (swinging) {
        if (!r.trail) { r.trail = new BladeTrail(TRAIL_COLOR[r.weapon] ?? '#f2f6ff'); r.root.add(r.trail.mesh); }
        r.hand.updateWorldMatrix(true, false); const len = BLADE_LEN[r.weapon] ?? 1.1;
        _tb.set(0, len * 0.74, 0); _tt.set(0, len, 0); r.root.worldToLocal(r.hand.localToWorld(_tb)); r.root.worldToLocal(r.hand.localToWorld(_tt)); r.trail.push(_tb, _tt);
      } else r.trail?.decay(dt);
    }
  }
  if (r.kind === 'eclipse_warden') r.extra.forEach((o, i) => { o.rotation.y = t * (0.6 + i * 0.3); o.rotation.x = 1 + i * 0.8 + Math.sin(t * 0.5 + i) * 0.3; });
}

// ── 15 NPC 외형 ────────────────────────────────────────────────────────────
export const NPC_LOOKS: Record<string, { look: Look; weapon: string }> = {
  npc_aldric: { look: { skin: '#d2a37f', hair: '#5a4632', top: '#2d5a88', bottom: '#2a3140', accent: '#c9ced8', hat: 'helm', bulk: 1.18, scale: 1.08, cloak: '#1f3f66', beard: true }, weapon: 'spear' },
  npc_mira: { look: { skin: '#e8c3a4', hair: '#a8552e', top: '#7a9a6a', bottom: '#5a4632', accent: '#efe6d2', apron: true, longHair: true, hat: 'bandana' }, weapon: 'none' },
  npc_corvus: { look: { skin: '#e2c2a8', hair: '#1c1c24', top: '#5a2a6a', bottom: '#2a2233', accent: '#d8b45a', hat: 'wide', cloak: '#3a1c4a', scale: 1.02 }, weapon: 'none' },
  npc_tomas: { look: { skin: '#c9a68a', hair: '#b9b9b9', top: '#6a5a48', bottom: '#4a4038', accent: '#3a3026', hat: 'hood', cloak: '#5a4c3c', beard: true, scale: 0.95 }, weapon: 'none' },
  npc_bram: { look: { skin: '#b9825e', hair: '#2e1c12', top: '#7a3a2a', bottom: '#3a2e28', accent: '#33363d', apron: true, beard: true, bulk: 1.32, scale: 1.06 }, weapon: 'hammer' },
  npc_elara: { look: { skin: '#f0d6c0', hair: '#d8dcec', top: '#9fd0ff', bottom: '#e8ecf6', accent: '#d8b45a', robe: true, longHair: true, hat: 'none' }, weapon: 'chisel' },
  npc_aurelia: { look: { skin: '#e8c8a8', hair: '#6a3a1c', top: '#c89b3c', bottom: '#5a2a3a', accent: '#f2e2a8', robe: true, longHair: true, hat: 'crown', cloak: '#7a2a3a' }, weapon: 'scale_staff' },
  npc_vesper: { look: { skin: '#d8d2c4', hair: '#3a5a3a', top: '#3a4a3a', bottom: '#2a2e2a', accent: '#9ad17a', robe: true, hat: 'hood', cloak: '#2a3a2e' }, weapon: 'flask' },
  npc_krell: { look: { skin: '#c49a78', hair: '#8a8a8a', top: '#4a4a52', bottom: '#2a2a30', accent: '#8a2a22', bulk: 1.15, scale: 1.05, hat: 'bandana', beard: true }, weapon: 'katana' },
  npc_darius: { look: { skin: '#dab090', hair: '#3a2a1c', top: '#2d5a88', bottom: '#3a3f4a', accent: '#d8b45a', hat: 'cap', bulk: 1.05, cloak: '#2d5a88' }, weapon: 'iron_sword' },
  npc_sylva: { look: { skin: '#e6cdb8', hair: '#14121a', top: '#2f4f4f', bottom: '#1c2424', accent: '#6fe0d0', hat: 'hood', cloak: '#1f3535', scale: 0.97 }, weapon: 'dagger' },
  npc_ren: { look: { skin: '#c8a080', hair: '#4a3020', top: '#4a3a2a', bottom: '#2a2420', accent: '#b3423a', hat: 'cap', bulk: 1.06 }, weapon: 'none' },
  npc_orla: { look: { skin: '#b98a6a', hair: '#e0d8c0', top: '#5a7a4a', bottom: '#4a3a2a', accent: '#c9b86a', hat: 'wide', cloak: '#4a5a3a', longHair: true, scale: 0.96 }, weapon: 'bow' },
  npc_nyx: { look: { skin: '#cfc6d8', hair: '#e8e0ff', top: '#3a2a5a', bottom: '#1c1630', accent: '#8d6bff', robe: true, hat: 'hood', cloak: '#241a3a', scale: 1.04 }, weapon: 'staff' },
  npc_henrik: { look: { skin: '#b07a58', hair: '#d8d0c0', top: '#2f6f9a', bottom: '#e6dcc4', accent: '#c89b3c', hat: 'wide', beard: true, bulk: 1.2, cloak: '#1f4a6a' }, weapon: 'none' },
  actor_collector: { look: { skin: '#d0b090', hair: '#1c1c1c', top: '#3a3026', bottom: '#2a2420', accent: '#c89b3c', hat: 'cap', bulk: 1.15, cloak: '#2a2420' }, weapon: 'none' },
};
const PLAYER_TOPS = ['#8a5a3a', '#4a6a8a', '#6a4a7a', '#4a7a5a', '#8a4a4a', '#7a6a3a'];
export function playerLook(name: string, classId: string, aura: string): Look {
  let h = 0; for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  const awakened = classId !== 'wanderer';
  return { skin: ['#e8c3a4', '#d2a37f', '#b98a6a', '#f0d6c0'][h % 4], hair: ['#2e1c12', '#6a3a1c', '#1c1c24', '#b9a27a', '#8a2a22'][(h >>> 3) % 5], top: awakened ? '#2a2e3e' : PLAYER_TOPS[(h >>> 6) % 6], bottom: '#3a3530', accent: awakened ? aura : '#c9b27a', hat: 'none', longHair: (h >>> 9) % 2 === 0, cloak: awakened ? aura : ['#5a4632', '#3a4a5a', '#4a3a4a'][(h >>> 11) % 3] };
}
