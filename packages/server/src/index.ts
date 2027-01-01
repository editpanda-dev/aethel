// PROJECT AETHEL — 권위 서버 부트스트랩: Fastify(HTTP·정적 클라이언트) + Socket.IO(게이트웨이) + Headless World(20Hz)
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import dotenv from 'dotenv';
import Fastify from 'fastify';
import { TABLE_NAMES } from './db/schema';
import { World } from './engine/world';
import { routerFromEnv } from './llm/provider';
import { attachGateway } from './net/gateway';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..'); // aethel/
for (const f of [resolve(root, '.env'), resolve(here, '../.env')]) if (existsSync(f)) dotenv.config({ path: f, quiet: true });

const PORT = Number(process.env.PORT ?? 8787);
const HOST = process.env.HOST ?? '0.0.0.0';
const dbPath = resolve(root, process.env.DB_PATH ?? './data/aethel.sqlite');
mkdirSync(dirname(dbPath), { recursive: true });

async function main(): Promise<void> {
  const llm = routerFromEnv(process.env);
  const world = new World({ dbPath, llm });
  const app = Fastify({ logger: false });
  await app.register(cors, { origin: true });

  app.get('/api/health', async () => ({
    ok: true, provider: llm.providerName, llm: llm.stats, tick: world.tickCount, online: [...world.players.values()].filter((p) => p.online).length,
    clock: world.clock(), queueBusy: world.queue.busy, tables: Object.fromEntries(TABLE_NAMES.map((t) => [t, world.store.countRows(t)])),
  }));
  app.get('/api/chronicle', async () => ({ events: world.chronicle.slice(-60), rumors: world.rumors.slice(-30), monuments: world.monuments, classes: [...world.classes.values()] }));

  const clientDist = resolve(root, 'packages/client/dist');
  if (existsSync(resolve(clientDist, 'index.html'))) {
    await app.register(fastifyStatic, { root: clientDist, prefix: '/' });
    app.setNotFoundHandler((req, reply) => { if (req.url.startsWith('/api') || req.url.startsWith('/socket.io')) reply.code(404).send({ error: 'not_found' }); else reply.sendFile('index.html'); });
  } else {
    app.get('/', async () => ({ name: 'PROJECT AETHEL server', hint: '클라이언트는 `pnpm dev`(http://localhost:5173) 또는 `pnpm build && pnpm start`로 띄우세요.' }));
  }

  await app.ready();
  attachGateway(app.server, world, true);
  world.start();
  await app.listen({ port: PORT, host: HOST });
  console.log(`\n  ✦ PROJECT AETHEL — The Unwritten Realm\n  ├ 서버      http://localhost:${PORT}\n  ├ LLM       ${llm.providerName}${llm.providerName === 'mock' ? ' (API 키 없이 동작하는 Mock 인과율 엔진)' : ' (2티어 L1/L2, 실패 시 mock 폴백)'}\n  ├ DB        ${dbPath}\n  └ 세계      구역 ${world.zones.size} · NPC ${[...world.npcs.values()].filter((n) => n.persistent).length} · 히든 직업 ${[...world.classes.values()].filter((c) => !c.isEmergent).length} · 세력 ${world.factions.size}\n`);

  let closing = false;
  const shutdown = async (signal: string) => {
    if (closing) return; closing = true;
    console.log(`\n[${signal}] 세계를 저장하고 종료합니다…`);
    try { await world.shutdown(); await app.close(); } catch (err) { console.error(err); }
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => { console.error('[fatal]', err); process.exit(1); });
