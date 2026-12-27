import { afterEach, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { HEARTBEAT_TIMEOUT_MS, type Heartbeat } from '@wiz/protocol';
import { readOpenTicket } from '@wiz/protocol/tickets';
import { LobbyDirectory, createMainServer } from '../src/index.js';

const beat = (serverId: string, over: Partial<Heartbeat> = {}): Heartbeat => ({
  serverId, url: null, port: 8787,
  lobbies: [{ id: 'test', name: 'Test Lobby', modeId: 'ffa', mapId: 'level1', players: 2, maxPlayers: 16, private: false }], ...over,
});

describe('LobbyDirectory', () => {
  it('lists lobbies while their server reports in, and forgets them when it goes quiet', () => {
    let now = 0;
    const d = new LobbyDirectory(() => now);
    expect(d.join('test', 'h')).toBeNull();
    d.heartbeat(beat('a'));
    now = HEARTBEAT_TIMEOUT_MS;
    expect(d.list()).toHaveLength(1);
    now++;
    expect(d.list()).toEqual([]);
    expect(d.join('test', 'h')).toBeNull();
  });

  it('sends players to the server\'s own address, or our host if it has none', () => {
    const d = new LobbyDirectory(() => 0);
    d.heartbeat(beat('a'));
    expect(d.join('test', '192.168.1.5')).toEqual({ url: 'ws://192.168.1.5:8787', ticket: 'test' });
    d.heartbeat(beat('restarted')); // same address: takes the old one's place
    expect(d.list()).toHaveLength(1);
    const e = new LobbyDirectory(() => 0);
    e.heartbeat(beat('b', { url: 'wss://eu1.example.com' }));
    expect(e.join('test', 'h')!.url).toBe('wss://eu1.example.com');
  });
});

describe('private lobbies', () => {
  it('go to the server with the fewest lobbies, and can be joined before it reports them', () => {
    let now = 0;
    const d = new LobbyDirectory(() => now);
    expect(d.reserve('mine', 'h')).toBeNull();
    d.heartbeat(beat('busy', { port: 1 }));
    d.heartbeat(beat('idle', { port: 2, lobbies: [] }));
    expect(d.reserve('mine', 'h')).toBe('ws://h:2');
    expect(d.join('mine', 'h')).toEqual({ url: 'ws://h:2', ticket: 'mine' });
    expect(d.join('other', 'h')).toBeNull();
    now = 5000;
    d.heartbeat(beat('idle', { port: 2, lobbies: [{ ...beat('').lobbies[0]!, id: 'mine', private: true }] }));
    expect(d.list().map((l) => l.id)).toEqual(['test']); // not listed for everybody
    expect(d.join('mine', 'h')).not.toBeNull();
  });
});

describe('HTTP API', () => {
  let server: Server | null = null;
  afterEach(() => server?.close());

  async function start() {
    server = createMainServer(new LobbyDirectory(), 'secret');
    await new Promise<void>((done) => server!.listen(0, '127.0.0.1', done));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const post = (path: string, body?: string, key = 'secret') =>
      fetch(base + path, { method: 'POST', headers: { authorization: `Bearer ${key}` }, ...(body === undefined ? {} : { body }) });
    return { base, post };
  }

  it('takes heartbeats from game servers and tells players where to go', async () => {
    const { base, post } = await start();
    expect((await post('/lobbies/test/join')).status).toBe(404);
    expect((await post('/servers/heartbeat', JSON.stringify(beat('a')))).status).toBe(200);
    expect(await (await fetch(`${base}/lobbies`)).json()).toEqual(beat('a').lobbies);
    const joined = await post('/lobbies/test/join');
    expect(joined.headers.get('access-control-allow-origin')).toBe('*');
    expect(await joined.json()).toEqual({ url: 'ws://127.0.0.1:8787', ticket: 'test' });
  });

  it('hands out a new private lobby with a ticket that opens it', async () => {
    const { post } = await start();
    expect((await post('/lobbies')).status).toBe(503);
    await post('/servers/heartbeat', JSON.stringify(beat('a')));
    const made = (await (await post('/lobbies')).json()) as { lobbyId: string; url: string; ticket: string };
    expect(made.url).toBe('ws://127.0.0.1:8787');
    expect(readOpenTicket('secret', made.ticket)).toBe(made.lobbyId);
    expect(await (await post(`/lobbies/${made.lobbyId}/join`)).json()).toEqual({ url: made.url, ticket: made.lobbyId });
  });

  it('refuses strangers and nonsense', async () => {
    const { base, post } = await start();
    expect((await post('/servers/heartbeat', JSON.stringify(beat('a')), 'guess')).status).toBe(401);
    for (const bad of ['', '{', '[]', '{"serverId":"a"}', JSON.stringify(beat('a', { url: 'javascript:alert(1)' })), JSON.stringify(beat('a', { port: -1 })), 'x'.repeat(300_000)]) {
      expect((await post('/servers/heartbeat', bad)).status).toBe(400);
    }
    expect((await fetch(`${base}/nope`)).status).toBe(404);
    expect(await (await fetch(`${base}/lobbies`)).json()).toEqual([]);
  });
});
