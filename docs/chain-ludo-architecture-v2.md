# Chain PvP — Ludo — Architektur & Plan **v2** (on-chain Modell)

> Löst `chain-ludo-architecture.md` + `chain-ludo-implementation-plan.md` ab. Grund: die echte
> `@chain/pvp-sdk` macht das Spiel **on-chain-authoritativ**, nicht über einen Off-Chain-Server.
> Lobby-Modell bestätigt: **min. 2 Spieler**, Creator wählt Seat-Cap (≤ 4), Auto-Start bei voll.

---

## 1. Korrigiertes Architektur-Modell

```
┌───────────────────────────────────────────────┐
│  CHAIN HOST (chain.wtf)                         │
│  Wallet · Smart Vault · Session-Keys · Lobby-UI │
│  indexed chain events → PvpHostSnapshotV1       │
└───────────────┬─────────────────────────────────┘
        penpal  │  setState(snapshot)  ↑  hostApi.createLobby/join/start/submitAction/cancel
┌───────────────▼─────────────────────────────────┐
│  GAME CLIENT (iframe-Guest = unser Code)         │
│  React HUD + PixiJS Board · rendert aus snapshot │
│  ·raw.gameState· · submitAction(encode(move))    │
└───────────────┬─────────────────────────────────┘
        on-chain│ (Host signiert via Session-Key, kein Popup)
┌───────────────▼─────────────────────────────────┐
│  PvpGameFacet (Protokoll-Diamond)                │
│  Lobby · Buy-In-Escrow · Pot · Fee · Randomness  │
│  · Payout-Distribution                           │
└───────────────┬─────────────────────────────────┘
        view-calls │ canStart / onLobbyStart / onPlayerAction / onRandomness
┌───────────────▼─────────────────────────────────┐
│  LudoGame.sol  (implements IPvpGameV1)           │
│  ← DIE autoritative State-Machine · gameState    │
└───────────────────────────────────────────────────┘
```

**Kernumkehr ggü. v1:**
- Es gibt **keinen Off-Chain-Game-Server**. Autorität = `LudoGame.sol`. Der Client rendert nur.
- **Würfel = on-chain Randomness pro Wurf.** Ein Step setzt `requestRandomnessNow`, der Facet holt VRF, `onRandomness` liefert `bytes32` → Augenzahl `= uint8(uint256(keccak256(abi.encode(randomness))) % 6) + 1`. Kein eigener Seed.
- **State-Sync = der Host** pusht `setState(PvpHostSnapshotV1)` bei jeder Chain-Änderung. Kein WebSocket von uns.
- **Session-Keys** liefern den „off-chain feel": jeder Zug wird unsichtbar signiert.

---

## 2. `LudoGame.sol` — das Spielherz (Design, noch nicht Implementierung)

### 2.1 gameState (opaque bytes, vom Facet gehalten)

```solidity
struct LudoState {
  uint8  numPlayers;     // 2..4
  uint8  currentActor;   // 0..numPlayers-1 (Index in ctx.players)
  uint8  pendingRoll;    // gewürfelte Augenzahl die auf einen Move wartet (0 = keiner offen)
  uint8  lastRoll;       // für die 6-Extra-Zug-Regel
  uint8  stage;          // ROLLING (Randomness offen) | AWAIT_MOVE (≥2 Züge → Spieler wählt)
  uint64 deadline;       // on-chain Backstop-Deadline des aktuellen Turns
  int8[16] progress;     // [actor*4 + pieceId]: -1 Base, 0..39 Track, 40..43 Zielgerade
}
// gameState = abi.encode(LudoState)
```

Seat→Board-Offset: feste Ecken `0/10/20/30`. Bei **2 Spielern gegenüber** (Offsets 0 & 20) für Fairness, bei 3/4 sequентiell. Die TS-Engine kennt dieselbe Zuordnung.

### 2.2 actionData

```solidity
// abi.encode(uint8 kind, uint8 pieceId)   kind: 0 = MOVE, 1 = SKIP
```

### 2.3 Die vier Handler (Logik)

**`canStart(ctx)`** → `players.length >= 2 && players.length <= 4`. (Creator-Seat-Cap + Mindestens-2.)

**`onLobbyStart(ctx)`** → `LudoState` initialisieren: pro Spieler Figur 0 auf `progress 0`, Figuren 1–3 auf `-1`. `currentActor = 0`, `stage = ROLLING`. `requestRandomnessNow = true`, `nextPhase = WAITING_RANDOMNESS` (erster Wurf).

**`onRandomness(ctx, rnd)`** → würfelt für `currentActor`, berechnet legale Züge:
- **0 Züge** → Turn weiter (nächster Actor), `requestRandomnessNow` → `WAITING_RANDOMNESS`.
- **genau 1 Zug** → **automatisch anwenden** (kein Player-Tx). Dann Win-Check; bei 6 gleicher Actor + Re-Roll, sonst nächster Actor; `requestRandomnessNow` → `WAITING_RANDOMNESS`.
- **≥ 2 Züge** → `pendingRoll = die`, `deadline = block.timestamp + timeBank`, `stage = AWAIT_MOVE`, `nextPhase = WAITING_PLAYER_ACTION` (warten auf den Spieler).

> Das ist der Tempo-Trick: der Spieler **signiert nur wenn er echt wählen muss** (≥2 bewegliche Figuren). Zwangszüge laufen on-chain ohne Signatur durch.

**`onPlayerAction(ctx, player, actionData)`** → `(kind, pieceId)` decoden:
- **MOVE**: `require(stage == AWAIT_MOVE)`, `require(player == players[currentActor])`, pieceId muss in den legalen Zügen zu `pendingRoll` sein → anwenden. Win-Check → `RESOLVED` + `PayoutSplit`; sonst 6 = gleicher Actor + Re-Roll, sonst nächster Actor; `requestRandomnessNow` → `WAITING_RANDOMNESS`.
- **SKIP**: `require(block.timestamp > deadline)` (**Caller egal, permissionless**) → **Best-Move deterministisch anwenden** (Spieler wird *nicht* rausgeworfen — bewusste Abweichung vom SDK-Default-Forfeit, passt zu „Bot übernimmt, Match läuft weiter"), dann wie MOVE weiter.

**`onRandomness`/`onPlayerAction` bei Win** → `PayoutSplit{ players: alle Seats, shareBps: [10000 beim Gewinner, 0 sonst] }` (Länge = `numPlayers`, Summe exakt 10000). Facet zieht `protocolFeeBps` ab und zahlt sofort.

### 2.4 Würfel-Determinismus
Pro Wurf ein eigener Randomness-Request → ein `bytes32`. Augenzahl wie in `DicePokerGame._die`. Voll on-chain, provably fair — die Verifikation **ist** der Contract.

---

## 3. 8s-Timer & AFK (zweischichtig)

1. **Soft (8s, im Client):** Läuft dein eigener Turn ab, submitted **dein Client** via Session-Key automatisch deinen Best-Move. Fühlt sich an wie 8s, kein fremder Eingriff.
2. **On-chain Backstop (längerer `timeBank`):** Bei echtem Disconnect poked nach Ablauf **irgendwer** (Keeper-Service oder ein Gegner-Client) die `SKIP`-Action → Contract spielt den Best-Move. So bleibt das Match live, auch wenn ein Client komplett weg ist.

> Der on-chain `timeBank` ist bewusst > 8s (Randomness-Round-Trip braucht ein paar Sekunden). Die 8s sind reine Client-UX.

---

## 4. Client (iframe-Guest)

- **Bridge:** `connectGameToHost({ setState })` → Snapshot in den Store; `await connection.promise` → `hostApi`. `connection.destroy()` beim Unmount.
- **Screens aus `snapshot.lobbies.items`:** Lobby-Browser + Create-Form (Buy-In + Seat-Cap 2–4) · Waiting-Room (Seats, Creator-Start ab 2, Auto-Start bei voll) · In-Game · Resolved (`payout`).
- **In-Game-Render:** `raw.gameState` → `decode LudoState` → TS-Engine baut `GameState` → PixiJS rendert Board/Figuren/Würfel. Bin ich `currentActor` und `stage == AWAIT_MOVE` mit ≥2 Zügen → Figuren klickbar → `hostApi.submitAction(encode(MOVE, pieceId))`. Sonst „Warte auf Spieler X" + Countdown aus `deadline`; nach Ablauf **SKIP-Button für alle**.
- **TS-Engine = Client-Mirror:** dieselben Regeln wie der Contract, nur zum Anzeigen der legalen Züge + Best-Move + Animation. Muss bit-genau zur Solidity-Logik passen.

---

## 5. Revidierte Repo-Struktur

```
chain-ludo/
├─ apps/game-client/         # iframe-Guest: React + PixiJS + @chain/pvp-sdk/guest
├─ packages/
│  ├─ ludo-engine/           # ✅ gebaut — jetzt CLIENT-MIRROR (+ Referenz für Solidity); dice.ts angepasst
│  └─ ludo-codec/            # encode/decode actionData + LudoState↔bytes (viem, ABI-deckungsgleich zum Contract)
├─ contracts/
│  ├─ src/LudoGame.sol       # ← DIE Autorität (IPvpGameV1)
│  └─ test/LudoGame.t.sol    # Foundry: spiegelt die Engine-Tests on-chain
├─ keeper/                   # winziger Service der nach deadline SKIP poked (optional, Clients können's auch)
├─ lib/pvp-sdk/              # via npx shadcn add @chain/pvp-sdk
└─ game.manifest.json        # maxPlayers 4, minPlayers 2, autoStartWhenFull, full-iframe
```

**Weg ggü. v1:** `game-server`, `shared-types` (WS), `net/`-Reconciliation, `chain-adapter`-Mock-Server. **Neu/hochgestuft:** `LudoGame.sol` (Autorität), `ludo-codec` (ABI-Brücke).

---

## 6. Revidierte Phasen

| Phase | Inhalt | Status |
|---|---|---|
| P0 | Repo + shadcn + `@chain/pvp-sdk` + Chain-UI installieren | 🟢 |
| P1 | `ludo-engine` | ✅ fertig — nur `dice.ts` auf per-Roll-Randomness umstellen, Rolle = Mirror |
| P2 | `ludo-codec` — `LudoState`/`actionData` encode/decode (viem), exakt zum Contract-ABI | 🟢 |
| P3 | **`LudoGame.sol`** implementieren + Foundry-Tests (Engine-Matrix on-chain spiegeln) | 🟢 ← kritischer Pfad |
| P4 | Client: Guest-Bridge (`connectGameToHost`, Snapshot-Store, Mock-Host-Snapshot für lokal) | 🟢 |
| P5 | Client: PixiJS-Render aus decodetem State | 🟢→🟡 |
| P6 | Client: React-HUD (Chain UI) + Lobby/Waiting/InGame/Result + 8s-Soft-Timer + submitAction + SKIP | 🟢 |
| P7 | Assets (kenney-DB) einhängen | 🟡 (wartet auf Folder) |
| P8 | Keeper (SKIP-Poker) + `game.manifest.json` finalisieren | 🟢 |
| P9 | Testnet-Integration als echter iframe-Guest + Eventualitäten-QA | 🔴 (Devnet/Host) |

**Jetzt sofort baubar:** P1-Anpassung, P2, P3, P4 (mit Mock-Snapshot). Assets brauchen den Folder.

---

## 7. Eventualitäten (on-chain Modell)

| Fall | Antwort |
|---|---|
| Kein legaler Zug | `onRandomness` advanced automatisch zum nächsten Actor |
| Genau 1 Zug | `onRandomness` wendet ihn automatisch an (kein Tx) |
| 8s abgelaufen, Spieler da | eigener Client auto-submitted Best-Move via Session-Key |
| Spieler disconnected | nach on-chain `deadline` poked Keeper/Gegner `SKIP` → Best-Move; Spieler bleibt drin |
| Ganze Lobby steht | Facet-Backstop `forfeitExpiredLobby` / `cancelLobby` (Refund) |
| Illegaler Zug (gehackter Client) | Contract revertet (`require`); Client lässt's eh nicht zu |
| 2-/3-Spieler-Match | Seats variabel, `PayoutSplit`-Länge = `numPlayers` |
| Creator verlässt vor Start | `leaveLobby` Refund / Lobby-Cancel |
| Win | `RESOLVED` + Winner-Takes-All `PayoutSplit`, Facet zahlt instant minus Fee |
| Randomness hängt | Facet `DEFAULT_RANDOMNESS_TIMEOUT_BLOCKS`-Handling |
| 6 / Drei-6er / kein Safe-Square | im Contract kodiert (6 = Re-Roll, kein Penalty, keine Safe-Squares) |

---

## 8. Was mit der schon gebauten Engine passiert
Kein Wegwerf. `getLegalMoves` / `applyMove` / `checkWin` / `getBestMove` / `getRanking` bleiben **1:1 gültig** und werden (a) die Referenz zum Portieren nach Solidity, (b) der Client-Mirror. Einzige Code-Änderung: `dice.ts` leitet künftig aus dem per-Roll `bytes32` ab statt aus `(seed, turnIndex)`. Die 24 Tests bleiben als Regel-Wahrheit gültig.

---

## 9. Nächster Schritt
**P3: `LudoGame.sol`** — die on-chain Autorität, mit Foundry-Tests die unsere Engine-Matrix spiegeln. Parallel `ludo-codec` (P2), weil Client + Contract dasselbe ABI sprechen müssen. Vorschlag: ich fange mit `LudoGame.sol` an.
