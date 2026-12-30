import js from '@eslint/js';
import tseslint from 'typescript-eslint';

/**
 * Anything that can differ between JS engines, machines or runs is banned
 * inside the simulation. Transcendental Math functions are not guaranteed to
 * be bit-identical across V8 / SpiderMonkey / JavaScriptCore, and `/` produces
 * fractions, so the sim does integer division through `idiv` in fixed.ts.
 */
const nonDeterministicMath = [
  'random', 'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'sinh', 'cosh', 'tanh',
  'asinh', 'acosh', 'atanh', 'exp', 'expm1', 'log', 'log1p', 'log2', 'log10', 'pow',
  'cbrt', 'hypot', 'sqrt', 'fround',
].map((property) => ({
  object: 'Math',
  property,
  message: 'Not deterministic across JS engines. Use the helpers in fixed.ts.',
}));

function layer(dir, message, group) {
  return {
    files: [`packages/game/src/${dir}/**/*.ts`],
    rules: { 'no-restricted-imports': ['error', { patterns: [{ group, message }] }] },
  };
}

export default tseslint.config(
  { ignores: ['**/node_modules/**', '**/dist/**'] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    rules: {
      '@typescript-eslint/no-non-null-assertion': 'off',
    },
  },
  {
    files: ['packages/sim/src/**/*.ts'],
    rules: {
      'no-restricted-properties': ['error', ...nonDeterministicMath],
      'no-restricted-globals': [
        'error',
        { name: 'Date', message: 'Simulation time is the tick counter.' },
        { name: 'performance', message: 'Simulation time is the tick counter.' },
        { name: 'setTimeout', message: 'Use tick-based timers.' },
        { name: 'setInterval', message: 'Use tick-based timers.' },
        { name: 'crypto', message: 'Use the seeded PRNG in rng.ts.' },
      ],
      'no-restricted-syntax': [
        'error',
        { selector: "BinaryExpression[operator='/']", message: 'Use idiv() from fixed.ts.' },
        { selector: "AssignmentExpression[operator='/=']", message: 'Use idiv() from fixed.ts.' },
        { selector: "BinaryExpression[operator='**']", message: '** is Math.pow; not deterministic.' },
        { selector: 'ForInStatement', message: 'Iterate arrays in index order instead.' },
      ],
    },
  },
  // Client layering (packages/game): core <- input <- render <- debug, plus net and ui; wired only in startGame.ts and main.ts.
  layer('core', 'Core runs anywhere (server, tests): no engine, devices or UI.', ['phaser', '**/audio/**', '**/input/**', '**/net/**', '**/render/**', '**/debug/**']),
  layer('input', 'Input reads devices only: no rendering, network or debug UI.', ['phaser', '**/render/**', '**/net/**', '**/debug/**']),
  layer('render', 'Rendering draws views: it must not read devices, the network or debug tools, nor play sounds.', ['**/audio/**', '**/input/**', '**/net/**', '**/debug/**']),
  layer('render/anim', 'Animation choice is pure data and functions, testable without the engine.', ['phaser', '**/input/**', '**/net/**', '**/debug/**']),
  layer('audio', 'Sounds follow from views and events: no engine, devices, network or UI.', ['phaser', '**/input/**', '**/net/**', '**/render/**', '**/ui/**', '**/debug/**']),
  layer('net', 'Transports and hosts only: no engine, devices or UI.', ['phaser', '**/input/**', '**/render/**', '**/debug/**']),
  layer('ui', 'Menus and match UI are plain DOM fed with data: no engine, devices or network.', ['phaser', '**/input/**', '**/net/**', '**/render/**', '**/debug/**']),
  {
    // Node build scripts (e.g. the trig table generator).
    files: ['**/scripts/**/*.mjs'],
    languageOptions: { globals: { console: 'readonly', URL: 'readonly', process: 'readonly', fetch: 'readonly', AbortSignal: 'readonly' } },
  },
  {
    // The only place allowed to touch floats: unit conversion for authoring, and isqrt.
    files: ['packages/sim/src/fixed.ts'],
    rules: { 'no-restricted-syntax': 'off', 'no-restricted-properties': 'off' },
  },
);
