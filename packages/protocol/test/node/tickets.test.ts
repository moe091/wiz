import { describe, expect, it } from 'vitest';
import { readOpenTicket, signOpenTicket } from '../../src/node/tickets.js';

describe('tickets that open a lobby', () => {
  it('are good for a minute, with the right key only', () => {
    const t = signOpenTicket('key', 'a-B_9', 1000);
    expect(readOpenTicket('key', t, 1000)).toBe('a-B_9');
    expect(readOpenTicket('key', t, 61_000)).toBe('a-B_9');
    expect(readOpenTicket('key', t, 61_001)).toBeNull();
    expect(readOpenTicket('other', t, 1000)).toBeNull();
  });

  it('can\'t be altered or made up', () => {
    const [id, expires, mac] = signOpenTicket('key', 'mine', 1000).split('.') as [string, string, string];
    for (const bad of [`yours.${expires}.${mac}`, `${id}.zzzzzzzz.${mac}`, `${id}.${expires}.${mac.slice(1)}`, `${id}.${expires}`, 'test', '', '..']) {
      expect(readOpenTicket('key', bad, 1000), bad).toBeNull();
    }
    expect(() => signOpenTicket('key', 'a.b')).toThrow();
  });
});
