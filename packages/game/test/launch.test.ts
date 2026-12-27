import { describe, expect, it } from 'vitest';
import { DEFAULT_MAP_ID } from '@wiz/maps';
import { inviteLink, optionsFromUrl, withInvite } from '../src/launch.js';

const from = (query: string) => optionsFromUrl(new URLSearchParams(query), { debug: true, clean: false });

describe('options from the URL', () => {
  it('shows the menu when the URL asks for no game', () => {
    expect(from('')).toEqual({ mode: null, invitedTo: null, playerName: null, settings: { graphics: 'sprites', autopilot: 'off', botDifficulty: 'medium', debug: true, cleanView: false }, link: null });
    expect(from('name=moe&rtt=80')).toMatchObject({ mode: null, playerName: 'moe', link: { latencyMs: 40 } });
  });

  it('takes an invitation to a match, and makes links that carry one', () => {
    expect(from('match=a-B_9')).toMatchObject({ mode: null, invitedTo: 'a-B_9' });
    expect(from('match=').invitedTo).toBeNull();
    expect(withInvite('http://h/?name=moe', 'x')).toBe('http://h/?name=moe&match=x');
    expect(withInvite('http://h/?name=moe&match=x', null)).toBe('http://h/?name=moe');
    expect(inviteLink('http://h:5173/?name=moe&match=old', 'x')).toBe('http://h:5173/?match=x'); // not under our name
  });

  it('plays offline on request', () => {
    expect(from('offline=1').mode).toEqual({ kind: 'offline', mapId: DEFAULT_MAP_ID, players: 1 });
    expect(from('players=2').mode).toMatchObject({ players: 2 });
  });

  it('picks the level by id, offline and for the simulated server', () => {
    expect(from('map=other').mode).toMatchObject({ kind: 'offline', mapId: 'other' });
    expect(from('net=sim&map=other').mode).toMatchObject({ kind: 'simulated', mapId: 'other' });
  });

  it('reads network conditions', () => {
    expect(from('net=sim').mode).toMatchObject({ bots: 1, link: { latencyMs: 50, jitterMs: 10, loss: 0 } });
    expect(from('net=sim&rtt=120&jitter=20&loss=5&bots=0').mode).toMatchObject({ bots: 0, link: { latencyMs: 60, jitterMs: 20, loss: 0.05 } });
    expect(from('server=ws://h:1').mode).toEqual({ kind: 'server', url: 'ws://h:1', ticket: 'test', link: null, invite: null });
    expect(from('server=ws://h:1&rtt=80').mode).toMatchObject({ link: { latencyMs: 40, jitterMs: 0, loss: 0 } });
  });

  it('can shorten simulated rounds', () => {
    expect(from('net=sim').mode).toMatchObject({ roundSeconds: 300, intermissionSeconds: 15 });
    expect(from('net=sim&round=20&break=5').mode).toMatchObject({ roundSeconds: 20, intermissionSeconds: 5 });
  });

  it('reads the testing switches', () => {
    expect(['auto=1', 'auto=move', 'auto=0'].map((q) => from(q).settings.autopilot)).toEqual(['full', 'move', 'off']);
    expect(['clean=1', 'clean=0'].map((q) => from(q).settings.cleanView)).toEqual([true, false]);
    expect(['', 'clean=1', 'clean=0'].map((q) => optionsFromUrl(new URLSearchParams(q), { debug: true, clean: true }).settings.cleanView)).toEqual([true, true, false]);
    // Built without debug UI: the URL can't bring it back.
    expect(optionsFromUrl(new URLSearchParams('clean=0&gfx=debug'), { debug: false, clean: true }).settings)
      .toMatchObject({ debug: false, cleanView: true, graphics: 'sprites' });
    expect(['difficulty=easy', 'difficulty=hard', 'difficulty=silly'].map((q) => from(q).settings.botDifficulty)).toEqual(['easy', 'hard', 'medium']);
    expect(from('gfx=debug').settings.graphics).toBe('debug');
  });
});
