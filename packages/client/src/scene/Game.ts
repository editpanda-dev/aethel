// 월드 컨트롤러: 정적 월드 조립 · 클라이언트 예측/재조정 · 엔티티 보간 · 3인칭 카메라 · 조명 풀링 · 전투 연출
import * as THREE from 'three';
import {
  ATTACK_COOLDOWN, DODGE_COOLDOWN, DUMMIES, GATHER_NODES, HITSTOP_MS, INTERACT_RANGE, INTERP_DELAY_MS, STATIONS, TALK_RANGE, WORLD_PROPS, WORLD_STRUCTURES, ZONE_DEFS,
  factionColor, getTerrainHeight, stepMovement, zoneAt,
  type AnimState, type InputAction, type MonsterKind, type MonumentState, type MoveState, type TickFx, type ZoneId,
} from '@aethel/shared';
import { MONSTER_NAMES, describeTarget, ents, serverNow, ui, useUi, type Tracked } from '../net/store';
import { openDialog, send } from '../net/socket';
import { sound } from '../audio/soundEngine';
import './ArchitectureKit';
import { buildDummy, buildGatherNode, buildMonument, eclipseLevel } from './PropKit';
import { addGroundWorks, buildGrass, buildRocks, buildTerrain, buildTrees, buildWater } from './NatureKit';
import { NPC_LOOKS, animateRig, buildHumanoid, buildMonster, playerLook, setWeapon, type Rig } from './CharacterRig';
import { FxSystem } from './Particles';
import { applyWindSway, createAstralSkyMaterial, createAuraMaterial, windUniforms } from './shaders';
import { buildAsset, createMaterialSet, newContext, setBurned, textSprite, windowGlow, type Animated, type FlagSpec, type LightSource, type MaterialSet } from './geo';

/** HUD가 매 프레임 읽는 비반응형 상태 */
export const live = { x: 0, z: 11.5, rotY: Math.PI, camYaw: 0, hurtAt: 0, fps: 60, cd: { attack: 0, dodge: 0, tool: 0 } as Record<string, number>, ready: false };
type QueuedAction = { action: InputAction; targetId?: string };
let actionQueue: QueuedAction[] = [];
let instance: Game | null = null;
/** HUD(핫바 버튼 등)에서 호출하는 조작 API */
export const gameApi = {
  act(action: InputAction): void { instance?.queueAction(action); },
  interact(): void { instance?.interact(); },
  cycleTarget(): void { instance?.cycleTarget(); },
  focusOn(x: number, z: number): void { void x; void z; },
};

interface View { id: string; kind: 'player' | 'npc' | 'monster'; rig: Rig; group: THREE.Group; label: THREE.Sprite; labelKey: string; bubble: THREE.Sprite | null; bubbleText: string; hpBg?: THREE.Sprite; hpFg?: THREE.Sprite; aura?: THREE.Mesh; mark?: THREE.Sprite; busy?: THREE.Mesh; x: number; z: number; y: number; rotY: number; speed: number; anim: AnimState; height: number; alive: boolean }
interface Pending { seq: number; dt: number; moveX: number; moveZ: number; sprint: boolean; rotY: number; dodge: boolean; pre: MoveState }
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _c = new THREE.Color(), _c2 = new THREE.Color();
const angLerp = (a: number, b: number, k: number) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return a + d * k; };
const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export class Game {
  /** 디버그: 시간대 고정(0~1). 확인용 스크린샷에만 쓴다 */
  debugTod: number | undefined;
  private root = new THREE.Group();
  private fx = new FxSystem();
  private sky!: THREE.Mesh; private skyMat!: THREE.ShaderMaterial; private water!: THREE.Mesh;
  private sun = new THREE.DirectionalLight('#fff1d6', 2.4); private hemi = new THREE.HemisphereLight('#bcd3ff', '#4a4034', 0.8);
  private pool: Array<{ light: THREE.PointLight; src: LightSource | null; k: number }> = [];
  private sources: LightSource[] = []; private animated: Animated[] = []; private auras: THREE.ShaderMaterial[] = [];
  private zoneMats = new Map<string, MaterialSet>(); private burnedZones = new Set<ZoneId>();
  private labels: Array<{ sp: THREE.Sprite; x: number; z: number }> = [];
  private smokeSrc: Array<{ x: number; y: number; z: number; zone: ZoneId }> = []; private emberSrc: Array<{ x: number; y: number; z: number }> = [];
  private views = new Map<string, View>(); private selfView: View | null = null;
  private dummies = new Map<string, { pivot: THREE.Object3D; wob: number; dir: number; x: number; z: number }>();
  private nodes: Array<{ obj: THREE.Object3D; x: number; z: number; id: string; kind: string }> = [];
  private monuments = new Map<string, THREE.Group>();
  private targetRing: THREE.Mesh; private selfRing: THREE.Mesh;
  // 예측
  private move: MoveState = { x: 0, z: 11.5, dodgeT: 0, dodgeX: 0, dodgeZ: 1 }; private rotY = Math.PI; private seq = 0; private pending: Pending[] = []; private acc = 0; private snapVersion = -1;
  private rx = 0; private rz = 11.5; private ry = 0; private prevX = 0; private prevZ = 11.5; private localAnim: AnimState = 'idle'; private attackAnimUntil = 0; private stepT = 0;
  // 카메라·입력
  private yaw = 0; private pitch = 0.42; private dist = 11; private distTarget = 11; private shake = 0; private freeze = 0;
  private keys = new Set<string>(); private drag: { x: number; y: number; moved: number; button: number } | null = null;
  private t = 0; private slow = 0; private ambT = 0; private frames = 0; private fpsT = 0; private lastMood = '';
  private eclipse = 0; private dayK = 1; private unsubs: Array<() => void> = [];
  private cleanup: Array<() => void> = [];

  constructor(private scene: THREE.Scene, private camera: THREE.PerspectiveCamera, private gl: THREE.WebGLRenderer, private dom: HTMLElement) {
    instance = this; scene.add(this.root); this.root.add(this.fx.group);
    scene.fog = new THREE.FogExp2('#aab8c8', 0.0045);
    this.buildSky(); this.buildWorld(); this.buildLights();
    const ringGeo = new THREE.RingGeometry(0.82, 1, 40); ringGeo.rotateX(-Math.PI / 2);
    this.targetRing = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff5a4a').multiplyScalar(2), transparent: true, depthWrite: false, toneMapped: false, fog: false })); this.targetRing.visible = false; this.targetRing.renderOrder = 3;
    this.selfRing = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: '#bfe0ff', transparent: true, opacity: 0.35, depthWrite: false, toneMapped: false, fog: false })); this.selfRing.scale.setScalar(0.75); this.selfRing.renderOrder = 3;
    this.root.add(this.targetRing, this.selfRing);
    this.bindInput();
    this.unsubs.push(useUi.subscribe((s, p) => { if (s.monuments !== p.monuments) this.syncMonuments(s.monuments); if (s.zones !== p.zones) this.syncZones(); }));
    this.syncMonuments(ui().monuments); this.syncZones();
    const s = ents.selfSnap; if (s) { this.move.x = this.rx = this.prevX = s.x; this.move.z = this.rz = this.prevZ = s.z; this.rotY = this.ry = s.rotY; this.yaw = s.rotY + Math.PI; }
    live.ready = true;
  }

  // ── 조립 ─────────────────────────────────────────────────────────────────
  private buildSky(): void {
    this.skyMat = createAstralSkyMaterial(); this.sky = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 20), this.skyMat); this.sky.frustumCulled = false; this.sky.renderOrder = -10; this.scene.add(this.sky);
  }
  private buildWorld(): void {
    const flags: FlagSpec[] = [];
    // 공용(지형·포장·부두)
    const common = newContext(); addGroundWorks(common.b); const cm = createMaterialSet(); this.zoneMats.set('common', cm); this.root.add(common.b.build(cm, 'groundworks'));
    this.root.add(buildTerrain(), buildTrees(), buildRocks(), buildGrass()); this.water = buildWater(); this.root.add(this.water);
    // 구역별 배치(방화 시 구역 재질만 그을리면 된다)
    for (const zd of ZONE_DEFS) {
      const ctx = newContext(); const mats = createMaterialSet(); this.zoneMats.set(zd.id, mats);
      for (const s of WORLD_STRUCTURES) if (s.zoneId === zd.id) buildAsset(`structure:${s.type}`, ctx, s, getTerrainHeight(s.x, s.z));
      for (const p of WORLD_PROPS) if (p.zoneId === zd.id) buildAsset(`prop:${p.type}`, ctx, p, getTerrainHeight(p.x, p.z));
      const g = ctx.b.build(mats, `zone:${zd.id}`); this.root.add(g); for (const e of ctx.extras) this.root.add(e);
      this.sources.push(...ctx.lights); this.animated.push(...ctx.animated); flags.push(...ctx.flags); this.emberSrc.push(...ctx.embers);
      for (const sm of ctx.smoke) this.smokeSrc.push({ ...sm, zone: zd.id });
      for (const l of ctx.labels) { const sp = textSprite(l.text, { color: '#f4e7c3', size: 30, scale: 2.0 }); sp.position.set(l.x, l.y, l.z); sp.visible = false; this.root.add(sp); this.labels.push({ sp, x: l.x, z: l.z }); }
    }
    this.root.traverse((o) => { if ((o as THREE.Mesh).isMesh && !o.matrixAutoUpdate) o.updateMatrix(); });
    // 깃발(WindSwayShader)
    const flagMats = new Map<string, THREE.Material>(); const flagGeos = new Map<string, THREE.BufferGeometry>();
    for (const f of flags) {
      if (f.w <= 0) continue; const gk = `${f.w}x${f.h}`; let geo = flagGeos.get(gk); if (!geo) { geo = new THREE.PlaneGeometry(f.w, f.h, 10, 4); geo.translate(f.w / 2, -f.h / 2, 0); flagGeos.set(gk, geo); }
      let mat = flagMats.get(f.color); if (!mat) { mat = applyWindSway(new THREE.MeshStandardMaterial({ color: f.color, roughness: 0.85, side: THREE.DoubleSide, emissive: f.color, emissiveIntensity: 0.12 }), 'flag', 1); flagMats.set(f.color, mat); }
      const m = new THREE.Mesh(geo, mat); m.position.set(f.x, f.y, f.z); m.rotation.y = f.ry; m.castShadow = true; this.root.add(m);
    }
    // 목인 · 채집 노드
    for (const d of DUMMIES) { const g = buildDummy(d.steel); g.position.set(d.x, getTerrainHeight(d.x, d.z), d.z); g.rotation.y = Math.PI; this.root.add(g); this.dummies.set(d.id, { pivot: g.getObjectByName('pivot')!, wob: 0, dir: 0, x: d.x, z: d.z }); }
    for (const n of GATHER_NODES) { const g = buildGatherNode(n); g.position.set(n.x, getTerrainHeight(n.x, n.z), n.z); g.rotation.y = n.x; this.root.add(g); this.nodes.push({ obj: g, x: n.x, z: n.z, id: n.id, kind: n.kind }); }
  }
  private buildLights(): void {
    this.scene.add(this.hemi);
    const s = this.sun; s.castShadow = true; s.shadow.mapSize.set(2048, 2048); s.shadow.camera.near = 1; s.shadow.camera.far = 260; const c = s.shadow.camera; c.left = -58; c.right = 58; c.top = 58; c.bottom = -58; s.shadow.bias = -0.0006; s.shadow.normalBias = 0.05;
    this.scene.add(s, s.target);
    // [고정 계약] 동적 PointLight는 최대 6개만 풀링
    for (let i = 0; i < 6; i++) { const light = new THREE.PointLight('#ffc46b', 0, 20, 1.6); light.castShadow = false; this.scene.add(light); this.pool.push({ light, src: null, k: 0 }); }
  }

  // ── 입력 ─────────────────────────────────────────────────────────────────
  private bindInput(): void {
    const typing = (e: Event) => { const t = e.target as HTMLElement | null; return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable); };
    const down = (e: KeyboardEvent) => {
      sound.unlock(); if (ui().phase !== 'playing') return;
      const st = ui(); const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (k === 'Escape') { if (st.awakening) useUi.setState({ awakening: null }); else if (st.dialog) useUi.setState({ dialog: null }); else if (st.modal) useUi.setState({ modal: null }); else if (st.targetId) useUi.setState({ targetId: null }); else if (!typing(e)) useUi.setState({ modal: 'menu' }); (document.activeElement as HTMLElement | null)?.blur?.(); return; }
      if (typing(e)) return;
      if (k === 'Enter') { useUi.setState({ chatFocusTick: st.chatFocusTick + 1 }); e.preventDefault(); return; }
      if (k === '/') { useUi.setState({ chatFocusTick: st.chatFocusTick + 1, chatPrefill: '/act ' }); e.preventDefault(); return; }
      const toggle = (m: 'character' | 'inventory' | 'skills' | 'journal' | 'map' | 'craft') => { useUi.setState({ modal: st.modal === m ? null : m, dialog: null }); sound.play('open'); };
      if (!e.repeat) switch (k) {
        case 'c': toggle('character'); return; case 'i': toggle('inventory'); return; case 'k': toggle('skills'); return; case 'j': toggle('journal'); return; case 'm': toggle('map'); return;
        case 'Tab': e.preventDefault(); this.cycleTarget(); return; case 'f': this.interact(); return;
        case '1': this.queueAction('attack'); return; case '2': this.queueAction('skill1'); return; case '3': this.queueAction('skill2'); return; case '4': this.queueAction('dodge'); return;
        case '5': this.queueAction('tool'); return; case '6': this.queueAction('potion'); return; case '7': toggle('craft'); return;
        case '8': useUi.setState({ chatFocusTick: st.chatFocusTick + 1, chatPrefill: '/act ' }); e.preventDefault(); return;
        case ' ': e.preventDefault(); this.queueAction('dodge'); return;
        default: break;
      }
      if (k === 'Tab' || k === ' ') e.preventDefault();
      this.keys.add(k);
    };
    const up = (e: KeyboardEvent) => { this.keys.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key); };
    const blur = () => { this.keys.clear(); this.drag = null; };
    const pd = (e: PointerEvent) => { sound.unlock(); if (e.target !== this.dom) return; this.drag = { x: e.clientX, y: e.clientY, moved: 0, button: e.button }; this.dom.setPointerCapture(e.pointerId); (document.activeElement as HTMLElement | null)?.blur?.(); };
    const pm = (e: PointerEvent) => { if (!this.drag) return; const dx = e.clientX - this.drag.x, dy = e.clientY - this.drag.y; this.drag.x = e.clientX; this.drag.y = e.clientY; this.drag.moved += Math.abs(dx) + Math.abs(dy);
      if (this.drag.moved > 5) { this.yaw -= dx * 0.0052; this.pitch = Math.max(-0.12, Math.min(1.35, this.pitch + dy * 0.004)); } };
    const pu = (e: PointerEvent) => { const d = this.drag; this.drag = null; if (!d || e.target !== this.dom) return; if (d.moved <= 5 && d.button === 0) this.click(e.clientX, e.clientY); };
    const wheel = (e: WheelEvent) => { if (e.target !== this.dom) return; e.preventDefault(); this.distTarget = Math.max(3.5, Math.min(30, this.distTarget * (1 + Math.sign(e.deltaY) * 0.11))); };
    const ctxm = (e: Event) => e.preventDefault();
    window.addEventListener('keydown', down); window.addEventListener('keyup', up); window.addEventListener('blur', blur);
    this.dom.addEventListener('pointerdown', pd); window.addEventListener('pointermove', pm); window.addEventListener('pointerup', pu); this.dom.addEventListener('wheel', wheel, { passive: false }); this.dom.addEventListener('contextmenu', ctxm);
    this.cleanup.push(() => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', blur); this.dom.removeEventListener('pointerdown', pd); window.removeEventListener('pointermove', pm); window.removeEventListener('pointerup', pu); this.dom.removeEventListener('wheel', wheel); this.dom.removeEventListener('contextmenu', ctxm); });
  }
  queueAction(action: InputAction): void {
    const now = performance.now(); const self = ui().self; if (!self || self.hp <= 0) return;
    if (action === 'attack') { if (now < live.cd.attack) return; live.cd.attack = now + ATTACK_COOLDOWN * 1000; this.faceTarget(); this.attackAnimUntil = now + 380; if (this.selfView) this.selfView.rig.attackT = 0; }
    if (action === 'dodge') { if (now < live.cd.dodge) return; live.cd.dodge = now + DODGE_COOLDOWN * 1000; }
    if (action === 'tool') { if (now < live.cd.tool) return; live.cd.tool = now + 1200; }
    if (action === 'skill1' || action === 'skill2') this.faceTarget();
    if (actionQueue.length < 3) actionQueue.push({ action, targetId: ui().targetId ?? undefined });
  }
  private faceTarget(): void {
    const id = ui().targetId; if (!id) return; const p = this.posOf(id); if (!p) return; const d = Math.hypot(p.x - this.move.x, p.z - this.move.z);
    if (d < 14 && d > 0.05) this.rotY = Math.atan2(p.x - this.move.x, p.z - this.move.z);
  }
  private posOf(id: string): { x: number; z: number; h: number } | null {
    const v = this.views.get(id); if (v) return { x: v.x, z: v.z, h: v.height }; const d = this.dummies.get(id); if (d) return { x: d.x, z: d.z, h: 2.6 }; return null;
  }
  private click(cx: number, cy: number): void {
    const rect = this.dom.getBoundingClientRect(); let best: string | null = null, bestD = Infinity;
    const test = (id: string, x: number, y: number, z: number, h: number) => {
      _v.set(x, y + h * 0.55, z); const dist = _v.distanceTo(this.camera.position); if (dist > 90) return; _v.project(this.camera); if (_v.z > 1) return;
      const sx = rect.left + (_v.x * 0.5 + 0.5) * rect.width, sy = rect.top + (-_v.y * 0.5 + 0.5) * rect.height; const rad = Math.max(22, (h * 0.62 * rect.height) / (dist * 1.1)); const d = Math.hypot(sx - cx, (sy - cy) * 0.75);
      if (d < rad && d / rad + dist * 0.004 < bestD) { bestD = d / rad + dist * 0.004; best = id; }
    };
    for (const v of this.views.values()) if (v !== this.selfView) test(v.id, v.x, v.y, v.z, v.height);
    for (const [id, d] of this.dummies) test(id, d.x, getTerrainHeight(d.x, d.z), d.z, 2.6);
    if (best) { const same = ui().targetId === best; useUi.setState({ targetId: best }); sound.play('ui'); if (same && this.views.get(best)?.kind === 'npc') this.interact(); }
    else this.queueAction('attack');
  }
  cycleTarget(): void {
    const list: Array<{ id: string; d: number }> = [];
    for (const v of this.views.values()) if (v !== this.selfView && v.alive) { const d = Math.hypot(v.x - this.move.x, v.z - this.move.z); if (d < 45) list.push({ id: v.id, d: v.kind === 'monster' ? d * 0.6 : d }); }
    for (const [id, dm] of this.dummies) { const d = Math.hypot(dm.x - this.move.x, dm.z - this.move.z); if (d < 25) list.push({ id, d }); }
    list.sort((a, b) => a.d - b.d); if (!list.length) { useUi.setState({ targetId: null }); return; }
    const i = list.findIndex((l) => l.id === ui().targetId); useUi.setState({ targetId: list[(i + 1) % Math.min(list.length, 8)].id }); sound.play('ui');
  }
  private nearest(): { type: 'npc' | 'station' | 'node'; id: string; name: string; d: number } | null {
    const st = ui(); const tgt = st.targetId ? this.views.get(st.targetId) : null;
    if (tgt && tgt.kind === 'npc' && tgt.alive && Math.hypot(tgt.x - this.move.x, tgt.z - this.move.z) <= TALK_RANGE) return { type: 'npc', id: tgt.id, name: ents.npcs.get(tgt.id)?.latest.name ?? '', d: 0 };
    let best: { type: 'npc' | 'station' | 'node'; id: string; name: string; d: number } | null = null;
    for (const v of this.views.values()) if (v.kind === 'npc' && v.alive) { const d = Math.hypot(v.x - this.move.x, v.z - this.move.z); if (d <= 4.6 && (!best || d < best.d)) best = { type: 'npc', id: v.id, name: ents.npcs.get(v.id)?.latest.name ?? '', d }; }
    if (best) return best;
    for (const n of this.nodes) { const d = Math.hypot(n.x - this.move.x, n.z - this.move.z); if (d <= INTERACT_RANGE && (!best || d < best.d)) best = { type: 'node', id: n.id, name: n.kind === 'herb' ? '달잎 약초 채집' : n.kind === 'ore' ? '광맥 채굴' : '고목 벌목', d }; }
    for (const s of STATIONS) { const d = Math.hypot(s.x - this.move.x, s.z - this.move.z); if (d <= INTERACT_RANGE + 1 && (!best || d < best.d)) best = { type: 'station', id: s.id, name: s.name, d }; }
    return best;
  }
  interact(): void {
    const n = this.nearest(); if (!n) { this.queueAction('tool'); return; }
    if (n.type === 'npc') { useUi.setState({ targetId: n.id }); openDialog(n.id); sound.play('open'); return; }
    if (n.type === 'station' && n.id === 'station_workbench') { useUi.setState({ modal: 'craft', dialog: null }); sound.play('open'); return; }
    if (performance.now() < live.cd.tool) return; live.cd.tool = performance.now() + 1200; actionQueue.push({ action: 'tool', targetId: n.type === 'node' ? n.id : undefined });
  }

  // ── 스토어 동기화 ─────────────────────────────────────────────────────────
  private syncMonuments(list: MonumentState[]): void {
    for (const m of list) { if (this.monuments.has(m.id)) continue; const g = buildMonument(m); g.position.set(m.x, getTerrainHeight(m.x, m.z), m.z); g.rotation.y = m.rotY;
      const sp = textSprite(g.userData.title as string, { color: m.masterpiece ? '#ffe2a0' : '#e8ecf6', size: 30, sub: g.userData.sub as string, scale: 1.5 }); sp.position.y = 7.6 / g.scale.y; sp.scale.multiplyScalar(1 / g.scale.x); sp.name = 'label'; g.add(sp);
      const aura = g.getObjectByName('aura') as THREE.Mesh | undefined; if (aura) this.auras.push(aura.material as THREE.ShaderMaterial);
      this.root.add(g); this.monuments.set(m.id, g); if (live.ready) { this.fx.rise(m.x, g.position.y, m.z, m.masterpiece ? '#ffe2a0' : '#9fd0ff', 40, 2, 3, 1.6, 0.16); this.fx.ring(m.x, g.position.y, m.z, 6, '#9fd0ff', 0.9); } }
  }
  private syncZones(): void {
    for (const z of ui().zones) { const burned = !!z.flags.burned; if (burned === this.burnedZones.has(z.id)) continue; const m = this.zoneMats.get(z.id); if (m) setBurned(m, burned); if (burned) this.burnedZones.add(z.id); else this.burnedZones.delete(z.id); }
  }

  // ── 프레임 ───────────────────────────────────────────────────────────────
  update(rawDt: number): void {
    const dt = Math.min(0.05, rawDt); this.t += dt; this.frames++; this.fpsT += rawDt; if (this.fpsT >= 0.5) { live.fps = Math.round(this.frames / this.fpsT); this.frames = 0; this.fpsT = 0; }
    const adt = this.freeze > 0 ? 0 : dt; this.freeze = Math.max(0, this.freeze - rawDt);
    this.predict(dt); this.updateSelf(adt, dt); this.updateEntities(adt); this.consumeFx(); this.updateCamera(dt); this.updateEnvironment(dt);
    this.slow += dt; if (this.slow > 0.25) { this.slowTick(); this.slow = 0; }
    this.ambient(dt); this.fx.update(adt, this.camera);
    windUniforms.uWindTime.value = this.t; for (const a of this.animated) a.update(this.t, dt); for (const m of this.auras) m.uniforms.uTime.value = this.t;
    for (const d of this.dummies.values()) { if (d.wob > 0.001) { d.wob *= Math.exp(-dt * 5.5); const a = Math.sin(this.t * 26) * d.wob; d.pivot.rotation.x = Math.cos(d.dir) * a; d.pivot.rotation.z = -Math.sin(d.dir) * a; } }
    for (const g of this.monuments.values()) for (const [i, o] of (g.userData.spin as THREE.Object3D[]).entries()) { o.rotation.y += dt * (0.5 + i * 0.3); o.rotation.x += dt * 0.2 * (i + 1); }
  }

  /** 클라이언트 예측: 서버와 동일한 stepMovement를 50ms 고정 스텝으로 실행하고 입력을 전송 */
  private predict(dt: number): void {
    const snap = ents.selfSnap; const st = ui(); if (!snap || !st.self) return;
    const jailed = snap.jailedUntil > serverNow(), dead = snap.hp <= 0;
    if (ents.selfSnapVersion !== this.snapVersion) {
      this.snapVersion = ents.selfSnapVersion; const ack = snap.lastProcessedSeq ?? 0; while (this.pending.length && this.pending[0].seq <= ack) this.pending.shift();
      const err = Math.hypot(snap.x - this.move.x, snap.z - this.move.z);
      if (jailed || dead || err > 7 || this.pending.length > 30) { this.move.x = snap.x; this.move.z = snap.z; this.move.dodgeT = 0; this.pending.length = 0; if (err > 7) { this.rx = snap.x; this.rz = snap.z; } }
      else { // 재조정: 서버 권위 위치에서 미확인 입력을 다시 재생
        const m: MoveState = this.pending.length ? { ...this.pending[0].pre, x: snap.x, z: snap.z } : { ...this.move, x: snap.x, z: snap.z };
        const opt = { canSprint: snap.stamina > 1, speedMul: this.speedMul(snap.classId, snap.zoneId), frozen: false };
        for (const p of this.pending) stepMovement(m, { moveX: p.moveX, moveZ: p.moveZ, sprint: p.sprint, rotY: p.rotY, startDodge: p.dodge }, p.dt, opt);
        if (this.pending.length || Math.hypot(m.x - this.move.x, m.z - this.move.z) > 0.02) { this.move.x = m.x; this.move.z = m.z; if (this.pending.length) { this.move.dodgeT = m.dodgeT; this.move.dodgeX = m.dodgeX; this.move.dodgeZ = m.dodgeZ; } }
      }
    }
    const blocked = !!st.dialog || st.modal === 'menu' || !!st.awakening;
    let fwd = 0, right = 0;
    if (!blocked && !jailed && !dead) { if (this.keys.has('w') || this.keys.has('ArrowUp')) fwd += 1; if (this.keys.has('s') || this.keys.has('ArrowDown')) fwd -= 1; if (this.keys.has('d') || this.keys.has('ArrowRight')) right += 1; if (this.keys.has('a') || this.keys.has('ArrowLeft')) right -= 1; }
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw); let mx = fx * fwd - fz * right, mz = fz * fwd + fx * right; const len = Math.hypot(mx, mz); if (len > 0) { mx /= len; mz /= len; }
    const sprint = this.keys.has('Shift') && len > 0;
    this.acc += dt; let steps = 0;
    while (this.acc >= 0.05 && steps++ < 4) {
      this.acc -= 0.05;
      if (len > 0 && performance.now() > this.attackAnimUntil) this.rotY = Math.atan2(mx, mz);
      const qa = actionQueue.shift(); const dodge = qa?.action === 'dodge' && snap.stamina >= 22 && this.move.dodgeT <= 0 && !jailed;
      const pre = { ...this.move }; const seq = ++this.seq;
      if (!jailed && !dead) stepMovement(this.move, { moveX: mx, moveZ: mz, sprint, rotY: this.rotY, startDodge: dodge }, 0.05, { canSprint: snap.stamina > 1, speedMul: this.speedMul(snap.classId, snap.zoneId), frozen: false });
      this.pending.push({ seq, dt: 0.05, moveX: mx, moveZ: mz, sprint, rotY: this.rotY, dodge, pre });
      send('c2s:input', { seq, dt: 0.05, moveX: mx, moveZ: mz, rotY: this.rotY, sprint, action: qa?.action, targetId: qa?.targetId });
    }
    if (this.acc > 0.2) this.acc = 0;
    const moving = len > 0 && !jailed && !dead; const now = performance.now();
    this.localAnim = dead ? 'dead' : jailed ? 'jailed' : this.move.dodgeT > 0 ? 'dodge' : now < this.attackAnimUntil ? 'attack' : moving ? (sprint && snap.stamina > 1 ? 'run' : 'walk') : snap.anim === 'craft' || snap.anim === 'cast' ? snap.anim : st.pendingAction ? 'cast' : 'idle';
    live.x = this.move.x; live.z = this.move.z; live.rotY = this.rotY; live.camYaw = this.yaw;
  }
  private speedMul(classId: string, zoneId: string): number { return classId === 'hollow_stalker' && (zoneId === 'birchwood' || zoneId === 'sunken_ruins') ? 1.12 : 1; }

  private makeView(id: string, kind: View['kind'], rig: Rig, name: string, sub: string, color: string): View {
    const group = new THREE.Group(); group.add(rig.root); const label = textSprite(name, { color, sub: sub || undefined, size: 30 }); label.position.y = rig.height + 0.45; group.add(label); this.root.add(group);
    return { id, kind, rig, group, label, labelKey: `${name}|${sub}|${color}`, bubble: null, bubbleText: '', x: 0, y: 0, z: 0, rotY: 0, speed: 0, anim: 'idle', height: rig.height, alive: true };
  }
  private relabel(v: View, name: string, sub: string, color: string): void {
    const key = `${name}|${sub}|${color}`; if (key === v.labelKey) return; v.labelKey = key; v.group.remove(v.label); (v.label.material as THREE.SpriteMaterial).map?.dispose(); v.label.material.dispose();
    v.label = textSprite(name, { color, sub: sub || undefined, size: 30 }); v.label.position.y = v.height + 0.45; v.group.add(v.label);
  }
  private setAura(v: View, color: string | null): void {
    if (!color) { if (v.aura) { v.group.remove(v.aura); const i = this.auras.indexOf(v.aura.material as THREE.ShaderMaterial); if (i >= 0) this.auras.splice(i, 1); v.aura = undefined; } return; }
    if (v.aura) { ((v.aura.material as THREE.ShaderMaterial).uniforms.uColor.value as THREE.Color).set(color); return; }
    const mat = createAuraMaterial(color); mat.uniforms.uIntensity.value = 0.55; v.aura = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.95, 3.2, 18, 1, true), mat); v.aura.position.y = 1.6; v.group.add(v.aura); this.auras.push(mat);
  }
  private dropView(v: View): void { this.root.remove(v.group); this.setAura(v, null); v.group.traverse((o) => { const sp = o as THREE.Sprite; if (sp.isSprite) { (sp.material as THREE.SpriteMaterial).map?.dispose(); sp.material.dispose(); } }); }
  private classAura(classId: string): string | null { if (classId === 'wanderer') return null; return ui().classes.find((c) => c.id === classId)?.auraColor ?? '#9fd0ff'; }

  private updateSelf(adt: number, dt: number): void {
    const st = ui(); const self = st.self; const snap = ents.selfSnap; if (!self || !snap) return;
    const aura = this.classAura(snap.classId);
    if (!this.selfView) { this.selfView = this.makeView(self.id, 'player', buildHumanoid(playerLook(self.name, snap.classId, aura ?? '#c9b27a'), snap.weaponVisual, aura ?? undefined), self.name, snap.title || snap.className, '#bfe0ff'); this.selfView.group.userData.classId = snap.classId; }
    const v = this.selfView;
    if (v.group.userData.classId !== snap.classId) { this.dropView(v); this.selfView = null; return; }
    setWeapon(v.rig, snap.weaponVisual, aura ?? undefined); this.relabel(v, self.name, snap.title || snap.className, '#bfe0ff'); this.setAura(v, aura);
    const k = 1 - Math.exp(-dt * 22); this.rx += (this.move.x - this.rx) * k; this.rz += (this.move.z - this.rz) * k; this.ry = angLerp(this.ry, this.rotY, 1 - Math.exp(-dt * 16));
    const y = getTerrainHeight(this.rx, this.rz); v.speed = dt > 0 ? Math.hypot(this.rx - this.prevX, this.rz - this.prevZ) / dt : 0; this.prevX = this.rx; this.prevZ = this.rz;
    v.x = this.rx; v.z = this.rz; v.y = y; v.rotY = this.ry; v.group.position.set(this.rx, y, this.rz); v.rig.root.rotation.y = this.ry; v.anim = this.localAnim; v.alive = snap.hp > 0;
    animateRig(v.rig, this.localAnim, adt, v.speed, this.t);
    if (this.localAnim === 'walk' || this.localAnim === 'run') { this.stepT -= dt * (this.localAnim === 'run' ? 1.6 : 1); if (this.stepT <= 0) { this.stepT = 0.36; sound.play('step', this.localAnim === 'run' ? 1.2 : 0.8); if (this.localAnim === 'run') this.fx.puff(this.rx, y + 0.1, this.rz, 0.6, 0.35, 0.4, 0.6); } }
    this.selfRing.position.set(this.rx, y + 0.06, this.rz);
    this.busyMark(v, snap.resolvingAction || !!st.pendingAction);
  }
  private busyMark(v: View, on: boolean): void {
    if (on && !v.busy) { v.busy = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.035, 5, 24, Math.PI * 1.5), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffe2a0').multiplyScalar(2), toneMapped: false })); v.busy.position.y = v.height + 1.25; v.group.add(v.busy); }
    if (v.busy) { v.busy.visible = on; if (on) { v.busy.quaternion.copy(this.camera.quaternion); v.busy.rotateZ(-this.t * 5); } }
  }

  private sample<T extends { x: number; z: number; rotY: number }>(tr: Tracked<T>, at: number): { x: number; z: number; rotY: number } {
    const b = tr.buf; if (b.length === 1 || at <= b[0].t) return b[0].s;
    for (let i = b.length - 1; i > 0; i--) if (b[i - 1].t <= at) { const a = b[i - 1], c = b[i]; const k = Math.min(1.25, (at - a.t) / Math.max(1, c.t - a.t)); return { x: a.s.x + (c.s.x - a.s.x) * k, z: a.s.z + (c.s.z - a.s.z) * k, rotY: angLerp(a.s.rotY, c.s.rotY, Math.min(1, k)) }; }
    return b[b.length - 1].s;
  }
  private updateEntities(adt: number): void {
    const at = performance.now() - INTERP_DELAY_MS; const seen = new Set<string>(); const dt = Math.max(adt, 1e-4);
    const place = (v: View, s: { x: number; z: number; rotY: number }, anim: AnimState, float = 0) => {
      const sp = Math.hypot(s.x - v.x, s.z - v.z) / dt; v.speed += (Math.min(sp, 16) - v.speed) * 0.3; v.x = s.x; v.z = s.z; v.y = getTerrainHeight(s.x, s.z) + float; v.rotY = s.rotY; v.anim = anim;
      v.group.position.set(v.x, v.y, v.z); v.rig.root.rotation.y = s.rotY; if (adt > 0) animateRig(v.rig, anim, adt, v.speed, this.t);
    };
    for (const tr of ents.players.values()) {
      const s = tr.latest; seen.add(s.id); let v = this.views.get(s.id); const aura = this.classAura(s.classId);
      if (v && v.group.userData.classId !== s.classId) { this.dropView(v); this.views.delete(s.id); v = undefined; }
      if (!v) { v = this.makeView(s.id, 'player', buildHumanoid(playerLook(s.name, s.classId, aura ?? '#c9b27a'), s.weaponVisual, aura ?? undefined), s.name, s.title || s.className, s.bounty > 0 ? '#ff8a7a' : '#e8ecf6'); v.group.userData.classId = s.classId; const p = this.sample(tr, at); v.x = p.x; v.z = p.z; this.views.set(s.id, v); }
      setWeapon(v.rig, s.weaponVisual, aura ?? undefined); this.relabel(v, s.name, (s.bounty > 0 ? `현상금 ${s.bounty} · ` : '') + (s.title || s.className), s.bounty > 0 ? '#ff8a7a' : '#e8ecf6'); this.setAura(v, aura); v.alive = s.hp > 0;
      place(v, this.sample(tr, at), s.anim); this.busyMark(v, s.resolvingAction);
    }
    for (const tr of ents.npcs.values()) {
      const s = tr.latest; seen.add(s.id); let v = this.views.get(s.id);
      if (!v) { const def = NPC_LOOKS[s.id] ?? { look: playerLook(s.name, 'wanderer', '#c9b27a'), weapon: 'none' }; v = this.makeView(s.id, 'npc', buildHumanoid(def.look, def.weapon), s.name, s.role, s.factionId === 'neutral' ? '#f4e7c3' : _c.set(factionColor(s.factionId)).lerp(_c2.set('#ffffff'), 0.55).getStyle()); const p = this.sample(tr, at); v.x = p.x; v.z = p.z; this.views.set(s.id, v); }
      v.alive = s.alive; place(v, this.sample(tr, at), s.alive ? s.anim : 'dead');
      if ((s.speechBubble ?? '') !== v.bubbleText) { if (v.bubble) { v.group.remove(v.bubble); (v.bubble.material as THREE.SpriteMaterial).map?.dispose(); v.bubble.material.dispose(); v.bubble = null; } v.bubbleText = s.speechBubble ?? '';
        if (v.bubbleText) { const txt = v.bubbleText.length > 26 ? v.bubbleText.slice(0, 25) + '…' : v.bubbleText; v.bubble = textSprite(txt, { color: '#1a1420', size: 26, bg: 'rgba(250,244,228,0.95)', scale: 0.5 }); const m = v.bubble.material as THREE.SpriteMaterial; m.depthTest = false; v.bubble.position.y = v.height + 1.25; v.bubble.renderOrder = 15; v.group.add(v.bubble); } }
      if (!!s.hasQuestForPlayer !== !!v.mark?.visible) { if (!v.mark) { v.mark = textSprite('!', { color: '#ffd24a', size: 64, scale: 1.1 }); v.group.add(v.mark); } v.mark.visible = !!s.hasQuestForPlayer; }
      if (v.mark?.visible) v.mark.position.y = v.height + (v.bubble ? 2.1 : 1.15) + Math.sin(this.t * 3) * 0.08;
    }
    for (const tr of ents.monsters.values()) {
      const s = tr.latest; seen.add(s.id); let v = this.views.get(s.id);
      if (!v) { v = this.makeView(s.id, 'monster', buildMonster(s.kind as MonsterKind), MONSTER_NAMES[s.kind] ?? s.kind, s.isBoss ? '성식의 재앙' : '', s.isBoss ? '#ff5a6a' : '#ffb0a0'); const p = this.sample(tr, at); v.x = p.x; v.z = p.z;
        const mk = (c: string, w: number) => { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ color: c, depthWrite: false, fog: false })); sp.center.set(0, 0.5); sp.scale.set(w, 0.12, 1); sp.renderOrder = 11; v!.group.add(sp); return sp; };
        v.hpBg = mk('#1a0d10', 1.5); v.hpFg = mk('#e0483a', 1.5); this.views.set(s.id, v); }
      v.alive = s.hp > 0; place(v, this.sample(tr, at), s.hp > 0 ? s.anim : 'dead');
      if (v.hpBg && v.hpFg) { const w = s.isBoss ? 3.2 : 1.5; _v.set(1, 0, 0).applyQuaternion(this.camera.quaternion).multiplyScalar(-w / 2); const show = s.hp > 0 && (s.hp < s.maxHp || ui().targetId === s.id); v.hpBg.visible = v.hpFg.visible = show;
        v.hpBg.position.set(_v.x, v.height + 0.15, _v.z); v.hpFg.position.copy(v.hpBg.position); v.hpBg.scale.x = w; v.hpFg.scale.x = Math.max(0.001, w * (s.hp / s.maxHp)); v.label.visible = s.hp > 0; }
    }
    for (const [id, v] of this.views) if (!seen.has(id)) { this.dropView(v); this.views.delete(id); if (ui().targetId === id) useUi.setState({ targetId: null }); }
    // 대상 링
    const tid = ui().targetId; const tp = tid ? this.posOf(tid) : null;
    if (tp && tid) { const k = describeTarget(tid)?.kind; this.targetRing.visible = true; const r = (tid.startsWith('dummy') ? 0.9 : Math.max(0.8, tp.h * 0.36)) * (1 + Math.sin(this.t * 5) * 0.05); this.targetRing.scale.setScalar(r); this.targetRing.position.set(tp.x, getTerrainHeight(tp.x, tp.z) + 0.07, tp.z); this.targetRing.rotation.y = this.t;
      (this.targetRing.material as THREE.MeshBasicMaterial).color.set(k === 'npc' ? '#ffd97a' : k === 'player' ? '#7ad8ff' : '#ff5a4a').multiplyScalar(2); } else this.targetRing.visible = false;
  }

  // ── 전투·사건 연출 ───────────────────────────────────────────────────────
  private consumeFx(): void {
    if (!ents.fxQueue.length) return; const q = ents.fxQueue.splice(0, ents.fxQueue.length);
    for (const f of q) this.playFx(f);
  }
  private playFx(f: TickFx): void {
    const d = Math.hypot(f.x - this.rx, f.z - this.rz); const near = d < 45; const vol = Math.max(0, 1 - d / 45); const mine = f.sourceId === ents.selfId, onMe = f.targetId === ents.selfId; const col = f.color ?? '#ffffff';
    const srcView = f.sourceId ? (mine ? this.selfView : this.views.get(f.sourceId)) : null;
    switch (f.kind) {
      case 'slash': { const rot = srcView ? srcView.rotY : 0; this.fx.slash(f.x, f.y, f.z, rot, f.color ?? '#fff2c8', srcView && srcView.kind === 'monster' ? srcView.height / 1.9 : 1); if (srcView && !mine) srcView.rig.attackT = 0; if (near) sound.play('swing', vol); break; }
      case 'hit': {
        const crit = !!f.text?.endsWith('!'); this.fx.burst(f.x, f.y, f.z, crit ? '#ffd24a' : col, crit ? 22 : 12, crit ? 7 : 5, 0.4, 0.16); if (f.text) this.fx.text(f.x, f.y + 0.9, f.z, f.text, onMe ? '#ff6a5a' : crit ? '#ffd24a' : '#ffffff', crit ? 1.35 : 1);
        const tv = f.targetId ? (onMe ? this.selfView : this.views.get(f.targetId)) : null; if (tv) tv.rig.hitT = 0;
        const dm = f.targetId ? this.dummies.get(f.targetId) : null; if (dm) { dm.wob = Math.min(0.55, dm.wob + (crit ? 0.42 : 0.28)); dm.dir = Math.atan2(dm.x - (srcView?.x ?? this.rx), dm.z - (srcView?.z ?? this.rz)); this.fx.burst(f.x, f.y, f.z, '#d9b88a', 6, 3, 0.5, 0.1); }
        if (mine) { this.freeze = HITSTOP_MS / 1000 * (crit ? 1.8 : 1); this.shake = Math.max(this.shake, crit ? 0.3 : 0.14); sound.play(crit ? 'crit' : 'hit'); }
        else if (onMe) { this.shake = Math.max(this.shake, 0.42); live.hurtAt = performance.now(); sound.play('hurt'); this.fx.burst(f.x, f.y, f.z, '#ff3b30', 10, 4, 0.5, 0.14); } else if (near) sound.play('hit', vol * 0.6);
        break;
      }
      case 'spark': this.fx.burst(f.x, f.y, f.z, f.color ?? '#ffb45a', 14, 5, 0.5, 0.1); if (near) sound.play('craft', vol); break;
      case 'craft': this.fx.burst(f.x, f.y, f.z, f.color ?? '#9fd0ff', 18, 3.5, 0.8, 0.12, 2); this.fx.rise(f.x, f.y - 0.6, f.z, f.color ?? '#9fd0ff', 10, 0.8); if (near) sound.play('craft', vol); break;
      case 'blood': this.fx.burst(f.x, f.y, f.z, '#c22a2a', 16, 4, 0.7, 0.13, 9); break;
      case 'aura': this.fx.rise(f.x, f.y - 0.8, f.z, col, 26, 1.1, 2.2, 1.3); this.fx.ring(f.x, getTerrainHeight(f.x, f.z), f.z, f.radius ?? 3, col, 0.7); break;
      case 'awakening': this.fx.rise(f.x, getTerrainHeight(f.x, f.z), f.z, col, 120, 2.4, 6, 2.4, 0.2); this.fx.burst(f.x, f.y + 0.6, f.z, col, 70, 11, 1.4, 0.2, 1, 0.8); for (const r of [4, 8, 13]) this.fx.ring(f.x, getTerrainHeight(f.x, f.z), f.z, r, col, 0.8 + r * 0.08); this.shake = Math.max(this.shake, d < 40 ? 0.5 : 0); break;
      case 'dodge': for (let i = 0; i < 6; i++) this.fx.puff(f.x, f.y - 0.8, f.z, 0.62, 0.4, 0.5, 0.7); if (near) sound.play('dodge', vol); break;
      case 'heal': this.fx.rise(f.x, f.y - 0.9, f.z, f.color ?? '#8fe0b0', 22, 0.8, 1.8, 1.1); if (near) sound.play('heal', vol); break;
      case 'smoke': for (let i = 0; i < 14; i++) this.fx.puff(f.x + (Math.random() - 0.5) * 3, f.y, f.z + (Math.random() - 0.5) * 3, 0.16, 1.4, 2.2, 4); this.fx.burst(f.x, f.y + 0.5, f.z, '#ff6a1a', 40, 6, 1.2, 0.18, -1); break;
      case 'levelup': this.fx.rise(f.x, f.y - 1, f.z, '#ffe2a0', 50, 1.2, 3.2, 1.6, 0.14); this.fx.ring(f.x, getTerrainHeight(f.x, f.z), f.z, 4, '#ffe2a0', 0.8); if (f.text) this.fx.text(f.x, f.y + 1.6, f.z, f.text, '#ffe2a0', 1.3); break;
      case 'gather': this.fx.burst(f.x, f.y, f.z, f.color ?? '#7fd0a0', 12, 3, 0.7, 0.11, 4); if (near) sound.play('gather', vol); break;
      case 'telegraph': this.fx.ring(f.x, f.y, f.z, f.radius ?? 5, col, 1.25, true); this.fx.ring(f.x, f.y, f.z, f.radius ?? 5, col, 1.25); if (near) sound.play('boss', vol); break;
      case 'coin': this.fx.burst(f.x, f.y, f.z, '#ffd24a', 10, 3, 0.7, 0.1, 7); if (f.text) this.fx.text(f.x, f.y + 0.8, f.z, f.text, '#ffd24a'); break;
      case 'whistle': if (near) sound.play('whistle', vol); this.fx.ring(f.x, getTerrainHeight(f.x, f.z), f.z, 7, '#7ab0ff', 0.7); break;
      case 'skill': this.fx.ring(f.x, getTerrainHeight(f.x, f.z), f.z, Math.max(1.5, f.radius ?? 2.5), col, 0.55); this.fx.burst(f.x, f.y + 0.4, f.z, col, 26, 6, 0.6, 0.15, 2); if (f.text && d < 30) this.fx.text(f.x, f.y + 2.2, f.z, f.text, col, 0.9); if (near) sound.play('cast', vol); if ((f.radius ?? 0) > 5 && d < (f.radius ?? 0) + 6) this.shake = Math.max(this.shake, 0.45); break;
    }
  }

  private updateCamera(dt: number): void {
    this.dist += (this.distTarget - this.dist) * (1 - Math.exp(-dt * 10)); const y = getTerrainHeight(this.rx, this.rz);
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch); const tx = this.rx, ty = y + 1.75, tz = this.rz;
    let cx = tx + Math.sin(this.yaw) * cp * this.dist, cy = ty + sp * this.dist, cz = tz + Math.cos(this.yaw) * cp * this.dist;
    const gy = getTerrainHeight(cx, cz) + 0.5; if (cy < gy) cy = gy;
    if (this.shake > 0.002) { const s = this.shake; cx += (Math.random() - 0.5) * s; cy += (Math.random() - 0.5) * s; cz += (Math.random() - 0.5) * s; this.shake *= Math.exp(-dt * 9); }
    this.camera.position.set(cx, cy, cz); this.camera.lookAt(tx, ty, tz); this.sky.position.copy(this.camera.position);
  }

  private updateEnvironment(dt: number): void {
    const clock = ui().clock; if (!clock) return; const now = serverNow();
    const tod = this.debugTod ?? (((clock.timeOfDay + (now - clock.serverTime) / clock.dayLengthMs) % 1) + 1) % 1;
    const sunA = ((tod - 0.03) / 0.61) * Math.PI; const sunY = Math.sin(sunA); const sunDir = _v.set(Math.cos(sunA), sunY, 0.35).normalize();
    const moonA = ((((tod - 0.64) % 1) + 1) % 1 / 0.39) * Math.PI; const moonDir = _v2.set(-Math.cos(moonA) * 0.9, Math.max(0.12, Math.sin(moonA)), -0.4).normalize();
    this.dayK = smooth(-0.08, 0.22, sunY); const dusk = Math.max(0, 1 - Math.abs(sunY - 0.05) / 0.3) * (sunY > -0.25 ? 1 : 0);
    const ecl = clock.eclipseUntil > now ? 1 : 0; this.eclipse += (ecl - this.eclipse) * (1 - Math.exp(-dt * 0.8)); eclipseLevel.value = this.eclipse; const E = this.eclipse, D = this.dayK * (1 - E * 0.75);
    const u = this.skyMat.uniforms; u.uTime.value = this.t; u.uDay.value = D; u.uDusk.value = dusk * (1 - E); (u.uSunDir.value as THREE.Vector3).copy(sunDir); (u.uMoonDir.value as THREE.Vector3).copy(moonDir); u.uEclipse.value = E;
    u.uPhase.value = ({ new: 0, ascendant: 1, astral_full: 2, waning: 3, eclipse: 2 } as Record<string, number>)[clock.astralPhase] ?? 0;
    const full = clock.astralPhase === 'astral_full' ? 1 : 0;
    // 태양/달 방향광 하나를 공유
    const useSun = D > 0.12; const dir = useSun ? sunDir : moonDir; this.sun.target.position.set(this.rx, 0, this.rz); this.sun.position.set(this.rx + dir.x * 120, Math.max(18, dir.y * 120), this.rz + dir.z * 120);
    _c.set('#7f9cff').lerp(_c2.set('#fff1d6'), D).lerp(_c2.set('#ff9a5a'), dusk * 0.6).lerp(_c2.set('#ff3a4a'), E * 0.85); this.sun.color.copy(_c); this.sun.intensity = 0.7 + full * 0.3 * (1 - D) + D * 2.3 - dusk * 0.5 * D;
    _c.set('#5a6cb0').lerp(_c2.set('#cfe0ff'), D).lerp(_c2.set('#5a1420'), E * 0.8); this.hemi.color.copy(_c); _c.set('#2a2838').lerp(_c2.set('#5a5040'), D); this.hemi.groundColor.copy(_c); this.hemi.intensity = 0.62 + full * 0.14 * (1 - D) + D * 0.62;
    const zone = zoneAt(this.rx, this.rz); const fog = this.scene.fog as THREE.FogExp2;
    _c.set('#0b1024').lerp(_c2.set('#b4c6dc'), D).lerp(_c2.set('#e0946a'), dusk * 0.55).lerp(_c2.set('#3a0a12'), E * 0.85); if (zone === 'mistveil_alley') _c.lerp(_c2.set('#3a4648'), 0.5); if (zone === 'sunken_ruins') _c.lerp(_c2.set('#3a2a5a'), 0.3);
    fog.color.lerp(_c, 1 - Math.exp(-dt * 2)); const dens = (zone === 'mistveil_alley' ? 0.013 : zone === 'sunken_ruins' ? 0.0075 : zone === 'birchwood' ? 0.0068 : 0.0042) * (1 + (1 - D) * 0.35); fog.density += (dens - fog.density) * (1 - Math.exp(-dt * 1.2));
    const wm = (this.water.material as THREE.ShaderMaterial).uniforms; wm.uTime.value = this.t; wm.uDay.value = D; wm.uEclipse.value = E; (wm.uSunDir.value as THREE.Vector3).copy(dir); (wm.uFogColor.value as THREE.Color).copy(fog.color); wm.uFogDensity.value = fog.density;
    windowGlow.set('#1a2230').lerp(_c2.setRGB(2.6, 1.55, 0.6), 1 - D); for (const [id, m] of this.zoneMats) { const w = m.window as THREE.MeshBasicMaterial; if (id !== 'common' && this.burnedZones.has(id as ZoneId)) w.color.set('#0a0a0c'); else w.color.copy(windowGlow); }
    this.gl.toneMappingExposure = 1;
    windUniforms.uWindStrength.value = 0.8 + Math.sin(this.t * 0.23) * 0.35 + E * 0.8;
    // 조명 풀: 가까운 광원 6개에만 PointLight 배정
    const night = 1 - D;
    for (const p of this.pool) { const s = p.src; const want = s ? s.intensity * (s.nightOnly ? smooth(0.25, 0.7, night) : 0.45 + night * 0.55) : 0; p.k += ((s ? 1 : 0) - p.k) * (1 - Math.exp(-dt * 5)); if (s) { p.light.position.set(s.x, s.y, s.z); p.light.color.set(s.color); p.light.distance = s.distance; }
      p.light.intensity = want * p.k * 9 * (1 + (s ? Math.sin(this.t * 11 + s.x) * Math.sin(this.t * 7.3 + s.z) * s.flicker : 0)); }
    const mood = `${zone}|${D < 0.4}|${E > 0.5}`; if (mood !== this.lastMood) { this.lastMood = mood; sound.setMood(zone, D < 0.4, E > 0.5); }
  }

  private slowTick(): void {
    // 광원 재배정
    const night = 1 - this.dayK; const scored = this.sources.map((s) => ({ s, d: Math.hypot(s.x - this.rx, s.z - this.rz) - s.intensity * 2 + (s.nightOnly && night < 0.25 ? 1e6 : 0) })).filter((o) => o.d < 70).sort((a, b) => a.d - b.d).slice(0, 6).map((o) => o.s);
    for (const p of this.pool) if (p.src && !scored.includes(p.src)) { p.src = null; }
    for (const s of scored) if (!this.pool.some((p) => p.src === s)) { const free = this.pool.find((p) => !p.src && p.k < 0.15) ?? this.pool.find((p) => !p.src); if (free) { free.src = s; free.k = 0; } }
    for (const l of this.labels) l.sp.visible = Math.hypot(l.x - this.rx, l.z - this.rz) < 75;
    const n = this.nearest(); const hint = n ? (n.type === 'npc' ? `F · ${n.name}와(과) 대화` : n.type === 'station' ? `F · ${n.name}${n.id === 'station_workbench' ? ' (기념물 제작)' : ''}` : `F · ${n.name}`) : '';
    if (hint !== ui().nearHint) useUi.setState({ nearHint: hint });
  }

  private ambient(dt: number): void {
    this.ambT += dt; if (this.ambT < 0.06) return; const n = this.ambT; this.ambT = 0; const night = 1 - this.dayK; const zone = zoneAt(this.rx, this.rz);
    for (const e of this.emberSrc) if (Math.abs(e.x - this.rx) < 55 && Math.abs(e.z - this.rz) < 55 && Math.random() < 0.5) this.fx.ember(e.x, e.y, e.z);
    for (const s of this.smokeSrc) { const burn = this.burnedZones.has(s.zone); if (Math.abs(s.x - this.rx) < 80 && Math.abs(s.z - this.rz) < 80 && Math.random() < (burn ? 0.5 : 0.16)) this.fx.puff(s.x, s.y, s.z, burn ? 0.1 : 0.42, burn ? 1.6 : 0.8, burn ? 2.4 : 1.2, burn ? 5 : 3.2); if (burn && Math.random() < 0.3) this.fx.ember(s.x, s.y - 1, s.z, '#ff5a1a'); }
    const around = (r: number) => { const a = Math.random() * 6.283, d = 4 + Math.random() * r; return [this.rx + Math.cos(a) * d, this.rz + Math.sin(a) * d] as const; };
    if (zone === 'birchwood' && night > 0.4 && Math.random() < 0.7) { const [x, z] = around(26); this.fx.mote(x, getTerrainHeight(x, z) + 0.6 + Math.random() * 2, z, '#c8f07a', 3.5, 0.08); }
    if (zone === 'sunken_ruins' && Math.random() < 0.6) { const [x, z] = around(28); this.fx.mote(x, getTerrainHeight(x, z) + 0.5 + Math.random() * 4, z, this.eclipse > 0.5 ? '#ff3355' : '#9a7aff', 4, 0.09); }
    if (zone === 'astrolabe_plaza' && Math.hypot(this.rx, this.rz) < 45 && Math.random() < 0.5) { const a = Math.random() * 6.283; this.fx.glow.spawn(Math.cos(a) * 1.2, 4.2, Math.sin(a) * 1.2, Math.cos(a) * 1.7, 2.2, Math.sin(a) * 1.7, 1.1, 0.09, _c.set('#9fd8f0').multiplyScalar(1.6), 7, 0); }
    if (this.eclipse > 0.3 && Math.random() < 0.8) { const [x, z] = around(30); this.fx.glow.spawn(x, getTerrainHeight(x, z) + 9, z, 0.6, -1.4, 0.2, 5, 0.08, _c.set('#ff3355').multiplyScalar(2), 0, 0); }
    if (ui().clock?.astralPhase === 'astral_full' && night > 0.5 && Math.random() < 0.25) { const [x, z] = around(22); this.fx.mote(x, getTerrainHeight(x, z) + 3 + Math.random() * 5, z, '#dfe8ff', 4, 0.06); }
    for (const nd of this.nodes) if (nd.kind === 'herb' && Math.abs(nd.x - this.rx) < 40 && Math.abs(nd.z - this.rz) < 40 && Math.random() < 0.06) this.fx.mote(nd.x, nd.obj.position.y + 0.7, nd.z, '#aaffd8', 1.8, 0.06);
    void n;
  }

  dispose(): void {
    for (const u of this.unsubs) u(); for (const c of this.cleanup) c(); if (instance === this) instance = null; live.ready = false; actionQueue = [];
    this.scene.remove(this.root, this.sky, this.hemi, this.sun, this.sun.target); for (const p of this.pool) this.scene.remove(p.light);
    this.root.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry) m.geometry.dispose(); });
  }
}
