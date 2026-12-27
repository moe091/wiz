import { ROOM_FORMATS, sameFormat, type RoomCommand, type RoomFormat } from '@wiz/protocol';
import type { LobbyClient } from '../core/LobbyClient.js';
import { modeName, sideCss, sideLook } from '../core/modes.js';
import { el } from './dom.js';
import { formatName } from './format.js';

export type RoomInfo = Pick<LobbyClient, 'matchEnd' | 'playerId' | 'room' | 'roster' | 'command'>;

export interface RoomUiOptions {
  /** The address that brings friends here, if there is one. */
  readonly invite: string | null;
  readonly onLeave: () => void;
}

/**
 * The room before and between matches: who is on which side, and for the host
 * the controls to set it up and start. Shows itself while there is a room, once the last match has been looked at.
 * Every click is only a request; what is shown is what the server says.
 */
export class RoomUi {
  private readonly root = el('div', 'room');
  private shown = '';

  constructor(parent: HTMLElement, private readonly info: RoomInfo, private readonly options: RoomUiOptions) {
    // Keys pressed on its buttons are not for the game underneath.
    for (const type of ['keydown', 'keyup'] as const) this.root.addEventListener(type, (e) => e.stopPropagation());
    this.root.hidden = true;
    parent.append(this.root);
  }

  update(): void {
    const { room, roster, playerId, matchEnd } = this.info;
    this.root.hidden = !room || matchEnd !== null;
    if (!room) return;
    const key = JSON.stringify([room, roster, playerId]);
    if (key === this.shown) return;
    this.shown = key;
    const focused = (document.activeElement as HTMLElement | null)?.dataset.id;
    this.root.replaceChildren(this.card(room));
    if (focused) this.root.querySelector<HTMLElement>(`[data-id="${focused}"]`)?.focus();
  }

  dispose(): void {
    this.root.remove();
  }

  private card(room: NonNullable<RoomInfo['room']>): HTMLElement {
    const { roster, playerId } = this.info, { format } = room;
    const host = room.hostId === playerId, hostName = roster.find((p) => p.id === room.hostId)?.name ?? '';
    const ready = new Set(roster.map((p) => p.side)).size >= 2;

    const start = this.button('start', 'Start Match', { kind: 'start' }, 'primary');
    start.disabled = !ready;
    const leave = el('button', 'menu-button', 'Leave');
    leave.type = 'button';
    leave.addEventListener('click', this.options.onLeave);
    const status = host ? (ready ? '' : 'At least two sides need a player or a bot.') : `Waiting for ${hostName} to start the match.`;

    return el('div', 'room-card',
      el('h1', '', modeName(room.modeId)),
      ...(this.options.invite ? [this.inviteLine(this.options.invite)] : []),
      host ? this.formats(format) : el('p', 'room-format', formatName(format)),
      el('div', 'room-sides', ...Array.from({ length: format.sides }, (_, side) => this.side(side, format, host))),
      el('p', 'room-status', status),
      el('div', 'room-actions', leave, ...(host ? [start] : [])),
    );
  }

  private formats(current: RoomFormat): HTMLElement {
    const people = this.info.roster.filter((p) => !p.bot).length;
    return el('div', 'room-formats', ...ROOM_FORMATS.map((format) => {
      const b = this.button(`format-${formatName(format)}`, formatName(format), { kind: 'format', format });
      b.setAttribute('aria-pressed', String(sameFormat(format, current)));
      b.disabled = people > format.sides * format.sideSize;
      if (b.disabled) b.title = 'Too many players here for this';
      return b;
    }));
  }

  private side(side: number, { sideSize }: RoomFormat, host: boolean): HTMLElement {
    const { roster, playerId, room } = this.info;
    const players = roster.filter((p) => p.side === side), mine = players.some((p) => p.id === playerId);
    const free = sideSize - players.length;
    const places = players.map((p) => el('li', p.id === playerId ? 'me' : p.bot ? 'bot' : '',
      el('span', '', p.name),
      ...(p.id === room?.hostId ? [el('small', '', 'host')] : []),
      ...(p.bot && host ? [this.remove(p.id, p.name)] : []),
    ));
    for (let i = 0; i < free; i++) places.push(el('li', 'free', 'Empty'));
    // Bots make room for people, so only a side full of people is closed.
    const canJoin = !mine && (free > 0 || players.some((p) => p.bot));
    const box = el('section', 'room-side',
      el('h2', '', sideLook(side).name),
      el('ul', '', ...places),
      el('div', 'room-side-actions',
        ...(canJoin ? [this.button(`side-${side}`, 'Join', { kind: 'side', side })] : []),
        ...(host && free > 0 ? [this.button(`bot-${side}`, 'Add bot', { kind: 'addBot', side })] : []),
      ),
    );
    box.style.setProperty('--side', sideCss(side));
    return box;
  }

  private remove(playerId: number, name: string): HTMLButtonElement {
    const b = this.button(`remove-${playerId}`, '×', { kind: 'removeBot', playerId });
    b.className = 'room-remove';
    b.setAttribute('aria-label', `Remove ${name}`);
    return b;
  }

  private button(id: string, label: string, command: RoomCommand, style = ''): HTMLButtonElement {
    const b = el('button', `menu-button ${style}`.trim(), label);
    b.type = 'button';
    b.dataset.id = id; // keeps the focus when the room is drawn again
    b.addEventListener('click', () => this.info.command(command));
    return b;
  }

  private inviteLine(invite: string): HTMLElement {
    const link = el('input', 'menu-name');
    link.value = invite;
    link.readOnly = true;
    link.setAttribute('aria-label', 'Invite link');
    link.addEventListener('focus', () => link.select());
    const copy = el('button', 'menu-button', 'Copy link');
    copy.type = 'button';
    copy.addEventListener('click', () => {
      void copyFrom(link).then((done) => {
        copy.textContent = done ? 'Copied' : 'Press Ctrl+C';
        setTimeout(() => (copy.textContent = 'Copy link'), 1500);
      });
    });
    return el('div', 'room-invite', el('span', '', 'Send this link to your friends'), el('div', '', link, copy));
  }
}

/** The clipboard API only exists on secure pages; the old way also works over plain HTTP. */
async function copyFrom(input: HTMLInputElement): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(input.value);
    return true;
  } catch {
    input.select();
    return document.execCommand('copy');
  }
}
