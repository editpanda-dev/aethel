// 7구역 건축 킷: 24종 구조물을 절차적으로 조립한다. 모든 치수는 공유 콜라이더(StructureDef)와 1:1로 일치한다.
import * as THREE from 'three';
import { factionColor, type StructureDef, type StructureType } from '@aethel/shared';
import { boxGeo, cylGeo, gableGeo, registerAsset, type BuildContext, type MatKey } from './geo';
import { kitPieces, kitReady } from './kit';

type C = THREE.ColorRepresentation;
type KitMap = Record<string, [MatKey, C | undefined]>;
const _km = new THREE.Matrix4(), _kq = new THREE.Quaternion(), _ke = new THREE.Euler(), _kp = new THREE.Vector3(), _ks = new THREE.Vector3();
/** 변환을 적용한 뒤 월드 크기에 맞춰 상자 투영 UV를 다시 깐다(늘린 부품도 텍스처 밀도가 일정하다) */
function worldUv(g: THREE.BufferGeometry, tile: number): void {
  const p = g.attributes.position, uv = new Float32Array(p.count * 2); const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2); n.subVectors(b, a).cross(c.sub(a)); c.fromBufferAttribute(p, i + 2);
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z); const pts = [a, b, c];
    for (let k = 0; k < 3; k++) { const v = pts[k]; const u = ax > ay && ax > az ? [v.z, v.y] : ay > az ? [v.x, v.z] : [v.x, v.y]; uv[(i + k) * 2] = u[0] / tile; uv[(i + k) * 2 + 1] = u[1] / tile; }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}
/** 구조물 로컬 좌표계 도우미: a = 정면을 바라볼 때의 가로축, o = 정면 바깥 방향 */
class S {
  fx: number; fz: number; rx: number; rz: number; across: number; depth: number; even: boolean;
  constructor(public ctx: BuildContext, public d: StructureDef, public y: number) {
    const f = [[0, 1], [1, 0], [0, -1], [-1, 0]][d.rot]; this.fx = f[0]; this.fz = f[1]; this.rx = f[1]; this.rz = -f[0];
    this.even = d.rot % 2 === 0; this.across = this.even ? d.w : d.d; this.depth = this.even ? d.d : d.w;
  }
  wallMat: MatKey = 'plaster'; wallTint: C | undefined; oh = 0.6; shutter: C = '#4f6b4a';
  /** Blender 킷 부품을 놓는다. 없으면 false */
  kit(name: string, map: KitMap, lx: number, ly: number, lz: number, ry = 0, sx = 1, sy = 1, sz = 1, tile = 4): boolean {
    if (!kitReady()) return false; const ps = kitPieces(name); if (!ps.length) return false;
    _km.compose(_kp.set(this.d.x + lx, this.y + ly, this.d.z + lz), _kq.setFromEuler(_ke.set(0, ry, 0)), _ks.set(sx, sy, sz));
    for (const pc of ps) { const m = map[pc.role] ?? ['plain', '#888888']; const g = pc.geo.index ? pc.geo.toNonIndexed() : pc.geo.clone(); g.applyMatrix4(_km); worldUv(g, m[0] === 'roof' ? 3 : tile); this.ctx.b.add(m[0], g, 0, 0, 0, 0, m[1]); }
    return true;
  }
  /** 정면(side=1)·뒷면(-1)·측면(flank)의 바깥 방향 회전각 */
  yaw(side: 1 | -1, flank = false): number { return flank ? Math.atan2(this.rx * side, this.rz * side) : Math.atan2(this.fx * side, this.fz * side); }
  /** 월드축 박스 (lx,lz는 구조물 중심 기준, ly는 바닥 기준 박스 중심 높이) */
  box(m: MatKey, w: number, h: number, dd: number, lx: number, ly: number, lz: number, c?: C, ry = 0, rx = 0, rz = 0): void { this.ctx.b.add(m, boxGeo(w, h, dd), this.d.x + lx, this.y + ly, this.d.z + lz, ry, c, rx, rz); }
  cyl(m: MatKey, rt: number, rb: number, h: number, lx: number, ly: number, lz: number, seg = 10, c?: C, rx = 0, rz = 0): void { this.ctx.b.add(m, cylGeo(rt, rb, h, seg), this.d.x + lx, this.y + ly, this.d.z + lz, 0, c, rx, rz); }
  cone(m: MatKey, r: number, h: number, lx: number, ly: number, lz: number, seg = 4, c?: C): void { this.ctx.b.add(m, new THREE.ConeGeometry(r, h, seg), this.d.x + lx, this.y + ly, this.d.z + lz, seg === 4 ? Math.PI / 4 : 0, c); }
  gable(m: MatKey, w: number, dd: number, h: number, ly: number, c?: C, ridgeX = w >= dd, lx = 0, lz = 0): void {
    if (m === 'roof' && kitReady()) {
      const W = ridgeX ? w : dd, D = ridgeX ? dd : w, ry = ridgeX ? 0 : Math.PI / 2; const oh = Math.min(this.oh, D * 0.2);
      this.kit('bld_roof', { roof: ['roof', c], wood: ['wood', '#6b4c34'] }, lx, ly, lz, ry, W, h, D);
      this.kit('bld_gable_fill', { wall: [this.wallMat, this.wallTint], wood: ['wood', '#4a3423'] }, lx, ly, lz, ry, W - oh * 2 - 0.1, h * (D - oh * 2) / D, D - oh * 2); return;
    }
    this.ctx.b.add(m, gableGeo(w, dd, h, ridgeX), this.d.x + lx, this.y + ly, this.d.z + lz, 0, c);
  }
  /** 정면 기준 좌표 → 로컬 (a: 가로, o: 중심에서 정면 방향 거리) */
  loc(a: number, o: number): [number, number] { return [this.rx * a + this.fx * o, this.rz * a + this.fz * o]; }
  /** 정면에 붙는 판(가로 aw, 높이 h, 두께 t) */
  face(m: MatKey, aw: number, h: number, t: number, a: number, ly: number, out = 0, c?: C, side: 1 | -1 = 1): void {
    const [lx, lz] = this.loc(a, side * (this.depth / 2 + out)); this.even ? this.box(m, aw, h, t, lx, ly, lz, c) : this.box(m, t, h, aw, lx, ly, lz, c);
  }
  /** 측면(가로축 끝)에 붙는 판 */
  flank(m: MatKey, dw: number, h: number, t: number, o: number, ly: number, side: 1 | -1, out = 0, c?: C): void {
    const [lx, lz] = this.loc(side * (this.across / 2 + out), o); this.even ? this.box(m, t, h, dw, lx, ly, lz, c) : this.box(m, dw, h, t, lx, ly, lz, c);
  }
  light(a: number, ly: number, o: number, color: string, intensity = 1.6, distance = 18, flicker = 0.25, nightOnly = true): void {
    const [lx, lz] = this.loc(a, o); this.ctx.lights.push({ x: this.d.x + lx, y: this.y + ly, z: this.d.z + lz, color, intensity, distance, flicker, nightOnly });
  }
  lantern(a: number, ly: number, o: number, color = '#ffc46b'): void {
    const [lx, lz] = this.loc(a, o);
    if (this.kit('bld_lantern', { glow: ['glow', color], iron: ['metal', '#2b2622'] }, lx, ly, lz, this.yaw(1))) { this.light(a, ly, o, color, 1.4, 16); return; }
    this.box('metal', 0.34, 0.08, 0.34, lx, ly + 0.28, lz, '#2b2622'); this.box('glow', 0.26, 0.44, 0.26, lx, ly, lz, color);
    this.light(a, ly, o, color, 1.4, 16);
  }
  flag(a: number, ly: number, o: number, w: number, h: number, color: string, pole = true): void {
    const [lx, lz] = this.loc(a, o);
    if (pole) this.cyl('wood', 0.07, 0.09, h + 2.2, lx, ly - 0.2, lz, 6, '#3a2a1c');
    this.ctx.flags.push({ x: this.d.x + lx, y: this.y + ly + 0.6, z: this.d.z + lz, ry: Math.atan2(this.rx, this.rz) + (this.d.variant % 2 ? 0.4 : -0.3), w, h, color });
  }
  label(ly: number): void { if (this.d.label && this.d.label !== 'jail_bars') this.ctx.labels.push({ x: this.d.x, y: this.y + ly, z: this.d.z, text: this.d.label }); }
  windows(rows: number[], gap: number, color?: C, sides = true, w = 0.9, h = 1.2): void {
    for (const ly of rows) {
      for (const side of [1, -1] as const) for (let a = -this.across / 2 + gap * 0.6; a <= this.across / 2 - gap * 0.5; a += gap) {
        if (side === 1 && ly < 3 && Math.abs(a) < 1.3) continue;
        const km: KitMap = { wood: ['wood', '#6b4c34'], stone: ['stone', '#9a958c'], shutter: ['wood', this.shutter], dark: ['metal', '#1c1a1e'] };
        { const [kx, kz] = this.loc(a, side * this.depth / 2); if (this.kit('bld_window', km, kx, ly, kz, this.yaw(side), w / 0.9, h / 1.2, 1)) { this.face('window', w, h, 0.1, a, ly, 0.06, color, side); continue; } }
        this.face('wood', w + 0.24, h + 0.24, 0.1, a, ly, 0.02, '#3b2a1b', side); this.face('window', w, h, 0.1, a, ly, 0.06, color, side);
        this.face('wood', w + 0.5, 0.1, 0.3, a, ly - h / 2 - 0.12, 0.1, '#4a3626', side);
      }
      if (sides) for (const side of [1, -1] as const) for (let o = -this.depth / 2 + gap * 0.7; o <= this.depth / 2 - gap * 0.6; o += gap) {
        const km: KitMap = { wood: ['wood', '#6b4c34'], stone: ['stone', '#9a958c'], shutter: ['wood', this.shutter], dark: ['metal', '#1c1a1e'] };
        { const [kx, kz] = this.loc(side * this.across / 2, o); if (this.kit('bld_window', km, kx, ly, kz, this.yaw(side, true), w / 0.9, h / 1.2, 1)) { this.flank('window', w, h, 0.1, o, ly, side, 0.06, color); continue; } }
        this.flank('wood', w + 0.24, h + 0.24, 0.1, o, ly, side, 0.02, '#3b2a1b'); this.flank('window', w, h, 0.1, o, ly, side, 0.06, color);
      }
    }
  }
  door(a = 0, w = 1.5, h = 2.4, c: C = '#5a3d25'): void {
    { const [kx, kz] = this.loc(a, this.depth / 2); if (this.kit('bld_door', { stone: ['stone', '#9a958c'], door: ['wood', c], iron: ['metal', '#2b2622'], gold: ['metal', '#c8a24a'], dark: ['metal', '#1c1a1e'] }, kx, 0, kz, this.yaw(1), w / 1.5, h / 2.4, 1)) return; }
    this.face('stone', w + 0.6, h + 0.4, 0.25, a, (h + 0.4) / 2, 0.02, '#8d877c'); this.face('wood', w, h, 0.2, a, h / 2, 0.1, c);
    this.face('metal', 0.12, 0.12, 0.1, a + w * 0.3, h * 0.48, 0.24, '#c8a24a'); this.face('stone', w + 1, 0.2, 0.9, a, 0.1, 0.4, '#9a958c');
  }
  chimney(lx: number, lz: number, top: number, smoke = true): void {
    this.box('brick', 1.1, top, 1.1, lx, top / 2, lz, '#b08a7a');
    if (!this.kit('bld_chimney_cap', { stone: ['stone', '#8d877c'], brick: ['brick', '#b08a7a'], clay: ['brick', '#d9966e'] }, lx, top - 0.05, lz)) this.box('stone', 1.4, 0.3, 1.4, lx, top + 0.1, lz, '#8d877c');
    if (smoke) this.ctx.smoke.push({ x: this.d.x + lx, y: this.y + top + 0.5, z: this.d.z + lz });
  }
}
const ROOF_TINTS: C[] = ['#ffffff', '#c9d6ff', '#ffd9b0', '#b9e0c0', '#e6c4d8', '#d8d8d8'];
const SHUTTER_TINTS: C[] = ['#4f6b4a', '#3f5a7a', '#7a3a34', '#6b5a34', '#4a4a5a'];
const PLASTER_TINTS: C[] = ['#ffffff', '#f3e3c6', '#e9d2c2', '#dfe6d6', '#f0dccb'];

/** 공통 주택 골격 */
function shell(s: S, wall: MatKey, o: { wallTint?: C; roofTint?: C; roofH?: number; roof?: MatKey; overhang?: number; floors?: number; base?: number; timber?: boolean; winColor?: C } = {}): number {
  const { w, d, h } = s.d; const base = o.base ?? 0.6; const oh = o.overhang ?? 0.7; const roofH = o.roofH ?? Math.min(w, d) * 0.42;
  s.wallMat = wall; s.wallTint = o.wallTint; s.oh = oh; s.shutter = SHUTTER_TINTS[s.d.variant % SHUTTER_TINTS.length];
  s.box('stone', w + 0.4, base, d + 0.4, 0, base / 2, 0, '#8a857c');
  s.box(wall, w, h - base, d, 0, base + (h - base) / 2, 0, o.wallTint);
  if (o.timber !== false) {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) s.box('wood', 0.34, h - base, 0.34, sx * (w / 2 - 0.05), base + (h - base) / 2, sz * (d / 2 - 0.05), '#4a3423');
    s.box('wood', w + 0.14, 0.3, d + 0.14, 0, h - 0.15, 0, '#4a3423');
    if ((o.floors ?? 1) > 1) s.box('wood', w + 0.3, 0.28, d + 0.3, 0, base + (h - base) / 2, 0, '#4a3423');
  }
  s.gable(o.roof ?? 'roof', w + oh * 2, d + oh * 2, roofH, h, o.roofTint);
  s.box('wood', w >= d ? w + oh * 2 + 0.2 : 0.3, 0.26, w >= d ? 0.3 : d + oh * 2 + 0.2, 0, h + roofH, 0, '#3a2a1c');
  const floors = o.floors ?? 1; const rows: number[] = []; for (let i = 0; i < floors; i++) rows.push(base + (h - base) * ((i + 0.55) / floors));
  s.windows(rows, 2.8, o.winColor); s.door();
  if (kitReady()) {
    // 목골 샛기둥(창 사이)과 지붕창
    if (o.timber !== false && wall === 'plaster') for (const side of [1, -1] as const) for (let a = -s.across / 2 + 2.8 * 1.1; a <= s.across / 2 - 2.8; a += 2.8) s.face('wood', 0.2, h - base, 0.1, a, base + (h - base) / 2, 0.0, '#4a3423', side);
    const ridgeX = w >= d, W = (ridgeX ? w : d) + oh * 2, D = (ridgeX ? d : w) + oh * 2;
    if (roofH >= 2.4 && W >= 7) {
      const f = 0.25, out = (1 - f) * D / 2 + 0.06 * D, along = W >= 11 ? [-W * 0.22, W * 0.22] : [0];
      const km: KitMap = { wall: [wall, o.wallTint], roof: [o.roof ?? 'roof', o.roofTint], wood: ['wood', '#3b2a1b'], window: ['window', o.winColor] };
      for (const sgn of [1, -1]) for (const t of along) s.kit('bld_dormer', km, ridgeX ? t : sgn * out, h + roofH * f + 0.05, ridgeX ? sgn * out : t, ridgeX ? (sgn > 0 ? 0 : Math.PI) : sgn * Math.PI / 2);
    }
  }
  return h + roofH;
}

const builders: Record<StructureType, (s: S) => void> = {
  house(s) {
    const v = s.d.variant; const brick = v % 3 === 0;
    shell(s, brick ? 'brick' : 'plaster', { wallTint: brick ? '#d9b8a6' : PLASTER_TINTS[v % PLASTER_TINTS.length], roofTint: ROOF_TINTS[v % ROOF_TINTS.length], floors: s.d.h > 6.2 ? 2 : 1 });
    s.chimney((s.d.w / 2 - 1.4) * (v % 2 ? 1 : -1), 0, s.d.h + Math.min(s.d.w, s.d.d) * 0.3);
    const [lx, lz] = s.loc(s.across / 2 - 1.2, s.depth / 2 + 0.7); s.cyl('wood', 0.5, 0.55, 1.0, lx, 0.5, lz, 10, '#6b4a2e');
    const [bx, bz] = s.loc(-s.across / 2 + 1.5, s.depth / 2 + 0.6); s.box('wood', 1.6, 0.5, 0.5, bx, 0.6, bz, '#3f6b3a', s.even ? 0 : Math.PI / 2); s.box('glow', 1.4, 0.22, 0.4, bx, 0.92, bz, v % 2 ? '#c2456b' : '#d9a441', s.even ? 0 : Math.PI / 2);
  },
  inn(s) {
    const top = shell(s, 'plaster', { floors: 2, roofTint: '#c9d6ff', wallTint: '#f6ead2', winColor: undefined });
    s.chimney(-s.d.w / 2 + 1.6, -1, top - 0.6); s.chimney(s.d.w / 2 - 1.6, 1.5, top - 1.4, false);
    // 2층 발코니 + 걸이 간판(은빛 술잔)
    s.face('wood', s.across * 0.6, 0.2, 1.6, 0, 4.1, 0.8, '#5a3d25'); s.face('wood', s.across * 0.6, 0.9, 0.12, 0, 4.7, 1.55, '#4a3423');
    for (const a of [-s.across * 0.3, s.across * 0.3]) { const [lx, lz] = s.loc(a, s.depth / 2 + 1.5); s.box('wood', 0.22, 4.1, 0.22, lx, 2.05, lz, '#4a3423'); }
    const [sx, sz] = s.loc(s.across * 0.36, s.depth / 2 + 1.9); s.box('wood', 0.12, 0.12, 1.4, sx, 3.6, sz - 0.2, '#3a2a1c', s.even ? 0 : Math.PI / 2);
    s.cyl('metal', 0.42, 0.2, 0.6, sx, 3.0, sz, 10, '#dfe6f2'); s.cyl('metal', 0.08, 0.3, 0.5, sx, 2.5, sz, 8, '#dfe6f2');
    s.lantern(-2.2, 3.0, s.depth / 2 + 0.5); s.lantern(2.2, 3.0, s.depth / 2 + 0.5); s.label(top + 1.2);
  },
  manor(s) {
    const { w, d, h } = s.d;
    s.box('marble', w + 1.2, 1.0, d + 1.2, 0, 0.5, 0); s.box('plaster', w, h - 1, d, 0, 1 + (h - 1) / 2, 0, '#eef0f6');
    s.box('marble', w + 0.3, 0.5, d + 0.3, 0, h * 0.5, 0); s.box('marble', w + 0.5, 0.6, d + 0.5, 0, h - 0.1, 0);
    s.wallTint = '#eef0f6'; s.oh = 0.6; s.shutter = '#3b2a55'; s.gable('roof', w + 1.2, d + 1.2, 4.4, h + 0.2, '#8fa6e0');
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const lx = sx * (w / 2 - 0.4), lz = sz * (d / 2 - 0.4); s.cyl('stone', 2.0, 2.2, h + 3, lx, (h + 3) / 2, lz, 12, '#d6d2c8'); s.cone('roof', 2.6, 4.2, lx, h + 3 + 2.1, lz, 12, '#7f96d8'); s.cyl('metal', 0.05, 0.05, 1.6, lx, h + 7.8, lz, 5, '#d8b45a'); }
    for (let a = -6; a <= 6; a += 3) { const [lx, lz] = s.loc(a, s.depth / 2 + 1.8); s.cyl('marble', 0.38, 0.44, 5.4, lx, 3.7, lz, 12); s.box('marble', 1.0, 0.3, 1.0, lx, 1.15, lz); s.box('marble', 1.0, 0.3, 1.0, lx, 6.5, lz); }
    s.face('marble', 14.4, 0.7, 2.6, 0, 7.0, 1.3); s.face('marble', 14, 1.0, 3.4, 0, 0.5, 1.7); s.face('marble', 15, 0.5, 4.4, 0, 0.25, 2.2);
    s.windows([3.3, 7.6], 3.2, undefined, true, 1.0, 1.7); s.door(0, 2.2, 3.4, '#3b2a55');
    s.flag(-4.5, 8.6, s.depth / 2 + 2.0, 1.5, 3.0, factionColor('faction_wardens'), false); s.flag(4.5, 8.6, s.depth / 2 + 2.0, 1.5, 3.0, factionColor('faction_wardens'), false);
    s.lantern(-2.2, 3.4, s.depth / 2 + 0.5, '#bcd3ff'); s.lantern(2.2, 3.4, s.depth / 2 + 0.5, '#bcd3ff'); s.label(h + 6.5);
  },
  clock_tower(s) {
    const { w } = s.d;
    s.box('stone', w + 2, 1.2, w + 2, 0, 0.6, 0, '#a9a49b'); s.box('stone', w, 10, w, 0, 6.2, 0, '#c8c3b9');
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) s.box('marble', 1.4, 22, 1.4, sx * (w / 2 - 0.4), 12.2, sz * (w / 2 - 0.4));
    s.box('marble', w - 1.4, 11, w - 1.4, 0, 16.7, 0); s.box('marble', w + 0.8, 0.7, w + 0.8, 0, 11.4, 0); s.box('marble', w + 1.0, 0.8, w + 1.0, 0, 22.4, 0);
    s.box('stone', w - 0.6, 5.4, w - 0.6, 0, 25.5, 0, '#d8d4cb');
    // 4면 성좌 시계
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2, nx = Math.sin(a), nz = Math.cos(a), r = w / 2 - 0.25;
      s.ctx.b.add('metal', cylGeo(2.5, 2.5, 0.22, 28), s.d.x + nx * r, s.y + 25.5, s.d.z + nz * r, a, '#caa64e', Math.PI / 2);
      s.ctx.b.add('obsidian', cylGeo(2.15, 2.15, 0.26, 28), s.d.x + nx * (r + 0.03), s.y + 25.5, s.d.z + nz * (r + 0.03), a, '#ffffff', Math.PI / 2);
      for (let k = 0; k < 12; k++) { const t = (k / 12) * Math.PI * 2, rr = 1.85; s.ctx.b.add('glow', boxGeo(0.14, k % 3 === 0 ? 0.42 : 0.2, 0.08), s.d.x + nx * (r + 0.2) + nz * Math.sin(t) * rr, s.y + 25.5 + Math.cos(t) * rr, s.d.z + nz * (r + 0.2) - nx * Math.sin(t) * rr, a, '#ffe9a8', 0, -t * (nz - nx === 0 ? 1 : 1)); }
      // 정문 아치
      if (i === 0) { s.box('obsidian', 3.0, 4.6, 0.4, 0, 3.5, w / 2 + 0.05); s.box('marble', 3.8, 0.6, 0.8, 0, 6.1, w / 2 + 0.1); }
    }
    s.cone('roof', w * 0.82, 7.5, 0, 28.2 + 3.75, 0, 4, '#5f78c8'); s.cyl('metal', 0.14, 0.2, 4, 0, 37.5, 0, 6, '#d8b45a');
    // 회전하는 혼천 고리(성좌 위상 표시)
    const rings = new THREE.Group(); rings.position.set(s.d.x, s.y + 40.2, s.d.z);
    const gm = new THREE.MeshBasicMaterial({ color: '#ffe2a0', toneMapped: false });
    const list = [2.2, 1.7, 1.2].map((r, i) => { const m = new THREE.Mesh(new THREE.TorusGeometry(r, 0.07, 6, 40), gm); m.rotation.x = i * 0.9; rings.add(m); return m; });
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.5, 1), new THREE.MeshBasicMaterial({ color: '#bfe0ff', toneMapped: false })); rings.add(core);
    s.ctx.extras.push(rings); s.ctx.animated.push({ update(t) { list[0].rotation.y = t * 0.5; list[1].rotation.x = t * 0.7; list[2].rotation.z = t * 0.9; core.scale.setScalar(1 + Math.sin(t * 2) * 0.12); } });
    s.light(0, 26, w / 2 + 3, '#ffe2a0', 2.2, 34, 0.05, true); s.label(43.5);
  },
  jail(s) {
    const { w, d } = s.d; s.box('stone', w + 1.6, 0.3, d + 1.6, 0, 0.05, 0, '#6f6b66');
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { s.box('stone', 0.9, 4.2, 0.9, sx * w / 2, 2.1, sz * d / 2, '#8a857c'); s.box('stone', 1.2, 0.4, 1.2, sx * w / 2, 4.3, sz * d / 2, '#6f6b66'); }
    s.box('wood', 2.2, 0.5, 0.9, -1.8, 0.45, -1.6, '#5a4632'); s.cyl('wood', 0.3, 0.3, 0.5, 2.2, 0.35, 1.8, 8, '#4a3626');
    s.lantern(-w / 2, 3.7, -d / 2 - 0.2, '#ff9a4a'); s.label(5.4);
  },
  fence(s) {
    const { w, d, h } = s.d; const alongX = w >= d; const len = alongX ? w : d;
    if (s.d.label === 'jail_bars') {
      for (let t = -len / 2 + 0.2; t <= len / 2 - 0.1; t += 0.42) s.cyl('metal', 0.045, 0.045, h, alongX ? t : 0, h / 2, alongX ? 0 : t, 5, '#3a3d45');
      for (const ly of [0.2, h * 0.55, h - 0.05]) s.box('metal', alongX ? len : 0.14, 0.14, alongX ? 0.14 : len, 0, ly, 0, '#2c2f36');
      return;
    }
    for (let t = -len / 2; t <= len / 2 + 0.01; t += len / Math.max(2, Math.round(len / 2.4))) s.box('wood', 0.22, h + 0.2, 0.22, alongX ? t : 0, (h + 0.2) / 2, alongX ? 0 : t, '#6b4a2e');
    for (const ly of [h * 0.45, h * 0.85]) s.box('wood', alongX ? len : 0.1, 0.16, alongX ? 0.1 : len, 0, ly, 0, '#7a5636');
  },
  wall(s) {
    const { w, d, h } = s.d; const alongX = w >= d; const len = alongX ? w : d; const t = alongX ? d : w;
    s.box('stone', w, h, d, 0, h / 2, 0, '#bdb8ae'); s.box('stone', alongX ? len : t + 0.7, 0.5, alongX ? t + 0.7 : len, 0, h - 0.6, 0, '#9c978e'); s.box('stone', alongX ? len : t + 0.5, 1.2, alongX ? t + 0.5 : len, 0, 0.6, 0, '#9c978e');
    const n = Math.floor(len / 2.2);
    for (let i = 0; i < n; i++) { const p = -len / 2 + (i + 0.5) * (len / n); for (const side of [-1, 1]) s.box('stone', alongX ? 1.1 : 0.5, 1.1, alongX ? 0.5 : 1.1, alongX ? p : side * (t / 2 - 0.1), h + 0.55, alongX ? side * (t / 2 - 0.1) : p, '#c9c4ba'); }
    for (let p = -len / 2 + 6; p < len / 2 - 3; p += 12) { const [lx, lz] = alongX ? [p, 0] : [0, p]; s.box('stone', alongX ? 1.6 : t + 1.0, h * 0.8, alongX ? t + 1.0 : 1.6, lx, h * 0.4, lz, '#aaa59b'); }
    // 성벽 모서리 망루(가장 바깥쪽 끝)
    const far = Math.abs(alongX ? s.d.x : s.d.z) + len / 2 > 52.5; if (far) { const e = Math.sign(alongX ? s.d.x : s.d.z) * len / 2; const [lx, lz] = alongX ? [e, 0] : [0, e];
      if (alongX) { s.cyl('stone', 3.4, 3.8, h + 4, lx, (h + 4) / 2, lz, 14, '#b3aea4'); s.cone('roof', 4.2, 5, lx, h + 6.5, lz, 14, '#5f78c8'); s.flag(0, h + 9.4, 0, 0, 0, '#000', false); s.ctx.flags.pop(); s.ctx.flags.push({ x: s.d.x + lx, y: s.y + h + 9.6, z: s.d.z + lz, ry: 0.5, w: 2.2, h: 1.3, color: factionColor('faction_wardens') }); s.cyl('wood', 0.07, 0.07, 3, lx, h + 9.6, lz, 5, '#3a2a1c'); } }
  },
  gate(s) {
    const { h } = s.d; const half = s.across / 2;
    for (const side of [-1, 1]) {
      const [lx, lz] = s.loc(side * (half + 1.3), 0);
      s.cyl('stone', 2.5, 2.8, h, lx, h / 2, lz, 14, '#b3aea4'); s.cyl('stone', 2.9, 2.5, 0.8, lx, h + 0.2, lz, 14, '#9c978e'); s.cone('roof', 3.3, 4.6, lx, h + 2.9, lz, 14, '#5f78c8');
      for (const o of [1, -1]) { const [bx, bz] = s.loc(side * (half - 0.6), o * 1.9); s.box('metal', 0.5, 1.0, 0.5, bx, 3.6, bz, '#2b2622'); s.box('glow', 0.36, 0.5, 0.36, bx, 4.2, bz, '#ff9a4a'); }
      s.flag(side * (half + 1.3), h - 3.4, 2.9, 1.4, 3.4, factionColor('faction_wardens'), false);
    }
    const [ax, az] = s.loc(0, 0); const aw = s.even ? s.across + 1 : 2.8, ad = s.even ? 2.8 : s.across + 1;
    s.box('stone', aw, 3.4, ad, ax, h - 3.2, az, '#bdb8ae'); s.box('stone', aw + 0.4, 0.6, ad + 0.4, ax, h - 1.3, az, '#9c978e');
    for (let a = -half + 0.6; a <= half - 0.5; a += 1.2) { const [lx, lz] = s.loc(a, 0); s.box('stone', s.even ? 0.7 : 0.5, 1.0, s.even ? 0.5 : 0.7, lx + s.fx * 1.1, h - 0.6, lz + s.fz * 1.1, '#c9c4ba'); s.cyl('metal', 0.07, 0.07, 1.6, lx, h - 5.6, lz, 5, '#3a3d45'); }
    const [px, pz] = s.loc(0, 0); s.box('metal', s.even ? s.across : 0.16, 0.16, s.even ? 0.16 : s.across, px, h - 5.0, pz, '#2c2f36');
    s.face('obsidian', 2.2, 1.4, 0.2, 0, h - 2.9, 0.4); s.light(0, 4.4, 2.4, '#ff9a4a', 1.8, 22, 0.3); s.label(h + 6.5);
  },
  forge(s) {
    const { w, d, h } = s.d;
    s.box('stone', w + 0.5, 0.7, d + 0.5, 0, 0.35, 0, '#6f6b66'); s.box('brick', w, h - 0.7, d, 0, 0.7 + (h - 0.7) / 2, 0, '#c9a08c');
    s.wallMat = 'stone'; s.wallTint = '#8a857c'; s.oh = 0.8; s.shutter = '#3a3430'; s.gable('roof', w + 1.6, d + 1.6, 3.6, h, '#8a8a92'); s.windows([3.6], 3.4, '#ff8a3c', true, 1.0, 1.0);
    // 정면 개방형 작업장 차양 + 용광로 아가리
    s.face('wood', s.across * 0.9, 0.22, 4.4, 0, 3.9, 2.2, '#4a3423'); for (const a of [-s.across * 0.42, 0, s.across * 0.42]) { const [lx, lz] = s.loc(a, s.depth / 2 + 4.2); s.box('wood', 0.3, 3.9, 0.3, lx, 1.95, lz, '#4a3423'); }
    s.face('stone', 3.6, 3.0, 1.2, -3.2, 1.5, 0.5, '#5c5852'); s.face('glow', 2.2, 1.4, 0.3, -3.2, 1.3, 1.05, '#ff6a1a'); s.face('glow', 1.5, 0.7, 0.34, -3.2, 1.1, 1.07, '#ffd27a');
    s.face('wood', 2.6, 0.9, 1.1, 3.6, 0.45, 1.2, '#5a4632'); s.face('metal', 0.14, 1.6, 0.14, 3.0, 1.6, 1.2, '#9aa0aa'); s.face('metal', 0.14, 1.9, 0.14, 3.6, 1.75, 1.2, '#b8bcc6'); s.face('metal', 0.5, 0.5, 0.3, 4.3, 1.2, 1.2, '#6c7078');
    s.door(2.2, 1.5, 2.4, '#3a2a1c');
    const cx = w / 2 - 2.2, cz = -d / 2 + 2.2; s.box('brick', 2.4, h + 6, 2.4, cx, (h + 6) / 2, cz, '#9c7868'); s.box('stone', 2.8, 0.5, 2.8, cx, h + 6.1, cz, '#5c5852'); s.box('glow', 1.5, 0.2, 1.5, cx, h + 6.3, cz, '#ff7a2a');
    s.ctx.smoke.push({ x: s.d.x + cx, y: s.y + h + 7, z: s.d.z + cz }); const [ex, ez] = s.loc(-3.2, s.depth / 2 + 1.4); s.ctx.embers.push({ x: s.d.x + ex, y: s.y + 1.6, z: s.d.z + ez });
    s.light(-3.2, 2.2, s.depth / 2 + 2.6, '#ff7a2a', 3.2, 26, 0.5, false); s.label(h + 5.4);
  },
  guild(s) {
    const { h } = s.d; const top = shell(s, 'plaster', { floors: 2, roofTint: '#a9c0ff', wallTint: '#f2efe6', base: 1.0 });
    for (const a of [-5, -1.8, 1.8, 5]) { const [lx, lz] = s.loc(a, s.depth / 2 + 1.5); s.cyl('marble', 0.34, 0.4, h - 1.6, lx, 0.6 + (h - 1.6) / 2, lz, 12); s.box('marble', 0.9, 0.3, 0.9, lx, 0.75, lz); }
    s.face('marble', 12.4, 0.6, 2.2, 0, h - 0.8, 1.1); s.face('marble', 12.6, 0.6, 3.0, 0, 0.3, 1.5);
    s.face('obsidian', 3.4, 1.3, 0.2, 0, h - 2.1, 0.25); s.flag(-6.6, h - 1.4, s.depth / 2 + 1.6, 1.3, 3.0, '#9fd0ff', false); s.flag(6.6, h - 1.4, s.depth / 2 + 1.6, 1.3, 3.0, '#9fd0ff', false);
    s.lantern(-3.4, 3.2, s.depth / 2 + 1.7, '#bfe0ff'); s.lantern(3.4, 3.2, s.depth / 2 + 1.7, '#bfe0ff'); s.label(top + 1.2);
  },
  alchemy(s) {
    const { w, h } = s.d; const r = w / 2 - 0.4;
    s.cyl('stone', r + 0.5, r + 0.9, 1.0, 0, 0.5, 0, 10, '#7d7a80'); s.cyl('stone', r, r + 0.3, h - 3, 0, 1 + (h - 3) / 2, 0, 10, '#a39fb0'); s.cyl('obsidian', r + 0.4, r + 0.1, 2.6, 0, h - 0.9, 0, 10);
    s.cone('roof', r + 1.4, 6.5, 0, h + 0.4 + 3.25, 0, 10, '#7a5fb8'); s.cyl('metal', 0.08, 0.08, 2, 0, h + 7.6, 0, 5, '#c9a64e'); s.box('glow', 0.5, 0.5, 0.5, 0, h + 8.8, 0, '#9cf58a', Math.PI / 4, Math.PI / 4);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + 0.5; s.ctx.b.add('glow', boxGeo(0.8, 1.3, 0.2), s.d.x + Math.sin(a) * (r + 0.02), s.y + 4.4 + (i % 2) * 2.4, s.d.z + Math.cos(a) * (r + 0.02), a, i % 3 === 0 ? '#c58aff' : '#8df07a'); }
    s.door(0, 1.4, 2.3, '#3b2a55'); const [px, pz] = s.loc(r * 0.7, r * 0.7 + 0.6);
    s.cyl('metal', 0.5, 0.6, 1.2, px, 0.6, pz, 10, '#6b5a3a'); s.cyl('glow', 0.42, 0.42, 0.08, px, 1.22, pz, 10, '#8df07a'); s.cyl('metal', 0.1, 0.1, 3.4, px - 0.4, 2.2, pz, 6, '#9a7a3a', 0, 0.5);
    s.ctx.smoke.push({ x: s.d.x + px, y: s.y + 1.6, z: s.d.z + pz }); s.light(r * 0.5, 2.6, r + 2.2, '#8df07a', 1.8, 18, 0.35, false); s.label(h + 10);
  },
  warehouse(s) {
    const { w, d, h } = s.d;
    s.box('stone', w + 0.4, 0.8, d + 0.4, 0, 0.4, 0, '#7a756c'); s.box('wood', w, h - 0.8, d, 0, 0.8 + (h - 0.8) / 2, 0, '#b08a62'); s.gable('wood', w + 1.2, d + 1.2, 3.0, h, '#6e5a48');
    for (let a = -s.across / 2 + 1; a <= s.across / 2 - 0.9; a += 2.4) { s.face('wood', 0.3, h - 0.8, 0.16, a, 0.8 + (h - 0.8) / 2, 0.05, '#5a4030'); s.face('wood', 0.3, h - 0.8, 0.16, a, 0.8 + (h - 0.8) / 2, 0.05, '#5a4030', -1); }
    s.face('wood', 4.4, 4.2, 0.24, 0, 2.3, 0.12, '#4a3423'); s.face('metal', 4.6, 0.16, 0.3, 0, 1.4, 0.2, '#3a3d45'); s.face('metal', 4.6, 0.16, 0.3, 0, 3.4, 0.2, '#3a3d45'); s.face('wood', 0.16, 4.2, 0.3, 0, 2.3, 0.2, '#2e2118');
    s.face('metal', 1.4, 1.4, 0.1, 0, h - 0.6, 0.1, '#c89b3c'); s.windows([h - 1.6], 4.2, undefined, true, 1.0, 0.7);
    const [cx, cz] = s.loc(s.across / 2 - 1.6, s.depth / 2 + 1.3); s.box('wood', 1.3, 1.3, 1.3, cx, 0.65, cz, '#9a744a', 0.3); s.box('wood', 1.0, 1.0, 1.0, cx + 0.2, 1.8, cz, '#8a6a42', 0.8);
    s.lantern(-2.9, 3.2, s.depth / 2 + 0.5); s.label(h + 4.4);
  },
  stall(s) {
    const { w, d, h } = s.d; const tint = ['#b3423a', '#2f6f9a', '#c89b3c', '#4c8a55', '#7a4a9a'][s.d.variant % 5];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) s.box('wood', 0.18, h, 0.18, sx * (w / 2 - 0.1), h / 2, sz * (d / 2 - 0.1), '#5a4030');
    const tilt = 0.22; const [ox, oz] = s.loc(0, 0.3);
    for (let i = 0; i < 5; i++) { const a = -s.across / 2 + (i + 0.5) * (s.across / 5) + (s.across * 0.06) * 0; const [lx, lz] = s.loc(a * 1.12, 0.3); s.box('plain', s.even ? s.across / 5 * 1.12 : s.depth + 1.6, 0.1, s.even ? s.depth + 1.6 : s.across / 5 * 1.12, lx, h + 0.25, lz, i % 2 ? '#efe6d2' : tint, 0, s.even ? tilt * s.fz : 0, s.even ? 0 : -tilt * s.fx); }
    void ox; void oz;
    s.face('wood', s.across - 0.2, 1.0, 0.9, 0, 0.5, -0.45, '#7a5636'); s.face('wood', s.across, 0.12, 1.2, 0, 1.05, -0.45, '#9a744a');
    const goods: C[] = ['#c2456b', '#d9a441', '#6fae5a', '#b87a3a', '#8a6ad6'];
    for (let i = 0; i < 4; i++) { const [lx, lz] = s.loc(-s.across / 2 + 0.8 + i * ((s.across - 1.6) / 3), s.depth / 2 - 0.45); s.box('plain', 0.6, 0.32, 0.6, lx, 1.27, lz, goods[(i + s.d.variant) % 5], i * 0.4); }
    s.lantern(s.across / 2 - 0.3, h - 0.5, s.depth / 2, '#ffc46b');
  },
  barracks(s) {
    const { h } = s.d; const top = shell(s, 'stone', { wallTint: '#bdb8ae', roofTint: '#8f9ab8', floors: 2, timber: true });
    s.flag(-s.across / 2 + 0.6, h + 0.4, s.depth / 2 + 0.4, 1.3, 2.6, factionColor('faction_wardens'), false); s.flag(s.across / 2 - 0.6, h + 0.4, s.depth / 2 + 0.4, 1.3, 2.6, factionColor('faction_wardens'), false);
    const [rx, rz] = s.loc(-3.4, s.depth / 2 + 0.9); s.box('wood', s.even ? 2.6 : 0.3, 1.5, s.even ? 0.3 : 2.6, rx, 0.75, rz, '#5a4030');
    for (let i = -1; i <= 1; i++) { const [lx, lz] = s.loc(-3.4 + i * 0.7, s.depth / 2 + 1.1); s.box('metal', 0.1, 1.9, 0.1, lx, 1.15, lz, '#b8bcc6', 0, 0.12); }
    s.lantern(2.0, 3.0, s.depth / 2 + 0.5); s.label(top + 1.2);
  },
  tent(s) {
    const { w, d, h } = s.d; const tint = ['#c9b891', '#a8b3a0', '#b9a48a'][s.d.variant % 3];
    s.gable('plain', w, d, h, 0.05, tint); s.box('wood', w >= d ? w + 0.8 : 0.14, 0.14, w >= d ? 0.14 : d + 0.8, 0, h + 0.05, 0, '#5a4030');
    for (const e of [-1, 1]) { const [lx, lz] = w >= d ? [e * (w / 2 + 0.3), 0] : [0, e * (d / 2 + 0.3)]; s.box('wood', 0.14, h + 0.3, 0.14, lx, (h + 0.3) / 2, lz, '#5a4030'); }
    s.face('plain', 1.5, h * 0.72, 0.06, 0, h * 0.36, 0.02, '#3a3026'); const [bx, bz] = s.loc(s.across / 2 + 0.7, 0.4); s.box('wood', 0.9, 0.7, 0.9, bx, 0.35, bz, '#8a6a42', 0.5);
  },
  watchtower(s) {
    const { w, h } = s.d;
    s.box('stone', w + 0.8, 1.2, w + 0.8, 0, 0.6, 0, '#8a857c'); s.box('stone', w - 0.6, h - 3, w - 0.6, 0, 1.2 + (h - 3) / 2 - 0.6, 0, '#bdb8ae'); s.box('wood', w + 1.6, 0.4, w + 1.6, 0, h - 2.6, 0, '#5a4030');
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { s.box('wood', 0.3, 3.2, 0.3, sx * (w / 2 + 0.5), h - 0.9, sz * (w / 2 + 0.5), '#4a3423'); s.box('wood', 0.2, 3.4, 0.2, sx * (w / 2 + 0.1), h - 4.2, sz * (w / 2 + 0.1), '#4a3423', 0, sz * 0.4, -sx * 0.4); }
    for (const [lx, lz, bw, bd] of [[0, w / 2 + 0.7, w + 1.6, 0.14], [0, -w / 2 - 0.7, w + 1.6, 0.14], [w / 2 + 0.7, 0, 0.14, w + 1.6], [-w / 2 - 0.7, 0, 0.14, w + 1.6]]) s.box('wood', bw, 1.0, bd, lx, h - 1.9, lz, '#6b4a2e');
    s.cone('roof', w * 0.95, 3.2, 0, h + 2.3, 0, 4, '#8f9ab8'); s.door(); s.windows([h * 0.45], 3.0, undefined, true, 0.5, 1.2);
    s.cyl('metal', 0.5, 0.3, 0.5, 0, h - 2.1, 0, 8, '#2b2622'); s.box('glow', 0.5, 0.6, 0.5, 0, h - 1.6, 0, '#ff8a3c'); s.light(0, h - 1.4, 0, '#ff8a3c', 2.2, 30, 0.4);
    s.flag(0, h + 4.4, 0, 1.8, 1.1, factionColor('faction_wardens'), false); s.cyl('wood', 0.06, 0.06, 2.4, 0, h + 4.6, 0, 5, '#3a2a1c'); s.label(h + 6.5);
  },
  tenement(s) {
    const { w, d, h } = s.d; const v = s.d.variant;
    s.box('stone', w + 0.3, 0.8, d + 0.3, 0, 0.4, 0, '#4a4648'); s.box('brick', w, h - 0.8, d, 0, 0.8 + (h - 0.8) / 2, 0, v % 2 ? '#ffffff' : '#e6d0d0');
    s.box('brick', w + 0.5, 0.5, d + 0.5, 0, h + 0.05, 0, '#b9a9a9'); for (const sx of [-1, 1]) s.box('brick', 0.4, 0.9, d + 0.5, sx * (w / 2 + 0.05), h + 0.7, 0, '#cbb'); for (const sz of [-1, 1]) s.box('brick', w + 0.5, 0.9, 0.4, 0, h + 0.7, sz * (d / 2 + 0.05), '#cbb');
    const floors = Math.max(3, Math.floor(h / 3.2)); const rows: number[] = []; for (let i = 0; i < floors; i++) rows.push(2.2 + i * ((h - 2.4) / floors));
    s.windows(rows, 2.6, undefined, true, 0.75, 1.1); s.door(((v % 3) - 1) * 2, 1.3, 2.3, '#2e2118');
    for (let i = 1; i < floors; i += 2) { const a = ((v + i) % 3 - 1) * (s.across / 4); s.face('wood', 2.4, 0.14, 1.1, a, rows[i] - 0.9, 0.55, '#3a2a1c'); s.face('metal', 2.4, 0.8, 0.06, a, rows[i] - 0.45, 1.08, '#2c2f36'); }
    s.box('wood', 1.6, 2.2, 1.6, (v % 2 ? 1 : -1) * (w / 2 - 1.6), h + 1.6, 0, '#4a3423'); s.cone('wood', 1.4, 1.2, (v % 2 ? 1 : -1) * (w / 2 - 1.6), h + 3.3, 0, 8, '#3a2a1c');
    s.chimney((v % 2 ? -1 : 1) * (w / 2 - 1.2), d / 2 - 1.2, h + 2.2, v % 2 === 0);
  },
  arch(s) {
    const { h } = s.d; const len = s.across; const side = (len - 7) / 2;
    for (const sg of [-1, 1]) { const [lx, lz] = s.loc(sg * (3.5 + side / 2), 0); s.box('brick', s.even ? side : s.depth, h, s.even ? s.depth : side, lx, h / 2, lz, '#e6d0d0'); const [px, pz] = s.loc(sg * 3.7, 0); s.box('stone', s.even ? 0.8 : s.depth + 0.4, h * 0.7, s.even ? s.depth + 0.4 : 0.8, px, h * 0.35, pz, '#6f6b70'); }
    const [ax, az] = s.loc(0, 0); s.box('brick', s.even ? 7.4 : s.depth, h * 0.32, s.even ? s.depth : 7.4, ax, h * 0.84, az, '#d8c0c0'); s.box('stone', s.even ? 8.2 : s.depth + 0.5, 0.4, s.even ? s.depth + 0.5 : 8.2, ax, h + 0.2, az, '#4a4648');
    s.face('wood', 3.0, 0.9, 0.12, 0, h * 0.84, 0.1, '#2e2118'); s.face('glow', 0.3, 0.42, 0.3, -2.6, h * 0.6, 0.5, '#ff3b3b'); s.face('glow', 0.3, 0.42, 0.3, 2.6, h * 0.6, 0.5, '#ff3b3b');
    s.light(0, h * 0.55, s.depth / 2 + 1.5, '#ff3b3b', 1.8, 18, 0.3); s.label(h + 1.6);
  },
  tavern(s) {
    const { w, d, h } = s.d; s.box('stone', w + 0.4, 0.6, d + 0.4, 0, 0.3, 0, '#4a4648'); s.box('brick', w, h - 0.6, d, 0, 0.6 + (h - 0.6) / 2, 0, '#e0c8c8'); s.wallMat = 'brick'; s.wallTint = '#e0c8c8'; s.oh = 0.5; s.shutter = '#5a2a2a'; s.gable('roof', w + 1, d + 1, 2.4, h, '#6a5a6a');
    s.face('stone', 3.6, 0.5, 2.6, 0, -0.1, 1.3, '#3d3a3c'); s.door(0, 1.5, 2.2, '#2e1c1c'); s.windows([2.6], 3.0, '#ff8a5a', true, 0.8, 0.7);
    s.face('wood', 2.6, 0.9, 0.12, 0, 3.5, 0.3, '#2e2118'); s.face('glow', 0.4, 0.55, 0.4, -2.0, 3.0, 0.6, '#ff4b3b'); s.face('glow', 0.4, 0.55, 0.4, 2.0, 3.0, 0.6, '#ff4b3b');
    s.chimney(w / 2 - 1.2, 0, h + 1.8); s.light(0, 3.0, s.depth / 2 + 1.6, '#ff4b3b', 2.0, 20, 0.35, false); s.label(h + 3.6);
  },
  hut(s) {
    const { w, d, h } = s.d; s.box('stone', w + 0.3, 0.5, d + 0.3, 0, 0.25, 0, '#7a756c');
    for (let i = 0; i < 7; i++) { const ly = 0.75 + i * ((h - 0.7) / 7); s.box('wood', w + (i % 2 ? 0.5 : 0), (h - 0.7) / 7 - 0.03, d + (i % 2 ? 0 : 0.5), 0, ly, 0, i % 2 ? '#8a6a48' : '#7a5c3e'); }
    s.gable('grass', w + 1.6, d + 1.6, 3.0, h, '#c9b86a'); s.door(0, 1.2, 2.0, '#4a3423'); s.windows([2.4], 3.4, '#ffb45a', true, 0.7, 0.7); s.chimney(-w / 2 + 1.2, -d / 2 + 1.2, h + 2.4);
    const [lx, lz] = s.loc(s.across / 2 + 0.9, 0); for (let i = 0; i < 4; i++) s.cyl('wood', 0.2, 0.2, 1.4, lx, 0.2 + (i >> 1) * 0.38, lz + (i % 2) * 0.42 - 0.2, 7, '#8a6a48', 0, Math.PI / 2);
    s.lantern(1.3, 2.4, s.depth / 2 + 0.4); s.label(h + 4.2);
  },
  harbor_office(s) {
    const { h } = s.d; const top = shell(s, 'plaster', { floors: 2, roofTint: '#8fd0d8', wallTint: '#eef2f0' });
    s.face('wood', s.across + 1.2, 0.2, 1.8, 0, 3.6, 0.9, '#6b4a2e'); s.face('wood', s.across + 1.2, 0.9, 0.1, 0, 4.2, 1.75, '#7a5636'); for (const a of [-s.across / 2, 0, s.across / 2]) { const [lx, lz] = s.loc(a, s.depth / 2 + 1.7); s.box('wood', 0.24, 3.6, 0.24, lx, 1.8, lz, '#5a4030'); }
    s.flag(s.across / 2 + 0.4, h + 1.0, s.depth / 2, 1.9, 1.2, factionColor('faction_scales')); s.face('metal', 1.2, 1.2, 0.1, 0, h - 0.7, 0.1, '#c89b3c');
    s.lantern(-2.4, 2.9, s.depth / 2 + 1.7); s.lantern(2.4, 2.9, s.depth / 2 + 1.7); s.label(top + 1.2);
  },
  wagon(s) {
    const { w, d, h } = s.d; const alongX = w >= d; const len = alongX ? w : d, wid = alongX ? d : w;
    s.box('wood', alongX ? len : wid, 0.3, alongX ? wid : len, 0, 0.95, 0, '#7a5636'); for (const sg of [-1, 1]) s.box('wood', alongX ? len : 0.12, 0.8, alongX ? 0.12 : len, alongX ? 0 : sg * wid / 2, 1.45, alongX ? sg * wid / 2 : 0, '#8a6a42');
    for (const e of [-1, 1]) for (const sg of [-1, 1]) { const [lx, lz] = alongX ? [e * (len / 2 - 0.9), sg * (wid / 2 + 0.12)] : [sg * (wid / 2 + 0.12), e * (len / 2 - 0.9)]; s.cyl('wood', 0.72, 0.72, 0.16, lx, 0.72, lz, 14, '#4a3423', alongX ? Math.PI / 2 : 0, alongX ? 0 : Math.PI / 2); s.cyl('metal', 0.16, 0.16, 0.22, lx, 0.72, lz, 8, '#3a3d45', alongX ? Math.PI / 2 : 0, alongX ? 0 : Math.PI / 2); }
    const cover = new THREE.CylinderGeometry(wid / 2 + 0.1, wid / 2 + 0.1, len * 0.86, 12, 1, true, 0, Math.PI); cover.rotateZ(Math.PI / 2); cover.rotateX(-Math.PI / 2); if (!alongX) cover.rotateY(Math.PI / 2);
    const g2 = cover.clone(); g2.scale(0.98, 0.98, 0.98); s.ctx.b.add('plain', cover, s.d.x, s.y + 1.85, s.d.z, 0, '#d9cfb4'); g2.dispose();
    const [tx, tz] = alongX ? [len / 2 + 0.9, 0] : [0, len / 2 + 0.9]; s.box('wood', alongX ? 1.8 : 0.12, 0.12, alongX ? 0.12 : 1.8, tx, 0.9, tz, '#5a4030'); void h;
  },
  crane(s) {
    const { h } = s.d; s.box('stone', 3.4, 0.6, 3.4, 0, 0.3, 0, '#7a756c');
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) s.box('wood', 0.3, h, 0.3, sx * 1.1, h / 2, sz * 1.1, '#6b4a2e', 0, -sz * 0.07, sx * 0.07);
    for (let ly = 2; ly < h; ly += 2.6) { s.box('wood', 2.4, 0.16, 0.16, 0, ly, 1.0, '#7a5636'); s.box('wood', 2.4, 0.16, 0.16, 0, ly, -1.0, '#7a5636'); s.box('wood', 0.16, 0.16, 2.4, 1.0, ly, 0, '#7a5636'); s.box('wood', 0.16, 0.16, 2.4, -1.0, ly, 0, '#7a5636'); }
    s.box('wood', 2.6, 0.5, 2.6, 0, h, 0, '#5a4030'); const [bx, bz] = s.loc(0, 4.5); s.box('wood', s.even ? 0.4 : 11, 0.4, s.even ? 11 : 0.4, bx * 0.6, h + 1.6, bz * 0.6, '#6b4a2e', 0, s.even ? -0.22 * s.fz : 0, s.even ? 0 : 0.22 * s.fx);
    const [hx, hz] = s.loc(0, 7.6); s.cyl('plain', 0.04, 0.04, 6.2, hx, h - 0.6, hz, 4, '#b9a27a'); s.box('wood', 1.5, 1.5, 1.5, hx, h - 4.4, hz, '#9a744a', 0.4); s.box('metal', 1.6, 0.12, 1.6, hx, h - 4.4, hz, '#3a3d45', 0.4);
    s.cyl('wood', 0.9, 0.9, 0.5, 0, 1.6, 0, 12, '#4a3423', Math.PI / 2); s.label(h + 4);
  },
  ruin_wall(s) {
    const { w, d, h } = s.d; const alongX = w >= d; const len = alongX ? w : d; const t = alongX ? d : w; const n = Math.max(3, Math.round(len / 1.5));
    for (let i = 0; i < n; i++) { const p = -len / 2 + (i + 0.5) * (len / n); const hh = h * (0.35 + 0.65 * Math.abs(Math.sin(i * 2.1 + s.d.variant * 1.3))); s.box(i % 4 === 1 ? 'obsidian' : 'marble', alongX ? len / n + 0.02 : t, hh, alongX ? t : len / n + 0.02, alongX ? p : 0, hh / 2, alongX ? 0 : p, '#cfcfe0', 0, (i % 3 - 1) * 0.02, (i % 2 ? 1 : -1) * 0.015); }
    s.box('marble', alongX ? len + 0.6 : t + 0.6, 0.5, alongX ? t + 0.6 : len + 0.6, 0, 0.25, 0, '#b9b9cc'); const [lx, lz] = s.loc(len * 0.3, t + 1.0); s.box('marble', 1.6, 0.8, 1.1, lx, 0.3, lz, '#c4c4d6', 0.6, 0.2, 0.1);
  },
};

for (const [type, fn] of Object.entries(builders)) registerAsset<StructureDef>(`structure:${type}`, (ctx, def, y) => fn(new S(ctx, def, y)));
export const STRUCTURE_TYPES = Object.keys(builders) as StructureType[];
