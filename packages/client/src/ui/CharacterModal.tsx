// 캐릭터(C) · 가방(I) · 직업/기술(K) · 연대기/의뢰(J) · 메뉴(ESC)
import { CURRENCY, EMERGENT_MIN_SCORE, EMERGENT_MIN_TAGS, ITEMS, LEDGER_LABELS, STAT_LABELS, classPowerSummary, type StatKey } from '@aethel/shared';
import { useUi, type ModalId } from '../net/store';
import { logout, send } from '../net/socket';
import { sound } from '../audio/soundEngine';
import { ItemIcon, Modal, Panel, closeModal } from './common';

const TABS: Array<{ id: Exclude<ModalId, null | 'craft' | 'map'>; label: string; key: string }> = [{ id: 'character', label: '캐릭터', key: 'C' }, { id: 'inventory', label: '가방', key: 'I' }, { id: 'skills', label: '직업', key: 'K' }, { id: 'journal', label: '연대기', key: 'J' }, { id: 'menu', label: '메뉴', key: 'ESC' }];
const PROF: Record<string, string> = { combat: '전투', craft: '공예', gather: '채집', trade: '교역', stealth: '은밀', lore: '지식' };

export default function CharacterModal() {
  const modal = useUi((s) => s.modal); const self = useUi((s) => s.self); const classes = useUi((s) => s.classes); const quests = useUi((s) => s.quests); const chronicle = useUi((s) => s.chronicle); const rumors = useUi((s) => s.rumors); const muted = useUi((s) => s.muted);
  if (!self || !modal || modal === 'craft' || modal === 'map') return null;
  const cls = classes.find((c) => c.id === self.classId); const tagCount = Object.keys(self.tags).length;
  const topTags = Object.entries(self.tags).sort((a, b) => b[1] - a[1]).slice(0, 12); const ledger = Object.entries(self.ledger).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  return (
    <Modal onClose={closeModal}>
      <Panel wide onClose={closeModal} title={<div className="tabs head-tabs">{TABS.map((t) => <button key={t.id} className={modal === t.id ? 'on' : ''} onClick={() => { useUi.setState({ modal: t.id }); sound.play('ui'); }}>{t.label}<kbd>{t.key}</kbd></button>)}</div>}>
        {modal === 'character' && (<div className="char-grid">
          <div>
            <h3>{self.name} <em>Lv.{self.level} · {self.title || self.className}</em></h3>
            <div className="stat-grid">{(Object.keys(STAT_LABELS) as StatKey[]).map((k) => (<div key={k} className="stat"><span>{STAT_LABELS[k]}</span><b>{self.stats[k]}{self.statBonuses[k] ? <i>+{self.statBonuses[k]}</i> : null}</b></div>))}</div>
            <h4>숙련</h4><div className="prof">{Object.entries(self.proficiency).map(([k, v]) => <div key={k}><span>{PROF[k] ?? k}</span><div className="mini"><i style={{ width: `${Math.min(100, v)}%` }} /></div><b>{Math.floor(v)}</b></div>)}</div>
            <h4>주민과의 관계</h4><div className="rel-list">{Object.entries(self.relationships).sort((a, b) => Math.abs(b[1].trust) - Math.abs(a[1].trust)).slice(0, 8).map(([id, r]) => <div key={id}><span>{id.replace('npc_', '')}</span><b className={r.trust >= 30 ? 'plus' : r.trust < 0 ? 'minus' : ''}>신뢰 {r.trust}</b><em>공포 {r.fear}</em></div>)}{Object.keys(self.relationships).length === 0 && <span className="dim">아직 아무와도 얽히지 않았다.</span>}</div>
          </div>
          <div>
            <h4>행동 원장 — 세계는 당신이 한 일을 센다</h4>
            <div className="ledger">{ledger.map(([k, v]) => <div key={k}><span>{LEDGER_LABELS[k] ?? k}</span><b>{v}</b></div>)}{ledger.length === 0 && <span className="dim">아직 백지다.</span>}</div>
            <h4>행동 성향 태그 <em>{tagCount} / {EMERGENT_MIN_TAGS}종 · 활동 {Math.floor(self.activityScore)} / {EMERGENT_MIN_SCORE}</em></h4>
            <div className="tags">{topTags.map(([k, v]) => <span key={k} style={{ opacity: 0.5 + Math.min(0.5, v / 40) }}>{k}<i>{v}</i></span>)}</div>
            {self.classId === 'wanderer' && <p className="dim note">정해진 12개의 길 중 어느 것에도 들지 않은 채 충분히 넓고 깊게 살아가면, 세계가 당신만을 위한 직업을 새로 벼려 낸다.</p>}
          </div>
        </div>)}
        {modal === 'inventory' && (<div>
          <div className="inv-head">◈ {self.gold.toLocaleString()} {CURRENCY}<span>{self.inventory.length}종 보유</span></div>
          <div className="inv-grid">{self.inventory.map((i) => { const it = ITEMS[i.itemId]; if (!it) return null; return (<div key={i.itemId} className={`inv-cell${it.forbidden ? ' forbidden' : ''}`}><ItemIcon id={i.itemId} qty={i.qty} /><div><b>{it.name}</b><span>{it.desc}</span></div>
            {it.kind === 'consumable' && <button onClick={() => { send('c2s:use_item', { itemId: i.itemId }); sound.play('heal'); }}>사용</button>}</div>); })}{self.inventory.length === 0 && <span className="dim">가방이 비었다.</span>}</div>
        </div>)}
        {modal === 'skills' && (<div className="class-view">
          <div className="my-class" style={{ ['--aura' as string]: cls?.auraColor ?? '#c9b27a' }}>
            <h3>{self.className}{cls?.isEmergent && <em>창발 직업 · 세계에 단 하나</em>}</h3><p>{cls?.lore ?? '아직 이름 없는 방랑자. 무엇이 될지는 당신이 한 일이 정한다.'}</p>
            {self.passiveName && <div className="passive"><b>패시브 · {self.passiveName}</b><span>{self.passiveDesc}</span></div>}
            <div className="skill-list">{self.skills.map((s, i) => <div key={s.id} className="skill" style={{ ['--c' as string]: s.color }}><kbd>{i + 2}</kbd><div><b>{s.name}</b><span>{s.desc}</span><em>배율 ×{s.damageMultiplier.toFixed(2)} · 재사용 {s.cooldownSec}초 · MP {s.mpCost}</em></div></div>)}</div>
            {cls && cls.id !== 'wanderer' && (() => { const p = classPowerSummary(cls); return <div className="budget">파워 버짓 — 스탯 합 {p.statSum}/12 · 최대 배율 {p.maxDm.toFixed(2)}/2.40 · 최소 재사용 {p.minCd}s · DPS {p.maxDps.toFixed(1)}/18</div>; })()}
          </div>
          <h4>세계의 히든 직업 <em>정원이 차면 영원히 닫힌다</em></h4>
          <div className="class-list">{classes.filter((c) => c.id !== 'wanderer').map((c) => { const full = c.holders.length >= c.maxHolders; const mine = c.id === self.classId; return (
            <div key={c.id} className={`class-row${full ? ' full' : ''}${mine ? ' mine' : ''}`} style={{ ['--aura' as string]: c.auraColor }}><i />
              <div><b>{c.holders.length || mine || c.isEmergent ? c.name : '？？？'}{c.isEmergent && <em>창발</em>}</b><span>{c.hint}</span>{c.holders.length > 0 && <span className="holders">각성자: {c.holders.join(', ')}</span>}</div>
              <span className="seats">{c.holders.length} / {c.maxHolders}{full ? ' 마감' : ''}</span></div>); })}</div>
        </div>)}
        {modal === 'journal' && (<div className="char-grid">
          <div><h4>의뢰</h4>{quests.length === 0 && <span className="dim">받은 의뢰가 없다.</span>}{quests.map((q) => <div key={q.id} className={`jq st-${q.status}`}><b>{q.title}</b><em>{q.giverName} · {q.status === 'active' ? `${q.progress}/${q.objective.count}` : q.status === 'completed' ? '완료' : q.status}</em><span>{q.description}</span></div>)}
            <h4>떠도는 소문</h4><div className="rumor-list">{rumors.slice(-10).reverse().map((r) => <div key={r.id}>“{r.text}”<em>— {r.sourceName}</em></div>)}{rumors.length === 0 && <span className="dim">아직 조용하다.</span>}</div></div>
          <div><h4>세계 연대기 — 지워지지 않는 기록</h4><div className="chron-full">{chronicle.slice().reverse().map((e) => <div key={e.id} className={`imp-${Math.min(3, e.importance)}`}><time>{new Date(e.timestamp).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}</time>{e.text}</div>)}{chronicle.length === 0 && <span className="dim">첫 줄은 당신이 쓴다.</span>}</div></div>
        </div>)}
        {modal === 'menu' && (<div className="menu">
          <div className="keys">
            <div><kbd>W A S D</kbd>이동</div><div><kbd>Shift</kbd>질주</div><div><kbd>Space</kbd>회피</div><div><kbd>좌클릭</kbd>대상 선택 · 공격</div><div><kbd>드래그</kbd>시점 회전</div><div><kbd>휠</kbd>줌</div>
            <div><kbd>Tab</kbd>가까운 대상</div><div><kbd>F</kbd>대화 · 채집 · 작업대</div><div><kbd>1~8</kbd>핫바</div><div><kbd>Enter</kbd>채팅 · 행동</div><div><kbd>/</kbd>자유 행동</div><div><kbd>C I K J M</kbd>정보 창</div>
          </div>
          <div className="menu-btns">
            <button onClick={() => { const m = !muted; sound.setMuted(m); useUi.setState({ muted: m }); }}>소리 {muted ? '켜기' : '끄기'}</button>
            <button onClick={closeModal}>게임으로 돌아가기</button>
            <button className="danger" onClick={() => logout()}>접속 종료 (진행은 저장된다)</button>
          </div>
          <p className="dim note">AETHEL — The Unwritten Realm. 모든 진행은 서버의 SQLite에 기록되며, 같은 이름으로 다시 들어오면 그대로 이어진다.</p>
        </div>)}
      </Panel>
    </Modal>
  );
}
