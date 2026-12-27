import type { MatchStanding, SideScore } from '@wiz/protocol';
import { sideCss, sideLook } from '../core/modes.js';
import { describeBuild } from '../core/upgrades.js';
import { el } from './dom.js';

const COLUMNS = ['Player', 'Kills', 'Deaths', 'Assists', 'Damage'];

export const scoreHead = (): HTMLElement => el('thead', '', el('tr', '', ...COLUMNS.map((c) => el('th', '', c))));

/** One row per player with their build, under their side's points if there are sides. Both best first. */
export function scoreRows(standings: readonly MatchStanding[], sides: readonly SideScore[], me: number): HTMLElement[] {
  const row = (r: MatchStanding): HTMLElement => {
    const build = describeBuild(r.upgrades);
    return el('tr', r.playerId === me ? 'me' : '',
      el('td', '', r.name, ...(build ? [el('small', '', build)] : [])),
      ...[r.kills, r.deaths, r.assists, r.damage].map((v) => el('td', '', String(v))));
  };
  if (sides.length === 0) return standings.map(row);
  return sides.flatMap(({ side, points }) => {
    const total = el('td', '', `${points} ${points === 1 ? 'point' : 'points'}`), head = el('tr', 'side', el('td', '', sideLook(side).name), total);
    total.colSpan = COLUMNS.length - 1;
    head.style.color = sideCss(side);
    return [head, ...standings.filter((r) => r.side === side).map(row)];
  });
}
