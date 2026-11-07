import { describe, expect, it } from 'vitest';
import { idiv, isqrt } from '../src/fixed.js';
import { testRng } from './fixtures.js';

describe('idiv', () => {
  it('matches BigInt truncating division on random safe integers', () => {
    const rnd = testRng(42);
    for (let i = 0; i < 20000; i++) {
      const a = (rnd() * 2 ** 20 + rnd()) * (rnd() % 2 ? 1 : -1);
      const b = ((rnd() % 2 ? rnd() : rnd() % 1000) + 1) * (rnd() % 2 ? 1 : -1);
      expect(idiv(a, b)).toBe(Number(BigInt(a) / BigInt(b)));
    }
  });

  it('handles boundary cases', () => {
    expect(idiv(7, 2)).toBe(3);
    expect(idiv(-7, 2)).toBe(-3);
    expect(idiv(7, -2)).toBe(-3);
    expect(idiv(0, 5)).toBe(0);
    expect(idiv(2 ** 53 - 1, 3)).toBe(Number(BigInt(2 ** 53 - 1) / 3n));
    expect(() => idiv(1, 0)).toThrow();
  });
});

describe('isqrt', () => {
  it('is exact floor(sqrt(n))', () => {
    const rnd = testRng(7);
    for (let i = 0; i < 20000; i++) {
      const n = rnd() * 2 ** 20 + rnd();
      const r = isqrt(n);
      expect(r * r <= n && (r + 1) * (r + 1) > n).toBe(true);
    }
    for (const n of [0, 1, 2, 3, 4, 15, 16, 17, 2 ** 52]) {
      const r = isqrt(n);
      expect(r * r <= n && (r + 1) * (r + 1) > n).toBe(true);
    }
  });
});
