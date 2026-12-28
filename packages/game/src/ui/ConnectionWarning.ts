import type { LobbyClient } from '../core/LobbyClient.js';
import { el } from './dom.js';

/** Flashing red text in the top left corner while the connection stalls, so players know that it isn't the game or them. */
export class ConnectionWarning {
  private readonly root = el('div', 'connection-warning', el('b', '', 'Connection problem'), el('span', '', 'Packets are lost or late'));

  constructor(parent: HTMLElement, private readonly info: Pick<LobbyClient, 'connectionTrouble' | 'playing'>) {
    this.root.setAttribute('role', 'alert');
    this.root.hidden = true;
    parent.append(this.root);
  }

  /** Call each frame. */
  update(): void {
    this.root.hidden = !(this.info.playing && this.info.connectionTrouble);
  }

  dispose(): void {
    this.root.remove();
  }
}
