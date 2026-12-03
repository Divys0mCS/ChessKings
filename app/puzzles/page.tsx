"use client"

import { AuthScreen, useSession } from "../account"
import Puzzles from "../puzzles"
import SiteHeader from "../site-header"

export default function PuzzlesPage() {
  const session = useSession()
  return <main>
    <SiteHeader signedIn={Boolean(session)} />
    {session === undefined ? <p>Checking your session…</p> : session ? <>
      <h1>Puzzles</h1>
      <Puzzles key={session.user.id} />
    </> : <AuthScreen />}
  </main>
}
