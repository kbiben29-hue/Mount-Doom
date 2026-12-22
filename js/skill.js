// Difficulty levels. Every level plays by the same rules, with the same dice, cards and hidden information:
// the easier ones only judge their options less well. Hard is the full AI.
export const LEVELS = {
  easy: {
    name: 'Easy', desc: 'Makes plenty of mistakes. Good for learning.',
    action: 8,    // how far it can misjudge what an action is worth
    place: 4,     // the same for recruiting, politics and choosing battles
    lapse: 0.5,   // chance to overlook an action it could take
    cards: 0.8,   // chance to forget about combat cards in a battle round
    forget: 0.7,  // chance to forget about an Event card for the whole turn
    hunt: 0.9,    // chance to put no extra Eyes in the Hunt Box
    harm: 6,      // how far it can misjudge who should take Hunt damage
  },
  normal: {
    name: 'Normal', desc: 'A steady opponent that slips up now and then.',
    action: 3, place: 1.5, lapse: 0.3, cards: 0.3, forget: 0.4, hunt: 0.5, harm: 1.5,
  },
  hard: {
    name: 'Hard', desc: 'Plays as well as it can.',
    action: 0, place: 0, lapse: 0, cards: 0, forget: 0, hunt: 0, harm: 0,
  },
};
export const DEFAULT_LEVEL = 'normal';
/** A known level's key. Anything else (such as a save from before levels existed) is Hard, the AI those games had. */
export const levelKey = k => (Object.hasOwn(LEVELS, k ?? '') ? k : 'hard');
/** How well the AI plays `side` in this game. `g.skill` is { FP, SH }; a side left out is Hard. */
export const skillOf = (g, side) => LEVELS[levelKey(g.skill && g.skill[side])];
