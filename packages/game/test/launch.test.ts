import { describe, expect, it } from 'vitest';
import { DEFAULT_MAP_ID } from '@wiz/maps';
import { optionsFromUrl } from '../src/launch.js';

const from = (query: string) => optionsFromUrl(new URLSearchParams(query));

describe('options from the URL', () => {
  it('plays the default level offline', () => {
    expect(from('')).toEqual({
      mode: { kind: 'offline', mapId: DEFAULT_MAP_ID, players: 1 }, playerName: 'player', graphics: 'sprites', autopilot: 'off',
    });
    expect(from('players=2').mode).toMatchObject({ players: 2 });
  });

  it('picks the level by id, offline and for the simulated server', () => {
    expect(from('map=other').mode).toMatchObject({ kind: 'offline', mapId: 'other' });
    expect(from('net=sim&map=other').mode).toMatchObject({ kind: 'simulated', mapId: 'other' });
  });

  it('reads network conditions', () => {
    expect(from('net=sim').mode).toMatchObject({ bots: 1, link: { latencyMs: 50, jitterMs: 10, loss: 0 } });
    expect(from('net=sim&rtt=120&jitter=20&loss=5&bots=0').mode).toMatchObject({ bots: 0, link: { latencyMs: 60, jitterMs: 20, loss: 0.05 } });
    expect(from('server=ws://h:1').mode).toEqual({ kind: 'server', url: 'ws://h:1', link: null });
    expect(from('server=ws://h:1&rtt=80').mode).toMatchObject({ link: { latencyMs: 40, jitterMs: 0, loss: 0 } });
  });

  it('reads the testing switches', () => {
    expect(['auto=1', 'auto=move', 'auto=0'].map((q) => from(q).autopilot)).toEqual(['full', 'move', 'off']);
    expect(from('gfx=debug').graphics).toBe('debug');
  });
});
