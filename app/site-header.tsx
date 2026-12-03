import Link from "next/link"

export default function SiteHeader({ signedIn = false }: { signedIn?: boolean }) {
  return <header className="site-header">
    <Link href="/" className="wordmark"><span aria-hidden="true">♞</span> ChessKings</Link>
    {signedIn && <nav aria-label="Site navigation">
      <Link href="/">Play</Link>
      <Link href="/dashboard">Ratings</Link>
    </nav>}
  </header>
}
