// 채팅 5탭 + 자유 행동 콘솔(/act) + 온보딩 칩 3개 + 판정 결과 카드
import { useEffect, useMemo, useRef, useState } from 'react';
import { STAT_LABELS, type ChatChannel, type StatKey } from '@aethel/shared';
import { useUi } from '../net/store';
import { freeAction, outcomeLabel, send } from '../net/socket';
import { sound } from '../audio/soundEngine';
import { OUTCOME_CLASS } from './common';

type Tab = 'all' | 'talk' | 'rumor' | 'combat' | 'system';
const TABS: Array<{ id: Tab; label: string; show: ChatChannel[] }> = [
  { id: 'all', label: '종합', show: ['zone', 'global', 'rumor', 'system', 'combat'] }, { id: 'talk', label: '대화', show: ['zone', 'global'] }, { id: 'rumor', label: '소문', show: ['rumor'] },
  { id: 'combat', label: '전투', show: ['combat'] }, { id: 'system', label: '시스템', show: ['system'] },
];
const CH_LABEL: Record<ChatChannel, string> = { zone: '구역', global: '전체', rumor: '소문', combat: '전투', system: '세계' };

export default function ChatAndActionConsole() {
  const chat = useUi((s) => s.chat); const chips = useUi((s) => s.chips); const pending = useUi((s) => s.pendingAction); const last = useUi((s) => s.lastAction);
  const focusTick = useUi((s) => s.chatFocusTick); const prefill = useUi((s) => s.chatPrefill); const self = useUi((s) => s.self);
  const [tab, setTab] = useState<Tab>('all'); const [text, setText] = useState(''); const [mode, setMode] = useState<'act' | 'say'>('act'); const [, force] = useState(0);
  const input = useRef<HTMLInputElement>(null); const log = useRef<HTMLDivElement>(null); const history = useRef<string[]>([]); const hIdx = useRef(-1);
  const lines = useMemo(() => { const show = TABS.find((t) => t.id === tab)!.show; return chat.filter((c) => show.includes(c.channel)).slice(-90); }, [chat, tab]);
  useEffect(() => { const el = log.current; if (el) el.scrollTop = el.scrollHeight; }, [lines]);
  useEffect(() => { if (focusTick > 0) { input.current?.focus(); if (prefill) { setMode('act'); setText(''); useUi.setState({ chatPrefill: '' }); } } }, [focusTick]); // eslint-disable-line
  useEffect(() => { if (!last) return; const id = window.setTimeout(() => force((n) => n + 1), 9200); return () => window.clearTimeout(id); }, [last]);
  const submit = () => {
    const t = text.trim(); if (!t) { input.current?.blur(); return; }
    history.current.unshift(t); history.current.length = Math.min(20, history.current.length); hIdx.current = -1;
    if (t.startsWith('/act ') || t.startsWith('/행동 ')) freeAction(t.replace(/^\/\S+\s+/, ''));
    else if (t.startsWith('/g ') || t.startsWith('/전체 ')) send('c2s:chat', { channel: 'global', text: t.replace(/^\/\S+\s+/, '') });
    else if (t.startsWith('/s ') || t.startsWith('/말 ')) send('c2s:chat', { channel: 'zone', text: t.replace(/^\/\S+\s+/, '') });
    else if (mode === 'act') freeAction(t); else send('c2s:chat', { channel: 'zone', text: t });
    setText(''); input.current?.blur();
  };
  const showCard = last && Date.now() - last.at < 9000;
  return (
    <div className="console" onPointerDown={(e) => e.stopPropagation()}>
      {showCard && last && (
        <div className={`action-card oc-${OUTCOME_CLASS[last.outcome] ?? 'mid'}`} key={last.requestId}>
          <div className="ac-head"><b>{outcomeLabel(last.outcome)}</b>{last.goldDelta !== 0 && <span className={last.goldDelta > 0 ? 'plus' : 'minus'}>{last.goldDelta > 0 ? '+' : ''}{last.goldDelta} CR</span>}
            {Object.entries(last.statDeltas).filter(([, v]) => v).map(([k, v]) => <span key={k} className={v > 0 ? 'plus' : 'minus'}>{STAT_LABELS[k as StatKey] ?? k} {v > 0 ? '+' : ''}{v}</span>)}</div>
          <p>{last.narrative}</p>{last.rumor && <p className="ac-rumor">소문: “{last.rumor}”</p>}
        </div>
      )}
      {pending && <div className="pending"><span className="spin" />성좌가 인과를 저울질하는 중… <em>“{pending.text}”</em></div>}
      <div className="chat-tabs">{TABS.map((t) => <button key={t.id} className={tab === t.id ? 'on' : ''} onClick={() => { setTab(t.id); sound.play('ui'); }}>{t.label}</button>)}</div>
      <div className="chat-log" ref={log}>
        {lines.map((c) => (<div key={c.id} className={`chat-line ch-${c.channel}`}><span className="ch">[{CH_LABEL[c.channel]}]</span>{c.sender && <b className={c.sender === self?.name ? 'me' : ''}>{c.sender}</b>}<span>{c.text}</span></div>))}
        {lines.length === 0 && <div className="chat-line dim">아직 조용하다.</div>}
      </div>
      {chips.length > 0 && !pending && (
        <div className="chips">{chips.slice(0, 3).map((c, i) => (<button key={i} className="chip" title={c.text} onClick={() => { freeAction(c.text, c.targetId); (document.activeElement as HTMLElement | null)?.blur(); }}><i>{i + 1}</i>{c.label}</button>))}</div>
      )}
      <div className={`chat-input mode-${mode}`}>
        <button className="mode" onClick={() => { setMode(mode === 'act' ? 'say' : 'act'); sound.play('ui'); input.current?.focus(); }} title="행동 ↔ 말하기 전환">{mode === 'act' ? '행동' : '말하기'}</button>
        <input ref={input} value={text} maxLength={200} spellCheck={false} placeholder={mode === 'act' ? '무엇이든 시도하라 — 예) 분수에 동전을 던지고 소원을 빈다' : '구역 채팅 (/g 전체)'} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { e.stopPropagation(); if (e.nativeEvent.isComposing) return; if (e.key === 'Enter') submit(); else if (e.key === 'Escape') { setText(''); input.current?.blur(); } else if (e.key === 'ArrowUp' && history.current.length) { hIdx.current = Math.min(history.current.length - 1, hIdx.current + 1); setText(history.current[hIdx.current]); } else if (e.key === 'Tab') { e.preventDefault(); setMode(mode === 'act' ? 'say' : 'act'); } }}
          onKeyUp={(e) => e.stopPropagation()} />
        <button className="send" onClick={submit} disabled={!!pending && mode === 'act'}>{mode === 'act' ? '시도' : '전송'}</button>
      </div>
    </div>
  );
}
