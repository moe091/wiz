import type { LobbyClient } from '../core/LobbyClient.js';
import { EVERYWHERE } from './hearing.js';
import type { SoundOut } from './SoundOut.js';

/** What the lobby has to tell. LobbyClient is one. */
export type RoundInfo = Pick<LobbyClient, 'playing' | 'playerId' | 'result' | 'roster'>;

/** The beginning and the end of a round. */
export class MatchSounds {
  private wasPlaying = false;
  private hadResult = false;

  constructor(private readonly out: SoundOut) {}

  /** Call every frame. */
  update({ playing, playerId, result, roster }: RoundInfo): void {
    if (playing && !this.wasPlaying) this.out.play('round-start', EVERYWHERE);
    if (result && !this.hadResult) {
      const won = result.winnerSide >= 0
        ? roster.find((p) => p.id === playerId)?.side === result.winnerSide
        : result.winner !== null && result.standings[0]?.playerId === playerId;
      this.out.play(won ? 'round-won' : 'round-over', EVERYWHERE);
    }
    this.wasPlaying = playing;
    this.hadResult = result !== null;
  }
}
