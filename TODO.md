# Mount Doom to-do list

Ordered from most to least impactful. Work from the top, one job per conversation. When a job is done, move it to **Done** with the date.

## To do

1. **Smarter Fellowship play by the Free Peoples AI.** It wins only about 1 game in 7 against the Shadow AI, and most of its losses are to corruption. Teach it when to move and when to wait, when to declare and heal, which Companions to give up to the Hunt, and to enter Mordor with low corruption. Matters most when you play the Shadow. (`js/ai.js`: `moveFel`, `fellowshipPhase`, `huntDamage`, `bestDeclare`, `sepPlan`)
2. **Smarter defence by the Free Peoples AI.** It rarely reinforces a Stronghold in time and never retreats from a losing battle. It should garrison the Strongholds the Shadow is marching on, withdraw or retreat sensibly, and retake weakly held settlements. It can reuse the battle odds in `js/campaign.js`.
3. **Difficulty levels.** Easy, Normal and Hard when starting a game against the computer, saved with the game. Best done after 1 and 2, so that Hard is worth picking.
4. **Smarter combat cards for the AI.** It plays whichever card it values least as an event, without looking at what the card does in that battle.
5. **Undo.** Take back your last choice against the computer or in pass and play, as long as no dice were rolled and no card or Hunt tile was drawn since. Saves are already a seed plus an answer log, so an undo can replay a shorter log.
6. **Learn to Play for the Shadow.** The hints only cover the Free Peoples.
7. **Online extras.** An undo request the other player can accept, quick emotes, and spectators.
8. **Expansions.** Lords of Middle-earth first. The biggest job here, so split it into smaller ones when it is reached.

## Done

- **Shadow AI fights a real war** (Dec 2026). It picks settlements to march on, joins armies together, judges battles and sieges by the odds, sends Nazgûl to lead sieges, recruits near the front and leaves garrisons. Over 200 AI-vs-AI games, wins by conquest rose from 4% to 30%.
