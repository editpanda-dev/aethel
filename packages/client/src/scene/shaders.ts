// 5종 커스텀 GLSL 셰이더: AstralSky · StylizedWater · AstralAura · CombatTrail · WindSway
import * as THREE from 'three';

// ── 1. AstralSkyShader: 낮밤 그라디언트 + 별 + 위상이 변하는 달 + 성식 + 성좌 고리 ──
export function createAstralSkyMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      uTime: { value: 0 }, uDay: { value: 1 }, uDusk: { value: 0 }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uMoonDir: { value: new THREE.Vector3(0, -1, 0) },
      uPhase: { value: 0 }, uEclipse: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() { vDir = normalize(position); vec4 p = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * p; gl_Position.z = gl_Position.w; }`,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying vec3 vDir;
      uniform float uTime, uDay, uDusk, uPhase, uEclipse;
      uniform vec3 uSunDir, uMoonDir;
      float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float noise(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z); }
      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, -0.2, 1.0);
        // 낮·황혼·밤 3단 그라디언트
        vec3 dayTop = vec3(0.16, 0.42, 0.86), dayHor = vec3(0.70, 0.84, 0.97);
        vec3 duskTop = vec3(0.20, 0.16, 0.42), duskHor = vec3(1.0, 0.52, 0.28);
        vec3 nightTop = vec3(0.012, 0.016, 0.055), nightHor = vec3(0.05, 0.07, 0.16);
        float g = pow(1.0 - max(h, 0.0), 2.6);
        vec3 day = mix(dayTop, dayHor, g), dusk = mix(duskTop, duskHor, g), night = mix(nightTop, nightHor, g);
        vec3 col = mix(night, day, uDay);
        col = mix(col, dusk, uDusk);
        // 성식: 하늘 전체가 핏빛으로
        col = mix(col, vec3(0.20, 0.015, 0.03) + vec3(0.35, 0.03, 0.05) * g, uEclipse * 0.85);
        float nightK = (1.0 - uDay) * (1.0 - uDusk * 0.6);
        // 별
        vec3 sp = d * 220.0; float s = hash(floor(sp));
        float tw = 0.6 + 0.4 * sin(uTime * 2.0 + s * 60.0);
        float star = smoothstep(0.9965, 1.0, s) * tw * smoothstep(0.0, 0.25, d.y);
        col += vec3(0.85, 0.9, 1.0) * star * nightK * 1.6;
        // 성좌의 강(은하수) + 천구를 도는 성좌 고리
        float band = exp(-pow((d.y * 0.8 - d.x * 0.45 - 0.25) * 3.2, 2.0));
        col += vec3(0.30, 0.34, 0.62) * band * noise(d * 9.0 + uTime * 0.01) * nightK * 0.55;
        vec3 axis = normalize(vec3(0.35, 0.9, 0.25));
        float lat = dot(d, axis);
        for (int i = 0; i < 3; i++) {
          float r = 0.25 + float(i) * 0.24;
          float ring = exp(-pow((lat - r) * 140.0, 2.0));
          float ang = atan(dot(d, cross(axis, vec3(0,0,1))), dot(d, cross(axis, cross(axis, vec3(0,0,1))))) + uTime * (0.02 + 0.012 * float(i));
          float dash = 0.55 + 0.45 * sin(ang * (24.0 + 12.0 * float(i)));
          col += mix(vec3(0.55, 0.72, 1.0), vec3(1.0, 0.25, 0.3), uEclipse) * ring * dash * (nightK * 0.5 + uEclipse * 0.5) * 0.45;
        }
        // 태양
        float sd = max(dot(d, normalize(uSunDir)), 0.0);
        col += vec3(1.0, 0.86, 0.6) * (pow(sd, 900.0) * 6.0 + pow(sd, 12.0) * 0.28) * max(uDay, uDusk) * (1.0 - uEclipse);
        // 달: 위상(0 삭 → 2 만월 → 3 하현), 성식 때는 붉은 고리
        vec3 m = normalize(uMoonDir);
        float md = dot(d, m);
        float disc = smoothstep(0.9984, 0.9989, md);
        vec3 right = normalize(cross(m, vec3(0.0, 1.0, 0.0))), up = cross(right, m);
        vec2 q = vec2(dot(d, right), dot(d, up)) / 0.057;
        float lit = uPhase < 0.5 ? 0.06 : (uPhase < 1.5 ? smoothstep(-0.15, 0.25, q.x + 0.1) : (uPhase < 2.5 ? 1.0 : smoothstep(-0.15, 0.25, -q.x + 0.1)));
        float crater = 0.85 + 0.15 * noise(vec3(q * 4.0, 1.0));
        vec3 moonCol = mix(vec3(0.92, 0.95, 1.0), vec3(1.0, 0.98, 0.86), step(1.5, uPhase) * step(uPhase, 2.5)) * crater;
        float full = step(1.5, uPhase) * step(uPhase, 2.5);
        vec3 moon = moonCol * lit * (1.0 + full * 0.8);
        moon = mix(moon, vec3(0.02, 0.0, 0.0), uEclipse);
        col = mix(col, moon, disc * max(nightK, 0.25 + uEclipse));
        float halo = pow(max(md, 0.0), 260.0) * (0.25 + full * 0.5);
        col += vec3(0.6, 0.7, 1.0) * halo * nightK * (1.0 - uEclipse);
        float corona = smoothstep(0.9989, 0.9984, md) * pow(max(md, 0.0), 1400.0);
        col += vec3(1.6, 0.16, 0.12) * (corona * 5.0 + pow(max(md, 0.0), 60.0) * 0.5) * uEclipse;
        // 지평선 아래는 안개색으로 가라앉힌다
        col = mix(col, col * 0.55, smoothstep(0.0, -0.2, d.y));
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}

// ── 2. StylizedWaterShader: 버텍스 파도 + 프레넬 + 거품 + 달빛 반짝임 ──
export function createWaterMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false,
    uniforms: {
      uTime: { value: 0 }, uDay: { value: 1 }, uEclipse: { value: 0 }, uSunDir: { value: new THREE.Vector3(0.3, 0.8, 0.2) },
      uShallow: { value: new THREE.Color('#3aa7b8') }, uDeep: { value: new THREE.Color('#0d2f55') }, uFogColor: { value: new THREE.Color('#aab8c8') }, uFogDensity: { value: 0.004 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime; varying vec3 vWorld; varying float vWave;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        float a = sin(w.x * 0.22 + uTime * 1.1) * 0.12 + sin(w.z * 0.31 - uTime * 0.8) * 0.10 + sin((w.x + w.z) * 0.6 + uTime * 1.9) * 0.04;
        w.y += a; vWave = a; vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uTime, uDay, uEclipse, uFogDensity; uniform vec3 uSunDir, uShallow, uDeep, uFogColor;
      varying vec3 vWorld; varying float vWave;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1,0)), f.x), mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y); }
      void main() {
        vec3 V = normalize(cameraPosition - vWorld);
        vec2 uv = vWorld.xz;
        float n1 = noise(uv * 0.35 + uTime * vec2(0.12, 0.07)), n2 = noise(uv * 0.9 - uTime * vec2(0.09, 0.15));
        vec3 N = normalize(vec3((n1 - 0.5) * 0.55 + (n2 - 0.5) * 0.3, 1.0, (n2 - 0.5) * 0.55 + (n1 - 0.5) * 0.3));
        float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);
        float shore = smoothstep(152.0, 176.0, vWorld.x);
        vec3 base = mix(uShallow, uDeep, shore);
        vec3 sky = mix(vec3(0.05, 0.07, 0.16), vec3(0.62, 0.78, 0.95), uDay);
        sky = mix(sky, vec3(0.45, 0.05, 0.07), uEclipse);
        vec3 col = mix(base * (0.35 + 0.65 * uDay), sky, fres * 0.75);
        vec3 H = normalize(normalize(uSunDir) + V);
        float spec = pow(max(dot(N, H), 0.0), 180.0);
        col += mix(vec3(0.7, 0.8, 1.0), vec3(1.0, 0.92, 0.75), uDay) * spec * 1.6;
        float foam = smoothstep(0.62, 0.78, n1 * n2 * 2.2 + vWave * 1.6) + (1.0 - shore) * smoothstep(0.5, 0.9, noise(uv * 1.6 + uTime * 0.25)) * 0.5;
        col = mix(col, vec3(0.92, 0.97, 1.0) * (0.4 + 0.6 * uDay), clamp(foam, 0.0, 1.0) * 0.55);
        float dist = length(cameraPosition - vWorld);
        float fog = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
        col = mix(col, uFogColor, fog);
        gl_FragColor = vec4(col, mix(0.78, 0.94, shore));
      }`,
  });
}

// ── 3. AstralAuraShader: 각성자·걸작 기념물·제단을 감싸는 상승 룬 기둥 ──
export function createAuraMaterial(color: THREE.ColorRepresentation = '#9fd0ff'): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false,
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(color) }, uIntensity: { value: 1 } },
    vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      precision highp float; varying vec2 vUv; uniform float uTime, uIntensity; uniform vec3 uColor;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
      void main() {
        float y = vUv.y; float x = vUv.x * 14.0;
        float rise = fract(y * 1.5 - uTime * 0.45);
        float streak = smoothstep(0.92, 1.0, sin(x * 3.14159 + floor(y * 3.0 - uTime * 0.9) * 1.7) * 0.5 + 0.5);
        vec2 cell = vec2(floor(x), floor(y * 9.0 - uTime * 2.2));
        float rune = step(0.82, hash(cell)) * smoothstep(0.1, 0.5, fract(x)) * smoothstep(0.9, 0.5, fract(x));
        float fade = pow(1.0 - y, 1.8) * smoothstep(0.0, 0.06, y);
        float a = (0.16 + streak * 0.5 + rune * 0.85 + rise * 0.12) * fade * uIntensity;
        gl_FragColor = vec4(uColor * (1.2 + rune * 1.5), a);
      }`,
  });
}

// ── 4. CombatTrailShader: 무기 궤적 호(arc). uProgress 0→1 동안 쓸고 지나가며 사라진다 ──
export function createTrailMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false,
    uniforms: { uProgress: { value: 0 }, uColor: { value: new THREE.Color('#fff2c8') } },
    vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      precision highp float; varying vec2 vUv; uniform float uProgress; uniform vec3 uColor;
      void main() {
        float head = uProgress * 1.35;
        float along = vUv.x;
        float tail = smoothstep(head - 0.55, head, along) * step(along, head);
        float edge = pow(vUv.y, 2.5) + smoothstep(0.0, 0.15, vUv.y) * 0.15;
        float a = tail * edge * (1.0 - smoothstep(0.7, 1.0, uProgress));
        gl_FragColor = vec4(uColor * (1.0 + vUv.y * 2.0), a);
      }`,
  });
}

// ── 5. WindSwayShader: 잎·풀·깃발을 흔드는 버텍스 변형. 표준 PBR 재질에 주입되어 조명·그림자·안개를 그대로 받는다 ──
export const windUniforms = { uWindTime: { value: 0 }, uWindStrength: { value: 1 } };
export function applyWindSway<T extends THREE.Material>(material: T, mode: 'foliage' | 'grass' | 'flag', amount = 1): T {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniforms.uWindTime; shader.uniforms.uWindStrength = windUniforms.uWindStrength;
    const body = mode === 'flag'
      ? `float wv = uv.x; float ph = uWindTime * 4.2 - wv * 5.5 + wp.x * 0.3 + wp.z * 0.2;
         transformed.z += sin(ph) * 0.22 * wv * uWindStrength * ${amount.toFixed(2)}; transformed.y += cos(ph * 0.8) * 0.06 * wv * uWindStrength; transformed.x -= wv * wv * 0.08 * uWindStrength;`
      : mode === 'grass'
        ? `float k = uv.y * uv.y; float ph = uWindTime * 2.4 + wp.x * 0.35 + wp.z * 0.27;
           transformed.x += (sin(ph) * 0.16 + sin(ph * 2.7) * 0.05) * k * uWindStrength * ${amount.toFixed(2)}; transformed.z += cos(ph * 0.83) * 0.1 * k * uWindStrength * ${amount.toFixed(2)};`
        : `float k = smoothstep(0.0, 1.0, transformed.y * 0.5 + 0.5); float ph = uWindTime * 1.5 + wp.x * 0.21 + wp.z * 0.17;
           transformed.x += (sin(ph) * 0.14 + sin(ph * 3.1 + transformed.y * 2.0) * 0.04) * k * uWindStrength * ${amount.toFixed(2)}; transformed.z += cos(ph * 0.77) * 0.1 * k * uWindStrength * ${amount.toFixed(2)};`;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWindTime;\nuniform float uWindStrength;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec4 wp = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        #else
          vec4 wp = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        #endif
        ${body}`);
  };
  material.customProgramCacheKey = () => `wind_${mode}_${amount}`;
  return material;
}
