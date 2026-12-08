# Survey Showdown — Family Gathering Game Spec

A survey-style family game show (Feud format) for a laptop + TV setup.
Original name, visuals and sounds; gameplay follows the classic format.

## Setup / Architecture
- **Local Node server** (`npm start`), works offline on the LAN.
- **Two browser windows**, kept in sync by the server over WebSocket:
  - **Board** (`/board`) — full-screen on the TV (laptop display *extended*, not mirrored).
  - **Host console** (`/host`) — on the laptop screen; shows all answers privately.
- Server holds the authoritative game state; clients render it.
- **Buzzers: keyboard / USB buzzers** (USB buzzers act as keys).
  - Key bindings configurable with a "press your buzzer now" learn mode.
  - First key-press wins; lockout until host resets.
  - Host can also pick the buzz winner manually (fallback / tie dispute).

## Game
- **2 teams**, with configurable names + colors.
- **Classic main game only** (no Fast Money for now; possible later add-on).
- **Guided rules with host override + undo**:
  1. Face-off: buzz → answer → top answer wins control, else opponent answers, higher wins.
  2. Play or pass.
  3. Controlling team answers until board cleared or 3 strikes.
  4. Steal: other team gets one answer; correct = they take the pot.
  5. Reveal remaining answers (no points).
  - Host can override at any step: award pot to either team, adjust scores manually, add/remove strikes, undo last action.
- **Judging:** host clicks the matching answer on the host console (or X for strike).
- **Win condition configurable per game:**
  - First to N points (e.g. 300), with multiplier schedule after round K, or
  - Fixed rounds with multipliers (e.g. x1, x1, x2, x3), sudden death on tie.
- **Optional host-started timer** (press T → countdown on TV; default 5 s, configurable).

## Presentation
- Sound effects generated in-browser (Web Audio): reveal ding, strike buzz, buzz-in, win fanfare. Mute toggle.
- Animations: tile flips, big red X strikes, pot count-up, winner confetti.
- Team names & colors on scoreboard.

### Visual style (decided 2026-12-07)
- **70s palette, clean modern layout.** Flat color blocks: no gradients, glows or textures.
- Palette: espresso-brown background `#2a1a12`, cream text `#f6e7c8`, mustard `#f2b134`, burnt orange `#d9622b`, rust `#a8401f`, teal `#2a9d8f`, tomato red `#d63a2f` for strikes.
- Default team colors: burnt orange vs teal (still configurable).
- Type: **Fraunces** (heavy, `SOFT` 100) for display text, **Outfit** for labels and UI. Both are bundled in `public/fonts/` (OFL), so they work offline.
- Signature accent: thin stacked mustard/orange/rust stripes, used only under the question, the title, and the laptop top bar.
- Answer tiles: 3D flip kept; revealed face is mustard with brown ink, points on a brown block.
- Strike: flat tomato rounded square with a cream ✕ that stamps in.
- Motion: moderate. Snappy transitions and celebrations on reveal, buzz and round win; no endless pulsing loops.
- The host, builder and setup pages share the palette and fonts, with a calmer layout.

## Questions & Playlists
- **Question bank**: unified JSON format, imported from two GitHub sources (importers TBD) plus edits.
- **Tags** on questions (e.g. `adult`, `christmas`); search/filter to include or exclude tags.
- **Edit imported questions**: text, answers, points, trim to top N, merge duplicates. Edits stored as overrides so re-importing doesn't clobber them.
- **Playlist builder** (in the UI):
  - Multiple named playlists; create, rename, duplicate, delete, reorder.
  - Add questions via search, or **"Suggest 5"**: shows 5 random questions (respecting current tag/answer-count filters, excluding ones already in the playlist), keep or veto each.
  - Each playlist can be used as the question order for a game.
- **Storage: JSON files on disk** under `data/` (questions, overrides, playlists, settings).

## Proposed unified question format
```json
{
  "id": "src1-00042",
  "source": "src1",
  "question": "Name something people bring to a picnic",
  "answers": [
    { "text": "Sandwiches", "points": 32, "aliases": ["Sandwich"] },
    { "text": "Blanket", "points": 21 }
  ],
  "tags": ["food", "summer"]
}
```
Points are kept as given by the source (survey counts); the board shows the top 8 at most.

## Decisions made during build
- Default buzzer keys are **Q** and **P**, not the Shift keys: pressing Shift 5 times opens the Windows Sticky Keys prompt.
- Buzzer keys never trigger host shortcuts, even when the buzzers are closed.
- Face-off answers count toward the round pot (including in sudden death).
- Sources: MacEvelly/Family_Feud + ProtoQA (train, dev-scraped, dev-crowdsourced). Duplicate questions are kept from MacEvelly.
- Auto-tags come from keyword rules in `data/autotags.json`. Your tag edits override them.

- Hotkeys are declared on buttons (`data-hotkey`), so the key badge and the behavior always match.
- Custom sounds: `sounds/<slot>.<ext>` overrides any slot. More specific names win (`strike-3` over `strike`). `<slot>.off` silences a slot.
- One host action can produce several events (e.g. strike + face-off won). The board plays them all, about 0.65 s apart.

## Possible later additions
- [ ] Fast Money as an optional finale.
- [ ] Phone buzzers over Wi-Fi.
- [ ] Preview a question on the TV board from the Builder.
