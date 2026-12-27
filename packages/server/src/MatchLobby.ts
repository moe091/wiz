import { TICK_RATE } from '@wiz/sim';
import type { LobbyListing, RoomCommand } from '@wiz/protocol';
import type { ClientLink } from './ClientLink.js';
import type { GameMode } from './GameMode.js';
import { Lobby, type Bot, type LobbyOptions, type Member } from './Lobby.js';
import { Room } from './Room.js';
import type { Level } from './Round.js';

export interface MatchLobbySettings extends LobbyOptions {
  readonly mode: GameMode;
  readonly level: Level;
  readonly newBot: () => Bot;
}

/** An abandoned match stays this long, so that someone who lost the connection finds it again. */
const ABANDONED_TICKS = 60 * TICK_RATE;

/**
 * A match among friends: a room in which people pick sides and add bots, the
 * match once the host starts it, then back to the room. Closes when everybody
 * has gone.
 *
 * During a match the places stay the same. A bot takes over from whoever
 * leaves, and whoever joins takes over a bot.
 */
export class MatchLobby extends Lobby {
  private readonly room = new Room();
  private empty = 0;

  constructor(private readonly settings: MatchLobbySettings) {
    super(settings);
  }

  get listing(): LobbyListing {
    const { id, name, mode, level } = this.settings;
    return { id, name, modeId: mode.id, mapId: level.id, players: this.members.size, maxPlayers: this.room.capacity, private: true };
  }

  override get expired(): boolean {
    return this.empty > ABANDONED_TICKS;
  }

  override tick(): void {
    super.tick();
    this.empty = this.room.hostId < 0 ? this.empty + 1 : 0;
  }

  protected admit(link: ClientLink, name: string): Member | null {
    const side = this.room.freeSide();
    if (side >= 0) return this.seat(name, side, link, null);
    const bot = this.members.get(this.room.spareBot());
    if (!bot) return null;
    this.room.handOver(bot.id, false);
    return this.replace(bot, name, link, null);
  }

  protected override greet(m: Member): void {
    if (this.inRoom) this.sendRoom(m);
  }

  protected release(m: Member): void {
    if (this.inRoom) {
      this.room.leave(m.id);
      this.remove(m);
      this.sendRoom(); // there may be a new host
    } else {
      this.room.handOver(m.id, true);
      this.replace(m, this.botName(), null, this.settings.newBot());
    }
  }

  protected override sideOf(id: number): number {
    return this.room.sideOf(id);
  }

  protected afterRound(): { readonly next: 'room'; readonly mapId: string } {
    return { next: 'room', mapId: this.settings.level.id };
  }

  protected proceed(): void {
    this.endRounds();
    this.sendRoom();
  }

  protected override command(m: Member, c: RoomCommand): void {
    if (!this.inRoom) return; // sent just before the match started
    const { room } = this;
    if (c.kind === 'side') return this.changed(room.move(m.id, c.side));
    if (m.id !== room.hostId) return;
    switch (c.kind) {
      case 'format':
        return this.changed(room.setFormat(c.format));
      case 'addBot':
        if (!room.isFree(c.side)) return;
        this.seat(this.botName(), c.side, null, this.settings.newBot());
        return this.changed([]);
      case 'removeBot':
        if (!room.isBot(c.playerId)) return;
        room.leave(c.playerId);
        return this.changed([c.playerId]);
      case 'start':
        if (room.canStart) this.startRound(this.settings.mode, this.settings.level);
        return;
    }
  }

  private get inRoom(): boolean {
    return this.round === null;
  }

  private seat(name: string, side: number, link: ClientLink | null, bot: Bot | null): Member {
    return this.add(name, link, bot, (id) => this.room.sit(id, side, bot !== null));
  }

  /** Lets everybody know after a change to the room. `gone` lost their place; null: nothing changed after all. */
  private changed(gone: readonly number[] | null): void {
    if (!gone) return;
    for (const id of gone) {
      const m = this.members.get(id);
      if (m) this.remove(m);
    }
    this.broadcastRoster();
    this.sendRoom();
  }

  /** To one member, or to all. */
  private sendRoom(to?: Member): void {
    const { mode, level } = this.settings, { hostId, format } = this.room;
    const msg = { type: 'room', modeId: mode.id, mapId: level.id, hostId, format } as const;
    if (to) to.link?.send(msg, 'reliable');
    else this.broadcast(msg);
  }
}
