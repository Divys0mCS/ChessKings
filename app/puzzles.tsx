"use client"

import { Chess } from "chess.js"
import { useEffect, useState } from "react"
import Board, { type BoardMove } from "./board"
import { puzzles, type PuzzleTree } from "./puzzle-data"
import { client } from "./supabase"

type Progress = { index: number; rating: number }

export default function Puzzles() {
  const [progress, setProgress] = useState<Progress | null>(null)
  const [error, setError] = useState("")
  useEffect(() => {
    let active = true
    void client?.from("rating_pools").select("puzzle_index,rating").eq("pool","puzzle").maybeSingle()
      .then(({ data, error }) => {
        if (!active) return
        if (error) { setError("Could not load puzzle progress."); return }
        setProgress({ index: data?.puzzle_index ?? 0, rating: data?.rating ?? 1000 })
      })
    return () => { active = false }
  }, [])
  if (!progress) return <p role="status">{error || "Loading puzzles…"}</p>
  return <section>
    <p>Puzzle rating · {progress.rating}</p>
    {progress.index < puzzles.length
      ? <Puzzle key={progress.index} index={progress.index}
          advance={rating => setProgress({ index: progress.index+1,rating })} />
      : <p>You solved all {puzzles.length} puzzles in this set.</p>}
  </section>
}

function Puzzle({ index, advance }: { index: number; advance: (rating: number) => void }) {
  const puzzle = puzzles[index]
  const [pgn, setPgn] = useState(() => new Chess(puzzle.fen).pgn())
  const [tree, setTree] = useState<PuzzleTree>(puzzle.tree)
  const [moves, setMoves] = useState<string[]>([])
  const [notice, setNotice] = useState("")
  const [busy, setBusy] = useState(false)

  async function play(move: BoardMove, nextPgn: string) {
    const uci = move.from + move.to + (move.promotion ?? "")
    if (!Object.hasOwn(tree,uci)) {
      setNotice("Try another move.")
      return
    }
    const next = tree[uci]
    if (Object.keys(next).length) {
      const reply = Object.keys(next)[0]
      const board = new Chess()
      board.loadPgn(nextPgn)
      board.move(reply, { strict: false })
      setPgn(board.pgn())
      setTree(next[reply])
      setMoves([...moves,uci,reply])
      setNotice("")
      return
    }
    setBusy(true)
    try {
      const { data } = await client!.auth.getSession()
      const response = await fetch("/api/puzzle", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token ?? ""}` },
        body: JSON.stringify({ index,moves:[...moves,uci] }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error)
      advance(result.rating)
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not save puzzle progress.")
    } finally {
      setBusy(false)
    }
  }

  return <>
    <h2>Puzzle {index+1} · Mate in {puzzle.mate} · {puzzle.fen.includes(" w ") ? "White" : "Black"} to move</h2>
    <Board pgn={pgn} blackSide={puzzle.fen.includes(" b ")} canMove={!busy}
      onMove={(move,next) => void play(move,next)} />
    <p role="status">{notice}</p>
  </>
}
