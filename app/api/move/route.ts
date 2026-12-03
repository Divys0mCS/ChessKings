import { createClient } from "@supabase/supabase-js"
import { Chess } from "chess.js"
import { createGame } from "../../rules"

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
const actions = ["resign", "draw", "takeback", "accept", "decline"]
const square = /^[a-h][1-8]$/
const fail = (error: string, status: number) => Response.json({ error }, { status })

export async function POST(request: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  const secret = process.env.SUPABASE_SECRET_KEY
  if (!url || !key || !secret) return fail("Online play is unavailable. Check the server configuration.", 503)

  const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1]
  if (!token) return fail("Sign in to play.", 401)
  const input = await request.json().catch(() => null)
  if (!input || typeof input.id !== "string" || !uuid.test(input.id) ||
    !Number.isSafeInteger(input.version) || input.version < 0 ||
    (input.action !== undefined && !actions.includes(input.action)) ||
    (input.timeout !== true && !input.action && (typeof input.from !== "string" || !square.test(input.from) ||
    typeof input.to !== "string" || !square.test(input.to) ||
    (input.promotion !== undefined && !["q", "r", "b", "n", "k"].includes(input.promotion))))) {
    return fail("Invalid move request.", 400)
  }

  const auth = { persistSession: false, autoRefreshToken: false }
  const player = createClient(url, key, { auth, global: { headers: { Authorization: `Bearer ${token}` } } })
  const { data: { user }, error: authError } = await player.auth.getUser(token)
  if (authError || !user) return fail("Sign in to play.", 401)

  const { data: match, error: readError } = await player.from("challenges")
    .select("creator_id,opponent_id,pgn,version,variant,result,offer,offer_by,revision").eq("id", input.id).maybeSingle()
  if (readError) return fail("Could not read the match.", 502)
  if (!match?.opponent_id) return fail("Match unavailable.", 404)
  if (match.version !== input.version || (input.action && match.revision !== input.revision)) return fail("The board changed. Try again.", 409)

  if (match.result) return fail("The game has ended.", 409)
  const game = createGame(match.pgn, match.variant)
  const whiteTurn = game.turn() === "w"
  const currentPlayer = whiteTurn ? match.creator_id : match.opponent_id
  if (game.isGameOver()) return fail("The game has ended.", 409)
  let changes: Record<string, unknown>
  if (input.timeout === true) {
    changes = { result: whiteTurn ? "black" : "white", finish_reason: "timeout" }
  } else if (input.action) {
    const clear = { offer: null, offer_by: null }
    switch (input.action) {
      case "resign":
        changes = { ...clear, result: user.id === match.creator_id ? "black" : "white", finish_reason: "resign" }
        break
      case "draw":
      case "takeback":
        if (match.offer) return fail("Respond to the current offer first.", 409)
        if (input.action === "takeback" && (!game.history().length || currentPlayer === user.id)) {
          return fail("You can only ask to undo your last move.", 409)
        }
        changes = { offer: input.action, offer_by: user.id }
        break
      case "accept":
      case "decline":
        if (!match.offer || match.offer_by === user.id) return fail("There is no opponent offer to answer.", 409)
        changes = clear
        if (input.action === "accept" && match.offer === "draw") {
          changes = { ...clear, result: "draw", finish_reason: "draw" }
        } else if (input.action === "accept") {
          const record = rewind(match.pgn, match.variant)
          changes = { ...clear, pgn: record, version: match.version + 1 }
        }
        break
      default:
        return fail("Unknown action.", 400)
    }
  } else {
    if (currentPlayer !== user.id) return fail("Wait for your turn.", 403)
    let record: string
    try {
      record = game.move({ from: input.from, to: input.to, promotion: input.promotion })
    } catch {
      return fail("That move is illegal.", 422)
    }
    const result = game.result()
    changes = { pgn: record, version: match.version + 1, result, finish_reason: result ? "board" : null,
      offer: null, offer_by: null }
  }

  const writer = createClient(url, secret, { auth })
  const { data: saved, error: writeError } = await writer.from("challenges")
    .update({ ...changes, revision: match.revision + 1 }).is("result", null)
    .eq("id", input.id).eq("version", match.version).eq("revision", match.revision)
    .eq("creator_id", match.creator_id).eq("opponent_id", match.opponent_id)
    .select("pgn,version,white_ms,black_ms,turn_started_at,result,finish_reason,white_delta,black_delta,offer,offer_by,revision").maybeSingle()
  if (writeError?.code === "CK003") return fail("The clock is still running.", 409)
  if (writeError?.code === "CK001") return fail("Time expired.", 409)
  if (writeError) return fail("Could not save the move.", 502)
  if (!saved) return fail("The board changed. Try again.", 409)
  return Response.json(saved)
}


function rewind(record: string, variant: string) {
  if (variant === "antichess") return record.split(" ").slice(0,-1).join(" ")
  const game = new Chess()
  game.loadPgn(record)
  game.undo()
  return game.history().length ? game.pgn() : ""
}
