import type { LobbyClient, MatchEnd } from '../core/LobbyClient.js';
import { sideCss, sideLook } from '../core/modes.js';
import { el } from './dom.js';
import { earlyEndText, matchResultText } from './format.js';
import { scoreHead, scoreRows } from './scoreTable.js';

export type MatchEndInfo = Pick<LobbyClient, 'dismissMatchEnd' | 'matchEnd' | 'playerId'>;

/**
 * The end of a match: who won, how each round went, and what everybody did
 * and picked. Stays until the player closes it; the room is waiting behind it.
 */
export class MatchEndUi {
  private readonly root = el('div', 'room match-end');
  private shown: MatchEnd | null = null;

  constructor(parent: HTMLElement, private readonly info: MatchEndInfo) {
    // Keys pressed on its button are not for the game underneath.
    for (const type of ['keydown', 'keyup'] as const) this.root.addEventListener(type, (e) => e.stopPropagation());
    this.root.hidden = true;
    parent.append(this.root);
  }

  update(): void {
    const { matchEnd } = this.info;
    if (matchEnd === this.shown) return;
    this.shown = matchEnd;
    this.root.hidden = !matchEnd;
    this.root.replaceChildren(...(matchEnd ? [this.card(matchEnd)] : []));
  }

  dispose(): void {
    this.root.remove();
  }

  private card(end: MatchEnd): HTMLElement {
    const title = el('h1', '', matchResultText(end.winner >= 0 ? sideLook(end.winner).name : null));
    if (end.winner >= 0) title.style.color = sideCss(end.winner);
    const early = earlyEndText(end.rounds.length, end.roundPoints.length);
    const close = el('button', 'menu-button primary', 'Back to the room');
    close.type = 'button';
    close.addEventListener('click', () => this.info.dismissMatchEnd());
    return el('div', 'room-card',
      title,
      ...(early ? [el('p', 'room-status', early)] : []),
      el('div', 'score-card', this.rounds(end)),
      el('div', 'score-card', el('table', '', scoreHead(), el('tbody', '', ...scoreRows(end.standings, end.sides, this.info.playerId)))),
      close,
    );
  }

  /** Team points of each side in each round, with the winner's marked, and what that adds up to. */
  private rounds({ roundPoints, rounds, sides }: MatchEnd): HTMLElement {
    const head = el('tr', '', el('th', '', 'Team points'),
      ...roundPoints.map((worth, i) => el('th', '', `Round ${i + 1}`, el('small', '', `worth ${worth}`))), el('th', '', 'Match'));
    return el('table', 'round-table', el('thead', '', head), el('tbody', '', ...sides.map(({ side, points }) => {
      const name = el('td', '', sideLook(side).name), row = el('tr', '', name,
        ...roundPoints.map((_, i) => {
          const round = rounds[i];
          return el('td', round?.winner === side ? 'won' : '', round ? String(round.sides.find((s) => s.side === side)?.points ?? 0) : '–');
        }),
        el('td', 'total', String(points)));
      row.style.setProperty('--side', sideCss(side));
      return row;
    })));
  }
}
