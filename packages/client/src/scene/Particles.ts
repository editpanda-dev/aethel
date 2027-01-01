// 입자·궤적·피해 숫자·바닥 예고 장판 — 전부 풀링(런타임 할당 최소화)
import * as THREE from 'three';
import { createTrailMaterial } from './shaders';
import { textSprite } from './geo';

interface Pt { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; size: number; r: number; g: number; b: number; grav: number; drag: number; grow: number }
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _c = new THREE.Color();

class Pool {
  mesh: THREE.InstancedMesh; pts: Pt[] = []; private cursor = 0;
  constructor(public cap: number, additive: boolean) {
    const mat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, opacity: additive ? 1 : 0.42, fog: !additive });
    this.mesh = new THREE.InstancedMesh(additive ? new THREE.OctahedronGeometry(0.5, 0) : new THREE.IcosahedronGeometry(0.5, 1), mat, cap);
    this.mesh.frustumCulled = false; this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.mesh.renderOrder = 5;
    for (let i = 0; i < cap; i++) { this.pts.push({ x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 1, size: 0, r: 1, g: 1, b: 1, grav: 0, drag: 0, grow: 0 }); this.mesh.setColorAt(i, _c.set('#000')); }
  }
  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, color: THREE.Color, grav = 0, drag = 0, grow = 0): void {
    const p = this.pts[this.cursor]; this.cursor = (this.cursor + 1) % this.cap;
    p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz; p.life = life; p.max = life; p.size = size; p.r = color.r; p.g = color.g; p.b = color.b; p.grav = grav; p.drag = drag; p.grow = grow;
  }
  update(dt: number, camQ: THREE.Quaternion): void {
    for (let i = 0; i < this.cap; i++) {
      const p = this.pts[i];
      if (p.life <= 0) { if (p.size !== 0) { p.size = 0; _m.makeScale(0, 0, 0); this.mesh.setMatrixAt(i, _m); } continue; }
      p.life -= dt; p.vy -= p.grav * dt; const d = Math.max(0, 1 - p.drag * dt); p.vx *= d; p.vy *= d; p.vz *= d; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const k = Math.max(0, p.life / p.max); const s = p.size * (p.grow ? 1 + (1 - k) * p.grow : 0.35 + 0.65 * k) * (p.grow ? Math.min(1, k * 3) : 1);
      _m.compose(_p.set(p.x, p.y, p.z), camQ, _s.set(s, s, s)); this.mesh.setMatrixAt(i, _m);
      const f = p.grow ? 1 : Math.min(1, k * 2.2); this.mesh.setColorAt(i, _c.setRGB(p.r * f, p.g * f, p.b * f));
    }
    this.mesh.instanceMatrix.needsUpdate = true; if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

function arcGeometry(inner: number, outer: number, span: number, seg = 22): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i <= seg; i++) { const t = i / seg, a = -span / 2 + t * span; const s = Math.sin(a), c = Math.cos(a); pos.push(s * inner, 0, c * inner, s * outer, Math.sin(t * Math.PI) * 0.25, c * outer); uv.push(t, 0, t, 1); if (i < seg) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); return g;
}

export class FxSystem {
  group = new THREE.Group(); glow = new Pool(900, true); smoke = new Pool(220, false);
  private trails: Array<{ mesh: THREE.Mesh; mat: THREE.ShaderMaterial; t: number; dur: number }> = [];
  private texts: Array<{ sp: THREE.Sprite; t: number; vy: number; vx: number }> = [];
  private rings: Array<{ mesh: THREE.Mesh; t: number; dur: number; r: number; fill: boolean }> = [];
  private tmp = new THREE.Color();
  constructor() {
    this.group.add(this.glow.mesh, this.smoke.mesh);
    const geo = arcGeometry(1.0, 3.3, 2.5);
    for (let i = 0; i < 8; i++) { const mat = createTrailMaterial(); const mesh = new THREE.Mesh(geo, mat); mesh.visible = false; mesh.frustumCulled = false; mesh.renderOrder = 6; this.group.add(mesh); this.trails.push({ mesh, mat, t: 9, dur: 0.24 }); }
    const ringGeo = new THREE.RingGeometry(0.9, 1, 48); ringGeo.rotateX(-Math.PI / 2); const discGeo = new THREE.CircleGeometry(1, 40); discGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 10; i++) { const fill = i >= 6; const mesh = new THREE.Mesh(fill ? discGeo : ringGeo, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false })); mesh.visible = false; mesh.renderOrder = 4; this.group.add(mesh); this.rings.push({ mesh, t: 9, dur: 1, r: 1, fill }); }
  }
  burst(x: number, y: number, z: number, color: string, n: number, speed: number, life = 0.5, size = 0.16, grav = 6, up = 0.5): void {
    this.tmp.set(color).multiplyScalar(2.2);
    for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, e = Math.random() * 2 - 1 + up, sp = speed * (0.4 + Math.random() * 0.8); const h = Math.sqrt(Math.max(0.05, 1 - Math.min(1, e * e)));
      this.glow.spawn(x, y, z, Math.cos(a) * h * sp, e * sp, Math.sin(a) * h * sp, life * (0.6 + Math.random() * 0.7), size * (0.6 + Math.random() * 0.8), this.tmp, grav, 1.5); }
  }
  rise(x: number, y: number, z: number, color: string, n: number, radius: number, speed = 1.6, life = 1.2, size = 0.12): void {
    this.tmp.set(color).multiplyScalar(2.2);
    for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * radius; this.glow.spawn(x + Math.cos(a) * r, y + Math.random() * 0.4, z + Math.sin(a) * r, 0, speed * (0.5 + Math.random()), 0, life * (0.5 + Math.random()), size * (0.6 + Math.random()), this.tmp, 0, 0.3); }
  }
  ember(x: number, y: number, z: number, color = '#ff8a3c'): void { this.tmp.set(color).multiplyScalar(2.4); this.glow.spawn(x + (Math.random() - 0.5) * 0.5, y, z + (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.7, 1.2 + Math.random() * 1.6, (Math.random() - 0.5) * 0.7, 1 + Math.random() * 1.2, 0.07 + Math.random() * 0.06, this.tmp, -0.4, 0.4); }
  mote(x: number, y: number, z: number, color: string, life = 3, size = 0.09): void { this.tmp.set(color).multiplyScalar(1.8); this.glow.spawn(x, y, z, (Math.random() - 0.5) * 0.5, (Math.random() - 0.3) * 0.4, (Math.random() - 0.5) * 0.5, life, size, this.tmp, 0, 0); }
  puff(x: number, y: number, z: number, shade = 0.35, size = 0.9, rise = 1.3, life = 3.2): void { this.tmp.setRGB(shade, shade, shade * 1.05); this.smoke.spawn(x + (Math.random() - 0.5) * 0.4, y, z + (Math.random() - 0.5) * 0.4, 0.35 + (Math.random() - 0.5) * 0.3, rise * (0.7 + Math.random() * 0.6), (Math.random() - 0.5) * 0.3, life * (0.7 + Math.random() * 0.6), size, this.tmp, 0, 0.15, 2.2); }
  slash(x: number, y: number, z: number, rotY: number, color = '#fff2c8', scale = 1): void {
    const tr = this.trails.reduce((a, b) => (b.t > a.t ? b : a)); tr.t = 0; tr.mesh.visible = true; tr.mesh.position.set(x, y, z); tr.mesh.rotation.set(0.18, rotY, (Math.random() - 0.5) * 0.7, 'YXZ'); tr.mesh.scale.setScalar(scale);
    (tr.mat.uniforms.uColor.value as THREE.Color).set(color).multiplyScalar(1.6); tr.mat.uniforms.uProgress.value = 0;
  }
  ring(x: number, y: number, z: number, radius: number, color: string, dur = 0.6, fill = false): void {
    const pool = this.rings.filter((r) => r.fill === fill); const r = pool.reduce((a, b) => (b.t / b.dur > a.t / a.dur ? b : a)); r.t = 0; r.dur = dur; r.r = radius; r.mesh.visible = true; r.mesh.position.set(x, y + 0.08, z);
    (r.mesh.material as THREE.MeshBasicMaterial).color.set(color).multiplyScalar(1.8);
  }
  text(x: number, y: number, z: number, str: string, color = '#ffffff', scale = 1): void {
    const sp = textSprite(str, { color, size: 44, scale: scale * 1.25 }); sp.position.set(x + (Math.random() - 0.5) * 0.6, y, z + (Math.random() - 0.5) * 0.6); sp.renderOrder = 20; (sp.material as THREE.SpriteMaterial).depthTest = false;
    this.group.add(sp); this.texts.push({ sp, t: 0, vy: 2.6, vx: (Math.random() - 0.5) * 0.8 });
  }
  update(dt: number, camera: THREE.Camera): void {
    this.glow.update(dt, camera.quaternion); this.smoke.update(dt, camera.quaternion);
    for (const tr of this.trails) { if (!tr.mesh.visible) continue; tr.t += dt; tr.mat.uniforms.uProgress.value = Math.min(1, tr.t / tr.dur); if (tr.t >= tr.dur) tr.mesh.visible = false; }
    for (const r of this.rings) { if (!r.mesh.visible) continue; r.t += dt; const k = Math.min(1, r.t / r.dur); const s = r.fill ? r.r : r.r * (0.15 + 0.85 * (1 - (1 - k) * (1 - k))); r.mesh.scale.set(s, 1, s); (r.mesh.material as THREE.MeshBasicMaterial).opacity = r.fill ? 0.12 + 0.3 * k * (0.6 + 0.4 * Math.sin(r.t * 18)) : 1 - k; if (k >= 1) r.mesh.visible = false; }
    for (let i = this.texts.length - 1; i >= 0; i--) { const tx = this.texts[i]; tx.t += dt; tx.sp.position.y += tx.vy * dt; tx.sp.position.x += tx.vx * dt; tx.vy = Math.max(0.3, tx.vy - dt * 4); const m = tx.sp.material as THREE.SpriteMaterial; m.opacity = Math.min(1, (1.0 - tx.t) * 3);
      if (tx.t >= 1.0) { this.group.remove(tx.sp); m.map?.dispose(); m.dispose(); this.texts.splice(i, 1); } }
    void _q;
  }
}
