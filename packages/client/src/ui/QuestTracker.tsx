// 퀘스트 추적기 + 세계 연대기 티커
import { useUi } from '../net/store';
import { CURRENCY, itemName } from '@aethel/shared';

export default function QuestTracker() {
  const quests = useUi((s) => s.quests); const chronicle = useUi((s) => s.chronicle);
  const active = quests.filter((q) => q.status === 'active');
  return (
    <div className="quest-tracker">
      <div className="qt-head">의뢰 <span>{active.length}</span></div>
      {active.length === 0 && <div className="qt-empty">받은 의뢰가 없다. 머리 위에 <b>!</b>가 뜬 주민에게 말을 걸거나, 그냥 하고 싶은 일을 하라.</div>}
      {active.slice(0, 5).map((q) => (
        <div key={q.id} className="qt-item"><b>{q.title}</b><span className="qt-giver">{q.giverName}</span>
          <div className="qt-obj"><i style={{ width: `${Math.min(100, (q.progress / q.objective.count) * 100)}%` }} /><span>{q.objective.targetName} {Math.min(q.progress, q.objective.count)} / {q.objective.count}</span></div>
          <span className="qt-reward">보상 {q.rewardGold} {CURRENCY}{q.rewardItemId ? ` · ${itemName(q.rewardItemId)}` : ''}</span></div>
      ))}
      <div className="qt-head chron">세계 연대기</div>
      <div className="chron-list">{chronicle.slice(-4).reverse().map((e) => <div key={e.id} className={`chron-item imp-${Math.min(3, e.importance)}`}>{e.text}</div>)}{chronicle.length === 0 && <div className="qt-empty">아직 기록된 사건이 없다. 첫 줄은 당신이 쓴다.</div>}</div>
    </div>
  );
}
