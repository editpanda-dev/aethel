// 1~8 액션 핫바 + 경험치 바 + 상호작용 힌트
import { ITEMS, WANDERER_SKILLS } from '@aethel/shared';
import { serverNow, useUi } from '../net/store';
import { gameApi, live } from '../scene/Game';
import { sound } from '../audio/soundEngine';
import { Bar, useLive } from './common';

export default function ActionHotbar() {
  const self = useUi((s) => s.self); const hint = useUi((s) => s.nearHint); const modal = useUi((s) => s.modal);
  useLive(() => Math.floor(performance.now() / 100), 100);
  if (!self) return null; const now = serverNow(), pnow = performance.now();
  const skills = self.skills.length ? self.skills : WANDERER_SKILLS; const potions = self.inventory.filter((i) => ITEMS[i.itemId]?.kind === 'consumable').reduce((a, b) => a + b.qty, 0);
  const cdS = (key: string, total: number) => Math.max(0, Math.min(1, ((self.cooldowns[key] ?? 0) - now) / (total * 1000)));
  const cdL = (key: string, total: number) => Math.max(0, Math.min(1, ((live.cd[key] ?? 0) - pnow) / total));
  const slots: Array<{ k: string; name: string; glyph: string; cd: number; run: () => void; sub?: string; color?: string; on?: boolean; desc: string }> = [
    { k: '1', name: '공격', glyph: '⚔', cd: cdL('attack', 480), run: () => gameApi.act('attack'), desc: '기본 공격 (좌클릭)' },
    { k: '2', name: skills[0]?.name ?? '-', glyph: '✦', cd: cdS('skill1', skills[0]?.cooldownSec ?? 1), run: () => gameApi.act('skill1'), sub: skills[0] ? `MP ${skills[0].mpCost}` : '', color: skills[0]?.color, desc: skills[0]?.desc ?? '' },
    { k: '3', name: skills[1]?.name ?? '-', glyph: '❂', cd: cdS('skill2', skills[1]?.cooldownSec ?? 1), run: () => gameApi.act('skill2'), sub: skills[1] ? `MP ${skills[1].mpCost}` : '', color: skills[1]?.color, desc: skills[1]?.desc ?? '' },
    { k: '4', name: '회피', glyph: '➶', cd: cdL('dodge', 900), run: () => gameApi.act('dodge'), sub: 'Space', desc: '구르기 (기력 22)' },
    { k: '5', name: '도구', glyph: '⚒', cd: cdL('tool', 1200), run: () => gameApi.act('tool'), sub: 'F', desc: '채집 · 단조 · 연금 · 작업대' },
    { k: '6', name: '물약', glyph: '✚', cd: cdS('potion', 6), run: () => gameApi.act('potion'), sub: `×${potions}`, color: '#8fe0b0', desc: '회복 아이템 사용' },
    { k: '7', name: '공예', glyph: '◈', cd: 0, run: () => useUi.setState({ modal: modal === 'craft' ? null : 'craft', dialog: null }), on: modal === 'craft', color: '#9fd0ff', desc: '기념물 조각' },
    { k: '8', name: '자유 행동', glyph: '✎', cd: 0, run: () => useUi.setState((s) => ({ chatFocusTick: s.chatFocusTick + 1, chatPrefill: '/act ' })), color: '#ffe2a0', desc: '무엇이든 시도한다 (/)' },
  ];
  return (
    <div className="hotbar-wrap" onPointerDown={(e) => e.stopPropagation()}>
      {hint && <div className="near-hint" onClick={() => gameApi.interact()}>{hint}</div>}
      <div className="hotbar">
        {slots.map((s) => (
          <button key={s.k} className={`slot${s.cd > 0 ? ' cooling' : ''}${s.on ? ' on' : ''}`} title={`${s.name} — ${s.desc}`} style={{ ['--c' as string]: s.color ?? '#e8d9a8' }} onClick={(e) => { sound.unlock(); s.run(); (e.currentTarget as HTMLElement).blur(); }}>
            <span className="glyph">{s.glyph}</span><span className="key">{s.k}</span><span className="slot-name">{s.name}</span>{s.sub && <span className="slot-sub">{s.sub}</span>}
            {s.cd > 0 && <span className="cd" style={{ height: `${s.cd * 100}%` }} />}
          </button>
        ))}
      </div>
      <Bar kind="xp" value={self.xp} max={self.xpNext} label={`Lv.${self.level} · ${self.xp} / ${self.xpNext}`} thin />
    </div>
  );
}
