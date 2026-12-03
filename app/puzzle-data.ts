import catalog from "./puzzle-catalog.json"

export type PuzzleTree = { [move: string]: PuzzleTree }
export const puzzles: { fen: string; mate: number; tree: PuzzleTree }[] = catalog as unknown as {
  fen: string; mate: number; tree: PuzzleTree
}[]
