import Link from "next/link"

const repository = "https://github.com/Divys0mCS/ChessKings"

export default function SiteFooter() {
  return <footer className="site-footer">
    <div className="footer-columns">
      <div>
        <Link href="/" className="wordmark"><span aria-hidden="true">♞</span> ChessKings</Link>
        <p>Play online, challenge a friend, or solve a puzzle.</p>
      </div>
      <nav aria-label="Footer play links">
        <h2>Play</h2>
        <Link href="/">Lobby</Link>
        <Link href="/puzzles">Puzzles</Link>
        <Link href="/dashboard">Rating dashboard</Link>
      </nav>
      <nav aria-label="Footer project links">
        <h2>Project</h2>
        <a href={repository}>GitHub</a>
        <a href={repository + "/issues/new"}>Report an issue</a>
      </nav>
    </div>
    <div className="footer-bottom">
      <span>© 2026 ChessKings · Built by Divy Srivastava</span>
      <span>Version 1 Release</span>
    </div>
  </footer>
}
