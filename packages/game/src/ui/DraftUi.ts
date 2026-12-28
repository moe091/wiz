import type { DraftOffer } from '@wiz/protocol';
import { UPGRADES, canTake, replacedBy, type Build } from '@wiz/sim';
import type { LobbyClient } from '../core/LobbyClient.js';
import { sideCss, sideLook } from '../core/modes.js';
import { describeBuild, kindName, rarityLook, upgradeLook } from '../core/upgrades.js';
import { el } from './dom.js';
import { formatClock, waitingText } from './format.js';
import { matchScore } from './matchScore.js';

export type DraftInfo = Pick<LobbyClient, 'command' | 'draft' | 'match' | 'names' | 'playerId' | 'roster' | 'timeLeft'>;

/** New options can't be picked for this long, or a double click would take one unseen. */
const SETTLE_MS = 350;

/**
 * Picking upgrades before a round: the options (click, or keys 1 to 8), the
 * score of the match, and what everybody has so far. Shows itself while there
 * is a draft. Whoever is allowed to, for testing, can also take anything from a
 * list of all upgrades. A click is only a request; what is shown is what the server says.
 */
export class DraftUi {
  private readonly clock = el('div', 'match-clock');
  private readonly content = el('div', 'draft-content');
  private readonly root = el('div', 'room draft', el('div', 'room-card', this.clock, this.content));
  private shown = '';
  private offer: DraftOffer | null = null;
  private offeredAt = 0;

  constructor(parent: HTMLElement, private readonly info: DraftInfo) {
    this.root.hidden = true;
    parent.append(this.root);
    window.addEventListener('keydown', this.onKeyDown);
  }

  update(now: number): void {
    const { draft, match, roster } = this.info;
    this.root.hidden = !draft || !match;
    if (!draft || !match) {
      this.offer = null;
      return;
    }
    const left = this.info.timeLeft(now), clock = formatClock(left);
    if (this.clock.textContent !== clock) this.clock.textContent = clock;
    this.clock.classList.toggle('ending', left <= 10_000);
    if (draft.offer?.number !== this.offer?.number) this.offeredAt = now;
    this.offer = draft.offer;

    const key = JSON.stringify([draft, match, roster]);
    if (key === this.shown) return;
    this.shown = key;
    this.content.replaceChildren(...this.draw(draft, match));
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    this.root.remove();
  }

  private draw({ offer, takeAny, waiting }: NonNullable<DraftInfo['draft']>, match: NonNullable<DraftInfo['match']>): HTMLElement[] {
    const { names, playerId, roster } = this.info, round = match.played + 1, worth = match.roundPoints[match.played] ?? 0;
    const others = waiting.filter((id) => id !== playerId).map((id) => names.get(id) ?? '');
    const mine = roster.find((p) => p.id === playerId)?.upgrades ?? [];
    return [
      el('p', 'draft-round', `Round ${round} of ${match.roundPoints.length}, worth ${worth} ${worth === 1 ? 'point' : 'points'}`),
      ...(match.played > 0 ? [el('p', 'draft-score', matchScore(match))] : []),
      el('h1', '', offer ? 'Choose an upgrade' : 'Get ready'),
      el('p', 'room-status', offer ? (offer.picksLeft > 1 ? `${offer.picksLeft} picks left` : 'Last pick') : waitingText(others)),
      ...(offer ? [el('div', 'draft-options', ...offer.options.map((id, i) => this.option(id, i, mine)))] : []),
      ...(takeAny ? [this.everything(mine)] : []),
      el('div', 'draft-builds', ...match.sides.map((s) => s.side).sort((a, b) => a - b).map((side) => this.side(side, waiting))),
    ];
  }

  private option(id: number, index: number, mine: Build): HTMLButtonElement {
    const { name, text } = upgradeLook(id), rarity = rarityLook(id), old = replacedBy(mine, id), have = mine.filter((u) => u === id).length;
    const note = old !== null ? `Replaces ${upgradeLook(old).name}` : have ? `You have ${have}` : '';
    const b = el('button', 'draft-option', el('kbd', '', String(index + 1)), el('b', '', name), el('em', '', `${rarity.name} · ${kindName(id)}`), el('span', '', text), el('small', '', note));
    b.type = 'button';
    b.style.setProperty('--rarity', rarity.css);
    b.addEventListener('click', () => this.pick(index));
    return b;
  }

  /** Every upgrade there is. Taking one costs no pick; the round starts once everybody has made theirs. */
  private everything(mine: Build): HTMLElement {
    return el('section', 'draft-any', el('h2', '', 'Dev: take anything'), el('p', '', 'Free. Take these before your last pick.'),
      el('div', '', ...[...UPGRADES.keys()].map((id) => {
        const { name, text } = upgradeLook(id), b = el('button', '', name);
        b.type = 'button';
        b.title = text;
        b.disabled = !canTake(mine, id);
        b.style.setProperty('--rarity', rarityLook(id).css);
        b.addEventListener('click', () => this.info.command({ kind: 'take', upgrade: id }));
        return b;
      })));
  }

  private side(side: number, waiting: readonly number[]): HTMLElement {
    const { playerId, roster } = this.info;
    const box = el('section', 'room-side',
      el('h2', '', sideLook(side).name),
      el('ul', '', ...roster.filter((p) => p.side === side).map((p) => el('li', p.id === playerId ? 'me' : p.bot ? 'bot' : '',
        el('div', '', el('span', '', p.name), el('small', '', waiting.includes(p.id) ? 'choosing' : 'ready')),
        el('p', '', describeBuild(p.upgrades) || 'No upgrades yet'),
      ))),
    );
    box.style.setProperty('--side', sideCss(side));
    return box;
  }

  private pick(option: number): void {
    const { offer } = this;
    if (!offer || option >= offer.options.length || performance.now() - this.offeredAt < SETTLE_MS) return;
    this.info.command({ kind: 'pick', offer: offer.number, option });
    this.content.querySelectorAll('.draft-option')[option]?.classList.add('taken'); // until the server answers
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    const n = /^(?:Digit|Numpad)([1-9])$/.exec(e.code)?.[1];
    if (n && this.info.draft && !e.repeat) this.pick(Number(n) - 1);
  };
}
