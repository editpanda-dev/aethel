// 히든·창발 직업 각성 시네마틱 (본인: 전체 화면 / 타인: 상단 선포 배너)
import { useEffect } from 'react';
import { useUi } from '../net/store';

export default function AwakeningCinematic() {
  const a = useUi((s) => s.awakening);
  useEffect(() => { if (!a) return; const id = window.setTimeout(() => useUi.setState({ awakening: null }), a.mine ? 11000 : 7000); return () => window.clearTimeout(id); }, [a]);
  if (!a) return null; const c = a.classData;
  if (!a.mine) return (<div className="proclaim" style={{ ['--aura' as string]: c.auraColor }}><b>{a.isEmergent ? '창발 직업 탄생' : '히든 직업 각성'}</b><span>{a.proclamation}</span></div>);
  return (
    <div className="awakening" style={{ ['--aura' as string]: c.auraColor }} onClick={() => useUi.setState({ awakening: null })}>
      <div className="aw-rays" /><div className="aw-ring r1" /><div className="aw-ring r2" /><div className="aw-ring r3" />
      <div className="aw-body">
        <div className="aw-kicker">{a.isEmergent ? '세계가 당신만을 위해 새 직업을 벼려 냈다' : '성좌가 당신의 이름을 불렀다'}</div>
        <h1>{c.name}</h1>
        <div className="aw-seats">{a.isEmergent ? '창발 직업 · 세계에 단 하나' : `정원 ${c.holders.length} / ${c.maxHolders}석`}</div>
        <p className="aw-lore">{c.lore}</p>
        <div className="aw-skills">{c.passiveName && <div><b>{c.passiveName}</b><span>{c.passiveDesc}</span></div>}{c.skills.map((s) => <div key={s.id} style={{ ['--c' as string]: s.color }}><b>{s.name}</b><span>{s.desc}</span></div>)}</div>
        <p className="aw-proc">“{a.proclamation}”</p><div className="aw-skip">클릭하여 계속</div>
      </div>
    </div>
  );
}
