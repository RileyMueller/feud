# Survey Showdown

A survey-style family game show for a laptop and a TV. The TV shows the board, the laptop shows a private host console, and teams buzz in with keyboard keys or USB buzzers.

No npm packages are needed: Node 18 or newer is enough.

```bash
npm start            # http://localhost:3141
npm test             # rules-engine tests
npm run import       # rebuild data/questions.json from the two GitHub sources (cached in data/sources/)
npm run import:refresh   # same, but re-download the sources
```

## Party-day checklist

1. **Connect the TV and choose Extend (not Duplicate).** On Windows, press `Win+P` and pick *Extend*.
2. Run `npm start` and open **http://localhost:3141/host** on the laptop screen.
3. Click **Open TV board window**, drag the new window onto the TV, and click **Start board (full screen)**. The click also turns on sound. Press `F` on the board to toggle full screen.
4. **Click back into the host console** so it has keyboard focus. Buzzer keys work in either window, but host shortcuts only work in the host console.
5. In **Setup**, set the team names and colors and assign buzzer keys with **Learn a key**. Use the buzzer test lights to check that both buzzers work.
6. In the host console, choose a playlist under **New game**, then press `Space` to start.

## Running a round (host)

Press `Space` for the next step: the gold button always says what will happen.

| Step | What you do |
|---|---|
| Face-off | Read the question, then press `Space` to show it on the TV. Press `Space` again to open the buzzers. The first buzz wins. |
| Judging | Press `1`–`8` or click the answer the player gave. Press `X` if it's not on the board. The app works out who wins the face-off. |
| Play or pass | Click Play (or press `Space`) or Pass. |
| Playing | Reveal correct answers, or press `X` for a strike. After three strikes it moves to the steal. |
| Steal | Click the other team's answer if it's on the board, or press `X` if not. |
| Round over | Press `Space` to reveal the remaining answers (no points), then `Space` again for the next round. |

Every button that has a hotkey shows it in a small key badge. A hotkey only works while its button is on screen and enabled, so it always does what the button says.

| Key | Does |
|---|---|
| `Space` | the gold "next step" button (and "winner plays" at play or pass) |
| `1`–`8` | reveal or judge that answer |
| `Shift`+`1`–`8` | show or hide that answer on the TV, no points |
| `X` | wrong answer / strike / failed steal |
| `←` / `→` | pick the left or right team: who buzzed first (manual), or who plays at play or pass |
| `B` | open the buzzers |
| `R` | restart the face-off |
| `T` | start or stop the countdown |
| `V` | show or hide the question on the TV |
| `A` | reveal all answers (no points) |
| `S` | swap in the next question |
| `N` | skip to the next round |
| `L` | title screen |
| `Ctrl+Z` | undo. You can keep undoing, back through the whole game (including "New game"). |

A team's buzzer key never works as a host hotkey. If you assign a buzzer to one of these keys, its badge disappears.

Builder keys: `S` Suggest 5, `K` keep, `X` veto, `E` edit the highlighted suggestion, `A` keep all, `N` next 5, `Esc` close, `/` search, `W` write a question, `Ctrl+Enter` save in the editor. On Setup, `Ctrl+S` saves.
- **Host overrides**: award the pot to either team, change who's playing, set strikes, set the multiplier, adjust scores or the pot, swap the question, restart the face-off, or end the game.
- If the laptop or browser crashes, restart `npm start`. The game resumes where it left off, from `data/current-game.json`.

## Building playlists

Open **Builder** (`/builder`):

- Create, rename (click the name), duplicate, shuffle, or delete playlists. Reorder questions by dragging or with ↑ / ↓.
- **Suggest 5** shows five random questions that match your current filters. Keep or veto each one. Vetoed questions don't come back during that session.
- Search the question text (and optionally the answers), and filter by number of answers, source, "never played", or "edited/custom only".
- **Tags**: click a tag chip to cycle *include → exclude → off*. Edit a question to change its tags. **Tag all results** adds or removes a tag on every question that matches your current search (type `-adult` to remove `adult`).
- **Edit** a question to fix its text, points, or tags, merge duplicate answers (⤒ merge), or keep only the top 8. **Revert** restores the imported version.
- **Write a question** adds your own custom question, such as a family inside joke.

When a playlist runs out, questions are picked at random using the fallback filters in Setup, with never-played questions first.

## Custom sounds

Drop audio files into the `sounds/` folder, named after a sound slot, for example `strike.mp3`, `faceoffWon.wav` or `buzz-team1.mp3`. They replace the built-in sounds, and also cover moments that have no sound by default (play, pass, steal, title screen, and so on). The **Setup** page lists every slot with a ▶ test button and warns about misspelled file names. An empty `<slot>.off` file silences a slot. The board picks up new files within 20 seconds, with no restart. See `sounds/README.md`.

## Rules as implemented

- Face-off: the first team to buzz answers. If they hit the top answer, they win the face-off immediately. Otherwise the other team answers, and the higher-ranked answer wins. If both miss, the buzzers reopen.
- Points from revealed answers (multiplied by the round's multiplier) build the pot. The team that wins the round gets the whole pot, including face-off answers.
- Win rules (set in Setup):
  - **First to N points**: multipliers by round, with the last one repeating. Defaults to 300 points with 1, 1, 1, 2, 3.
  - **Fixed rounds**: e.g. 1, 1, 2, 3.
- A tie at the end goes to a **sudden death** face-off, with 3× points by default.

## Files

```
server.js            HTTP server, JSON API, live updates (Server-Sent Events)
lib/game.js          rules engine and undo history
lib/store.js         questions + your edits, playlists, settings
scripts/import.js    downloads, cleans, de-duplicates and auto-tags the source data
data/questions.json  imported question bank (generated)
data/autotags.json   keyword rules for auto-tags (christmas, adult, drinking...), editable
data/overrides.json  your edits, tags and custom questions; never overwritten by import
data/playlists/      one JSON file per playlist
data/settings.json   teams, keys, rules
data/played.json     when each question was last played
public/              board, host, builder and setup pages
```

## Question sources

- [MacEvelly/Family_Feud](https://github.com/MacEvelly/Family_Feud): ~2,000 questions.
- [ProtoQA](https://github.com/iesl/protoqa-data) (CC BY 4.0): ~9,500 scraped questions plus 51 crowdsourced ones. The importer fixes Title Case, missing apostrophes, and cut-off first words. For the crowdsourced questions, each answer group is named after its most common answer.

Questions that appear in both sources are kept once, from MacEvelly. Points are survey counts out of about 100.

## Troubleshooting

- **The board won't load from Windows while the server runs in WSL**: `localhost` forwarding normally works. If it doesn't, run `HOST=0.0.0.0 npm start` and use the address of the WSL machine.
- **Buzzers do nothing**: buzzers only count while they're open (after you press "Open buzzers"). Make sure a browser window for the game has focus, and check the keys in Setup.
- **Testing without touching your real game**: `PORT=3199 DATA_DIR=/some/copy SOUNDS_DIR=/some/folder npm start`.
- **No sound**: click once anywhere on the board window. Browsers only allow sound after a click.
