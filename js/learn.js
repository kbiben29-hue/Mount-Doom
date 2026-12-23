// Local Free Peoples guidance. Reads public events and the player's own legal choices.
import { CARDS, FACE, cname, rname } from './engine.js';

const phases = {
  recover: ['Recover and draw', 'Both sides recover their dice and draw one Character and one Strategy card. The four decks are on the board, and your new cards go into your hand.'],
  fellowship: ['Fellowship phase', 'Your first two cards are in your hand. The Fellowship starts hidden in Rivendell. Its gold Progress and red Corruption counters start at 0. Gandalf stays the Guide, so there is nothing to decide yet and play moves on. Later you can declare the Fellowship here or enter Mordor.'],
  hunt: ['Hunt allocation', 'The Shadow sets aside dice to hunt the Ring-bearers. Watch the Hunt Box at the top of the board. The Shadow makes this choice.'],
  roll: ['Action roll', 'Tap the dice and both sides roll. Any Eyes the Shadow rolls join the Hunt Box. Your dice land above your action buttons, and their symbols determine which actions you can take.'],
  actions: ['Action resolution', 'You go first. Sides alternate, usually spending one die per action. Playable cards glow in your hand.'],
  victory: ['Victory check', 'The game checks captured settlements. Cities are worth 1 point and Strongholds 2. The top bar tracks your 4-point target and the Shadow’s 10-point target. Then the next turn begins.'],
};

const diceUses = {
  C: 'move the Fellowship or a led army',
  A: 'move or attack',
  AM: 'move/attack or recruit/advance politics',
  M: 'politics or recruitment',
  E: 'draw or play an event',
  W: 'wild die',
};

const suggestions = {
  moveFel: 'Gain hidden Progress toward Mordor. The Shadow gets a Hunt roll.',
  politics: 'Bring a nation closer to At War, when it can recruit and fight freely.',
  move: 'Shift troops to reinforce a nearby settlement.',
  draw: 'Get another event to play later.',
  separate: 'Send a Companion ahead to help lead your armies or activate a nation.',
  recruit: 'Add defenders to a settlement.',
  attack: 'Challenge a nearby Shadow army.',
};
const recommendable = ['politics', 'move', 'draw', 'separate', 'recruit', 'attack'];

const firstHunt = 'firstHunt';
const fellowship = g => ({
  corruption: g.fel.corruption, revealed: g.fel.revealed, region: g.fel.loc,
  progress: g.fel.progress, mordor: g.fel.mordor, companions: g.fellowship(),
});

function huntTrigger(trigger) {
  if (CARDS[trigger]) return `The Shadow played ${CARDS[trigger].title}.`;
  switch (trigger) {
    case 'movement': return 'The Fellowship moved one step, triggering the Hunt.';
    case 'played-movement': return 'Moving the Fellowship with a card triggered the Hunt.';
    case 'mordor': return 'A move on the Mordor Track calls for a Hunt tile.';
    case 'balrog': return 'The Shadow used Balrog of Moria to draw a Hunt tile.';
    case 'extra': return 'The Fellowship’s route triggered an extra Hunt tile.';
    default: return 'A Hunt effect called for a tile.';
  }
}

function huntOutcome({ before, after }) {
  if (!after) return '';
  const result = [];
  const change = after.corruption - before.corruption;
  if (change) result.push(`Corruption ${change > 0 ? '+' : '−'}${Math.abs(change)} (now ${after.corruption}).`);
  else result.push('Corruption unchanged.');
  if (after.revealed && (!before.revealed || before.region !== after.region)) result.push(after.mordor !== null ? 'The Fellowship was revealed.' : `The Fellowship was revealed in ${rname(after.region)}.`);
  else if (!after.revealed) result.push('The Fellowship stayed hidden.');
  const gone = before.companions.filter(c => !after.companions.includes(c)).map(cname);
  if (gone.length) result.push(`${gone.join(', ')} left the Fellowship.`);
  if (after.mordor !== null) result.push(after.mordor === before.mordor ? 'A Stop tile halted the move.' : `The Fellowship advanced to Mordor step ${after.mordor}.`);
  else if (after.progress !== before.progress) result.push(`Progress is now ${after.progress}.`);
  return result.join(' ');
}

function huntText(h) {
  const lines = [huntTrigger(h.trigger)];
  if (h.roll) {
    const { first, rerolls, hits, bonus } = h.roll;
    const initial = `Shadow rolled ${first.join(', ')}`;
    const again = rerolls.length ? `, then re-rolled ${rerolls.join(', ')}` : '';
    const target = bonus ? `hit on ${Math.max(2, 6 - bonus)}+ with +${bonus}` : 'hit on 6';
    lines.push(`${initial}${again} (${target}) → ${hits} ${hits === 1 ? 'success' : 'successes'}.`);
  } else if (h.tiles.length || h.after) lines.push('This effect goes straight to the Hunt pool.');
  if (h.tiles.length) lines.push(`Hunt tile${h.tiles.length > 1 ? 's' : ''} · ${h.tiles.join(' → ')}.`);
  if (h.after) lines.push(huntOutcome(h));
  return lines.join(' ');
}

export class LearnGuide {
  constructor(dismissed = []) {
    this.dismissed = new Set(dismissed);
    this.pages = [];
    this.index = -1;
    this.firstAction = true;
    this.hunt = null;
    this.huntDepth = 0;
  }

  get key() { return this.pages[this.index]; }
  get visible() { return this.key && !this.dismissed.has(this.key); }

  add(key) {
    this.pages.push(key);
    // Keep the first Hunt on screen until the player moves on, even at a turn boundary.
    if (this.key !== firstHunt || !this.visible) this.index = this.pages.length - 1;
  }

  select(offset) {
    this.index += offset;
    this.dismissed.delete(this.key);
  }

  observe(type, data, g) {
    if (type === 'phase' && g.turn === 1) this.add(g.phase);
    if (type === 'dice' && g.turn === 1 && g.phase === 'roll') this.add('roll');
    if (type === 'actionComplete' && this.firstAction) this.firstAction = false;
    if (type === 'huntStart' && !this.hunt?.after) {
      if (!this.huntDepth++) {
        this.hunt = { trigger: data.trigger, before: fellowship(g), roll: null, tiles: [], after: null };
        this.add(firstHunt);
      }
    }
    if (!this.huntDepth) return;
    if (type === 'roll' && data.kind === 'hunt') this.hunt.roll = data;
    if (type === 'tile') {
      const { tile } = data;
      this.hunt.tiles.push(`${tile.name || tile.value}${tile.reveal ? ' (Reveal)' : ''}${tile.stop ? ' (Stop)' : ''}`);
    }
    if (type === 'huntEnd' && !--this.huntDepth) this.hunt.after = fellowship(g);
  }

  hint(g, question) {
    if (this.key === firstHunt) {
      const decision = {
        huntDamage: 'Choose how to absorb Hunt damage.',
        revealMove: 'Choose where to place the revealed Fellowship.',
        reduce: 'Choose whether to use the offered card to reduce damage.',
        staff: 'Choose whether to discard Wizard’s Staff to prevent the tile draw.',
        mithril: 'Choose whether to keep this tile or have the Shadow draw again.',
      }[question?.kind];
      return { title: 'Your first Hunt', text: huntText(this.hunt), detail: this.hunt.after ? '' : decision };
    }

    const [title, text] = phases[this.key];
    if (this.key !== 'actions' || g.turn !== 1 || !this.firstAction || question?.kind !== 'action') return { title, text };

    const count = {};
    for (const { f } of g.unused('FP')) count[f] = (count[f] || 0) + 1;
    const roll = Object.entries(count).map(([f, n]) => `${n} ${FACE[f]} (${diceUses[f]})`).join(' · ');
    const priorities = g.box.eyes <= 1 ? ['moveFel', ...recommendable] : [...recommendable, 'moveFel'];
    const choice = priorities.map(act => question.options.findIndex(o => o.act === act)).find(i => i >= 0);
    const option = question.options[choice];
    return {
      title: 'Your first action',
      text: roll,
      detail: option && (option.act === 'moveFel' && !g.box.eyes ? 'Gain hidden Progress. The Hunt Box is empty, so the Shadow gets no roll.' : suggestions[option.act]),
      choice,
    };
  }
}
