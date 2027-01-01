// NPC 대화·거래·선물·의뢰 모달 (L2 대화는 서버의 Zone FIFO 큐를 거쳐 돌아온다)
import { useEffect, useRef, useState } from 'react';
import { CURRENCY, ITEMS, factionColor, itemName } from '@aethel/shared';
import { ents, useUi } from '../net/store';
import { send, talk } from '../net/socket';
import { sound } from '../audio/soundEngine';
import { Bar, ItemIcon, Panel, useLive } from './common';

const QUICK = ['요즘 무슨 소문이 도나요?', '일거리가 있습니까?', '당신은 어떤 사람입니까?', '물건을 보여 주세요.'];
export default function NpcModal() {
  const dialog = useUi((s) => s.dialog); const self = useUi((s) => s.self); const [text, setText] = useState(''); const [tab, setTab] = useState<'talk' | 'shop' | 'gift'>('talk');
  const log = useRef<HTMLDivElement>(null); const input = useRef<HTMLInputElement>(null);
  useLive(() => (dialog ? `${dialog.npcId}|${ents.npcs.get(dialog.npcId)?.latest.emotion}|${ents.npcs.get(dialog.npcId)?.latest.alive}` : ''), 300);
  const npc = dialog ? ents.npcs.get(dialog.npcId)?.latest : undefined;
  useEffect(() => { const el = log.current; if (el) el.scrollTop = el.scrollHeight; }, [dialog?.log.length, dialog?.waiting]);
  useEffect(() => { setTab('talk'); setText(''); window.setTimeout(() => input.current?.focus(), 60); }, [dialog?.npcId]);
  if (!dialog || !self) return null;
  const close = () => useUi.setState({ dialog: null }); const say = (m: string) => { talk(m); setText(''); };
  const sellable = self.inventory.filter((i) => ITEMS[i.itemId] && i.qty > 0);
  const trade = (mode: 'buy' | 'sell' | 'gift', itemId: string) => { send('c2s:npc_trade', { npcId: dialog.npcId, mode, itemId, qty: 1 }); sound.play('coin'); };
  return (
    <div className="npc-modal" onPointerDown={(e) => e.stopPropagation()}>
      <Panel onClose={close} title={<><span className="dot" style={{ background: factionColor(npc?.factionId) }} />{npc?.name ?? '…'}<em>{npc?.role}</em></>}>
        <div className="npc-meters"><label>신뢰</label><Bar kind="trust" value={dialog.trust + 100} max={200} label={String(dialog.trust)} thin /><label>공포</label><Bar kind="fear" value={dialog.fear} max={100} label={String(dialog.fear)} thin /><span className="emotion">{npc?.emotion}</span></div>
        <div className="tabs"><button className={tab === 'talk' ? 'on' : ''} onClick={() => setTab('talk')}>대화</button><button className={tab === 'shop' ? 'on' : ''} onClick={() => setTab('shop')} disabled={!dialog.shopItems.length}>거래 {dialog.shopItems.length ? `(${dialog.shopItems.length})` : ''}</button><button className={tab === 'gift' ? 'on' : ''} onClick={() => setTab('gift')}>판매 · 선물</button></div>
        {tab === 'talk' && (<>
          <div className="dialog-log" ref={log}>
            {dialog.log.map((l, i) => <div key={i} className={`dl dl-${l.who}`}>{l.who === 'npc' && <b>{npc?.name}</b>}{l.who === 'me' && <b>{self.name}</b>}<span>{l.text}</span></div>)}
            {dialog.waiting && <div className="dl dl-npc typing"><b>{npc?.name}</b><span><i /><i /><i /></span></div>}
          </div>
          {dialog.offeredQuest && dialog.offeredQuest.status === 'open' && (
            <div className="quest-offer"><div><b>의뢰 · {dialog.offeredQuest.title}</b><span>{dialog.offeredQuest.description}</span><em>{dialog.offeredQuest.objective.targetName} ×{dialog.offeredQuest.objective.count} → {dialog.offeredQuest.rewardGold} {CURRENCY}{dialog.offeredQuest.rewardItemId ? ` · ${itemName(dialog.offeredQuest.rewardItemId)}` : ''}</em></div>
              <button onClick={() => { send('c2s:quest_accept', { questId: dialog.offeredQuest!.id }); sound.play('success'); useUi.setState({ dialog: { ...dialog, offeredQuest: undefined } }); }}>수락</button></div>
          )}
          <div className="quick">{QUICK.map((q) => <button key={q} disabled={dialog.waiting} onClick={() => say(q)}>{q}</button>)}</div>
          <div className="chat-input mode-say"><input ref={input} value={text} maxLength={200} placeholder="하고 싶은 말을 자유롭게 — 협박도, 흥정도, 고백도" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.nativeEvent.isComposing) return; if (e.key === 'Enter') say(text); if (e.key === 'Escape') close(); }} onKeyUp={(e) => e.stopPropagation()} /><button className="send" disabled={dialog.waiting || !text.trim()} onClick={() => say(text)}>말하기</button></div>
        </>)}
        {tab === 'shop' && (<div className="shop-list">
          {dialog.shopItems.map((it) => (<div key={it.itemId} className={`shop-row${it.forbidden ? ' forbidden' : ''}`}><ItemIcon id={it.itemId} /><div><b>{it.name}{it.forbidden && <em>금제품</em>}</b><span>{it.desc}</span></div><span className="stock">재고 {it.stock}</span>
            <button disabled={it.stock <= 0 || self.gold < it.price} onClick={() => trade('buy', it.itemId)}>{it.price} {CURRENCY}</button></div>))}
          <div className="shop-foot">보유 ◈ {self.gold.toLocaleString()} {CURRENCY} · 가격은 신뢰·구역 물가·NPC의 판단에 따라 변한다</div>
        </div>)}
        {tab === 'gift' && (<div className="shop-list">
          {sellable.length === 0 && <div className="dim">가진 것이 없다.</div>}
          {sellable.map((i) => { const sp = dialog.shopItems.find((s) => s.itemId === i.itemId)?.sellPrice ?? Math.max(1, Math.floor((ITEMS[i.itemId].basePrice || 1) * 0.5)); return (<div key={i.itemId} className="shop-row"><ItemIcon id={i.itemId} qty={i.qty} /><div><b>{ITEMS[i.itemId].name}</b><span>{ITEMS[i.itemId].desc}</span></div>
            <button onClick={() => trade('sell', i.itemId)}>판매 ~{sp}</button><button className="ghost" onClick={() => trade('gift', i.itemId)}>선물</button></div>); })}
          <div className="shop-row"><ItemIcon id="gold" /><div><b>골드 건네기</b><span>빚을 갚아 주거나, 환심을 사거나.</span></div>{[10, 50, 100].map((n) => <button key={n} className="ghost" disabled={self.gold < n} onClick={() => send('c2s:npc_trade', { npcId: dialog.npcId, mode: 'gift', itemId: 'gold', qty: n })}>{n}</button>)}</div>
        </div>)}
      </Panel>
    </div>
  );
}
