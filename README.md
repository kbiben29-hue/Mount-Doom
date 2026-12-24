# Mount Doom

A fully automated browser version of **War of the Ring (2nd Edition, base game)** for iPhone and iPad. You play the Free Peoples or the Shadow against the computer, against a friend online, or pass and play on one device.

**Play:** https://kbiben29-hue.github.io/Mount-Doom/

## What's automated
- The full turn: drawing cards, Fellowship phase (declare, change Guide, enter Mordor), Hunt allocation, the action roll and actions, and the victory check
- The Fellowship and the Hunt: Hunt rolls and re-rolls, Hunt tiles, revealing, Guides and their abilities, separating and moving Companions, Gollum, and the Mordor Track with special tiles
- Armies: moving, recruiting, politics, capturing Settlements, stacking limits, and all five Minion and Companion entries
- Battles: field battles, City and Fortification bonuses, sieges, sorties, relief attacks, Leader re-rolls, casualties, retreats and advancing, plus all combat card effects
- All 96 event cards, including cards that stay on the table
- Elven Rings, passing, Gandalf the White, Aragorn, Saruman, the Witch-king and the Mouth of Sauron
- Learn to Play hints for the first turn and first Hunt, for either side
- An AI opponent that can play either side, at Easy, Normal or Hard
- Online play with a friend: invite by link, QR code or game code; each player uses their own device; the game reconnects by itself after a refresh or a dropped connection
- Pass and play on one device, with a cover screen so hands and the hidden Fellowship stay secret during the hand-over
- Undo your last choice until dice are rolled or a card or Hunt tile is drawn; online, your friend has to say yes
- Quick emotes in online games, and a link for others to watch
- **Lords of Middle-earth** (optional, first part): Elrond, Galadriel, the Balrog, Gothmog and Sméagol, with their dice and Ring powers, and the expansion's event cards
- The game saves after every decision and picks up where you left off

## Project layout
- `js/engine.js`: game state and turn flow
- `js/actions.js`: action menu, Fellowship and Hunt, Companions, armies, muster and politics
- `js/battle.js`: battles and combat cards
- `js/cards.js`: event cards
- `js/ai.js`: AI opponent
- `js/skill.js`: difficulty levels
- `js/campaign.js`: the Shadow AI's war planning
- `js/defence.js`: the Free Peoples AI's defence
- `js/lords.js`, `js/lords-cards.js`, `js/lords-ai.js`: the Lords of Middle-earth expansion, and how the AI plays it
- `js/ui.js`: map, hand and touch controls, lobby, pass and play
- `js/learn.js`: Learn to Play hints
- `js/net.js`: the connection between two browsers (PeerJS, loaded only for online play)
- `js/online.js`: keeps the two copies of the game in step
- `js/emotes.js`: the quick emotes for online play
- `test/`: headless checks (`node test/sim.js 20` runs AI-vs-AI games, `node test/fuzz.js 20` runs games with random choices, and `node test/online.js 4` checks two linked online games stay in sync through dropped messages and reconnects; `node test/online-undo.js 4` does the same with undo requests, `node test/spectate.js 4` checks spectators, and `node test/lords.js` and `node test/lords-cards.js` check the expansion's rules)

## Credits
Board, card, figure, dice and Hunt tile artwork is loaded at play time from the public [AlphaWOTR](https://github.com/Weyoun5/AlphaWOTR) repository, which hosts the War of the Ring Java client's images. None of that artwork is stored in this repo, and you can turn it off from the in-game menu. The artwork is © Ares Games / John Howe.

This is an unofficial fan project. The map regions, starting setup, card list and paraphrased card text come from the MIT-licensed [wotr-server](https://github.com/jpolaczek/wotr-server) project (© 2026 jpolaczek). War of the Ring is © Ares Games, and The Lord of the Rings is © the Tolkien Estate / Middle-earth Enterprises.
