"use client"

import type { Square } from "chess.js"
import { createGame, type BoardMove, type Promotion, type Variant } from "./rules"
export type { BoardMove } from "./rules"
import { useState, type ReactNode } from "react"

const symbols = {
  w: { k: "♔", q: "♕", r: "♖", b: "♗", n: "♘", p: "♙" },
  b: { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" },
}
const names = { k: "king", q: "queen", r: "rook", b: "bishop", n: "knight", p: "pawn" }
const colors = { w: "White", b: "Black" }
export default function Board({ pgn, onMove, onReset, canMove = true, blackSide = false, variant, statusOverride, opponentPanel, playerPanel }: {
  pgn: string
  onMove: (move: BoardMove, nextPgn: string) => void
  onReset?: () => void
  canMove?: boolean
  blackSide?: boolean
  variant?: Variant
  statusOverride?: string
  opponentPanel?: ReactNode
  playerPanel?: ReactNode
}) {
  const [selected, setSelected] = useState<Square | null>(null)
  const [promotion, setPromotion] = useState<Square | null>(null)
  const [flipped, setFlipped] = useState(blackSide)
  const [previousPgn, setPreviousPgn] = useState(pgn)
  if (previousPgn !== pgn) {
    setPreviousPgn(pgn)
    setSelected(null)
    setPromotion(null)
  }
  const game = createGame(pgn, variant)
  const status = statusOverride ?? game.status()
  const legal = selected ? game.moves(selected) : []
  const board = game.board()
  const rows = flipped ? board.toReversed().map(row => row.toReversed()) : board
  const files = flipped ? "hgfedcba" : "abcdefgh"
  const history = game.history()

  function move(to: Square, piece?: Promotion) {
    if (!selected) return
    if (!canMove || game.isGameOver()) return
    const move = { from: selected, to, promotion: piece }
    onMove(move, game.move(move))
    setSelected(null)
    setPromotion(null)
  }

  function choose(square: Square) {
    if (!canMove || game.isGameOver() || promotion) return
    const choice = legal.find(candidate => candidate.to === square)
    if (choice?.promotion) {
      setPromotion(square)
      return
    }
    if (choice) {
      move(square)
      return
    }
    setSelected(square !== selected && game.get(square)?.color === game.turn() ? square : null)
  }

  return (
      <div className="layout">
        <div className="board" aria-label="Chessboard">
          {rows.flatMap((row, rank) => row.map((piece, file) => {
            const square = `${files[file]}${flipped ? rank + 1 : 8 - rank}` as Square
            const target = legal.some(candidate => candidate.to === square)
            return (
              <button key={square} type="button"
                className={`square ${(rank + file) % 2 ? "dark" : "light"} ${target ? "target" : ""}`}
                aria-label={piece ? `${square}, ${colors[piece.color]} ${names[piece.type]}` : square}
                aria-pressed={selected === square}
                disabled={!canMove || game.isGameOver() || Boolean(promotion)}
                onClick={() => choose(square)}>
                {file === 0 && <small className="rank" aria-hidden="true">{square[1]}</small>}
                {rank === 7 && <small className="file" aria-hidden="true">{square[0]}</small>}
                {piece && <span className={piece.color === "w" ? "white" : "black"} aria-hidden="true">
                  {symbols[piece.color][piece.type]}
                </span>}
              </button>
            )
          }))}
        </div>
        <aside className="board-side">
          {opponentPanel}
          <p className="status" aria-live="polite">{status}</p>
          {canMove && promotion && <div className="actions" role="group" aria-label="Pawn promotion">
            {legal.filter(move => move.to === promotion && move.promotion).map(({ promotion: piece }) => piece && <button type="button" key={piece} onClick={() => move(promotion, piece)}>
              {names[piece]}
            </button>)}
            <button type="button" onClick={() => setPromotion(null)}>Cancel</button>
          </div>}
          <div className="actions">
            {onReset && <button type="button" onClick={onReset}>New game</button>}
            <button type="button" onClick={() => setFlipped(value => !value)}>Flip board</button>
          </div>
          <h2>Moves</h2>
          {history.length === 0 ? <p className="empty">No moves yet.</p> : (
            <ol className="moves">
              {history.filter((_, index) => index % 2 === 0).map((white, index) => (
                <li key={index}><span>{white}</span> <span>{history[index * 2 + 1]}</span></li>
              ))}
            </ol>
          )}
          {playerPanel}
        </aside>
      </div>
  )
}
