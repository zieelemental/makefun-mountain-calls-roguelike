// Every tuning number, name and colour in one place. The screen is a fixed
// 96 x 36 ASCII grid on a 1280x720 canvas; the renderer scales nothing, so no
// rule below depends on the window size.

export const COLS = 96;
export const ROWS = 36;
export const CELL_W = 1280 / COLS;
export const CELL_H = 720 / ROWS;

export const MAP_W = 64;
export const MAP_H = 30;
export const MAP_X = 1;
export const MAP_Y = 1;
export const SIDE_X = 67;
export const SIDE_W = 28;
export const LOG_Y = 32;
export const LOG_LINES = 4;

// Tiles
export const T_WALL = 0;
export const T_FLOOR = 1;
export const T_WATER = 2;
export const T_CHASM = 3;
export const T_RUBBLE = 4;
export const T_GRASS = 5;

export const TILE_GLYPH = {
  [T_WALL]: '#',
  [T_FLOOR]: '.',
  [T_WATER]: '~',
  [T_CHASM]: '=',
  [T_RUBBLE]: '%',
  [T_GRASS]: ',',
};

export const PLAYER_MAX_HP = 20;
export const PLAYER_ATK = 4;
export const PLAYER_ATK_JITTER = 2;

export const VISION_TORCH = 11;
export const VISION_DARK = 5;
export const VISION_LIT = 10;

// The nine regions of the pass, in order. `dark` regions are black without a
// torch; `chasm` regions are cut by gaps only a rope lets you cross.
export const REGIONS = [
  { name: 'Pinewood Gate', theme: 'forest', dark: false, chasm: false, water: false },
  { name: 'Scree Slope', theme: 'scree', dark: false, chasm: false, water: false },
  { name: 'Old Quarry', theme: 'quarry', dark: false, chasm: false, water: false },
  { name: 'Mist Hollow', theme: 'mist', dark: false, chasm: false, water: true },
  { name: 'The Dark Cut', theme: 'dark', dark: true, chasm: false, water: false },
  { name: 'Chasm Bridge', theme: 'chasm', dark: false, chasm: true, water: false },
  { name: 'Frozen Shelf', theme: 'frozen', dark: false, chasm: false, water: true },
  { name: 'Ember Shrine', theme: 'shrine', dark: true, chasm: false, water: false },
  { name: 'The Summit', theme: 'summit', dark: false, chasm: true, water: false },
];

// One quest per seed. The clue names the target region and the gear it demands.
export const QUESTS = [
  {
    id: 'relic',
    name: 'Recover the Relic',
    goal: 'Take the Sunken Relic ($)',
    target: 'the Sunken Relic',
    verb: 'recover',
    clueGear: 'a torch',
    clueGearWhy: 'the dark below swallows the unwary',
    doneLine: 'The Relic is yours. The mountain groans — the pass is changing. Get home.',
  },
  {
    id: 'curse',
    name: 'Break the Curse',
    goal: 'Break the curse at the old shrine (A)',
    target: 'the old shrine',
    verb: 'break the curse at',
    clueGear: 'a rope',
    clueGearWhy: 'the chasm will not be crossed without one',
    doneLine: 'The curse breaks like ice. The mountain groans — the pass is changing. Get home.',
  },
  {
    id: 'beast',
    name: 'Drive Out the Beast',
    goal: 'Slay the Beast of the Summit (B)',
    target: 'the Beast',
    verb: 'drive out',
    clueGear: 'a torch',
    clueGearWhy: 'the Beast nests where no light reaches',
    doneLine: 'The Beast is dead. The mountain groans — the pass is changing. Get home.',
  },
];

// Enemy kinds: glyph, colour, health, damage, behaviour.
export const ENEMIES = {
  wolf: { glyph: 'w', color: '#f87171', name: 'grey wolf', hp: 5, dmg: 2, ai: 'chase', pack: true },
  snake: { glyph: 's', color: '#4ade80', name: 'spitting snake', hp: 3, dmg: 1, ai: 'skirmish', range: 5, cooldown: 2 },
  bandit: { glyph: 'b', color: '#fbbf24', name: 'pass bandit', hp: 7, dmg: 2, ai: 'thrower', range: 4, cooldown: 3 },
  troll: { glyph: 'T', color: '#c084fc', name: 'stone troll', hp: 14, dmg: 4, ai: 'slow', slow: true },
  wisp: { glyph: 'o', color: '#67e8f9', name: 'cold wisp', hp: 2, dmg: 1, ai: 'drift' },
  beast: { glyph: 'B', color: '#ef4444', name: 'the Beast', hp: 20, dmg: 4, ai: 'beast' },
};

// Ground items: glyph, colour, name.
export const ITEMS = {
  torch: { glyph: '!', color: '#fde047', name: 'torch' },
  rope: { glyph: '&', color: '#d97706', name: 'climbing rope' },
  herb: { glyph: '+', color: '#4ade80', name: 'mountain herb' },
  stone: { glyph: '*', color: '#fbbf24', name: 'throwing stone' },
  snare: { glyph: '^', color: '#f97316', name: 'snare trap' },
  smoke: { glyph: 'o', color: '#a78bfa', name: 'smoke bomb' },
  clue: { glyph: '?', color: '#e879f9', name: 'carved clue-stone' },
  relic: { glyph: '$', color: '#facc15', name: 'Sunken Relic' },
};

export const PALETTE = {
  bg: '#10131a',
  panel: '#171b24',
  border: '#3a4152',
  wall: '#4b5563',
  wallSeen: '#232833',
  floor: '#7d8590',
  floorSeen: '#2c313c',
  grass: '#4ade80',
  grassSeen: '#1f3a28',
  water: '#38bdf8',
  waterSeen: '#16384a',
  chasm: '#ef4444',
  chasmSeen: '#3a1515',
  rubble: '#a16207',
  stairs: '#facc15',
  player: '#ffffff',
  text: '#e5e7eb',
  muted: '#9ca3af',
  dim: '#6b7280',
  accent: '#facc15',
  danger: '#f87171',
  good: '#4ade80',
  gold: '#facc15',
  cyan: '#22d3ee',
};

export const FONT = "'DejaVu Sans Mono', 'Courier New', monospace";
