// 지오메트리 배치 병합 유틸 + 재질 팩토리 + 에셋 슬롯 레지스트리
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { getTexture, type TexName } from './proceduralTextures';

export type MatKey = 'plaster' | 'brick' | 'cobble' | 'stone' | 'wood' | 'marble' | 'obsidian' | 'roof' | 'grass' | 'metal' | 'plain' | 'glow' | 'window';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(1, 1, 1), _p = new THREE.Vector3(), _c = new THREE.Color();

/** 면 크기에 비례해 UV를 타일링한 박스(텍스처가 늘어나지 않는다) */
export function boxGeo(w: number, h: number, d: number, tile = 4): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d); const uv = g.attributes.uv as THREE.BufferAttribute;
  const dims: Array<[number, number]> = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) { const k = f * 4 + i; uv.setXY(k, uv.getX(k) * dims[f][0] / tile, uv.getY(k) * dims[f][1] / tile); }
  return g;
}
export function cylGeo(rt: number, rb: number, h: number, seg = 10, tile = 4, open = false): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg, 1, open); const uv = g.attributes.uv as THREE.BufferAttribute;
  const circ = Math.PI * (rt + rb);
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * Math.max(1, Math.round(circ / tile)), uv.getY(i) * h / tile);
  return g;
}
/** 박공지붕 프리즘. ridgeX=true면 용마루가 X축 방향. */
export function gableGeo(w: number, d: number, h: number, ridgeX: boolean, tile = 3): THREE.BufferGeometry {
  const W = ridgeX ? w : d, D = ridgeX ? d : w; const hw = W / 2, hd = D / 2; const sl = Math.hypot(hd, h);
  const P: number[] = [], U: number[] = [];
  const quad = (a: number[], b: number[], c: number[], dd: number[], uw: number, vh: number) => { P.push(...a, ...b, ...c, ...a, ...c, ...dd); U.push(0, 0, uw, 0, uw, vh, 0, 0, uw, vh, 0, vh); };
  const tri = (a: number[], b: number[], c: number[], uw: number, vh: number) => { P.push(...a, ...b, ...c); U.push(0, 0, uw, 0, uw / 2, vh); };
  quad([-hw, 0, hd], [hw, 0, hd], [hw, h, 0], [-hw, h, 0], W / tile, sl / tile);
  quad([hw, 0, -hd], [-hw, 0, -hd], [-hw, h, 0], [hw, h, 0], W / tile, sl / tile);
  tri([-hw, 0, -hd], [-hw, 0, hd], [-hw, h, 0], D / tile, h / tile);
  tri([hw, 0, hd], [hw, 0, -hd], [hw, h, 0], D / tile, h / tile);
  quad([-hw, 0, -hd], [hw, 0, -hd], [hw, 0, hd], [-hw, 0, hd], 1, 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.computeVertexNormals();
  if (!ridgeX) g.rotateY(Math.PI / 2);
  return g;
}

/** 재질 키별로 지오메트리를 모아 한 번에 병합한다(드로우콜 최소화) */
export class Batch {
  private parts = new Map<MatKey, THREE.BufferGeometry[]>();
  add(mat: MatKey, geo: THREE.BufferGeometry, x: number, y: number, z: number, ry = 0, color?: THREE.ColorRepresentation, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1): void {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz, 'YXZ')), _s.set(sx, sy, sz)); g.applyMatrix4(_m);
    const n = g.attributes.position.count; const col = new Float32Array(n * 3); _c.set(color ?? '#ffffff');
    const ao = mat === 'glow' || mat === 'window' ? undefined : g.attributes.color; // 킷 메시의 구운 AO는 색에 곱한다
    for (let i = 0; i < n; i++) { const k = ao ? ao.getX(i) : 1; col[i * 3] = _c.r * k; col[i * 3 + 1] = _c.g * k; col[i * 3 + 2] = _c.b * k; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    if (!g.attributes.normal) g.computeVertexNormals();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
    let arr = this.parts.get(mat); if (!arr) this.parts.set(mat, (arr = [])); arr.push(g); geo.dispose();
  }
  box(mat: MatKey, w: number, h: number, d: number, x: number, y: number, z: number, ry = 0, color?: THREE.ColorRepresentation, rx = 0, rz = 0): void { this.add(mat, boxGeo(w, h, d), x, y, z, ry, color, rx, rz); }
  cyl(mat: MatKey, rt: number, rb: number, h: number, x: number, y: number, z: number, seg = 10, color?: THREE.ColorRepresentation, rx = 0, rz = 0, ry = 0): void { this.add(mat, cylGeo(rt, rb, h, seg), x, y, z, ry, color, rx, rz); }
  build(mats: MaterialSet, name: string): THREE.Group {
    const group = new THREE.Group(); group.name = name;
    for (const [key, list] of this.parts) {
      const merged = mergeGeometries(list, false); if (!merged) continue; for (const g of list) g.dispose();
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, mats[key]); mesh.name = `${name}:${key}`;
      mesh.castShadow = key !== 'glow' && key !== 'window'; mesh.receiveShadow = key !== 'glow' && key !== 'window'; mesh.matrixAutoUpdate = false;
      group.add(mesh);
    }
    this.parts.clear(); return group;
  }
}

export type MaterialSet = Record<MatKey, THREE.Material>;
const TEX: Partial<Record<MatKey, TexName>> = { plaster: 'timberPlaster', brick: 'darkBrick', cobble: 'cobblestone', stone: 'cobblestone', wood: 'carvedWood', marble: 'astralMarble', obsidian: 'runedObsidian', roof: 'roofTile', grass: 'grassDirt' };
/** 밤에 켜지는 창문 색(전역 공유) */
export const windowGlow = new THREE.Color('#1c2430');
/** 구역별 재질 세트. 방화 시 이 세트의 색만 어둡게 바꾸면 구역 전체가 그을린다. */
export function createMaterialSet(): MaterialSet {
  const std = (key: MatKey, o: THREE.MeshStandardMaterialParameters = {}) => {
    const t = TEX[key] ? getTexture(TEX[key]!) : null;
    return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, ...(t ? { map: t.map, normalMap: t.normalMap } : {}), ...o });
  };
  const obs = getTexture('runedObsidian');
  return {
    plaster: std('plaster'), brick: std('brick', { roughness: 0.95 }), cobble: std('cobble'), stone: std('stone', { color: '#b9b4ab' }), wood: std('wood', { roughness: 0.8 }),
    marble: std('marble', { roughness: 0.32, metalness: 0.05 }), obsidian: std('obsidian', { roughness: 0.25, metalness: 0.3, emissive: '#6a4cff', emissiveMap: obs.map, emissiveIntensity: 1.4 }),
    roof: std('roof'), grass: std('grass', { roughness: 1 }), metal: std('metal', { roughness: 0.42, metalness: 0.85 }), plain: std('plain'),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false, color: new THREE.Color(2.4, 2.4, 2.4) }),
    window: new THREE.MeshBasicMaterial({ color: windowGlow, toneMapped: false }),
  };
}
export function setBurned(set: MaterialSet, burned: boolean): void {
  for (const k of ['plaster', 'brick', 'wood', 'roof', 'stone', 'cobble', 'plain', 'marble'] as MatKey[]) {
    const m = set[k] as THREE.MeshStandardMaterial; if (!m.userData.base) m.userData.base = m.color.clone();
    m.color.copy(m.userData.base as THREE.Color); if (burned) m.color.multiply(_c.set(k === 'roof' || k === 'wood' ? '#2a2420' : '#4b4541'));
  }
  (set.window as THREE.MeshBasicMaterial).userData.burned = burned;
}

// ── 에셋 슬롯 레지스트리: 절차적 빌더를 GLB 로더 등으로 교체할 수 있는 단일 접점 ──
export interface LightSource { x: number; y: number; z: number; color: string; intensity: number; distance: number; flicker: number; nightOnly: boolean }
export interface FlagSpec { x: number; y: number; z: number; ry: number; w: number; h: number; color: string }
export interface Animated { update(t: number, dt: number): void }
export interface LabelSpec { x: number; y: number; z: number; text: string }
export interface BuildContext { b: Batch; lights: LightSource[]; flags: FlagSpec[]; animated: Animated[]; labels: LabelSpec[]; extras: THREE.Object3D[]; smoke: Array<{ x: number; y: number; z: number }>; embers: Array<{ x: number; y: number; z: number }> }
export type AssetBuilder<D> = (ctx: BuildContext, def: D, y: number) => void;
const registry = new Map<string, AssetBuilder<never>>();
export function registerAsset<D>(slot: string, builder: AssetBuilder<D>): void { registry.set(slot, builder as AssetBuilder<never>); }
export function buildAsset<D>(slot: string, ctx: BuildContext, def: D, y: number): boolean {
  const fn = registry.get(slot) as AssetBuilder<D> | undefined; if (!fn) return false; fn(ctx, def, y); return true;
}
export function newContext(): BuildContext { return { b: new Batch(), lights: [], flags: [], animated: [], labels: [], extras: [], smoke: [], embers: [] }; }

/** 캔버스 텍스트 스프라이트(이름표·간판) */
export function textSprite(text: string, opts: { color?: string; size?: number; bg?: string; scale?: number; sub?: string; subColor?: string } = {}): THREE.Sprite {
  const size = opts.size ?? 34; const c = document.createElement('canvas'); const ctx = c.getContext('2d')!;
  const font = `600 ${size}px "Pretendard","Noto Sans KR","Apple SD Gothic Neo",sans-serif`; ctx.font = font;
  const subFont = `500 ${Math.round(size * 0.62)}px "Pretendard","Noto Sans KR","Apple SD Gothic Neo",sans-serif`;
  let w = ctx.measureText(text).width; if (opts.sub) { ctx.font = subFont; w = Math.max(w, ctx.measureText(opts.sub).width); }
  c.width = Math.ceil(w + 28); c.height = Math.ceil(size * (opts.sub ? 2.15 : 1.5));
  if (opts.bg) { ctx.fillStyle = opts.bg; ctx.beginPath(); ctx.roundRect(0, 0, c.width, c.height, 10); ctx.fill(); }
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  const draw = (t: string, f: string, y: number, col: string) => { ctx.font = f; ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(5,6,14,0.9)'; ctx.strokeText(t, c.width / 2, y); ctx.fillStyle = col; ctx.fillText(t, c.width / 2, y); };
  if (opts.sub) { draw(opts.sub, subFont, size * 0.5, opts.subColor ?? '#c9b27a'); draw(text, font, size * 1.45, opts.color ?? '#ffffff'); }
  else draw(text, font, c.height / 2, opts.color ?? '#ffffff');
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.minFilter = THREE.LinearFilter;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false }));
  const k = (opts.scale ?? 1) * 0.0125; sp.scale.set(c.width * k, c.height * k, 1); sp.renderOrder = 10;
  return sp;
}
export function disposeObject(o: THREE.Object3D): void {
  o.traverse((c) => { const m = c as THREE.Mesh; if (m.geometry) m.geometry.dispose(); const mat = (m as unknown as { material?: THREE.Material | THREE.Material[] }).material;
    for (const x of Array.isArray(mat) ? mat : mat ? [mat] : []) { const mm = x as THREE.SpriteMaterial; if (mm.map && (c as THREE.Sprite).isSprite) mm.map.dispose(); if ((c as THREE.Sprite).isSprite) x.dispose(); } });
}
