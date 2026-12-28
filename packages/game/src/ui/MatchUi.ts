import type { LobbyClient } from '../core/LobbyClient.js';
import { modeName, sideCss, sideLook } from '../core/modes.js';
import { el } from './dom.js';
import { escLeavesFullscreen } from './fullscreen.js';
import { formatClock, ordinal, pingQuality, placeOf, roundResultText, winnerText } from './format.js';
import { matchScore } from './matchScore.js';
import { scoreTable } from './scoreTable.js';

/** What the match UI shows. LobbyClient is one. */
export type MatchInfo = Pick<LobbyClient, 'draft' | 'match' | 'modeId' | 'playerId' | 'playing' | 'pointsToWin' | 'result' | 'roster' | 'rttMs' | 'sides' | 'standings' | 'timeLeft'>;

const NEXT_TEXT = { round: 'Next match starting', room: 'Final results', draft: 'New upgrades' } as const;

/**
 * The round clock (or the points that win the round) between your place and your kills (or your side's points and
 * the best other side's), the ping (when the debug HUD isn't there to show it), the scoreboard (hold Tab) and the end screen, as DOM over
 * the game. Reads the lobby each frame and touches the page only when
 * something changed.
 */
export class MatchUi {
  private readonly clock = el('div', 'match-clock');
  private readonly goal = el('b');
  private readonly goalBox = el('div', 'match-goal', el('small', '', 'First to'), this.goal);
  /** In a match of several rounds: which one this is, and the score so far. */
  private readonly round = el('div', 'match-round');
  private readonly place = el('b');
  private readonly of = el('small');
  private readonly kills = el('b');
  private readonly killsLabel = el('small');
  private readonly placeBox = el('div', 'match-stat', this.place, this.of);
  private readonly top = el('div', 'match-top', this.placeBox, el('div', '', this.clock, this.goalBox), el('div', 'match-stat', this.kills, this.killsLabel), this.round);
  private readonly ping = el('div', 'match-ping');
  private readonly title = el('h2');
  private readonly score = el('p', 'score-match');
  private readonly table = el('table');
  private readonly footer = el('p', 'score-footer');
  private readonly board: HTMLElement;
  private tabHeld = false;
  private shownRows = '';
  private shownMatch = '';

  constructor(root: HTMLElement, private readonly info: MatchInfo, private readonly onLeave: () => void) {
    this.board = el('div', 'score-screen', el('div', 'score-card', this.title, this.score, this.table, this.footer));
    this.board.hidden = true;
    root.append(this.top, this.ping, this.board);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
  }

  update(now: number): void {
    const { result, playing, match } = this.info;
    const left = this.info.timeLeft(now);
    this.top.hidden = !playing;
    const goal = this.info.pointsToWin;
    this.clock.hidden = goal > 0;
    this.goalBox.hidden = goal === 0;
    setText(this.goal, String(goal));
    setText(this.clock, formatClock(left));
    this.clock.classList.toggle('ending', left <= 10_000);

    if (this.info.sides.length > 0) this.showSides();
    else this.showPlace();

    this.showRound();

    const ms = Math.round(this.info.rttMs);
    setText(this.ping, `${ms} ms`);
    this.ping.dataset.quality = pingQuality(ms);

    this.ping.hidden = !this.inMatch;

    this.board.hidden = !result && !(playing && this.tabHeld);
    if (this.board.hidden) return;
    this.board.classList.toggle('final', result !== null);
    const side = result?.winnerSide ?? -1;
    const winner = side >= 0 ? sideLook(side).name : (result?.winner ?? null);
    setText(this.title, !result ? modeName(this.info.modeId) : match ? roundResultText(match.played, winner) : winnerText(winner));
    this.title.style.color = side >= 0 ? sideCss(side) : '';
    setText(this.footer, result ? `${NEXT_TEXT[result.next]} in ${Math.ceil(left / 1000)}` : 'Esc: leave the match');
    this.showRows();
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.top.remove();
    this.ping.remove();
    this.board.remove();
  }

  /** Not in the room, nor still on the way in. */
  private get inMatch(): boolean {
    return this.info.playing || this.info.result !== null || this.info.draft !== null;
  }

  /** Under the clock, and with the results. */
  private showRound(): void {
    const { match, result } = this.info;
    const key = JSON.stringify([match, result !== null]);
    if (key === this.shownMatch) return;
    this.shownMatch = key;
    const line = (withNames: boolean): (Node | string)[] =>
      match ? [`Round ${match.played + (result ? 0 : 1)} of ${match.roundPoints.length}`, el('span', '', 'Match ', matchScore(match, withNames))] : [];
    this.round.replaceChildren(...line(false));
    this.score.replaceChildren(...line(true));
  }

  private showPlace(): void {
    const { standings, playerId } = this.info, place = placeOf(standings, playerId);
    const kills = standings.find((s) => s.playerId === playerId)?.kills ?? 0;
    setText(this.place, place ? ordinal(place) : '–');
    setText(this.of, `of ${standings.length}`);
    this.placeBox.classList.toggle('first', place === 1 && kills > 0);
    setText(this.kills, String(kills));
    setText(this.killsLabel, kills === 1 ? 'kill' : 'kills');
    this.place.style.color = this.kills.style.color = '';
  }

  private showSides(): void {
    const { sides, roster, playerId } = this.info, mine = roster.find((p) => p.id === playerId)?.side;
    const show = (points: HTMLElement, label: HTMLElement, s: (typeof sides)[number] | undefined): void => {
      setText(points, s ? String(s.points) : '');
      setText(label, s ? sideLook(s.side).name : '');
      points.style.color = s ? sideCss(s.side) : '';
    };
    this.placeBox.classList.remove('first');
    show(this.place, this.of, sides.find((s) => s.side === mine));
    show(this.kills, this.killsLabel, sides.find((s) => s.side !== mine));
  }

  private showRows(): void {
    const { standings, sides, roster, playerId } = this.info;
    const key = JSON.stringify([standings, sides, roster]);
    if (key === this.shownRows) return;
    this.shownRows = key;
    const players = new Map(roster.map((p) => [p.id, p]));
    const rows = standings.map((s) => ({ ...s, side: players.get(s.playerId)?.side ?? -1, upgrades: players.get(s.playerId)?.upgrades ?? [] }));
    this.table.replaceChildren(...scoreTable(rows, sides, playerId));
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (!this.inMatch) return; // the room has its own controls
    if (e.code === 'Tab') {
      e.preventDefault(); // or it would move the focus around the page
      this.tabHeld = true;
    } else if (e.code === 'Escape' && !escLeavesFullscreen()) {
      this.onLeave();
    }
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    if (e.code === 'Tab') this.tabHeld = false;
  };

  private readonly onBlur = (): void => {
    this.tabHeld = false;
  };
}

function setText(e: HTMLElement, text: string): void {
  if (e.textContent !== text) e.textContent = text;
}
