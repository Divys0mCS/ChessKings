"use client"

import { createGame, presets, type Variant } from "../../rules"
import SiteHeader from "../../site-header"
import { useRouter } from "next/navigation"
import { use, useEffect, useMemo, useState } from "react"
import type { Session } from "@supabase/supabase-js"
import Board, { type BoardMove } from "../../board"
import { client } from "../../supabase"

type Match = {
  creator_id: string
  opponent_id: string | null
  pgn: string
  version: number
  variant: Variant
  preset: string | null
  public_queue: boolean
  white_ms: number | null
  black_ms: number | null
  turn_started_at: string | null
  result: "white" | "black" | "draw" | null
  finish_reason: "board" | "timeout" | "resign" | "draw" | null
  offer: "draw" | "takeback" | null
  offer_by: string | null
  revision: number
  white_delta: number | null
  black_delta: number | null
}

type Profile = { id: string; username: string; rating: number }

export default function MatchPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const [session, setSession] = useState<Session | null | undefined>(undefined)

  useEffect(() => {
    if (!client) return
    const { data } = client.auth.onAuthStateChange((_event, next) => setSession(next))
    return () => data.subscription.unsubscribe()
  }, [])

  return <main>
    <SiteHeader signedIn={Boolean(session)} />
    <h1>Online chess</h1>
    {session ? <OnlineBoard key={`${id}:${session.user.id}`} id={id} session={session} /> :
      <p>{client && session === undefined ? "Checking your session…" : "Sign in from the home page to open this match."}</p>}
  </main>
}

function OnlineBoard({ id, session }: { id: string; session: Session }) {
  const router = useRouter()
  const [now, setNow] = useState(0)
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [match, setMatch] = useState<Match | null>(null)
  const [readError, setReadError] = useState("")
  const [moveError, setMoveError] = useState("")
  const [sending, setSending] = useState(false)

  useEffect(() => {
    setNow(Date.now())
    const tick = window.setInterval(() => setNow(Date.now()), 150)
    return () => window.clearInterval(tick)
  }, [])

  useEffect(() => {
    if (!client) return
    const db = client
    let active = true
    let reading = false
    const refresh = async () => {
      if (reading || !active) return
      reading = true
      try {
        const { data, error } = await db.from("challenges")
          .select("creator_id,opponent_id,pgn,version,variant,preset,public_queue,white_ms,black_ms,turn_started_at,result,finish_reason,white_delta,black_delta,offer,offer_by,revision").eq("id", id).maybeSingle()
        if (!active) return
        if (error) throw error
        setReadError(data ? "" : "This match is unavailable.")
        setMatch(current => data && current && current.revision > data.revision ? current : data)
      } catch {
        if (active) setReadError("Could not load the match. Retrying…")
      } finally {
        reading = false
      }
    }
    const channel = db.channel(`match:${id}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "challenges", filter: `id=eq.${id}` },
        () => void refresh())
      .subscribe(status => { if (status === "SUBSCRIBED") void refresh() })
    void refresh()
    const interval = window.setInterval(() => void refresh(), 4000)
    return () => {
      active = false
      window.clearInterval(interval)
      void db.removeChannel(channel)
    }
  }, [id])

  const whiteId = match?.creator_id
  const blackId = match?.opponent_id
  const result = match?.result
  useEffect(() => {
    if (!client || !whiteId || !blackId) return
    let active = true
    void client.rpc("match_identities", { match_id: id })
      .then(({ data }) => { if (active && data) setProfiles(data) })
    return () => { active = false }
  }, [id, whiteId, blackId, result])

  const record = match?.pgn ?? ""
  const variant = match?.variant
  const game = useMemo(() => createGame(record, variant), [record, variant])
  const boardEnded = game.isGameOver()
  const version = match?.version
  const started = match?.turn_started_at
  const remaining = version === undefined ? null : version % 2 === 0 ? match?.white_ms : match?.black_ms
  useEffect(() => {
    if (!started || remaining == null || result || boardEnded || version === undefined) return
    const deadline = Date.parse(started) + remaining
    let active = true
    let inFlight = false
    const timer = window.setInterval(async () => {
      if (inFlight || Date.now() < deadline) return
      inFlight = true
      try {
        const response = await fetch("/api/move", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
          body: JSON.stringify({ id, version, timeout: true }),
        })
        if (active && response.ok) {
          const data = await response.json()
          if (active) setMatch(current => current && current.revision < data.revision ? { ...current, ...data } : current)
        }
      } catch {
        // A reconnect resumes the existing clock and retries the claim.
      } finally {
        inFlight = false
      }
    }, 1200)
    return () => { active = false; window.clearInterval(timer) }
  }, [id, version, started, remaining, result, boardEnded, session.access_token])

  async function submit(move: BoardMove | { action: string }) {
    if (!match || sending) return
    setSending(true)
    setMoveError("")
    try {
      const response = await fetch("/api/move", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ ...move, id, version: match.version, revision: match.revision }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error ?? "Could not save the move.")
      setMatch(current => current && current.revision < data.revision
        ? { ...current, ...data } : current)
    } catch (error) {
      setMoveError(error instanceof Error ? error.message : "Could not save the move.")
    } finally {
      setSending(false)
    }
  }

  async function cancel() {
    if (!client) return
    setSending(true)
    try {
      const { data, error } = await client.rpc("cancel_waiting_game", { match_id: id })
      if (error) throw new Error(error.message)
      if (data) router.push("/")
    } catch (error) {
      setMoveError(error instanceof Error ? error.message : "Could not cancel.")
    } finally {
      setSending(false)
    }
  }

  if (!match) return <p role="status">{readError || "Loading match…"}</p>
  const preset = presets.find(([key]) => key === match.preset)
  const label = [match.variant === "antichess" ? "Antichess" : "Standard chess", ...(preset ? preset.slice(1) : ["Untimed"])].join(" · ")
  if (!match.opponent_id) return <section className="account">
    <p>{label}</p>
    <p role="status">{moveError || readError || (match.public_queue ? "Waiting for a matching opponent…" : "Waiting for your opponent to accept…")}</p>
    {!match.public_queue && <label>Share this challenge code
      <input readOnly value={id} onFocus={event => event.target.select()} />
    </label>}
    {match.creator_id === session.user.id && <div className="actions">
      <button disabled={sending} onClick={() => void cancel()}>Cancel</button>
    </div>}
  </section>

  const blackSide = session.user.id === match.opponent_id
  const whiteTurn = game.turn() === "w"
  const yourTurn = whiteTurn !== blackSide
  const ended = Boolean(match.result) || boardEnded
  const elapsed = match.turn_started_at && !ended && now ? Math.max(0, now - Date.parse(match.turn_started_at)) : 0
  const white = match.white_ms === null ? null : Math.max(0, match.white_ms - (whiteTurn ? elapsed : 0))
  const black = match.black_ms === null ? null : Math.max(0, match.black_ms - (whiteTurn ? 0 : elapsed))
  const expired = !ended && (whiteTurn ? white : black) === 0

  function playerPanel(side: "white" | "black") {
    const isWhite = side === "white"
    const profile = profiles.find(item => item.id === (isWhite ? match?.creator_id : match?.opponent_id))
    const time = isWhite ? white : black
    const delta = isWhite ? match?.white_delta : match?.black_delta
    return <div className={`player-strip ${!ended && isWhite === whiteTurn ? "active" : ""}`}>
      <div><strong>{profile?.username ?? (isWhite ? "White" : "Black")}</strong>
        <small>{isWhite ? "White" : "Black"}{profile ? ` · ${profile.rating}` : ""}{delta != null ? ` (${delta >= 0 ? "+" : ""}${delta})` : ""}</small></div>
      {time !== null && <span className="clock">{clock(match?.finish_reason === "timeout" && isWhite === whiteTurn ? 0 : time)}</span>}
    </div>
  }

  const incoming = match.offer && match.offer_by !== session.user.id
  const winner = match.result === "white" ? "White" : "Black"

  async function save() {
    if (!client) return
    setSending(true)
    try {
      const { data, error } = await client.rpc("save_online_match", { game_id: id })
      setMoveError(error?.message ?? (data ? "Game saved." : "This game is already saved."))
    } finally {
      setSending(false)
    }
  }

  return <>
    <p>{label} · You play {blackSide ? "Black" : "White"}.</p>
    <p role="status">{moveError || readError || (sending ? "Saving move…" : "")}</p>
    <div className="actions">
      {!ended && !expired && <>
        <button disabled={sending || Boolean(match.offer) || yourTurn || !game.history().length}
          onClick={() => void submit({ action: "takeback" })}>Request takeback</button>
        <button disabled={sending || Boolean(match.offer)} onClick={() => void submit({ action: "draw" })}>Offer draw</button>
        <button disabled={sending} onClick={() => {
          if (window.confirm("Resign this match?")) void submit({ action: "resign" })
        }}>Resign</button>
        {incoming && <>
          <button disabled={sending} onClick={() => void submit({ action: "accept" })}>Accept {match.offer}</button>
          <button disabled={sending} onClick={() => void submit({ action: "decline" })}>Decline</button>
        </>}
      </>}
      {ended && match.pgn && <button disabled={sending} onClick={() => void save()}>Save game</button>}
    </div>
    {!ended && match.offer && <p role="status">{incoming ? "Opponent offered" : "Waiting for a response to"} a {match.offer}.</p>}
    <Board pgn={match.pgn} canMove={yourTurn && !sending && !readError && !expired && !ended} blackSide={blackSide}
      variant={match.variant}
      opponentPanel={playerPanel(blackSide ? "white" : "black")} playerPanel={playerPanel(blackSide ? "black" : "white")}
      statusOverride={match.finish_reason === "timeout" ? `Time expired. ${match.result === "white" ? "White" : "Black"} wins.`
        : match.finish_reason === "resign" ? `${winner} wins by resignation.`
        : match.finish_reason === "draw" ? "Draw by agreement."
        : expired ? "Time expired. Confirming the result…" : undefined}
      onMove={move => void submit(move)} />
  </>
}

function clock(ms: number) {
  const seconds = Math.ceil(ms / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`
}
