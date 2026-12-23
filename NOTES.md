# Mount Doom — notes for picking up work in a new conversation

## What this is
A fully automated War of the Ring (2nd Edition, base game only) browser game for iPhone and iPad. Kris plays one side and the AI plays the other. There's also a watch mode where the AI plays both sides. It's plain HTML/JS with no build step, published with GitHub Pages from `main` at https://kbiben29-hue.github.io/Mount-Doom/

## Files
- `js/data.js`: generated data (regions, adjacency, start setup, cards, characters, Hunt tiles, region shapes for the plain map (`d`/`a`) and the board art (`bd`/`ba`)). It comes from the MIT wotr-server content plus AlphaWOTR's `data/wotr_map.txt` board polygons.
- `js/engine.js`: state, turn phases, politics, capture, units, dice payment. The game runs as one async program. Every decision goes through `ask(side, q)`, and answers are logged, so a save is just the seed plus the answer log and a resume replays it.
- Undo: `Game.trail` holds the answers since the last luck (every `r()` call and every `draw()` clears it, so new random effects must go through those). `undoPoint` picks the answer to take back, and `undo` in `js/ui.js` restarts the game from the shorter log with `quiet: true`, which hides events until the first new question. `test/undo.js` checks it.
- Online undo: `UndoTalk` in `js/online.js` handles the request (`undo-ask`, `undo-cancel`, `undo-no`, `undo-ok`); `newUndoTalk` and `renderUndoAsk` in `js/ui.js` show it. Whoever says yes goes back first, then the asker follows. Each undo raises `undos`, which is sent with every answer and saved with the game: answers from before an undo are ignored, and after a reconnect `reconcile` keeps the copy with more undos. Save and send `G.fullLog()`, not `G.log`, which is incomplete during a replay. `test/online-undo.js` checks it with refusals, crossed requests and dropped connections.
- `js/emotes.js`: the online quick emotes (`EMOTES`; add one there and it appears). Sent as `{ type: 'emote', id }`, outside the game and its answer log, so they need no `NET_VERSION` change. `showEmote` and `renderEmotes` in `js/ui.js` show them. `test/emotes.js` checks them.
- `js/actions.js`: action menu, Fellowship moves and Hunt (tiles, damage, reveal, Mordor), Companions, Nazgûl, army moves, muster, politics, character entry, Elven Rings.
- `js/battle.js`: battles, sieges, sorties, casualties, retreats, and the effects of all combat cards (`CFX`, keyed by combat title).
- `js/cards.js`: the event effects of all 96 cards (`CARD_FX`, keyed by card id, e.g. `fp.strategy.12`).
- `js/ai.js`: heuristic AI (scores the actions, then answers each kind of question).
- `js/campaign.js`: the Shadow AI's war planning (targets, marching, battle odds, Nazgûl, garrisons, recruiting). It is rebuilt once per decision and cached by answer-log length.
- `js/defence.js`: the Free Peoples AI's defence (garrisons, recruiting, sheltering, retreats, sorties, retaking ground). It uses the battle odds in `campaign.js`. Weights are in `DEF`; more urgency (`hurry=0.3`), and that plus heavier marching (`march=8`), tested worse.
- `js/combat.js`: the AI's combat cards. It computes the exact odds of a battle round with each card and compares the gain with the card's worth as an event. Weights are in `COMBAT`; cheaper and dearer cards (`event=0.04`, `event=0.16`) tested about the same. A new combat card effect in `CFX` needs a matching line in `modsFor`, `fight` or `aftermath`; `test/combat-cards.js` checks the odds against the real rules (`SHOW=1` prints them). A defending AI uses only that the attacker played a card, not which one.
- `js/skill.js`: difficulty levels (`LEVELS`). `Game({ skill: { FP, SH } })` sets them per side; a side left out is Hard, and so is a save with no `level`. Compare with e.g. `node test/stats.js 100 1 SH=easy easy.lapse=0.4`. Hard must keep playing exactly like the AI with no level set (`test/skill.js`).
- `js/ui.js`, `css/style.css`, `index.html`: the UI, with pan/zoom map, cards as clickable options, safe-area padding and localStorage save.
- `js/learn.js`: the Learn to Play hints for either side (`new LearnGuide(dismissed, side)`). It watches the game's events, so replaying a save rebuilds the same pages. The Shadow acts second and the first Hunt usually comes before its first action, so it has its own `firstAction` page after the Hunt one. `test/learn.js` checks both sides.
- `js/dice.js`: the Action roll you touch. The engine has already rolled; `throwDice` works out the whole throw in advance (scatter from the finger, bounces, collisions) and the die is painted so the rolled face ends on top. `arrange` lays out the sorted groups. `DiceRoll` runs it on screen: waiting, rolling, sorting, flying. `showDiceRoll` in `js/ui.js` starts it and hides the results until each die lands. `test/dice.js` checks throws and layouts.
- `js/art.js`: artwork loaded at play time from jsDelivr / raw GitHub, from Weyoun5/AlphaWOTR pinned at commit 3dd6874. The board is board200.jpg (1986×1370). Card images are mapped by title; 2nd-edition `b2` versions are used where they exist. Nothing is copied into this repo, and the in-game menu can turn the artwork off.
- `test/sim.js N start`: AI-vs-AI games. `test/fuzz.js N start`: random-choice stress test. `test/stats.js`: Fellowship stats. `test/shadow-war.js` and `test/defence.js`: each AI's war planning.

## Status (Dec 2026)
- The full base rules and all 96 cards are automated. Fuzz and sim runs finish with no errors.
- Fellowship AI (`carrying the Ring` in `js/ai.js`): weighs Hunt risk before each move, stops once Mordor is in reach, declares only to heal, slip hunters or enter Mordor, takes one Mordor step a turn, weighs Corruption against Companions, routes around Shadow Strongholds when revealed, and uses Elven Rings. Weights are in `TUNE`; try others with e.g. `node test/stats.js 200 1 risk=4`.
- New games trace Fellowship reveal routes when a Stronghold can affect the Hunt, and event-card recruitment can reinforce friendly besieged Strongholds when the card permits it. Companions at the same location can split into separately moving groups. Older saves replay with their original rules version.
- Kris's preferences: content must stay below the iPhone notch, and cards themselves should be the clickable options, not text buttons.

## Pace and readability (Dec 2026)
- The only tap at a turn boundary is the Action roll (Dec 2026, Kris asked for it): touch the dice on the tray and they bounce, sort and fly into the dice row, with Eyes going to the Hunt Box. Watch mode rolls by itself. With animations off (menu) or Reduce Motion on, a short Turn banner shows the roll instead.
- The Fellowship phase is answered Done automatically when changing the Guide is its only choice (menu toggle; still logged, so saves replay the same).
- The action menu groups actions under the die they use, puts playable cards first as card buttons, and tucks Pass/Skip away. Dice have captions and sort used ones last.
- The top bar shows turn, Ring (corruption, progress, hidden/seen), Hunt and both sides' points. Guide and Elven Rings are in the Nations drawer.
- Faster AI turns and shorter, tap-to-dismiss Hunt/battle pop-ups. Short region lists open as buttons and zoom the map.

## Play modes
- vs AI (either side), watch AI vs AI, **online vs a friend** (host picks a side and shares link/QR/code; save key `mountdoom-online-v1`, resumed from the main menu), **pass and play** (both sides human; `#cover` hand-off screen hides hands and the Fellowship's position whenever the deciding side changes; saved in `mountdoom-save-v1` with `mode: 'hotseat'`).

## Next steps
See `TODO.md`, ordered from most to least impactful.
