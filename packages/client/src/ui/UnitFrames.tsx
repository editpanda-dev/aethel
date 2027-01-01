// 플레이어·대상 유닛 프레임 + 성좌 시계
import { CURRENCY } from '@aethel/shared';
import { describeTarget, ents, serverNow, useUi } from '../net/store';
import { Bar, PHASE_NAMES, SEGMENT_NAMES, fmtTime, useLive } from './common';

export function PlayerFrame() {
  const self = useUi((s) => s.self);
  const v = useLive(() => { const p = ents.selfSnap; return p ? `${Math.round(p.hp)}|${p.maxHp}|${Math.round(p.mp)}|${p.maxMp}|${Math.round(p.stamina)}|${p.maxStamina}|${p.bounty}|${p.jailedUntil}|${p.gold}` : ''; }, 100);
  const now = useLive(() => Math.floor(serverNow() / 1000), 500);
  if (!self || !v) return null; const [hp, mhp, mp, mmp, st, mst, bounty, jailedUntil, gold] = v.split('|').map(Number);
  const jailLeft = jailedUntil - now * 1000;
  return (
    <div className="unit-frame player-frame">
      <div className={`portrait${self.classId !== 'wanderer' ? ' awakened' : ''}`}><span>{self.name.slice(0, 1)}</span><b>{self.level}</b></div>
      <div className="unit-main">
        <div className="unit-name">{self.name}<em>{self.title || self.className}</em></div>
        <Bar kind="hp" value={hp} max={mhp} label={`${hp} / ${mhp}`} />
        <Bar kind="mp" value={mp} max={mmp} label={`${mp} / ${mmp}`} />
        <Bar kind="st" value={st} max={mst} thin />
        <div className="unit-meta"><span className="gold">◈ {gold.toLocaleString()} {CURRENCY}</span>{bounty > 0 && <span className="bounty">현상금 {bounty}</span>}{jailLeft > 0 && <span className="jail">수감 {fmtTime(jailLeft)}</span>}
          {self.buffs.filter((b) => b.until > now * 1000).map((b) => <span key={b.id} className="buff" title={b.desc}>{b.name} {fmtTime(b.until - now * 1000)}</span>)}</div>
      </div>
    </div>
  );
}
export function TargetFrame() {
  const targetId = useUi((s) => s.targetId);
  const t = useLive(() => { const d = describeTarget(useUi.getState().targetId); return d ? `${d.name}|${d.sub}|${Math.round(d.hp)}|${d.maxHp}|${d.kind}` : ''; }, 120);
  const rel = useUi((s) => (targetId ? s.self?.relationships[targetId] : undefined));
  if (!t) return null; const [name, sub, hp, mhp, kind] = t.split('|');
  return (
    <div className={`unit-frame target-frame kind-${kind}`}>
      <div className="unit-main">
        <div className="unit-name">{name}<em>{sub}</em></div>
        {kind !== 'dummy' && <Bar kind={kind === 'monster' ? 'enemy' : 'hp'} value={Number(hp)} max={Number(mhp)} label={`${hp} / ${mhp}`} />}
        {kind === 'npc' && <div className="unit-meta"><span>신뢰 {rel?.trust ?? 10}</span><span>공포 {rel?.fear ?? 0}</span><span className="hint">F 대화 · /act 로 무엇이든</span></div>}
        {kind === 'dummy' && <div className="unit-meta"><span className="hint">1 또는 좌클릭으로 타격</span></div>}
      </div>
    </div>
  );
}
export function AstralClock() {
  const clock = useUi((s) => s.clock);
  const tod = useLive(() => { const c = useUi.getState().clock; if (!c) return 0; return Math.round(((((c.timeOfDay + (serverNow() - c.serverTime) / c.dayLengthMs) % 1) + 1) % 1) * 720) / 720; }, 1000);
  const now = useLive(() => Math.floor(serverNow() / 1000), 1000);
  if (!clock) return null;
  const seg = tod < 1 / 12 ? 'dawn' : tod < 7 / 12 ? 'day' : tod < 8 / 12 ? 'dusk' : 'night'; const eclipse = clock.eclipseUntil > now * 1000;
  const phase = eclipse ? 'eclipse' : clock.astralPhase === 'eclipse' ? 'astral_full' : clock.astralPhase;
  const hour = (tod * 24 + 5) % 24; const hh = Math.floor(hour), mm = Math.floor((hour - hh) * 60);
  return (
    <div className={`astral-clock phase-${phase} seg-${seg}`} title="성좌 시계탑: 현실 12분 = 하루, 4일 주기로 달의 위상이 바뀐다">
      <div className="dial"><div className="dial-hand" style={{ transform: `rotate(${tod * 360}deg)` }} /><div className={`moon moon-${phase}`} /></div>
      <div className="clock-text"><b>{PHASE_NAMES[phase]}</b><span>주기 {(clock.day % 4) + 1}/4일 · {SEGMENT_NAMES[seg]} {String(hh).padStart(2, '0')}:{String(mm).padStart(2, '0')}</span>{eclipse && <em>성식 {fmtTime(clock.eclipseUntil - now * 1000)}</em>}</div>
    </div>
  );
}
