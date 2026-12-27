import type { LobbyClient } from '../core/LobbyClient.js';
import { el } from './dom.js';
import { escLeavesFullscreen } from './fullscreen.js';
import { formatClock, ordinal, pingQuality, placeOf, winnerText } from './format.js';

/** What the match UI shows. LobbyClient is one. */
export type MatchInfo = Pick<LobbyClient, 'playerId' | 'result' | 'rttMs' | 'standings' | 'timeLeft'>;

const COLUMNS = ['Player', 'Kills', 'Deaths', 'Assists', 'Damage'];

/**
 * The round clock between your place and your kills, the ping (when the debug HUD isn't there to show it), the scoreboard (hold Tab) and the end screen, as DOM over
 * the game. Reads the lobby each frame and touches the page only when
 * something changed.
 */
export class MatchUi {
  private readonly clock = el('div', 'match-clock');
  private readonly place = el('b');
  private readonly of = el('small');
  private readonly kills = el('b');
  private readonly killsLabel = el('small');
  private readonly placeBox = el('div', 'match-stat', this.place, this.of);
  private readonly top = el('div', 'match-top', this.placeBox, this.clock, el('div', 'match-stat', this.kills, this.killsLabel));
  private readonly ping = el('div', 'match-ping');
  private readonly title = el('h2');
  private readonly body = el('tbody');
  private readonly footer = el('p', 'score-footer');
  private readonly board: HTMLElement;
  private tabHeld = false;
  private shownRows = '';

  constructor(root: HTMLElement, private readonly info: MatchInfo, private readonly onLeave: () => void) {
    const head = el('tr', '', ...COLUMNS.map((c) => el('th', '', c)));
    this.board = el('div', 'score-screen', el('div', 'score-card', this.title, el('table', '', el('thead', '', head), this.body), this.footer));
    this.board.hidden = true;
    root.append(this.top, this.ping, this.board);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
  }

  update(now: number): void {
    const { result } = this.info;
    const left = this.info.timeLeft(now);
    this.top.hidden = result !== null;
    setText(this.clock, formatClock(left));
    this.clock.classList.toggle('ending', left <= 10_000);

    const { standings, playerId } = this.info, place = placeOf(standings, playerId);
    const kills = standings.find((s) => s.playerId === playerId)?.kills ?? 0;
    setText(this.place, place ? ordinal(place) : '–');
    setText(this.of, `of ${standings.length}`);
    this.placeBox.classList.toggle('first', place === 1 && kills > 0);
    setText(this.kills, String(kills));
    setText(this.killsLabel, kills === 1 ? 'kill' : 'kills');

    const ms = Math.round(this.info.rttMs);
    setText(this.ping, `${ms} ms`);
    this.ping.dataset.quality = pingQuality(ms);

    this.board.hidden = !result && !this.tabHeld;
    if (this.board.hidden) return;
    this.board.classList.toggle('final', result !== null);
    setText(this.title, result ? winnerText(result.winner) : 'Free-for-All');
    setText(this.footer, result ? `Next match starting in ${Math.ceil(left / 1000)}` : 'Esc: leave the match');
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

  private showRows(): void {
    const rows = this.info.standings;
    const key = JSON.stringify(rows);
    if (key === this.shownRows) return;
    this.shownRows = key;
    this.body.replaceChildren(...rows.map((r) => el('tr', r.playerId === this.info.playerId ? 'me' : '',
      ...[r.name, r.kills, r.deaths, r.assists, r.damage].map((v) => el('td', '', String(v))))));
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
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
