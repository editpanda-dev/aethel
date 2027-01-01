// 기념물 공예: 모티프 × 재질 × 제목 → 인벤토리 조각품 또는 세계에 영구 설치
import { useState } from 'react';
import { ITEMS, MONUMENT_MATERIALS, MONUMENT_MOTIFS } from '@aethel/shared';
import { useUi } from '../net/store';
import { send } from '../net/socket';
import { sound } from '../audio/soundEngine';
import { ItemIcon, Modal, Panel, PHASE_NAMES, closeModal } from './common';

const GLYPH: Record<string, string> = { obelisk: '▲', statue: '♜', astrolabe: '◎', tree: '❦', blade: '†', beast: '♞' };
export default function CraftModal() {
  const modal = useUi((s) => s.modal); const self = useUi((s) => s.self); const clock = useUi((s) => s.clock);
  const [motif, setMotif] = useState('statue'); const [mat, setMat] = useState<string>('wood_birch'); const [title, setTitle] = useState(''); const [place, setPlace] = useState(true);
  if (modal !== 'craft' || !self) return null;
  const count = (id: string) => self.inventory.find((i) => i.itemId === id)?.qty ?? 0; const hasChisel = count('tool_chisel') > 0; const need = place ? 2 : 1;
  const ok = hasChisel && count(mat) >= need && title.trim().length >= 1;
  const full = clock?.astralPhase === 'astral_full';
  return (
    <Modal onClose={closeModal}>
      <Panel title="성좌 각인 — 기념물 공예" onClose={closeModal} className="craft-panel">
        <p className="dim">깎아 세운 것은 서버가 꺼졌다 켜져도 그 자리에 남는다. {full ? <b className="plus">지금은 {PHASE_NAMES.astral_full} — 밤에 깎은 작품은 걸작이 되기 쉽다.</b> : `현재 위상: ${PHASE_NAMES[clock?.astralPhase ?? 'new']}`}</p>
        <h4>모티프</h4>
        <div className="pick-grid">{MONUMENT_MOTIFS.map((m) => <button key={m.id} className={motif === m.id ? 'on' : ''} onClick={() => { setMotif(m.id); sound.play('ui'); }}><i>{GLYPH[m.id]}</i><b>{m.name}</b><span>{m.desc}</span></button>)}</div>
        <h4>재질</h4>
        <div className="pick-row">{MONUMENT_MATERIALS.map((id) => <button key={id} className={mat === id ? 'on' : ''} disabled={count(id) < 1} onClick={() => { setMat(id); sound.play('ui'); }}><ItemIcon id={id} qty={count(id)} /><b>{ITEMS[id].name}</b><span>{'★'.repeat(ITEMS[id].grade ?? 1)} · 보유 {count(id)}</span></button>)}</div>
        <h4>이름</h4>
        <input className="title-input" value={title} maxLength={24} placeholder="이 작품에 붙일 이름" onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.stopPropagation()} onKeyUp={(e) => e.stopPropagation()} />
        <label className="check"><input type="checkbox" checked={place} onChange={(e) => setPlace(e.target.checked)} />지금 선 자리에 세계 기념물로 세운다 (재료 2개) — 끄면 조각품으로 가방에 넣는다 (재료 1개)</label>
        <div className="craft-foot">
          {!hasChisel && <span className="minus">각인 정이 필요하다.</span>}{hasChisel && count(mat) < need && <span className="minus">{ITEMS[mat].name}이(가) {need}개 필요하다.</span>}
          <button className="primary" disabled={!ok} onClick={() => { send('c2s:craft_monument', { motif, materialItemId: mat, title: title.trim(), placeInWorld: place }); sound.play('craft'); closeModal(); setTitle(''); }}>깎아 세운다</button>
        </div>
      </Panel>
    </Modal>
  );
}
