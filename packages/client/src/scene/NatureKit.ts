// 자연 킷: 공유 높이 함수로 만든 지형 · 길 · 강 · 인스턴싱 나무/바위/풀
import * as THREE from 'three';
import { PIERS, ROADS, WATER_LEVEL, WORLD_HALF, WORLD_PROPS, WORLD_TREES, distToRoad, getGroundHeight, makeRng, riverShoreX, zoneAt } from '@aethel/shared';
import { getTexture } from './proceduralTextures';
import { applyWindSway, createWaterMaterial } from './shaders';
import { boxGeo, type Batch } from './geo';
import { kitPieces, kitReady } from './kit';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _c = new THREE.Color();

/** 지형: getGroundHeight(공유 계약)를 그대로 샘플링 → 서버 판정과 발 접지가 일치한다 */
export function buildTerrain(): THREE.Mesh {
  const SEG = 208, SIZE = WORLD_HALF * 2 + 40; const g = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG); g.rotateX(-Math.PI / 2);
  const pos = g.attributes.position as THREE.BufferAttribute; const col = new Float32Array(pos.count * 3); const uv = g.attributes.uv as THREE.BufferAttribute;
  const grass = new THREE.Color('#ffffff'), dry = new THREE.Color('#d8cf9a'), dirt = new THREE.Color('#b08a5e'), forest = new THREE.Color('#9fc8a0'), ruin = new THREE.Color('#a9a4c4'), sand = new THREE.Color('#e0cfa0'), mud = new THREE.Color('#6a5a48'), town = new THREE.Color('#9a9488');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i); const h = getGroundHeight(x, z); pos.setY(i, h);
    const zone = zoneAt(x, z); const n = Math.sin(x * 0.13) * Math.cos(z * 0.11) * 0.5 + 0.5;
    _c.copy(grass).lerp(dry, n * 0.45);
    if (zone === 'birchwood') _c.lerp(forest, 0.6); else if (zone === 'sunken_ruins') _c.lerp(ruin, 0.55); else if (zone === 'vanguard_grounds' && Math.hypot(x + 95, z) < 44) _c.lerp(dirt, 0.55);
    else if (zone === 'mistveil_alley' && Math.abs(x) < 34 && z > 58) _c.lerp(mud, 0.8); else if (zone === 'forge_ward' && Math.hypot(x - 95, z) < 48) _c.lerp(town, 0.75); else if (zone === 'frontier_wharf' && Math.hypot(x - 135, z - 110) < 50) _c.lerp(dirt, 0.5);
    const rd = distToRoad(x, z); if (rd < 1.8) _c.lerp(dirt, 1 - Math.max(0, rd) / 1.8);
    const sx = riverShoreX(z); if (x > sx - 7) _c.lerp(sand, Math.min(1, (x - sx + 7) / 7)); if (h < WATER_LEVEL) _c.lerp(mud, 0.6);
    col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b; uv.setXY(i, x / 7, z / 7);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals();
  const t = getTexture('grassDirt'); const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normalMap, vertexColors: true, roughness: 1 }));
  mesh.receiveShadow = true; mesh.name = 'terrain'; return mesh;
}

/** 포장 바닥·부두·다리 등 지면 위 구조(배치에 추가) */
export function addGroundWorks(b: Batch): void {
  // 성좌 광장 자갈 포장 + 분수 둘레 대리석 문양
  b.add('cobble', boxGeo(106.4, 0.2, 106.4, 5), 0, -0.06, 0); b.cyl('marble', 16, 16, 0.1, 0, 0.0, 0, 40, '#e8e4dc'); b.cyl('cobble', 12.5, 12.5, 0.1, 0, 0.02, 0, 40, '#c8c2b6'); b.cyl('marble', 7.2, 7.2, 0.1, 0, 0.04, 0, 32);
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; b.add('obsidian', boxGeo(0.5, 0.1, 5, 2), Math.sin(a) * 9.8, 0.05, Math.cos(a) * 9.8, a); }
  for (const [x, z, w, d] of [[0, -40, 6, 26], [0, 40, 6, 26], [-40, 0, 26, 6], [40, 0, 26, 6]]) b.add('marble', boxGeo(w, 0.1, d, 3), x, 0.0, z, 0, '#dcd8ce');
  // 성문 밖 진입로 + 장인구 대로 + 훈련장 길
  b.add('cobble', boxGeo(62, 0.16, 8, 5), 84, -0.04, 0, 0, '#cfc6b6'); b.add('cobble', boxGeo(8, 0.16, 46, 5), 100, -0.04, 21, 0, '#cfc6b6'); b.add('cobble', boxGeo(46, 0.16, 6, 5), 100, -0.04, 6, 0, '#c4bba9');
  b.add('cobble', boxGeo(34, 0.14, 6, 5), -70, -0.04, 0, 0, '#b9ad98'); b.add('brick', boxGeo(14, 0.16, 84, 4), 0, -0.04, 96, 0, '#d8c8c8'); b.add('brick', boxGeo(44, 0.16, 8, 4), 12, -0.04, 113, 0, '#cbbcbc');
  b.add('cobble', boxGeo(6, 0.14, 8, 5), 0, -0.04, -56, 0, '#b9ad98');
  // 부두: 공유 PIERS와 동일한 상판 + 말뚝
  for (const p of PIERS) {
    const w = p.x2 - p.x1, d = p.z2 - p.z1, cx = (p.x1 + p.x2) / 2, cz = (p.z1 + p.z2) / 2;
    b.add('wood', boxGeo(w, 0.3, d, 2.5), cx, p.y - 0.15, cz, 0, '#a98a62');
    for (let x = p.x1 + 1; x < p.x2; x += 4.5) for (const z of [p.z1 + 0.2, p.z2 - 0.2]) { b.cyl('wood', 0.26, 0.3, 4.2, x, p.y - 1.4, z, 7, '#5a4030'); b.cyl('wood', 0.3, 0.3, 0.16, x, p.y + 0.75, z, 7, '#4a3423'); }
    b.add('plain', boxGeo(w - 1, 0.05, 0.05, 2), cx, p.y + 0.6, p.z1 + 0.2, 0, '#b9a27a'); b.add('plain', boxGeo(w - 1, 0.05, 0.05, 2), cx, p.y + 0.6, p.z2 - 0.2, 0, '#b9a27a');
  }
  b.add('cobble', boxGeo(14, 0.3, 34, 5), 151, -0.42, 109, 0, '#b9ad98'); // 선창 석축
  // 길가 경계석
  for (const r of ROADS) for (let i = 0; i < r.points.length - 1; i++) {
    const [ax, az] = r.points[i], [bx, bz] = r.points[i + 1]; const len = Math.hypot(bx - ax, bz - az), n = Math.floor(len / 9);
    for (let k = 1; k < n; k++) { const t = k / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t; const nx = -(bz - az) / len, nz = (bx - ax) / len; const side = k % 2 ? 1 : -1; const px = x + nx * side * (r.width / 2 + 0.5), pz = z + nz * side * (r.width / 2 + 0.5);
      b.add('stone', new THREE.DodecahedronGeometry(0.28 + (k % 3) * 0.08, 0), px, getGroundHeight(px, pz) + 0.1, pz, k, '#9a958c'); }
  }
}

export function buildWater(): THREE.Mesh {
  const g = new THREE.PlaneGeometry(150, 560, 60, 160); g.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(g, createWaterMaterial()); m.position.set(215, WATER_LEVEL, 0); m.name = 'water'; m.renderOrder = 2; return m;
}

function leafBlob(seed: number, r: number, parts: number, squash = 0.8): THREE.BufferGeometry {
  const rng = makeRng(seed); const gs: THREE.BufferGeometry[] = [];
  for (let i = 0; i < parts; i++) { const g = new THREE.IcosahedronGeometry(r * (0.55 + rng() * 0.5), 0); g.scale(1, squash, 1); g.translate((rng() - 0.5) * r * 1.5, (rng() - 0.3) * r * 1.2, (rng() - 0.5) * r * 1.5); gs.push(g); }
  return mergeSimple(gs);
}
function mergeSimple(gs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const parts = gs.map((g) => (g.index ? g.toNonIndexed() : g)); let n = 0; for (const g of parts) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2); let o = 0;
  for (const g of parts) { g.computeVertexNormals(); pos.set(g.attributes.position.array as Float32Array, o * 3); nor.set(g.attributes.normal.array as Float32Array, o * 3); if (g.attributes.uv) uv.set(g.attributes.uv.array as Float32Array, o * 2); o += g.attributes.position.count; }
  const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  for (const g of gs) g.dispose(); return out;
}

/** 나무 190그루(자작·소나무) — InstancedMesh 4개 */
export function buildTrees(): THREE.Group {
  const group = new THREE.Group(); group.name = 'trees';
  const birch = WORLD_TREES.filter((t) => t.kind === 'birch'), pine = WORLD_TREES.filter((t) => t.kind === 'pine');
  // 자작나무 껍질: 흰 바탕 + 검은 옹이(캔버스)
  const c = document.createElement('canvas'); c.width = 64; c.height = 256; const x = c.getContext('2d')!; x.fillStyle = '#ece8dc'; x.fillRect(0, 0, 64, 256); const rng = makeRng(7);
  for (let i = 0; i < 46; i++) { x.fillStyle = `rgba(30,26,22,${0.4 + rng() * 0.5})`; x.fillRect(rng() * 64, rng() * 256, 4 + rng() * 18, 1.5 + rng() * 3.5); }
  const bark = new THREE.CanvasTexture(c); bark.colorSpace = THREE.SRGBColorSpace; bark.wrapS = bark.wrapT = THREE.RepeatWrapping;
  const wood = getTexture('carvedWood');
  const trunkB = new THREE.CylinderGeometry(0.16, 0.3, 7, 7); trunkB.translate(0, 3.5, 0);
  const leafB = leafBlob(11, 1.7, 6); leafB.translate(0, 7.4, 0);
  const trunkP = new THREE.CylinderGeometry(0.14, 0.38, 6, 7); trunkP.translate(0, 3, 0);
  const cones = [0, 1, 2, 3].map((i) => { const g = new THREE.ConeGeometry(2.3 - i * 0.48, 2.6, 8); g.translate(0, 3.2 + i * 1.6, 0); return g; }); const leafP = mergeSimple(cones);
  const kit = kitReady(); const kg = (n: string, fb: THREE.BufferGeometry) => (kit ? kitPieces(n)[0]?.geo ?? fb : fb);
  const defs: Array<[THREE.BufferGeometry, THREE.Material, typeof WORLD_TREES, boolean]> = [
    [kg('tree_birch_trunk', trunkB), new THREE.MeshStandardMaterial({ map: bark, roughness: 0.8, vertexColors: kit }), birch, false],
    [kg('tree_birch_leaves', leafB), applyWindSway(new THREE.MeshStandardMaterial({ color: kit ? '#a8d468' : '#8fbf5a', roughness: 0.9, flatShading: !kit, vertexColors: kit }), 'foliage', 1.6), birch, true],
    [kg('tree_pine_trunk', trunkP), new THREE.MeshStandardMaterial({ map: wood.map, color: '#6b4a34', roughness: 0.9, vertexColors: kit }), pine, false],
    [kg('tree_pine_leaves', leafP), applyWindSway(new THREE.MeshStandardMaterial({ color: kit ? '#3f8a5c' : '#2f6b4a', roughness: 0.9, flatShading: !kit, vertexColors: kit }), 'foliage', 0.8), pine, true],
  ];

  for (const [geo, mat, list, tint] of defs) {
    const im = new THREE.InstancedMesh(geo, mat, list.length); im.castShadow = true; im.receiveShadow = true;
    list.forEach((t, i) => { _m.compose(_p.set(t.x, getGroundHeight(t.x, t.z) - 0.1, t.z), _q.setFromEuler(_e.set(0, t.rot, 0)), _s.set(t.scale, t.scale * (0.9 + (i % 5) * 0.05), t.scale)); im.setMatrixAt(i, _m);
      if (tint) im.setColorAt(i, _c.setHSL(t.kind === 'birch' ? 0.2 + (i % 7) * 0.012 : 0.38 + (i % 5) * 0.01, 0.5, t.kind === 'birch' ? 0.5 + (i % 4) * 0.05 : 0.5 + (i % 3) * 0.06)); });
    im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; im.computeBoundingSphere(); group.add(im);
  }
  return group;
}

export function buildRocks(): THREE.Group {
  const rocks = WORLD_PROPS.filter((p) => p.type === 'rock'); const t = getTexture('cobblestone'); const kit = kitReady(); const group = new THREE.Group(); group.name = 'rocks';
  const mat = new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normalMap, roughness: 0.95, flatShading: !kit, vertexColors: kit });
  const geos = kit ? [0, 1, 2].map((i) => kitPieces(`rock_${i}`)[0].geo) : [new THREE.DodecahedronGeometry(1, 1)];
  geos.forEach((geo, gi) => {
    const list = rocks.filter((_, i) => i % geos.length === gi); const im = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((r, i) => { _m.compose(_p.set(r.x, getGroundHeight(r.x, r.z) + r.r * 0.25, r.z), _q.setFromEuler(_e.set(r.rot * 0.2, r.rot, r.rot * 0.13)), _s.set(r.r * 1.05, r.r * (0.7 + r.scale * 0.5), r.r * 1.05)); im.setMatrixAt(i, _m); im.setColorAt(i, _c.set(r.zoneId === 'sunken_ruins' ? '#b6b0d0' : '#a9a79f')); });
    im.castShadow = true; im.receiveShadow = true; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; im.computeBoundingSphere(); group.add(im);
  });
  return group;
}

/** 풀 포기 인스턴싱(바람에 흔들림) + 숲의 달잎 꽃 */
export function buildGrass(count = 9000): THREE.InstancedMesh {
  const blade = new THREE.PlaneGeometry(0.16, 0.9, 1, 3); blade.translate(0, 0.45, 0); const b2 = blade.clone(); b2.rotateY(Math.PI / 3); const b3 = blade.clone(); b3.rotateY(-Math.PI / 3);
  const geo = mergeSimple([blade, b2, b3]);
  const mat = applyWindSway(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, side: THREE.DoubleSide }), 'grass', 1);
  const im = new THREE.InstancedMesh(geo, mat, count); const rng = makeRng(424242); let n = 0, guard = 0;
  while (n < count && guard++ < count * 12) {
    const forest = rng() < 0.45; const x = forest ? -110 + (rng() * 2 - 1) * 72 : (rng() * 2 - 1) * 250, z = forest ? -125 + (rng() * 2 - 1) * 72 : (rng() * 2 - 1) * 250;
    if (Math.abs(x) < 56 && Math.abs(z) < 56) continue; if (x > riverShoreX(z) - 4) continue; if (distToRoad(x, z) < 0.6) continue;
    if (Math.hypot(x - 95, z) < 50 || Math.hypot(x + 95, z) < 44 || (Math.abs(x) < 34 && z > 58 && z < 142) || Math.hypot(x - 135, z - 110) < 42 || Math.hypot(x - 20, z + 160) < 22) continue;
    const s = 0.7 + rng() * 0.9; _m.compose(_p.set(x, getGroundHeight(x, z) - 0.03, z), _q.setFromEuler(_e.set(0, rng() * 6.28, 0)), _s.set(s, s * (0.7 + rng() * 0.7), s)); im.setMatrixAt(n, _m);
    const zone = zoneAt(x, z); im.setColorAt(n, _c.setHSL(zone === 'sunken_ruins' ? 0.52 + rng() * 0.08 : 0.24 + rng() * 0.08, zone === 'sunken_ruins' ? 0.22 : 0.48, 0.3 + rng() * 0.16)); n++;
  }
  im.count = n; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; im.receiveShadow = true; im.frustumCulled = false; im.name = 'grass'; return im;
}
