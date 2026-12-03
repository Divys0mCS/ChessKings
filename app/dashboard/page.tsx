"use client"

import SiteHeader from "../site-header"
import { useEffect, useState } from "react"
import { useSession } from "../account"
import { client } from "../supabase"

const pools = { standard: "Standard Chess", hyper: "Hyperchess", antichess: "Antichess", puzzle: "Puzzles" }
type Pool = keyof typeof pools
type Point = { pool: Pool; rating: number; played_at: string }

export default function Dashboard() {
  const session = useSession()
  const [pool, setPool] = useState<Pool>("standard")
  const [ratings, setRatings] = useState<Partial<Record<Pool, number>>>({})
  const [points, setPoints] = useState<Point[]>([])
  const [notice, setNotice] = useState("")
  const id = session?.user.id
  useEffect(() => {
    if (!id || !client) return
    const db = client
    let active = true
    void Promise.all([
      db.from("rating_pools").select("pool,rating"),
      db.from("rating_history").select("pool,rating,played_at").eq("pool",pool).order("id",{ascending:false}).limit(120),
    ]).then(([scores, history]) => {
      if (!active) return
      if (scores.error || history.error) { setNotice("Could not load ratings."); return }
      setNotice("")
      setRatings(Object.fromEntries(scores.data.map(row => [row.pool, Math.round(row.rating)])))
      setPoints(history.data.reverse())
    })
    return () => { active = false }
  }, [id,pool])
  return <main>
    <SiteHeader signedIn={Boolean(session)} />
    <h1>Rating dashboard</h1>
    {session === undefined ? <p>Checking your session…</p> : !id ? <p>Sign in to view your ratings.</p> :
      <section className="account">
        <div className="actions">
          {(Object.keys(pools) as Pool[]).map(item => <button key={item} aria-pressed={item === pool} onClick={() => setPool(item)}>
            {pools[item]} · {ratings[item] ?? 1000}
          </button>)}
        </div>
        <h2>{pools[pool]} rating over time</h2>
        <p role="status">{notice}</p>
        <RatingChart points={points.filter(point => point.pool === pool)} />
      </section>}
  </main>
}

function RatingChart({ points }: { points: Point[] }) {
  if (points.length < 2) return <p>Rating history appears after your first rated result.</p>
  const scores = points.map(p => p.rating)
  const min = Math.min(...scores)-5
  const max = Math.max(...scores)+5
  const first = Date.parse(points[0].played_at)
  const last = Date.parse(points.at(-1)!.played_at)
  const x = (point: Point,index: number) => 50 + 550*(last===first ? index/(points.length-1) : (Date.parse(point.played_at)-first)/(last-first))
  const y = (score: number) => 158 - 145*(score-min)/(max-min)
  const ticks = [min,Math.round((min+max)/2),max]
  return <figure className="rating-chart">
    <svg viewBox="0 0 620 185" role="img" aria-label={`Rating from ${scores[0]} to ${scores.at(-1)} over ${points.length} entries`}>
      {ticks.map(tick => <g key={tick}><text x="3" y={y(tick)+4}>{tick}</text><line x1="45" x2="600" y1={y(tick)} y2={y(tick)} /></g>)}
      <polyline fill="none" stroke="var(--teal)" strokeWidth="2.5" points={points.map((p,i)=>`${x(p,i)},${y(p.rating)}`).join(" ")} />
      {points.map((p,i)=><circle key={i} cx={x(p,i)} cy={y(p.rating)} r="3" fill="var(--teal)">
        <title>{new Date(p.played_at).toLocaleString()} · {p.rating}</title>
      </circle>)}
    </svg>
    <figcaption>{new Date(first).toLocaleDateString()} – {new Date(last).toLocaleDateString()}</figcaption>
  </figure>
}
