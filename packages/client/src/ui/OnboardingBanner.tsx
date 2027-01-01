// 30초 온보딩 훅: 접속 직후 벌어지는 사건을 알리고, 첫 행동을 유도한다 + 구역 진입 배너 + 사망/수감 오버레이
import { useEffect, useState } from 'react';
import { ents, serverNow, useUi } from '../net/store';
import { live } from '../scene/Game';
import { fmtTime, useLive } from './common';

export default function OnboardingBanner() {
  const self = useUi((s) => s.self); const banner = useUi((s) => s.zoneBanner); const chips = useUi((s) => s.chips); const lastAction = useUi((s) => s.lastAction);
  const [step, setStep] = useState(0); const [, tick] = useState(0);
  const state = useLive(() => { const p = ents.selfSnap; return p ? `${p.hp <= 0 ? 1 : 0}|${p.jailedUntil > serverNow() ? Math.ceil((p.jailedUntil - serverNow()) / 1000) : 0}` : '0|0'; }, 300);
  const hurt = useLive(() => (performance.now() - live.hurtAt < 420 ? live.hurtAt : 0), 80);
  const isNew = !!self?.isNew;
  useEffect(() => { if (!isNew) return; const ts = [window.setTimeout(() => setStep(1), 600), window.setTimeout(() => setStep(2), 7500), window.setTimeout(() => setStep(3), 16000), window.setTimeout(() => setStep(4), 34000)]; return () => ts.forEach((t) => window.clearTimeout(t)); }, [isNew]);
  useEffect(() => { if (lastAction && step > 0 && step < 4) setStep(4); }, [lastAction]); // eslint-disable-line
  useEffect(() => { if (!banner) return; const id = window.setTimeout(() => tick((n) => n + 1), 4200); return () => window.clearTimeout(id); }, [banner]);
  const [dead, jail] = state.split('|').map(Number); const showZone = banner && Date.now() - banner.at < 4000;
  return (<>
    {hurt > 0 && <div className="hurt-vignette" key={hurt} />}
    {showZone && banner && <div className="zone-banner" key={banner.at}><h2>{banner.name}</h2><p>{banner.blurb}</p></div>}
    {isNew && step > 0 && step < 4 && (
      <div className="onboard" key={step}>
        {step === 1 && (<><b>이름 없는 방랑자여,</b><p>여기는 발드헤임 변경령. 퀘스트 목록도, 정해진 직업도 없다. <em>당신이 한 일</em>만이 기록되고, 세계는 그것을 영원히 기억한다.</p></>)}
        {step === 2 && (<><b>동쪽 장인구에서 고함이 들린다.</b><p>황금저울의 수금원이 대장장이 브람에게 빚 300 CR을 독촉하고 있다. 끼어들 것인가, 지나칠 것인가, 이용할 것인가.</p></>)}
        {step === 3 && (<><b>무엇이든 시도하라.</b><p>화면 아래 <em>행동 칩</em>을 누르거나, <kbd>/</kbd>를 눌러 하고 싶은 일을 문장으로 적어라. {chips[0] ? <>예) “{chips[0].text}”</> : null}</p></>)}
      </div>
    )}
    {jail > 0 && <div className="state-overlay jail"><h2>지하 감옥</h2><p>남은 형기 {fmtTime(jail * 1000)} — 기다리거나, <kbd>/</kbd> 탈옥을 시도하라. 락픽이나 위조 열쇠가 있다면 이야기가 달라진다.</p></div>}
    {dead > 0 && <div className="state-overlay dead"><h2>쓰러졌다</h2><p>성좌가 당신을 광장으로 되돌려 보낸다…</p></div>}
  </>);
}
