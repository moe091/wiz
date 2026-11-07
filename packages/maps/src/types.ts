import type { MapDef } from '@wiz/sim';

/** Debug annotation drawn in the world. Pixels, not sim units. */
export interface MapLabel {
  readonly x: number;
  readonly y: number;
  readonly text: string;
}

export interface MapEntry {
  /** Stable id: what the server and replays refer to. */
  readonly id: string;
  readonly name: string;
  /** Simulation data. Must be identical on every peer. */
  readonly def: MapDef;
  /** Presentation-only annotations. Never read by the sim. */
  readonly labels: readonly MapLabel[];
}
