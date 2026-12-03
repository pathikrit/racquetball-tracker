# Racquetball Tracker

An installable web app (PWA) that picks fair, random lineups for 2v2 racquetball. It records results in a Google Sheet and totals the daily, monthly and yearly stats from them.

**App:** https://vtlinh.github.io/racquetball-tracker/
**Sheet:** [2v2 Lineup Stats](https://docs.google.com/spreadsheets/d/109RhqZoesws9rdQiX4wP1U4RWSdd_4pGlFx_hef0e7s/edit)

## How lineups are picked

- Tap a player's name to include them in the lineup or leave them out (default roster: Rick, Leo, Linh, Nate, Doug). Anyone can join or leave mid-day, and the teams are reshuffled when they do.
- When the Eastern Time date changes, the players who are still here are dealt a new lineup. Yesterday's teams do not carry over.
- **5 players:** 2v2 with one sitting out. At the start the sitter is random. After a result, the sitter comes from the losing team: whoever has played the most today (ties are broken randomly). The previous sitter always comes back in.
- **4 players:** 2v2, nobody sits out.
- **3 players:** cut-throat (one winner). **2 players:** 1v1.
- **The winning pair is never teamed together in the next match.** Among the remaining options, the split with the fewest repeat teammates today is picked, so pairings spread out.
- **Manual overrides:** tap a name on the court, then tap another name to swap them (works between teams and the "Out" players). The coffee cup beside a name sits that player out, and more than one player can sit. Tap the cup again to bring them back while the court has room for them. An override applies to that match only.
- **Changing who sits out always reshuffles the teams**, so the player coming in doesn't just take the old spot. A swap that would put the last winning pair on the same team is refused, so that rule holds for manual changes too.
- The shuffle button re-splits the current players into a different legal pairing. On a two-team court a ball travels between the teams. Its color holds on green, blue, violet, pink, red, and black for 2 seconds each, then eases into the next over 1 second. It stops on the inner edge of each side's names and rebounds off the top and bottom walls. On a triple the court lines match a two-team court. The three names stack A–Z in the center of the left section, with the trophy to the left of each name, and the ball bounces from the right edge of the names to the right wall. On a doubles side the two names are A–Z as well.

## Results by day

- Every result is saved under its date as soon as you tap the trophy beside a team. There's no end-of-day step: each day's match rows in the sheet are rewritten automatically whenever that day changes.
- The day picker at the top (‹ Today ›) chooses which day new results go to. Today is the Eastern Time date, so an evening game stays on that day. The arrows move between days that already have results, skipping empty ones, and the forward arrow can come back to today when today has no games yet. They stop at the first day with results and do not open a future day. Tap the date to jump to a day from that first result through today, including one with no games yet. A past day is shown in gold.
- Below the All/Year/Month stats, results are grouped by day, newest day first and newest result first. Only today starts expanded. Opening a day collapses the others, so one day is open at a time. Each result is the time it was recorded, in Eastern Time, as `HH:MM`, the winning side, then `beat` and the other side. When that does not fit, the line breaks at `beat` and the other side moves to the next line together. The score change sits beside each name, green for a gain (`+3` in singles, `+2` in doubles, `+4` in a triple) and orange for a loss (`-3` in singles, `-2` in doubles or a triple). Each day shows every player's score, colored from orange at the lowest to green at the highest. Use ⇄ to change a result's winner and × to delete it.
- Singles score +3 for the winner and −3 for the loser. Doubles score +2 for each winner and −2 for each loser. A triple scores +4 for the winner and −2 for each of the other two. Sitting out does not change the score. The amounts are on the sheet's `Scoring` tab. Change a cell and the app uses it the next time it syncs. The info icon beside Score opens a short note. Its first line is the order from the hardest win to the easiest: Triples > Singles > Doubles. Below it is a numbered list of the three games, each name in bold, with the points for a win in green and for a loss in orange, the same colors as the score changes in the results.
- 👑 goes to the day's highest score and 💩 to the lowest. A tie for either gets nobody. On the player row the mark sits above that player's name. In a day's history it sits beside the name. Only a player who played at least one game can receive one.

## Buttons

| Icon                       | Action                                                                                                                                                         |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Trophy (beside the names)  | That team or player won, recorded on the day shown at the top, with the real time of the tap (`HH:MM` Eastern Time). The next lineup is picked automatically.  |
| Undo                       | Reverts the last change to results: a win, a changed winner or a deleted result. Check-ins, sit-outs, swaps and shuffles aren't undone.                        |
| Redo                       | Puts back the last undone result change. It appears only after an undo, and a new result clears it.                                                            |
| Shuffle                    | Re-split the teams.                                                                                                                                            |
| ‹ date ›                   | Move between days that have results. Tap the date to jump to any day.                                                                                          |
| Player name                | Include that player in the lineup, or leave them out.                                                                                                          |
| Coffee cup (beside a name) | Sit that player out, or bring them back. Several players can sit at once.                                                                                      |
| All / Year / Month, arrows | Stats for all time, a year, or a month, with that period's results by day. Opens on All, and remembers the last choice on this device. All has no period label and no arrows. Year and month arrows stop at the first period with results and at the current year or month. |
| Utensils                   | Edit the restaurant list. The line under the court is the place for that game day: the name in bold, then the cuisine in smaller dim type, like the win percents. Tap the name to open it in Google Maps. The arrows on either side step through the other places and wrap around, and a place reached that way has a dim icon. Moving to another day returns to that day's place. The built-in rotation is Viva Margarita, then Lulu, then Old Bukhara only when Doug and Nate are both out, then the next of Obaltan, The Kalbi, and Cast Iron Pot in Fairview, then ReBar only when Nate is out. A day with no games does not take a turn. Removing a place asks first and deletes its row. The list is the sheet's `Restaurants` tab, where the cuisine, the order, and who has to be out for a place can be edited. The plus button searches within 30 miles of 24 Hour Fitness at 260 Route 4 in Paramus. |
| WhatsApp                   | Opens the group chat.                                                                                                                                          |
| GitHub                     | Opens the commit the published site was built from. A local copy opens this repository.                                                                        |
| Read only                  | Hides the edit buttons, the Out row, and the player names, and ignores writes: wins, swaps, sit-outs, check-ins, shuffles, undo, redo, result edits, and the restaurant list. Tap it again and choose Yes to exit read-only mode. The choice is remembered on this device. |

The title sits at the left of the top row, and WhatsApp and GitHub sit at the right. The day arrows and the undo, redo, shuffle, and read-only buttons sit on the row below.

Each day in the results shows the score. The stats table has Singles, Doubles, Triples, Total, and Score. A mode cell is wins over games played, with the win percent in smaller dim type, such as `2/3 (67%)`. Total is the same for every game. A column with no games stays a dash and sorts last in either direction. The table never scrolls sideways. On a narrow screen the type and spacing tighten first, and if the table is still too wide each percent moves under its record. The table opens sorted by Score, higher first. Tapping Player lists Z–A, and tapping it again returns to A–Z. On Singles, Doubles, Triples, Total, and Score, a tap from another column puts the higher value on top, the next tap reverses it, and a further tap returns to A–Z. Mode columns and Total use the win percent for that order. Score already opens higher first, so the next tap on Score reverses it. A down arrow marks higher-first, and an up arrow marks the reverse on those columns.

## Google Sheet storage

The sheet is the database, and it has five tabs. The app does every calculation itself: day, month, and year totals, win percents, scores, and the dinner rotation all come from these rows.

- `Players`: the roster, one name per row.
- `Matches`: the log of every match, keyed by date. The Time column is Eastern Time (24-hour).
- `Scoring`: points for one player. The columns are Game, Each winner, and Each loser. The rows are `triples`, `singles`, and `doubles`. The winners and losers on a court sum to zero. The app reads this tab.
- `Restaurants`: the dinner list. The columns are Name, Cuisine, Preferences, and Address. The row order is the rotation, and places that share a cuisine take turns on one step. A preference of `Without Doug, Nate` keeps a place out unless every player it names is missing. Any other text there is a note. Address is what Google Maps opens with the name. Edit, reorder, add, or delete rows here, and the app follows on its next sync. An empty tab is filled with the built-in list.
- `State`: all results by day, the live lineup, and the undo and redo history (managed by the app). This is how several phones share the same session.

After changing [`apps-script/Code.gs`](apps-script/Code.gs), paste it into the sheet's Apps Script editor and deploy a new version of the existing web app, so the URL stays the same. Run `simplifySheet` once from that editor to rename `Score` to `Scoring`, create `Restaurants`, and delete every other tab (`Days`, `Monthly`, `Yearly`). Until the script is redeployed the app keeps working: it reads `Score`, still sends the day rows that script expects, and keeps restaurant edits on the phone that made them.

Google doesn't allow anonymous writes to a sheet through its API, even when the sheet is world-editable. The app talks to an Apps Script web app bound to the sheet ([`apps-script/Code.gs`](apps-script/Code.gs)). Its URL is fixed in [`js/config.js`](js/config.js).

The device caches the last state, so the app works offline. Changes made offline are sent to the sheet when the connection returns.

## Development

No build step: static HTML, CSS and ES modules.

```bash
npm test         # lineup rules + sheet sync (runs apps-script/Code.gs against an in-memory sheet)
npm run serve    # http://localhost:8080
npm run icons    # regenerate PNG icons
node tests/mock-api-server.mjs   # local stand-in for the Apps Script API on :8081
```

Pushing to `main` runs the tests and publishes the site to the `gh-pages` branch (GitHub Pages). Merge a finished pull request into `main` once its tests pass. That merge is what publishes the site. A newer request steers the work and does not drop one already made. Finish each request and merge it.

GitHub Pages has to be switched on once by a repo admin: **Settings → Pages → Build and deployment → Source: Deploy from a branch**, then pick **`gh-pages`** and **`/ (root)`** and save. The app is then live at https://vtlinh.github.io/racquetball-tracker/ and updates on every push to `main`.
