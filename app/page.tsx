"use client"

import { useState } from "react"
import { AuthScreen, Lobby, useSession, type LobbyPanel } from "./account"
import Board from "./board"
import Puzzles from "./puzzles"
import SiteHeader from "./site-header"

export default function Home() {
  const session = useSession()
  return <main>
    <SiteHeader signedIn={Boolean(session)} />
    {session === undefined ? <p>Checking your session…</p> : session ? <HomeLobby key={session.user.id} /> : <AuthScreen />}
  </main>
}

const gameOptions = [
  { id: "create", title: "Create game", detail: "Find an online opponent", icon: "♞" },
  { id: "challenge", title: "Challenge", detail: "Invite a friend with a code", icon: "♜" },
  { id: "puzzles", title: "Puzzles", detail: "Solve tactical positions", icon: "♛" },
] as const

function HomeLobby() {
  const [panel, setPanel] = useState<LobbyPanel>(null)
  const [pgn, setPgn] = useState("")
  const [boardKey, setBoardKey] = useState(0)

  function replaceBoard(nextPgn: string) {
    setPgn(nextPgn)
    setBoardKey(key => key + 1)
    setPanel(null)
  }

  return <>
    <section className="lobby-intro"><h1>Play chess</h1></section>
    <nav className="game-options" aria-label="Game options">
      {gameOptions.map(option => <button key={option.id} type="button"
        className={`game-option ${option.id}`} aria-expanded={panel === option.id}
        onClick={() => setPanel(panel === option.id ? null : option.id)}>
        <span className="option-icon" aria-hidden="true">{option.icon}</span>
        <span><strong>{option.title}</strong><small>{option.detail}</small></span>
      </button>)}
    </nav>
    <Lobby panel={panel} pgn={pgn} onLoad={replaceBoard}>
    {panel === "puzzles" ? <Puzzles /> : <>
      <div className="section-heading"><h2>Practice board</h2><span>Unrated</span></div>
      <Board key={boardKey} pgn={pgn} onMove={(_, next) => setPgn(next)} onReset={() => replaceBoard("")} />
    </>}
    </Lobby>
  </>
}
