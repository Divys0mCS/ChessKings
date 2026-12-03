import { createClient } from "@supabase/supabase-js"
import { puzzles } from "../../puzzle-data"

export async function POST(request: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  const secret = process.env.SUPABASE_SECRET_KEY
  const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1]
  if (!url || !key || !secret) return Response.json({ error: "Puzzle scoring is unavailable." }, { status: 503 })
  if (!token) return Response.json({ error: "Sign in to score puzzles." }, { status: 401 })
  const auth = { persistSession: false, autoRefreshToken: false }
  const { data: { user } } = await createClient(url,key,{auth}).auth.getUser(token)
  if (!user) return Response.json({ error: "Sign in to score puzzles." }, { status: 401 })

  const input = await request.json().catch(() => null)
  const puzzle = Number.isInteger(input?.index) ? puzzles[input.index] : undefined
  let tree = puzzle?.tree
  if (!tree || !Array.isArray(input.moves) || input.moves.length > 5) {
    return Response.json({ error: "Invalid puzzle solution." }, { status: 400 })
  }
  for (const move of input.moves) {
    if (typeof move !== "string" || !Object.hasOwn(tree,move)) {
      return Response.json({ error: "Incorrect puzzle solution." }, { status: 422 })
    }
    tree = tree[move]
  }
  if (Object.keys(tree).length || input.moves.length === 0) {
    return Response.json({ error: "Finish the puzzle first." }, { status: 422 })
  }
  const { data, error } = await createClient(url,secret,{auth}).rpc("record_puzzle", {
    player: user.id, expected_index: input.index,
  })
  if (error) return Response.json({ error: "Could not save puzzle progress." }, { status: 502 })
  if (data === null) return Response.json({ error: "Progress changed. Reload the puzzle." }, { status: 409 })
  return Response.json({ rating: data })
}
