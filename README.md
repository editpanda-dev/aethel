# PROJECT AETHEL — The Unwritten Realm

발드헤임 변경령을 무대로 한 오픈월드 멀티플레이 RPG입니다. 정해진 직업이 없고, 플레이어가 한 일을 서버가 기록해 히든 직업 12종(또는 세계에 단 하나뿐인 창발 직업)으로 각성시킵니다. 명세 원문은 [PLAN.md](PLAN.md)에 있습니다.

## 실행

준비물은 Node.js 22 이상과 pnpm 10 이상입니다(`npm i -g pnpm`). 설치 중에 `better-sqlite3` 네이티브 빌드가 돌아가므로 macOS는 Command Line Tools, Windows는 Visual Studio Build Tools가 필요할 수 있습니다.

```bash
pnpm install
pnpm dev        # 서버 :8787 + 클라이언트 :5173 (http://localhost:5173)
```

배포형으로 돌릴 때는 빌드 후 서버 하나만 띄우면 됩니다. 서버가 빌드된 클라이언트까지 서빙합니다.

```bash
pnpm build
pnpm start      # http://localhost:8787
```

API 키 없이 동작합니다(`LLM_PROVIDER=mock`). `.env.example`을 `.env`로 복사해 키와 `LLM_PROVIDER`(anthropic | gemini | openai)를 넣으면 L1(경량)/L2(고성능) 2티어 LLM으로 바뀝니다.

## 검증

```bash
pnpm typecheck && pnpm test && pnpm build
```

`pnpm test`는 서버 통합 테스트 T1~T7(14개)을 실행합니다: 재접속 영속성, 구역 FIFO 락, 하네스 불변 규칙, 프롬프트 인젝션 무효화, 직업 파워 버짓, 정원 마감, Mock 의도 엔진.

## 조작

| 키 | 동작 |
| --- | --- |
| W A S D / Shift / Space | 이동 / 질주 / 회피 |
| 좌클릭 / Tab | 대상 선택·공격 / 가까운 대상 순환 |
| 드래그 / 휠 | 시점 회전 / 줌 |
| F | 대화 · 채집 · 작업대 |
| 1~8 | 공격, 기술 2종, 회피, 도구, 물약, 공예, 자유 행동 |
| Enter, / | 채팅, 자유 행동(무엇이든 문장으로 시도) |
| C I K J M ESC | 캐릭터, 가방, 직업, 연대기, 지도, 메뉴 |

## 구조

- `packages/shared` — 서버와 클라이언트가 함께 쓰는 지형·콜라이더·이동 스텝·WS 프로토콜·15종 Tool 스키마·게임 데이터
- `packages/server` — Fastify + Socket.IO 20Hz 권위 서버, Drizzle/SQLite 10테이블, 불변 하네스, 인과율 판정, NPC L0/L1/L2, Mock 10의도 엔진
- `packages/client` — React 19 + three.js(R3F). GLSL 셰이더 5종, 절차적 PBR 텍스처 8종, 조명 풀(PointLight 6개), MMO HUD, Web Audio 절차 사운드

디버그: 브라우저 콘솔에서 `__aethelBench(120)`을 호출하면 프레임당 ms, 드로콜, 삼각형 수를 돌려줍니다.

## 3D 에셋

캐릭터, 몬스터, 무기, 나무, 바위, 소품, 건물 부품은 Blender 스크립트로 만든 메시입니다. 결과물 `packages/client/public/models/kit.glb`가 저장소에 들어 있으므로 게임을 실행하는 데 Blender는 필요 없습니다. 에셋을 고칠 때만 Blender 5.x로 다시 뽑습니다.

```bash
/Applications/Blender.app/Contents/MacOS/Blender -b --python tools/blender/build_kit.py -- "$PWD/packages/client/public/models/kit.glb" "" "$PWD/tools/blender/aethel_kit.blend"
```

이 명령은 모든 파트를 펼쳐 놓은 `tools/blender/aethel_kit.blend`도 함께 저장합니다(저장소에는 넣지 않았습니다). 화면 예시는 `docs/visual/`에 있습니다.
