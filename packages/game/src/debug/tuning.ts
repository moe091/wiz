import { DEFAULT_PLAYER_CONFIG, SUBPX, TICK_RATE, pxPerSec, pxPerSec2, type PlayerConfig } from '@wiz/sim';

/** How a slider value (in friendly units) maps to sim units. */
type Kind = 'speed' | 'accel' | 'raw';

interface Param {
  readonly key: keyof PlayerConfig;
  readonly label: string;
  readonly kind: Kind;
  readonly min: number;
  readonly max: number;
  readonly step: number;
}

const UNIT: Record<Kind, string> = { speed: 'px/s', accel: 'px/s²', raw: '' };

const GROUPS: readonly { title: string; params: readonly Param[] }[] = [
  {
    title: 'Run',
    params: [
      { key: 'maxRunSpeed', label: 'max speed', kind: 'speed', min: 50, max: 1000, step: 10 },
      { key: 'groundAccel', label: 'ground accel', kind: 'accel', min: 200, max: 20000, step: 100 },
      { key: 'groundDecel', label: 'ground decel', kind: 'accel', min: 200, max: 20000, step: 100 },
      { key: 'airAccel', label: 'air accel', kind: 'accel', min: 100, max: 10000, step: 50 },
      { key: 'airDecel', label: 'air decel', kind: 'accel', min: 0, max: 10000, step: 50 },
    ],
  },
  {
    title: 'Jump & gravity',
    params: [
      { key: 'gravity', label: 'gravity', kind: 'accel', min: 200, max: 8000, step: 50 },
      { key: 'maxFallSpeed', label: 'max fall', kind: 'speed', min: 100, max: 3000, step: 10 },
      { key: 'jumpSpeed', label: 'jump speed', kind: 'speed', min: 100, max: 2000, step: 10 },
      { key: 'jumpReleaseGravityMul', label: 'release grav ×', kind: 'raw', min: 1, max: 6, step: 1 },
      { key: 'coyoteTicks', label: 'coyote ticks', kind: 'raw', min: 0, max: 20, step: 1 },
      { key: 'jumpBufferTicks', label: 'buffer ticks', kind: 'raw', min: 0, max: 20, step: 1 },
    ],
  },
  {
    title: 'Levitate',
    params: [
      { key: 'levitateTargetVy', label: 'target vy (−=up)', kind: 'speed', min: -600, max: 300, step: 10 },
      { key: 'levitateAccel', label: 'accel', kind: 'accel', min: 100, max: 10000, step: 50 },
      { key: 'levitateDrainPerTick', label: 'mana/tick', kind: 'raw', min: 0, max: 500, step: 5 },
    ],
  },
  {
    title: 'Dash',
    params: [
      { key: 'dashSpeed', label: 'speed', kind: 'speed', min: 100, max: 4000, step: 10 },
      { key: 'dashTicks', label: 'duration ticks', kind: 'raw', min: 1, max: 40, step: 1 },
      { key: 'dashCooldownTicks', label: 'cooldown ticks', kind: 'raw', min: 0, max: 180, step: 1 },
      { key: 'dashManaCost', label: 'mana cost', kind: 'raw', min: 0, max: 10000, step: 100 },
      { key: 'dashEndSpeedPct', label: 'end speed %', kind: 'raw', min: 0, max: 100, step: 5 },
    ],
  },
  {
    title: 'Mana',
    params: [
      { key: 'maxMana', label: 'max', kind: 'raw', min: 1000, max: 50000, step: 500 },
      { key: 'manaRegenPerTick', label: 'regen/tick', kind: 'raw', min: 0, max: 500, step: 5 },
      { key: 'manaRegenDelayTicks', label: 'regen delay ticks', kind: 'raw', min: 0, max: 180, step: 1 },
    ],
  },
];

function toSim(kind: Kind, v: number): number {
  return kind === 'speed' ? pxPerSec(v) : kind === 'accel' ? pxPerSec2(v) : Math.round(v);
}

function fromSim(kind: Kind, u: number): number {
  if (kind === 'speed') return Math.round((u * TICK_RATE) / SUBPX);
  if (kind === 'accel') return Math.round((u * TICK_RATE * TICK_RATE) / SUBPX);
  return u;
}

const STORAGE_KEY = 'wiz.tuning.v2';

/** 0/1 config values shown as checkboxes. */
const TOGGLES: readonly { key: keyof PlayerConfig; label: string }[] = [
  { key: 'jumpHoldLevitates', label: 'hold jump (after rising) = levitate' },
];

type Overrides = Map<keyof PlayerConfig, number>;

function loadSaved(): Overrides {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return new Map(Object.entries(raw ? (JSON.parse(raw) as object) : {})) as Overrides;
  } catch {
    return new Map();
  }
}

function toObject(o: Overrides): Partial<PlayerConfig> {
  return Object.fromEntries(o) as Partial<PlayerConfig>;
}

function save(o: Overrides): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(toObject(o)));
  } catch {
    // storage unavailable: tuning just won't persist
  }
}

export interface TuningPanel {
  /** Saved overrides at startup, to build the first session with. */
  readonly overrides: Partial<PlayerConfig>;
}

/**
 * Live movement tuning. Changes rebuild the sim with the new config and
 * restore the current snapshot, so tuning never resets your position.
 */
export function createTuningPanel(
  root: HTMLElement,
  handlers: {
    onChange: (overrides: Partial<PlayerConfig>) => void;
  },
): TuningPanel {
  const overrides = loadSaved();
  const all = GROUPS.flatMap((g) => g.params);
  // Drop stale or invalid keys from older saves.
  for (const [k, v] of overrides) {
    if (![...all, ...TOGGLES].some((p) => p.key === k) || !Number.isSafeInteger(v)) overrides.delete(k);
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

  const current = (key: keyof PlayerConfig): number => overrides.get(key) ?? DEFAULT_PLAYER_CONFIG[key];
  const commit = (key: keyof PlayerConfig, units: number): void => {
    if (units === DEFAULT_PLAYER_CONFIG[key]) overrides.delete(key);
    else overrides.set(key, units);
    save(overrides);
    handlers.onChange(toObject(overrides));
  };

  for (const t of TOGGLES) {
    const opt = el('label', 'check');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    const refresh = (): void => {
      cb.checked = current(t.key) !== 0;
    };
    cb.addEventListener('change', () => {
      commit(t.key, cb.checked ? 1 : 0);
      cb.blur();
    });
    refresh();
    refreshers.push(refresh);
    opt.append(cb, ' ' + t.label);
    body.append(opt);
  }

  const updateDerived = (): void => {
    const g = current('gravity'), js = current('jumpSpeed');
    const jumpH = (js * js) / (2 * g) / SUBPX;
    const air = (2 * js) / g / TICK_RATE;
    const dash = (current('dashSpeed') * current('dashTicks')) / SUBPX;
    const lev = current('levitateDrainPerTick');
    const levS = lev > 0 ? current('maxMana') / lev / TICK_RATE : Infinity;
    const regen = current('manaRegenPerTick');
    const regenS = regen > 0 ? current('maxMana') / regen / TICK_RATE + current('manaRegenDelayTicks') / TICK_RATE : Infinity;
    const dashes = Math.floor(current('maxMana') / Math.max(1, current('dashManaCost')));
    derived.textContent =
      `jump height ${jumpH.toFixed(0)} px · airtime ${air.toFixed(2)} s\n` +
      `dash distance ${dash.toFixed(0)} px · ${dashes} dashes per full bar\n` +
      `full-bar levitate ${levS.toFixed(1)} s · empty→full ${regenS.toFixed(1)} s`;
  };

  for (const group of GROUPS) {
    const h = el('div', 'group-title');
    h.textContent = group.title;
    body.append(h);
    for (const p of group.params) {
      const row = el('div', 'row');
      const name = el('span', 'name');
      name.textContent = p.label;
      const value = el('span', 'value');
      const slider = document.createElement('input');
      slider.type = 'range';
      slider.min = String(p.min);
      slider.max = String(p.max);
      slider.step = String(p.step);
      const refresh = (): void => {
        const v = fromSim(p.kind, current(p.key));
        slider.value = String(v);
        value.textContent = `${v}${UNIT[p.kind] ? ' ' + UNIT[p.kind] : ''}`;
        row.classList.toggle('changed', overrides.has(p.key));
      };
      slider.addEventListener('input', () => {
        commit(p.key, toSim(p.kind, Number(slider.value)));
        refresh();
        updateDerived();
      });
      // Don't let arrow keys keep steering the slider instead of the player.
      slider.addEventListener('pointerup', () => slider.blur());
      slider.addEventListener('change', () => slider.blur());
      refresh();
      refreshers.push(refresh);
      row.append(name, slider, value);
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
      const lines = [...all, ...TOGGLES.map((x) => ({ ...x, kind: 'raw' as Kind }))]
        .filter((p) => overrides.has(p.key))
        .map((p) => {
          const v = fromSim(p.kind, overrides.get(p.key)!);
          const expr = p.kind === 'speed' ? `pxPerSec(${v})` : p.kind === 'accel' ? `pxPerSec2(${v})` : String(v);
          return `  ${p.key}: ${expr},`;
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

  return { overrides: toObject(overrides) };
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
