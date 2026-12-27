import type { MatchState } from '../core/LobbyClient.js';
import { sideCss, sideLook } from '../core/modes.js';
import { el } from './dom.js';

/** The points of each side in the match, in its colours: "Crimson 2 – 1 Azure". Always in the same order. */
export function matchScore({ sides }: MatchState, withNames = true): HTMLElement {
  const line = el('span', 'match-score');
  [...sides].sort((a, b) => a.side - b.side).forEach(({ side, points }, i) => {
    const { name } = sideLook(side), n = String(points);
    // With two sides the numbers meet in the middle.
    const s = el('b', '', !withNames ? n : i === 1 && sides.length === 2 ? `${n} ${name}` : `${name} ${n}`);
    s.style.color = sideCss(side);
    line.append(...(i > 0 ? [' – '] : []), s);
  });
  return line;
}
