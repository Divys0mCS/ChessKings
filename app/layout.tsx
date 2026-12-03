import type { Metadata } from "next"
import "./style.css"
import SiteFooter from "./site-footer"

export const metadata: Metadata = {
  title: "ChessKings",
  description: "Play chess online, challenge friends, and solve puzzles.",
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}<SiteFooter /></body></html>
}
