"use client"

import { Chess } from "chess.js"
import type { Session } from "@supabase/supabase-js"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react"
import { client } from "./supabase"
import Board from "./board"
import { presets, type Variant } from "./rules"

type SavedGame = { id: string; pgn: string; created_at: string; title: string | null; variant: Variant; match_id: string | null }
type Challenge = { id: string; creator_id: string; opponent_id: string | null; public_queue: boolean }
export type LobbyPanel = "create" | "challenge" | "puzzles" | null

export function useSession() {
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  useEffect(() => {
    if (!client) return
    const { data } = client.auth.onAuthStateChange((_event, next) => setSession(next))
    return () => data.subscription.unsubscribe()
  }, [])
  return client ? session : null
}

export function AuthScreen() {
  const [signup, setSignup] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState("")

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!client) return
    const fields = new FormData(event.currentTarget)
    const credentials = { email: String(fields.get("email")).trim(), password: String(fields.get("password")) }
    setBusy(true)
    try {
      const { data, error } = await (signup ? client.auth.signUp({ ...credentials, options: { data: { chess_username: String(fields.get("username")).trim() } } }) : client.auth.signInWithPassword(credentials))
      setNotice(error?.message ?? (data.session ? "Signed in." : "Check your email to confirm your account."))
    } catch {
      setNotice("Could not reach the sign-in server. Try again.")
    } finally {
      setBusy(false)
    }
  }

  return <div className="auth-layout"><div className="auth-art" aria-hidden="true"><span>♞</span><span>♜</span></div>
    <section className="account auth-card">
    <h1>{signup ? "Create an account" : "Sign in"}</h1>
    {!client ? <p>Configure Supabase to sign in.</p> : <>
      <form onSubmit={submit} key={String(signup)}>
        {signup && <label>Username <input name="username" autoComplete="username" pattern="[A-Za-z0-9_]{3,20}" title="3–20 letters, numbers or underscores" required /></label>}
        <label>Email <input name="email" type="email" autoComplete="email" required /></label>
        <label>Password <input name="password" type="password" autoComplete={signup ? "new-password" : "current-password"} required /></label>
        <div className="actions"><button disabled={busy}>{signup ? "Create account" : "Sign in"}</button></div>
      </form>
      <div className="actions">
        <button disabled={busy} onClick={() => { setSignup(value => !value); setNotice("") }}>
          {signup ? "Back to sign in" : "Create an account"}
        </button>
      </div>
      <p role="status">{notice}</p>
    </>}
  </section></div>
}

export function Lobby({ panel, pgn, onLoad, children }: { panel: LobbyPanel; pgn: string; onLoad: (pgn: string) => void; children: ReactNode }) {
  const router = useRouter()
  const [profile, setProfile] = useState<{ username: string; rating: number } | null>(null)
  const [name, setName] = useState("")
  useEffect(() => {
    if (!client) return
    const db = client
    let active = true
    void db.auth.getUser().then(async ({ data: { user } }) => {
      if (!user) return
      const { data } = await db.from("chess_profiles").select("username,rating").eq("id", user.id).single()
      if (active && data) { setProfile(data); setName(data.username) }
    })
    return () => { active = false }
  }, [])
  const [names, setNames] = useState<Record<string, string>>({})
  const [preview, setPreview] = useState<SavedGame | null>(null)
  const [games, setGames] = useState<SavedGame[]>([])
  const [challenges, setChallenges] = useState<Challenge[]>([])
  const [invite, setInvite] = useState("")
  const [notice, setNotice] = useState("")
  const [busy, setBusy] = useState(false)

  const latestRefresh = useRef(0)
  const refresh = useCallback(async (isActive: () => boolean = () => true) => {
    if (!client) return
    const request = ++latestRefresh.current
    const [saved, matches] = await Promise.all([
      client.from("saved_games").select("id,pgn,created_at,title,variant,match_id").order("created_at", { ascending: false }),
      client.from("challenges").select("id,creator_id,opponent_id,public_queue").order("created_at", { ascending: false }).limit(50),
    ])
    if (saved.error || matches.error) throw new Error(saved.error?.message ?? matches.error?.message)
    const ids = [...new Set(matches.data.flatMap(match => [match.creator_id, match.opponent_id]).filter(Boolean))]
    if (ids.length) {
      const { data, error } = await client.from("chess_profiles").select("id,username").in("id", ids)
      if (error) throw new Error(error.message)
      if (!isActive() || request !== latestRefresh.current) return
      setNames(Object.fromEntries(data.map(profile => [profile.id, profile.username])))
    }
    if (!isActive() || request !== latestRefresh.current) return
    setGames(saved.data)
    setChallenges(matches.data)
  }, [])

  useEffect(() => {
    let active = true
    void refresh(() => active).catch(error => { if (active) setNotice(error.message) })
    return () => { active = false }
  }, [refresh])

  async function run(action: () => Promise<void>, reload = true) {
    setBusy(true)
    setNotice("")
    try {
      await action()
      if (reload) await refresh()
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The request failed. Try again.")
    } finally {
      setBusy(false)
    }
  }

  if (!client) return null
  const db = client
  const check = (error: { message: string } | null) => { if (error) throw new Error(error.message) }

  function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    void run(async () => {
      const { data, error } = await db.rpc("start_lobby_game", {
        time_preset: fields.get("preset"), game_variant: fields.get("variant"), find_opponent: panel === "create",
      })
      check(error)
      router.push(`/match/${data}`)
    }, false)
  }

  return <>
    {(panel === "create" || panel === "challenge") && <section className="account game-setup">
      <h2>{panel === "create" ? "Find an opponent" : "Create a private challenge"}</h2>
      <form onSubmit={start}>
        <label>Rules <select name="variant"><option value="standard">Standard chess</option><option value="antichess">Antichess</option></select></label>
        <fieldset className="clock-picker">
          <legend>Time control</legend>
          <div className="clock-tiles">
            {presets.map(([id, format, clock]) => <label className={`clock-tile ${format.toLowerCase()}`} key={id}>
              <input type="radio" name="preset" value={id} defaultChecked={id === "blitz32"} />
              <span><strong>{clock}</strong><small>{format}</small></span>
            </label>)}
          </div>
        </fieldset>
        <div className="actions"><button disabled={busy}>{panel === "create" ? "Find match" : "Generate challenge code"}</button></div>
      </form>
      {panel === "challenge" && <form onSubmit={event => {
        event.preventDefault()
        void run(async () => {
          const id = invite.trim()
          const { data, error } = await db.rpc("accept_challenge", { invite_id: id })
          check(error)
          if (!data) throw new Error("This challenge is unavailable.")
          router.push(`/match/${id}`)
        }, false)
      }}>
        <label>Challenge code <input required value={invite} onChange={event => setInvite(event.target.value)} /></label>
        <div className="actions"><button disabled={busy}>Accept challenge</button></div>
      </form>}
    <p role="status">{notice}</p>
    </section>}
    {children}
    <section className="account">
    <div className="section-heading"><h2>Account activity</h2><Link href="/dashboard">Rating dashboard ↗</Link></div>
    {profile && <>
      <p><strong>{profile.username}</strong> · Rating {profile.rating}</p>
      <details className="profile-settings"><summary>Edit username</summary><form onSubmit={event => {
        event.preventDefault()
        void run(async () => {
          const username = name.trim()
          const { error } = await db.rpc("set_chess_username", { new_name: username })
          if (error?.code === "23505") throw new Error("That username is taken.")
          check(error)
          setProfile({ ...profile, username })
          setNotice("Username updated.")
        }, false)
      }}>
        <label>Username <input value={name} onChange={event => setName(event.target.value)}
          pattern="[A-Za-z0-9_]{3,20}" title="3–20 letters, numbers or underscores" required /></label>
        <div className="actions"><button disabled={busy || name === profile.username}>Update username</button></div>
      </form></details>
    </>}
    <div className="actions">
      <button disabled={busy || !pgn} onClick={() => void run(async () => {
        const { error } = await db.from("saved_games").insert({ pgn })
        if (error?.code === "23505") setNotice("This board is already saved.")
        else { check(error); setNotice("Board saved.") }
      })}>Save practice board</button>
      <button disabled={busy} onClick={() => void run(async () => {})}>Refresh activity</button>
      <button disabled={busy} onClick={() => void run(async () => check((await db.auth.signOut()).error), false)}>Sign out</button>
    </div>
    <div className="activity-lists"><section><h3>Saved games</h3>
    {!games.length && <p className="empty">No saved games yet.</p>}
    {games.length > 0 && <ul className="activity-list">{games.map(game => <li className="actions" key={game.id}>
      <button onClick={() => {
        if (game.match_id) { setPreview(game); return }
        try { new Chess().loadPgn(game.pgn); onLoad(game.pgn) }
        catch { setNotice("This board could not be opened.") }
      }}>{game.title ?? "Practice board"} · {new Date(game.created_at).toLocaleString()}</button>
      <button disabled={busy} onClick={() => void run(async () =>
        check((await db.from("saved_games").delete().eq("id", game.id)).error))}>Delete</button>
    </li>)}</ul>}
    </section><section><h3>Online matches</h3>
    {!challenges.length && <p className="empty">Your online matches will appear here.</p>}
    {challenges.length > 0 && <ul className="activity-list">{challenges.map(match => <li key={match.id}>
      <Link href={`/match/${match.id}`}>{match.opponent_id ? `${names[match.creator_id] ?? "White"} vs ${names[match.opponent_id] ?? "Black"}` : match.public_queue ? "Return to matchmaking" : "Open pending challenge"}</Link>
    </li>)}</ul>}
    </section></div>
    {preview && <section>
      <h3>{preview.title}</h3>
      <div className="actions"><button onClick={() => setPreview(null)}>Close saved board</button></div>
      <Board pgn={preview.pgn} variant={preview.variant} canMove={false} onMove={() => {}} />
    </section>}
    <p role="status">{notice}</p>
    </section>
  </>
}
