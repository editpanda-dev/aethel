// R3F 캔버스: Game(명령형 월드 컨트롤러)을 구동하고 후처리(Bloom · Vignette · ACES 톤매핑)를 건다
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Bloom, EffectComposer, ToneMapping, Vignette, N8AO } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import { Game, live } from './Game';
import { loadKit } from './kit';

function GameRoot() {
  const { scene, camera, gl, advance } = useThree(); const ref = useRef<Game | null>(null);
  useEffect(() => { const g = new Game(scene, camera as THREE.PerspectiveCamera, gl, gl.domElement); ref.current = g;
    // 디버그 훅: 콘솔에서 __aethelBench(120) → 프레임당 CPU+GPU ms, 드로콜, 삼각형 수
    // __aethelFrameCost(n): 실제 렌더 루프(후처리 포함)를 n번 동기 실행하고 매 프레임 GPU 완료까지 기다린 비용(ms)
    (window as unknown as Record<string, unknown>).__aethelFrameCost = (n = 200) => {
      const c = gl.getContext(); const px = new Uint8Array(4); const ts: number[] = []; let calls = 0, tris = 0; const auto = gl.info.autoReset; gl.info.autoReset = false;
      for (let i = 0; i < n + 20; i++) { gl.info.reset(); const t0 = performance.now(); advance(t0); c.bindFramebuffer(c.FRAMEBUFFER, null); c.readPixels(0, 0, 1, 1, c.RGBA, c.UNSIGNED_BYTE, px); if (i >= 20) ts.push(performance.now() - t0); calls = gl.info.render.calls; tris = gl.info.render.triangles; }
      gl.info.autoReset = auto; ts.sort((x, y) => x - y); const avg = ts.reduce((x, y) => x + y, 0) / ts.length;
      return { avgMs: +avg.toFixed(2), p95Ms: +ts[Math.floor(ts.length * 0.95)].toFixed(2), maxMs: +ts[ts.length - 1].toFixed(2), fpsCeiling: Math.round(1000 / avg), calls, triangles: tris, pixels: [c.drawingBufferWidth, c.drawingBufferHeight] };
    };
    (window as unknown as Record<string, unknown>).__aethelBench = (n = 120) => { const t0 = performance.now(); for (let i = 0; i < n; i++) { g.update(1 / 60); gl.render(scene, camera); } gl.getContext().finish(); return { msPerFrame: +((performance.now() - t0) / n).toFixed(2), calls: gl.info.render.calls, triangles: gl.info.render.triangles, lights: scene.children.filter((c) => (c as THREE.PointLight).isPointLight).length, textures: gl.info.memory.textures, geometries: gl.info.memory.geometries }; }; return () => { g.dispose(); ref.current = null; }; }, [scene, camera, gl]);
  const dbgCam = useRef<number[] | null>(null);
  useEffect(() => { // __aethelView(px,py,pz, tx,ty,tz, tod): 카메라와 시간대를 고정(확인용). 인자 없이 부르면 해제
    (window as unknown as Record<string, unknown>).__aethelLive = live;
    (window as unknown as Record<string, unknown>).__aethelView = (...a: number[]) => { dbgCam.current = a.length >= 6 ? a : null; if (ref.current) ref.current.debugTod = a.length >= 7 ? a[6] : undefined; };
  }, []);
  useFrame((_, dt) => { ref.current?.update(dt); const c = dbgCam.current; if (c) { camera.position.set(c[0], c[1], c[2]); camera.lookAt(c[3], c[4], c[5]); } }, -1);
  return null;
}
export function PostFX() {
  return (
    <EffectComposer multisampling={0} enableNormalPass={false}>
      <N8AO halfRes aoRadius={1.6} distanceFalloff={1.2} intensity={2.4} quality="medium" color="#0a0c18" />
      <Bloom mipmapBlur intensity={0.85} luminanceThreshold={1.0} luminanceSmoothing={0.25} radius={0.72} />
      <Vignette eskil={false} offset={0.22} darkness={0.62} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
    </EffectComposer>
  );
}
export default function WorldScene() {
  const [ready, setReady] = useState(false);
  useEffect(() => { let on = true; void loadKit().finally(() => { if (on) setReady(true); }); return () => { on = false; }; }, []);
  if (!ready) return <div className="loading">세계를 짓는 중…</div>;
  return (
    <Canvas className="world-canvas" shadows={{ type: THREE.PCFShadowMap }} dpr={[1, 1.6]} camera={{ fov: 55, near: 0.3, far: 1900, position: [0, 8, 24] }}
      gl={{ antialias: true, powerPreference: 'high-performance', toneMapping: THREE.NoToneMapping }} onCreated={({ gl }) => { gl.outputColorSpace = THREE.SRGBColorSpace; gl.setClearColor('#0b0d1a'); }}>
      <GameRoot />
      <PostFX />
    </Canvas>
  );
}
