import { useEffect, useRef, useState } from "react";
import { ThreeBoard } from "../three/ThreeBoard";
import type { LudoState } from "../game/codec";

export function BoardCanvas({
  state,
  yourActor,
  yourTurn,
  legal,
  onPiece,
  skins,
  names,
  theme,
}: {
  state: LudoState;
  yourActor: number;
  yourTurn: boolean;
  legal: number[];
  onPiece: (pieceId: number) => void;
  skins: string[];
  names: string[];
  theme: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const board = useRef<ThreeBoard | null>(null);
  const [ready, setReady] = useState(false);

  const themeRef = useRef(theme); // theme is fixed for the life of a match (captured at mount)
  useEffect(() => {
    const b = new ThreeBoard(themeRef.current);
    board.current = b;
    let dead = false;
    const inited = b
      .init(ref.current!)
      .then(() => {
        if (!dead) setReady(true);
      })
      .catch((e) => console.error("ThreeBoard init failed:", e));
    return () => {
      dead = true;
      inited.finally(() => {
        b.destroy();
        if (board.current === b) board.current = null;
      });
    };
  }, []);

  useEffect(() => {
    if (ready && board.current) {
      board.current.setSkins(skins, names, state.numPlayers); // once-guarded inside
      board.current.update(state, { yourActor, yourTurn, legalPieces: legal, onPieceClick: onPiece });
    }
  }, [ready, state, yourActor, yourTurn, legal, onPiece, skins, names]);

  // Intro: cloud cover that parts to reveal the board (CSS overlay, in front of the canvas, plays
  // once on match start in sync with the 3D camera fly-in). Unmounts after the animation.
  const [clouds, setClouds] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setClouds(false), 3000);
    return () => clearTimeout(t);
  }, []);

  return (
    <>
      <div ref={ref} className="board-canvas" />
      {clouds && (
        <div className="intro-clouds">
          <img className="cloud cloud-l1" src="/assets/clouds/cloud1.png" alt="" />
          <img className="cloud cloud-r1" src="/assets/clouds/cloud3.png" alt="" />
          <img className="cloud cloud-l2" src="/assets/clouds/cloud5.png" alt="" />
          <img className="cloud cloud-r2" src="/assets/clouds/cloud7.png" alt="" />
        </div>
      )}
    </>
  );
}
