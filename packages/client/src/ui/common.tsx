// HUD 공용 훅·조각
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ITEMS, factionColor } from '@aethel/shared';
import { useUi } from '../net/store';
import { sound } from '../audio/soundEngine';

/** 스토어 밖의 실시간 값(스냅샷 버퍼 등)을 주기적으로 읽어 온다 */
export function useLive<T>(read: () => T, ms = 100, eq: (a: T, b: T) => boolean = Object.is): T {
  const [v, setV] = useState(read); const fn = useRef({ read, eq }); fn.current = { read, eq };
  useEffect(() => {
    const step = () => { const n = fn.current.read(); setV((p) => (fn.current.eq(p, n) ? p : n)); };
    step(); const id = window.setInterval(step, ms); return () => window.clearInterval(id);
  }, [ms]);
  return v;
}
export function Bar({ value, max, kind, label, thin }: { value: number; max: number; kind: 'hp' | 'mp' | 'st' | 'xp' | 'trust' | 'fear' | 'enemy'; label?: string; thin?: boolean }) {
  const k = Math.max(0, Math.min(1, max > 0 ? value / max : 0));
  return (<div className={`bar bar-${kind}${thin ? ' thin' : ''}`}><div className="bar-fill" style={{ width: `${k * 100}%` }} />{label !== undefined && <span className="bar-label">{label}</span>}</div>);
}
export function Panel({ title, onClose, children, wide, className }: { title: ReactNode; onClose?: () => void; children: ReactNode; wide?: boolean; className?: string }) {
  return (
    <div className={`panel ${wide ? 'wide' : ''} ${className ?? ''}`} onPointerDown={(e) => e.stopPropagation()}>
      <div className="panel-head"><div className="panel-title">{title}</div>{onClose && <button className="x" onClick={() => { sound.play('ui'); onClose(); }} aria-label="닫기">✕</button>}</div>
      <div className="panel-body">{children}</div>
    </div>
  );
}
export function Modal({ children, onClose }: { children: ReactNode; onClose: () => void }) { return <div className="modal-veil" onPointerDown={onClose}>{children}</div>; }
export const closeModal = () => useUi.setState({ modal: null });
const KIND_GLYPH: Record<string, string> = { material: '◆', consumable: '✚', tool: '⚒', weapon: '⚔', loot: '❖', key: '⚷', artifact: '✦', contraband: '☠' };
export function ItemIcon({ id, qty }: { id: string; qty?: number }) {
  const it = ITEMS[id]; const c = it?.color ?? ({ consumable: '#8fe0b0', weapon: '#c9ced8', contraband: '#b455d6', artifact: '#ffe2a0', loot: '#d9a441', key: '#ffd24a', tool: '#b08a5e', material: '#9aa0aa' } as Record<string, string>)[it?.kind ?? 'material'];
  return (<span className={`item-icon${it?.forbidden ? ' forbidden' : ''}`} style={{ color: c }}>{KIND_GLYPH[it?.kind ?? 'material']}{qty !== undefined && qty > 1 && <i>{qty}</i>}</span>);
}
export const factionDot = (id: string) => <span className="dot" style={{ background: factionColor(id) }} />;
export function fmtTime(ms: number): string { const s = Math.max(0, Math.ceil(ms / 1000)); return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s}초`; }
export const PHASE_NAMES: Record<string, string> = { new: '삭월', ascendant: '상현', astral_full: '성좌 만월', waning: '하현', eclipse: '성식' };
export const SEGMENT_NAMES: Record<string, string> = { dawn: '새벽', day: '낮', dusk: '황혼', night: '밤' };
export const OUTCOME_CLASS: Record<string, string> = { critical_success: 'crit', success: 'good', partial: 'mid', failure: 'bad', catastrophe: 'doom', nullified: 'null' };
