# apps/game-client — Chain Ludo (iframe guest)

React + PixiJS (v8) + GSAP. The game runs as a sandboxed **iframe guest** inside chain.wtf and talks
to the host over penpal via `@chain/pvp-sdk`. The board renders from the on-chain `gameState`; moves
are submitted through the host API. The contract (`../../contracts/LudoGame.sol`) is authoritative.

## Run it locally (you vs 3 bots — no chain needed)

```bash
npm install
npm run dev      # open the printed localhost URL
```

Locally it runs against a **MockHost** (`src/mock/mockHost.ts`) that drives the match exactly like
the facet would: it rolls, auto-resolves forced turns, lets bots play their best move, runs your 8s
soft timer, and pays out winner-take-all. Click a highlighted pawn on your turn to move it.

> The rules engine is **prebuilt** at `../../packages/ludo-engine/dist` (the client imports it via
> `@engine`). If that folder is ever missing, rebuild it once:
> `cd ../../packages/ludo-engine && npm install && npm run build`.

`npm run build` — type-checks (`tsc --noEmit`) and produces a production bundle (verified clean).

## How it maps to the real platform

- `src/sdk/useHost.ts` — flip `USE_REAL = true` to connect to the real host with
  `connectGameToHost` (penpal) instead of the mock. The rest of the app is identical: it only ever
  reads `snapshot.lobbies.items[].raw.gameState` and calls `hostApi.{createLobby,startLobby,submitAction,…}`.
- `src/game/codec.ts` — `LudoState` ⇄ bytes + `actionData` (uint8 kind, uint8 pieceId), matching the
  Solidity ABI exactly. Used for both mock and real snapshots.
- `src/game/clientRules.ts` — mirrors the contract's move legality, only to highlight your tappable
  pawns. The contract remains the source of truth.
- `src/pixi/boardLayout.ts` — cross geometry; `progressToCell` uses the same seat offsets as
  `LudoGame.sol` (2 players opposite, 3/4 sequential).
- `lib/pvp-sdk/` — vendored SDK types + guest bridge (the registry isn't reachable from this build
  env; in your repo install via shadcn instead).

## Swap the local UI kit for real Chain UI

`src/ui/kit.tsx` are local Chain-themed stand-ins (Surface / Pill / Button / Stat). In your repo,
pull the published components and swap them in — the props line up:

```bash
npx shadcn@latest registry add @chain=https://chain-ui.vercel.app/r/registry.json
npx shadcn@latest add @chain/button @chain/card @chain/pill
```

## Still TODO

- Replace vendored `lib/pvp-sdk` with the installed `@chain/pvp-sdk` package.
- Finalize `public/game.manifest.json` (gameId, buy-in token) with the team.
- Polish: capture/return animations, home-stretch glow, sound, responsive scaling.
- Wire to a deployed `LudoGame` on Base devnet and test as a real guest.
