// 미니맵(상시) + 월드맵(M): 공유 지형 데이터로 직접 그린다
import { useEffect, useRef } from 'react';
import { PIERS, ROADS, WORLD_HALF, WORLD_STRUCTURES, ZONE_BY_ID, ZONE_DEFS, factionColor, riverShoreX, zoneAt } from '@aethel/shared';
import { ents, useUi } from '../net/store';
import { live } from '../scene/Game';
import { Modal, Panel, closeModal, useLive } from './common';

function drawBase(ctx: CanvasRenderingContext2D, scale: number, burned: Set<string>, detailed: boolean): void {
  ctx.lineJoin = 'round';
  for (const z of ZONE_DEFS) { ctx.beginPath(); ctx.arc(z.x * scale, z.z * scale, z.radius * scale, 0, 7); ctx.fillStyle = burned.has(z.id) ? 'rgba(90,40,30,0.5)' : `${factionColor(z.faction)}33`; ctx.fill(); if (detailed) { ctx.strokeStyle = `${factionColor(z.faction)}aa`; ctx.lineWidth = 1.2; ctx.setLineDash([4, 4]); ctx.stroke(); ctx.setLineDash([]); } }
  ctx.beginPath(); ctx.moveTo(riverShoreX(-WORLD_HALF) * scale, -WORLD_HALF * scale); for (let z = -WORLD_HALF; z <= WORLD_HALF; z += 10) ctx.lineTo((riverShoreX(z) + 4) * scale, z * scale); ctx.lineTo(WORLD_HALF * scale, WORLD_HALF * scale); ctx.lineTo(WORLD_HALF * scale, -WORLD_HALF * scale); ctx.closePath(); ctx.fillStyle = 'rgba(40,110,150,0.75)'; ctx.fill();
  ctx.strokeStyle = 'rgba(190,160,110,0.7)'; for (const r of ROADS) { ctx.lineWidth = Math.max(1, r.width * scale * 0.6); ctx.beginPath(); r.points.forEach(([x, z], i) => (i ? ctx.lineTo(x * scale, z * scale) : ctx.moveTo(x * scale, z * scale))); ctx.stroke(); }
  ctx.fillStyle = 'rgba(170,140,100,0.9)'; for (const p of PIERS) ctx.fillRect(p.x1 * scale, p.z1 * scale, (p.x2 - p.x1) * scale, (p.z2 - p.z1) * scale);
  for (const s of WORLD_STRUCTURES) { if (s.type === 'fence' || s.type === 'jail') continue; ctx.fillStyle = s.type === 'wall' || s.type === 'gate' ? 'rgba(200,196,186,0.95)' : burned.has(s.zoneId) ? 'rgba(60,50,48,0.95)' : s.type === 'clock_tower' ? '#e8c66a' : 'rgba(120,104,90,0.95)'; if (s.type === 'gate') ctx.fillStyle = '#e8c66a'; ctx.fillRect((s.x - s.w / 2) * scale, (s.z - s.d / 2) * scale, Math.max(1, s.w * scale), Math.max(1, s.d * scale)); }
}
function drawEntities(ctx: CanvasRenderingContext2D, scale: number, big: boolean): void {
  const dot = (x: number, z: number, c: string, r: number) => { ctx.beginPath(); ctx.arc(x * scale, z * scale, r, 0, 7); ctx.fillStyle = c; ctx.fill(); };
  for (const m of ents.monsters.values()) if (m.latest.hp > 0) dot(m.latest.x, m.latest.z, m.latest.isBoss ? '#ff2a4a' : '#e0483a', m.latest.isBoss ? 4.5 : 2.2);
  for (const n of ents.npcs.values()) if (n.latest.alive) { dot(n.latest.x, n.latest.z, n.latest.hasQuestForPlayer ? '#ffd24a' : '#f4e7c3', n.latest.hasQuestForPlayer ? 3.6 : 2.6); if (big) { ctx.fillStyle = '#f4e7c3'; ctx.font = '11px sans-serif'; ctx.fillText(n.latest.name, n.latest.x * scale + 5, n.latest.z * scale + 4); } }
  for (const p of ents.players.values()) dot(p.latest.x, p.latest.z, p.latest.bounty > 0 ? '#ff8a7a' : '#7ad8ff', 3);
  for (const m of useUi.getState().monuments) { ctx.fillStyle = m.masterpiece ? '#ffe2a0' : '#9fd0ff'; ctx.save(); ctx.translate(m.x * scale, m.z * scale); ctx.rotate(Math.PI / 4); ctx.fillRect(-2.5, -2.5, 5, 5); ctx.restore(); }
  // 나(방향 화살표)
  ctx.save(); ctx.translate(live.x * scale, live.z * scale); ctx.rotate(-live.rotY + Math.PI); ctx.beginPath(); ctx.moveTo(0, -7); ctx.lineTo(5, 6); ctx.lineTo(0, 3); ctx.lineTo(-5, 6); ctx.closePath(); ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#1a1420'; ctx.lineWidth = 1.5; ctx.fill(); ctx.stroke(); ctx.restore();
}

export function Minimap() {
  const ref = useRef<HTMLCanvasElement>(null); const zones = useUi((s) => s.zones);
  const zoneId = useLive(() => zoneAt(live.x, live.z), 400); const zone = zones.find((z) => z.id === zoneId);
  useEffect(() => {
    const cv = ref.current; if (!cv) return; const ctx = cv.getContext('2d')!; const S = 176, dpr = Math.min(2, window.devicePixelRatio || 1); cv.width = cv.height = S * dpr;
    const id = window.setInterval(() => {
      const burned = new Set(useUi.getState().zones.filter((z) => z.flags.burned).map((z) => z.id as string)); const scale = 0.95;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, S, S); ctx.save(); ctx.beginPath(); ctx.arc(S / 2, S / 2, S / 2 - 2, 0, 7); ctx.clip(); ctx.fillStyle = '#1c2a22'; ctx.fillRect(0, 0, S, S);
      ctx.translate(S / 2 - live.x * scale, S / 2 - live.z * scale); drawBase(ctx, scale, burned, false); drawEntities(ctx, scale, false); ctx.restore();
      // 카메라 시야 방향
      ctx.save(); ctx.translate(S / 2, S / 2); ctx.rotate(-live.camYaw); ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 60, -Math.PI / 2 - 0.5, -Math.PI / 2 + 0.5); ctx.closePath(); ctx.fill(); ctx.restore();
    }, 100);
    return () => window.clearInterval(id);
  }, []);
  return (
    <div className="minimap" onClick={() => useUi.setState({ modal: 'map' })} title="M: 월드맵">
      <canvas ref={ref} style={{ width: 176, height: 176 }} /><div className="compass">N</div>
      <div className="zone-chip"><b>{ZONE_BY_ID[zoneId].name}</b>{zone && <span>치안 {Math.round(zone.security)} · 번영 {Math.round(zone.prosperity)}{zone.flags.burned ? ' · 전소' : ''}</span>}</div>
    </div>
  );
}

export function WorldMap() {
  const ref = useRef<HTMLCanvasElement>(null); const zones = useUi((s) => s.zones); const factions = useUi((s) => s.factions); const monuments = useUi((s) => s.monuments);
  useEffect(() => {
    const cv = ref.current; if (!cv) return; const ctx = cv.getContext('2d')!; const S = 600, dpr = Math.min(2, window.devicePixelRatio || 1); cv.width = cv.height = S * dpr; const scale = S / (WORLD_HALF * 2);
    const draw = () => { const burned = new Set(useUi.getState().zones.filter((z) => z.flags.burned).map((z) => z.id as string)); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = '#18241e'; ctx.fillRect(0, 0, S, S); ctx.save(); ctx.translate(S / 2, S / 2); drawBase(ctx, scale, burned, true); drawEntities(ctx, scale, true);
      ctx.textAlign = 'center'; for (const z of ZONE_DEFS) { ctx.font = '600 14px sans-serif'; ctx.fillStyle = '#fff'; ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.lineWidth = 3; ctx.strokeText(z.name, z.x * scale, (z.z - z.radius * 0.55) * scale); ctx.fillText(z.name, z.x * scale, (z.z - z.radius * 0.55) * scale); } ctx.restore(); };
    draw(); const id = window.setInterval(draw, 250); return () => window.clearInterval(id);
  }, []);
  return (
    <Modal onClose={closeModal}>
      <Panel title="발드헤임 변경령 · 월드맵" onClose={closeModal} wide className="map-panel">
        <div className="map-grid">
          <canvas ref={ref} style={{ width: 600, height: 600 }} />
          <div className="map-side">
            <h4>구역</h4>
            {zones.map((z) => (<div key={z.id} className="zone-row"><span className="dot" style={{ background: factionColor(z.controllingFactionId) }} /><div><b>{z.name}{z.flags.burned ? ' 🔥' : ''}</b><span>치안 {Math.round(z.security)} · 번영 {Math.round(z.prosperity)} · 물가 ×{z.priceIndex.toFixed(2)}</span></div></div>))}
            <h4>세력</h4>
            {factions.map((f) => (<div key={f.id} className="zone-row"><span className="dot" style={{ background: f.color }} /><div><b>{f.name}</b><span>영향력 {Math.round(f.influence)} · 금고 {Math.round(f.treasury).toLocaleString()} CR</span></div></div>))}
            <h4>기념물 {monuments.length}</h4>
            <div className="mono-list">{monuments.slice(-8).reverse().map((m) => <div key={m.id}>「{m.title}」 <span>{m.ownerName}{m.masterpiece ? ' · 걸작' : ''}</span></div>)}{monuments.length === 0 && <span className="dim">아직 아무도 세계에 흔적을 남기지 않았다.</span>}</div>
          </div>
        </div>
      </Panel>
    </Modal>
  );
}
