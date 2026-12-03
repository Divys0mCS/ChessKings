# ChessKings

ChessKings starts with two-player chess on one device. The app uses Next.js, React, TypeScript and chess.js.

## Run locally

Use Node.js 24.

```sh
npm ci
npm run dev
```

Open http://localhost:3000. Select a piece, then a highlighted destination. The board supports pawn promotion, move history, flipping the board and starting a new game. Refreshing the page resets the game.

## Production build

```sh
npm run build
npm start
```


## Enable accounts and private challenges

1. Create a Supabase project. Run the SQL in `supabase/migrations/202612030001_accounts.sql` once in the SQL Editor.
2. Copy `.env.example` to `.env.local`. Set the project URL and publishable key from Supabase. Keep private server keys out of browser variables.
3. Set the Supabase Auth Site URL to your app URL, such as `http://localhost:3000` for local development. Restart the app. For a deployment, set the same public variables in the hosting environment before building.
4. Register two accounts in separate browser profiles and confirm their emails if required. From the first account, create a challenge and copy its code. Accept the code from the second account, then reload account activity in the first.
5. Make a move, save the board, refresh, sign in if needed, and select **Load account activity** then **Open game**. A different account should see its own saved boards only.

An accepted challenge records both players and opens a private match.

## Enable online matches in v0.3.0

1. If v0.2.0 is already set up, apply only `supabase/migrations/202612030002_online_matches.sql` in your project's SQL Editor. For a fresh project, apply both migrations in filename order.
2. In the Supabase dashboard, open **Settings → API Keys** and create or copy a secret key (`sb_secret_…`). Add it to the existing local `.env.local` as `SUPABASE_SECRET_KEY`. Keep this key server-side and out of Git, chat and screenshots.
3. Restart Next.js. In two separate browser profiles, sign in with different accounts. Create and accept a private challenge, then select **Load account activity → Open match** in both profiles.
4. The creator plays White. Play a move in each profile and confirm the other board updates. Refresh either match page to verify that the position and move history persist.

Matches are untimed. Realtime delivers updates, and the match page checks the database every four seconds as a fallback.

## Upgrade to v0.4.0

1. If v0.3.0 already works, apply only `supabase/migrations/202612030003_lobby.sql` in the Supabase SQL Editor. Keep your existing `.env.local` beside `package.json`.
2. Run `npm ci` and restart `npm run dev`.
3. Sign in with two accounts in separate browser profiles. Under **Create game**, choose the same rules and clock in both profiles to pair. Under **Challenge**, generate a code and accept it from the second account. The private clock starts on acceptance.
4. Play a move on each side and refresh to check the position and clocks. The database enforces expiration when processing a move. This release treats a timeout as a loss.

The practice board and two mate-in-one puzzles are unscored. Each account can keep up to 10 practice saves. Delete one to free a slot. Existing saves and online match records are retained separately.

Antichess uses [chessops](https://github.com/niklasf/chessops), a GPL-3.0-or-later dependency. See `CHESSOPS-LICENSE.txt`.

## Upgrade to v0.5.0

Apply only `supabase/migrations/202612030004_ratings.sql` to an existing v0.4.0 project. Keep the same local environment variables, run `npm ci`, and restart the app. Existing accounts receive generated handles and can choose a username in Account activity. New accounts start at 1000. New online matches are rated, and matches created before this migration are unrated.

Rating starts with an Elo expectation using K=32. For a standard-chess upset after at least two half-moves, ChessKings compares both players' current average move scores with their own running averages from measured rated games. Five neutral games seed the averages. Score estimates immediate material exposed to the opponent after each move, discounted by material captured on that move. The resulting adjustment multiplier is capped at 0.8–1.2. It is a lightweight tactical heuristic. Antichess uses base Elo. Ratings settle once per match, including timeouts confirmed by the database.

## Upgrade to v0.6.0

Apply only `supabase/migrations/202612030005_dashboard.sql` to an existing v0.5.0 project. Keep your existing `.env.local`, run `npm ci`, and restart with `npm run dev`. On a fresh project, apply all migrations in filename order.

- Online players can request to undo their last move, offer a draw, or resign. Accepting a takeback switches the turn back and keeps elapsed clock time spent. Draws and takebacks require the opponent to accept.
- **Load account activity** shows player names for paired games. Use **Save game** after finishing a match to retain a named replay. Adding an eleventh distinct save removes the three oldest saves for that account. Practice boards have their own label.
- The dashboard has Standard Chess, Hyperchess (standard Hyperbullet), Antichess, and Puzzles. Existing v0.5 ratings carry into the Standard pool with fresh Glicko-2 uncertainty. Other pools start at 1000. Each rated match is one Glicko-2 period, with initial deviation 350, initial volatility 0.06, and tau 0.5. Puzzle ratings use solve points.
- The puzzle catalog has five puzzles each at mate in one, two, and three. A solved puzzle advances immediately. Progress is saved per account and the catalog ends after puzzle 15.

## Upgrade to v0.7.0

Keep the existing `.env.local`, run `npm ci`, and restart the app. The UI update uses the v0.6.0 database schema.

## Version 1 Release

The site footer includes shortcuts to the lobby, puzzles, ratings, and the project on GitHub. Upgrading from v0.7.0 uses the same Supabase schema and environment variables.
