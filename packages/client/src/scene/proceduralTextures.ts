// 8종 절차적 PBR 텍스처(Canvas → albedo + normal). 외부 이미지 파일 0개.
import * as THREE from 'three';

export type TexName = 'cobblestone' | 'timberPlaster' | 'darkBrick' | 'grassDirt' | 'carvedWood' | 'astralMarble' | 'runedObsidian' | 'roofTile';
export interface PbrSet { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture }

function rng(seed: number) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const S = 256;
type Painter = (c: CanvasRenderingContext2D, h: CanvasRenderingContext2D, r: () => number) => void;
const gray = (v: number) => { const g = Math.max(0, Math.min(255, Math.round(v * 255))); return `rgb(${g},${g},${g})`; };
function speckle(c: CanvasRenderingContext2D, r: () => number, n: number, colors: string[], maxR = 1.6, alpha = 0.5) {
  for (let i = 0; i < n; i++) { c.globalAlpha = alpha * r(); c.fillStyle = colors[Math.floor(r() * colors.length)]; c.beginPath(); c.arc(r() * S, r() * S, 0.4 + r() * maxR, 0, 7); c.fill(); }
  c.globalAlpha = 1;
}

const PAINTERS: Record<TexName, Painter> = {
  cobblestone(c, h, r) {
    c.fillStyle = '#3d3a36'; c.fillRect(0, 0, S, S); h.fillStyle = gray(0.15); h.fillRect(0, 0, S, S);
    const rows = 6, rh = S / rows;
    for (let y = 0; y < rows; y++) { let x = y % 2 ? -22 : 0; while (x < S) {
      const w = 34 + r() * 26, v = 0.42 + r() * 0.22; const tint = r();
      const col = `rgb(${Math.round(255 * v * (1 + tint * 0.06))},${Math.round(255 * v * 0.97)},${Math.round(255 * v * (0.9 + tint * 0.05))})`;
      for (const [ctx, style] of [[c, col], [h, gray(0.6 + r() * 0.35)]] as Array<[CanvasRenderingContext2D, string]>) {
        ctx.fillStyle = style; ctx.beginPath(); ctx.roundRect(x + 2, y * rh + 2, w - 4, rh - 4, 9);
        ctx.fill(); if (x + w > S) { ctx.beginPath(); ctx.roundRect(x + 2 - S, y * rh + 2, w - 4, rh - 4, 9); ctx.fill(); }
      }
      x += w;
    } }
    speckle(c, r, 900, ['#2a2825', '#6f6a60', '#55604a'], 1.4, 0.45); speckle(h, r, 500, [gray(0.4), gray(0.8)], 1.2, 0.3);
  },
  timberPlaster(c, h, r) {
    c.fillStyle = '#d9cdb0'; c.fillRect(0, 0, S, S); h.fillStyle = gray(0.5); h.fillRect(0, 0, S, S);
    speckle(c, r, 1400, ['#c9bb98', '#e6dcc2', '#b7a987'], 2.2, 0.4); speckle(h, r, 900, [gray(0.42), gray(0.58)], 2, 0.5);
    const beam = (x: number, y: number, w: number, hh: number) => { c.fillStyle = '#4a3423'; c.fillRect(x, y, w, hh); h.fillStyle = gray(0.85); h.fillRect(x, y, w, hh);
      c.strokeStyle = 'rgba(20,12,6,0.5)'; for (let i = 0; i < 5; i++) { c.beginPath(); if (w > hh) { const yy = y + r() * hh; c.moveTo(x, yy); c.lineTo(x + w, yy + (r() - 0.5) * 3); } else { const xx = x + r() * w; c.moveTo(xx, y); c.lineTo(xx + (r() - 0.5) * 3, y + hh); } c.stroke(); } };
    beam(0, 0, S, 14); beam(0, S / 2 - 7, S, 14); beam(0, 0, 14, S); beam(S / 2 - 7, 0, 14, S);
    c.save(); c.translate(S * 0.75, S * 0.25); c.rotate(Math.PI / 4); c.fillStyle = '#4a3423'; c.fillRect(-90, -6, 180, 12); c.restore();
    h.save(); h.translate(S * 0.75, S * 0.25); h.rotate(Math.PI / 4); h.fillStyle = gray(0.85); h.fillRect(-90, -6, 180, 12); h.restore();
  },
  darkBrick(c, h, r) {
    c.fillStyle = '#16131a'; c.fillRect(0, 0, S, S); h.fillStyle = gray(0.1); h.fillRect(0, 0, S, S);
    const bh = 16, bw = 42;
    for (let y = 0; y * bh < S; y++) for (let x = -1; x * bw < S; x++) {
      const ox = x * bw + (y % 2 ? bw / 2 : 0); const v = 0.16 + r() * 0.14;
      c.fillStyle = `rgb(${Math.round(255 * v * 1.15)},${Math.round(255 * v * 0.85)},${Math.round(255 * v * 0.95)})`; c.fillRect(ox + 1.5, y * bh + 1.5, bw - 3, bh - 3);
      h.fillStyle = gray(0.55 + r() * 0.35); h.fillRect(ox + 1.5, y * bh + 1.5, bw - 3, bh - 3);
    }
    speckle(c, r, 700, ['#0c0a10', '#3a2a36', '#2c3a34'], 2.4, 0.5); speckle(h, r, 400, [gray(0.3)], 1.6, 0.4);
  },
  grassDirt(c, h, r) {
    c.fillStyle = '#4c6b35'; c.fillRect(0, 0, S, S); h.fillStyle = gray(0.5); h.fillRect(0, 0, S, S);
    for (let i = 0; i < 26; i++) { const x = r() * S, y = r() * S, rad = 14 + r() * 30; const g = c.createRadialGradient(x, y, 0, x, y, rad); g.addColorStop(0, r() < 0.4 ? 'rgba(110,92,62,0.55)' : 'rgba(72,104,48,0.6)'); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; c.fillRect(x - rad, y - rad, rad * 2, rad * 2); }
    for (let i = 0; i < 2600; i++) { const x = r() * S, y = r() * S, l = 2 + r() * 5; c.strokeStyle = ['#5f8a3c', '#3c5a2a', '#7ea24b', '#567a36'][Math.floor(r() * 4)]; c.globalAlpha = 0.6; c.beginPath(); c.moveTo(x, y); c.lineTo(x + (r() - 0.5) * 2, y - l); c.stroke();
      h.strokeStyle = gray(0.4 + r() * 0.5); h.beginPath(); h.moveTo(x, y); h.lineTo(x, y - l); h.stroke(); }
    c.globalAlpha = 1;
  },
  carvedWood(c, h, r) {
    c.fillStyle = '#6b4a2e'; c.fillRect(0, 0, S, S); h.fillStyle = gray(0.5); h.fillRect(0, 0, S, S);
    for (let p = 0; p < 4; p++) { const x0 = p * 64; c.fillStyle = `rgba(${40 + r() * 30},${24 + r() * 16},${10 + r() * 10},0.35)`; c.fillRect(x0, 0, 64, S);
      for (let i = 0; i < 26; i++) { const x = x0 + r() * 64; c.strokeStyle = `rgba(30,18,8,${0.15 + r() * 0.3})`; c.beginPath(); c.moveTo(x, 0); c.bezierCurveTo(x + (r() - 0.5) * 8, 80, x + (r() - 0.5) * 8, 170, x, S); c.stroke(); h.strokeStyle = gray(0.3 + r() * 0.2); h.beginPath(); h.moveTo(x, 0); h.lineTo(x, S); h.stroke(); }
      c.fillStyle = '#2a1a0c'; c.fillRect(x0, 0, 2.5, S); h.fillStyle = gray(0.05); h.fillRect(x0, 0, 3, S); }
    for (let i = 0; i < 5; i++) { const x = r() * S, y = r() * S; c.strokeStyle = 'rgba(25,14,6,0.6)'; for (let k = 1; k < 4; k++) { c.beginPath(); c.ellipse(x, y, k * 2.2, k * 3.4, 0, 0, 7); c.stroke(); } }
  },
  astralMarble(c, h, r) {
    c.fillStyle = '#e4e6f0'; c.fillRect(0, 0, S, S); h.fillStyle = gray(0.6); h.fillRect(0, 0, S, S);
    for (let i = 0; i < 16; i++) { let x = r() * S, y = r() * S; c.strokeStyle = ['rgba(120,130,170,0.5)', 'rgba(170,150,200,0.4)', 'rgba(200,180,120,0.35)'][i % 3]; c.lineWidth = 0.6 + r() * 1.6; c.beginPath(); c.moveTo(x, y);
      for (let k = 0; k < 9; k++) { x += (r() - 0.3) * 46; y += (r() - 0.5) * 40; c.lineTo(x, y); } c.stroke(); }
    c.lineWidth = 1; speckle(c, r, 500, ['#ffffff', '#c9cde0', '#f4ecd8'], 1.6, 0.5); speckle(h, r, 300, [gray(0.5), gray(0.7)], 1.4, 0.3);
    h.strokeStyle = gray(0.2); h.lineWidth = 2; h.strokeRect(0, 0, S, S); h.beginPath(); h.moveTo(S / 2, 0); h.lineTo(S / 2, S); h.moveTo(0, S / 2); h.lineTo(S, S / 2); h.stroke();
    c.strokeStyle = 'rgba(90,95,120,0.5)'; c.strokeRect(0, 0, S, S); c.beginPath(); c.moveTo(S / 2, 0); c.lineTo(S / 2, S); c.moveTo(0, S / 2); c.lineTo(S, S / 2); c.stroke();
  },
  runedObsidian(c, h, r) {
    c.fillStyle = '#120d1e'; c.fillRect(0, 0, S, S); h.fillStyle = gray(0.5); h.fillRect(0, 0, S, S);
    for (let i = 0; i < 40; i++) { c.fillStyle = `rgba(${50 + r() * 50},${30 + r() * 30},${90 + r() * 70},${0.08 + r() * 0.14})`; c.beginPath(); const x = r() * S, y = r() * S; c.moveTo(x, y); c.lineTo(x + (r() - 0.5) * 90, y + (r() - 0.5) * 90); c.lineTo(x + (r() - 0.5) * 90, y + (r() - 0.5) * 90); c.fill(); }
    c.strokeStyle = '#8d6bff'; c.lineWidth = 2; c.shadowColor = '#a58bff'; c.shadowBlur = 6; h.strokeStyle = gray(0.1); h.lineWidth = 3;
    for (let gy = 0; gy < 4; gy++) for (let gx = 0; gx < 4; gx++) { if (r() < 0.35) continue; const cx = gx * 64 + 32, cy = gy * 64 + 32;
      for (const ctx of [c, h]) { ctx.beginPath(); let px = cx + (r() - 0.5) * 30, py = cy - 20; ctx.moveTo(px, py); for (let k = 0; k < 4; k++) { px = cx + (Math.round(r() * 2) - 1) * 14; py += 10; ctx.lineTo(px, py); } ctx.stroke(); } }
    c.shadowBlur = 0; c.lineWidth = 1;
  },
  roofTile(c, h, r) {
    c.fillStyle = '#5a2f26'; c.fillRect(0, 0, S, S); h.fillStyle = gray(0.2); h.fillRect(0, 0, S, S);
    const th = 32, tw = 32;
    for (let y = 0; y * th < S + th; y++) for (let x = -1; x * tw < S; x++) {
      const ox = x * tw + (y % 2 ? tw / 2 : 0), oy = y * th; const v = 0.75 + r() * 0.4;
      c.fillStyle = `rgb(${Math.round(118 * v)},${Math.round(58 * v)},${Math.round(46 * v)})`; c.beginPath(); c.moveTo(ox + 1, oy - th); c.lineTo(ox + tw - 1, oy - th); c.lineTo(ox + tw - 1, oy - 8); c.quadraticCurveTo(ox + tw / 2, oy + 6, ox + 1, oy - 8); c.fill();
      const g = h.createLinearGradient(0, oy - th, 0, oy); g.addColorStop(0, gray(0.35)); g.addColorStop(1, gray(0.95)); h.fillStyle = g; h.beginPath(); h.moveTo(ox + 1, oy - th); h.lineTo(ox + tw - 1, oy - th); h.lineTo(ox + tw - 1, oy - 8); h.quadraticCurveTo(ox + tw / 2, oy + 6, ox + 1, oy - 8); h.fill();
    }
    speckle(c, r, 500, ['#3a1c16', '#8a5a48', '#4d5a3a'], 1.8, 0.4);
  },
};

/** 높이맵 → 탄젠트 공간 노멀맵 (Sobel) */
function heightToNormal(hc: HTMLCanvasElement, strength: number): HTMLCanvasElement {
  const src = hc.getContext('2d')!.getImageData(0, 0, S, S).data;
  const out = document.createElement('canvas'); out.width = out.height = S; const ctx = out.getContext('2d')!; const img = ctx.createImageData(S, S);
  const at = (x: number, y: number) => src[(((y + S) % S) * S + ((x + S) % S)) * 4] / 255;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = (at(x + 1, y) - at(x - 1, y)) * strength, dy = (at(x, y + 1) - at(x, y - 1)) * strength;
    const l = Math.hypot(dx, dy, 1), i = (y * S + x) * 4;
    img.data[i] = (-dx / l * 0.5 + 0.5) * 255; img.data[i + 1] = (dy / l * 0.5 + 0.5) * 255; img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0); return out;
}

const cache = new Map<TexName, PbrSet>();
export function getTexture(name: TexName): PbrSet {
  let set = cache.get(name); if (set) return set;
  const c = document.createElement('canvas'), h = document.createElement('canvas'); c.width = c.height = h.width = h.height = S;
  PAINTERS[name](c.getContext('2d')!, h.getContext('2d')!, rng(name.length * 7919 + name.charCodeAt(0) * 31));
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = new THREE.CanvasTexture(heightToNormal(h, name === 'astralMarble' ? 1.2 : 3.2));
  for (const t of [map, normalMap]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; }
  set = { map, normalMap }; cache.set(name, set); return set;
}
export const TEXTURE_NAMES: TexName[] = ['cobblestone', 'timberPlaster', 'darkBrick', 'grassDirt', 'carvedWood', 'astralMarble', 'runedObsidian', 'roofTile'];
