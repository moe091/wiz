import {
  DUST_COLORS, LIGHT_SETTINGS, LOOK_OPTIONS, type DustColor, type LevelLook, type LightSetting, type LookOption,
} from '../render/world/scenery/look.js';
import { DebugKeys } from './DebugKeys.js';

/** Saved per theme: what suits one may not suit another. */
const storageKey = (theme: string): string => `wiz.look.v3.${theme}`;

type EditableLook = Record<LookOption, boolean> & { light: Record<LightSetting, number>; dust: DustColor };

const DUST_NAMES = Object.keys(DUST_COLORS) as DustColor[];

function load(storage: string, defaults: LevelLook): EditableLook {
  const look = { ...defaults, light: { ...defaults.light } };
  try {
    const saved = JSON.parse(localStorage.getItem(storage) ?? '{}') as Record<string, unknown>;
    for (const { key } of LOOK_OPTIONS) if (typeof saved[key] === 'boolean') look[key] = saved[key];
    look.dust = DUST_NAMES.find((n) => n === saved['dust']) ?? look.dust;
    const light = (saved['light'] ?? {}) as Record<string, unknown>;
    for (const { key, min, max } of LIGHT_SETTINGS) {
      const v = light[key];
      if (typeof v === 'number' && v >= min && v <= max) look.light[key] = v;
    }
  } catch {
    // unreadable or unavailable storage: start from the defaults
  }
  return look;
}

/** Switches (checkboxes, and the number keys from 6 on while playing) and light sliders for the level's look. Works online too. */
export function createLookPanel(
  root: HTMLElement, theme: string, defaults: LevelLook, onChange: (look: LevelLook) => void,
): { dispose(): void } {
  const storage = storageKey(theme);
  const look = load(storage, defaults);
  const keys: Record<string, () => void> = {};
  const apply = (): void => {
    try {
      localStorage.setItem(storage, JSON.stringify(look));
    } catch {
      // storage unavailable: the choice just won't persist
    }
    onChange({ ...look, light: { ...look.light } });
  };

  root.innerHTML = '<strong>Level look</strong>';
  root.hidden = false;
  LOOK_OPTIONS.forEach(({ key, label }, i) => {
    const row = document.createElement('label');
    row.className = 'check';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = look[key];
    const set = (on: boolean): void => {
      look[key] = box.checked = on;
      apply();
    };
    box.addEventListener('change', () => {
      set(box.checked);
      box.blur(); // or Space would toggle it instead of jumping
    });
    const digit = i + 6; // after 1 to 3, which cast spells, and 5 below
    keys[`Digit${digit}`] = () => set(!look[key]);
    row.append(box, `${digit} ${label}`);
    root.append(row);
  });

  const dustRow = document.createElement('label'), dust = document.createElement('select');
  dustRow.className = 'check';
  dust.append(...DUST_NAMES.map((n) => new Option(n)));
  dust.value = look.dust;
  const setDust = (color: DustColor): void => {
    look.dust = dust.value = color;
    apply();
  };
  dust.addEventListener('change', () => {
    setDust(dust.value as DustColor);
    dust.blur(); // or typing would pick a colour instead of moving the player
  });
  const dustKey = LOOK_OPTIONS.length + 1;
  keys[`Digit${dustKey}`] = () => setDust(DUST_NAMES[(DUST_NAMES.indexOf(look.dust) + 1) % DUST_NAMES.length]!);
  dustRow.append(`${dustKey} Particle colour`, dust);
  root.append(dustRow);

  const rows = LIGHT_SETTINGS.map(({ key, label, min, max }) => {
    const row = document.createElement('label');
    const name = document.createElement('span'), value = document.createElement('span');
    name.className = 'name';
    name.textContent = `light ${label}`;
    value.className = 'value';
    const slider = document.createElement('input');
    slider.type = 'range';
    Object.assign(slider, { min: String(min), max: String(max), step: '5' });
    const show = (): void => {
      slider.value = String(look.light[key]);
      value.textContent = `${look.light[key]}%`;
      row.className = look.light[key] === defaults.light[key] ? 'row' : 'row changed';
    };
    slider.addEventListener('input', () => {
      look.light[key] = slider.valueAsNumber;
      show();
      apply();
    });
    slider.addEventListener('change', () => slider.blur()); // or the arrow keys would move it instead of the player
    show();
    row.append(name, slider, value);
    root.append(row);
    return show;
  });
  const reset = document.createElement('button');
  reset.textContent = 'reset light';
  reset.addEventListener('click', () => {
    Object.assign(look.light, defaults.light);
    rows.forEach((show) => show());
    apply();
    reset.blur();
  });
  root.append(reset);

  onChange({ ...look, light: { ...look.light } });
  return new DebugKeys(keys);
}
