import { CARD_ART, CARD_BACK, art, ART_BASE, ART_FALLBACK } from './art.js';
import { CARDS, NATNAME, SIDENAME } from './game.js';

const NS = 'http://www.w3.org/2000/svg';
export function svgEl(tag, attrs = {}) {
  const element = document.createElementNS(NS, tag);
  for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value);
  return element;
}

function appendText(group, text, x, y, className) {
  const node = svgEl('text', { x, y, class: className });
  node.textContent = text;
  group.appendChild(node);
}

const SIDES = ['FP', 'SH'];
export const DECKS = ['character', 'strategy'];
const DECK_CENTERS = { FP: [[75, 126], [226, 126]], SH: [[1768, 1243], [1921, 1243]] };
const MORDOR = [[1687, 925], [1752, 908], [1812, 942], [1820, 1006], [1767, 1045], [1699, 1048]];
const POLITICS_Y = [898, 727, 575, 436];
const NATION_ORDER = ['elves', 'dwarves', 'north', 'rohan', 'gondor', 'southrons', 'isengard', 'sauron'];
const NATION_LABEL = { elves: 'EL', dwarves: 'DW', north: 'NO', rohan: 'RO', gondor: 'GO', southrons: 'SE', isengard: 'IS', sauron: 'SA' };

export function boardViewBox(artOn, width, height) {
  return { x: artOn ? -145 : -245, y: artOn ? 0 : -90,
    w: width + (artOn ? 290 : 490), h: height + (artOn ? 0 : 185) };
}

function tablePoint(side, index, width, height) {
  return [side === 'FP' ? -72 : width + 72, (side === 'FP' ? 390 : height - 410) + (index % 4) * 89];
}

function pilePoint(side, kind, artOn, width, height) {
  if (kind === 'discard') return [side === 'FP' ? -72 : width + 72, side === 'FP' ? 126 : height - 126];
  if (artOn) return DECK_CENTERS[side][DECKS.indexOf(kind)];
  return [side === 'FP' ? -186 : width + 186, (side === 'FP' ? 126 : height - 330) + DECKS.indexOf(kind) * 202];
}

export function renderPiles(layer, game, artOn, width, height, viewer, arriving, open) {
  const contents = SIDES.map(side => [
    ...DECKS.map(deck => game.decks[game.deckKey(side, deck)].length), game.discards[side], game.table[side]
  ]);
  const signature = JSON.stringify([viewer, contents, [...arriving]]);
  if (layer.dataset.signature === signature) return;
  layer.dataset.signature = signature;
  layer.replaceChildren();

  for (const side of SIDES) {
    for (const kind of [...DECKS, 'discard']) {
      const isDiscard = kind === 'discard';
      const pile = isDiscard ? game.discards[side] : game.decks[game.deckKey(side, kind)];
      const id = isDiscard ? pile.at(-1) : null;
      const visibleId = id && (game.publicDiscards.has(id) || viewer === side) ? id : null;
      const [x, y] = pilePoint(side, kind, artOn, width, height);
      const label = isDiscard ? 'Discard' : kind[0].toUpperCase() + kind.slice(1);
      const group = svgEl('g', { class: `board-pile ${side.toLowerCase()}`, transform: `translate(${x} ${y})`,
        'data-pile': side + kind, role: 'button', tabindex: 0, 'aria-label': `${SIDENAME[side]} ${label}, ${pile.length} cards` });
      group.appendChild(svgEl('rect', { x: -54, y: -98, width: 108, height: 196, rx: 9, class: 'pile-space' }));
      if (pile.length > 1) group.appendChild(svgEl('rect', { x: -48, y: -89, width: 98, height: 176, rx: 8, class: 'pile-stack' }));
      if (pile.length) {
        const face = svgEl('g', { class: id && arriving.has(id) ? 'arriving' : '' });
        const back = CARD_BACK[side][isDiscard ? CARDS[id].deck : kind];
        drawCard(face, visibleId, artOn, 0, -6, 90, 165, back);
        group.appendChild(face);
      }
      group.appendChild(svgEl('rect', { x: -54, y: 53, width: 108, height: 45, rx: 7, class: 'pile-caption' }));
      appendText(group, label, 0, 69, 'pile-label');
      appendText(group, String(pile.length), 0, 89, 'pile-count');
      bindBoardCard(group, () => open(side, isDiscard ? 'discard' : 'decks'));
      layer.appendChild(group);
    }

    const [x, y] = tablePoint(side, 0, width, height);
    appendText(layer, 'In play', x, y - 64, 'table-label');
    if (!game.table[side].length) {
      layer.appendChild(svgEl('rect', { x: x - 52, y: y - 48, width: 104, height: 96, rx: 8, class: 'table-space' }));
    }
    game.table[side].forEach((id, index) => {
      const [cx, cy] = tablePoint(side, index, width, height);
      const offset = Math.floor(index / 4) * (side === 'FP' ? 22 : -22);
      const group = svgEl('g', { class: `board-pile table-card ${side.toLowerCase()}${arriving.has(id) ? ' arriving' : ''}`, 'data-table-card': id,
        role: 'button', tabindex: 0, transform: `translate(${cx + offset} ${cy})`, 'aria-label': CARDS[id].title });
      drawCard(group, id, artOn, 0, 0, 49, 80);
      bindBoardCard(group, () => open(side, 'table', id));
      layer.appendChild(group);
    });
  }
}

function drawCard(group, id, artOn, x, y, width, height, back) {
  group.appendChild(svgEl('rect', { x: x - width / 2, y: y - height / 2, width, height, rx: 6, class: 'pile-card' }));
  if (id) {
    const title = CARDS[id].title;
    appendText(group, title.length > 23 ? title.slice(0, 20) + '…' : title, x, y + height / 2 - 4, 'pile-card-title');
  } else {
    group.appendChild(svgEl('path', { d: `M${x} ${y - 16}l11 16-11 16-11-16Z`, class: 'pile-emblem' }));
  }
  const artwork = id ? CARD_ART[id] : back;
  if (artOn && artwork) {
    const image = svgEl('image', { x: x - width / 2, y: y - height / 2, width, height, href: art(artwork) });
    image.addEventListener('error', () => image.setAttribute('href', art(artwork).replace(ART_BASE, ART_FALLBACK)), { once: true });
    group.insertBefore(image, id ? group.lastChild : null);
  }
}

function bindBoardCard(group, open) {
  group.addEventListener('click', open);
  group.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open(); }
  });
}

export function buildTracks(layer, artOn, width, height) {
  if (artOn) return;
  function track(label, x, y, spacing, count, vertical = false) {
    appendText(layer, label, x, y - 28, 'track-label');
    for (let i = 0; i < count; i++) {
      const cx = x + (vertical ? 0 : i * spacing), cy = y + (vertical ? i * spacing : 0);
      layer.appendChild(svgEl('circle', { cx, cy, r: 17, class: 'track-space' }));
      appendText(layer, i, cx, cy + 5, 'track-number');
    }
  }
  track('Fellowship', 525, -30, 58, 13);
  track('Victory', 350, height + 50, 58, 11);
  track('Mordor', 1340, height + 50, 43, 6);
  track('Politics', width + 65, 120, 76, 4, true);
}

export function renderMarkers(layer, game, artOn, width, height, animate, slide, colors) {
  const F = game.fel;
  const trackX = step => (artOn ? 1148 : 525) + (artOn ? 43.2 : 58) * Math.min(step, 12);
  const trackY = artOn ? 44 : -30;
  const markers = [
    ['fellowship', 'F', `Fellowship progress ${F.progress}, ${F.revealed ? 'revealed' : 'hidden'}`,
      trackX(F.progress), trackY - 16, '#f3cf7a'],
    ['corruption', 'C', `Corruption ${F.corruption} of 12`, trackX(F.corruption), trackY + 16, '#ed665b'],
  ];
  if (F.mordor !== null) markers.push(['mordor', 'F', `Mordor step ${F.mordor}`, ...(
    artOn ? MORDOR[Math.min(F.mordor, 5)] : [1340 + 43 * Math.min(F.mordor, 5), height + 50]
  ), '#f3cf7a']);

  for (const side of SIDES) {
    const points = game.vp(side), index = Math.min(points, 10);
    const x = artOn ? (index ? 418 + (index - 1) * 43.4 : 387) : 350 + index * 58;
    markers.push([`vp-${side}`, side, `${SIDENAME[side]} victory points ${points}`, x,
      (artOn ? 1324 : height + 50) + (side === 'FP' ? -12 : 12), side === 'FP' ? '#8fb8ee' : '#f08a7a']);
  }

  NATION_ORDER.forEach((nation, index) => {
    const { steps, active } = game.nations[nation];
    const col = index % 4, row = Math.floor(index / 4);
    markers.push([nation, NATION_LABEL[nation], `${NATNAME[nation]}, ${steps ? steps + ' to war' : 'at war'}, ${active ? 'active' : 'passive'}`,
      (artOn ? 1881 + col * 24 : width + 28 + col * 24),
      (artOn ? POLITICS_Y[steps] : 120 + steps * 76) + (row ? 13 : -13),
      colors[nation], active]);
  });

  const remaining = new Set(markers.map(([key]) => key));
  for (const group of [...layer.children]) if (!remaining.has(group.dataset.marker)) group.remove();
  for (const [key, text, label, x, y, color, active = true] of markers) {
    let group = layer.querySelector(`[data-marker="${key}"]`);
    if (!group) {
      group = svgEl('g', { class: 'track-marker', 'data-marker': key });
      const contents = svgEl('g', { class: 'marker-contents' });
      const fellowshipTrack = key === 'fellowship' || key === 'corruption';
      contents.append(svgEl('circle', { r: fellowshipTrack ? 15 : 12, fill: color }), svgEl('text', { y: fellowshipTrack ? 5 : 4 }));
      contents.lastChild.textContent = text;
      group.append(svgEl('title'), contents);
      layer.appendChild(group);
    }
    group.firstChild.textContent = label;
    group.setAttribute('aria-label', label);
    group.classList.toggle('passive', !active);
    group.classList.toggle('revealed', key === 'fellowship' && F.revealed);
    const oldX = Number(group.dataset.x), oldY = Number(group.dataset.y);
    if (oldX === x && oldY === y) continue;
    group.dataset.x = x; group.dataset.y = y;
    const dx = oldX - x, dy = oldY - y;
    group.setAttribute('transform', `translate(${x} ${y})`);
    if (animate && Number.isFinite(dx) && (dx || dy)) slide(group, dx, dy);
  }
}
