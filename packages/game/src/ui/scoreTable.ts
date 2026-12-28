import type { MatchStanding, SideScore } from '@wiz/protocol';
import { sideCss, sideLook } from '../core/modes.js';
import { describeBuild } from '../core/upgrades.js';
import { el } from './dom.js';

const COLUMNS = ['Player', 'Kills', 'Deaths', 'Assists', 'Damage'];

const head = (columns: readonly string[]): HTMLElement => el('thead', '', el('tr', '', ...columns.map((c) => el('th', '', c))));

/** The contents of a table: one row per player with their build, under their side's points if there are sides. Both best first. */
export function scoreTable(standings: readonly MatchStanding[], sides: readonly SideScore[], me: number): HTMLElement[] {
  const withShrines = sides.length > 0, columns = withShrines ? [COLUMNS[0]!, 'Shrines', ...COLUMNS.slice(1)] : COLUMNS;
  const row = (r: MatchStanding): HTMLElement => {
    const build = describeBuild(r.upgrades);
    return el('tr', r.playerId === me ? 'me' : '',
      el('td', '', r.name, ...(build ? [el('small', '', build)] : [])),
      ...[...(withShrines ? [r.shrines] : []), r.kills, r.deaths, r.assists, r.damage].map((v) => el('td', '', String(v))));
  };
  if (sides.length === 0) return [head(columns), el('tbody', '', ...standings.map(row))];
  return [head(columns), el('tbody', '', ...sides.flatMap(({ side, points }) => {
    const total = el('td', '', `${points} ${points === 1 ? 'point' : 'points'}`), title = el('tr', 'side', el('td', '', sideLook(side).name), total);
    total.colSpan = columns.length - 1;
    title.style.color = sideCss(side);
    return [title, ...standings.filter((r) => r.side === side).map(row)];
  }))];
}
