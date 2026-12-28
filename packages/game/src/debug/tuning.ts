import {
  DEFAULT_PLAYER_CONFIG, FIREBALL, SPELLS, SUBPX, SpellId, TICK_RATE, px, pxPerSec, pxPerSec2,
  type ConfigOverrides, type PlayerConfig, type SpellDef,
} from '@wiz/sim';

/** How a slider value (in friendly units) maps to sim units. */
type Kind = 'speed' | 'accel' | 'px' | 'raw';

/** Which config object a parameter lives in. */
type Target = 'player' | 'fireball';

interface Param {
  readonly target: Target;
  readonly key: string;
  readonly label: string;
  readonly kind: Kind;
  readonly min: number;
  readonly max: number;
  readonly step: number;
}

const UNIT: Record<Kind, string> = { speed: 'px/s', accel: 'px/s²', px: 'px', raw: '' };

const P = (key: keyof PlayerConfig, label: string, kind: Kind, min: number, max: number, step: number): Param =>
  ({ target: 'player', key, label, kind, min, max, step });
const F = (key: keyof SpellDef, label: string, kind: Kind, min: number, max: number, step: number): Param =>
  ({ target: 'fireball', key, label, kind, min, max, step });

const GROUPS: readonly { title: string; params: readonly Param[] }[] = [
  {
    title: 'Run',
    params: [
      P('maxRunSpeed', 'max speed', 'speed', 50, 1000, 10),
      P('groundAccel', 'ground accel', 'accel', 200, 20000, 100),
      P('groundDecel', 'ground decel', 'accel', 200, 20000, 100),
      P('airAccel', 'air accel', 'accel', 100, 10000, 50),
      P('airDecel', 'air decel', 'accel', 0, 10000, 50),
    ],
  },
  {
    title: 'Jump & gravity',
    params: [
      P('gravity', 'gravity', 'accel', 200, 8000, 50),
      P('maxFallSpeed', 'max fall', 'speed', 100, 3000, 10),
      P('jumpSpeed', 'jump speed', 'speed', 100, 2000, 10),
      P('jumpReleaseGravityMul', 'release grav ×', 'raw', 1, 6, 1),
      P('coyoteTicks', 'coyote ticks', 'raw', 0, 20, 1),
      P('jumpBufferTicks', 'buffer ticks', 'raw', 0, 20, 1),
    ],
  },
  {
    title: 'Levitate',
    params: [
      P('levitateTargetVy', 'target vy (−=up)', 'speed', -600, 300, 10),
      P('levitateAccel', 'push up', 'accel', 100, 10000, 50),
      P('levitateRiseDrag', 'slow a fast rise', 'accel', 50, 3000, 50),
      P('levitateDrag', 'slow a fast glide', 'accel', 50, 3000, 50),
      P('jumpHoldFromVy', 'hold jump from vy', 'speed', -600, 0, 10),
      P('levitateDrainPerTick', 'mana/tick', 'raw', 0, 500, 5),
    ],
  },
  {
    title: 'Dash',
    params: [
      P('dashSpeed', 'speed', 'speed', 100, 4000, 10),
      P('dashTurn', 'turn/tick (4096=360°)', 'raw', 0, 512, 2),
      P('dashAirAccel', 'air reverse accel', 'accel', 0, 30000, 100),
      P('dashAccel', 'ground reverse accel', 'accel', 500, 60000, 500),
      P('dashTicks', 'duration ticks', 'raw', 1, 120, 1),
      P('dashCooldownTicks', 'cooldown ticks', 'raw', 0, 600, 5),
      P('dashManaCost', 'mana cost', 'raw', 0, 10000, 100),
      P('dashCarryPct', 'extra speed kept %', 'raw', 0, 100, 5),
    ],
  },
  {
    title: 'Mana',
    params: [
      P('maxMana', 'max', 'raw', 1000, 50000, 500),
      P('manaRegenPerTick', 'regen/tick', 'raw', 0, 500, 5),
      P('manaRegenDelayTicks', 'regen delay ticks', 'raw', 0, 180, 1),
    ],
  },
  {
    title: 'Combat',
    params: [
      P('maxHp', 'max hp', 'raw', 10, 500, 5),
      P('respawnTicks', 'respawn ticks', 'raw', 1, 600, 10),
      P('spawnProtectTicks', 'spawn protect ticks', 'raw', 0, 300, 10),
    ],
  },
  {
    title: 'Fireball',
    params: [
      F('speed', 'speed', 'speed', 50, 2000, 10),
      F('inheritVelocityPct', '± player velocity %', 'raw', 0, 200, 5),
      F('minSpeedPct', 'min speed %', 'raw', 5, 100, 5),
      F('maxSpeedPct', 'max speed %', 'raw', 100, 400, 5),
      F('gravity', 'gravity', 'accel', 0, 3000, 10),
      F('size', 'hitbox vs players', 'px', 2, 36, 1),
      F('terrainSize', 'hitbox vs terrain', 'px', 2, 36, 1),
      F('manaCost', 'mana cost', 'raw', 0, 10000, 100),
      F('cooldownTicks', 'cooldown ticks', 'raw', 0, 120, 1),
      F('castTicks', 'startup ticks', 'raw', 0, 60, 1),
      F('directDamage', 'direct dmg', 'raw', 0, 200, 1),
      F('directKnockback', 'direct knockback', 'speed', 0, 2000, 10),
      F('splashDamage', 'splash dmg', 'raw', 0, 200, 1),
      F('splashRadius', 'splash radius', 'px', 0, 300, 2),
      F('splashHeight', 'wave height', 'px', 0, 300, 2),
      F('splashKnockback', 'splash knockback', 'speed', 0, 3000, 10),
    ],
  },
];

/** 0/1 config values shown as checkboxes. */
const TOGGLES: readonly Param[] = [P('jumpHoldLevitates', 'hold jump = levitate after the rise', 'raw', 0, 1, 1)];

const ALL: readonly Param[] = [...GROUPS.flatMap((g) => g.params), ...TOGGLES];
const id = (p: Param): string => `${p.target}.${p.key}`;

function defaultOf(p: Param): number {
  return p.target === 'player'
    ? DEFAULT_PLAYER_CONFIG[p.key as keyof PlayerConfig]
    : FIREBALL[p.key as keyof SpellDef];
}

function toSim(kind: Kind, v: number): number {
  if (kind === 'speed') return pxPerSec(v);
  if (kind === 'accel') return pxPerSec2(v);
  if (kind === 'px') return px(v);
  return Math.round(v);
}

function fromSim(kind: Kind, u: number): number {
  if (kind === 'speed') return Math.round((u * TICK_RATE) / SUBPX);
  if (kind === 'accel') return Math.round((u * TICK_RATE * TICK_RATE) / SUBPX);
  if (kind === 'px') return Math.round(u / SUBPX);
  return u;
}

const STORAGE_KEY = 'wiz.tuning.v6';

/** Changed values in sim units, by "target.key". */
type Overrides = Map<string, number>;

function loadSaved(): Overrides {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return new Map(Object.entries(raw ? (JSON.parse(raw) as Record<string, number>) : {}));
  } catch {
    return new Map();
  }
}

function save(o: Overrides): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(o)));
  } catch {
    // storage unavailable: tuning just won't persist
  }
}

function toConfig(o: Overrides): ConfigOverrides {
  const player: Partial<Record<keyof PlayerConfig, number>> = {};
  const fireball: Record<string, number> = {};
  let spellChanged = false;
  for (const p of ALL) {
    const v = o.get(id(p));
    if (v === undefined) continue;
    if (p.target === 'player') player[p.key as keyof PlayerConfig] = v;
    else {
      fireball[p.key] = v;
      spellChanged = true;
    }
  }
  return spellChanged ? { player, spells: SPELLS.map((s, i) => (i === SpellId.Fireball ? { ...s, ...fireball } : s)) } : { player };
}

export interface TuningPanel {
  /** Saved overrides at startup, to build the first session with. */
  readonly overrides: ConfigOverrides;
}

/**
 * Live tuning of movement, combat and the fireball. Changes rebuild the sim
 * with the new config and restore the current snapshot, so tuning never
 * resets the game. Offline only: online, the server owns the config.
 */
export function createTuningPanel(root: HTMLElement, handlers: { onChange: (overrides: ConfigOverrides) => void }): TuningPanel {
  const overrides = loadSaved();
  for (const [k, v] of overrides) {
    if (!ALL.some((p) => id(p) === k) || !Number.isSafeInteger(v)) overrides.delete(k);
  }

  root.innerHTML = '';
  const header = el('div', 'panel-header');
  const title = el('strong');
  title.textContent = 'Tuning';
  const toggle = button('hide', () => {
    root.classList.toggle('collapsed');
    toggle.textContent = root.classList.contains('collapsed') ? 'show' : 'hide';
  });
  header.append(title, toggle);
  const body = el('div', 'panel-body');
  root.append(header, body);

  const derived = el('div', 'derived');
  const refreshers: (() => void)[] = [];
  const current = (p: Param): number => overrides.get(id(p)) ?? defaultOf(p);
  const value = (target: Target, key: string): number => current(ALL.find((p) => p.target === target && p.key === key)!);

  const commit = (p: Param, units: number): void => {
    if (units === defaultOf(p)) overrides.delete(id(p));
    else overrides.set(id(p), units);
    save(overrides);
    handlers.onChange(toConfig(overrides));
  };

  const updateDerived = (): void => {
    const g = value('player', 'gravity'), js = value('player', 'jumpSpeed');
    const jumpH = (js * js) / (2 * g) / SUBPX;
    const air = (2 * js) / g / TICK_RATE;
    const dash = (value('player', 'dashSpeed') * value('player', 'dashTicks')) / SUBPX;
    const maxMana = value('player', 'maxMana');
    const lev = value('player', 'levitateDrainPerTick');
    const levS = lev > 0 ? maxMana / lev / TICK_RATE : Infinity;
    const regen = value('player', 'manaRegenPerTick');
    const regenS = regen > 0 ? maxMana / regen / TICK_RATE + value('player', 'manaRegenDelayTicks') / TICK_RATE : Infinity;
    const dashCost = value('player', 'dashManaCost');
    const dashes = dashCost > 0 ? `${Math.floor(maxMana / dashCost)} dashes per full bar` : 'dashes are free';
    const fireballs = Math.floor(maxMana / Math.max(1, value('fireball', 'manaCost')));
    const hp = value('player', 'maxHp'), direct = Math.max(1, value('fireball', 'directDamage'));
    derived.textContent =
      `jump height ${jumpH.toFixed(0)} px · airtime ${air.toFixed(2)} s\n` +
      `dash distance ${dash.toFixed(0)} px · ${dashes}\n` +
      `full-bar levitate ${levS.toFixed(1)} s · empty→full ${regenS.toFixed(1)} s\n` +
      `${fireballs} fireballs per full bar · ${Math.ceil(hp / direct)} direct hits to kill`;
  };

  for (const t of TOGGLES) {
    const opt = el('label', 'check');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    const refresh = (): void => {
      cb.checked = current(t) !== 0;
    };
    cb.addEventListener('change', () => {
      commit(t, cb.checked ? 1 : 0);
      cb.blur();
    });
    refresh();
    refreshers.push(refresh);
    opt.append(cb, ' ' + t.label);
    body.append(opt);
  }

  for (const group of GROUPS) {
    const h = el('div', 'group-title');
    h.textContent = group.title;
    body.append(h);
    for (const p of group.params) {
      const row = el('div', 'row');
      const name = el('span', 'name');
      name.textContent = p.label;
      const shown = el('span', 'value');
      const slider = document.createElement('input');
      slider.type = 'range';
      slider.min = String(p.min);
      slider.max = String(p.max);
      slider.step = String(p.step);
      const refresh = (): void => {
        const v = fromSim(p.kind, current(p));
        slider.value = String(v);
        shown.textContent = `${v}${UNIT[p.kind] ? ' ' + UNIT[p.kind] : ''}`;
        row.classList.toggle('changed', overrides.has(id(p)));
      };
      slider.addEventListener('input', () => {
        commit(p, toSim(p.kind, Number(slider.value)));
        refresh();
        updateDerived();
      });
      // Don't let arrow keys keep steering the slider instead of the player.
      slider.addEventListener('pointerup', () => slider.blur());
      slider.addEventListener('change', () => slider.blur());
      refresh();
      refreshers.push(refresh);
      row.append(name, slider, shown);
      body.append(row);
    }
  }

  body.append(derived);

  const actions = el('div', 'actions');
  actions.append(
    button('reset defaults', () => {
      overrides.clear();
      refreshers.forEach((r) => r());
      updateDerived();
      save(overrides);
      handlers.onChange({});
    }),
    button('copy as code', async (b) => {
      const lines = ALL.filter((p) => overrides.has(id(p))).map((p) => {
        const v = fromSim(p.kind, overrides.get(id(p))!);
        const expr = p.kind === 'speed' ? `pxPerSec(${v})` : p.kind === 'accel' ? `pxPerSec2(${v})` : p.kind === 'px' ? `px(${v})` : String(v);
        return `  ${p.key}: ${expr}, // ${p.target === 'player' ? 'DEFAULT_PLAYER_CONFIG' : 'FIREBALL'}`;
      });
      const text = lines.length ? lines.join('\n') : '// no changes from defaults';
      try {
        await navigator.clipboard.writeText(text);
        b.textContent = 'copied!';
      } catch {
        console.log(text);
        b.textContent = 'see console';
      }
      setTimeout(() => (b.textContent = 'copy as code'), 1200);
    }),
  );
  body.append(actions);
  updateDerived();

  return { overrides: toConfig(overrides) };
}

function el(tag: string, cls?: string): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  return e;
}

function button(text: string, onClick: (b: HTMLButtonElement) => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.textContent = text;
  b.addEventListener('click', () => {
    onClick(b);
    b.blur();
  });
  return b;
}
