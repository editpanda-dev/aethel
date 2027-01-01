// Blender에서 만든 에셋 킷(public/models/kit.glb) 로더. 파트 이름 → (지오메트리, 역할) 목록.
// 역할(skin·top·hair…)은 Blender 재질 슬롯 이름이고, 색과 재질은 게임 쪽에서 입힌다. 꼭짓점 색에는 구운 AO가 들어 있다.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export interface KitPiece { geo: THREE.BufferGeometry; role: string }
const kit = new Map<string, KitPiece[]>();
let loading: Promise<void> | null = null;

export function loadKit(): Promise<void> {
  if (loading) return loading;
  loading = new GLTFLoader().loadAsync('/models/kit.glb').then((gltf) => {
    for (const node of gltf.scene.children) {
      const pieces: KitPiece[] = [];
      node.updateMatrixWorld(true);
      node.traverse((o) => {
        const m = o as THREE.Mesh; if (!m.isMesh) return; const geo = m.geometry;
        if (!geo.attributes.color) { const n = geo.attributes.position.count; geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3)); }
        if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
        pieces.push({ geo, role: (m.material as THREE.Material).name || 'plain' });
      });
      if (pieces.length) kit.set(node.name, pieces);
    }
  }).catch((err) => { console.error('[kit] 에셋 킷을 불러오지 못해 절차적 모델로 대체한다', err); });
  return loading;
}
export const kitReady = (): boolean => kit.size > 0;
export const kitPieces = (name: string): KitPiece[] => kit.get(name) ?? [];
/** 파트를 parent 아래에 붙인다. mats는 역할 → 재질. 없는 역할은 fallback 재질을 쓴다. */
export function kitPart(parent: THREE.Object3D, name: string, mats: Record<string, THREE.Material | undefined>, fallback: THREE.Material, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1): THREE.Group {
  const g = new THREE.Group(); g.name = name; g.position.set(x, y, z); g.scale.set(sx, sy, sz);
  for (const p of kitPieces(name)) { const m = new THREE.Mesh(p.geo, mats[p.role] ?? fallback); m.castShadow = true; g.add(m); }
  parent.add(g); return g;
}
