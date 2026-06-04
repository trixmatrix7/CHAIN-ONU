import { useEffect, useRef, useState } from "react";
import { PixiBoard } from "../pixi/PixiBoard";
import type { LudoState } from "../game/codec";

export function PixiCanvas({
  state,
  yourActor,
  yourTurn,
  legal,
  onPiece,
}: {
  state: LudoState;
  yourActor: number;
  yourTurn: boolean;
  legal: number[];
  onPiece: (pieceId: number) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const board = useRef<PixiBoard | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const b = new PixiBoard();
    board.current = b;
    let dead = false;
    const inited = b
      .init(ref.current!)
      .then(() => {
        if (!dead) setReady(true);
      })
      .catch((e) => console.error("PixiBoard init failed:", e));
    return () => {
      dead = true;
      // wait for init to finish before destroying, so we never tear down a half-built app
      inited.finally(() => {
        b.destroy();
        if (board.current === b) board.current = null;
      });
    };
  }, []);

  useEffect(() => {
    if (ready && board.current) {
      board.current.update(state, { yourActor, yourTurn, legalPieces: legal, onPieceClick: onPiece });
    }
  }, [ready, state, yourActor, yourTurn, legal, onPiece]);

  return <div ref={ref} style={{ width: 560, height: 560, maxWidth: "92vw", maxHeight: "92vw" }} />;
}
