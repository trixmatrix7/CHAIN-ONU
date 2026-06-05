# Chain PvP Game Playbook (build another PvP game from this blueprint)

This document captures **everything** we built for **Chain Ludo** — architecture, SDK, smart‑contract
pattern, client structure, assets, build/test/deploy, security — so a fresh chat (with no memory of
this project) can reuse the exact structures to build **another** Chain.wtf PvP game.

> Hand this whole file to a new chat and say: *"Build a new Chain PvP game following this playbook."*

---

## 0. TL;DR mental model

Chain PvP = players wager against **each other** into a shared pot (no house liquidity). A game is:

1. **A Solidity rules module** implementing `IPvpGameV1` (pure/`view`, holds no funds). It is the
   **single source of truth** for game logic, validity and the payout split.
2. **A React iframe ("guest")** that **only renders host snapshots and submits the player's action**.
   It is **non‑authoritative** — it cannot decide outcomes, randomness, funds or balances.
3. **The Chain platform (`PvpGameFacet` + host)** — owns escrow, the protocol fee, payout
   distribution, randomness (VRF), and pushes state snapshots to the iframe over **penpal**.

Golden rule: **the client never decides anything that matters; the contract + facet do.** A hacked
client can only submit actions the contract re‑validates and rejects if illegal.

---

## 1. The SDK (always follow it exactly)

- **Registry index:** https://chain-ui.vercel.app/r/registry.json
- **PvP item:** `pvp-sdk` → fetch **https://chain-ui.vercel.app/r/pvp-sdk.json** (shadcn‑style JSON;
  each file is in `files[].path` / `files[].content`).
- It contains: `solidity/IPvpGameV1.sol`, `types.ts`, `guest.ts`, `host.ts`, `manifest.ts`,
  `index.ts`, example games **`PointDuelGame.sol`** (points split) + **`DicePokerGame.sol`**
  (turn‑based + randomness — the best template), and docs:
  - **`docs/PVP_CONTRACT_CONSTRAINTS.md`** ← the contract rulebook, read first.
  - `docs/CHAIN_WTF_PVP_GAMES.md` ← full game‑building guide.
  - `docs/VISUAL_AND_UX.md`.

We **vendor** the SDK into the client so the app builds standalone:
- `apps/game-client/lib/pvp-sdk/{types.ts, guest.ts, index.ts}` and `docs/` (the spec md files).
- `contracts/src/IPvpGameV1.sol` is the **same interface** vendored for the contract (byte‑for‑byte;
  only a provenance header added).

**To re‑sync / verify against the registry** (do this when starting and if anything looks off):
```bash
node -e 'const fs=require("fs");(async()=>{const j=await (await fetch("https://chain-ui.vercel.app/r/pvp-sdk.json")).json();fs.mkdirSync("sdk-canonical",{recursive:true});for(const f of j.files){fs.writeFileSync("sdk-canonical/"+f.path.split("/").pop(), f.content||"");}})()'
# then diff sdk-canonical/* against the vendored copies
```
Our vendored copies are functionally identical to canonical (differences are only comments / quote
style / a few additive manifest‑validation TS types we don't use). **The deployed facet ABI is
authoritative if the docs ever drift.**

### `IPvpGameV1` interface (what your contract implements)
```solidity
function canStart(LobbyContext ctx) external view returns (bool);
function onLobbyStart(LobbyContext ctx) external view returns (PvpStepResult);
function onPlayerAction(LobbyContext ctx, address player, bytes actionData) external view returns (PvpStepResult);
function onRandomness(LobbyContext ctx, bytes32 randomness) external view returns (PvpStepResult);
```
- `LobbyContext` = `{ lobbyId, creator, buyIn, pot, maxPlayers, step, bytes config, bytes gameState, PlayerSlot[] players }`.
- `PvpStepResult` = `{ bytes newGameState, LobbyPhase nextPhase, bool requestRandomnessNow, PayoutSplit payout }`. **No "next actor" field** — turn order lives inside `gameState`.
- `PayoutSplit` = `{ address[] players, uint256[] shareBps }` — `shareBps` must sum to **10_000**, members only, **no duplicates** (facet validates). Omitted / 0‑share members forfeit.
- Phases: `NONE, WAITING_FOR_PLAYERS, IN_PROGRESS, WAITING_RANDOMNESS, WAITING_PLAYER_ACTION, RESOLVED, CANCELLED`.

### Hard constraints (from `PVP_CONTRACT_CONSTRAINTS.md`)
- Handlers are **pure/view + deterministic** for a given context (the facet may **simulate**
  `onLobbyStart` with `lobbyId == 0`).
- `canStart` is the **only** lobby‑validation hook (no `quoteLobby`) — enforce min players, parity,
  `config` invariants here.
- **Turn order is NOT facet‑enforced.** The facet forwards **every** caller to `onPlayerAction`; the
  game checks `player == currentActor` itself.
- **Permissionless skip:** write a `deadline` into `gameState`; a `SKIP` action from **any** caller is
  valid once `block.timestamp > deadline` (the example forfeits the no‑show; **we instead play their
  best move — no forfeit**, our product choice). Keep the skip path open so the game can't stall.
- `requestRandomnessNow = true` (with `nextPhase = WAITING_RANDOMNESS`) is valid from **any** handler
  incl. `onPlayerAction` (decide → randomness → decide again).
- **Fee** is a facet/governance constant (`protocolFeeBps`) — **never** hardcode it in the game.
- Funds: the game holds none. Facet does escrow/payout, `nonReentrant`, whitelisted stake tokens.
- `fee = pot*feeBps/10000; distributable = pot-fee; payout_i = distributable*shareBps_i/10000`. Assign
  rounding dust to one payee so shares sum exactly (see `PointDuelGame._split`).

---

## 2. Monorepo structure

```
chain-ludo/                      pnpm workspace + turbo
├─ apps/game-client/             Vite + React 18 + TS (the iframe guest)
│  ├─ public/
│  │  ├─ game.manifest.json      gameId, apiVersion 1, lobby bounds, capabilities
│  │  └─ assets/                 3d(GLB), chars-preview(png), dice(png), audio, clouds, particles, ...
│  ├─ lib/pvp-sdk/               vendored SDK (types.ts, guest.ts, index.ts, docs/)
│  └─ src/
│     ├─ main.tsx, App.tsx       App routes by lobby phase
│     ├─ theme.css               all styling (Chain black + acid‑lime #d7ff3a)
│     ├─ sdk/useHost.ts          real host (penpal) + dev‑only mock + DebugControls
│     ├─ mock/mockHost.ts        DEV‑ONLY local host that *imitates* contract results (bots)
│     ├─ game/
│     │  ├─ codec.ts             encode/decode gameState/action/config — MUST match the contract bytes
│     │  ├─ clientRules.ts       legal‑move preview — MUST mirror the contract rules
│     │  └─ runtime.ts           mock engine (dev only)
│     ├─ three/ThreeBoard.ts     imperative 3D renderer (init/update/destroy)
│     ├─ pixi/boardLayout.ts     board geometry (still used by ThreeBoard)
│     ├─ ui/
│     │  ├─ screens.tsx          LobbyBrowser, WaitingRoom, MatchScreen, ResultScreen, RollOffOverlay
│     │  ├─ BoardCanvas.tsx      mounts ThreeBoard
│     │  ├─ kit.tsx              Surface/Pill/Button/Dice/Stat/MuteToggle (Chain‑styled)
│     │  └─ DebugConsole.tsx     dev‑only panel to start the mock (tree‑shaken in prod)
│     └─ sound/sounds.ts         tiny SFX system
├─ packages/ludo-engine/         pure‑TS rules engine (built to dist/, consumed via @engine alias)
├─ contracts/                    Foundry: src/{IPvpGameV1.sol, <Game>.sol}, test/, foundry.toml
└─ docs/ + README.md
```

**Vite aliases** (`apps/game-client/vite.config.ts`, mirror in `tsconfig.json`):
```
@engine       → ../../packages/ludo-engine/dist/index.js   (prebuilt engine, dist committed)
@pvp-sdk      → ./lib/pvp-sdk/index.ts
@pvp-sdk/guest→ ./lib/pvp-sdk/guest.ts
```

> Note: `packages/ludo-engine` is Ludo‑specific shared rules. For a new game you can drop it and put
> all rules in the contract + `clientRules.ts`, or make a new `packages/<game>-engine` the same way
> (commit its `dist/` so Vercel builds the client without building the package — see `.gitignore`).

---

## 3. The smart contract pattern (write `<Game>.sol`)

Use **`DicePokerGame.sol` as the template** for any turn‑based + randomness game. Structure:

```solidity
contract MyGame is IPvpGameV1 {
  error MyGame__NotYourTurn(); /* ... typed errors ... */
  struct GameState { /* turn order, stage, deadline, board, ... */ }  // abi.encode'd into gameState
  uint8 constant STAGE_ROLLING = 0; uint8 constant STAGE_AWAIT_MOVE = 1; // etc.

  function canStart(LobbyContext calldata ctx) external pure returns (bool) { return ctx.players.length >= 2; }

  function onLobbyStart(LobbyContext calldata ctx) external view returns (PvpStepResult memory r) {
    GameState memory s; /* init */ 
    r.newGameState = abi.encode(s);
    r.nextPhase = LobbyPhase.WAITING_RANDOMNESS; r.requestRandomnessNow = true; // or WAITING_PLAYER_ACTION
  }

  function onRandomness(LobbyContext calldata ctx, bytes32 rnd) external view returns (PvpStepResult memory r) {
    GameState memory s = abi.decode(ctx.gameState, (GameState));
    // derive value(s): uint8 v = uint8(uint256(rnd) % N) + 1;  (multiple → keccak256(abi.encode(rnd, i)))
    // advance state; either auto‑resolve, hand a turn (WAITING_PLAYER_ACTION + deadline), or RESOLVED+payout
  }

  function onPlayerAction(LobbyContext calldata ctx, address player, bytes calldata actionData) external view returns (PvpStepResult memory r) {
    GameState memory s = abi.decode(ctx.gameState, (GameState));
    (uint8 kind, /*...*/) = abi.decode(actionData, (uint8, /*...*/));
    if (kind == SKIP) { require(block.timestamp > s.deadline); /* play best move / forfeit */ }
    else { require(player == currentActorAddr(ctx, s)); /* validate + apply move */ }
    // bounds‑check every index decoded from actionData! (see security)
  }

  function _winnerTakeAll(PlayerSlot[] calldata players, uint8 w) internal pure returns (PayoutSplit memory s) {
    s.players = new address[](players.length); s.shareBps = new uint256[](players.length);
    for (uint i; i<players.length; i++) s.players[i] = players[i].player;
    s.shareBps[w] = 10_000;
  }
}
```

**Rules that bit us (Ludo) — apply the spirit:**
- **Bounds‑check anything from `actionData`** before indexing state (e.g. `pieceId < PIECES`), or a
  player can index **other players' slots**. (Real bug we found + fixed + regression‑tested.)
- Keep handlers deterministic; don't read storage; no external calls; no funds.
- Resolve‑win is checked **before** any "extra turn" logic.

### Foundry / tests
- `contracts/foundry.toml`: `solc = "0.8.30"`, `libs=["lib"]`, optimizer 200.
- Test by **simulating the facet**: a Test contract loops `onLobbyStart → onRandomness/onPlayerAction
  → ... → RESOLVED`, feeding `keccak256(seed, step)` as randomness and best‑move actions. See
  `contracts/test/LudoGame.t.sol` (`_playMatch`). Assert payout sums to 10_000 with exactly one winner.
- Run: `forge test`. (Ludo: **15/15 pass**, incl. full 2/3/4‑player matches.)

**Foundry install (Windows, not preinstalled here):**
```powershell
# download the stable win binary, extract forge.exe/cast.exe/anvil.exe
Invoke-WebRequest https://github.com/foundry-rs/foundry/releases/download/stable/foundry_stable_win32_amd64.zip -OutFile $env:TEMP\f.zip
Expand-Archive $env:TEMP\f.zip "$env:USERPROFILE\.foundry\bin" -Force
```
```bash
cd contracts && git clone --depth 1 https://github.com/foundry-rs/forge-std lib/forge-std
"$HOME/.foundry/bin/forge.exe" test
```
**No‑Foundry fallback (compile check only):** `cd contracts && npm i solc@0.8.30 --no-save && node compile.cjs`.
(`contracts/lib`, `contracts/out`, `contracts/cache` are gitignored.)

---

## 4. The client (React iframe guest)

### Host wiring — `src/sdk/useHost.ts`
- **Production: real host only.** Always `connectGameToHost(guest)` (penpal); the parent pushes
  `PvpHostSnapshotV1` snapshots; `hostApi` (createLobby/join/start/cancel/**submitAction**) comes from
  the parent. Randomness/escrow/fee/payout all on‑chain — the client just renders + submits.
- **Dev‑only mock + bots** behind `import.meta.env.DEV` (statically `false` in prod ⇒ **tree‑shaken
  out**). The `MockHost` is **dynamically imported** by the `DebugConsole`. It only **imitates**
  contract results locally (same rules/bytes) so you can play vs bots without a chain.
- `useHost()` returns `{ snapshot, hostApi, rollDice?, rolloff?, debug? }`. `debug` is `undefined` in
  production. `rollDice` is mock‑only (real dice are automatic VRF).

### Snapshot rendering — `src/App.tsx`
Route purely by the lobby snapshot: find `mine = lobbies.items.find(l => l.players.some(p => p.isYou))`,
then by `mine.phaseName` → `LobbyBrowser | WaitingRoom | MatchScreen | ResultScreen`. Decode the board
from `mine.raw.gameState`. Whose‑turn / deadline are decoded from `gameState` (NOT host fields).

### Bytes & rules — `src/game/`
- **`codec.ts`** encodes/decodes `gameState` (`abi`‑tuple mirror of the contract struct),
  `actionData` (`(uint8 kind, uint8 …)`), `config` (`abi.encode(uint16 …)`) via **viem**
  `encodeAbiParameters`/`decodeAbiParameters`. These **must be byte‑identical** to the contract
  (verified: a struct of static fields `abi.encode`s the same as the matching tuple).
- **`clientRules.ts`** mirrors the contract's legality so the UI offers exactly the moves the contract
  accepts. Keep it a faithful copy of the contract's `_pieceTarget`/legal logic.

### 3D renderer pattern — `src/three/ThreeBoard.ts` (reusable!)
Imperative class with `init(host)/update(state, ctx)/destroy()` + a `RenderCtx`
(`{ yourActor, yourTurn, legalPieces, onPieceClick }`). Highlights:
- three.js + OrbitControls + GLTFLoader + **DRACOLoader** (decoder from gstatic CDN).
- **Load‑once + clone**: cache each GLB load promise, `SkeletonUtils.clone` per use (perf).
- gsap for piece hops / dice spin / capture arcs; a loop‑driven camera intro lerp (gsap camera tween
  was unreliable → clock‑based lerp).
- Themes object swaps colours/lights/fog/props per map; scenery placed on a round island; **material
  clipping planes** trim props to the disk; pawns are procedural cylinders tinted per player.
- For a new game, keep the `init/update/destroy` + `RenderCtx` contract; swap the scene contents.

### UI kit & screens
- `ui/kit.tsx` = Chain‑styled `Surface/Pill/Button/Dice/Stat/MuteToggle`. (Real repo: swap for
  `@chain/*` shadcn components — `npx shadcn@latest add @chain/button` etc.; props line up.)
- `ui/screens.tsx` = the flow. Brand: dark `#0a0b0d` + acid‑lime `#d7ff3a`, bold/deadpan, "Own the
  outcome". Desktop hover‑preview pattern, lobby browser, leaderboard, roll‑off overlay.

---

## 5. Assets

- **Source:** Kenney CC0 packs (Game Assets All‑in‑1). Free, commercial‑OK, no attribution required.
- **Location:** `apps/game-client/public/assets/` → `3d/` (GLB), `chars-preview/` (png),
  `dice/` (png faces), `audio/`, `clouds/`, `particles/`, `sprites/`, `pawns/`.
- **GLB gotcha:** Kenney GLBs reference an external `Textures/colormap.png` — put that file in a
  `Textures/` subfolder **beside** the GLBs (per pack) or models render untextured.
- **Draco:** GLBs are Draco‑compressed; the loader pulls the decoder from
  `https://www.gstatic.com/draco/versioned/decoders/1.5.7/`.
- Tint/recolor models by cloning the material and multiplying `color` over the colormap.

---

## 6. Production vs Dev (critical)

- **Production build = real host only, NO bots.** The deployed standalone URL shows "Connecting to
  host…" until embedded in chain.wtf (it needs the parent frame). That is intended.
- **Bots/mock are dev‑only** via the `DebugConsole` (gated by `import.meta.env.DEV` + dynamic import →
  absent from prod bundles). Verify with: build, then
  `grep -rl "MockHost\|scheduleFill\|<botMarker>" dist/assets/` → must be empty.
- Add `src/vite-env.d.ts` with `/// <reference types="vite/client" />` so `import.meta.env` types.

---

## 7. Build / test / deploy commands

```bash
# client
cd apps/game-client && npm run build          # tsc -b && vite build
# contract
cd contracts && "$HOME/.foundry/bin/forge.exe" test
# or compile‑only: cd contracts && node compile.cjs
```

**Deploy (client):** GitHub `trixmatrix7/LUDO` → **Vercel** auto‑deploy. Vercel **Root Directory =
`apps/game-client`**. Commit the engine `dist/` (`.gitignore` un‑ignores
`packages/ludo-engine/dist/`) so Vercel builds the client without building the package.
**Gotcha:** Vercel **blocks** deploys whose commit author email isn't tied to a GitHub account — use
`git config user.email "<id>+<user>@users.noreply.github.com"`.

**Manifest** (`public/game.manifest.json`): `schemaVersion 1`, `gameId`, `apiVersion 1`, `lobby`
(min/max players, `defaultBuyIn`, `autoStartWhenFull`), `capabilities`, `presentation`.

---

## 8. Security model (against exploits)

- **Client is non‑authoritative** — a hacked client can only submit actions the contract re‑validates.
- **Dice = on‑chain VRF** via `onRandomness`; client cannot influence/predict.
- **Move legality, turn ownership, exact rules enforced in `onPlayerAction`** (revert on illegal).
- **`player == currentActor`** check + **bounds‑check `actionData` indices** (no touching foreign
  slots — our found+fixed bug).
- **Funds**: facet escrow + payout, `nonReentrant`, whitelisted tokens; game holds no funds.
- **Payout** validated (sum 10_000, members, no dupes); **balance/payout not client‑fakeable**.
- **Anti‑stall**: permissionless SKIP after deadline (we play best move, no forfeit).
- **Before mainnet: external audit** of the (small, stateless) game contract; ensure a **real VRF
  provider** is set (not a mock).

---

## 9. Go‑live handoff (what the platform team does)

1. Deploy `<Game>.sol` on Base → get the address.
2. Governance on `PvpGameFacet`: `setPvpGameWhitelisted(game,true)`, `setPvpTokenWhitelisted(token,
   true)`, set randomness provider, set fee config.
3. Register in the host integration: slug + **gameAddress** + chainId (Base 8453) + iframe URL +
   manifest. (The gameAddress is the "address filled in before live".)
4. iframe URL = the production build of `apps/game-client`.

---

## 10. Lessons learned (don't repeat)

- gsap camera‑position tweens were unreliable → use a clock‑based lerp for camera intros.
- 3D cloud sprites wouldn't draw → did the intro cloud cover as an HTML/CSS overlay instead.
- Re‑used a centered `translate(-50%)` keyframe on a side panel → it visibly slid; give floating
  panels their own fade keyframe.
- Board "teleport into goal" bug was a **render‑geometry** off‑by‑6 (home column link), not a rules
  bug — keep rules (contract) and render geometry separate and test geometry.
- Verify time‑sensitive UI (intros, roll‑offs) via DOM sampling, not screenshots (latency).
- Keep `codec.ts` ↔ contract struct and `clientRules.ts` ↔ contract rules in lockstep; they are the
  byte/logic contract between client and chain.
```
