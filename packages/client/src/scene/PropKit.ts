// 소품 킷: 26종 소품 + 채집 노드 + 플레이어 기념물(6 모티프 × 5 재질)
import * as THREE from 'three';
import { ITEMS, type GatherNodeDef, type MonumentState, type PropDef, type PropType } from '@aethel/shared';
import { boxGeo, cylGeo, registerAsset, type BuildContext, type MatKey } from './geo';
import { createAuraMaterial } from './shaders';
import { getTexture } from './proceduralTextures';
import { kitPieces, kitReady } from './kit';

type C = THREE.ColorRepresentation;
class P {
  constructor(public ctx: BuildContext, public d: PropDef, public y: number) {}
  private rot(lx: number, lz: number): [number, number] { const c = Math.cos(this.d.rot), s = Math.sin(this.d.rot); return [lx * c + lz * s, -lx * s + lz * c]; }
  box(m: MatKey, w: number, h: number, dd: number, lx: number, ly: number, lz: number, c?: C, ry = 0, rx = 0, rz = 0): void { const [x, z] = this.rot(lx, lz); this.ctx.b.add(m, boxGeo(w, h, dd, 2), this.d.x + x, this.y + ly, this.d.z + z, this.d.rot + ry, c, rx, rz); }
  cyl(m: MatKey, rt: number, rb: number, h: number, lx: number, ly: number, lz: number, seg = 10, c?: C, rx = 0, rz = 0): void { const [x, z] = this.rot(lx, lz); this.ctx.b.add(m, cylGeo(rt, rb, h, seg, 2), this.d.x + x, this.y + ly, this.d.z + z, this.d.rot, c, rx, rz); }
  geo(m: MatKey, g: THREE.BufferGeometry, lx: number, ly: number, lz: number, c?: C, ry = 0, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1): void { const [x, z] = this.rot(lx, lz); this.ctx.b.add(m, g, this.d.x + x, this.y + ly, this.d.z + z, this.d.rot + ry, c, rx, rz, sx, sy, sz); }
  /** Blender 킷 파트를 배치에 넣는다. map: 역할 → [재질 키, 색] */
  kit(name: string, map: Record<string, [MatKey, C]>, ry = 0, sc = 1): boolean {
    if (!kitReady()) return false; const ps = kitPieces(name); if (!ps.length) return false;
    for (const pc of ps) { const m = map[pc.role] ?? ['plain', '#888888']; this.geo(m[0], pc.geo.clone(), 0, 0, 0, m[1], ry, 0, 0, sc, sc, sc); } return true;
  }
  light(ly: number, color: string, intensity: number, distance: number, flicker = 0.3, nightOnly = true, lx = 0, lz = 0): void { const [x, z] = this.rot(lx, lz); this.ctx.lights.push({ x: this.d.x + x, y: this.y + ly, z: this.d.z + z, color, intensity, distance, flicker, nightOnly }); }
}

const props: Record<PropType, (p: P) => void> = {
  fountain(p) {
    p.cyl('marble', 5.4, 5.6, 0.5, 0, 0.25, 0, 28); p.geo('marble', new THREE.TorusGeometry(4.9, 0.45, 8, 32), 0, 0.75, 0, undefined, 0, Math.PI / 2);
    p.cyl('glow', 4.6, 4.6, 0.06, 0, 0.82, 0, 28, '#3f8fb8'); p.cyl('marble', 1.1, 1.5, 2.4, 0, 1.6, 0, 12); p.cyl('marble', 2.6, 0.9, 0.5, 0, 3.0, 0, 20); p.cyl('glow', 2.3, 2.3, 0.05, 0, 3.24, 0, 20, '#58a8d0');
    p.cyl('marble', 0.5, 0.7, 1.8, 0, 4.1, 0, 10); p.geo('obsidian', new THREE.IcosahedronGeometry(0.75, 1), 0, 5.5, 0);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; p.cyl('glow', 0.05, 0.1, 2.2, Math.cos(a) * 1.5, 2.2, Math.sin(a) * 1.5, 5, '#9fd8f0', Math.sin(a) * 0.5, -Math.cos(a) * 0.5); }
    const rings = new THREE.Group(); rings.position.set(p.d.x, p.y + 5.5, p.d.z); const gm = new THREE.MeshBasicMaterial({ color: '#9fd0ff', toneMapped: false });
    const rs = [1.5, 1.15].map((r, i) => { const m = new THREE.Mesh(new THREE.TorusGeometry(r, 0.04, 5, 36), gm); m.rotation.x = 1 + i; rings.add(m); return m; });
    p.ctx.extras.push(rings); p.ctx.animated.push({ update(t) { rs[0].rotation.y = t * 0.6; rs[1].rotation.z = -t * 0.8; rings.position.y = p.y + 5.5 + Math.sin(t) * 0.12; } });
    p.light(3.4, '#8fd0ff', 1.4, 22, 0.1);
  },
  lamp(p) {
    if (p.kit('prop_lamp', { rock: ['stone', '#77726c'], iron: ['metal', '#2b2622'], glow: ['glow', '#ffc46b'] })) { p.light(3.6, '#ffc46b', 1.7, 20, 0.2, true, 0.62, 0); return; }
    p.cyl('stone', 0.34, 0.4, 0.4, 0, 0.2, 0, 8, '#6f6b66'); p.cyl('metal', 0.08, 0.11, 3.8, 0, 2.2, 0, 6, '#2b2622'); p.box('metal', 0.9, 0.07, 0.07, 0.3, 4.0, 0, '#2b2622');
    p.box('metal', 0.5, 0.08, 0.5, 0.62, 3.92, 0, '#2b2622'); p.box('glow', 0.36, 0.52, 0.36, 0.62, 3.6, 0, '#ffc46b'); p.cyl('metal', 0.0, 0.3, 0.26, 0.62, 4.06, 0, 4, '#2b2622');
    p.light(3.6, '#ffc46b', 1.7, 20, 0.2, true, 0.62, 0);
  },
  red_lantern(p) {
    p.cyl('wood', 0.07, 0.09, 3.6, 0, 1.8, 0, 6, '#2e2118'); p.box('wood', 1.0, 0.08, 0.08, 0.4, 3.5, 0, '#2e2118'); p.cyl('plain', 0.01, 0.01, 0.4, 0.8, 3.3, 0, 3, '#111');
    p.geo('glow', new THREE.SphereGeometry(0.32, 10, 8), 0.8, 2.9, 0, '#ff3b30', 0, 0, 0, 1, 1.2, 1); p.cyl('metal', 0.14, 0.14, 0.08, 0.8, 3.28, 0, 8, '#1c1512'); p.cyl('metal', 0.14, 0.14, 0.08, 0.8, 2.52, 0, 8, '#1c1512');
    p.light(2.9, '#ff3b30', 1.7, 16, 0.3, false, 0.8, 0);
  },
  brazier(p) {
    for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; p.cyl('metal', 0.05, 0.05, 1.5, Math.cos(a) * 0.28, 0.72, Math.sin(a) * 0.28, 5, '#2b2622', Math.sin(a) * 0.3, -Math.cos(a) * 0.3); }
    p.cyl('metal', 0.56, 0.3, 0.4, 0, 1.5, 0, 10, '#2b2622'); p.geo('glow', new THREE.ConeGeometry(0.36, 0.9, 7), 0, 2.1, 0, '#ff7a2a'); p.geo('glow', new THREE.ConeGeometry(0.2, 0.6, 6), 0, 2.0, 0, '#ffd27a');
    p.ctx.embers.push({ x: p.d.x, y: p.y + 2.2, z: p.d.z }); p.light(2.2, '#ff8a3c', 2.0, 22, 0.5);
  },
  campfire(p) {
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; p.geo('stone', new THREE.DodecahedronGeometry(0.24, 0), Math.cos(a) * 0.85, 0.12, Math.sin(a) * 0.85, '#7a756c', a); }
    for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI; p.cyl('wood', 0.11, 0.13, 1.3, 0, 0.3, 0, 6, '#3a2a1c', Math.PI / 2 - 0.5, 0); void a; }
    p.cyl('wood', 0.11, 0.13, 1.3, 0.1, 0.25, 0, 6, '#4a3423', 0, Math.PI / 2 - 0.4); p.cyl('wood', 0.11, 0.13, 1.3, 0, 0.25, 0.1, 6, '#4a3423', Math.PI / 2 - 0.4, 0);
    p.geo('glow', new THREE.ConeGeometry(0.42, 1.3, 7), 0, 0.9, 0, '#ff6a1a'); p.geo('glow', new THREE.ConeGeometry(0.24, 0.8, 6), 0.05, 0.7, 0.05, '#ffe08a');
    p.cyl('wood', 0.3, 0.3, 1.6, 1.9, 0.3, 0.4, 8, '#6b4a2e', 0, Math.PI / 2); p.ctx.embers.push({ x: p.d.x, y: p.y + 1.2, z: p.d.z }); p.ctx.smoke.push({ x: p.d.x, y: p.y + 1.8, z: p.d.z });
    p.light(1.4, '#ff7a2a', 2.6, 24, 0.55, false);
  },
  notice(p) {
    for (const sx of [-1, 1]) p.box('wood', 0.18, 2.8, 0.18, sx * 1.1, 1.4, 0, '#4a3423'); p.box('wood', 2.5, 1.6, 0.1, 0, 1.9, 0, '#7a5636'); p.box('roof', 2.9, 0.14, 0.7, 0, 2.9, 0, '#c9d6ff', 0, 0.25);
    const papers: Array<[number, number, C]> = [[-0.7, 2.2, '#efe6d2'], [0.1, 2.1, '#e6d9b8'], [0.8, 2.25, '#f4ecd8'], [-0.4, 1.55, '#e9dcc0'], [0.55, 1.5, '#d9c9a0']];
    papers.forEach(([lx, ly, c], i) => p.box('plain', 0.55, 0.62, 0.02, lx, ly, 0.07, c, 0, 0, (i % 3 - 1) * 0.08)); p.box('glow', 0.08, 0.08, 0.03, 0.1, 2.38, 0.09, '#d83a3a');
  },
  well(p) {
    p.cyl('stone', 1.3, 1.4, 0.9, 0, 0.45, 0, 14, '#9c978e'); p.cyl('glow', 1.0, 1.0, 0.04, 0, 0.6, 0, 14, '#1c3a55');
    for (const sx of [-1, 1]) p.box('wood', 0.16, 2.4, 0.16, sx * 1.1, 1.6, 0, '#5a4030'); p.cyl('wood', 0.1, 0.1, 2.4, 0, 2.3, 0, 6, '#4a3423', 0, Math.PI / 2);
    p.geo('roof', new THREE.ConeGeometry(1.9, 1.0, 4), 0, 3.3, 0, '#c9d6ff', Math.PI / 4); p.cyl('wood', 0.22, 0.18, 0.34, 0.3, 1.2, 0, 8, '#6b4a2e');
  },
  bench(p) { if (p.kit('prop_bench', { wood: ['wood', '#8a6240'], iron: ['metal', '#2b2622'] })) return; p.box('wood', 1.9, 0.1, 0.55, 0, 0.5, 0, '#7a5636'); p.box('wood', 1.9, 0.5, 0.08, 0, 0.85, -0.26, '#7a5636', 0, -0.15); for (const sx of [-1, 1]) p.box('stone', 0.16, 0.5, 0.5, sx * 0.8, 0.25, 0, '#8a857c'); },
  barrel(p) { if (p.kit('prop_barrel', { wood: ['wood', '#8f6c46'], wooddark: ['wood', '#5f4129'], iron: ['metal', '#3a3d45'] })) return; p.cyl('wood', 0.5, 0.5, 0.5, 0, 0.25, 0, 12, '#7a5636'); p.cyl('wood', 0.56, 0.56, 0.3, 0, 0.6, 0, 12, '#8a6a42'); p.cyl('wood', 0.5, 0.5, 0.42, 0, 0.94, 0, 12, '#7a5636'); p.cyl('metal', 0.57, 0.57, 0.06, 0, 0.42, 0, 12, '#3a3d45'); p.cyl('metal', 0.57, 0.57, 0.06, 0, 0.78, 0, 12, '#3a3d45'); },
  crate(p) { if (p.kit('prop_crate', { wood: ['wood', '#a07a4e'], wooddark: ['wood', '#6b4a2e'] }, 0.2)) return; p.box('wood', 1.2, 1.2, 1.2, 0, 0.6, 0, '#9a744a', 0.2); p.box('wood', 1.28, 0.14, 1.28, 0, 0.14, 0, '#6b4a2e', 0.2); p.box('wood', 1.28, 0.14, 1.28, 0, 1.08, 0, '#6b4a2e', 0.2); },
  signpost(p) { p.cyl('wood', 0.09, 0.11, 2.6, 0, 1.3, 0, 6, '#4a3423'); p.box('wood', 1.4, 0.34, 0.08, 0.5, 2.2, 0, '#8a6a42', 0.3); p.box('wood', 1.3, 0.34, 0.08, -0.45, 1.75, 0, '#7a5636', -0.5); },
  sewer(p) { p.cyl('stone', 1.2, 1.2, 0.12, 0, 0.06, 0, 16, '#5c5852'); p.cyl('metal', 0.95, 0.95, 0.1, 0, 0.1, 0, 16, '#1e2024'); for (let i = -2; i <= 2; i++) p.box('metal', 0.08, 0.06, 1.7, i * 0.32, 0.17, 0, '#3a3d45'); p.cyl('glow', 0.9, 0.9, 0.02, 0, 0.13, 0, 12, '#16301f'); },
  anvil(p) { p.cyl('wood', 0.5, 0.56, 0.8, 0, 0.4, 0, 10, '#5a4030'); p.box('metal', 0.6, 0.2, 0.4, 0, 0.9, 0, '#33363d'); p.box('metal', 0.36, 0.22, 0.3, 0, 1.1, 0, '#33363d'); p.box('metal', 1.1, 0.26, 0.46, 0, 1.34, 0, '#454952'); p.geo('metal', new THREE.ConeGeometry(0.2, 0.6, 8), 0.82, 1.34, 0, '#454952', 0, 0, -Math.PI / 2); p.box('glow', 0.5, 0.05, 0.12, -0.1, 1.5, 0, '#ff8a3c'); p.ctx.embers.push({ x: p.d.x, y: p.y + 1.6, z: p.d.z }); },
  workbench(p) {
    p.box('wood', 2.6, 0.16, 1.3, 0, 1.0, 0, '#8a6a42'); for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.box('wood', 0.16, 1.0, 0.16, sx * 1.15, 0.5, sz * 0.5, '#5a4030'); p.box('wood', 2.4, 0.1, 1.1, 0, 0.3, 0, '#6b4a2e');
    p.box('marble', 0.7, 0.8, 0.6, -0.6, 1.5, 0, undefined, 0.3); p.box('metal', 0.5, 0.06, 0.06, 0.4, 1.12, 0.2, '#b8bcc6', 0.5); p.box('wood', 0.3, 0.12, 0.12, 0.8, 1.14, -0.2, '#5a4030', -0.3); p.box('glow', 0.14, 0.14, 0.14, -0.6, 2.0, 0, '#9fd0ff', 0.7, 0.7);
    p.box('wood', 0.12, 2.6, 0.12, 1.25, 1.3, -0.6, '#4a3423'); p.box('glow', 0.24, 0.34, 0.24, 1.25, 2.5, -0.35, '#bfe0ff'); p.light(2.4, '#bfe0ff', 1.5, 14, 0.1, false, 1.25, -0.35);
  },
  alchemy_table(p) {
    p.box('wood', 2.2, 0.14, 1.1, 0, 0.95, 0, '#4a3a55'); for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.box('wood', 0.14, 0.95, 0.14, sx * 0.95, 0.47, sz * 0.42, '#3a2a45');
    const cols: C[] = ['#8df07a', '#c58aff', '#ff7ab0', '#7ad8ff']; cols.forEach((c, i) => { const lx = -0.75 + i * 0.5; p.cyl('glow', 0.14, 0.2, 0.34, lx, 1.2, (i % 2) * 0.2 - 0.1, 8, c); p.cyl('plain', 0.06, 0.08, 0.26, lx, 1.5, (i % 2) * 0.2 - 0.1, 6, '#cfe6ee'); });
    p.cyl('metal', 0.3, 0.2, 0.3, 0.2, 1.2, 0.3, 8, '#6b5a3a'); p.cyl('metal', 0.03, 0.03, 1.0, 0.5, 1.6, 0.3, 4, '#9a7a3a', 0, 0.8); p.light(1.6, '#c58aff', 1.2, 12, 0.3, false);
  },
  pedestal(p) { p.box('marble', 0.9, 0.2, 0.9, 0, 0.1, 0); p.cyl('marble', 0.3, 0.36, 0.9, 0, 0.65, 0, 10); p.box('marble', 0.8, 0.16, 0.8, 0, 1.18, 0); const i = Number(p.d.id.replace(/\D/g, '')) % 4; p.geo(i % 2 ? 'obsidian' : 'wood', i < 2 ? new THREE.OctahedronGeometry(0.28, 0) : new THREE.TorusKnotGeometry(0.17, 0.06, 40, 6), 0, 1.6, 0, '#e8d8b8'); },
  dummy() { /* 목인은 흔들림 애니메이션 때문에 개별 오브젝트(buildDummy)로 만든다 */ },
  dummy_steel() {},
  pillar(p) {
    const h = 9 * p.d.scale; p.box('marble', 2.4, 0.5, 2.4, 0, 0.25, 0); p.box('marble', 2.0, 0.4, 2.0, 0, 0.7, 0);
    const n = Math.max(2, Math.round(h / 1.6)); for (let i = 0; i < n; i++) p.cyl('marble', 0.82 - i * 0.012, 0.86 - i * 0.012, h / n - 0.04, (i % 2) * 0.02, 0.9 + (i + 0.5) * (h / n), 0, 14);
    if (p.d.scale >= 0.99) { p.cyl('marble', 1.2, 0.84, 0.5, 0, h + 1.15, 0, 14); p.box('marble', 2.6, 0.4, 2.6, 0, h + 1.6, 0); }
    else { p.geo('marble', new THREE.DodecahedronGeometry(0.75, 0), 0, h + 0.9, 0, '#d9d9e8', 0.7, 0.4, 0.2, 1, 0.5, 1); p.geo('marble', new THREE.DodecahedronGeometry(0.9, 0), 1.9, 0.5, 0.6, '#cfcfe0', 1.3, 0.3); p.cyl('marble', 0.8, 0.8, 1.8, -1.6, 0.8, -1.3, 12, '#cfcfe0', Math.PI / 2 - 0.1, 0.5); }
    p.box('glow', 0.08, 0.9, 0.08, 0, 2.6, 0.87, '#8d6bff');
  },
  altar(p) {
    for (let i = 0; i < 3; i++) p.cyl('marble', 4.4 - i * 0.8, 4.6 - i * 0.8, 0.34, 0, 0.17 + i * 0.34, 0, 24); p.box('obsidian', 3.2, 1.2, 1.8, 0, 1.62, 0); p.box('marble', 3.6, 0.2, 2.2, 0, 2.32, 0);
    p.geo('glow', new THREE.OctahedronGeometry(0.42, 0), 0, 3.6, 0, '#b89cff'); for (const sx of [-1, 1]) { p.cyl('metal', 0.1, 0.16, 1.0, sx * 1.3, 2.9, 0, 6, '#c9a64e'); p.geo('glow', new THREE.ConeGeometry(0.12, 0.4, 6), sx * 1.3, 3.6, 0, '#c58aff'); }
    p.light(3.6, '#9a7aff', 2.4, 30, 0.25, false);
  },
  rock() { /* 인스턴싱(NatureKit) */ },
  duel_ring(p) {
    const r = p.d.scale; p.cyl('plain', r, r, 0.08, 0, 0.04, 0, 40, '#c9b48a'); p.geo('stone', new THREE.TorusGeometry(r, 0.28, 6, 44), 0, 0.14, 0, '#9c978e', 0, Math.PI / 2);
    p.geo('glow', new THREE.TorusGeometry(r * 0.5, 0.05, 4, 40), 0, 0.1, 0, '#b3423a', 0, Math.PI / 2); for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + 0.78; p.cyl('wood', 0.12, 0.14, 2.6, Math.cos(a) * (r + 0.6), 1.3, Math.sin(a) * (r + 0.6), 6, '#4a3423'); p.ctx.flags.push({ x: p.d.x + Math.cos(a) * (r + 0.6), y: p.y + 2.4, z: p.d.z + Math.sin(a) * (r + 0.6), ry: a, w: 1.2, h: 0.7, color: '#b3423a' }); }
  },
  rune_ring(p) {
    const r = p.d.scale; const g = new THREE.Group(); g.position.set(p.d.x, p.y + 0.12, p.d.z);
    const m1 = new THREE.MeshBasicMaterial({ color: '#8d6bff', toneMapped: false, transparent: true, opacity: 0.9 });
    const flat = [r, r * 0.72].map((rr) => { const m = new THREE.Mesh(new THREE.TorusGeometry(rr, 0.07, 4, 64), m1); m.rotation.x = Math.PI / 2; g.add(m); return m; });
    const runes = new THREE.Group(); for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; const b = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.02, 0.7), m1); b.position.set(Math.cos(a) * r * 0.86, 0, Math.sin(a) * r * 0.86); b.rotation.y = -a + (i % 2 ? 0.6 : -0.6); runes.add(b); } g.add(runes);
    const sky = [5.2, 4.2, 3.2].map((rr, i) => { const m = new THREE.Mesh(new THREE.TorusGeometry(rr, 0.09, 5, 56), m1); m.position.y = 9 + i * 0.3; m.rotation.x = 0.6 + i * 0.7; g.add(m); return m; });
    const aura = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.72, r * 0.72, 14, 28, 1, true), createAuraMaterial('#8d6bff')); aura.position.y = 7; g.add(aura);
    p.ctx.extras.push(g);
    p.ctx.animated.push({ update(t) { runes.rotation.y = t * 0.15; flat[1].rotation.z = -t * 0.3; sky[0].rotation.y = t * 0.4; sky[1].rotation.x = 0.6 + t * 0.5; sky[2].rotation.z = t * 0.7; const e = eclipseLevel.value; m1.color.setRGB(0.55 + e * 0.45, 0.42 - e * 0.3, 1 - e * 0.75); (aura.material as THREE.ShaderMaterial).uniforms.uTime.value = t; (aura.material as THREE.ShaderMaterial).uniforms.uIntensity.value = 0.35 + e * 1.4; ((aura.material as THREE.ShaderMaterial).uniforms.uColor.value as THREE.Color).copy(m1.color); } });
  },
  booth(p) {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.box('wood', 0.14, 2.7, 0.14, sx * 1.4, 1.35, sz * 0.9, '#2e2118'); p.box('plain', 3.3, 0.08, 2.4, 0, 2.75, 0.1, '#2a2233', 0, 0.2); p.box('plain', 3.0, 1.9, 0.05, 0, 1.75, -0.92, '#3a2e44');
    p.box('wood', 2.9, 0.9, 0.8, 0, 0.45, 0.45, '#3f3026'); p.box('plain', 3.0, 0.05, 0.95, 0, 0.92, 0.45, '#5a2a3a'); const cs: C[] = ['#8df07a', '#c9a64e', '#d83a3a', '#7ad8ff']; cs.forEach((c, i) => p.box(i % 2 ? 'glow' : 'metal', 0.26, 0.26, 0.26, -1.0 + i * 0.66, 1.08, 0.45, c, i));
    p.geo('glow', new THREE.SphereGeometry(0.2, 8, 6), 1.3, 2.3, 0.9, '#ff3b30'); p.light(2.3, '#ff3b30', 1.2, 12, 0.3, false, 1.3, 0.9);
  },
  ship(p) {
    // 헨릭의 무역선: 선체(늘린 원통 절반) + 갑판 + 돛대 2 + 돛(바람에 펄럭임)
    const hull = new THREE.CylinderGeometry(3.4, 2.2, 22, 14, 1, false, 0, Math.PI); hull.rotateZ(Math.PI / 2); hull.rotateX(Math.PI); p.geo('wood', hull, 0, 1.0, 0, '#6b4a2e', Math.PI / 2, 0, 0, 1, 1, 1);
    p.box('wood', 6.0, 0.3, 21, 0, 1.2, 0, '#8a6a42'); p.box('wood', 6.4, 1.0, 0.3, 0, 1.8, 10.5, '#5a4030'); p.box('wood', 6.4, 1.0, 0.3, 0, 1.8, -10.5, '#5a4030'); for (const sx of [-1, 1]) p.box('wood', 0.25, 1.0, 21, sx * 3.1, 1.8, 0, '#5a4030');
    p.box('wood', 5.6, 2.4, 5, 0, 2.6, -7.5, '#7a5636'); p.box('wood', 6.0, 0.3, 5.4, 0, 3.9, -7.5, '#5a4030'); p.box('window', 0.8, 0.8, 0.1, -1.4, 2.8, -4.96); p.box('window', 0.8, 0.8, 0.1, 1.4, 2.8, -4.96);
    for (const [lz, h] of [[3, 17], [-3.5, 14]] as Array<[number, number]>) { p.cyl('wood', 0.22, 0.3, h, 0, 1.2 + h / 2, lz, 8, '#4a3423'); p.box('wood', 8, 0.2, 0.2, 0, h - 1, lz, '#4a3423'); p.box('wood', 6.5, 0.2, 0.2, 0, h * 0.5, lz, '#4a3423');
      const c = Math.cos(p.d.rot), s = Math.sin(p.d.rot); p.ctx.flags.push({ x: p.d.x + lz * s - 3.6 * c, y: p.y + h * 0.74 + 0.4, z: p.d.z + lz * c + 3.6 * s, ry: p.d.rot, w: 7.2, h: h * 0.44, color: '#e6dcc4' }); }
    p.cyl('wood', 0.14, 0.2, 9, 0, 4.2, 12.6, 6, '#4a3423', 1.1, 0); p.ctx.flags.push({ x: p.d.x, y: p.y + 19.6, z: p.d.z + 3, ry: 0.4, w: 2.2, h: 1.2, color: '#c89b3c' });
    p.box('glow', 0.3, 0.4, 0.3, 2.6, 3.0, 9.8, '#ffc46b'); p.light(3.2, '#ffc46b', 1.6, 20, 0.2, true, 2.6, 9.8);
  },
  rowboat(p) { const hull = new THREE.CylinderGeometry(0.9, 0.6, 4.4, 10, 1, false, 0, Math.PI); hull.rotateZ(Math.PI / 2); hull.rotateX(Math.PI); p.geo('wood', hull, 0, 0.1, 0, '#7a5636', Math.PI / 2); p.box('wood', 1.5, 0.08, 0.4, 0, 0.1, 0.6, '#9a744a'); p.box('wood', 1.5, 0.08, 0.4, 0, 0.1, -0.8, '#9a744a'); p.box('wood', 0.08, 0.08, 3.0, 0.9, 0.3, 0, '#5a4030', 0.2, 0, 0.3); },
};
/** 성식 강도(0~1) — 룬 고리·제단이 참조 */
export const eclipseLevel = { value: 0 };
for (const [type, fn] of Object.entries(props)) registerAsset<PropDef>(`prop:${type}`, (ctx, def, y) => fn(new P(ctx, def, y)));

/** 훈련 목인: 타격 시 흔들리는 개별 오브젝트 */
export function buildDummy(steel: boolean): THREE.Group {
  const g = new THREE.Group(); const wood = getTexture('carvedWood');
  const body = new THREE.MeshStandardMaterial(steel ? { color: '#8a909c', metalness: 0.85, roughness: 0.35 } : { map: wood.map, normalMap: wood.normalMap, color: '#c9a27a', roughness: 0.85 });
  const dark = new THREE.MeshStandardMaterial({ color: steel ? '#3a3d45' : '#4a3423', roughness: 0.8, metalness: steel ? 0.7 : 0 });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.65, 0.22, 10), dark); base.position.y = 0.11; g.add(base);
  const pivot = new THREE.Group(); pivot.name = 'pivot'; g.add(pivot);
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rz = 0) => { const me = new THREE.Mesh(geo, m); me.position.set(x, y, z); me.rotation.z = rz; me.castShadow = true; pivot.add(me); return me; };
  add(new THREE.CylinderGeometry(0.11, 0.13, 1.1, 8), dark, 0, 0.6, 0); add(new THREE.CylinderGeometry(0.36, 0.3, 1.0, 10), body, 0, 1.55, 0); add(new THREE.SphereGeometry(0.27, 10, 8), body, 0, 2.3, 0);
  add(new THREE.CylinderGeometry(0.08, 0.08, 1.7, 6), dark, 0, 1.8, 0, Math.PI / 2); add(new THREE.BoxGeometry(0.5, 0.6, 0.06), dark, 0, 1.6, 0.34);
  if (steel) add(new THREE.ConeGeometry(0.3, 0.3, 8), dark, 0, 2.62, 0); else { const st = add(new THREE.TorusGeometry(0.31, 0.05, 5, 12), new THREE.MeshStandardMaterial({ color: '#b3423a' }), 0, 1.75, 0); st.rotation.x = Math.PI / 2; }
  return g;
}

export function buildGatherNode(def: GatherNodeDef): THREE.Group {
  const g = new THREE.Group();
  if (def.kind === 'herb') {
    const leaf = new THREE.MeshStandardMaterial({ color: '#7fd0a0', emissive: '#3fae82', emissiveIntensity: 0.7, roughness: 0.6, side: THREE.DoubleSide });
    for (let i = 0; i < 6; i++) { const m = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.7, 4), leaf); const a = (i / 6) * Math.PI * 2; m.position.set(Math.cos(a) * 0.18, 0.32, Math.sin(a) * 0.18); m.rotation.set(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5); g.add(m); }
    const bud = new THREE.Mesh(new THREE.SphereGeometry(0.09, 6, 5), new THREE.MeshBasicMaterial({ color: '#d8fff0', toneMapped: false })); bud.position.y = 0.62; g.add(bud);
  } else if (def.kind === 'ore') {
    const rune = def.itemId === 'obsidian_runed'; const t = getTexture(rune ? 'runedObsidian' : 'cobblestone');
    const rock = new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normalMap, color: rune ? '#ffffff' : def.itemId === 'ore_iron' ? '#8a7a70' : '#a8aab2', roughness: 0.7, ...(rune ? { emissive: '#6a4cff', emissiveMap: t.map, emissiveIntensity: 1.5 } : {}) });
    for (const [x, y, z, s] of [[0, 0.4, 0, 0.75], [0.6, 0.25, 0.2, 0.45], [-0.5, 0.22, -0.3, 0.4]]) { const m = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), rock); m.position.set(x, y, z); m.rotation.set(x * 3, z * 5, y); m.castShadow = true; g.add(m); }
    if (!rune) for (let i = 0; i < 4; i++) { const sp = new THREE.Mesh(new THREE.OctahedronGeometry(0.09, 0), new THREE.MeshBasicMaterial({ color: def.itemId === 'ore_iron' ? '#ffb07a' : '#dfe6f2', toneMapped: false })); sp.position.set(Math.cos(i * 1.7) * 0.5, 0.5 + (i % 2) * 0.3, Math.sin(i * 1.7) * 0.5); g.add(sp); }
  } else {
    const t = getTexture('carvedWood'); const m = new THREE.MeshStandardMaterial({ map: t.map, color: '#e6dcc8', roughness: 0.8 });
    for (const [x, y, z] of [[0, 0.22, 0], [0.46, 0.22, 0], [0.23, 0.6, 0]]) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 1.5, 8), m); l.rotation.x = Math.PI / 2; l.position.set(x - 0.2, y, z); l.castShadow = true; g.add(l); }
  }
  return g;
}

// ── 기념물 ─────────────────────────────────────────────────────────────────
const MAT_TEX: Record<string, 'carvedWood' | 'cobblestone' | 'astralMarble' | 'runedObsidian'> = { wood_birch: 'carvedWood', stone_granite: 'cobblestone', ingot_bronze: 'cobblestone', marble_astral: 'astralMarble', obsidian_runed: 'runedObsidian' };
export function buildMonument(m: MonumentState): THREE.Group {
  const g = new THREE.Group(); const t = getTexture(MAT_TEX[m.materialItemId] ?? 'cobblestone'); const base = ITEMS[m.materialItemId]?.color ?? '#bbbbbb';
  const bronze = m.materialItemId === 'ingot_bronze', obs = m.materialItemId === 'obsidian_runed', marble = m.materialItemId === 'marble_astral';
  const mat = new THREE.MeshStandardMaterial({ map: bronze ? null : t.map, normalMap: t.normalMap, color: bronze ? base : m.materialItemId === 'wood_birch' ? '#e6d6b8' : '#ffffff', roughness: bronze ? 0.35 : marble ? 0.3 : obs ? 0.25 : 0.8, metalness: bronze ? 0.9 : obs ? 0.3 : 0,
    ...(obs ? { emissive: '#6a4cff', emissiveMap: t.map, emissiveIntensity: 1.6 } : marble ? { emissive: '#8fa8ff', emissiveIntensity: 0.12 } : {}) });
  const glow = new THREE.MeshBasicMaterial({ color: m.masterpiece ? '#ffe2a0' : '#9fd0ff', toneMapped: false });
  const add = (geo: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, mm: THREE.Material = mat) => { const me = new THREE.Mesh(geo, mm); me.position.set(x, y, z); me.rotation.set(rx, ry, rz); me.castShadow = true; me.receiveShadow = true; g.add(me); return me; };
  const s = 0.8 + m.grade * 0.09 + m.quality / 400;
  add(new THREE.CylinderGeometry(1.5, 1.7, 0.4, 8), 0, 0.2, 0); add(new THREE.CylinderGeometry(1.15, 1.3, 0.35, 8), 0, 0.57, 0);
  const spin: THREE.Object3D[] = [];
  switch (m.motif) {
    case 'obelisk': add(new THREE.CylinderGeometry(0.34, 0.6, 4.6, 4), 0, 3.05, 0, 0, Math.PI / 4); add(new THREE.ConeGeometry(0.5, 0.9, 4), 0, 5.8, 0, 0, Math.PI / 4, 0, glow); for (let i = 0; i < 4; i++) add(new THREE.BoxGeometry(0.1, 0.5, 0.02), 0, 1.6 + i * 0.9, 0.42 - i * 0.045, 0, 0, 0, glow); break;
    case 'statue': add(new THREE.CylinderGeometry(0.26, 0.34, 1.5, 8), -0.24, 1.5, 0); add(new THREE.CylinderGeometry(0.26, 0.34, 1.5, 8), 0.24, 1.5, 0); add(new THREE.CylinderGeometry(0.62, 0.48, 1.5, 10), 0, 2.95, 0); add(new THREE.SphereGeometry(0.36, 12, 10), 0, 4.1, 0);
      add(new THREE.CylinderGeometry(0.15, 0.13, 1.4, 6), -0.72, 3.0, 0.15, 0.3, 0, -0.25); add(new THREE.CylinderGeometry(0.15, 0.13, 1.4, 6), 0.6, 2.9, 0.4, -0.9, 0, 0.2); add(new THREE.BoxGeometry(0.14, 3.2, 0.05), 0.55, 2.2, 0.85, 0, 0, 0, bronze ? mat : glow); add(new THREE.BoxGeometry(0.8, 0.1, 0.12), 0.55, 3.3, 0.85);
      add(new THREE.ConeGeometry(0.95, 2.2, 8, 1, true), 0, 2.6, -0.25, 0.12); break;
    case 'astrolabe': add(new THREE.CylinderGeometry(0.2, 0.3, 2.0, 8), 0, 1.75, 0); for (const [r, i] of [[1.5, 0], [1.2, 1], [0.9, 2]] as Array<[number, number]>) spin.push(add(new THREE.TorusGeometry(r, 0.08, 6, 36), 0, 3.9, 0, i * 0.8, i * 0.5, 0, i === 1 ? glow : mat)); add(new THREE.IcosahedronGeometry(0.4, 1), 0, 3.9, 0, 0, 0, 0, glow); break;
    case 'tree': add(new THREE.CylinderGeometry(0.3, 0.55, 2.6, 7), 0, 2.05, 0); for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; add(new THREE.CylinderGeometry(0.06, 0.16, 1.9, 5), Math.cos(a) * 0.7, 3.8 + (i % 2) * 0.3, Math.sin(a) * 0.7, Math.sin(a) * 0.8, 0, -Math.cos(a) * 0.8); add(new THREE.OctahedronGeometry(0.2, 0), Math.cos(a) * 1.35, 4.5 + (i % 2) * 0.3, Math.sin(a) * 1.35, 0, 0, 0, glow); } add(new THREE.IcosahedronGeometry(0.9, 0), 0, 4.9, 0); break;
    case 'blade': add(new THREE.BoxGeometry(0.5, 4.6, 0.12), 0, 3.0, 0, 0, 0, 0.06); add(new THREE.BoxGeometry(0.12, 4.2, 0.14), 0, 3.0, 0, 0, 0, 0.06, glow); add(new THREE.BoxGeometry(1.6, 0.22, 0.26), 0.14, 5.3, 0, 0, 0, 0.06); add(new THREE.CylinderGeometry(0.1, 0.1, 0.9, 6), 0.17, 5.85, 0, 0, 0, 0.06); add(new THREE.OctahedronGeometry(0.2, 0), 0.2, 6.4, 0, 0, 0, 0, glow); add(new THREE.DodecahedronGeometry(0.7, 0), 0.2, 0.9, 0.1); break;
    case 'beast': add(new THREE.BoxGeometry(0.8, 0.9, 1.9), 0, 1.9, 0, -0.35); add(new THREE.BoxGeometry(0.6, 0.7, 0.8), 0, 2.9, 0.9, -0.9); add(new THREE.ConeGeometry(0.2, 0.7, 4), 0, 3.5, 1.45, 0.6, Math.PI / 4); for (const sx of [-1, 1]) { add(new THREE.ConeGeometry(0.13, 0.4, 4), sx * 0.22, 3.45, 0.75); add(new THREE.CylinderGeometry(0.13, 0.11, 1.5, 5), sx * 0.3, 1.45, 0.75); add(new THREE.CylinderGeometry(0.16, 0.12, 1.0, 5), sx * 0.3, 1.15, -0.7); add(new THREE.SphereGeometry(0.05, 5, 4), sx * 0.15, 3.1, 1.25, 0, 0, 0, glow); } add(new THREE.CylinderGeometry(0.1, 0.04, 1.3, 5), 0, 1.6, -1.3, -1.0); break;
  }
  g.scale.setScalar(s);
  if (m.masterpiece) { const aura = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 1.9, 9, 20, 1, true), createAuraMaterial('#ffe2a0')); aura.position.y = 4.5; aura.name = 'aura'; g.add(aura); }
  g.userData.spin = spin; g.userData.title = `「${m.title}」`; g.userData.sub = `${m.ownerName} · ${ITEMS[m.materialItemId]?.name ?? ''}${m.masterpiece ? ' · 걸작' : ''}`;
  return g;
}
