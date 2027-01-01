import { Suspense, lazy, useEffect, useState } from 'react';
import { useUi } from './net/store';
import { connect } from './net/socket';
import { sound } from './audio/soundEngine';
import HudLayout from './ui/HudLayout';

const WorldScene = lazy(() => import('./scene/WorldScene'));

function Login() {
  const phase = useUi((s) => s.phase); const error = useUi((s) => s.loginError); const [name, setName] = useState(() => localStorage.getItem('aethel.lastName') ?? '');
  const [health, setHealth] = useState<{ players: number; provider: string } | null>(null);
  useEffect(() => { fetch('/api/health').then((r) => r.json()).then((d) => setHealth({ players: Number(d.online) || 0, provider: String(d.provider ?? 'mock') })).catch(() => setHealth(null)); }, []);
  const valid = name.trim().length >= 2 && name.trim().length <= 12; const go = () => { if (!valid || phase === 'connecting') return; sound.unlock(); connect(name.trim()); };
  return (
    <div className="login">
      <div className="login-sky"><i /><i /><i /></div>
      <div className="login-card">
        <div className="sigil"><svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="28" fill="none" stroke="currentColor" strokeWidth="1.5" /><circle cx="32" cy="32" r="20" fill="none" stroke="currentColor" strokeWidth="0.8" strokeDasharray="2 3" /><path d="M32 8 L37 27 L56 32 L37 37 L32 56 L27 37 L8 32 L27 27 Z" fill="currentColor" /></svg></div>
        <h1>AETHEL</h1><h2>The Unwritten Realm</h2>
        <p>발드헤임 변경령에는 정해진 직업도, 정해진 이야기도 없다.<br />당신이 한 일을 세계가 기억하고, 그 기억이 당신의 이름이 된다.</p>
        <input autoFocus value={name} maxLength={12} placeholder="방랑자의 이름 (2~12자)" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) go(); }} />
        <button disabled={!valid || phase === 'connecting'} onClick={go}>{phase === 'connecting' ? '성좌에 닿는 중…' : '세계에 발을 딛는다'}</button>
        {error && <div className="login-error">{error}</div>}
        <div className="login-foot">{health ? <>서버 가동 중 · 접속자 {health.players}명 · 판정 엔진 {health.provider}</> : <>서버 상태를 확인하는 중…</>}<br />같은 이름으로 돌아오면 좌표·가방·직업·기념물이 그대로 복구된다.</div>
      </div>
    </div>
  );
}

export default function App() {
  const phase = useUi((s) => s.phase);
  if (phase !== 'playing') return <Login />;
  return (
    <div className="game">
      <Suspense fallback={<div className="loading">세계를 짓는 중…</div>}><WorldScene /></Suspense>
      <HudLayout />
    </div>
  );
}
