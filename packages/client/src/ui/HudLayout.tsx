// MMORPG HUD 레이아웃: 좌상 유닛 프레임 · 우상 미니맵/시계 · 우측 의뢰 · 좌하 채팅/행동 · 중앙하 핫바
import { useUi } from '../net/store';
import { live } from '../scene/Game';
import { AstralClock, PlayerFrame, TargetFrame } from './UnitFrames';
import { Minimap, WorldMap } from './MinimapAndWorldMap';
import QuestTracker from './QuestTracker';
import ChatAndActionConsole from './ChatAndActionConsole';
import ActionHotbar from './ActionHotbar';
import NpcModal from './NpcModal';
import CharacterModal from './CharacterModal';
import CraftModal from './CraftModal';
import AwakeningCinematic from './AwakeningCinematic';
import OnboardingBanner from './OnboardingBanner';
import { useLive } from './common';

export default function HudLayout() {
  const connected = useUi((s) => s.connected); const modal = useUi((s) => s.modal); const fps = useLive(() => live.fps, 500);
  return (
    <div className="hud">
      <div className="hud-tl"><PlayerFrame /></div>
      <div className="hud-tc"><TargetFrame /></div>
      <div className="hud-tr"><AstralClock /><Minimap /><QuestTracker /></div>
      <div className="hud-bl"><ChatAndActionConsole /></div>
      <div className="hud-bc"><ActionHotbar /></div>
      <div className="hud-br"><div className="menu-row">{([['character', 'C', '캐릭터'], ['inventory', 'I', '가방'], ['skills', 'K', '직업'], ['journal', 'J', '연대기'], ['map', 'M', '지도'], ['menu', 'ESC', '메뉴']] as const).map(([id, k, label]) => (
        <button key={id} className={modal === id ? 'on' : ''} onPointerDown={(e) => e.stopPropagation()} onClick={() => useUi.setState({ modal: modal === id ? null : id, dialog: null })}><kbd>{k}</kbd>{label}</button>))}</div><div className="fps">{fps} FPS</div></div>
      <OnboardingBanner /><NpcModal /><CharacterModal /><CraftModal />{modal === 'map' && <WorldMap />}<AwakeningCinematic />
      {!connected && <div className="reconnect"><span className="spin" />서버와의 연결이 끊겼다. 다시 잇는 중…</div>}
    </div>
  );
}
