import { Chess, type Square } from "chess.js"
import { Antichess } from "chessops/variant"
import { makeSanAndPlay } from "chessops/san"
import { makeSquare, parseSquare, parseUci, roleToChar } from "chessops/util"

export type Variant = "standard" | "antichess"
export type Promotion = "q" | "r" | "b" | "n" | "k"
export type BoardMove = { from: Square; to: Square; promotion?: Promotion }
export const promotions: Promotion[] = ["q", "r", "b", "n"]
export const presets = [
  ["hyper", "Hyperbullet", "30 sec + 0"],
  ["bullet", "Bullet", "1 min + 0"],
  ["bullet2", "Bullet", "2 min + 0"],
  ["blitz32", "Blitz", "3 min + 2 sec"],
  ["blitz", "Blitz", "5 min + 0"],
  ["rapid", "Rapid", "10 min + 0"],
  ["rapid1510", "Rapid", "15 min + 10 sec"],
] as const

export function createGame(record: string, variant: Variant = "standard") {
  if (variant === "standard") {
    const game = new Chess()
    if (record) game.loadPgn(record)
    return {
      get: (square: Square) => game.get(square),
      board: () => game.board(),
      turn: () => game.turn(),
      history: () => game.history(),
      moves: (square: Square) => game.moves({ square, verbose: true })
        .map(({ to, promotion }) => ({ to, promotion: promotion as Promotion | undefined })),
      move: (move: BoardMove) => {
        if (move.promotion === "k") throw new Error("Illegal promotion.")
        game.move(move)
        return game.pgn()
      },
      isGameOver: () => game.isGameOver(),
      result: () => game.isCheckmate() ? (game.turn() === "w" ? "black" : "white") : game.isDraw() ? "draw" : null,
      status: () => game.isCheckmate() ? `Checkmate. ${game.turn() === "w" ? "Black" : "White"} wins.`
        : game.isDraw() ? "Draw." : `${game.turn() === "w" ? "White" : "Black"} to move${game.isCheck() ? " · Check" : ""}`,
    }
  }
  const game = Antichess.default()
  const history: string[] = []
  const moves = record ? record.split(" ") : []
  const move = (uci: string) => {
    const next = parseUci(uci)
    if (!next || game.isEnd() || !game.isLegal(next)) throw new Error("Illegal antichess move.")
    history.push(makeSanAndPlay(game, next))
  }
  for (const uci of moves) move(uci)
  const color = (side: "white" | "black") => side === "white" ? "w" as const : "b" as const
  const get = (square: Square) => {
    const piece = game.board.get(parseSquare(square))
    return piece && { type: roleToChar(piece.role) as "k" | "q" | "r" | "b" | "n" | "p", color: color(piece.color) }
  }
  return {
    get,
    board: () => Array.from({ length: 8 }, (_, rank) =>
      Array.from({ length: 8 }, (_, file) => get(makeSquare((7 - rank) * 8 + file)))),
    turn: () => color(game.turn),
    history: () => history,
    moves: (from: Square) => {
      if (game.isEnd() || get(from)?.color !== color(game.turn)) return []
      return Array.from(game.dests(parseSquare(from))).flatMap(target => {
        const to = makeSquare(target)
        return get(from)?.type === "p" && /[18]$/.test(to)
          ? [...promotions, "k" as const].map(promotion => ({ to, promotion }))
          : [{ to, promotion: undefined }]
      })
    },
    move: ({ from, to, promotion }: BoardMove) => {
      const uci = from + to + (promotion ?? "")
      move(uci)
      return [...moves, uci].join(" ")
    },
    isGameOver: () => game.isEnd(),
    result: () => { const outcome = game.outcome(); return outcome ? outcome.winner ?? "draw" : null },
    status: () => {
      const result = game.outcome()
      if (result) return result.winner ? `${result.winner === "white" ? "White" : "Black"} wins.` : "Draw."
      return `${game.turn === "white" ? "White" : "Black"} to move${game.ctx().mustCapture ? " · Capture required" : ""}`
    },
  }
}
