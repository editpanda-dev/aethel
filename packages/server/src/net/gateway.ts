// Socket.IO 게이트웨이: 타입 안전한 C2S/S2C 이벤트 ↔ Headless World. 모든 입력은 여기서 검증·속도 제한된다.
import type { Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import { sanitizeUserText, detectInjection, type C2SEvents, type S2CEvents } from '@aethel/shared';
import { queuedTrade, resolveFreeAction } from '../engine/causality';
import { usePotion } from '../engine/combat';
import { craftMonument } from '../engine/crafting';
import { queueInput } from '../engine/fastLoop';
import { acceptQuest } from '../engine/quests';
import type { OutSink, PlayerEntity } from '../engine/types';
import type { World } from '../engine/world';
import { talkToNpc } from '../npc/dialogueL2';

type C2SMap = { [E in keyof C2SEvents]: (payload: C2SEvents[E]) => void };
type S2CMap = { [E in keyof S2CEvents]: (payload: S2CEvents[E]) => void };
type GameSocket = Socket<C2SMap, S2CMap>;

export function attachGateway(http: HttpServer, world: World, corsOrigin: string | boolean = true): Server<C2SMap, S2CMap> {
  const io = new Server<C2SMap, S2CMap>(http, { cors: { origin: corsOrigin }, pingInterval: 10_000, pingTimeout: 12_000, maxHttpBufferSize: 64 * 1024 });
  const sockets = new Map<string, GameSocket>();

  const sink: OutSink = {
    toPlayer(playerId, event, payload) { (sockets.get(playerId) as unknown as { emit(e: string, p: unknown): void } | undefined)?.emit(event, payload); },
    broadcast(event, payload) { (io.to('world') as unknown as { emit(e: string, p: unknown): void }).emit(event, payload); },
  };
  world.sink = sink;

  io.on('connection', (socket: GameSocket) => {
    let player: PlayerEntity | null = null;
    let msgCount = 0, windowAt = Date.now();
    /** 소켓당 초당 메시지 상한(입력 20Hz + 여유) */
    const flood = (): boolean => {
      const t = Date.now(); if (t - windowAt > 1000) { windowAt = t; msgCount = 0; }
      return ++msgCount > 90;
    };
    const guard = <E extends keyof C2SEvents>(event: E, fn: (p: PlayerEntity, payload: C2SEvents[E]) => void) => {
      (socket as unknown as { on(e: string, cb: (payload: C2SEvents[E]) => void): void }).on(event, (payload: C2SEvents[E]) => {
        if (!player || flood() || !payload || typeof payload !== 'object') return;
        try { fn(player, payload); } catch (err) { console.error(`[gateway ${event}]`, err); }
      });
    };

    socket.on('c2s:auth', (payload) => {
      if (player || flood() || !payload || typeof payload !== 'object') return;
      const res = world.authenticate(String(payload.name ?? ''), typeof payload.reconnectToken === 'string' ? payload.reconnectToken : undefined);
      if (!res.ok) { socket.emit('s2c:error', { code: res.code, message: res.message }); return; }
      const p = res.player;
      // 같은 캐릭터의 이전 접속은 끊는다(중복 로그인 방지)
      const old = sockets.get(p.id);
      if (old && old.id !== socket.id) { old.emit('s2c:error', { code: 'replaced', message: '다른 곳에서 접속하여 연결이 종료됩니다.' }); old.data.replaced = true; old.disconnect(true); }
      player = p; sockets.set(p.id, socket); socket.join('world');
      world.setOnline(p, true);
      socket.emit('s2c:init', world.buildInit(p));
      if (res.created) {
        world.chat('system', '성좌 시계탑', `이름 없는 방랑자 ${p.name}이(가) 발드헤임 변경령에 발을 디뎠다.`);
        world.system(p.id, 'WASD 이동 · Shift 질주 · Space 회피 · 좌클릭 공격 · 1~8 단축키 · Enter 채팅. 채팅창에 "/act 행동"을 적으면 무엇이든 시도할 수 있다.');
      } else world.system(p.id, `돌아왔구나, ${p.name}. 세계는 네가 남긴 것을 전부 기억하고 있다.`);
    });

    guard('c2s:input', (p, payload) => queueInput(world, p, payload));
    guard('c2s:chat', (p, payload) => {
      const now = world.now(); if (now - p.lastChatAt < 700) return; p.lastChatAt = now;
      const raw = String(payload.text ?? '');
      const text = sanitizeUserText(raw, 200); if (!text) return;
      if (text.startsWith('/act ') || text.startsWith('/행동 ')) { void resolveFreeAction(world, p, world.uid('act'), text.replace(/^\/\S+\s+/, '')); return; }
      // 채팅은 LLM에 닿지 않지만, 인젝션 문구는 그대로 중계하지 않는다
      const safe = detectInjection(raw) ? '(알 수 없는 헛소리)' : text;
      if (payload.channel === 'global') world.chat('global', p.name, safe);
      else world.chat('zone', p.name, safe, { zoneId: p.zoneId });
    });
    guard('c2s:free_action', (p, payload) => { void resolveFreeAction(world, p, String(payload.requestId ?? ''), String(payload.text ?? ''), typeof payload.targetId === 'string' ? payload.targetId : undefined); });
    guard('c2s:npc_talk', (p, payload) => { void talkToNpc(world, p, String(payload.npcId ?? ''), String(payload.message ?? '')); });
    guard('c2s:npc_trade', (p, payload) => {
      const mode = payload.mode === 'sell' ? 'sell' : payload.mode === 'gift' ? 'gift' : 'buy';
      void queuedTrade(world, p, String(payload.npcId ?? ''), mode, String(payload.itemId ?? ''), Number(payload.qty) || 1).catch((err) => console.error('[trade]', err));
    });
    guard('c2s:quest_accept', (p, payload) => {
      const res = acceptQuest(world, p, String(payload.questId ?? ''));
      if (!res.ok) socket.emit('s2c:error', { code: 'quest_failed', message: res.message });
    });
    guard('c2s:craft_monument', (p, payload) => {
      const res = craftMonument(world, p, { motif: String(payload.motif ?? ''), materialItemId: String(payload.materialItemId ?? ''), title: String(payload.title ?? ''), placeInWorld: !!payload.placeInWorld });
      if (!res.ok) socket.emit('s2c:error', { code: 'craft_failed', message: res.message });
    });
    guard('c2s:use_item', (p, payload) => { if (!usePotion(world, p, String(payload.itemId ?? ''))) socket.emit('s2c:error', { code: 'use_failed', message: '지금은 쓸 수 없다.' }); });

    socket.on('disconnect', () => {
      if (!player) return;
      if (!socket.data.replaced && sockets.get(player.id) === socket) { sockets.delete(player.id); world.setOnline(player, false); }
      player = null;
    });
  });
  return io;
}
