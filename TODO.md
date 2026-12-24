# Mount Doom to-do list

Ordered from most to least impactful. Work from the top, one job per conversation. When a job is done, move it to **Done** with the date.

## To do

Lords of Middle-earth is split into the jobs below. Its rules, card text and implementation notes are in the MIT-licensed wotr-server repository (`docs/rules/T24` to `T27`, `content/lords-*.json`), and all its card images are in AlphaWOTR.

1. **Lords: Gandalf, Keeper of Narya.** Choose him at set-up, with his die and his Ring's power.
2. **Lords: the other Witch-king and Mouth of Sauron.** Chief of the Ringwraiths and the Black Númenórean.
3. **Lords: the Council of Rivendell.** Six alternative Companions, Companions who start at home, and the Shadow's action tokens.
4. **Lords: balance and hints.** Once all of it is in, retune the AI for both sides (over 300 AI-vs-AI games the Free Peoples win 73% with the event cards in) and drop "first part" from the start screen.
5. **Other expansions.** Warriors of Middle-earth, then Kings of Middle-earth. Split them when they are reached.

## Done

- **Lords of Middle-earth: the event cards** (Dec 2026). All twelve are in the decks, six for each side, with their three new combat cards. The Shadow's four table cards work on their own, and the Free Peoples can pay to remove The Lore of the Elven Rings and The Gates Are Closed. The computer plays all of them, on either side. Expansion games saved before this carry on without the cards. Both online players need the new version (refresh the page).
- **Lords of Middle-earth: Sméagol** (Dec 2026). Two Sméagol tiles in the Hunt pool bring him in as the Guide. He leaves if separated, lost or declared in a Free Peoples City or Stronghold, and We Shall Get It then helps the Shadow.
- **Lords of Middle-earth: the Balrog and Gothmog** (Dec 2026). Both have their own die. The Balrog sleeps in Moria until woken, adds 2 to Combat Strength and hunts a Fellowship seen passing him. Gothmog recruits and upgrades at the front. A Balrog is Come! replaces the old Balrog card.
- **Lords of Middle-earth: Elrond and Galadriel** (Dec 2026). A switch on the start screen turns the expansion on for new games. Each Keeper brings a special die (each side uses one a turn, and an Eye must be taken) and a Ring power: Vilya keeps the die you just used, Nenya removes an Eye tile. The computer plays all of it, on either side.
- **Online spectators** (Dec 2026). The 🌐 chip has a link for people to watch, or they type the code and tap Just watch. Up to 8 people see what both players can see, never the hands or the hidden Fellowship, and they keep up through undos and dropped connections. Both players need the new version (refresh the page).
- **Quick emotes online** (Dec 2026). A 💬 button on the map opens eight emotes. The one you tap pops up as a bubble on both screens for a few seconds. It works while your friend is connected, on either player's turn (the Action roll's dice tray covers the button until the dice land). A friend on the older version just won't see them until they refresh.
- **Undo online** (Dec 2026). Ask to undo sends your friend a request, on your turn or while you wait for them. They see what goes back, including any choices of their own since, and say yes or no. As offline, it stops being offered once dice are rolled or a card or Hunt tile is drawn. Both players need the new version (refresh the page). Also fixed: continuing an online game and closing it straight away could save it as empty.
- **Learn to Play for the Shadow** (Dec 2026). The start screen offers Learn to Play for either side. The Shadow's hints explain each phase of turn 1, suggest how many dice to put in the Hunt Box, show what each die does and a good first action, and walk through the first Hunt from the hunter's side.
- **Undo** (Dec 2026). An Undo button beside the question takes back your last choice, one step at a time, against the computer or in pass and play. It goes away once dice are rolled or a card or Hunt tile is drawn. The computer's moves since your choice go back too. In pass and play you can only take back your own choice, including from the hand-over screen.
- **Touch the dice to roll** (Dec 2026). Each turn's Action dice wait on a tray over the map. Touch them and they bounce around, sort themselves by symbol and float into place, with rolled Eyes going to the Hunt Box.
- **Smarter combat cards for the AI** (Dec 2026). It works out the odds of each battle round with and without every card it could play, and plays one only when that beats keeping it. It also judges how much to give up for Dread and Despair, Relentless Assault and Onslaught, and who to sacrifice, slay or silence. Over 600 AI-vs-AI games per side against the old choices, conquest wins rose from 58 to 75 when only the Shadow had it, and fell from 58 to 45 when only the Free Peoples did. Overall wins moved only slightly (Shadow 256 to 267, Free Peoples 344 to 357), within what luck could explain.
- **Difficulty levels** (Dec 2026). Easy, Normal and Hard on the start screen, saved with the game. Hard is the full AI; the easier ones misjudge and overlook things but never cheat. Playing the Shadow against a Hard opponent the AI wins 14% / 31% / 47% of games on Easy / Normal / Hard; as the Free Peoples, 17% / 41% / 53%. Also fixed a freeze when the Shadow AI tried to march a Nazgûl across a border it couldn't cross yet.
- **Smarter defence by the Free Peoples AI** (Dec 2026). It garrisons and recruits where the Shadow is marching, shelters or retreats from lost battles, sorties when the odds are good, and retakes empty settlements. On the same 220 AI-vs-AI games, Shadow wins by conquest fell from 36 to 17.
- **Smarter Fellowship play by the Free Peoples AI** (Dec 2026). It weighs Hunt risk before moving, declares to heal, protects the Ring-bearers with Companions and enters Mordor with low Corruption.
- **Shadow AI fights a real war** (Dec 2026). It picks settlements to march on, joins armies together, judges battles and sieges by the odds, sends Nazgûl to lead sieges, recruits near the front and leaves garrisons. Over 200 AI-vs-AI games, wins by conquest rose from 4% to 30%.
