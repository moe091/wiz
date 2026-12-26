import { createMaterials } from '../../deco/materials.js';
import { EMERALD } from '../../deco/palette.js';
import { DecoTerrain } from '../DecoTerrain.js';
import { Dust } from '../scenery/Dust.js';
import { Hall } from '../scenery/Hall.js';
import { Lamps } from '../scenery/Lamps.js';
import { Lighting } from '../scenery/Lighting.js';
import type { LevelLook } from '../scenery/look.js';
import { PatternWall } from '../scenery/PatternWall.js';
import { PitLight } from '../scenery/PitLight.js';
import { RailCaps } from '../scenery/RailCaps.js';
import type { SceneryContext } from '../scenery/Scenery.js';
import type { LevelArt, LevelTheme } from './LevelTheme.js';

const look: LevelLook = {
  hall: true, pitLight: true, purple: true, lamps: true,
  light: { brightness: 85, size: 80, softness: 35, darkness: 65 },
  dust: 'ember',
};

/** Green and gold art deco: a dark hall lit by purple lamps. */
export const emerald: LevelTheme = {
  background: EMERALD.void,
  look,
  build(level): LevelArt {
    const ctx: SceneryContext = { ...level, materials: createMaterials(EMERALD) };
    const terrain = new DecoTerrain(ctx.scene, ctx.map, ctx.materials);
    const hall = new Hall(ctx), wall = new PatternWall(ctx), pitLight = new PitLight(ctx);
    const lamps = new Lamps(ctx), lighting = new Lighting(ctx, look.light), dust = new Dust(ctx);
    const setLook = (l: LevelLook): void => {
      hall.setVisible(l.hall, l.purple);
      wall.setVisible(!l.hall, l.purple);
      pitLight.setVisible(l.pitLight);
      lamps.setVisible(l.lamps);
      lighting.configure(l.light, l.pitLight);
      lighting.setVisible(l.lamps);
      dust.setColor(l.dust);
    };
    setLook(look);
    return { terrain, scenery: [hall, wall, pitLight, lamps, lighting, dust, new RailCaps(ctx)], setLook };
  },
};
