import type { LobbyListing } from '@wiz/protocol';
import type { ClientLink } from './ClientLink.js';
import type { GameMode } from './GameMode.js';
import { Lobby, type Bot, type LobbyOptions, type Member } from './Lobby.js';
import type { Level, Round } from './Round.js';

export interface DropInLobbySettings extends LobbyOptions {
  readonly mode: GameMode;
  /** Played in turn, one per round. */
  readonly levels: readonly Level[];
  /** Default 16. */
  readonly maxPlayers?: number;
  /** Bots make up the numbers while fewer than this many play. They come and go with the players; an empty lobby has none. */
  readonly fill?: { readonly players: number; readonly bot: () => Bot };
}

/** Always playing, one round after another. People come and go as they like. */
export class DropInLobby extends Lobby {
  declare round: Round;
  private readonly maxPlayers: number;
  /** Bots that leave when enough others play. */
  private readonly fillers = new Set<Member>();

  constructor(private readonly settings: DropInLobbySettings) {
    super(settings);
    if (settings.levels.length === 0) throw new RangeError('a lobby needs a level');
    this.maxPlayers = settings.maxPlayers ?? 16;
    if (this.maxPlayers > this.idLimit) throw new RangeError('too many players');
    this.proceed();
  }

  get listing(): LobbyListing {
    const { id, name, mode } = this.settings;
    return { id, name, modeId: mode.id, mapId: this.round.level.id, players: this.members.size, maxPlayers: this.maxPlayers, private: false };
  }

  /** Adds a server-side player driven by a function. Stays, unlike those from the `fill` setting. */
  addBot(bot: Bot): number {
    if (this.members.size >= this.maxPlayers) throw new Error('lobby full');
    const { id } = this.add(this.botName(), null, bot);
    this.broadcastRoster();
    return id;
  }

  protected admit(link: ClientLink, name: string): Member | null {
    if (this.members.size >= this.maxPlayers) return null;
    const m = this.add(name, link, null);
    this.fillUp();
    return m;
  }

  protected release(m: Member): void {
    this.remove(m);
    this.fillUp();
  }

  protected afterRound(): { readonly next: 'round'; readonly mapId: string } {
    return { next: 'round', mapId: this.levelOf(this.nextNumber).id };
  }

  protected proceed(): void {
    this.startRound(this.settings.mode, this.levelOf(this.nextNumber));
  }

  private levelOf(roundNumber: number): Level {
    return this.settings.levels[(roundNumber - 1) % this.settings.levels.length]!;
  }

  /** Adds or removes fillers until there are as many as needed. The newest go first. */
  private fillUp(): void {
    const { fill } = this.settings;
    if (!fill) return;
    const played = [...this.members.values()].some((m) => m.link);
    const wanted = played ? Math.max(0, Math.min(fill.players, this.maxPlayers) - (this.members.size - this.fillers.size)) : 0;
    for (const m of [...this.fillers].slice(wanted)) {
      this.fillers.delete(m);
      this.remove(m);
    }
    while (this.fillers.size < wanted) this.fillers.add(this.add(this.botName(), null, fill.bot()));
  }
}
