# Agent

## How to work

When a change is done and the tests pass, squash-merge the pull request into `main` in that same turn. The site publishes from that branch.

A new message steers the work. It does not drop a request already made. Finish every request, including one that was in progress when a newer message arrived, and merge it. Do not leave it only in a stash or an uncommitted edit.

## What this is

A page for a weekly racquetball group. It picks who plays next, records who won, shows the standings, and picks where to eat afterward. A Google Sheet is the database, and the page does every calculation.

| Path | What it is |
| --- | --- |
| `index.html` | The whole app: styles and libraries from CDNs, the rules, and the page. |
| `apps-script/Code.gs` | The script pasted into the sheet. It is the only way the page changes the sheet. |
| `tests/rules.test.mjs` | Unit tests for the rules: scoring, the lineup, and dinner. |
| `.github/workflows/pages.yml` | The `Publish` workflow. Runs the tests and builds the site on every pull request and every push to `main`, and on `main` also publishes `_site/` to the `gh-pages` branch. |

## Commands

```sh
npm test      # node --test, no install needed
npm run dev   # browser-sync on http://localhost:3000, reloads when index.html is saved
npm run site  # writes _site/index.html with the commit hash filled in
```

`npm run dev` opens `/?api=`, which reads the public sheet and cannot change it. It runs with `--no-ghost-mode`, because browser-sync otherwise repeats one open browser's clicks in every other one. Never point a local page at the live script. To try changes to the sheet, deploy the script on a copy of the sheet and open `/?api=<that /exec URL>`.

## Rules for the code

- Keep the app in `index.html`. There is no build step, no bundler, and no second source file.
- Load every library from a CDN at an exact version, such as `19.3.1`. Never a range and never `latest`. The versions are in the `<link>` tags and the import map at the top of `index.html`.
- Use a library before writing code: Astryx for every component and all layout, Font Awesome for every icon, Motion for animation, luxon for dates, lodash for collections, SWR for loading and polling, PapaParse for CSV. The rules block is the one exception, as below.
- No custom CSS: no `<style>` block, no stylesheet, no `style` or `className` for looks. Lay out with Astryx props such as `gap`, `padding`, `hAlign`, and `wrap`. Icons are Font Awesome Pro duotone, `<i class="fa-duotone fa-solid fa-...">`, through the `fa()` helper. A brand logo is `fa-brands`. Pro loads from `ka-p.fontawesome.com` at an exact release with the owner's kit token, `a22be8527e`. The crown and the poop are the only emoji, kept for their colors. No image or icon files: the tab icon is Font Awesome's duotone racquet SVG, loaded from the same place. The one exception is the `Floor` component, the court's floor: Astryx has no court lines, no red border, and no ball, so those are drawn with inline `style`. Keep any such styling inside `Floor`. The second exception is `shade`, the tint behind a number in the stats table and in a score tag, because Astryx has no color scale. The app is wrapped in one `<div>` whose inline style points the theme's accent color at the theme's blue, so every button that does something is blue like a present player's box. A button that only opens another page (the sheet, WhatsApp, GitHub), shows information (the scoring note, dinner), or steps through a list (the period arrows) stays gray. Every control except a name on the court shows a hint the moment the pointer is over it, through the tip() helper. A button that deletes is red, with the trash icon. The trophy is a gold icon with no box behind it, colored with the one inline color the fa() helper takes. A player's box is a bare `<button>` around an Astryx `Card`, because the menu only opens from a real button and Astryx's button has no blue or orange.
- The page is written with `htm` templates, so there is no JSX. Astryx is built for React 19 and loads through `esm.sh`. Look up a component's props with `npx astryx component <Name>` in a scratch folder that has `@astryxdesign/core` and `@astryxdesign/cli` installed.
- The rules stay in the `<script id="rules">` block: scoring, the lineup (`plan` and `split`), and dinner. They are plain functions with no imports, not even lodash, because the tests run that block as it is with no install.
- Tests cover the rules only, the logic that must be right: totals, who plays next, swaps, and the dinner rotation. The lineup leaves ties to chance, so those tests check what must always hold and run each check many times. Check anything else in a browser at 360px and 390px wide, in light and dark. `useNarrow()` is true on a screen narrower than 600px, and it is the one switch for every phone-only size or break.

## The sheet

<https://docs.google.com/spreadsheets/d/109RhqZoesws9rdQiX4wP1U4RWSdd_4pGlFx_hef0e7s>

Every tab has one header row. The page reads cells by position, not by header name, except that it knows a tab by its first header: `Players`, `Date`, `Game`, `Name`.

The page checks the sheet each time it loads it and says what is wrong in a red banner. With no answer from Google it says the sheet could not be loaded. A missing tab, no players, or no points on `Scoring` stops the page, with the tab named. A `Matches` row it cannot read (a bad date, fewer than two sides, or no winner) is left out, and the banner lists the row numbers above the rest of the page.

| Tab | Columns | Notes |
| --- | --- | --- |
| `Players` | Players, Status | Status is `Side 1`, `Side 2`, `Side 3`, `Bench` for waiting for a turn, `Rest` for sitting out by choice, or empty for not here. A status stays until someone changes it, so a new day starts with the last lineup. The app writes this tab. |
| `Matches` | Date, Time, Side 1, Side 2, Side 3, Winner | Date is `YYYY-MM-DD` and Time is `HH:MM`, both Eastern. Players on a side are joined with `+`. Winner is `Side 1`, `Side 2`, or `Side 3`. Rows are in date order. The app writes this tab. |
| `Scoring` | Game, Winner | The points each winning player gets for `Triples`, `Singles`, and `Doubles`. Edited by hand. |
| `Restaurants` | Name, Cuisine, Preferences, Place ID | The row order is the dinner rotation. Place ID is the Google place ID, such as `ChIJS1qUXZf7wokRdCYLUdtVZN4`, and the name links to that place on Google Maps. With an address or nothing there, the link searches Google Maps for the name. Edited by hand. |

The app replaces all rows of a tab when it writes one, as text. A row with an empty first cell is dropped.

### The script

`apps-script/Code.gs` answers a GET with the rows of the four tabs and a `rev` that names that content. A POST of `{ rev, set: { Players, Matches } }` replaces those tabs only when `rev` is still current. Otherwise it writes nothing and answers `stale: true`, and the page reloads and asks the person to try again. That is the whole protection against two phones writing at once. The `@OnlyCurrentDoc` comment makes the script ask Google for this sheet only, so keep it.

To install or update it: open the sheet, then Extensions > Apps Script, replace `Code.gs` with the file, then Deploy > New deployment > Web app, with Execute as: Me and Who has access: Anyone. Put the `/exec` URL in `API_URL` in `index.html`. For a later change use Deploy > Manage deployments > Edit > Version: New version, which keeps the URL.

Nothing can write to a Google Sheet without signing in, even one shared as "Anyone with the link can edit". That is why the script exists. While `API_URL` is empty, or the page is opened with `?api=`, the page reads the sheet's public CSV export. Every control still shows and can be tapped. A warning under the title says changes cannot be saved and why, and a change shows the same message and is not made.

## How the page looks

The owner wants the page to keep this layout, top to bottom:

1. The title, with gray buttons at its right for the sheet, the WhatsApp group, and the deployed commit on GitHub. Under it, one row: the gray dinner button (the fork and knife) at the left, and at the right the blue buttons: reshuffle and the read-only eye. There is no undo: a wrong result is fixed or deleted in its day's card, and a wrong lineup is changed back by hand. There is no day picker: the court and the players are always today.
2. Dinner is a dialog, opened by the fork-and-knife button. It lists every restaurant on the sheet, one card each: the name, which opens Google Maps, then the cuisine and when it closes today, such as `Mexican; closes at 10pm`. Tonight's pick is a green card with a `Recommended` tag. A place that a preference rules out tonight is a light red card with a dimmed name and `not tonight:` and the names that rule it out, such as `not tonight: Doug, Nate`. Restaurants are edited in the sheet.
3. The players: one box for each name, all the same width and height, with or without a crown, with an icon and a color for the player's state. Present is blue with a bold name, with a racquet while on the court and a phone while waiting for a turn. Resting is orange, with the cup and the name in italics. Absent is gray, with a plain name. Tapping a box opens a menu with `Present`, `Resting`, and `Absent`, with a check beside the current one.
4. The Out row, centered: the walking-out icon, `Out:`, and the names of players waiting for a turn. It is shown only when someone is waiting. A name on the court opens a menu with `Sit Out`, `Sit Out & Rest`, and one `Swap with ...` line for each waiting player.
5. The court: a green card drawn from above, with a red line around it and the front wall on the right. Every side is on the left, one line each: its trophy, then its big names with a `+` between them. The first side is near the top and the last near the bottom. A trophy records that side's win. On a phone the names and trophies are a size smaller. The red lines are drawn right of the names, so a name never runs over one. Along the court they are not to scale, on purpose, to leave room beside the names: the broken receiving line, the short line, and the service line sit at one, two, and three quarters of the space right of the names. In the service zone between the last two lines, a line near each side wall marks a doubles box and a line further in marks a drive serve. They are at 13% and 23% of the court's width, further from the wall than the true 18 inches and 3 feet (USA Racquetball rule 2.1), so the boxes are not slivers. The card is as tall as three sides need, so it is one height for every game. A shiny ball with a small shadow rallies across the whole floor, under the names, cycling through green, blue, purple, pink, red, and black. It crosses the court's length in 1.25 seconds and its width in 0.9. On each wall it squashes flat against the wall and wide along it, holds for a moment, and springs back. Three fading copies trail behind it. All of it is Motion keyframes, with no frame loop of our own: the squash is two nested layers, one for each pair of walls, and a trail copy is the same animation started a little later. The ball stands still for someone who asks for reduced motion.
6. All / Year / Month, then the stats table in a bordered card, which sets it apart from the page like a day's card. A cell is wins/played with the percent in dim parentheses, such as `12/14 (86%)`. The five number columns are one width. On a screen narrower than 600px every percent is under its record, and the score's box is as tall as a record's, so every box in the table is one size. On a wider one every percent is beside it. Each record has a tint from red at 0% through yellow to green at 100%. Yellow is the rate an even player would have: 33% for triples and 50% for singles, doubles, and the total. A score is tinted by rank: zero is yellow, the best gain is full green, and the worst loss is full red.
7. The count of days and matches with the scoring note button, then one collapsible card for each day, newest first. A card's header is one line: the date as `Tue, 01-Dec-26`, the match count, and each player's score tag at the right edge. All cards start closed and only one is open at a time. In a result every name has its own points tag after it, such as `Nate +2 & Rick +2 beat Linh -2 & Leo -2`. A result too long for one line breaks before `beat`, never between a name and its points. An open card lists its matches with a blue button to change the winner and a red trash button to delete, and while it is open the stats table above shows that day alone, and the date appears as a fourth, selected choice after All / Year / Month. Closing it, or picking a period, brings the period's stats back.

A score is a tag with the same tint as the stats table: green for a gain, red for a loss, yellow for zero. In a day's summary the tags are tinted by rank among that day's scores, so a small loss is orange and the worst is red. One function, `shade`, colors every number on the page. In read-only mode the trophies and every button that changes something are hidden. The players' boxes and the Out row still show, and a box opens no menu. Read-only mode is only the eye button's choice. A page with no script to write through is not in it: see The script.

## How the app behaves

- **Scoring.** Each player on the winning side gets the points on the `Scoring` tab. The losers split the same total, so every match sums to zero: a triples winner gets +4 and the two losers −2 each, singles is +3 and −3, doubles is +2 each and −2 each. Standings sort by score. A column of the stats table sorts by win rate when its header is tapped, and a player with no games in that column stays last in both directions. The scoring note is written from the same tab: it lists the games the tab lists, most points first, with the winner's and the losers' points worked out from them.
- **Crown and poop.** The crown is the one highest score and the poop the one lowest. A tie names nobody.
- **Lineup.** At most four play. One function, `plan`, makes every lineup, and one order decides who gets a place: whoever is on the court now, then a player being swapped in or one who just arrived, then the winners of the last match, whoever did not play it, and its losers, and last whoever has played least that day. So after a win the winners stay and the losers sit first, and within those groups whoever has played most that day sits. Four play doubles in the pairing used least that day, and the pair that just won is not teamed up again right away. Three play triples and two play singles. A change during a game does not disturb it. While the number on the court stays the same, a newcomer takes the exact place of whoever left, and everyone else keeps their side. Only when the number changes is the court split into sides again. `Sit Out` on a court name moves that player to waiting, and the waiting player next in that order takes the place. `Sit Out & Rest` makes that player rest. `Swap with` trades a court player with a waiting one, place for place. A player who sat out is waiting like anyone else, so they are back in the order at the next win. The reshuffle button draws again from everyone here, the waiting players included and the resting ones not: who plays is left to chance, and four are never paired the way they are on the court now. It needs at least four players here. A resting player is here but is left out of the lineup, and of every later one, until they choose `Present`. Nobody is ever moved to resting automatically: only `Sit Out & Rest` on a court name or `Resting` on a player's box does it. A player bumped off the court after a loss is waiting, not resting.
- **Days.** A win is recorded on today's date with the current Eastern time. An earlier day is looked at by opening its card, and its results are fixed there.
- **Dinner.** There are three steps. First, every place that a preference rules out tonight is left out: a preference of `-Doug, -Nate` makes a place an option only when both are out, and until someone is checked in such a place is not an option. Then each game day takes the next cuisine of the places that are left, in tab order. Then the places that share that cuisine take turns, one each time the cuisine comes around. The dinner dialog shows the pick and every other place. Today, who counts as here is everyone present or resting right now, so marking a player absent changes the options at once. For an earlier day, or today before anyone is marked, it is whoever played.
- **Closing time.** When the place shown closes today comes from Google Places (Place Details, `regularOpeningHours.periods`), looked up by the place ID with the browser key `MAPS_KEY`, for today's Eastern weekday. Each place is asked once per page load and nothing is stored. When Google does not answer or has no hours, only the cuisine is shown. Google accepts that key only from `https://vtlinh.github.io`, so a local page gets a 403 and shows no closing time. A row without a place ID is not looked up.
- **Opening fast.** The page keeps the last sheet it loaded in `localStorage` and shows it at once on the next visit, then replaces it with the fresh sheet when that arrives. A change made before then carries the old `rev`, so the script refuses it if the sheet has moved on.
- **Read-only.** The eye button turns off changes on that phone, and asks before turning them back on. It is kept in `localStorage`.

## Publishing

`npm run site` copies `index.html` to `_site/` and replaces `__GIT_SHA__` with the commit, so the GitHub button opens the commit that is live. The site is <https://vtlinh.github.io/racquetball-tracker/>. Earlier versions installed a service worker, and `index.html` unregisters it.
